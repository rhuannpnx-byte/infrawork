-- 0130 — Indireto detalhado: grupos e subgrupos dentro da composição mês a mês, linha avulsa (descrição, unidade
-- e preço próprios) e quantidade com 6 casas.
--
-- Até aqui a composição de um indireto analítico (0076) era uma lista de recursos do cadastro, cada um uma vez,
-- com a quantidade por mês da obra. Para montar o indireto como as planilhas de planejamento (grupos como "Mão de
-- obra indireta", "Aluguéis", "Alimentação", com linhas e subtotal por grupo):
--
--   * indireto_grupo: grupos do item, com um nível de subgrupo (parent_id). A ordem é a da tela. Excluir o grupo
--     leva os subgrupos e as linhas dele.
--   * indireto_insumo.grupo_id: a linha fica num grupo (ou sem grupo, como as composições que já existem).
--   * Linha avulsa: recurso_id nulo, com descricao, unidade e preco próprios (aluguel, água, refeição…). O preço
--     pode ficar em branco (conta zero, como o recurso sem preço). Mão de obra, equipamento e o que mais estiver no
--     cadastro continuam como linha do recurso, ao preço vigente.
--   * O mesmo recurso pode aparecer em mais de uma linha (o motorista em Laboratório e em Topografia): sai o
--     unique (indireto_id, recurso_id). A linha passa a ser identificada pelo insumo_id, que a tela já gera ao criar
--     (gravar de novo com o mesmo id não duplica).
--   * indireto_insumo_mes.quantidade passa a numeric(18,6): as linhas calculadas pelo efetivo (próxima migração)
--     precisam das casas a mais para a soma fechar no centavo.
--
-- Nada muda para o que já existe: as linhas atuais ficam sem grupo, os totais são os mesmos (o preço da linha do
-- cadastro continua o preço vigente) e quem grava só pelo recurso_id (o assistente de IA, a planilha antiga)
-- continua funcionando enquanto o recurso aparecer numa linha só.

-- ── 1. Grupos ────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.indireto_grupo (
  id uuid primary key default gen_random_uuid(),
  indireto_id uuid not null references public.indireto_item(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  parent_id uuid,
  nome text not null,
  ordem integer not null default 0,
  constraint indireto_grupo_id_indireto_key unique (id, indireto_id),
  constraint fk_indireto_grupo_pai foreign key (parent_id, indireto_id)
    references public.indireto_grupo (id, indireto_id) on delete cascade,
  constraint chk_indireto_grupo_nome check (btrim(nome) <> '' and length(nome) <= 200),
  constraint chk_indireto_grupo_pai check (parent_id is null or parent_id <> id)
);
create index if not exists idx_indireto_grupo_indireto on public.indireto_grupo (indireto_id);
create index if not exists idx_indireto_grupo_obra on public.indireto_grupo (obra_id);

comment on table public.indireto_grupo is
  'Grupo (ou subgrupo, com parent_id) da composição mês a mês de um indireto analítico. Gravado só por indireto_grade_salvar.';

alter table public.indireto_grupo enable row level security;
drop policy if exists indireto_grupo_select on public.indireto_grupo;
create policy indireto_grupo_select on public.indireto_grupo for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
revoke all on table public.indireto_grupo from anon, authenticated;
grant select on table public.indireto_grupo to authenticated;

drop trigger if exists trg_cadeia_trava on public.indireto_grupo;
create trigger trg_cadeia_trava before insert or delete or update on public.indireto_grupo
  for each row execute function public.fn_cadeia_trava();

-- Um nível só: o pai não pode ser subgrupo, e o grupo que tem subgrupos não pode virar subgrupo.
create or replace function public.fn_indireto_grupo_nivel()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.parent_id is null then return new; end if;
  if exists (select 1 from public.indireto_grupo p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception 'O grupo "%" fica dentro de um subgrupo: a composição tem grupo e subgrupo, sem um terceiro nível.', new.nome
      using errcode = '23514';
  end if;
  if exists (select 1 from public.indireto_grupo c where c.parent_id = new.id) then
    raise exception 'O grupo "%" tem subgrupos e não pode virar subgrupo de outro.', new.nome
      using errcode = '23514';
  end if;
  return new;
end $function$;
revoke all on function public.fn_indireto_grupo_nivel() from public, anon, authenticated;

drop trigger if exists trg_indireto_grupo_nivel on public.indireto_grupo;
create trigger trg_indireto_grupo_nivel before insert or update of parent_id on public.indireto_grupo
  for each row execute function public.fn_indireto_grupo_nivel();

-- ── 2. A linha: grupo, linha avulsa, recurso repetido ────────────────────────────────────────────────────────

alter table public.indireto_insumo
  add column if not exists grupo_id uuid,
  add column if not exists descricao text,
  add column if not exists unidade text,
  add column if not exists preco numeric(14,4);

alter table public.indireto_insumo alter column recurso_id drop not null;
alter table public.indireto_insumo drop constraint if exists indireto_insumo_indireto_id_recurso_id_key;

alter table public.indireto_insumo
  drop constraint if exists fk_indireto_insumo_grupo,
  add constraint fk_indireto_insumo_grupo foreign key (grupo_id, indireto_id)
    references public.indireto_grupo (id, indireto_id) on delete cascade,
  drop constraint if exists chk_indireto_insumo_tipo,
  add constraint chk_indireto_insumo_tipo check (
    (recurso_id is not null and descricao is null and unidade is null and preco is null)
    or (recurso_id is null
        and btrim(coalesce(descricao, '')) <> '' and length(descricao) <= 300
        and btrim(coalesce(unidade, '')) <> '' and length(unidade) <= 30
        and (preco is null or preco >= 0)));

create index if not exists idx_indireto_insumo_grupo on public.indireto_insumo (grupo_id);
create index if not exists idx_indireto_insumo_indireto on public.indireto_insumo (indireto_id);

comment on table public.indireto_insumo is
  'Linha da composição de um indireto analítico: recurso do cadastro (preço vigente) ou linha avulsa (descricao, unidade e preco). Gravado só por indireto_grade_salvar.';
comment on column public.indireto_insumo.preco is
  'Só na linha avulsa: preço unitário da linha (null = sem preço, conta zero).';

-- ── 3. Quantidade com 6 casas ────────────────────────────────────────────────────────────────────────────────

alter table public.indireto_insumo_mes alter column quantidade type numeric(18,6);

-- ── 4. Leitura da composição ─────────────────────────────────────────────────────────────────────────────────
-- {"meses": N, "grupos": [{"id", "parent_id", "nome", "ordem"}],
--  "insumos": [{"insumo_id", "recurso_id", "grupo_id", "avulsa", "codigo", "nome", "grupo", "unidade", "preco",
--               "ordem", "observacao", "qtd": {"1": 2, "3": 1.5}}]}
-- Na linha avulsa: recurso_id, codigo e grupo (do recurso) vêm nulos; nome e unidade são os da linha. "preco" é o
-- preço vigente do recurso ou o preço da linha avulsa (null = sem preço). A linha de base guarda este JSON.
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

-- ── 5. Total do item: o preço da linha avulsa entra na conta ─────────────────────────────────────────────────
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
    from (select round(sum(m.quantidade * coalesce(case when s.recurso_id is null then s.preco
                                                        else public.preco_vigente_recurso(s.recurso_id) end, 0)), 2)
                   as custo_mes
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

-- ── 6. Voltar a valor fechado apaga também os grupos ─────────────────────────────────────────────────────────
-- Corpo da 0076, com os grupos: a composição inteira (grupos e linhas) sai junto.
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
    if n = 0 then
      select count(*) into n from public.indireto_grupo where indireto_id = _indireto_id;
    end if;
    if n > 0 and not coalesce(_apagar_composicao, false) then
      return jsonb_build_object('ok', false, 'motivo', 'apagar_composicao', 'insumos', n, 'modo', it.modo,
                                'meses', it.meses, 'rev', it.grade_rev, 'valor_total', it.valor_total);
    end if;
    delete from public.indireto_insumo where indireto_id = _indireto_id;
    delete from public.indireto_grupo where indireto_id = _indireto_id;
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

-- ── 7. Gravação da grade ─────────────────────────────────────────────────────────────────────────────────────
-- Grava a grade do item analítico numa transação.
--   _dados = { "rev": <versão lida>, "meses": N?, "modo": "mesclar" | "substituir", "criar_recursos": bool,
--     "grupos": [ { "id": uuid?, "parent_id": uuid | null, "nome", "ordem"?, "remover"?: true } ],
--     "insumos": [ {
--        "insumo_id"?: uuid,                    -- a linha; sem ele, a linha do recurso (se o recurso está numa só)
--        "recurso_id"?: uuid | "recurso"?: {"grupo", "codigo", "nome", "unidade", "preco"},   -- linha do cadastro
--        "descricao"?, "unidade"?, "preco"?,   -- linha avulsa
--        "grupo_id"?: uuid | null  ou  "grupo"?: nome, "subgrupo"?: nome   -- onde a linha fica
--        "ordem"?, "observacao"?, "qtd": {"1": 2, "3": 1.5}, "remover"?: true } ] }
--   Grupos: o id é gerado por quem chama (gravar de novo com o mesmo id atualiza); sem id, nasce um. Grupo citado
--     pelo nome numa linha e que ainda não existe é criado. "remover" no grupo leva os subgrupos e as linhas que
--     ficarem nele (a remoção é feita depois das linhas: a linha movida para outro grupo na mesma chamada fica).
--   Linhas: com insumo_id que não existe, nasce a linha com esse id. Na linha que já existe, só os campos enviados
--     mudam (mandar recurso_id numa linha avulsa, ou descricao numa linha do cadastro, troca o tipo da linha).
--   mesclar (padrão): só o que veio muda; quantidade zero ou null apaga a célula. substituir: a grade fica igual à
--     lista (linha fora da lista sai; mês que não veio fica vazio; com "grupos", o grupo fora da lista sai).
--   "meses" muda o tamanho da grade; o que passar do último mês é apagado.
--   Devolve {ok, rev, valor_total, meses, recursos_criados} ou {ok:false, motivo:'desatualizado', rev}.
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
                                          ordem, observacao)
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
              nullif(btrim(e->>'observacao'), ''));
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
                               then nullif(btrim(e->>'observacao'), '') else s.observacao end
       where s.id = v_insumo;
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
  perform set_config('infrawork.indireto_rpc', v_flag, true);

  v_total := public.fn_indireto_recalc(_indireto_id);
  return jsonb_build_object('ok', true, 'rev', v_rev, 'valor_total', v_total, 'meses', v_meses,
                            'recursos_criados', n_criados);
end $function$;
