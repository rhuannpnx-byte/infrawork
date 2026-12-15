-- Taxas com componentes livres (demanda 1 do InfraWork comercial).
--
-- Cada taxa (encargos_sociais_regime) passa a ter uma lista de componentes — nome, percentual e a base, venda ou
-- custo — no lugar das 7 colunas fixas. A conta é uma só, em todo o sistema:
--   taxas = venda × (soma dos componentes sobre a venda) + custo × (soma dos componentes sobre o custo)
-- O custo é o que entra no lucro: o custo dos serviços da planilha (direto + indireto ligado).
--
-- * componentes (jsonb): [{ "nome": "ISS", "perc": 0.05, "base": "venda" }, …], perc em fração (0,05 = 5%).
-- * total_perc_calc continua sendo a parte sobre a venda; total_custo_perc_calc é a parte sobre o custo.
-- * As taxas existentes migram: os 7 componentes com valor viram a lista, todos sobre a venda (resultado igual).
-- * Janela de publicação: quem ainda grava pelas 7 colunas (web e MCP antigos) continua funcionando — o gatilho
--   monta os componentes sobre a venda a partir delas e mantém os sobre o custo. As colunas antigas são mantidas em
--   dia a partir dos componentes (parte sobre a venda) e saem numa limpeza posterior.

-- ── 1. Colunas ────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.encargos_sociais_regime
  add column if not exists componentes jsonb not null default '[]'::jsonb,
  add column if not exists total_custo_perc_calc numeric(7,4) not null default 0;
comment on column public.encargos_sociais_regime.componentes is
  'Componentes da taxa: [{nome, perc (fração: 0,05 = 5%), base: venda|custo}]. Taxas = venda × Σ venda + custo × Σ custo.';
comment on column public.encargos_sociais_regime.total_perc_calc is
  'Soma dos componentes sobre a venda (fração), calculada pelo gatilho.';
comment on column public.encargos_sociais_regime.total_custo_perc_calc is
  'Soma dos componentes sobre o custo (fração), calculada pelo gatilho.';

-- ── 2. Gatilho: componentes válidos, totais e as colunas antigas em dia ───────────────────────────────────────
create or replace function public.fn_encargos_total_calc() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  c jsonb; v_nome text; v_base text; v_perc numeric; legado jsonb; mudou_legado boolean := false;
begin
  if new.componentes is null or jsonb_typeof(new.componentes) <> 'array' then
    new.componentes := '[]'::jsonb;
  end if;
  if tg_op = 'UPDATE' then
    mudou_legado := (new.iss_perc, new.pis_perc, new.cofins_perc, new.csll_perc, new.irpj_perc, new.cprb_perc, new.outros_perc)
      is distinct from (old.iss_perc, old.pis_perc, old.cofins_perc, old.csll_perc, old.irpj_perc, old.cprb_perc, old.outros_perc);
  end if;

  -- quem grava pelas 7 colunas antigas: elas viram os componentes sobre a venda; os sobre o custo ficam
  if (tg_op = 'INSERT' and jsonb_array_length(new.componentes) = 0)
     or (tg_op = 'UPDATE' and mudou_legado and new.componentes is not distinct from old.componentes) then
    select coalesce(jsonb_agg(jsonb_build_object('nome', x.nome, 'perc', x.perc, 'base', 'venda') order by x.k), '[]'::jsonb)
      into legado
      from (values (1, 'ISS', new.iss_perc), (2, 'PIS', new.pis_perc), (3, 'COFINS', new.cofins_perc),
                   (4, 'CSLL', new.csll_perc), (5, 'IRPJ', new.irpj_perc), (6, 'CPRB', new.cprb_perc),
                   (7, 'Outros', new.outros_perc)) as x(k, nome, perc)
     where coalesce(x.perc, 0) <> 0;
    new.componentes := legado || coalesce(
      (select jsonb_agg(e) from jsonb_array_elements(new.componentes) e where e->>'base' = 'custo'), '[]'::jsonb);
  end if;

  if jsonb_array_length(new.componentes) > 30 then
    raise exception 'A taxa aceita no máximo 30 componentes' using errcode = '22023';
  end if;
  for c in select e from jsonb_array_elements(new.componentes) e loop
    if jsonb_typeof(c) <> 'object' then
      raise exception 'Componente da taxa inválido' using errcode = '22023';
    end if;
    v_nome := btrim(coalesce(c->>'nome', ''));
    v_base := coalesce(nullif(c->>'base', ''), 'venda');
    if v_nome = '' then raise exception 'Todo componente da taxa precisa de nome' using errcode = '22023'; end if;
    if length(v_nome) > 60 then
      raise exception 'Nome do componente "%" passa de 60 caracteres', left(v_nome, 20) using errcode = '22023';
    end if;
    if v_base not in ('venda', 'custo') then
      raise exception 'O componente "%" precisa incidir sobre a venda ou sobre o custo', v_nome using errcode = '22023';
    end if;
    begin
      v_perc := (c->>'perc')::numeric;
    exception when others then
      raise exception 'Percentual inválido no componente "%"', v_nome using errcode = '22023';
    end;
    if v_perc is null or v_perc < 0 or v_perc > 1 then
      raise exception 'O percentual do componente "%" precisa ficar entre 0%% e 100%%', v_nome using errcode = '22023';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(new.componentes) e
              group by lower(btrim(e->>'nome')), coalesce(nullif(e->>'base', ''), 'venda') having count(*) > 1) then
    raise exception 'Há componente repetido na mesma base' using errcode = '22023';
  end if;

  -- forma única: nome aparado, base explícita, percentual com 4 casas (0,01%)
  select coalesce(jsonb_agg(jsonb_build_object('nome', btrim(e->>'nome'), 'perc', round((e->>'perc')::numeric, 4),
                                               'base', coalesce(nullif(e->>'base', ''), 'venda')) order by k), '[]'::jsonb)
    into new.componentes
    from jsonb_array_elements(new.componentes) with ordinality as t(e, k);

  select coalesce(sum((e->>'perc')::numeric) filter (where e->>'base' = 'venda'), 0),
         coalesce(sum((e->>'perc')::numeric) filter (where e->>'base' = 'custo'), 0)
    into new.total_perc_calc, new.total_custo_perc_calc
    from jsonb_array_elements(new.componentes) e;

  -- as colunas antigas acompanham a parte sobre a venda (quem ainda lê por elas)
  select coalesce(sum(p) filter (where n = 'ISS'), 0), coalesce(sum(p) filter (where n = 'PIS'), 0),
         coalesce(sum(p) filter (where n = 'COFINS'), 0), coalesce(sum(p) filter (where n = 'CSLL'), 0),
         coalesce(sum(p) filter (where n = 'IRPJ'), 0), coalesce(sum(p) filter (where n = 'CPRB'), 0)
    into new.iss_perc, new.pis_perc, new.cofins_perc, new.csll_perc, new.irpj_perc, new.cprb_perc
    from (select upper(e->>'nome') as n, (e->>'perc')::numeric as p
            from jsonb_array_elements(new.componentes) e where e->>'base' = 'venda') x;
  new.outros_perc := new.total_perc_calc
    - (new.iss_perc + new.pis_perc + new.cofins_perc + new.csll_perc + new.irpj_perc + new.cprb_perc);
  return new;
end $$;
revoke execute on function public.fn_encargos_total_calc() from public, anon, authenticated;

-- ── 3. A conta única ──────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.taxas_valor(_venda numeric, _custo numeric, _aliquota_venda numeric, _aliquota_custo numeric)
    returns numeric
    language sql immutable parallel safe
    set search_path to 'public'
    as $$
  select coalesce(_venda, 0) * coalesce(_aliquota_venda, 0) + coalesce(_custo, 0) * coalesce(_aliquota_custo, 0)
$$;
comment on function public.taxas_valor(numeric, numeric, numeric, numeric) is
  'Valor das taxas: venda × alíquota sobre a venda + custo × alíquota sobre o custo (a mesma conta do web e do MCP).';

-- a taxa vigente da obra numa data: ativa, com a data dentro da vigência, a de início mais recente
create or replace function public.taxa_vigente(_obra_id uuid, _data date default current_date)
    returns table (id uuid, nome text, aliquota_venda numeric, aliquota_custo numeric)
    language sql stable
    set search_path to 'public'
    as $$
  select r.id, r.nome, coalesce(r.total_perc_calc, 0), coalesce(r.total_custo_perc_calc, 0)
    from public.encargos_sociais_regime r
   where r.obra_id = _obra_id
     and r.ativo
     and (r.vigencia_inicio is null or r.vigencia_inicio <= coalesce(_data, current_date))
     and (r.vigencia_fim is null or r.vigencia_fim >= coalesce(_data, current_date))
   order by r.vigencia_inicio desc nulls last, r.created_at desc
   limit 1
$$;
comment on function public.taxa_vigente(uuid, date) is
  'Taxa vigente da obra na data (ativa, vigência inclui a data, início mais recente) com as alíquotas sobre a venda e sobre o custo.';

-- ── 4. Recálculo do orçamento com a conta única ───────────────────────────────────────────────────────────────
create or replace function public.recalcular_orcamento(_obra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  obra_av         numeric;   -- alíquota sobre a venda
  obra_ac         numeric;   -- alíquota sobre o custo
  max_nivel       smallint;
  lvl             smallint;
  itens_total     int;
  custo_total     numeric(14,2);
  venda_total     numeric(14,2);
  lucr_global     numeric(7,4);
  inicio_ms       bigint;
begin
  if not public.chamada_autorizada(_obra_id, 'orcamento') then
    raise exception 'Sem permissão para recalcular o orçamento desta obra' using errcode = '42501';
  end if;
  inicio_ms := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  perform pg_advisory_xact_lock(hashtext('orc:' || _obra_id::text));
  -- as escritas do próprio recálculo não marcam a obra de novo
  perform set_config('infrawork.recalc_em_curso', '1', true);

  -- taxas = taxa vigente cadastrada em Taxas: venda × parte sobre a venda + custo × parte sobre o custo
  -- (taxa_vigente e taxas_valor, as mesmas da vw_orcamento_consolidado)
  select t.aliquota_venda, t.aliquota_custo into obra_av, obra_ac from public.taxa_vigente(_obra_id) t;
  obra_av := coalesce(obra_av, 0);
  obra_ac := coalesce(obra_ac, 0);

  -- 1) receitas: venda da linha
  update public.item_orcamentario
     set updated_at = now()
   where obra_id = _obra_id and tipo = 'receita';

  -- 2) frações do rateio
  perform public.fn_item_orc_aloc_recalcular(_obra_id);

  -- 3) serviços: quantidade (não-manual) e venda rateada; o trigger refaz o custo
  update public.item_orcamentario g
     set qtd_ref_modo = case
           when g.qtd_ref_modo = 'manual' then 'manual'
           when (select count(*) from public.item_orc_alocacao a
                  where a.grupo_id = g.id and a.compoe_qtd) = 1 then 'heranca'
           else 'soma_filhos'
         end,
         quantidade_referencia = case
           when g.qtd_ref_modo = 'manual' then g.quantidade_referencia
           else coalesce((select sum(r.quantidade * a.fracao)
                            from public.item_orc_alocacao a
                            join public.item_orcamentario r on r.id = a.receita_id
                           where a.grupo_id = g.id and a.compoe_qtd), 0)
         end,
         venda_total_calc = coalesce((select sum(r.venda_total_calc * a.fracao)
                                        from public.item_orc_alocacao a
                                        join public.item_orcamentario r on r.id = a.receita_id
                                       where a.grupo_id = g.id), 0),
         updated_at = now()
   where g.obra_id = _obra_id and g.tipo = 'servico_grupo';

  update public.item_orcamentario
     set lucratividade_perc_calc = case
       when venda_total_calc > 0 and custo_total_calc > 0 then
         (venda_total_calc - custo_total_calc - public.taxas_valor(venda_total_calc, custo_total_calc, obra_av, obra_ac)) / venda_total_calc
       else null
     end
   where obra_id = _obra_id and tipo = 'servico_grupo';

  -- 4) apropriação do custo dos serviços nas receitas (pela venda alocada)
  update public.item_orcamentario r
     set custo_total_calc = coalesce((
           select sum(g.custo_total_calc * (r.venda_total_calc * a.fracao) / g.venda_total_calc)
             from public.item_orc_alocacao a
             join public.item_orcamentario g on g.id = a.grupo_id
            where a.receita_id = r.id and g.venda_total_calc > 0), 0)
   where r.obra_id = _obra_id and r.tipo = 'receita';

  update public.item_orcamentario
     set lucratividade_perc_calc = case
       when venda_total_calc > 0 and custo_total_calc > 0 then
         (venda_total_calc - custo_total_calc - public.taxas_valor(venda_total_calc, custo_total_calc, obra_av, obra_ac)) / venda_total_calc
       else null
     end
   where obra_id = _obra_id and tipo = 'receita';

  -- 5) rollup das etapas (planilha de venda), do nível mais profundo até a raiz
  select coalesce(max(nivel), 0) into max_nivel
    from public.item_orcamentario
   where obra_id = _obra_id and tipo = 'etapa';

  lvl := max_nivel;
  while lvl >= 1 loop
    update public.item_orcamentario p
       set custo_total_calc = s.custo,
           venda_total_calc = s.venda,
           lucratividade_perc_calc = case when s.venda > 0 and s.custo > 0
             then (s.venda - s.custo - public.taxas_valor(s.venda, s.custo, obra_av, obra_ac)) / s.venda else null end,
           updated_at = now()
      from (select c.parent_id,
                   coalesce(sum(c.custo_total_calc), 0) as custo,
                   coalesce(sum(c.venda_total_calc), 0) as venda
              from public.item_orcamentario c
             where c.obra_id = _obra_id and c.parent_id is not null
             group by c.parent_id) s
     where p.id = s.parent_id
       and p.obra_id = _obra_id
       and p.tipo = 'etapa'
       and p.nivel = lvl;
    -- etapa sem filhos
    update public.item_orcamentario p
       set custo_total_calc = 0, venda_total_calc = 0, lucratividade_perc_calc = null
     where p.obra_id = _obra_id and p.tipo = 'etapa' and p.nivel = lvl
       and not exists (select 1 from public.item_orcamentario c where c.parent_id = p.id);
    lvl := lvl - 1;
  end loop;

  -- 6) totais: venda = planilha de venda; custo direto = serviços
  select count(*),
         coalesce(sum(custo_total_calc) filter (where tipo = 'servico_grupo'), 0),
         coalesce(sum(venda_total_calc) filter (where parent_id is null and tipo <> 'servico_grupo'), 0)
    into itens_total, custo_total, venda_total
    from public.item_orcamentario
   where obra_id = _obra_id;

  if venda_total > 0 then
    lucr_global := (venda_total - custo_total - public.taxas_valor(venda_total, custo_total, obra_av, obra_ac)) / venda_total;
  else
    lucr_global := null;
  end if;

  perform set_config('infrawork.recalc_em_curso', '', true);

  return jsonb_build_object(
    'ok', true,
    'itens_atualizados', itens_total,
    'custo_total',       custo_total,
    'venda_total',       venda_total,
    'lucratividade_global', lucr_global,
    'duracao_ms', ((extract(epoch from clock_timestamp()) * 1000)::bigint - inicio_ms)
  );
end
$$;

-- ── 5. Resultado da obra com a conta única (colunas novas no fim) ─────────────────────────────────────────────
create or replace view public.vw_orcamento_consolidado with (security_invoker = true) as
 with raizes as (
         select item_orcamentario.obra_id,
            (coalesce(sum(item_orcamentario.venda_total_calc) filter (where ((item_orcamentario.parent_id is null) and (item_orcamentario.tipo <> 'servico_grupo'::text))), (0)::numeric))::numeric(14,2) as venda_total,
            (coalesce(sum(item_orcamentario.custo_total_calc) filter (where (item_orcamentario.tipo = 'servico_grupo'::text)), (0)::numeric))::numeric(14,2) as custo_direto_calc
           from public.item_orcamentario
          group by item_orcamentario.obra_id
        ), vinculados as (
         select item_orcamentario.obra_id,
            item_orcamentario.indireto_id
           from public.item_orcamentario
          where (item_orcamentario.indireto_id is not null)
          group by item_orcamentario.obra_id, item_orcamentario.indireto_id
        ), indireto_vinc as (
         select io.obra_id,
            (coalesce(sum(io.custo_total_calc), (0)::numeric))::numeric(14,2) as custo_indireto_vinculado
           from public.item_orcamentario io
          where (io.indireto_id is not null)
          group by io.obra_id
        ), indireto_stand as (
         select i.obra_id,
            (coalesce(sum((coalesce(i.valor_total, (0)::numeric) * coalesce(i.distribuicao_perc, (1)::numeric))), (0)::numeric))::numeric(14,2) as custo_indireto_standalone
           from public.indireto_item i
          where (not (exists ( select 1
                   from vinculados v_1
                  where ((v_1.obra_id = i.obra_id) and (v_1.indireto_id = i.id)))))
          group by i.obra_id
        ), base as (
         select o.id as obra_id,
            coalesce(r.venda_total, (0)::numeric) as venda,
            coalesce(r.custo_direto_calc, (0)::numeric) as custo,
            coalesce(t.aliquota_venda, (0)::numeric) as av,
            coalesce(t.aliquota_custo, (0)::numeric) as ac
           from public.obras o
             left join raizes r on r.obra_id = o.id
             left join lateral public.taxa_vigente(o.id) t on true
        )
 select b.obra_id,
    b.venda as venda_total,
    b.custo as custo_direto_calc,
    coalesce(s.custo_indireto_standalone, (0)::numeric) as custo_indireto_standalone,
    coalesce(v.custo_indireto_vinculado, (0)::numeric) as custo_indireto_vinculado,
    (b.custo - coalesce(v.custo_indireto_vinculado, (0)::numeric)) as custo_direto_real,
    coalesce(v.custo_indireto_vinculado, (0)::numeric) as custo_indireto_total,
    b.custo as custo_total,
    b.av as aliquota_total_perc,
    (public.taxas_valor(b.venda, b.custo, b.av, b.ac))::numeric(14,2) as impostos,
    (b.venda - b.custo - public.taxas_valor(b.venda, b.custo, b.av, b.ac))::numeric(14,2) as lucro_liquido,
        case
            when b.venda = (0)::numeric then null::numeric
            else round(((b.venda - b.custo - public.taxas_valor(b.venda, b.custo, b.av, b.ac)) / b.venda), 4)
        end as lucratividade_perc,
    b.ac as aliquota_custo_perc
   from base b
     left join indireto_stand s on s.obra_id = b.obra_id
     left join indireto_vinc v on v.obra_id = b.obra_id;

comment on view public.vw_orcamento_consolidado is
  'Resultado da obra: venda − custo dos serviços da planilha (com o indireto ligado a um serviço) − taxas da taxa vigente (venda × parte sobre a venda + custo × parte sobre o custo). Indireto lançado sem ligação com a planilha (custo_indireto_standalone) é só informativo.';
comment on column public.vw_orcamento_consolidado.aliquota_total_perc is
  'Alíquota da taxa vigente sobre a venda (fração).';
comment on column public.vw_orcamento_consolidado.aliquota_custo_perc is
  'Alíquota da taxa vigente sobre o custo (fração).';
comment on column public.vw_orcamento_consolidado.impostos is
  'Taxas: venda × alíquota sobre a venda + custo × alíquota sobre o custo.';

-- ── 6. Taxas existentes: as 7 colunas viram os componentes sobre a venda (mesmo resultado, sem recálculo) ─────
alter table public.encargos_sociais_regime disable trigger trg_orc_marca_taxa;
update public.encargos_sociais_regime r
   set componentes = coalesce((
         select jsonb_agg(jsonb_build_object('nome', x.nome, 'perc', x.perc, 'base', 'venda') order by x.k)
           from (values (1, 'ISS', r.iss_perc), (2, 'PIS', r.pis_perc), (3, 'COFINS', r.cofins_perc),
                        (4, 'CSLL', r.csll_perc), (5, 'IRPJ', r.irpj_perc), (6, 'CPRB', r.cprb_perc),
                        (7, 'Outros', r.outros_perc)) as x(k, nome, perc)
          where coalesce(x.perc, 0) <> 0), '[]'::jsonb)
 where jsonb_array_length(r.componentes) = 0;
alter table public.encargos_sociais_regime enable trigger trg_orc_marca_taxa;
