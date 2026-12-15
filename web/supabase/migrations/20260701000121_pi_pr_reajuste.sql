-- Fase 6 das demandas comerciais: PI e PR (a preços iniciais e a parcela do reajuste).
--
-- O preço inicial de cada item de venda é o de antes do PRIMEIRO reajuste aplicado (orcamento_reajuste_item.
-- preco_antes, pela data do reajuste); sem reajuste aplicado, é o preço atual. PI = quantidade × preço inicial;
-- PR = venda atual − PI. A mesma regra vale na medição (o web e o MCP usam o histórico de preços dos reajustes).
--
-- 1. vw_receita_preco_inicial: um item de venda por linha, com o preço inicial, o atual, a venda a PI e a atual.
-- 2. vw_orcamento_consolidado ganha venda_pi e venda_pr (colunas novas no fim; o resto igual à 0119).

-- ── 1. Preço inicial de cada item de venda ────────────────────────────────────────────────────────────────────
create or replace view public.vw_receita_preco_inicial with (security_invoker = true) as
select r.id as receita_id,
       r.obra_id,
       r.parent_id,
       r.codigo,
       r.quantidade,
       coalesce(pin.preco_antes, r.venda_unitaria) as preco_inicial,
       r.venda_unitaria as preco_atual,
       round(coalesce(r.quantidade, 0) * coalesce(pin.preco_antes, r.venda_unitaria, 0), 2)::numeric(14,2) as venda_pi,
       coalesce(r.venda_total_calc, 0)::numeric(14,2) as venda_atual,
       pin.preco_antes is not null as reajustado
  from public.item_orcamentario r
  left join lateral (
    select ri.preco_antes
      from public.orcamento_reajuste_item ri
      join public.orcamento_reajuste rj on rj.id = ri.reajuste_id
     where ri.receita_id = r.id and rj.status = 'aplicado' and ri.preco_antes is not null
     order by rj.data, rj.numero
     limit 1
  ) pin on true
 where r.tipo = 'receita';

comment on view public.vw_receita_preco_inicial is
  'PI de cada item de venda: preço de antes do primeiro reajuste aplicado (sem reajuste, o atual) e a venda a esse preço. PR = venda_atual − venda_pi.';

revoke all on public.vw_receita_preco_inicial from anon, public;
grant select on public.vw_receita_preco_inicial to authenticated, service_role;

-- ── 2. Resultado da obra com o PI e o PR (colunas novas no fim) ───────────────────────────────────────────────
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
        ), precos_iniciais as (
         select p.obra_id,
            (coalesce(sum(p.venda_pi), (0)::numeric))::numeric(14,2) as venda_pi
           from public.vw_receita_preco_inicial p
          group by p.obra_id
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
    b.ac as aliquota_custo_perc,
    (coalesce(pi.venda_pi, b.venda))::numeric(14,2) as venda_pi,
    (b.venda - coalesce(pi.venda_pi, b.venda))::numeric(14,2) as venda_pr
   from base b
     left join indireto_stand s on s.obra_id = b.obra_id
     left join indireto_vinc v on v.obra_id = b.obra_id
     left join precos_iniciais pi on pi.obra_id = b.obra_id;

comment on column public.vw_orcamento_consolidado.venda_pi is
  'Venda a preços iniciais (PI): Σ quantidade × preço de antes do primeiro reajuste aplicado (sem reajuste, = venda_total).';
comment on column public.vw_orcamento_consolidado.venda_pr is
  'Parcela do reajuste (PR): venda_total − venda_pi.';
