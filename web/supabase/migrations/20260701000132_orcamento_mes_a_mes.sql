-- 0132 — Lucratividade por ano e mês a mês: a venda e o custo de cada serviço distribuídos nos meses do plano.
--
-- orcamento_mes_a_mes(_obra_id) alimenta a tela Lucratividade (abas "Por item", com o recorte de cada ano, e
-- "Mês a mês") e o assistente. Devolve:
--   * plano: o plano em edição mais recente; sem ele, a linha de base de referência (a mesma escolha do Mês 1 do
--     indireto, fn_indireto_efetivo). Traz a data do último cálculo e se o plano mudou depois dele;
--   * aliquotas: a taxa vigente da obra (parte sobre a venda e parte sobre o custo), a mesma da Lucratividade;
--   * servicos: os serviços (agrupadores) com a venda e o custo atuais do orçamento, o tipo (direto, indireto mês a
--     mês, indireto de valor fechado) e, nos diretos, a participação de mão de obra, equipamento, combustível e
--     material na composição (as mesmas parcelas do relatório de viabilidade);
--   * meses: a venda (v) e o custo (c) de cada serviço (s) em cada mês do calendário (m, AAAA-MM):
--       direto         quantidade do plano no mês (perfil diário do cálculo) ÷ quantidade do serviço; com o plano
--                      acima da quantidade do serviço, ÷ a quantidade do plano;
--       mês a mês      o custo de cada mês da composição (Mês k = mês do início do plano + k − 1);
--       valor fechado  por igual nos dias corridos da barra da tarefa no plano (várias tarefas: pelo custo de cada);
--     a venda de um indireto acompanha o custo dele, ou o faturamento direto do plano quando a receita do indireto
--     no plano é "percentual dos serviços". O que não cai em mês nenhum é o "fora do plano" (total − soma dos meses);
--   * grupos_indireto: o custo de cada grupo de primeiro nível do indireto mês a mês em cada mês;
--   * itens e alocacoes: a planilha de venda (etapas e linhas) e o peso de cada serviço em cada linha (venda da linha
--     × fração ÷ venda do serviço, a regra de recalcular_orcamento), para o recorte anual por item.
-- Valores aos preços de hoje, sem reajuste por data. Só leitura: lê com a permissão de quem chama (as tabelas têm
-- RLS) e recusa quem não é da equipe da obra (o cliente não vê custo).
--
-- Aplicar de novo não quebra: "create or replace".

create or replace function public.orcamento_mes_a_mes(_obra_id uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_plano  uuid;
  v_ancora date;
  v_res    jsonb;
begin
  if _obra_id is null or _obra_id not in (select public.obras_permitidas('equipe')) then
    raise exception 'Sem permissão para ver o orçamento desta obra' using errcode = '42501';
  end if;

  select p.id, date_trunc('month', p.data_referencia_inicio)::date
    into v_plano, v_ancora
    from public.planejamento p
   where p.id = coalesce((select e.id from public.planejamento e
                           where e.obra_id = _obra_id and not e.is_baseline
                           order by e.created_at desc limit 1),
                         public.planejamento_referencia(_obra_id));

  with g as (
    select i.id, i.codigo, i.descricao, i.servico_id, i.indireto_id, i.ordem,
           coalesce(i.venda_total_calc, 0)::numeric as venda,
           coalesce(i.custo_total_calc, 0)::numeric as custo,
           coalesce(i.quantidade_referencia, 0)::numeric as qtd,
           case when i.indireto_id is null then 'direto'
                when ii.modo = 'analitico' then 'mes_a_mes'
                else 'valor_fechado' end as tipo,
           ii.descricao as indireto
      from public.item_orcamentario i
      left join public.indireto_item ii on ii.id = i.indireto_id
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo'
  ),
  -- diretos: a quantidade do plano em cada mês
  dq as (
    select t.item_orcamentario_id as sid, date_trunc('month', d.dia)::date as m, sum(d.quantidade) as q
      from public.planejamento_tarefa t
      join public.planejamento_tarefa_perfil_dia d on d.tarefa_id = t.id
     where t.planejamento_id = v_plano
       and t.item_orcamentario_id in (select id from g where tipo = 'direto')
     group by 1, 2
  ),
  dden as (
    select dq.sid, greatest(max(g.qtd), sum(dq.q)) as den
      from dq join g on g.id = dq.sid
     group by dq.sid
  ),
  dw as (
    select dq.sid, dq.m, dq.q / dden.den as w
      from dq join dden on dden.sid = dq.sid
     where dden.den > 0 and dq.q > 0
  ),
  -- indireto mês a mês: as linhas da composição ao preço de hoje (a regra de fn_indireto_recalc)
  ins as (
    select g.id as sid, s.id as insumo_id, coalesce(gp.parent_id, gp.id) as grupo_id,
           coalesce(case when s.recurso_id is null then s.preco
                         else public.preco_vigente_recurso(s.recurso_id) end, 0) as preco
      from g
      join public.indireto_insumo s on s.indireto_id = g.indireto_id
      left join public.indireto_grupo gp on gp.id = s.grupo_id
     where g.tipo = 'mes_a_mes'
  ),
  gm as (
    select ins.sid, ins.grupo_id, (v_ancora + make_interval(months => im.mes - 1))::date as m,
           sum(im.quantidade * ins.preco) as bruto
      from ins
      join public.indireto_insumo_mes im on im.insumo_id = ins.insumo_id
     where v_ancora is not null
     group by 1, 2, 3
  ),
  -- indireto de valor fechado: por igual nos dias corridos da barra de cada tarefa
  ft as (
    select t.item_orcamentario_id as sid, t.data_inicio as ini, t.data_fim as fim,
           greatest(coalesce(x.custo_total_calc, 0), 0) as custo
      from public.planejamento_tarefa t
      join public.planejamento_tarefa_indireto x on x.tarefa_id = t.id
     where t.planejamento_id = v_plano
       and t.item_orcamentario_id in (select id from g where tipo = 'valor_fechado')
       and t.data_inicio is not null and t.data_fim is not null and t.data_fim >= t.data_inicio
  ),
  ftp as (
    select ft.*, case when sum(ft.custo) over (partition by ft.sid) > 0 then ft.custo else 1 end as peso
      from ft
  ),
  fm as (
    select ftp.sid, mm::date as m,
           sum(ftp.peso
               * (least(ftp.fim, (mm + interval '1 month' - interval '1 day')::date) - greatest(ftp.ini, mm::date) + 1)
               / (ftp.fim - ftp.ini + 1)::numeric) as bruto
      from ftp
      cross join lateral generate_series(date_trunc('month', ftp.ini), date_trunc('month', ftp.fim),
                                         interval '1 month') mm
     group by 1, 2
  ),
  -- participação de cada mês no custo do indireto
  iw0 as (
    select sid, m, sum(bruto) as bruto from gm group by 1, 2
    union all
    select sid, m, bruto from fm
  ),
  iw as (
    select sid, m, bruto / sum(bruto) over (partition by sid) as w
      from iw0
     where bruto > 0
  ),
  -- faturamento direto do plano em cada mês e os indiretos com a receita nesse ritmo
  fat as (
    select dw.m, sum(g.venda * dw.w) as v
      from dw join g on g.id = dw.sid
     group by dw.m
  ),
  ritmo as (
    select distinct t.item_orcamentario_id as sid
      from public.planejamento_tarefa t
      join public.planejamento_tarefa_indireto x on x.tarefa_id = t.id
     where t.planejamento_id = v_plano and x.receita_modo = 'percentual_dos_servicos'
  ),
  vm as (
    select dw.sid, dw.m, g.venda * dw.w as venda, g.custo * dw.w as custo
      from dw join g on g.id = dw.sid
    union all
    select iw.sid, iw.m,
           case when iw.sid in (select sid from ritmo) then 0 else g.venda * iw.w end,
           g.custo * iw.w
      from iw join g on g.id = iw.sid
    union all
    select g.id, fat.m, g.venda * fat.v / tot.v, 0
      from g
      cross join fat
      cross join (select sum(v) as v from fat) tot
     where g.tipo <> 'direto' and g.id in (select sid from ritmo) and tot.v > 0
  ),
  vmes as (
    select sid, m, sum(venda) as venda, sum(custo) as custo
      from vm
     group by 1, 2
  ),
  -- custo de cada grupo do indireto mês a mês em cada mês
  gtot as (
    select sid, sum(bruto) as tot from gm group by sid having sum(bruto) > 0
  ),
  grp as (
    select gm.sid, gm.m, coalesce(gp.nome, 'Sem grupo') as nome, coalesce(gp.ordem, 999999) as ordem,
           g.custo * gm.bruto / gtot.tot as custo
      from gm
      join gtot on gtot.sid = gm.sid
      join g on g.id = gm.sid
      left join public.indireto_grupo gp on gp.id = gm.grupo_id
     where gm.bruto <> 0
  ),
  -- parcelas da composição dos diretos (por dia de equipe)
  nat as (
    select g.id as sid,
           coalesce(v.custo_mo_dia, 0) as mo, coalesce(v.custo_eq_dia, 0) as eq,
           coalesce(v.custo_comb_dia, 0) as comb, coalesce(v.custo_mat_dia, 0) as mat
      from g
      join public.vw_servico_vivo v on v.servico_id = g.servico_id
     where g.tipo = 'direto'
  ),
  natf as (
    select sid, mo + eq + comb + mat as tot, mo, eq, comb, mat from nat
  )
  select jsonb_build_object(
    'plano', (select jsonb_build_object(
                       'id', p.id, 'nome', p.nome, 'linha_de_base', p.is_baseline,
                       'inicio', p.data_referencia_inicio, 'calculado_em', p.calculado_em,
                       'desatualizado', not p.is_baseline and p.calculado_em is not null
                                        and (p.calculo_rev is distinct from p.dados_rev
                                             or coalesce(p.recalculo_pendente, false)))
                from public.planejamento p where p.id = v_plano),
    'aliquotas', jsonb_build_object(
                   'venda', coalesce((select t.aliquota_venda from public.taxa_vigente(_obra_id) t limit 1), 0),
                   'custo', coalesce((select t.aliquota_custo from public.taxa_vigente(_obra_id) t limit 1), 0)),
    'servicos', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', g.id, 'codigo', g.codigo, 'descricao', g.descricao, 'tipo', g.tipo,
                         'indireto', g.indireto, 'venda', g.venda, 'custo', g.custo,
                         'natureza', case when natf.tot > 0 then jsonb_build_object(
                                       'mo', trim_scale(round(natf.mo / natf.tot, 8)),
                                       'eq', trim_scale(round(natf.eq / natf.tot, 8)),
                                       'comb', trim_scale(round(natf.comb / natf.tot, 8)),
                                       'mat', trim_scale(round(natf.mat / natf.tot, 8))) end)
                         order by g.ordem, g.codigo, g.id)
                    from g left join natf on natf.sid = g.id), '[]'::jsonb),
    'meses', coalesce((select jsonb_agg(jsonb_build_object(
                      's', vmes.sid, 'm', to_char(vmes.m, 'YYYY-MM'),
                      'v', trim_scale(round(vmes.venda, 6)), 'c', trim_scale(round(vmes.custo, 6)))
                      order by vmes.sid, vmes.m)
                 from vmes where vmes.venda <> 0 or vmes.custo <> 0), '[]'::jsonb),
    'grupos_indireto', coalesce((select jsonb_agg(jsonb_build_object(
                                's', grp.sid, 'grupo', grp.nome, 'ordem', grp.ordem,
                                'm', to_char(grp.m, 'YYYY-MM'), 'c', trim_scale(round(grp.custo, 6)))
                                order by grp.sid, grp.ordem, grp.nome, grp.m)
                           from grp), '[]'::jsonb),
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
                      'id', i.id, 'parent_id', i.parent_id, 'codigo', i.codigo, 'descricao', i.descricao,
                      'tipo', i.tipo, 'ordem', i.ordem,
                      'venda', coalesce(i.venda_total_calc, 0), 'custo', coalesce(i.custo_total_calc, 0))
                      order by i.codigo, i.id)
                 from public.item_orcamentario i
                where i.obra_id = _obra_id and i.tipo <> 'servico_grupo'), '[]'::jsonb),
    'alocacoes', coalesce((select jsonb_agg(jsonb_build_object(
                          's', a.grupo_id, 'r', a.receita_id,
                          'peso', trim_scale(round(r.venda_total_calc * a.fracao / g.venda, 10)))
                          order by a.grupo_id, a.receita_id)
                     from public.item_orc_alocacao a
                     join g on g.id = a.grupo_id
                     join public.item_orcamentario r on r.id = a.receita_id
                    where a.obra_id = _obra_id and g.venda > 0 and r.venda_total_calc * a.fracao <> 0), '[]'::jsonb)
  ) into v_res;

  return v_res;
end $function$;

comment on function public.orcamento_mes_a_mes(uuid) is
  'Venda e custo de cada serviço por mês do plano em edição (sem ele, a linha de base), com os grupos do indireto mês a mês, a planilha de venda e os pesos das alocações: base da Lucratividade por ano e da aba Mês a mês. Só leitura, equipe da obra.';

revoke all on function public.orcamento_mes_a_mes(uuid) from public, anon;
grant execute on function public.orcamento_mes_a_mes(uuid) to authenticated, service_role;
