-- Lucratividade: só entra o indireto ligado à planilha.
--
-- O custo da obra é o custo dos serviços da planilha (servico_grupo), que já traz o indireto ligado a um serviço
-- (item_orcamentario.indireto_id). O indireto lançado no catálogo sem ligação com a planilha deixa de ser
-- descontado do lucro: a Lucratividade e a planilha orçamentária mostram o mesmo resultado.
--
-- As colunas continuam as mesmas (quem lê a view não muda):
--   custo_indireto_standalone  indireto lançado sem ligação com a planilha: informativo, não entra no custo
--   custo_indireto_total       indireto que entra no custo (o ligado à planilha)
--   custo_total                custo dos serviços da planilha (direto + indireto ligado)
--   lucro_liquido              venda − custo dos serviços − impostos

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
        ), taxa as (
         select distinct on (encargos_sociais_regime.obra_id) encargos_sociais_regime.obra_id,
            (coalesce(encargos_sociais_regime.total_perc_calc, (0)::numeric))::numeric(7,4) as aliquota_total_perc
           from public.encargos_sociais_regime
          where ((encargos_sociais_regime.ativo = true) and ((encargos_sociais_regime.vigencia_inicio is null) or (encargos_sociais_regime.vigencia_inicio <= current_date)) and ((encargos_sociais_regime.vigencia_fim is null) or (encargos_sociais_regime.vigencia_fim >= current_date)))
          order by encargos_sociais_regime.obra_id, encargos_sociais_regime.vigencia_inicio desc nulls last
        )
 select o.id as obra_id,
    coalesce(r.venda_total, (0)::numeric) as venda_total,
    coalesce(r.custo_direto_calc, (0)::numeric) as custo_direto_calc,
    coalesce(s.custo_indireto_standalone, (0)::numeric) as custo_indireto_standalone,
    coalesce(v.custo_indireto_vinculado, (0)::numeric) as custo_indireto_vinculado,
    (coalesce(r.custo_direto_calc, (0)::numeric) - coalesce(v.custo_indireto_vinculado, (0)::numeric)) as custo_direto_real,
    coalesce(v.custo_indireto_vinculado, (0)::numeric) as custo_indireto_total,
    coalesce(r.custo_direto_calc, (0)::numeric) as custo_total,
    coalesce(t.aliquota_total_perc, (0)::numeric) as aliquota_total_perc,
    ((coalesce(r.venda_total, (0)::numeric) * coalesce(t.aliquota_total_perc, (0)::numeric)))::numeric(14,2) as impostos,
    (((coalesce(r.venda_total, (0)::numeric) - coalesce(r.custo_direto_calc, (0)::numeric)) - (coalesce(r.venda_total, (0)::numeric) * coalesce(t.aliquota_total_perc, (0)::numeric))))::numeric(14,2) as lucro_liquido,
        case
            when (coalesce(r.venda_total, (0)::numeric) = (0)::numeric) then null::numeric
            else round((((coalesce(r.venda_total, (0)::numeric) - coalesce(r.custo_direto_calc, (0)::numeric)) - (coalesce(r.venda_total, (0)::numeric) * coalesce(t.aliquota_total_perc, (0)::numeric))) / nullif(coalesce(r.venda_total, (0)::numeric), (0)::numeric)), 4)
        end as lucratividade_perc
   from ((((public.obras o
     left join raizes r on ((r.obra_id = o.id)))
     left join indireto_stand s on ((s.obra_id = o.id)))
     left join indireto_vinc v on ((v.obra_id = o.id)))
     left join taxa t on ((t.obra_id = o.id)));

comment on view public.vw_orcamento_consolidado is
  'Resultado da obra: venda − custo dos serviços da planilha (com o indireto ligado a um serviço) − impostos da taxa vigente. Indireto lançado sem ligação com a planilha (custo_indireto_standalone) é só informativo.';
comment on column public.vw_orcamento_consolidado.custo_indireto_standalone is
  'Indireto lançado sem ligação com a planilha: informativo, não entra no custo nem no lucro.';
comment on column public.vw_orcamento_consolidado.custo_indireto_total is
  'Indireto que entra no custo: o ligado a um serviço da planilha.';
