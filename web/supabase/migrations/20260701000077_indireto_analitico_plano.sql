-- 0077 — Indireto analítico, parte do plano: a tarefa de um indireto em composição mês a mês (0076) ganha a
-- distribuição "mês a mês" no cronograma, a linha de base congela a composição e o resultado do cálculo é gravado
-- por semana para as curvas, o valor agregado e a medição.
--
-- Decisões:
--   * planejamento_tarefa_indireto.distribuicao = 'analitico' se e só se o item é analítico (indireto_item.modo).
--     Uma tarefa só por item analítico no plano (a composição já diz o mês de cada custo). Na analítica não há
--     parcela, folgas nem custo unitário próprio; custo_periodicidade fica 'mes' (o banco exige uma).
--     criar_tarefa_indireta, sem "distribuicao", escolhe pelo modo do item (mês a mês no analítico).
--   * O motor (web/src/features/cronograma/motor/indiretos.ts) calcula: Mês 1 = mês do calendário da data de início
--     do plano; custo do mês = round(Σ quantidade × preço, 2) (a regra do banco, fn_indireto_recalc); a barra vai do
--     primeiro ao último mês com quantidade. O total da tarefa é o valor_total do item ao centavo.
--   * Perfil semanal: planejamento_tarefa_indireto_semana (custo e receita por semana), gravado por
--     planejamento_gravar_calculo SÓ quando o navegador manda a chave "indiretos_semana". Navegador com a versão
--     antiga não apaga o perfil nem regrava custo, receita e datas da tarefa analítica (ele não a conhece).
--   * Linha de base: planejamento_lb_premissa.indireto_analitico guarda a composição (insumos, preço vigente e
--     quantidades) no momento da promoção; a view lê dela numa linha de base. lb_premissas_diff acusa a grade (ou o
--     preço) que mudou depois ("grade": true), e marcar_vigente recusa por isso, como já recusa pelo custo.
--   * Lacuna fechada: a configuração do indireto de uma linha de base passa a ser imutável (como as tarefas) e
--     qualquer mudança nela num plano em edição soma no dados_rev (antes só o "toque" em planejamento_tarefa avisava
--     que o cálculo estava velho).
--   * planejamento_copiar: a distribuição copiada segue o modo ATUAL do item, para a cópia nunca falhar. Item
--     analítico → a primeira tarefa do item (nível, ordem) vira mês a mês e as outras do mesmo item ficam fora da
--     cópia; tarefa mês a mês de item que voltou a valor fechado → parcela de 100% da obra inteira. Devolve
--     indiretos_ajustados (distribuição trocada) e indiretos_removidos (tarefas que ficaram fora).
--   * Aplicar de novo não quebra: tudo é "if not exists", "create or replace" ou "drop … if exists".

-- ── 1. A distribuição "mês a mês" na tarefa ───────────────────────────────────────────────────────────────────
-- (o check de mesmo nome em indireto_item é outro: fica como está)
alter table public.planejamento_tarefa_indireto
  drop constraint if exists chk_indireto_distribuicao,
  add constraint chk_indireto_distribuicao check (
    distribuicao = 'continuo'
    or (distribuicao = 'parcela'
        and parcela_percentual > 0 and parcela_percentual <= 1
        and parcela_ancora in ('inicio', 'fim')
        and parcela_dias > 0)
    or (distribuicao = 'analitico'
        and parcela_percentual is null and parcela_ancora is null and parcela_dias is null
        and offset_dias_antes = 0 and offset_dias_depois = 0
        and custo_unitario is null));

-- Regras da tarefa de indireto no plano: o item analítico só tem a distribuição mês a mês, e uma tarefa só; a
-- distribuição mês a mês só vale para item analítico; o item de valor fechado não fica contínuo e em parcelas ao
-- mesmo tempo; as parcelas somam no máximo 100%.
create or replace function public.fn_indireto_parcelas_limite()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_plano uuid; v_item uuid; v_soma numeric; v_modo text;
begin
  select planejamento_id, item_orcamentario_id into v_plano, v_item
    from public.planejamento_tarefa where id = new.tarefa_id;
  select ii.modo into v_modo
    from public.item_orcamentario io
    join public.indireto_item ii on ii.id = io.indireto_id
   where io.id = v_item;
  if v_modo = 'analitico' and new.distribuicao <> 'analitico' then
    raise exception 'Este indireto é uma composição mês a mês: a tarefa dele usa a distribuição mês a mês (o custo de cada mês vem da grade do orçamento).'
      using errcode = '23514';
  end if;
  if new.distribuicao = 'analitico' and coalesce(v_modo, '') <> 'analitico' then
    raise exception 'A distribuição mês a mês só vale para indireto em composição mês a mês: mude o item no orçamento (Indiretos) ou escolha contínuo, pontual ou parcelado.'
      using errcode = '23514';
  end if;
  if new.distribuicao = 'analitico' then
    if exists (select 1 from public.planejamento_tarefa_indireto i
                 join public.planejamento_tarefa t on t.id = i.tarefa_id
                where t.planejamento_id = v_plano and t.item_orcamentario_id = v_item
                  and i.tarefa_id <> new.tarefa_id) then
      raise exception 'Este indireto mês a mês já tem tarefa no plano: a composição entra uma vez só (o mês de cada custo vem da grade).'
        using errcode = '23514';
    end if;
    return new;
  end if;
  -- o mesmo item não fica contínuo e em parcelas ao mesmo tempo (o custo contaria duas vezes)
  if exists (select 1 from public.planejamento_tarefa_indireto i
               join public.planejamento_tarefa t on t.id = i.tarefa_id
              where t.planejamento_id = v_plano and t.item_orcamentario_id = v_item
                and i.tarefa_id <> new.tarefa_id and i.distribuicao <> new.distribuicao) then
    raise exception '%', case when new.distribuicao = 'parcela'
      then 'Este item já tem uma tarefa contínua no plano: mude-a para pontual ou parcelado, ou exclua-a, antes de criar parcelas.'
      else 'Este item já está em parcelas no plano: exclua as parcelas antes de criar a tarefa contínua.' end
      using errcode = '23514';
  end if;
  if new.distribuicao <> 'parcela' then return new; end if;
  select coalesce(sum(i.parcela_percentual), 0) into v_soma
    from public.planejamento_tarefa_indireto i
    join public.planejamento_tarefa t on t.id = i.tarefa_id
   where t.planejamento_id = v_plano and t.item_orcamentario_id = v_item
     and i.distribuicao = 'parcela' and i.tarefa_id <> new.tarefa_id;
  if v_soma + new.parcela_percentual > 1.00005 then
    raise exception 'As parcelas deste item passam de 100%% (já há % em outras tarefas)',
      replace(round(v_soma * 100, 2)::text, '.', ',') || '%'
      using errcode = '23514';
  end if;
  return new;
end $function$;
revoke all on function public.fn_indireto_parcelas_limite() from public, anon, authenticated;

-- ── 2. Criar e editar a tarefa de indireto ───────────────────────────────────────────────────────────────────
-- Corpo da 0066. Sem "distribuicao", vale a do modo do item (mês a mês no analítico, contínuo no valor fechado).
-- Na mês a mês, custo_periodicidade é opcional ('mes') e parcela, folgas e custo unitário ficam vazios.
create or replace function public.criar_tarefa_indireta(
  p_planejamento_id uuid, p_item_orcamentario_id uuid, p_indireto_config jsonb, p_parent_id uuid default null::uuid,
  p_nome_custom text default null::text, p_ordem integer default 0, p_notas text default null::text)
returns uuid
language plpgsql
set search_path to 'public'
as $function$
declare
  v_tarefa_id    uuid;
  v_indireto_id  uuid;
  v_obra_id      uuid;
  v_equipe_id    uuid;
  v_dist         text;
  v_ana          boolean;
begin
  select indireto_id into v_indireto_id
    from public.item_orcamentario
   where id = p_item_orcamentario_id;
  if v_indireto_id is null then
    raise exception 'Item % não é indireto (não tem indireto_id)', p_item_orcamentario_id
      using errcode = '22023';
  end if;

  v_dist := coalesce(nullif(p_indireto_config->>'distribuicao', ''),
                     (select case when ii.modo = 'analitico' then 'analitico' else 'continuo' end
                        from public.indireto_item ii where ii.id = v_indireto_id),
                     'continuo');
  v_ana := v_dist = 'analitico';

  if p_indireto_config is null
     or p_indireto_config->>'receita_modo' is null
     or (not v_ana and p_indireto_config->>'custo_periodicidade' is null) then
    raise exception 'indireto_config deve conter custo_periodicidade e receita_modo (na distribuição mês a mês, só receita_modo)'
      using errcode = '22023';
  end if;

  select obra_id into v_obra_id from public.planejamento where id = p_planejamento_id;

  select t.equipe_id into v_equipe_id
    from public.get_or_create_indireto_resources(v_obra_id) t;

  insert into public.planejamento_tarefa (
    planejamento_id, item_orcamentario_id, quantidade_alocada, tipo_no,
    parent_id, nome_custom, ordem, notas, nivel
  ) values (
    p_planejamento_id, p_item_orcamentario_id, 1, 'tarefa',
    p_parent_id, p_nome_custom, coalesce(p_ordem, 0), p_notas, 1
  )
  returning id into v_tarefa_id;

  insert into public.planejamento_tarefa_indireto (
    tarefa_id, custo_periodicidade, custo_unitario, receita_modo, receita_unitaria,
    receita_percentual, offset_dias_antes, offset_dias_depois, receita_extrapola,
    aplica_taxas, taxa_regime_id, distribuicao, parcela_percentual, parcela_ancora, parcela_dias
  ) values (
    v_tarefa_id,
    coalesce(nullif(p_indireto_config->>'custo_periodicidade', ''), 'mes'),
    case when v_ana then null else nullif(p_indireto_config->>'custo_unitario','')::numeric end,
    p_indireto_config->>'receita_modo',
    case when v_ana then null else nullif(p_indireto_config->>'receita_unitaria','')::numeric end,
    nullif(p_indireto_config->>'receita_percentual','')::numeric,
    case when v_ana then 0 else coalesce((p_indireto_config->>'offset_dias_antes')::int, 0) end,
    case when v_ana then 0 else coalesce((p_indireto_config->>'offset_dias_depois')::int, 0) end,
    coalesce((p_indireto_config->>'receita_extrapola')::boolean, true),
    coalesce((p_indireto_config->>'aplica_taxas')::boolean, false),
    nullif(p_indireto_config->>'taxa_regime_id','')::uuid,
    v_dist,
    case when v_ana then null else nullif(p_indireto_config->>'parcela_percentual','')::numeric end,
    case when v_ana then null else nullif(p_indireto_config->>'parcela_ancora','') end,
    case when v_ana then null else nullif(p_indireto_config->>'parcela_dias','')::int end
  );

  insert into public.planejamento_tarefa_equipe (tarefa_id, equipe_id, qtd_equipes)
  values (v_tarefa_id, v_equipe_id, 1)
  on conflict do nothing;

  return v_tarefa_id;
end;
$function$;

-- Corpo da 0066 (patch parcial: campo ausente fica como está). Na mês a mês, parcela, folgas e custo unitário
-- ficam vazios, venha o que vier.
create or replace function public.atualizar_tarefa_indireta(p_tarefa_id uuid, p_indireto_config jsonb)
returns void
language plpgsql
set search_path to 'public'
as $function$
declare v_ana boolean;
begin
  if p_indireto_config is null then
    raise exception 'indireto_config nulo' using errcode = '22023';
  end if;
  select coalesce(nullif(p_indireto_config->>'distribuicao', ''), i.distribuicao) = 'analitico' into v_ana
    from public.planejamento_tarefa_indireto i where i.tarefa_id = p_tarefa_id;

  update public.planejamento_tarefa_indireto set
    custo_periodicidade = coalesce(nullif(p_indireto_config->>'custo_periodicidade', ''), custo_periodicidade),
    custo_unitario      = case when v_ana then null
                               else coalesce(nullif(p_indireto_config->>'custo_unitario','')::numeric, custo_unitario) end,
    receita_modo        = coalesce(nullif(p_indireto_config->>'receita_modo', ''), receita_modo),
    receita_unitaria    = case
                            when v_ana then null
                            when p_indireto_config ? 'receita_unitaria'
                              then nullif(p_indireto_config->>'receita_unitaria','')::numeric
                            else receita_unitaria
                          end,
    receita_percentual  = case
                            when p_indireto_config ? 'receita_percentual'
                              then nullif(p_indireto_config->>'receita_percentual','')::numeric
                            else receita_percentual
                          end,
    offset_dias_antes   = case when v_ana then 0
                               else coalesce((p_indireto_config->>'offset_dias_antes')::int, offset_dias_antes) end,
    offset_dias_depois  = case when v_ana then 0
                               else coalesce((p_indireto_config->>'offset_dias_depois')::int, offset_dias_depois) end,
    receita_extrapola   = coalesce((p_indireto_config->>'receita_extrapola')::boolean, receita_extrapola),
    aplica_taxas        = coalesce((p_indireto_config->>'aplica_taxas')::boolean, aplica_taxas),
    taxa_regime_id      = case
                            when p_indireto_config ? 'taxa_regime_id'
                              then nullif(p_indireto_config->>'taxa_regime_id','')::uuid
                            else taxa_regime_id
                          end,
    distribuicao        = coalesce(nullif(p_indireto_config->>'distribuicao',''), distribuicao),
    parcela_percentual  = case
                            when v_ana then null
                            when p_indireto_config ? 'parcela_percentual'
                              then nullif(p_indireto_config->>'parcela_percentual','')::numeric
                            else parcela_percentual
                          end,
    parcela_ancora      = case
                            when v_ana then null
                            when p_indireto_config ? 'parcela_ancora'
                              then nullif(p_indireto_config->>'parcela_ancora','')
                            else parcela_ancora
                          end,
    parcela_dias        = case
                            when v_ana then null
                            when p_indireto_config ? 'parcela_dias'
                              then nullif(p_indireto_config->>'parcela_dias','')::int
                            else parcela_dias
                          end
  where tarefa_id = p_tarefa_id;
end;
$function$;

-- ── 3. Linha de base: a composição congelada ─────────────────────────────────────────────────────────────────
alter table public.planejamento_lb_premissa add column if not exists indireto_analitico jsonb;
comment on column public.planejamento_lb_premissa.indireto_analitico is
  'Tarefa mês a mês: a composição do indireto (indireto_analitico_json: insumos, preço vigente e quantidade por mês) no momento da promoção.';

-- O que importa da composição para o custo: por recurso, o preço e as quantidades (sem ordem, nome e observação).
create or replace function public.fn_indireto_grade_assinatura(_j jsonb)
returns jsonb
language sql
immutable
set search_path to 'public'
as $function$
  select case when _j is null then null else coalesce((
    select jsonb_object_agg(x->>'recurso_id', jsonb_build_array(x->'preco', x->'qtd'))
      from jsonb_array_elements(coalesce(_j->'insumos', '[]'::jsonb)) x
     where coalesce(x->'qtd', '{}'::jsonb) <> '{}'::jsonb), '{}'::jsonb) end
$function$;
revoke execute on function public.fn_indireto_grade_assinatura(jsonb) from public, anon, authenticated;

-- Corpo da base, com a composição das tarefas mês a mês (a assinatura de planejamento_tarefa_valores_vivos fica).
create or replace function public.lb_capturar_premissas(_planejamento_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n int;
begin
  delete from public.planejamento_lb_premissa where planejamento_id = _planejamento_id;
  insert into public.planejamento_lb_premissa
    (tarefa_id, planejamento_id, item_orcamentario_id, item_quantidade, item_venda_total,
     item_custo_unit, producao_diaria_cpu, producao_diaria_efetiva, equipe)
  select tarefa_id, _planejamento_id, item_orcamentario_id, item_quantidade, item_venda_total,
         item_custo_unit, producao_diaria_cpu, producao_diaria_efetiva, equipe
    from public.planejamento_tarefa_valores_vivos(_planejamento_id);
  get diagnostics n = row_count;
  update public.planejamento_lb_premissa pr
     set indireto_analitico = public.indireto_analitico_json(io.indireto_id)
    from public.planejamento_tarefa t
    join public.planejamento_tarefa_indireto pti on pti.tarefa_id = t.id and pti.distribuicao = 'analitico'
    join public.item_orcamentario io on io.id = t.item_orcamentario_id
   where pr.planejamento_id = _planejamento_id and pr.tarefa_id = t.id and io.indireto_id is not null;
  update public.planejamento p
     set premissa_calendario = public.calendario_fingerprint(p.obra_id),
         premissa_calendarios = public.calendario_fingerprint(p.obra_id),
         premissa_tipos = public.servico_dependencias_fingerprint(p.obra_id)
   where p.id = _planejamento_id;
  return n;
end $function$;
revoke all on function public.lb_capturar_premissas(_planejamento_id uuid) from public, anon, authenticated;

-- Corpo da 0053, com a grade do indireto mês a mês ("grade": true quando a composição ou o preço mudou).
create or replace function public.lb_premissas_diff(_planejamento_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare itens jsonb; cal_mudou boolean; tipos_mudou boolean; p record;
begin
  select id, obra_id, is_baseline, premissa_calendarios, premissa_calendario, premissa_tipos into p
    from public.planejamento where id = _planejamento_id;
  if p.id is not null and not public.chamada_autorizada(p.obra_id, 'ver') then
    raise exception 'Sem permissão para ver este plano' using errcode = '42501';
  end if;
  if p.id is null or not p.is_baseline then
    return jsonb_build_object('mudou', false, 'itens', '[]'::jsonb, 'calendario', false, 'tipos', false);
  end if;
  with antes as (
    select pr.* from public.planejamento_lb_premissa pr where pr.planejamento_id = _planejamento_id
  ), agora as (
    select * from public.planejamento_tarefa_valores_vivos(_planejamento_id)
  ), cmp as (
    select a.item_orcamentario_id,
           coalesce(v.codigo, '?') as codigo, coalesce(v.descricao, '(serviço excluído)') as descricao,
           a.item_quantidade as qtd_antes, v.item_quantidade as qtd_agora,
           a.item_venda_total as venda_antes, v.item_venda_total as venda_agora,
           a.item_custo_unit as custo_antes, v.item_custo_unit as custo_agora,
           a.producao_diaria_efetiva as prod_antes, v.producao_diaria_efetiva as prod_agora,
           (a.equipe is not null and v.equipe is not null and (a.equipe->'recursos') is distinct from (v.equipe->'recursos')) as equipe_mudou,
           (a.indireto_analitico is not null
            and public.fn_indireto_grade_assinatura(a.indireto_analitico)
                is distinct from public.fn_indireto_grade_assinatura(
                  (select public.indireto_analitico_json(io.indireto_id)
                     from public.item_orcamentario io where io.id = a.item_orcamentario_id))) as grade_mudou
      from antes a left join agora v on v.tarefa_id = a.tarefa_id
  )
  select coalesce(jsonb_agg(distinct jsonb_build_object(
           'item_orcamentario_id', item_orcamentario_id, 'codigo', codigo, 'descricao', descricao,
           'quantidade', case when abs(coalesce(qtd_antes,0) - coalesce(qtd_agora,0)) > 0.0001 then jsonb_build_array(qtd_antes, qtd_agora) end,
           'venda', case when abs(coalesce(venda_antes,0) - coalesce(venda_agora,0)) > 0.005 then jsonb_build_array(venda_antes, venda_agora) end,
           'custo_unit', case when abs(coalesce(custo_antes,0) - coalesce(custo_agora,0)) > 0.00005 then jsonb_build_array(custo_antes, custo_agora) end,
           'producao', case when abs(coalesce(prod_antes,0) - coalesce(prod_agora,0)) > 0.0001 then jsonb_build_array(prod_antes, prod_agora) end,
           'equipe', case when equipe_mudou then true end,
           'grade', case when grade_mudou then true end)), '[]'::jsonb)
    into itens
    from cmp
   where abs(coalesce(qtd_antes,0) - coalesce(qtd_agora,0)) > 0.0001
      or abs(coalesce(venda_antes,0) - coalesce(venda_agora,0)) > 0.005
      or abs(coalesce(custo_antes,0) - coalesce(custo_agora,0)) > 0.00005
      or abs(coalesce(prod_antes,0) - coalesce(prod_agora,0)) > 0.0001
      or equipe_mudou
      or grade_mudou;
  cal_mudou := coalesce(p.premissa_calendarios, p.premissa_calendario) is not null
           and coalesce(p.premissa_calendarios, p.premissa_calendario) is distinct from public.calendario_fingerprint(p.obra_id);
  tipos_mudou := p.premissa_tipos is not null and p.premissa_tipos is distinct from public.servico_dependencias_fingerprint(p.obra_id);
  return jsonb_build_object(
    'mudou', jsonb_array_length(itens) > 0 or cal_mudou or tipos_mudou,
    'itens', itens, 'calendario', cal_mudou, 'tipos', tipos_mudou);
end $function$;

-- ── 4. Perfil semanal do indireto (custo e receita), gravado com o cálculo ───────────────────────────────────
create table if not exists public.planejamento_tarefa_indireto_semana (
  tarefa_id uuid not null references public.planejamento_tarefa(id) on delete cascade,
  semana_segunda date not null check (extract(isodow from semana_segunda) = 1),
  custo numeric(18,2) not null default 0,
  receita numeric(18,2) not null default 0,
  primary key (tarefa_id, semana_segunda)
);
comment on table public.planejamento_tarefa_indireto_semana is
  'Custo e receita por semana (segunda-feira) da tarefa de indireto mês a mês, gravados por planejamento_gravar_calculo. Sem linha = zero.';

alter table public.planejamento_tarefa_indireto_semana enable row level security;
drop policy if exists ptis_select on public.planejamento_tarefa_indireto_semana;
create policy ptis_select on public.planejamento_tarefa_indireto_semana for select to authenticated
  using (tarefa_id in (select public.tarefas_permitidas('equipe')));
revoke all on table public.planejamento_tarefa_indireto_semana from anon, authenticated;
grant select on table public.planejamento_tarefa_indireto_semana to authenticated;
grant all on table public.planejamento_tarefa_indireto_semana to service_role;

-- ── 5. Linha de base imutável também na configuração do indireto e no perfil novo; mudança conta no dados_rev ─
create or replace function public.fn_lb_imutavel_generica()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_plan uuid; v_lb boolean;
begin
  if public.excluindo_obra() then return coalesce(new, old); end if;
  if tg_table_name in ('planejamento_tarefa_perfil_dia', 'planejamento_tarefa_indireto',
                       'planejamento_tarefa_indireto_semana') then
    select planejamento_id into v_plan from public.planejamento_tarefa where id = coalesce(new.tarefa_id, old.tarefa_id);
  else
    v_plan := case when tg_op = 'DELETE' then old.planejamento_id else new.planejamento_id end;
  end if;
  select is_baseline into v_lb from public.planejamento where id = v_plan;
  -- plano removido (cascata) ou não-LB: segue
  if v_lb is null or not v_lb then return coalesce(new, old); end if;
  raise exception 'Linha de base travada é imutável — crie um plano em edição a partir dela';
end $function$;

drop trigger if exists trg_lb_imutavel_indireto on public.planejamento_tarefa_indireto;
create trigger trg_lb_imutavel_indireto before insert or delete or update on public.planejamento_tarefa_indireto
  for each row execute function public.fn_lb_imutavel_generica();
drop trigger if exists trg_lb_imutavel_indireto_semana on public.planejamento_tarefa_indireto_semana;
create trigger trg_lb_imutavel_indireto_semana before insert or delete or update on public.planejamento_tarefa_indireto_semana
  for each row execute function public.fn_lb_imutavel_generica();

create or replace function public.fn_plano_dados_rev()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_plan uuid;
begin
  if coalesce(current_setting('infrawork.gravando_calculo', true), '') = '1' then return null; end if;
  if tg_table_name in ('planejamento_tarefa_equipe', 'planejamento_tarefa_indireto') then
    select planejamento_id into v_plan from public.planejamento_tarefa where id = coalesce(new.tarefa_id, old.tarefa_id);
  else
    v_plan := case when tg_op = 'DELETE' then old.planejamento_id else new.planejamento_id end;
  end if;
  update public.planejamento set dados_rev = dados_rev + 1 where id = v_plan and not is_baseline;
  return null;
end $function$;

drop trigger if exists trg_rev_indireto on public.planejamento_tarefa_indireto;
create trigger trg_rev_indireto after insert or delete or update on public.planejamento_tarefa_indireto
  for each row execute function public.fn_plano_dados_rev();

-- ── 6. Gravação do cálculo: o perfil semanal do indireto só quando a chave vem ───────────────────────────────
-- Corpo da base, com: (a) "indiretos_semana" gravado só se veio; (b) sem essa chave (navegador antigo), a tarefa
-- mês a mês não tem datas, quantidade, custo e receita regravados (o motor antigo a trataria como contínua).
create or replace function public.planejamento_gravar_calculo(_planejamento_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare p record; n_t int; n_l int; n_w int; n_d int; n_s int; n_i int := null; v_novo boolean;
begin
  select id, obra_id, is_baseline, dados_rev into p from public.planejamento where id = _planejamento_id;
  if p.id is null then raise exception 'Plano não encontrado'; end if;
  if not public.pode_planejar_obra(p.obra_id) then raise exception 'Sem permissão para planejar esta obra'; end if;
  if p.is_baseline then raise exception 'Linha de base travada não recebe novo cálculo'; end if;
  perform pg_advisory_xact_lock(hashtext('plan-calc:' || _planejamento_id::text));
  -- relê depois da trava
  select dados_rev into p.dados_rev from public.planejamento where id = _planejamento_id;
  if (_dados->>'dados_rev')::bigint is distinct from p.dados_rev then
    return jsonb_build_object('ok', false, 'motivo', 'desatualizado', 'dados_rev', p.dados_rev);
  end if;
  -- navegador que conhece o indireto mês a mês
  v_novo := _dados ? 'indiretos_semana';

  perform set_config('infrawork.gravando_calculo', '1', true);

  update public.planejamento_tarefa t set
    inicio_em = x.inicio_em, fim_em = x.fim_em,
    data_inicio = x.data_inicio, data_fim = x.data_fim,
    duracao_dias_uteis_calc = x.duracao_dias_uteis,
    folga_total_h = x.folga_total_h, folga_livre_h = x.folga_livre_h,
    is_critico = x.critico, restricao_limite = x.restricao_limite, violacoes = x.violacoes,
    -- indiretos: a quantidade é o número de períodos cobertos (como no motor antigo)
    quantidade_alocada = coalesce(x.quantidade, t.quantidade_alocada)
  from jsonb_to_recordset(coalesce(_dados->'tarefas', '[]'::jsonb)) as x(
    id uuid, inicio_em timestamp, fim_em timestamp, data_inicio date, data_fim date, duracao_dias_uteis numeric,
    folga_total_h numeric, folga_livre_h numeric, critico boolean,
    restricao_limite text, violacoes jsonb, quantidade numeric)
  where t.id = x.id and t.planejamento_id = _planejamento_id
    and (v_novo or not exists (select 1 from public.planejamento_tarefa_indireto i
                                where i.tarefa_id = t.id and i.distribuicao = 'analitico'));
  get diagnostics n_t = row_count;

  update public.planejamento_tarefa_local l set inicio_em = x.inicio_em, fim_em = x.fim_em
    from jsonb_to_recordset(coalesce(_dados->'locais', '[]'::jsonb)) as x(id uuid, inicio_em timestamp, fim_em timestamp)
   where l.id = x.id and l.planejamento_id = _planejamento_id;
  get diagnostics n_l = row_count;

  delete from public.planejamento_tarefa_wp where planejamento_id = _planejamento_id;
  insert into public.planejamento_tarefa_wp (planejamento_id, tarefa_id, local_id, ordem, trecho_id, inicio_m, fim_m, quantidade, inicio_em, fim_em)
  select _planejamento_id, x.tarefa_id, x.local_id, x.ordem, x.trecho_id, x.inicio_m, x.fim_m, x.quantidade, x.inicio_em, x.fim_em
    from jsonb_to_recordset(coalesce(_dados->'wps', '[]'::jsonb)) as x(
      tarefa_id uuid, local_id uuid, ordem int, trecho_id uuid, inicio_m numeric, fim_m numeric, quantidade numeric,
      inicio_em timestamp, fim_em timestamp)
    join public.planejamento_tarefa t on t.id = x.tarefa_id and t.planejamento_id = _planejamento_id;
  get diagnostics n_w = row_count;

  delete from public.planejamento_tarefa_perfil_dia d using public.planejamento_tarefa t
   where t.id = d.tarefa_id and t.planejamento_id = _planejamento_id;
  insert into public.planejamento_tarefa_perfil_dia (tarefa_id, dia, quantidade)
  select x.tarefa_id, x.dia, x.quantidade
    from jsonb_to_recordset(coalesce(_dados->'perfil_dia', '[]'::jsonb)) as x(tarefa_id uuid, dia date, quantidade numeric)
    join public.planejamento_tarefa t on t.id = x.tarefa_id and t.planejamento_id = _planejamento_id
   where x.quantidade <> 0;
  get diagnostics n_d = row_count;

  delete from public.planejamento_tarefa_perfil_semana s using public.planejamento_tarefa t
   where t.id = s.tarefa_id and t.planejamento_id = _planejamento_id;
  insert into public.planejamento_tarefa_perfil_semana (tarefa_id, semana_segunda, quantidade_planejada)
  select x.tarefa_id, x.semana_segunda, x.quantidade
    from jsonb_to_recordset(coalesce(_dados->'perfil_semana', '[]'::jsonb)) as x(tarefa_id uuid, semana_segunda date, quantidade numeric)
    join public.planejamento_tarefa t on t.id = x.tarefa_id and t.planejamento_id = _planejamento_id
   where x.quantidade <> 0;
  get diagnostics n_s = row_count;

  -- indiretos: janela pelas diretas e custo/receita do período (calculados no cliente, como o motor antigo fazia)
  update public.planejamento_tarefa_indireto i set
    custo_total_calc = x.custo_total_calc, receita_total_calc = x.receita_total_calc,
    custo_taxas_calc = x.custo_taxas_calc, periodos_calc = x.periodos_calc
    from jsonb_to_recordset(coalesce(_dados->'indiretos', '[]'::jsonb)) as x(
      tarefa_id uuid, custo_total_calc numeric, receita_total_calc numeric, custo_taxas_calc numeric, periodos_calc numeric)
    join public.planejamento_tarefa t on t.id = x.tarefa_id and t.planejamento_id = _planejamento_id
   where i.tarefa_id = x.tarefa_id and (v_novo or i.distribuicao <> 'analitico');

  -- indireto mês a mês: custo e receita por semana (só quem manda a chave)
  if v_novo then
    delete from public.planejamento_tarefa_indireto_semana s using public.planejamento_tarefa t
     where t.id = s.tarefa_id and t.planejamento_id = _planejamento_id;
    insert into public.planejamento_tarefa_indireto_semana (tarefa_id, semana_segunda, custo, receita)
    select x.tarefa_id, x.semana_segunda, coalesce(x.custo, 0), coalesce(x.receita, 0)
      from jsonb_to_recordset(coalesce(_dados->'indiretos_semana', '[]'::jsonb)) as x(
        tarefa_id uuid, semana_segunda date, custo numeric, receita numeric)
      join public.planejamento_tarefa t on t.id = x.tarefa_id and t.planejamento_id = _planejamento_id
     where coalesce(x.custo, 0) <> 0 or coalesce(x.receita, 0) <> 0;
    get diagnostics n_i = row_count;
  end if;

  update public.planejamento set
    calculo_rev = dados_rev, calculado_em = now(), recalculo_pendente = false,
    calculo_aviso = nullif(_dados->>'aviso', '')
   where id = _planejamento_id;

  if (_dados->>'data_fim_obra') is not null then
    update public.obras set data_fim_planejada = (_dados->>'data_fim_obra')::date where id = p.obra_id;
  end if;

  perform set_config('infrawork.gravando_calculo', '', true);
  return jsonb_build_object('ok', true, 'tarefas', n_t, 'locais', n_l, 'wps', n_w, 'perfil_dia', n_d,
                            'perfil_semana', n_s, 'indiretos_semana', n_i);
end $function$;

-- ── 7. Cópia do plano: a distribuição do indireto segue o modo atual do item ─────────────────────────────────
-- Corpo da 0066, com o ajuste do indireto (ver o cabeçalho).
create or replace function public.planejamento_copiar(_origem_id uuid, _nome text, _inicio date default null::date)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare o record; v_novo uuid; n_t int := 0; n_d int := 0; k int; nv int; n_aj int := 0; n_rm int := 0;
begin
  if public.auth_role() not in ('god', 'adm', 'engenheiro') then raise exception 'Sem permissão para criar planos'; end if;
  select * into o from public.planejamento where id = _origem_id;
  if o.id is null then raise exception 'Plano de origem não encontrado'; end if;
  if not public.pode_planejar_obra(o.obra_id) then raise exception 'Sem permissão para planejar esta obra'; end if;
  if coalesce(btrim(_nome), '') = '' then raise exception 'Informe o nome do plano'; end if;
  if exists (select 1 from public.planejamento where obra_id = o.obra_id and not is_baseline) then
    raise exception 'Já existe um plano em edição nesta obra — trave-o como linha de base ou exclua-o antes.';
  end if;
  if exists (select 1 from public.planejamento where obra_id = o.obra_id and nome = btrim(_nome)) then
    raise exception 'Já existe um plano com o nome "%" nesta obra.', btrim(_nome);
  end if;

  insert into public.planejamento (obra_id, nome, descricao, is_baseline, status, data_referencia_inicio, prazo, calendario_id, modo, data_date, criado_por)
  values (o.obra_id, btrim(_nome), o.descricao, false, 'ativo', coalesce(_inicio, o.data_referencia_inicio), o.prazo, o.calendario_id, o.modo, o.data_date, auth.uid())
  returning id into v_novo;

  create temporary table if not exists _mapa_tarefa (velho uuid primary key, novo uuid not null) on commit drop;
  truncate _mapa_tarefa;
  insert into _mapa_tarefa (velho, novo) select id, gen_random_uuid() from public.planejamento_tarefa where planejamento_id = _origem_id;

  -- indireto que hoje é mês a mês: uma tarefa só (a primeira do item); as outras do mesmo item ficam fora
  delete from _mapa_tarefa m
   using (select t.id, row_number() over (partition by t.item_orcamentario_id order by t.nivel, t.ordem, t.id) as n
            from public.planejamento_tarefa t
            join public.item_orcamentario io on io.id = t.item_orcamentario_id
            join public.indireto_item ii on ii.id = io.indireto_id
           where t.planejamento_id = _origem_id and t.tipo_no = 'tarefa' and ii.modo = 'analitico') x
   where m.velho = x.id and x.n > 1;
  get diagnostics n_rm = row_count;

  for nv in select distinct nivel from public.planejamento_tarefa where planejamento_id = _origem_id order by nivel loop
    insert into public.planejamento_tarefa (
      id, planejamento_id, item_orcamentario_id, tipo_no, parent_id, nivel, codigo_eap, nome_custom, quantidade_alocada, notas, ordem,
      prioridade, asap, inicio_dia, sentido, restricao_inicio, restricao_inicio_em, restricao_fim, restricao_fim_em, coef_producao,
      qtd_equipes, calendario_id, derivar_predecessoras, aparencia, inicio_em)
    select m.novo, v_novo, t.item_orcamentario_id, t.tipo_no, pm.novo, t.nivel, t.codigo_eap, t.nome_custom, t.quantidade_alocada, t.notas, t.ordem,
           t.prioridade, t.asap, t.inicio_dia, t.sentido, t.restricao_inicio, t.restricao_inicio_em, t.restricao_fim, t.restricao_fim_em, t.coef_producao,
           t.qtd_equipes, t.calendario_id, t.derivar_predecessoras, t.aparencia, t.inicio_em
      from public.planejamento_tarefa t
      join _mapa_tarefa m on m.velho = t.id
      left join _mapa_tarefa pm on pm.velho = t.parent_id
     where t.planejamento_id = _origem_id and t.nivel = nv and t.tipo_no in ('tarefa', 'grupo');
    get diagnostics k = row_count;
    n_t := n_t + k;
  end loop;

  -- locais "do template" que ficaram indisponíveis viram manuais (a cópia não pode falhar por isso)
  perform set_config('infrawork.copia_plano', '1', true);
  insert into public.planejamento_tarefa_local (tarefa_id, planejamento_id, ordem, trecho_id, inicio_m, fim_m, quantidade, qtd_origem)
  select m.novo, v_novo, l.ordem, l.trecho_id, l.inicio_m, l.fim_m, l.quantidade, l.qtd_origem
    from public.planejamento_tarefa_local l join _mapa_tarefa m on m.velho = l.tarefa_id
   where l.planejamento_id = _origem_id
   order by l.tarefa_id, l.ordem;
  perform set_config('infrawork.copia_plano', '', true);

  insert into public.planejamento_dependencia (planejamento_id, predecessora_id, sucessora_id, tipo, origem, atraso_min, atraso_max, dias_uteis, aparencia)
  select v_novo, a.novo, b.novo, d.tipo, d.origem, d.atraso_min, d.atraso_max, d.dias_uteis, d.aparencia
    from public.planejamento_dependencia d
    join _mapa_tarefa a on a.velho = d.predecessora_id
    join _mapa_tarefa b on b.velho = d.sucessora_id
   where d.planejamento_id = _origem_id;
  get diagnostics n_d = row_count;

  insert into public.planejamento_tarefa_equipe (tarefa_id, equipe_id, qtd_equipes)
  select m.novo, e.equipe_id, e.qtd_equipes
    from public.planejamento_tarefa_equipe e join _mapa_tarefa m on m.velho = e.tarefa_id;

  -- distribuição pelo modo atual do item: analítico → mês a mês; mês a mês de item que voltou a valor fechado →
  -- parcela de 100% da obra inteira (o valor do item passou a ser o total)
  select count(*) into n_aj
    from public.planejamento_tarefa_indireto i
    join _mapa_tarefa m on m.velho = i.tarefa_id
    join public.planejamento_tarefa t on t.id = i.tarefa_id
    left join public.item_orcamentario io on io.id = t.item_orcamentario_id
    left join public.indireto_item ii on ii.id = io.indireto_id
   where (coalesce(ii.modo, '') = 'analitico') <> (i.distribuicao = 'analitico');

  insert into public.planejamento_tarefa_indireto (
    tarefa_id, custo_periodicidade, custo_unitario, receita_modo, receita_unitaria, receita_percentual,
    offset_dias_antes, offset_dias_depois, receita_extrapola, aplica_taxas, taxa_regime_id,
    distribuicao, parcela_percentual, parcela_ancora, parcela_dias)
  select m.novo, i.custo_periodicidade,
         case when x.ana then null else i.custo_unitario end,
         i.receita_modo,
         case when x.ana then null else i.receita_unitaria end,
         i.receita_percentual,
         case when x.ana then 0 else i.offset_dias_antes end,
         case when x.ana then 0 else i.offset_dias_depois end,
         i.receita_extrapola, i.aplica_taxas, i.taxa_regime_id,
         case when x.ana then 'analitico' when i.distribuicao = 'analitico' then 'parcela' else i.distribuicao end,
         case when x.ana then null when i.distribuicao = 'analitico' then 1 else i.parcela_percentual end,
         case when x.ana then null when i.distribuicao = 'analitico' then 'inicio' else i.parcela_ancora end,
         case when x.ana then null when i.distribuicao = 'analitico' then 99999 else i.parcela_dias end
    from public.planejamento_tarefa_indireto i
    join _mapa_tarefa m on m.velho = i.tarefa_id
    join public.planejamento_tarefa t on t.id = i.tarefa_id
    left join public.item_orcamentario io on io.id = t.item_orcamentario_id
    left join public.indireto_item ii on ii.id = io.indireto_id
   cross join lateral (select coalesce(ii.modo, '') = 'analitico' as ana) x;

  insert into public.planejamento_marco (planejamento_id, nome, descricao, inicio, fim, filtro_servicos, servicos, filtro_recursos, recursos,
                                         filtro_estacas, faixas, incluidas, excluidas, aparencia, ordem)
  select v_novo, mc.nome, mc.descricao, mc.inicio, mc.fim, mc.filtro_servicos, mc.servicos, mc.filtro_recursos, mc.recursos,
         mc.filtro_estacas, mc.faixas,
         coalesce((select array_agg(m.novo) from unnest(mc.incluidas) x join _mapa_tarefa m on m.velho = x), '{}'),
         coalesce((select array_agg(m.novo) from unnest(mc.excluidas) x join _mapa_tarefa m on m.velho = x), '{}'),
         mc.aparencia, mc.ordem
    from public.planejamento_marco mc where mc.planejamento_id = _origem_id;

  insert into public.planejamento_recurso_limite (planejamento_id, recurso_id, grupo_id, maximo)
  select v_novo, l.recurso_id, m.novo, l.maximo
    from public.planejamento_recurso_limite l left join _mapa_tarefa m on m.velho = l.grupo_id
   where l.planejamento_id = _origem_id and (l.grupo_id is null or m.novo is not null);

  return jsonb_build_object('ok', true, 'novo_id', v_novo, 'tarefas_copiadas', n_t, 'dependencias_copiadas', n_d,
                            'tarefas_ajustadas', 0, 'indiretos_ajustados', n_aj, 'indiretos_removidos', n_rm);
end $function$;

-- ── 8. A view do plano: a composição (viva ou congelada) e o perfil semanal do indireto, no fim ──────────────
create or replace view public.vw_planejamento_tarefa_completa with (security_invoker=true) as
 SELECT t.id,
    t.planejamento_id,
    t.item_orcamentario_id,
    t.data_inicio,
    t.data_fim,
    t.duracao_dias_uteis_calc,
    t.notas,
    t.ordem,
    t.created_at,
    t.updated_at,
    t.tipo_no,
    t.parent_id,
    t.nivel,
    t.codigo_eap,
    t.nome_custom,
    t.quantidade_alocada,
    t.is_critico,
    p.obra_id,
    p.is_baseline,
    p.status AS planejamento_status,
    p.data_date AS planejamento_data_date,
    i.codigo AS servico_grupo_codigo,
    i.descricao AS servico_grupo_descricao,
    (COALESCE(pr.item_quantidade, i.quantidade_referencia))::numeric(14,4) AS quantidade_referencia,
    i.servico_id,
    i.indireto_id,
    i.unidade_referencia AS unidade_referencia_item,
    (COALESCE(pr.item_custo_unit, i.custo_unitario_calc))::numeric(14,4) AS custo_unitario_item,
        CASE
            WHEN (i.tipo = 'receita'::text) THEN i.venda_unitaria
            WHEN ((i.tipo = 'servico_grupo'::text) AND (COALESCE(pr.item_quantidade, i.quantidade_referencia) > (0)::numeric)) THEN ((COALESCE(pr.item_venda_total, i.venda_total_calc) / COALESCE(pr.item_quantidade, i.quantidade_referencia)))::numeric(18,4)
            ELSE NULL::numeric
        END AS venda_unitaria_item,
    (COALESCE(pr.item_venda_total, i.venda_total_calc))::numeric(14,2) AS venda_total_item,
    s.codigo AS servico_codigo,
    s.nome AS servico_nome,
    s.unidade AS unidade_servico,
    snap.cpu_id AS cpu_id_origem,
    COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) AS producao_diaria_qtde,
    snap.producao_diaria_unidade,
    (COALESCE(pr.item_custo_unit, snap.custo_unit))::numeric(14,4) AS custo_unit_snapshot,
    COALESCE(pr.producao_diaria_efetiva, ((COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) * (t.qtd_equipes)::numeric) * t.coef_producao)) AS producao_diaria_efetiva,
    (i.indireto_id IS NOT NULL) AS is_indireto,
        CASE
            WHEN ((i.indireto_id IS NOT NULL) AND (pti.tarefa_id IS NOT NULL)) THEN jsonb_build_object('custo_periodicidade', pti.custo_periodicidade, 'custo_unitario', pti.custo_unitario, 'receita_modo', pti.receita_modo, 'receita_unitaria', pti.receita_unitaria, 'receita_percentual', pti.receita_percentual, 'offset_dias_antes', pti.offset_dias_antes, 'offset_dias_depois', pti.offset_dias_depois, 'receita_extrapola', pti.receita_extrapola, 'aplica_taxas', pti.aplica_taxas, 'taxa_regime_id', pti.taxa_regime_id, 'periodos_calc', pti.periodos_calc, 'distribuicao', pti.distribuicao, 'parcela_percentual', pti.parcela_percentual, 'parcela_ancora', pti.parcela_ancora, 'parcela_dias', pti.parcela_dias)
            ELSE NULL::jsonb
        END AS indireto_config,
        CASE
            WHEN (i.indireto_id IS NOT NULL) THEN (COALESCE(pti.custo_total_calc, (0)::numeric))::numeric(18,2)
            WHEN ((COALESCE(pr.item_custo_unit, snap.custo_unit) IS NOT NULL) AND (t.quantidade_alocada IS NOT NULL)) THEN ((COALESCE(pr.item_custo_unit, snap.custo_unit) * t.quantidade_alocada))::numeric(18,2)
            ELSE (0)::numeric(18,2)
        END AS custo_total_calc,
        CASE
            WHEN (i.indireto_id IS NOT NULL) THEN (COALESCE(pti.receita_total_calc, (0)::numeric))::numeric(18,2)
            WHEN ((i.tipo = 'servico_grupo'::text) AND (COALESCE(pr.item_quantidade, i.quantidade_referencia) > (0)::numeric) AND (t.quantidade_alocada IS NOT NULL)) THEN (((COALESCE(pr.item_venda_total, i.venda_total_calc) / COALESCE(pr.item_quantidade, i.quantidade_referencia)) * t.quantidade_alocada))::numeric(18,2)
            WHEN ((i.tipo = 'receita'::text) AND (i.venda_unitaria IS NOT NULL) AND (t.quantidade_alocada IS NOT NULL)) THEN ((i.venda_unitaria * t.quantidade_alocada))::numeric(18,2)
            ELSE (0)::numeric(18,2)
        END AS receita_total_calc,
        CASE
            WHEN (i.indireto_id IS NOT NULL) THEN pti.custo_taxas_calc
            ELSE NULL::numeric
        END AS custo_taxas_calc,
        CASE
            WHEN ((COALESCE(pr.item_custo_unit, snap.custo_unit) IS NOT NULL) AND (t.quantidade_alocada IS NOT NULL)) THEN ((COALESCE(pr.item_custo_unit, snap.custo_unit) * t.quantidade_alocada))::numeric(14,2)
            ELSE (0)::numeric(14,2)
        END AS custo_total_tarefa,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'cor', e.cor, 'tipo', e.tipo, 'ordem', e.ordem, 'qtd_equipes', pte.qtd_equipes, 'producao_diaria_efetiva', ((COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) * (t.qtd_equipes)::numeric) * t.coef_producao)) ORDER BY e.ordem, e.nome) AS jsonb_agg
           FROM (planejamento_tarefa_equipe pte
             JOIN equipe e ON ((e.id = pte.equipe_id)))
          WHERE (pte.tarefa_id = t.id)), '[]'::jsonb) AS equipes,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', d.id, 'predecessora_id', d.predecessora_id, 'tipo', d.tipo, 'origem', d.origem, 'atraso_min', d.atraso_min, 'atraso_max', d.atraso_max, 'dias_uteis', d.dias_uteis)) AS jsonb_agg
           FROM planejamento_dependencia d
          WHERE (d.sucessora_id = t.id)), '[]'::jsonb) AS predecessoras,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', d.id, 'sucessora_id', d.sucessora_id, 'tipo', d.tipo, 'origem', d.origem, 'atraso_min', d.atraso_min, 'atraso_max', d.atraso_max, 'dias_uteis', d.dias_uteis)) AS jsonb_agg
           FROM planejamento_dependencia d
          WHERE (d.predecessora_id = t.id)), '[]'::jsonb) AS sucessoras,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('semana_segunda', ps.semana_segunda, 'quantidade_planejada', ps.quantidade_planejada) ORDER BY ps.semana_segunda) AS jsonb_agg
           FROM planejamento_tarefa_perfil_semana ps
          WHERE (ps.tarefa_id = t.id)), '[]'::jsonb) AS perfil_semanas,
    t.prioridade,
    t.asap,
    t.inicio_dia,
    t.sentido,
    t.restricao_inicio,
    t.restricao_inicio_em,
    t.restricao_fim,
    t.restricao_fim_em,
    t.coef_producao,
    t.qtd_equipes,
    t.calendario_id,
    t.derivar_predecessoras,
    t.aparencia,
    t.inicio_em,
    t.fim_em,
    t.folga_total_h,
    t.folga_livre_h,
    t.restricao_limite,
    t.violacoes,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', l.id, 'ordem', l.ordem, 'trecho_id', l.trecho_id, 'inicio_m', l.inicio_m, 'fim_m', l.fim_m, 'quantidade', l.quantidade, 'qtd_origem', l.qtd_origem, 'inicio_em', l.inicio_em, 'fim_em', l.fim_em, 'trecho_nome', tr.nome, 'trecho_tipo', tr.tipo, 'trecho_disponivel',
                CASE
                    WHEN ((l.trecho_id IS NOT NULL) AND (t.item_orcamentario_id IS NOT NULL)) THEN trecho_servico_disponivel(l.trecho_id, t.item_orcamentario_id)
                    ELSE false
                END) ORDER BY l.ordem, l.inicio_m) AS jsonb_agg
           FROM (planejamento_tarefa_local l
             LEFT JOIN obra_trecho tr ON ((tr.id = l.trecho_id)))
          WHERE (l.tarefa_id = t.id)), '[]'::jsonb) AS locais,
        CASE
            WHEN (i.indireto_id IS NULL) THEN NULL::jsonb
            WHEN p.is_baseline THEN pr.indireto_analitico
            ELSE indireto_analitico_json(i.indireto_id)
        END AS indireto_analitico,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('semana_segunda', w.semana_segunda, 'custo', w.custo, 'receita', w.receita) ORDER BY w.semana_segunda) AS jsonb_agg
           FROM planejamento_tarefa_indireto_semana w
          WHERE (w.tarefa_id = t.id)), '[]'::jsonb) AS indireto_semanas
   FROM ((((((planejamento_tarefa t
     JOIN planejamento p ON ((p.id = t.planejamento_id)))
     LEFT JOIN item_orcamentario i ON ((i.id = t.item_orcamentario_id)))
     LEFT JOIN servico s ON ((s.id = i.servico_id)))
     LEFT JOIN vw_servico_vivo snap ON ((snap.servico_id = i.servico_id)))
     LEFT JOIN planejamento_lb_premissa pr ON ((pr.tarefa_id = t.id)))
     LEFT JOIN planejamento_tarefa_indireto pti ON ((pti.tarefa_id = t.id)));
