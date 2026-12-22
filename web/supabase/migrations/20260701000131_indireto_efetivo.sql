-- 0131 — Linhas do indireto calculadas pelo efetivo do mês: refeição pelas pessoas que comem na obra e alojamento,
-- ônibus, EPI, uniforme e exames por fator ("1 a cada N pessoas", sempre para cima).
--
-- Efetivo do mês = média de pessoas no mês (pessoas-dia ÷ dias úteis), como as planilhas de planejamento contam:
--   * diretos: a mão de obra das equipes no plano. O cálculo do plano (navegador) passa a mandar, junto com os
--     resultados, a média de cada função de mão de obra em cada mês do calendário (planejamento_efetivo_mes);
--   * indiretos: as linhas de pessoas das composições mês a mês da obra (a linha do cadastro de mão de obra conta
--     sozinha; qualquer outra linha conta quando marcada). Unidade em horas vira pessoas ÷ 220 h por mês.
--   O plano é o mesmo que dá o Mês 1 do indireto: o plano em edição mais recente; sem ele, a linha de base de
--   referência. Mês k do indireto = mês do início do plano + k − 1.
--
-- Regra na linha (indireto_insumo.regra + regra_param), com a quantidade do mês calculada pelo banco:
--   refeicao     pessoas que comem × dias por mês × percentual (almoço 100%, jantar 80%, café 100%; 26 dias)
--   por_unidade  ↑(pessoas × percentual ÷ pessoas por unidade), nunca abaixo do mínimo nos meses com gente
-- O efetivo usado fica guardado no item (indireto_item.efetivo). Quando o plano muda e o efetivo muda junto, as
-- quantidades não mudam sozinhas: a tela avisa e indireto_efetivo_aplicar refaz a conta com o efetivo de agora.
-- Quem não come na obra fica de fora só da refeição: recurso.come_na_obra (funções diretas) e
-- indireto_insumo.come_na_obra (linhas do indireto).

-- ── 1. Efetivo direto do plano ───────────────────────────────────────────────────────────────────────────────

create table if not exists public.planejamento_efetivo_mes (
  planejamento_id uuid not null references public.planejamento(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  recurso_id uuid not null references public.recurso(id) on delete cascade,
  mes date not null,
  pessoas numeric(14,6) not null,
  primary key (planejamento_id, recurso_id, mes),
  constraint chk_planejamento_efetivo_mes check (mes = date_trunc('month', mes)::date and pessoas > 0)
);
create index if not exists idx_planejamento_efetivo_mes_obra on public.planejamento_efetivo_mes (obra_id);
create index if not exists idx_planejamento_efetivo_mes_recurso on public.planejamento_efetivo_mes (recurso_id);

comment on table public.planejamento_efetivo_mes is
  'Média de pessoas de cada função de mão de obra das equipes em cada mês do calendário (pessoas-dia ÷ dias úteis), gravada com o cálculo do plano (planejamento_gravar_calculo).';

alter table public.planejamento_efetivo_mes enable row level security;
drop policy if exists planejamento_efetivo_mes_select on public.planejamento_efetivo_mes;
create policy planejamento_efetivo_mes_select on public.planejamento_efetivo_mes for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
revoke all on table public.planejamento_efetivo_mes from anon, authenticated;
grant select on table public.planejamento_efetivo_mes to authenticated;

-- ── 2. Quem come na obra, a regra da linha e o efetivo usado ─────────────────────────────────────────────────

alter table public.recurso add column if not exists come_na_obra boolean not null default true;
comment on column public.recurso.come_na_obra is
  'Falso = a função não come na obra: fica fora das refeições calculadas pelo efetivo (linhas do indireto com regra "refeicao").';

alter table public.indireto_insumo
  add column if not exists regra text,
  add column if not exists regra_param jsonb,
  add column if not exists conta_efetivo boolean,
  add column if not exists come_na_obra boolean not null default true;

alter table public.indireto_insumo
  drop constraint if exists chk_indireto_insumo_regra,
  add constraint chk_indireto_insumo_regra check (
    (regra is null and regra_param is null)
    or (regra in ('refeicao', 'por_unidade') and jsonb_typeof(regra_param) = 'object'));

comment on column public.indireto_insumo.regra is
  'Linha calculada pelo efetivo do mês: refeicao (pessoas que comem × dias × %) ou por_unidade (↑ pessoas × % ÷ N, com mínimo). Null = quantidade digitada.';
comment on column public.indireto_insumo.regra_param is
  'Parâmetros da regra: refeicao {dias_mes, percentual}; por_unidade {pessoas_por_unidade, percentual, minimo}.';
comment on column public.indireto_insumo.conta_efetivo is
  'A linha é de pessoas e entra no efetivo do mês. Null = automático (a linha do cadastro de mão de obra conta).';
comment on column public.indireto_insumo.come_na_obra is
  'Falso = as pessoas desta linha não comem na obra (ficam fora das refeições).';

alter table public.indireto_item
  add column if not exists efetivo jsonb,
  add column if not exists efetivo_em timestamptz;
comment on column public.indireto_item.efetivo is
  'Efetivo usado pelas linhas com regra: {plano_id, calculado_em, meses: {"k": {todos, comem}}}. Muda só por indireto_efetivo_aplicar e indireto_grade_salvar.';

-- o efetivo usado também é guardado pelas funções do indireto (corpo da 0076 com as colunas novas)
create or replace function public.fn_indireto_item_guarda()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.excluindo_obra() or coalesce(current_setting('infrawork.indireto_rpc', true), '') = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.grade_rev := 0;
    new.efetivo := null;
    new.efetivo_em := null;
    if new.modo = 'analitico' then
      -- nasce vazio: o total é a soma da grade
      new.valor_total := 0;
      new.meses := coalesce(new.meses, public.fn_indireto_meses_padrao(new.obra_id));
    elsif new.modo = 'valor' and new.meses is not null then
      raise exception 'O número de meses só vale para o indireto em composição mês a mês (modo "analitico").'
        using errcode = '23514';
    end if;
    return new;
  end if;
  if new.modo is distinct from old.modo or new.meses is distinct from old.meses
     or new.grade_rev is distinct from old.grade_rev
     or new.efetivo is distinct from old.efetivo or new.efetivo_em is distinct from old.efetivo_em then
    raise exception 'O modo, os meses, a versão da grade e o efetivo do indireto só mudam por indireto_definir_modo, indireto_grade_salvar e indireto_efetivo_aplicar.'
      using errcode = '23514';
  end if;
  if old.modo = 'analitico' and new.valor_total is distinct from old.valor_total then
    raise exception 'O total deste indireto é a soma da composição mês a mês: altere as quantidades na grade.'
      using errcode = '23514';
  end if;
  return new;
end $function$;

-- ── 3. O efetivo do mês da obra ──────────────────────────────────────────────────────────────────────────────
-- {"plano": {id, nome, calculado_em, linha_de_base, ancora: "AAAA-MM"} | null,
--  "meses": {"k": {diretos, indiretos, todos, comem}}}   (só os meses com gente, k de 1 a 120)
-- Lê com a permissão de quem chama (as tabelas têm RLS); as funções do indireto chamam com a do dono.
create or replace function public.fn_indireto_efetivo(_obra_id uuid)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with pl as (
    select p.id, p.nome, p.calculado_em, p.is_baseline,
           date_trunc('month', p.data_referencia_inicio)::date as ancora
      from public.planejamento p
     where p.id = coalesce((select e.id from public.planejamento e
                             where e.obra_id = _obra_id and not e.is_baseline
                             order by e.created_at desc limit 1),
                           public.planejamento_referencia(_obra_id))
  ),
  dir as (
    select (extract(year from m.mes)::int - extract(year from pl.ancora)::int) * 12
           + extract(month from m.mes)::int - extract(month from pl.ancora)::int + 1 as k,
           m.pessoas, r.come_na_obra as come
      from pl
      join public.planejamento_efetivo_mes m on m.planejamento_id = pl.id
      join public.recurso r on r.id = m.recurso_id
  ),
  ind as (
    select m.mes::int as k,
           case when lower(btrim(coalesce(r.unidade, s.unidade))) in ('h', 'hr', 'hrs', 'hora', 'horas')
                then round(m.quantidade / 220, 6) else m.quantidade end as pessoas,
           s.come_na_obra as come
      from public.indireto_item i
      join public.indireto_insumo s on s.indireto_id = i.id
      left join public.recurso r on r.id = s.recurso_id
      join public.indireto_insumo_mes m on m.insumo_id = s.id
     where i.obra_id = _obra_id and i.modo = 'analitico' and s.regra is null
       and coalesce(s.conta_efetivo, r.grupo = 'MO', false)
  ),
  meses as (
    select k, sum(d) as d, sum(i) as i, sum(c) as c
      from (select k, pessoas as d, 0::numeric as i, case when come then pessoas else 0 end as c from dir
            union all
            select k, 0, pessoas, case when come then pessoas else 0 end from ind) x
     where k between 1 and 120
     group by k
  )
  select jsonb_build_object(
    'plano', (select jsonb_build_object('id', id, 'nome', nome, 'calculado_em', calculado_em,
                                        'linha_de_base', is_baseline, 'ancora', to_char(ancora, 'YYYY-MM'))
                from pl),
    'meses', coalesce((select jsonb_object_agg(k::text, jsonb_build_object(
                                 'diretos', trim_scale(round(d, 6)),
                                 'indiretos', trim_scale(round(i, 6)),
                                 'todos', trim_scale(round(d + i, 6)),
                                 'comem', trim_scale(round(c, 6))))
                         from meses where round(d + i, 6) > 0), '{}'::jsonb))
$function$;

-- O que o item guarda do efetivo: o plano e, por mês, todos e os que comem.
create or replace function public.fn_indireto_efetivo_retrato(_ef jsonb)
returns jsonb
language sql
immutable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'plano_id', _ef->'plano'->'id',
    'calculado_em', _ef->'plano'->'calculado_em',
    'meses', coalesce((select jsonb_object_agg(t.k, jsonb_build_object('todos', t.v->'todos', 'comem', t.v->'comem'))
                         from jsonb_each(coalesce(_ef->'meses', '{}'::jsonb)) t(k, v)), '{}'::jsonb))
$function$;

-- ── 4. A conta da regra ──────────────────────────────────────────────────────────────────────────────────────

-- Valida e completa os parâmetros com os padrões. Erro com o rótulo da linha.
create or replace function public.fn_indireto_regra_param(_regra text, _param jsonb, _rotulo text)
returns jsonb
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  p jsonb;
  v_dias numeric; v_pct numeric; v_n numeric; v_min numeric;
begin
  if _regra is null then return null; end if;
  if _param is not null and jsonb_typeof(_param) not in ('object', 'null') then
    raise exception 'Linha "%": os parâmetros da regra devem ser um objeto', _rotulo using errcode = '22023';
  end if;
  p := case when jsonb_typeof(_param) = 'object' then _param else '{}'::jsonb end;
  if exists (select 1 from jsonb_each(p) t
              where t.key in ('dias_mes', 'percentual', 'pessoas_por_unidade', 'minimo')
                and jsonb_typeof(t.value) not in ('number', 'null')) then
    raise exception 'Linha "%": os parâmetros da regra são números', _rotulo using errcode = '22023';
  end if;
  v_pct := coalesce((p->>'percentual')::numeric, 100);
  if v_pct < 0 or v_pct > 1000 then
    raise exception 'Linha "%": o percentual do efetivo fica entre 0 e 1000', _rotulo using errcode = '22023';
  end if;
  if _regra = 'refeicao' then
    v_dias := coalesce((p->>'dias_mes')::numeric, 26);
    if v_dias <= 0 or v_dias > 31 then
      raise exception 'Linha "%": os dias por mês ficam entre 1 e 31', _rotulo using errcode = '22023';
    end if;
    return jsonb_build_object('dias_mes', trim_scale(v_dias), 'percentual', trim_scale(v_pct));
  elsif _regra = 'por_unidade' then
    v_n := coalesce((p->>'pessoas_por_unidade')::numeric, 10);
    v_min := coalesce((p->>'minimo')::numeric, 0);
    if v_n <= 0 or v_n > 100000 then
      raise exception 'Linha "%": informe quantas pessoas cabem em uma unidade (maior que zero)', _rotulo
        using errcode = '22023';
    end if;
    if v_min < 0 or v_min > 100000 or v_min <> trunc(v_min) then
      raise exception 'Linha "%": o mínimo de unidades é um número inteiro, zero ou mais', _rotulo using errcode = '22023';
    end if;
    return jsonb_build_object('pessoas_por_unidade', trim_scale(v_n), 'percentual', trim_scale(v_pct),
                              'minimo', trim_scale(v_min));
  end if;
  raise exception 'Linha "%": regra inválida (%). Use "refeicao" ou "por_unidade"', _rotulo, _regra
    using errcode = '22023';
end $function$;

-- Quantidade do mês pela regra. A mesma conta está em web/src/lib/indireto/efetivo.ts (prévia da tela).
create or replace function public.fn_indireto_regra_qtd(_regra text, _param jsonb, _todos numeric, _comem numeric)
returns numeric
language sql
immutable
set search_path to 'public'
as $function$
  select case
    when _regra = 'refeicao' then
      round(greatest(coalesce(_comem, 0), 0) * (_param->>'dias_mes')::numeric * (_param->>'percentual')::numeric / 100, 6)
    when _regra = 'por_unidade' then
      case when coalesce(_todos, 0) <= 0 then 0
           else greatest(ceil(round(_todos * (_param->>'percentual')::numeric / 100
                                    / (_param->>'pessoas_por_unidade')::numeric, 6)),
                         coalesce((_param->>'minimo')::numeric, 0)) end
  end
$function$;

-- Refaz as células das linhas com regra (todas, ou só as listadas) com o efetivo dado ({"k": {todos, comem}}).
create or replace function public.fn_indireto_aplicar_regras(_indireto_id uuid, _meses jsonb, _so uuid[] default null)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_obra uuid; v_n integer; n integer;
begin
  select obra_id, meses into v_obra, v_n from public.indireto_item where id = _indireto_id;
  delete from public.indireto_insumo_mes m
   using public.indireto_insumo s
   where s.id = m.insumo_id and s.indireto_id = _indireto_id and s.regra is not null
     and (_so is null or s.id = any (_so));
  insert into public.indireto_insumo_mes (insumo_id, obra_id, mes, quantidade)
  select x.id, v_obra, x.k, x.q
    from (select s.id, k::smallint as k,
                 public.fn_indireto_regra_qtd(s.regra, s.regra_param,
                                              (coalesce(_meses, '{}'::jsonb) -> (k::text) ->> 'todos')::numeric,
                                              (coalesce(_meses, '{}'::jsonb) -> (k::text) ->> 'comem')::numeric) as q
            from public.indireto_insumo s
           cross join generate_series(1, coalesce(v_n, 0)) k
           where s.indireto_id = _indireto_id and s.regra is not null
             and (_so is null or s.id = any (_so))) x
   where x.q > 0;
  get diagnostics n = row_count;
  return n;
end $function$;
revoke execute on function public.fn_indireto_aplicar_regras(uuid, jsonb, uuid[]) from authenticated;

-- ── 5. Atualizar as linhas com regra pelo efetivo de agora ───────────────────────────────────────────────────
-- Devolve {ok, rev, valor_total, celulas, efetivo} ou {ok:false, motivo:'desatualizado', rev}.
create or replace function public.indireto_efetivo_aplicar(_indireto_id uuid, _rev bigint default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_obra uuid; it record; v_ret jsonb; n integer; v_flag text; v_rev bigint; v_total numeric;
begin
  select obra_id into v_obra from public.indireto_item where id = _indireto_id;
  if v_obra is null then
    raise exception 'Custo indireto não encontrado' using errcode = 'P0002';
  end if;
  if not public.pode_editar_orcamento(v_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  select id, modo, grade_rev into it from public.indireto_item where id = _indireto_id for update;
  if it.modo <> 'analitico' then
    raise exception 'Este indireto é de valor fechado: o efetivo só calcula linhas da composição mês a mês.'
      using errcode = '23514';
  end if;
  if _rev is not null and _rev <> it.grade_rev then
    return jsonb_build_object('ok', false, 'motivo', 'desatualizado', 'rev', it.grade_rev);
  end if;

  v_ret := public.fn_indireto_efetivo_retrato(public.fn_indireto_efetivo(v_obra));
  n := public.fn_indireto_aplicar_regras(_indireto_id, v_ret->'meses');

  v_flag := coalesce(current_setting('infrawork.indireto_rpc', true), '');
  perform set_config('infrawork.indireto_rpc', '1', true);
  update public.indireto_item
     set efetivo = v_ret, efetivo_em = now(), grade_rev = grade_rev + 1
   where id = _indireto_id
  returning grade_rev into v_rev;
  perform set_config('infrawork.indireto_rpc', v_flag, true);

  v_total := public.fn_indireto_recalc(_indireto_id);
  return jsonb_build_object('ok', true, 'rev', v_rev, 'valor_total', v_total, 'celulas', n, 'efetivo', v_ret);
end $function$;

-- ── 6. Leitura do efetivo (para a tela e o assistente) ───────────────────────────────────────────────────────
-- {plano, meses (o efetivo de agora), usado (o que o item guardou), usado_em, tem_regras, mudou,
--  funcoes: [diretas: recurso_id, codigo, nome, come_na_obra, pessoas_mes],
--  linhas: [linhas sem regra das composições mês a mês da obra: insumo_id, indireto_id, item, item_descricao, grupo,
--           nome, codigo, unidade, recurso_grupo, conta_efetivo, automatico, no_efetivo, come_na_obra, pessoas_mes]}
-- Com a permissão de quem chama: quem não é da obra não acha o item.
create or replace function public.indireto_efetivo_json(_indireto_id uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
declare it record; v_ef jsonb; v_ret jsonb; v_plano uuid; v_regras boolean;
begin
  select id, obra_id, efetivo, efetivo_em into it from public.indireto_item where id = _indireto_id;
  if it.id is null then
    raise exception 'Custo indireto não encontrado' using errcode = 'P0002';
  end if;
  v_ef := public.fn_indireto_efetivo(it.obra_id);
  v_ret := public.fn_indireto_efetivo_retrato(v_ef);
  v_plano := nullif(v_ef->'plano'->>'id', '')::uuid;
  v_regras := exists (select 1 from public.indireto_insumo s where s.indireto_id = it.id and s.regra is not null);
  return jsonb_build_object(
    'plano', v_ef->'plano',
    'meses', v_ef->'meses',
    'usado', it.efetivo,
    'usado_em', it.efetivo_em,
    'tem_regras', v_regras,
    'mudou', v_regras and it.efetivo is not null and (it.efetivo->'meses') is distinct from (v_ret->'meses'),
    'funcoes', coalesce((
      select jsonb_agg(x.j order by x.nome, x.id)
        from (select r.id, r.nome,
                     jsonb_build_object('recurso_id', r.id, 'codigo', r.codigo, 'nome', r.nome,
                                        'come_na_obra', r.come_na_obra,
                                        'pessoas_mes', trim_scale(round(sum(m.pessoas), 6))) as j
                from public.planejamento_efetivo_mes m
                join public.recurso r on r.id = m.recurso_id
               where m.planejamento_id = v_plano
               group by r.id, r.codigo, r.nome, r.come_na_obra) x), '[]'::jsonb),
    'linhas', coalesce((
      select jsonb_agg(x.j order by x.item, x.gordem, x.ordem, x.id)
        from (select i.codigo as item, coalesce(gp.ordem, g.ordem, -1) as gordem, s.ordem, s.id,
                     jsonb_build_object(
                       'insumo_id', s.id,
                       'indireto_id', i.id,
                       'item', i.codigo,
                       'item_descricao', i.descricao,
                       'grupo', case when g.id is null then null
                                     when gp.id is null then g.nome else gp.nome || ' › ' || g.nome end,
                       'nome', coalesce(r.nome, s.descricao),
                       'codigo', r.codigo,
                       'unidade', coalesce(r.unidade, s.unidade),
                       'recurso_grupo', r.grupo,
                       'conta_efetivo', s.conta_efetivo,
                       'automatico', coalesce(r.grupo = 'MO', false),
                       'no_efetivo', coalesce(s.conta_efetivo, r.grupo = 'MO', false),
                       'come_na_obra', s.come_na_obra,
                       'pessoas_mes', trim_scale(round(coalesce((
                          select sum(case when lower(btrim(coalesce(r.unidade, s.unidade))) in ('h', 'hr', 'hrs', 'hora', 'horas')
                                          then m.quantidade / 220 else m.quantidade end)
                            from public.indireto_insumo_mes m where m.insumo_id = s.id), 0), 6))) as j
                from public.indireto_item i
                join public.indireto_insumo s on s.indireto_id = i.id
                left join public.recurso r on r.id = s.recurso_id
                left join public.indireto_grupo g on g.id = s.grupo_id
                left join public.indireto_grupo gp on gp.id = g.parent_id
               where i.obra_id = it.obra_id and i.modo = 'analitico' and s.regra is null) x), '[]'::jsonb));
end $function$;

-- ── 7. Marcar quem entra no efetivo e quem come na obra ──────────────────────────────────────────────────────
-- _dados = {"recursos": [{"id", "come_na_obra"}], "linhas": [{"insumo_id", "conta_efetivo"?: bool|null,
--           "come_na_obra"?: bool}]}. Só muda o que veio; conta_efetivo null = automático. As quantidades das linhas
-- com regra não mudam aqui: a tela avisa que o efetivo mudou (indireto_efetivo_aplicar).
create or replace function public.indireto_efetivo_marcar(_obra_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare e jsonb; v_pos integer; n_r integer := 0; n_l integer := 0; n integer; v_id uuid;
begin
  if _obra_id is null or not public.pode_editar_orcamento(_obra_id) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if _dados is null or jsonb_typeof(_dados) <> 'object'
     or coalesce(jsonb_typeof(_dados->'recursos'), 'array') <> 'array'
     or coalesce(jsonb_typeof(_dados->'linhas'), 'array') <> 'array' then
    raise exception 'Dados inválidos: envie {"recursos": [...], "linhas": [...]}' using errcode = '22023';
  end if;

  for e, v_pos in
    select t.value, t.ordinality::integer from jsonb_array_elements(coalesce(_dados->'recursos', '[]'::jsonb)) with ordinality t
  loop
    v_id := nullif(e->>'id', '')::uuid;
    if jsonb_typeof(e->'come_na_obra') <> 'boolean' then
      raise exception 'Recurso %: informe "come_na_obra" (verdadeiro ou falso)', v_pos using errcode = '22023';
    end if;
    update public.recurso set come_na_obra = (e->>'come_na_obra')::boolean
     where id = v_id and obra_id = _obra_id;
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'Recurso %: não é desta obra', v_pos using errcode = '23514';
    end if;
    n_r := n_r + 1;
  end loop;

  for e, v_pos in
    select t.value, t.ordinality::integer from jsonb_array_elements(coalesce(_dados->'linhas', '[]'::jsonb)) with ordinality t
  loop
    v_id := nullif(e->>'insumo_id', '')::uuid;
    if e ? 'conta_efetivo' and jsonb_typeof(e->'conta_efetivo') not in ('boolean', 'null') then
      raise exception 'Linha %: "conta_efetivo" é verdadeiro, falso ou null (automático)', v_pos using errcode = '22023';
    end if;
    if e ? 'come_na_obra' and jsonb_typeof(e->'come_na_obra') <> 'boolean' then
      raise exception 'Linha %: "come_na_obra" é verdadeiro ou falso', v_pos using errcode = '22023';
    end if;
    update public.indireto_insumo s
       set conta_efetivo = case when e ? 'conta_efetivo' then (e->>'conta_efetivo')::boolean else s.conta_efetivo end,
           come_na_obra = case when e ? 'come_na_obra' then (e->>'come_na_obra')::boolean else s.come_na_obra end
     where s.id = v_id and s.obra_id = _obra_id;
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'Linha %: não é de uma composição desta obra', v_pos using errcode = '23514';
    end if;
    n_l := n_l + 1;
  end loop;
  return jsonb_build_object('ok', true, 'recursos', n_r, 'linhas', n_l);
end $function$;

-- ── 8. Leitura da composição com a regra ─────────────────────────────────────────────────────────────────────
-- Corpo da 0130 com regra, regra_param, conta_efetivo e come_na_obra em cada linha.
create or replace function public.indireto_analitico_json(_indireto_id uuid)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select case when i.modo = 'analitico' then jsonb_build_object(
           'meses', i.meses,
           'grupos', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', g.id,
                      'parent_id', g.parent_id,
                      'nome', g.nome,
                      'ordem', g.ordem)
                    order by g.ordem, g.nome, g.id)
               from public.indireto_grupo g
              where g.indireto_id = i.id), '[]'::jsonb),
           'insumos', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'insumo_id', s.id,
                      'recurso_id', s.recurso_id,
                      'grupo_id', s.grupo_id,
                      'avulsa', s.recurso_id is null,
                      'codigo', r.codigo,
                      'nome', coalesce(r.nome, s.descricao),
                      'grupo', r.grupo,
                      'unidade', coalesce(r.unidade, s.unidade),
                      'preco', trim_scale(case when s.recurso_id is null then s.preco
                                               else public.preco_vigente_recurso(s.recurso_id) end),
                      'ordem', s.ordem,
                      'observacao', s.observacao,
                      'regra', s.regra,
                      'regra_param', s.regra_param,
                      'conta_efetivo', s.conta_efetivo,
                      'come_na_obra', s.come_na_obra,
                      'qtd', coalesce((select jsonb_object_agg(m.mes::text, trim_scale(m.quantidade))
                                         from public.indireto_insumo_mes m
                                        where m.insumo_id = s.id), '{}'::jsonb))
                    order by s.ordem, s.id)
               from public.indireto_insumo s
               left join public.recurso r on r.id = s.recurso_id
              where s.indireto_id = i.id), '[]'::jsonb))
         end
    from public.indireto_item i
   where i.id = _indireto_id
$function$;

-- ── 9. Gravação da grade com a regra ─────────────────────────────────────────────────────────────────────────
-- Corpo da 0130. Na linha, também:
--   "regra": "refeicao" | "por_unidade" | null, "regra_param": {...} (com os padrões no que faltar),
--   "conta_efetivo": bool | null (automático), "come_na_obra": bool.
-- A linha com regra não recebe "qtd": as quantidades são calculadas. A linha nova (ou com a regra mudada) é
-- calculada com o efetivo que o item já usa; o item que ainda não usa nenhum passa a usar o de agora. Tirar a
-- regra ("regra": null) deixa as quantidades calculadas na linha, para digitar dali em diante.
create or replace function public.indireto_grade_salvar(_indireto_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_obra uuid; it record; ex record;
  v_modo text; v_meses integer; v_criar boolean; v_rev bigint;
  e jsonb; g jsonb; rec jsonb; v_qtd jsonb; v_pos integer;
  v_rec uuid; v_insumo uuid; v_rotulo text; v_grupo text; v_codigo text; v_nome text; v_unidade text;
  v_preco numeric; n integer; v_ruins text; v_flag text; v_total numeric;
  v_gid uuid; v_gpai uuid; v_gnome text; v_gordem integer; v_gsub text;
  v_tipo text; v_desc text; v_und text; v_grupo_id uuid; v_mexe_grupo boolean; v_existe boolean;
  v_vistos uuid[] := '{}'; v_recs_sem_id uuid[] := '{}'; v_ficam uuid[] := '{}';
  v_grupos_vistos uuid[] := '{}'; v_grupos_remover uuid[] := '{}'; n_criados integer := 0;
  v_regra text; v_param jsonb; v_regra_antes text; v_param_antes jsonb; v_recalc uuid[] := '{}';
  v_ef jsonb; v_ef_novo boolean := false;
begin
  select obra_id into v_obra from public.indireto_item where id = _indireto_id;
  if v_obra is null then
    raise exception 'Custo indireto não encontrado' using errcode = 'P0002';
  end if;
  if not public.pode_editar_orcamento(v_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if _dados is null or jsonb_typeof(_dados) <> 'object' then
    raise exception 'Dados da grade inválidos' using errcode = '22023';
  end if;
  -- como nos importadores: dois envios não criam o mesmo recurso ao mesmo tempo. Vem antes de travar o item, na
  -- mesma ordem da importação de recursos (que pega esta trava e, pelo preço novo, chega ao item)
  v_criar := coalesce(nullif(_dados->>'criar_recursos', '')::boolean, false);
  if v_criar then perform pg_advisory_xact_lock(hashtext('import:' || v_obra::text)); end if;

  select id, codigo, modo, meses, grade_rev, efetivo into it
    from public.indireto_item where id = _indireto_id for update;
  if it.modo <> 'analitico' then
    raise exception 'Este indireto é de valor fechado: mude para composição mês a mês antes de gravar a grade.'
      using errcode = '23514';
  end if;
  if nullif(_dados->>'rev', '') is null then
    raise exception 'Informe "rev": a versão da grade que foi lida' using errcode = '22023';
  end if;
  if (_dados->>'rev')::bigint <> it.grade_rev then
    return jsonb_build_object('ok', false, 'motivo', 'desatualizado', 'rev', it.grade_rev);
  end if;

  v_modo := coalesce(nullif(_dados->>'modo', ''), 'mesclar');
  if v_modo not in ('mesclar', 'substituir') then
    raise exception 'Modo inválido: use "mesclar" ou "substituir"' using errcode = '22023';
  end if;
  v_meses := coalesce(nullif(_dados->>'meses', '')::integer, it.meses);
  if v_meses < 1 or v_meses > 120 then
    raise exception 'O número de meses deve ficar entre 1 e 120' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(_dados->'insumos'), 'null') not in ('array', 'null') then
    raise exception '"insumos" deve ser uma lista' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(_dados->'grupos'), 'null') not in ('array', 'null') then
    raise exception '"grupos" deve ser uma lista' using errcode = '22023';
  end if;
  if v_modo = 'substituir' and coalesce(jsonb_typeof(_dados->'insumos'), 'null') <> 'array' then
    raise exception 'Para substituir a grade inteira, envie a lista "insumos" (lista vazia apaga todos)'
      using errcode = '22023';
  end if;

  -- ── grupos (os de cima antes dos subgrupos, para o pai já existir) ──
  for g, v_pos in
    select t.value, (t.ordinality - 1)::integer
      from jsonb_array_elements(case when jsonb_typeof(_dados->'grupos') = 'array'
                                     then _dados->'grupos' else '[]'::jsonb end) with ordinality t
     order by (jsonb_typeof(t.value) = 'object' and nullif(t.value->>'parent_id', '') is not null), t.ordinality
  loop
    if jsonb_typeof(g) <> 'object' then
      raise exception 'Grupo %: formato inválido', v_pos + 1 using errcode = '22023';
    end if;
    v_gid := coalesce(nullif(g->>'id', '')::uuid, gen_random_uuid());
    if v_gid = any (v_grupos_vistos) then
      raise exception 'Grupo repetido na lista: %', v_gid using errcode = '23505';
    end if;
    v_grupos_vistos := v_grupos_vistos || v_gid;
    select indireto_id is distinct from _indireto_id as outro into ex
      from public.indireto_grupo where id = v_gid;
    v_existe := found;
    if v_existe and ex.outro then
      raise exception 'Grupo %: pertence a outro custo indireto', v_pos + 1 using errcode = '23514';
    end if;
    if coalesce(nullif(g->>'remover', '')::boolean, false) then
      -- sai depois das linhas: a linha que mudou de grupo nesta mesma gravação não vai junto
      v_grupos_remover := v_grupos_remover || v_gid;
      continue;
    end if;
    v_gnome := nullif(btrim(g->>'nome'), '');
    v_gpai := nullif(g->>'parent_id', '')::uuid;
    v_gordem := nullif(g->>'ordem', '')::integer;
    if v_gpai is not null and not exists (select 1 from public.indireto_grupo p
                                           where p.id = v_gpai and p.indireto_id = _indireto_id) then
      raise exception 'Grupo "%": o grupo de cima não está nesta composição', coalesce(v_gnome, v_gid::text)
        using errcode = '23514';
    end if;
    if v_existe then
      update public.indireto_grupo
         set nome = case when g ? 'nome' then coalesce(v_gnome, nome) else nome end,
             parent_id = case when g ? 'parent_id' then v_gpai else parent_id end,
             ordem = coalesce(v_gordem, ordem)
       where id = v_gid;
    else
      if v_gnome is null then
        raise exception 'Grupo %: informe o nome', v_pos + 1 using errcode = '22023';
      end if;
      insert into public.indireto_grupo (id, indireto_id, obra_id, parent_id, nome, ordem)
      values (v_gid, _indireto_id, v_obra, v_gpai, v_gnome,
              coalesce(v_gordem, case when v_modo = 'substituir' then v_pos
                                      else (select coalesce(max(x.ordem), -1) + 1 from public.indireto_grupo x
                                             where x.indireto_id = _indireto_id) end));
    end if;
  end loop;
  -- ── linhas ──
  for e, v_pos in
    select t.value, (t.ordinality - 1)::integer
      from jsonb_array_elements(case when jsonb_typeof(_dados->'insumos') = 'array'
                                     then _dados->'insumos' else '[]'::jsonb end) with ordinality t
     order by t.ordinality
  loop
    if jsonb_typeof(e) <> 'object' then
      raise exception 'Insumo %: formato inválido', v_pos + 1 using errcode = '22023';
    end if;

    -- recurso do cadastro (se veio): pelo id; ou pelo código; ou pelo nome (no grupo informado)
    v_rec := null;
    if e ? 'recurso_id' or e ? 'recurso' then
      v_rec := nullif(e->>'recurso_id', '')::uuid;
      if v_rec is not null then
        select coalesce(r.codigo || ' ', '') || r.nome into v_rotulo
          from public.recurso r where r.id = v_rec and r.obra_id = v_obra;
        if not found then
          raise exception 'Insumo %: o recurso não é desta obra', v_pos + 1 using errcode = '23514';
        end if;
      else
        rec := e->'recurso';
        if rec is null or jsonb_typeof(rec) <> 'object' then
          raise exception 'Insumo %: informe recurso_id ou recurso (grupo, código, nome, unidade, preço)', v_pos + 1
            using errcode = '22023';
        end if;
        v_codigo := nullif(btrim(rec->>'codigo'), '');
        v_nome := nullif(btrim(rec->>'nome'), '');
        v_grupo := upper(nullif(btrim(rec->>'grupo'), ''));
        v_unidade := nullif(btrim(rec->>'unidade'), '');
        v_preco := nullif(rec->>'preco', '')::numeric;
        v_rotulo := coalesce(v_codigo || ' ', '') || coalesce(v_nome, '');
        if v_codigo is null and v_nome is null then
          raise exception 'Insumo %: informe o código ou o nome do recurso', v_pos + 1 using errcode = '22023';
        end if;
        if v_grupo is not null and v_grupo not in ('MO', 'MVE', 'COMBUSTIVEL', 'MATERIAL', 'ADM') then
          raise exception 'Insumo "%": grupo inválido (%). Use MO, MVE, COMBUSTIVEL, MATERIAL ou ADM', v_rotulo, v_grupo
            using errcode = '22023';
        end if;
        if v_codigo is not null then
          select r.id into v_rec from public.recurso r where r.obra_id = v_obra and r.codigo = v_codigo;
        end if;
        if v_rec is null and v_nome is not null then
          select count(*), (array_agg(r.id))[1] into n, v_rec
            from public.recurso r
           where r.obra_id = v_obra and (v_grupo is null or r.grupo = v_grupo)
             and public.norm_txt(r.nome) = public.norm_txt(v_nome);
          if n > 1 then
            raise exception 'Insumo "%": há % recursos com esse nome. Informe o código ou o grupo', v_rotulo, n
              using errcode = '23514';
          end if;
        end if;
        if v_rec is null then
          if not v_criar then
            raise exception 'Recurso não encontrado: "%". Cadastre o recurso ou envie criar_recursos = true', v_rotulo
              using errcode = 'P0002';
          end if;
          if v_nome is null then
            raise exception 'Insumo "%": informe o nome para criar o recurso', v_rotulo using errcode = '22023';
          end if;
          if v_preco is not null and v_preco < 0 then
            raise exception 'Insumo "%": preço negativo', v_rotulo using errcode = '22023';
          end if;
          insert into public.recurso (obra_id, grupo, codigo, nome, unidade, ativo, fonte, observacao)
          values (v_obra, coalesce(v_grupo, 'ADM'), v_codigo, v_nome, coalesce(v_unidade, 'mês'), true,
                  'importacao_modelo', 'Criado pela grade do indireto (' || it.codigo || ')')
          returning id into v_rec;
          n_criados := n_criados + 1;
          perform public.imp_definir_preco_vigente(v_rec, v_preco, 'importacao_modelo');
        end if;
        select coalesce(r.codigo || ' ', '') || r.nome into v_rotulo from public.recurso r where r.id = v_rec;
      end if;
    end if;

    -- a linha: pelo insumo_id; sem ele, a linha do recurso (que precisa estar numa linha só)
    v_insumo := nullif(e->>'insumo_id', '')::uuid;
    if v_insumo is not null then
      select s.indireto_id is distinct from _indireto_id as outro into ex
        from public.indireto_insumo s where s.id = v_insumo;
      v_existe := found;
      if v_existe and ex.outro then
        raise exception 'Insumo %: a linha pertence a outro custo indireto', v_pos + 1 using errcode = '23514';
      end if;
    elsif v_rec is not null then
      if v_rec = any (v_recs_sem_id) then
        raise exception 'Insumo repetido na grade: "%" (informe insumo_id para pôr o mesmo recurso em mais de uma linha)', v_rotulo
          using errcode = '23505';
      end if;
      v_recs_sem_id := v_recs_sem_id || v_rec;
      select count(*), (array_agg(s.id))[1] into n, v_insumo
        from public.indireto_insumo s where s.indireto_id = _indireto_id and s.recurso_id = v_rec;
      if n > 1 then
        raise exception 'O recurso "%" está em % linhas desta composição: informe insumo_id para dizer qual linha muda', v_rotulo, n
          using errcode = '23514';
      end if;
      v_existe := v_insumo is not null;
      v_insumo := coalesce(v_insumo, gen_random_uuid());
    else
      v_existe := false;
      v_insumo := gen_random_uuid();
    end if;
    if v_insumo = any (v_vistos) then
      raise exception 'Linha repetida na lista: insumo %', v_pos + 1 using errcode = '23505';
    end if;
    v_vistos := v_vistos || v_insumo;

    if coalesce(nullif(e->>'remover', '')::boolean, false) then
      if v_existe then delete from public.indireto_insumo where id = v_insumo; end if;
      continue;
    end if;
    v_ficam := v_ficam || v_insumo;

    -- tipo da linha: cadastro (recurso), avulsa (descrição) ou o que ela já é
    if v_rec is not null and e ? 'descricao' then
      raise exception 'Insumo %: a linha é do cadastro (recurso) ou avulsa (descrição), não as duas', v_pos + 1
        using errcode = '22023';
    end if;
    v_tipo := case when v_rec is not null then 'recurso' when e ? 'descricao' then 'avulsa' else null end;
    if not v_existe and v_tipo is null then
      raise exception 'Insumo %: informe o recurso do cadastro ou a descrição e a unidade da linha avulsa', v_pos + 1
        using errcode = '22023';
    end if;
    v_desc := nullif(btrim(e->>'descricao'), '');
    v_und := nullif(btrim(e->>'unidade'), '');
    if e ? 'preco' and jsonb_typeof(e->'preco') not in ('number', 'null') then
      raise exception 'Insumo %: preço inválido', v_pos + 1 using errcode = '22023';
    end if;
    v_preco := case when jsonb_typeof(e->'preco') = 'number' then (e->>'preco')::numeric end;
    if v_preco is not null and (v_preco < 0 or v_preco >= 10000000000) then
      raise exception 'Insumo %: preço inválido (use um número maior ou igual a zero)', v_pos + 1
        using errcode = '22023';
    end if;
    if v_tipo is null then
      select case when s.recurso_id is null then 'avulsa_existente' else 'recurso_existente' end into v_tipo
        from public.indireto_insumo s where s.id = v_insumo;
    end if;
    if v_tipo in ('avulsa', 'avulsa_existente') then
      v_rotulo := coalesce(v_desc, (select s.descricao from public.indireto_insumo s where s.id = v_insumo),
                           'linha ' || (v_pos + 1));
    elsif v_rec is null then
      select coalesce(r.codigo || ' ', '') || r.nome into v_rotulo
        from public.indireto_insumo s join public.recurso r on r.id = s.recurso_id where s.id = v_insumo;
    end if;

    -- regra da linha: a que veio, ou a que ela já tem; os parâmetros completos com os padrões
    v_regra_antes := null; v_param_antes := null;
    if v_existe then
      select s.regra, s.regra_param into v_regra_antes, v_param_antes from public.indireto_insumo s where s.id = v_insumo;
    end if;
    if e ? 'regra' and jsonb_typeof(e->'regra') not in ('string', 'null') then
      raise exception 'Linha "%": "regra" é "refeicao", "por_unidade" ou null', v_rotulo using errcode = '22023';
    end if;
    v_regra := case when e ? 'regra' then nullif(btrim(e->>'regra'), '') else v_regra_antes end;
    v_param := public.fn_indireto_regra_param(
                 v_regra,
                 case when e ? 'regra_param' then e->'regra_param'
                      when v_regra is not distinct from v_regra_antes then v_param_antes end,
                 v_rotulo);
    if e ? 'conta_efetivo' and jsonb_typeof(e->'conta_efetivo') not in ('boolean', 'null') then
      raise exception 'Linha "%": "conta_efetivo" é verdadeiro, falso ou null (automático)', v_rotulo using errcode = '22023';
    end if;
    if e ? 'come_na_obra' and jsonb_typeof(e->'come_na_obra') not in ('boolean', 'null') then
      raise exception 'Linha "%": "come_na_obra" é verdadeiro ou falso', v_rotulo using errcode = '22023';
    end if;

    -- grupo da linha: grupo_id, ou o nome do grupo (e do subgrupo), criado se ainda não existe
    v_mexe_grupo := e ? 'grupo_id' or e ? 'grupo';
    v_grupo_id := null;
    if e ? 'grupo_id' then
      v_grupo_id := nullif(e->>'grupo_id', '')::uuid;
      if v_grupo_id is not null and not exists (select 1 from public.indireto_grupo x
                                                 where x.id = v_grupo_id and x.indireto_id = _indireto_id) then
        raise exception 'Insumo "%": o grupo não está nesta composição', v_rotulo using errcode = '23514';
      end if;
      if v_grupo_id is not null then v_grupos_vistos := v_grupos_vistos || v_grupo_id; end if;
    elsif e ? 'grupo' then
      v_gnome := nullif(btrim(e->>'grupo'), '');
      v_gsub := nullif(btrim(e->>'subgrupo'), '');
      if v_gnome is not null then
        select x.id into v_grupo_id from public.indireto_grupo x
         where x.indireto_id = _indireto_id and x.parent_id is null
           and public.norm_txt(x.nome) = public.norm_txt(v_gnome)
         order by x.ordem, x.id limit 1;
        if v_grupo_id is null then
          insert into public.indireto_grupo (indireto_id, obra_id, nome, ordem)
          values (_indireto_id, v_obra, left(v_gnome, 200),
                  (select coalesce(max(x.ordem), -1) + 1 from public.indireto_grupo x where x.indireto_id = _indireto_id))
          returning id into v_grupo_id;
        end if;
        v_grupos_vistos := v_grupos_vistos || v_grupo_id;
        if v_gsub is not null then
          v_gpai := v_grupo_id;
          v_grupo_id := null;
          select x.id into v_grupo_id from public.indireto_grupo x
           where x.indireto_id = _indireto_id and x.parent_id = v_gpai
             and public.norm_txt(x.nome) = public.norm_txt(v_gsub)
           order by x.ordem, x.id limit 1;
          if v_grupo_id is null then
            insert into public.indireto_grupo (indireto_id, obra_id, parent_id, nome, ordem)
            values (_indireto_id, v_obra, v_gpai, left(v_gsub, 200),
                    (select coalesce(max(x.ordem), -1) + 1 from public.indireto_grupo x where x.indireto_id = _indireto_id))
            returning id into v_grupo_id;
          end if;
          v_grupos_vistos := v_grupos_vistos || v_grupo_id;
        end if;
      end if;
    end if;

    if not v_existe then
      if v_tipo = 'avulsa' and (v_desc is null or v_und is null) then
        raise exception 'Insumo %: a linha avulsa precisa da descrição e da unidade', v_pos + 1 using errcode = '22023';
      end if;
      insert into public.indireto_insumo (id, indireto_id, obra_id, recurso_id, grupo_id, descricao, unidade, preco,
                                          ordem, observacao, regra, regra_param, conta_efetivo, come_na_obra)
      values (v_insumo, _indireto_id, v_obra,
              case when v_tipo = 'recurso' then v_rec end,
              v_grupo_id,
              case when v_tipo = 'avulsa' then left(v_desc, 300) end,
              case when v_tipo = 'avulsa' then left(v_und, 30) end,
              case when v_tipo = 'avulsa' then v_preco end,
              coalesce(nullif(e->>'ordem', '')::integer,
                       case when v_modo = 'substituir' then v_pos
                            else (select coalesce(max(s.ordem), -1) + 1
                                    from public.indireto_insumo s where s.indireto_id = _indireto_id) end),
              nullif(btrim(e->>'observacao'), ''),
              v_regra, v_param,
              case when jsonb_typeof(e->'conta_efetivo') = 'boolean' then (e->>'conta_efetivo')::boolean end,
              coalesce(case when jsonb_typeof(e->'come_na_obra') = 'boolean' then (e->>'come_na_obra')::boolean end, true));
    else
      if v_tipo = 'recurso' then
        update public.indireto_insumo
           set recurso_id = v_rec, descricao = null, unidade = null, preco = null
         where id = v_insumo and recurso_id is distinct from v_rec;
      elsif v_tipo = 'avulsa' then
        -- vira avulsa (ou continua): descrição e unidade obrigatórias na linha que era do cadastro
        if (v_desc is null or v_und is null)
           and exists (select 1 from public.indireto_insumo s where s.id = v_insumo and s.recurso_id is not null) then
          raise exception 'Insumo %: para a linha do cadastro virar avulsa, informe a descrição e a unidade', v_pos + 1
            using errcode = '22023';
        end if;
        if e ? 'descricao' and v_desc is null then
          raise exception 'Insumo %: a linha avulsa precisa da descrição', v_pos + 1 using errcode = '22023';
        end if;
        update public.indireto_insumo s
           set recurso_id = null,
               descricao = left(coalesce(v_desc, s.descricao), 300),
               unidade = left(coalesce(v_und, s.unidade), 30),
               preco = case when e ? 'preco' then v_preco else s.preco end
         where s.id = v_insumo;
      elsif v_tipo = 'avulsa_existente' then
        if e ? 'unidade' and v_und is null then
          raise exception 'Insumo "%": a linha avulsa precisa da unidade', v_rotulo using errcode = '22023';
        end if;
        update public.indireto_insumo s
           set unidade = left(coalesce(v_und, s.unidade), 30),
               preco = case when e ? 'preco' then v_preco else s.preco end
         where s.id = v_insumo;
      elsif v_tipo = 'recurso_existente' and (e ? 'unidade' or e ? 'preco') then
        raise exception 'Insumo "%": a unidade e o preço da linha do cadastro vêm do recurso (Orçamento › Recursos)', v_rotulo
          using errcode = '23514';
      end if;
      update public.indireto_insumo s
         set grupo_id = case when v_mexe_grupo then v_grupo_id else s.grupo_id end,
             ordem = case when v_modo = 'substituir' or nullif(e->>'ordem', '') is not null
                          then coalesce(nullif(e->>'ordem', '')::integer, v_pos) else s.ordem end,
             observacao = case when v_modo = 'substituir' or e ? 'observacao'
                               then nullif(btrim(e->>'observacao'), '') else s.observacao end,
             regra = v_regra,
             regra_param = v_param,
             conta_efetivo = case when e ? 'conta_efetivo' then (e->>'conta_efetivo')::boolean else s.conta_efetivo end,
             come_na_obra = case when e ? 'come_na_obra' then coalesce((e->>'come_na_obra')::boolean, true)
                                 else s.come_na_obra end
       where s.id = v_insumo;
    end if;

    -- linha com regra: as quantidades são calculadas (a nova ou com a regra mudada, logo abaixo)
    if v_regra is not null then
      if not v_existe or v_regra is distinct from v_regra_antes or v_param is distinct from v_param_antes then
        v_recalc := v_recalc || v_insumo;
      end if;
      continue;
    end if;

    -- células: {"mês": quantidade}
    v_qtd := e->'qtd';
    if v_qtd is null or jsonb_typeof(v_qtd) = 'null' then
      v_qtd := '{}'::jsonb;
    elsif jsonb_typeof(v_qtd) <> 'object' then
      raise exception 'Insumo "%": "qtd" deve ser um objeto {mês: quantidade}', v_rotulo using errcode = '22023';
    end if;
    select string_agg(k.key, ', ') into v_ruins
      from jsonb_each(v_qtd) k
     where case when k.key ~ '^[1-9][0-9]{0,2}$' then k.key::integer > v_meses else true end;
    if v_ruins is not null then
      raise exception 'Insumo "%": mês fora de 1 a % (%)', v_rotulo, v_meses, v_ruins using errcode = '22023';
    end if;
    select string_agg(k.key, ', ') into v_ruins
      from jsonb_each(v_qtd) k
     where case jsonb_typeof(k.value)
             when 'null' then false
             when 'number' then (k.value #>> '{}')::numeric < 0 or (k.value #>> '{}')::numeric >= 10000000000
             else true end;
    if v_ruins is not null then
      raise exception 'Insumo "%": quantidade inválida no mês % (use um número maior ou igual a zero)', v_rotulo, v_ruins
        using errcode = '22023';
    end if;
    if v_modo = 'substituir' then
      delete from public.indireto_insumo_mes where insumo_id = v_insumo;
    else
      delete from public.indireto_insumo_mes m
       where m.insumo_id = v_insumo and m.mes in (select k.key::integer from jsonb_each(v_qtd) k);
    end if;
    insert into public.indireto_insumo_mes (insumo_id, obra_id, mes, quantidade)
    select v_insumo, v_obra, k.key::smallint, round((k.value #>> '{}')::numeric, 6)
      from jsonb_each(v_qtd) k
     where jsonb_typeof(k.value) = 'number' and round((k.value #>> '{}')::numeric, 6) > 0;
  end loop;

  if v_modo = 'substituir' then
    delete from public.indireto_insumo where indireto_id = _indireto_id and id <> all (v_ficam);
  end if;
  -- grupos removidos (com os subgrupos e as linhas que ficaram neles); no substituir com "grupos", os que não vieram
  if cardinality(v_grupos_remover) > 0 then
    delete from public.indireto_grupo where indireto_id = _indireto_id and id = any (v_grupos_remover);
  end if;
  if v_modo = 'substituir' and jsonb_typeof(_dados->'grupos') = 'array' then
    delete from public.indireto_grupo
     where indireto_id = _indireto_id and id <> all (v_grupos_vistos);
  end if;
  -- grade encurtada: o que passa do último mês sai
  delete from public.indireto_insumo_mes m
   using public.indireto_insumo s
   where s.id = m.insumo_id and s.indireto_id = _indireto_id and m.mes > v_meses;

  v_flag := coalesce(current_setting('infrawork.indireto_rpc', true), '');
  perform set_config('infrawork.indireto_rpc', '1', true);
  update public.indireto_item
     set meses = v_meses, grade_rev = grade_rev + 1
   where id = _indireto_id
  returning grade_rev into v_rev;

  -- linhas com regra: as novas ou mudadas e, com a grade maior, todas (para os meses novos)
  if v_meses > it.meses then
    select coalesce(array_agg(s.id), '{}') into v_recalc
      from public.indireto_insumo s where s.indireto_id = _indireto_id and s.regra is not null;
  end if;
  if cardinality(v_recalc) > 0 then
    v_ef := it.efetivo;
    if v_ef is null then
      v_ef := public.fn_indireto_efetivo_retrato(public.fn_indireto_efetivo(v_obra));
      v_ef_novo := true;
    end if;
    perform public.fn_indireto_aplicar_regras(_indireto_id, v_ef->'meses', v_recalc);
    if v_ef_novo then
      update public.indireto_item set efetivo = v_ef, efetivo_em = now() where id = _indireto_id;
    end if;
  end if;
  perform set_config('infrawork.indireto_rpc', v_flag, true);

  v_total := public.fn_indireto_recalc(_indireto_id);
  return jsonb_build_object('ok', true, 'rev', v_rev, 'valor_total', v_total, 'meses', v_meses,
                            'recursos_criados', n_criados);
end $function$;

-- ── 10. Gravação do cálculo do plano com o efetivo ───────────────────────────────────────────────────────────
-- Corpo da 0077. "efetivo": [{recurso_id, mes: "AAAA-MM-01", pessoas}] (média de pessoas da função de mão de obra
-- no mês); só quem manda a chave mexe no efetivo guardado do plano.
create or replace function public.planejamento_gravar_calculo(_planejamento_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare p record; n_t int; n_l int; n_w int; n_d int; n_s int; n_i int := null; n_e int := null; v_novo boolean;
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

  -- efetivo de mão de obra por mês (só quem manda a chave)
  if _dados ? 'efetivo' then
    delete from public.planejamento_efetivo_mes where planejamento_id = _planejamento_id;
    insert into public.planejamento_efetivo_mes (planejamento_id, obra_id, recurso_id, mes, pessoas)
    select _planejamento_id, p.obra_id, x.recurso_id, date_trunc('month', x.mes)::date, round(sum(x.pessoas), 6)
      from jsonb_to_recordset(case when jsonb_typeof(_dados->'efetivo') = 'array' then _dados->'efetivo'
                                   else '[]'::jsonb end) as x(recurso_id uuid, mes date, pessoas numeric)
      join public.recurso r on r.id = x.recurso_id and r.obra_id = p.obra_id
     where x.pessoas > 0 and x.mes is not null
     group by x.recurso_id, date_trunc('month', x.mes)
    having round(sum(x.pessoas), 6) > 0;
    get diagnostics n_e = row_count;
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
                            'perfil_semana', n_s, 'indiretos_semana', n_i, 'efetivo', n_e);
end $function$;

-- ── 11. A cópia de composição leva a marca "não come na obra" ────────────────────────────────────────────────
-- Corpo da 0117. O recurso que a cópia cria no destino (created_at = now(): nesta transação) fica com a marca do
-- recurso da origem; o que já existia no destino continua como estava.
create or replace function public.composicao_copiar(_servico_id uuid, _obra_destino uuid, _codigo text default null, _nome text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  s record; c record; v_codigo text; v_nome text; itens jsonb; res jsonb;
  partes text[]; prefixo text; v_parent uuid; p_id uuid; g record; i int; v_novo uuid;
begin
  select sv.id, sv.obra_id, sv.codigo, sv.nome, sv.unidade into s from public.servico sv where sv.id = _servico_id;
  if s.id is null then raise exception 'Composição não encontrada'; end if;
  if not public.chamada_autorizada(s.obra_id, 'ver') then
    raise exception 'Sem acesso à obra da composição' using errcode = '42501';
  end if;
  if _obra_destino is null or not public.pode_editar_orcamento(_obra_destino) then
    raise exception 'Sem permissão para editar o orçamento da obra de destino' using errcode = '42501';
  end if;
  if s.unidade is null then
    raise exception 'Escolha uma composição: % é um grupo', s.codigo;
  end if;
  select * into c from public.cpu where servico_id = s.id and is_vigente order by versao desc limit 1;
  if c.id is null then
    raise exception 'A composição % não tem versão vigente para copiar', s.codigo;
  end if;

  v_codigo := coalesce(nullif(trim(_codigo), ''), s.codigo);
  v_nome := coalesce(nullif(trim(_nome), ''), nullif(trim(c.nome), ''), s.nome);
  if exists (select 1 from public.servico where obra_id = _obra_destino and codigo = v_codigo) then
    raise exception 'Já existe o código % %', v_codigo,
      case when _obra_destino = s.obra_id then 'nesta obra' else 'na obra de destino' end
      using errcode = '23505';
  end if;
  perform pg_advisory_xact_lock(hashtext('import:' || _obra_destino::text));

  -- grupos do código que faltam no destino: com o nome do grupo da origem (a importação daria "Grupo 01")
  if v_codigo ~ '^[0-9]{1,3}(\.[0-9]{1,3})*$' then
    partes := string_to_array(v_codigo, '.');
    v_parent := null;
    for i in 1 .. array_length(partes, 1) - 1 loop
      prefixo := array_to_string(partes[1:i], '.');
      select id into p_id from public.servico where obra_id = _obra_destino and codigo = prefixo;
      if p_id is null then
        select nome into g from public.servico where obra_id = s.obra_id and codigo = prefixo and unidade is null;
        insert into public.servico (obra_id, codigo, nome, parent_id, unidade, ativo)
        values (_obra_destino, prefixo, coalesce(g.nome, 'Grupo ' || prefixo), v_parent, null, true)
        returning id into p_id;
      end if;
      v_parent := p_id;
    end loop;
  end if;

  select jsonb_agg(jsonb_build_object(
           'row', ci.ordem + 1,
           'grupo', ci.grupo,
           'recurso_id', case when _obra_destino = s.obra_id then ci.recurso_id end,
           'recurso_ref', coalesce(r.codigo, r.nome),
           'recurso_nome', r.nome,
           'recurso_unidade', r.unidade,
           'recurso_sem_codigo', r.codigo is null,
           'preco', public.preco_vigente_recurso(r.id),
           'quantidade', ci.quantidade,
           'horas_dia', ci.horas_dia,
           'consumo_combustivel_lh', ci.consumo_combustivel_lh,
           'indice_produtividade', ci.indice_produtividade,
           'consumo_material_por_unid', ci.consumo_material_por_unid)
         order by ci.ordem, ci.id)
    into itens
    from public.cpu_item ci
    join public.recurso r on r.id = ci.recurso_id
   where ci.cpu_id = c.id;

  res := public.importar_composicoes(
    _obra_destino,
    jsonb_build_array(jsonb_build_object(
      'row', 1, 'codigo', v_codigo, 'nome', v_nome, 'unidade', s.unidade,
      'producao_qtde', c.producao_diaria_qtde, 'observacao', c.notas, 'itens', coalesce(itens, '[]'::jsonb))),
    jsonb_build_object('modo_existente', 'erro', 'tudo_ou_nada', true, 'criar_recursos_faltantes', true));

  v_novo := (res->'resultados'->0->>'servico_id')::uuid;
  if v_novo is null then
    raise exception 'A cópia não foi gravada: %', coalesce(res->'erros'->0->>'msg', 'erro desconhecido');
  end if;

  if _obra_destino <> s.obra_id then
    update public.recurso d set come_na_obra = false
      from public.cpu_item ci
      join public.recurso r on r.id = ci.recurso_id
     where ci.cpu_id = c.id and not r.come_na_obra
       and d.obra_id = _obra_destino and d.created_at = now() and d.grupo is not distinct from r.grupo
       and (d.codigo = r.codigo or (r.codigo is null and d.codigo is null and public.norm_txt(d.nome) = public.norm_txt(r.nome)));
  end if;

  return jsonb_build_object(
    'servico_id', v_novo,
    'cpu_id', (res->'resultados'->0->>'cpu_id')::uuid,
    'codigo', v_codigo,
    'obra_id', _obra_destino,
    'recursos_criados', coalesce((res->'stats'->>'recursos_criados')::int, 0),
    'avisos', coalesce(res->'avisos', '[]'::jsonb));
end $function$;

-- ── 12. Quem pode chamar ─────────────────────────────────────────────────────────────────────────────────────
-- indireto_efetivo_aplicar e indireto_efetivo_marcar conferem pode_editar_orcamento; indireto_efetivo_json e
-- fn_indireto_efetivo leem com a permissão de quem chama (RLS). As auxiliares sem acesso a dado ficam liberadas.
revoke all on function public.indireto_efetivo_aplicar(uuid, bigint) from public, anon;
grant execute on function public.indireto_efetivo_aplicar(uuid, bigint) to authenticated, service_role;
revoke all on function public.indireto_efetivo_marcar(uuid, jsonb) from public, anon;
grant execute on function public.indireto_efetivo_marcar(uuid, jsonb) to authenticated, service_role;
revoke all on function public.indireto_efetivo_json(uuid) from public, anon;
grant execute on function public.indireto_efetivo_json(uuid) to authenticated, service_role;
revoke all on function public.fn_indireto_efetivo(uuid) from public, anon;
grant execute on function public.fn_indireto_efetivo(uuid) to authenticated, service_role;
revoke all on function public.fn_indireto_efetivo_retrato(jsonb) from public, anon;
revoke all on function public.fn_indireto_regra_param(text, jsonb, text) from public, anon;
revoke all on function public.fn_indireto_regra_qtd(text, jsonb, numeric, numeric) from public, anon;
revoke all on function public.fn_indireto_aplicar_regras(uuid, jsonb, uuid[]) from public, anon, authenticated;
revoke all on function public.fn_indireto_item_guarda() from public, anon, authenticated;
