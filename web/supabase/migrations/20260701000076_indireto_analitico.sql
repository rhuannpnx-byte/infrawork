-- 0076 — Indireto analítico, parte do orçamento: o item de custo indireto pode ser uma composição de insumos com
-- quantidade por mês da obra, em vez de um valor fechado.
--
-- Até aqui o indireto era só um valor (indireto_item.valor_total). Agora o item tem dois modos:
--   modo = 'valor'      como antes: o valor é digitado (por período no contínuo; total no pontual e no parcelado).
--   modo = 'analitico'  composição mês a mês: insumos do cadastro de recursos (qualquer grupo e unidade), cada um
--                       com a quantidade do "Mês 1..N da obra" (indireto_item.meses, de 1 a 120). O total do item
--                       deixa de ser digitado: é a soma da grade, ao preço vigente de cada recurso.
-- Nenhuma obra existente muda: os itens que já existem ficam em 'valor', que continua sendo o padrão.
--
-- Decisões:
--   * Centavos: valor_total = Σ por mês de round(Σ por insumo de quantidade × preço vigente, 2). Arredonda POR MÊS e
--     soma (round do Postgres: meio para longe do zero). O motor do cronograma usa a mesma regra na migração
--     seguinte, para o custo do plano bater com o do orçamento ao centavo. Insumo sem preço vigente conta zero.
--   * Só as funções gravam a composição: indireto_insumo e indireto_insumo_mes têm leitura para a equipe da obra e
--     nenhuma regra de escrita. O modo, os meses, a versão da grade (grade_rev) e o total do item analítico só mudam
--     por indireto_definir_modo e indireto_grade_salvar (o gatilho fn_indireto_item_guarda recusa o resto). O item
--     pode nascer analítico por insert direto: entra com total zero e, sem meses informados, com os meses do plano.
--   * indireto_grade_salvar grava numa transação e confere a versão: quem manda um "rev" antigo recebe
--     {ok:false, motivo:'desatualizado', rev} e nada é gravado. O modo padrão é 'mesclar' (só o que veio muda; os
--     meses que não vieram ficam como estão; "remover" tira um insumo); 'substituir' troca a grade inteira e exige
--     a lista de insumos. Qualquer erro (mês fora da grade, quantidade negativa, recurso de outra obra) desfaz tudo.
--     Recurso que não existe é criado com o preço vigente quando criar_recursos = true, como em
--     importar_composicoes (recurso que já existe não tem o preço alterado); sem grupo e unidade, nasce ADM e "mês".
--   * indireto_definir_modo: virar analítico zera o total (até a grade ser preenchida) e é recusado se o item tem
--     tarefa no plano em edição (o valor deixa de ser "por período" e passa a ser o total) ou se está ligado a mais
--     de um serviço do orçamento. Voltar a valor fechado mantém o total atual como o valor e apaga a composição só
--     com _apagar_composicao = true; sem isso, devolve {ok:false, motivo:'apagar_composicao', insumos} e não mexe em
--     nada. A recusa por tarefa no plano em edição vale também na volta.
--   * Serviço do orçamento ligado a um item analítico: custo_total_calc = total da composição, sem multiplicar pela
--     quantidade de referência (custo_unitario_calc = total ÷ quantidade, ou o total quando a quantidade é zero).
--     Um item analítico só pode estar ligado a um serviço.
--   * Preço novo do recurso recalcula os itens analíticos que o usam (gatilho próprio em recurso_preco) e o
--     orçamento da obra é marcado para recálculo sempre que a grade é gravada, mesmo com o total igual (mudar a
--     distribuição entre os meses muda o plano).
--   * Provisório: o banco recusa tarefa de plano para item analítico. A distribuição "mês a mês" no cronograma chega
--     na migração seguinte; até lá, copiar um plano que tem tarefa de um item que virou analítico depois também é
--     recusado.
--   * excluir_obra apaga os indiretos antes da obra: a composição referencia o recurso com RESTRICT, e a ordem da
--     cascata a partir da obra não é garantida.

-- ── 1. O item: modo, meses e versão da grade ─────────────────────────────────────────────────────────────────

alter table public.indireto_item
  add column if not exists modo text not null default 'valor',
  add column if not exists meses smallint,
  add column if not exists grade_rev bigint not null default 0;

alter table public.indireto_item
  drop constraint if exists chk_indireto_modo,
  add constraint chk_indireto_modo check (
    (modo = 'valor' and meses is null) or (modo = 'analitico' and meses between 1 and 120));

comment on column public.indireto_item.modo is
  'valor = valor fechado (valor_total digitado); analitico = composição de insumos por mês (valor_total = soma da grade).';
comment on column public.indireto_item.meses is
  'Só no analítico: quantos meses a grade tem (Mês 1 = mês do início do plano).';
comment on column public.indireto_item.grade_rev is
  'Versão da grade do analítico: indireto_grade_salvar recusa gravar sobre uma versão antiga.';

-- ── 2. A composição e a grade ────────────────────────────────────────────────────────────────────────────────

create table if not exists public.indireto_insumo (
  id uuid primary key default gen_random_uuid(),
  indireto_id uuid not null references public.indireto_item(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  recurso_id uuid not null references public.recurso(id) on delete restrict,
  ordem integer not null default 0,
  observacao text,
  unique (indireto_id, recurso_id)
);
create index if not exists idx_indireto_insumo_recurso on public.indireto_insumo (recurso_id);
create index if not exists idx_indireto_insumo_obra on public.indireto_insumo (obra_id);

create table if not exists public.indireto_insumo_mes (
  insumo_id uuid not null references public.indireto_insumo(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  mes smallint not null check (mes between 1 and 120),
  -- zero = sem linha
  quantidade numeric(14,4) not null check (quantidade > 0),
  primary key (insumo_id, mes)
);
create index if not exists idx_indireto_insumo_mes_obra on public.indireto_insumo_mes (obra_id);

comment on table public.indireto_insumo is
  'Insumo (recurso do cadastro) da composição de um indireto analítico. Gravado só por indireto_grade_salvar.';
comment on table public.indireto_insumo_mes is
  'Quantidade do insumo no mês da obra (1..indireto_item.meses), na unidade do recurso. Sem linha = zero.';

alter table public.indireto_insumo enable row level security;
alter table public.indireto_insumo_mes enable row level security;

-- leitura: a mesma do indireto_item (equipe da obra, sem o cliente); gravação: só as funções
drop policy if exists indireto_insumo_select on public.indireto_insumo;
create policy indireto_insumo_select on public.indireto_insumo for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
drop policy if exists indireto_insumo_mes_select on public.indireto_insumo_mes;
create policy indireto_insumo_mes_select on public.indireto_insumo_mes for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));

revoke all on table public.indireto_insumo, public.indireto_insumo_mes from anon, authenticated;
grant select on table public.indireto_insumo, public.indireto_insumo_mes to authenticated;

-- a composição é parte da cadeia do orçamento: com plano vigente, não muda
drop trigger if exists trg_cadeia_trava on public.indireto_insumo;
create trigger trg_cadeia_trava before insert or delete or update on public.indireto_insumo
  for each row execute function public.fn_cadeia_trava();
drop trigger if exists trg_cadeia_trava on public.indireto_insumo_mes;
create trigger trg_cadeia_trava before insert or delete or update on public.indireto_insumo_mes
  for each row execute function public.fn_cadeia_trava();

-- ── 3. Leitura da composição (a view do plano e a linha de base usam na migração seguinte) ───────────────────
-- {"meses": N, "insumos": [{"insumo_id", "recurso_id", "codigo", "nome", "grupo", "unidade", "preco", "ordem",
--   "observacao", "qtd": {"1": 2, "3": 1.5}}]}; null quando o item não é analítico ou quem chama não o vê.
-- "preco" é o preço vigente do recurso (null = sem preço). Roda com a permissão de quem chama.
create or replace function public.indireto_analitico_json(_indireto_id uuid)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select case when i.modo = 'analitico' then jsonb_build_object(
           'meses', i.meses,
           'insumos', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'insumo_id', s.id,
                      'recurso_id', s.recurso_id,
                      'codigo', r.codigo,
                      'nome', r.nome,
                      'grupo', r.grupo,
                      'unidade', r.unidade,
                      'preco', trim_scale(public.preco_vigente_recurso(s.recurso_id)),
                      'ordem', s.ordem,
                      'observacao', s.observacao,
                      'qtd', coalesce((select jsonb_object_agg(m.mes::text, trim_scale(m.quantidade))
                                         from public.indireto_insumo_mes m
                                        where m.insumo_id = s.id), '{}'::jsonb))
                    order by s.ordem, s.id)
               from public.indireto_insumo s
               join public.recurso r on r.id = s.recurso_id
              where s.indireto_id = i.id), '[]'::jsonb))
         end
    from public.indireto_item i
   where i.id = _indireto_id
$function$;

-- ── 4. Internas: meses do plano e o total do item ────────────────────────────────────────────────────────────
-- Meses do plano de referência (o em edição; sem ele, a linha de base de referência), do mês do início ao mês do
-- último término; 12 quando não há plano com datas.
create or replace function public.fn_indireto_meses_padrao(_obra_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce((
    select least(120, greatest(1,
             (extract(year from x.fim)::int - extract(year from x.ini)::int) * 12
             + extract(month from x.fim)::int - extract(month from x.ini)::int + 1))
      from (select p.data_referencia_inicio as ini,
                   coalesce((select max(t.data_fim) from public.planejamento_tarefa t
                              where t.planejamento_id = p.id), p.prazo) as fim
              from public.planejamento p
             where p.id = coalesce(
                     (select e.id from public.planejamento e
                       where e.obra_id = _obra_id and not e.is_baseline
                       order by e.created_at desc limit 1),
                     public.planejamento_referencia(_obra_id))) x
     where x.fim >= x.ini), 12)
$function$;
revoke execute on function public.fn_indireto_meses_padrao(uuid) from authenticated;

-- Total do item analítico = soma, mês a mês, do custo do mês arredondado em centavos. Marca o orçamento da obra
-- para recálculo sempre, mesmo com o total igual. Devolve o total (null se o item não é analítico).
create or replace function public.fn_indireto_recalc(_indireto_id uuid)
returns numeric
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_obra uuid; v_modo text; v_total numeric(14,2); v_flag text;
begin
  -- trava o item antes de somar: grade e preço gravados ao mesmo tempo não deixam um total velho por cima do novo
  select obra_id, modo into v_obra, v_modo from public.indireto_item where id = _indireto_id for update;
  if v_obra is null or v_modo <> 'analitico' then return null; end if;

  select coalesce(sum(t.custo_mes), 0) into v_total
    from (select round(sum(m.quantidade * coalesce(public.preco_vigente_recurso(s.recurso_id), 0)), 2) as custo_mes
            from public.indireto_insumo s
            join public.indireto_insumo_mes m on m.insumo_id = s.id
           where s.indireto_id = _indireto_id
           group by m.mes) t;

  v_flag := coalesce(current_setting('infrawork.indireto_rpc', true), '');
  perform set_config('infrawork.indireto_rpc', '1', true);
  update public.indireto_item set valor_total = v_total where id = _indireto_id;
  perform set_config('infrawork.indireto_rpc', v_flag, true);

  perform public.fn_orc_marcar_recalculo(v_obra);
  return v_total;
end $function$;
revoke execute on function public.fn_indireto_recalc(uuid) from authenticated;

-- ── 5. Guarda do item: modo, meses, versão e o total do analítico só mudam pelas funções ─────────────────────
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
     or new.grade_rev is distinct from old.grade_rev then
    raise exception 'O modo, os meses e a versão da grade do indireto só mudam por indireto_definir_modo e indireto_grade_salvar.'
      using errcode = '23514';
  end if;
  if old.modo = 'analitico' and new.valor_total is distinct from old.valor_total then
    raise exception 'O total deste indireto é a soma da composição mês a mês: altere as quantidades na grade.'
      using errcode = '23514';
  end if;
  return new;
end $function$;
revoke all on function public.fn_indireto_item_guarda() from public, anon, authenticated;

drop trigger if exists trg_indireto_item_guarda on public.indireto_item;
create trigger trg_indireto_item_guarda before insert or update on public.indireto_item
  for each row execute function public.fn_indireto_item_guarda();

-- ── 6. Funções que o usuário chama ───────────────────────────────────────────────────────────────────────────
-- Muda o modo do item. Devolve {ok, modo, meses, rev, valor_total}; sem mudança, com "inalterado": true (para
-- mudar o número de meses de um item que já é analítico, use indireto_grade_salvar).
create or replace function public.indireto_definir_modo(
  _indireto_id uuid,
  _modo text,
  _meses integer default null,
  _apagar_composicao boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_obra uuid; it record; v_meses integer; n integer; v_flag text;
begin
  select obra_id into v_obra from public.indireto_item where id = _indireto_id;
  if v_obra is null then
    raise exception 'Custo indireto não encontrado' using errcode = 'P0002';
  end if;
  if not public.pode_editar_orcamento(v_obra) then
    raise exception 'Sem permissão para editar o orçamento desta obra' using errcode = '42501';
  end if;
  if _modo is null or _modo not in ('valor', 'analitico') then
    raise exception 'Modo inválido: use "valor" (valor fechado) ou "analitico" (composição mês a mês)'
      using errcode = '22023';
  end if;

  select id, modo, meses, grade_rev, valor_total into it
    from public.indireto_item where id = _indireto_id for update;
  if it.modo = _modo then
    return jsonb_build_object('ok', true, 'inalterado', true, 'modo', it.modo, 'meses', it.meses,
                              'rev', it.grade_rev, 'valor_total', it.valor_total);
  end if;

  -- o valor do item muda de sentido (por período ↔ total): não pode haver tarefa dele no plano em edição
  if exists (select 1
               from public.planejamento_tarefa t
               join public.planejamento p on p.id = t.planejamento_id
               join public.item_orcamentario io on io.id = t.item_orcamentario_id
              where io.indireto_id = _indireto_id and p.obra_id = v_obra and not p.is_baseline) then
    raise exception '%', case when _modo = 'analitico'
      then 'Este indireto tem tarefa no plano em edição: exclua a tarefa antes de mudar para composição mês a mês (o valor do item deixa de ser por período e passa a ser o total).'
      else 'Este indireto tem tarefa no plano em edição: exclua a tarefa antes de voltar a valor fechado.' end
      using errcode = '23514';
  end if;

  v_flag := coalesce(current_setting('infrawork.indireto_rpc', true), '');
  if _modo = 'analitico' then
    select count(*) into n from public.item_orcamentario where indireto_id = _indireto_id;
    if n > 1 then
      raise exception 'Este indireto está ligado a % serviços do orçamento: deixe só um antes de mudar para composição mês a mês (o total entraria uma vez em cada).', n
        using errcode = '23514';
    end if;
    v_meses := coalesce(_meses, public.fn_indireto_meses_padrao(v_obra));
    if v_meses < 1 or v_meses > 120 then
      raise exception 'O número de meses deve ficar entre 1 e 120' using errcode = '22023';
    end if;
    perform set_config('infrawork.indireto_rpc', '1', true);
    update public.indireto_item
       set modo = 'analitico', meses = v_meses, grade_rev = grade_rev + 1
     where id = _indireto_id;
    perform set_config('infrawork.indireto_rpc', v_flag, true);
    -- o total passa a ser a soma da grade (zero até preencher)
    perform public.fn_indireto_recalc(_indireto_id);
  else
    select count(*) into n from public.indireto_insumo where indireto_id = _indireto_id;
    if n > 0 and not coalesce(_apagar_composicao, false) then
      return jsonb_build_object('ok', false, 'motivo', 'apagar_composicao', 'insumos', n, 'modo', it.modo,
                                'meses', it.meses, 'rev', it.grade_rev, 'valor_total', it.valor_total);
    end if;
    delete from public.indireto_insumo where indireto_id = _indireto_id;
    -- o total da composição fica como o valor fechado
    perform set_config('infrawork.indireto_rpc', '1', true);
    update public.indireto_item
       set modo = 'valor', meses = null, grade_rev = grade_rev + 1
     where id = _indireto_id;
    perform set_config('infrawork.indireto_rpc', v_flag, true);
    perform public.fn_orc_marcar_recalculo(v_obra);
  end if;

  select modo, meses, grade_rev, valor_total into it from public.indireto_item where id = _indireto_id;
  return jsonb_build_object('ok', true, 'modo', it.modo, 'meses', it.meses, 'rev', it.grade_rev,
                            'valor_total', it.valor_total);
end $function$;

-- Grava a grade do item analítico numa transação.
--   _dados = { "rev": <versão lida>, "meses": N?, "modo": "mesclar" | "substituir", "criar_recursos": bool,
--              "insumos": [ { "recurso_id": uuid  |  "recurso": {"grupo", "codigo", "nome", "unidade", "preco"},
--                             "ordem"?, "observacao"?, "qtd": {"1": 2, "3": 1.5}, "remover"?: true } ] }
--   mesclar (padrão): só os insumos e os meses enviados mudam; quantidade zero ou null apaga a célula; "remover"
--     tira o insumo da grade. substituir: a grade fica igual à lista (insumo fora da lista sai; mês que não veio
--     fica vazio). "meses" muda o tamanho da grade; o que passar do último mês é apagado.
--   Devolve {ok, rev, valor_total, meses, recursos_criados} ou {ok:false, motivo:'desatualizado', rev}.
create or replace function public.indireto_grade_salvar(_indireto_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_obra uuid; it record;
  v_modo text; v_meses integer; v_criar boolean; v_rev bigint;
  e jsonb; rec jsonb; v_qtd jsonb; v_pos integer;
  v_rec uuid; v_insumo uuid; v_rotulo text; v_grupo text; v_codigo text; v_nome text; v_unidade text;
  v_preco numeric; n integer; v_ruins text; v_flag text; v_total numeric;
  v_vistos uuid[] := '{}'; v_ficam uuid[] := '{}'; n_criados integer := 0;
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

  select id, codigo, modo, meses, grade_rev into it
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
  if v_modo = 'substituir' and coalesce(jsonb_typeof(_dados->'insumos'), 'null') <> 'array' then
    raise exception 'Para substituir a grade inteira, envie a lista "insumos" (lista vazia apaga todos)'
      using errcode = '22023';
  end if;

  for e, v_pos in
    select t.value, (t.ordinality - 1)::integer
      from jsonb_array_elements(case when jsonb_typeof(_dados->'insumos') = 'array'
                                     then _dados->'insumos' else '[]'::jsonb end) with ordinality t
     order by t.ordinality
  loop
    if jsonb_typeof(e) <> 'object' then
      raise exception 'Insumo %: formato inválido', v_pos + 1 using errcode = '22023';
    end if;

    -- recurso: pelo id; ou pelo código; ou pelo nome (no grupo informado)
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

    if v_rec = any (v_vistos) then
      raise exception 'Insumo repetido na grade: "%"', v_rotulo using errcode = '23505';
    end if;
    v_vistos := v_vistos || v_rec;

    if coalesce(nullif(e->>'remover', '')::boolean, false) then
      delete from public.indireto_insumo where indireto_id = _indireto_id and recurso_id = v_rec;
      continue;
    end if;
    v_ficam := v_ficam || v_rec;

    insert into public.indireto_insumo as alvo (indireto_id, obra_id, recurso_id, ordem, observacao)
    values (_indireto_id, v_obra, v_rec,
            coalesce(nullif(e->>'ordem', '')::integer,
                     case when v_modo = 'substituir' then v_pos
                          else (select coalesce(max(s.ordem), -1) + 1
                                  from public.indireto_insumo s where s.indireto_id = _indireto_id) end),
            nullif(btrim(e->>'observacao'), ''))
    on conflict (indireto_id, recurso_id) do update
      set ordem = case when v_modo = 'substituir' or nullif(e->>'ordem', '') is not null
                       then excluded.ordem else alvo.ordem end,
          observacao = case when v_modo = 'substituir' or e ? 'observacao'
                            then excluded.observacao else alvo.observacao end
    returning alvo.id into v_insumo;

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
    select v_insumo, v_obra, k.key::smallint, round((k.value #>> '{}')::numeric, 4)
      from jsonb_each(v_qtd) k
     where jsonb_typeof(k.value) = 'number' and round((k.value #>> '{}')::numeric, 4) > 0;
  end loop;

  if v_modo = 'substituir' then
    delete from public.indireto_insumo where indireto_id = _indireto_id and recurso_id <> all (v_ficam);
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
  perform set_config('infrawork.indireto_rpc', v_flag, true);

  v_total := public.fn_indireto_recalc(_indireto_id);
  return jsonb_build_object('ok', true, 'rev', v_rev, 'valor_total', v_total, 'meses', v_meses,
                            'recursos_criados', n_criados);
end $function$;

-- ── 7. Preço novo do recurso recalcula os indiretos analíticos que o usam ────────────────────────────────────
create or replace function public.fn_indireto_preco_propagate()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_recurso uuid; r record;
begin
  if public.excluindo_obra() then return null; end if;
  -- só o que muda o preço vigente interessa
  if tg_op = 'DELETE' then
    if not old.is_vigente then return null; end if;
    v_recurso := old.recurso_id;
  elsif tg_op = 'INSERT' then
    if not new.is_vigente then return null; end if;
    v_recurso := new.recurso_id;
  else
    if new.is_vigente = old.is_vigente and (not new.is_vigente or new.custo_unitario = old.custo_unitario) then
      return null;
    end if;
    v_recurso := new.recurso_id;
  end if;
  for r in select distinct s.indireto_id from public.indireto_insumo s
            where s.recurso_id = v_recurso order by s.indireto_id loop
    perform public.fn_indireto_recalc(r.indireto_id);
  end loop;
  return null;
end $function$;
revoke all on function public.fn_indireto_preco_propagate() from public, anon, authenticated;

drop trigger if exists trg_indireto_preco_propagate on public.recurso_preco;
create trigger trg_indireto_preco_propagate after insert or delete or update on public.recurso_preco
  for each row execute function public.fn_indireto_preco_propagate();

-- ── 8. Custo do serviço ligado a um indireto analítico = total da composição ─────────────────────────────────
-- Corpo de antes, com o ramo do analítico: o total não é multiplicado pela quantidade de referência. O item
-- analítico aceita um serviço só (o total entraria uma vez em cada).
create or replace function public.fn_item_orc_linha_calc()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  ind_valor numeric(14,2);
  ind_modo  text;
begin
  new.updated_at := now();

  if new.tipo = 'receita' then
    new.custo_unitario_calc := null;
    new.venda_total_calc    := coalesce(new.quantidade, 0) * coalesce(new.venda_unitaria, 0);
    -- custo_total_calc/lucratividade: apropriados por recalcular_orcamento
    if tg_op = 'INSERT' then
      new.custo_total_calc        := 0;
      new.lucratividade_perc_calc := null;
    end if;
  elsif new.tipo = 'servico_grupo' then
    if new.indireto_id is not null then
      select valor_total, modo into ind_valor, ind_modo from public.indireto_item where id = new.indireto_id;
      if ind_modo = 'analitico' then
        if (tg_op = 'INSERT' or new.indireto_id is distinct from old.indireto_id)
           and exists (select 1 from public.item_orcamentario o
                        where o.indireto_id = new.indireto_id and o.id <> new.id) then
          raise exception 'Este indireto é uma composição mês a mês e já está ligado a outro serviço do orçamento (o total entraria duas vezes).'
            using errcode = '23514';
        end if;
        -- composição mês a mês: o valor do item já é o total
        new.custo_total_calc    := coalesce(ind_valor, 0);
        new.custo_unitario_calc := case when coalesce(new.quantidade_referencia, 0) > 0
                                        then coalesce(ind_valor, 0) / new.quantidade_referencia
                                        else coalesce(ind_valor, 0) end;
        return new;
      end if;
      new.custo_unitario_calc := coalesce(ind_valor, 0);
    elsif new.servico_id is not null then
      new.custo_unitario_calc := coalesce(public.servico_custo_unit(new.servico_id), 0);
    else
      new.custo_unitario_calc := 0;
    end if;
    new.custo_total_calc := coalesce(new.quantidade_referencia, 0) * new.custo_unitario_calc;
    -- venda_total_calc e lucratividade_perc_calc: recalcular_orcamento
  else
    new.custo_unitario_calc := null;
  end if;

  return new;
end
$function$;

-- ── 9. Provisório: sem tarefa de plano para item analítico (a distribuição mês a mês chega na próxima migração) ─
-- Corpo da 0066, com a recusa no começo.
create or replace function public.fn_indireto_parcelas_limite()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_plano uuid; v_item uuid; v_soma numeric;
begin
  select planejamento_id, item_orcamentario_id into v_plano, v_item
    from public.planejamento_tarefa where id = new.tarefa_id;
  if exists (select 1 from public.item_orcamentario io
               join public.indireto_item ii on ii.id = io.indireto_id
              where io.id = v_item and ii.modo = 'analitico') then
    raise exception 'Este indireto é uma composição mês a mês: a tarefa dele no cronograma ainda não está disponível.'
      using errcode = '23514';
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

-- ── 10. Excluir obra: os indiretos saem antes (a composição referencia o recurso com RESTRICT) ───────────────
create or replace function public.excluir_obra(_obra_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform set_config('infrawork.excluindo_obra', '1', true);
  -- ordem: as chaves NO ACTION entre ramos da cascata (tarefa → equipe, item de CPU → recurso, item do orçamento →
  -- serviço, viagem → item) são conferidas no fim de cada comando aninhado da cascata
  delete from public.viagem_ficha where obra_id = _obra_id;
  delete from public.planejamento where obra_id = _obra_id;
  delete from public.cpu where obra_id = _obra_id;
  delete from public.item_orcamentario where obra_id = _obra_id;
  -- composição do indireto → recurso
  delete from public.indireto_item where obra_id = _obra_id;
  delete from public.obras where id = _obra_id;
  perform set_config('infrawork.excluindo_obra', '', true);
end $function$;
