-- Fase 5 do InfraWork comercial: cronograma e parâmetros do serviço.
--
-- 1. % de medição por serviço (servico_parametro.medicao_perc, 0 a 100, padrão 100): quanto do serviço será de fato
--    medido. Abate o previsto uma vez só, na vw_planejamento_tarefa_completa (venda unitária e receita da tarefa
--    direta), e o executado (painel do app; no web, a valorização e a medição). A view ganha a venda de contrato.
-- 2. Fator de chuva por serviço (servico_parametro.sofre_fator_mes, padrão sim): o fator mensal da obra só alcança
--    os serviços marcados. O motor do cronograma usa um calendário sem o fator nas tarefas dos serviços isentos.
-- 3. As duas marcas são congeladas na linha de base (planejamento_lb_premissa); as linhas de base que já existem
--    recebem 100% e "sofre o fator", que é o comportamento de antes. lb_premissas_diff passa a apontar a mudança.
-- 4. planejamento_tarefa_trocar_servico: troca o serviço de uma tarefa do plano em edição, refazendo as
--    quantidades que vêm dos locais.

-- 1/2. parâmetros do serviço
alter table public.servico_parametro
  add column if not exists sofre_fator_mes boolean not null default true,
  add column if not exists medicao_perc numeric(6,2) not null default 100;
alter table public.servico_parametro drop constraint if exists chk_sp_medicao_perc;
alter table public.servico_parametro
  add constraint chk_sp_medicao_perc check (medicao_perc >= 0 and medicao_perc <= 100);
comment on column public.servico_parametro.sofre_fator_mes is
  'O fator mensal de produtividade da obra (chuva) vale para este serviço. Padrão: sim.';
comment on column public.servico_parametro.medicao_perc is
  'Quanto do serviço será medido (0 a 100%). Abate a venda prevista e a executada. Padrão: 100.';

-- 3. premissas congeladas na linha de base
alter table public.planejamento_lb_premissa
  add column if not exists medicao_perc numeric(6,2),
  add column if not exists sofre_fator_mes boolean;
update public.planejamento_lb_premissa
   set medicao_perc = coalesce(medicao_perc, 100), sofre_fator_mes = coalesce(sofre_fator_mes, true)
 where medicao_perc is null or sofre_fator_mes is null;

CREATE OR REPLACE FUNCTION public.lb_capturar_premissas(_planejamento_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     set medicao_perc = coalesce(sp.medicao_perc, 100),
         sofre_fator_mes = coalesce(sp.sofre_fator_mes, true)
    from public.planejamento_lb_premissa x
    left join public.servico_parametro sp on sp.item_orcamentario_id = x.item_orcamentario_id
   where pr.planejamento_id = _planejamento_id and x.tarefa_id = pr.tarefa_id;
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

CREATE OR REPLACE FUNCTION public.lb_premissas_diff(_planejamento_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                     from public.item_orcamentario io where io.id = a.item_orcamentario_id))) as grade_mudou,
           a.medicao_perc as med_antes, coalesce(sp.medicao_perc, 100) as med_agora,
           a.sofre_fator_mes as fator_antes, coalesce(sp.sofre_fator_mes, true) as fator_agora
      from antes a left join agora v on v.tarefa_id = a.tarefa_id
      left join public.servico_parametro sp on sp.item_orcamentario_id = a.item_orcamentario_id
  )
  select coalesce(jsonb_agg(distinct jsonb_build_object(
           'item_orcamentario_id', item_orcamentario_id, 'codigo', codigo, 'descricao', descricao,
           'quantidade', case when abs(coalesce(qtd_antes,0) - coalesce(qtd_agora,0)) > 0.0001 then jsonb_build_array(qtd_antes, qtd_agora) end,
           'venda', case when abs(coalesce(venda_antes,0) - coalesce(venda_agora,0)) > 0.005 then jsonb_build_array(venda_antes, venda_agora) end,
           'custo_unit', case when abs(coalesce(custo_antes,0) - coalesce(custo_agora,0)) > 0.00005 then jsonb_build_array(custo_antes, custo_agora) end,
           'producao', case when abs(coalesce(prod_antes,0) - coalesce(prod_agora,0)) > 0.0001 then jsonb_build_array(prod_antes, prod_agora) end,
           'equipe', case when equipe_mudou then true end,
           'grade', case when grade_mudou then true end,
           'medicao', case when med_antes is not null and med_antes <> med_agora then jsonb_build_array(med_antes, med_agora) end,
           'fator', case when fator_antes is not null and fator_antes <> fator_agora then jsonb_build_array(fator_antes, fator_agora) end)), '[]'::jsonb)
    into itens
    from cmp
   where abs(coalesce(qtd_antes,0) - coalesce(qtd_agora,0)) > 0.0001
      or abs(coalesce(venda_antes,0) - coalesce(venda_agora,0)) > 0.005
      or abs(coalesce(custo_antes,0) - coalesce(custo_agora,0)) > 0.00005
      or abs(coalesce(prod_antes,0) - coalesce(prod_agora,0)) > 0.0001
      or equipe_mudou
      or grade_mudou
      or (med_antes is not null and med_antes <> med_agora)
      or (fator_antes is not null and fator_antes <> fator_agora);
  cal_mudou := coalesce(p.premissa_calendarios, p.premissa_calendario) is not null
           and coalesce(p.premissa_calendarios, p.premissa_calendario) is distinct from public.calendario_fingerprint(p.obra_id);
  tipos_mudou := p.premissa_tipos is not null and p.premissa_tipos is distinct from public.servico_dependencias_fingerprint(p.obra_id);
  return jsonb_build_object(
    'mudou', jsonb_array_length(itens) > 0 or cal_mudou or tipos_mudou,
    'itens', itens, 'calendario', cal_mudou, 'tipos', tipos_mudou);
end $function$;

-- 1/2. a tarefa com o % de medição (venda prevista abatida), a marca do fator e a venda de contrato
CREATE OR REPLACE VIEW public.vw_planejamento_tarefa_completa WITH (security_invoker = true) AS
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
    COALESCE(pr.item_quantidade, i.quantidade_referencia)::numeric(14,4) AS quantidade_referencia,
    i.servico_id,
    i.indireto_id,
    i.unidade_referencia AS unidade_referencia_item,
    COALESCE(pr.item_custo_unit, i.custo_unitario_calc)::numeric(14,4) AS custo_unitario_item,
        CASE
            WHEN i.tipo = 'receita'::text THEN i.venda_unitaria
            WHEN i.tipo = 'servico_grupo'::text AND COALESCE(pr.item_quantidade, i.quantidade_referencia) > 0::numeric THEN (COALESCE(pr.item_venda_total, i.venda_total_calc) / COALESCE(pr.item_quantidade, i.quantidade_referencia) * m.frac)::numeric(18,4)
            ELSE NULL::numeric
        END AS venda_unitaria_item,
    COALESCE(pr.item_venda_total, i.venda_total_calc)::numeric(14,2) AS venda_total_item,
    s.codigo AS servico_codigo,
    s.nome AS servico_nome,
    s.unidade AS unidade_servico,
    snap.cpu_id AS cpu_id_origem,
    COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) AS producao_diaria_qtde,
    snap.producao_diaria_unidade,
    COALESCE(pr.item_custo_unit, snap.custo_unit)::numeric(14,4) AS custo_unit_snapshot,
    COALESCE(pr.producao_diaria_efetiva, COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) * t.qtd_equipes::numeric * t.coef_producao) AS producao_diaria_efetiva,
    i.indireto_id IS NOT NULL AS is_indireto,
        CASE
            WHEN i.indireto_id IS NOT NULL AND pti.tarefa_id IS NOT NULL THEN jsonb_build_object('custo_periodicidade', pti.custo_periodicidade, 'custo_unitario', pti.custo_unitario, 'receita_modo', pti.receita_modo, 'receita_unitaria', pti.receita_unitaria, 'receita_percentual', pti.receita_percentual, 'offset_dias_antes', pti.offset_dias_antes, 'offset_dias_depois', pti.offset_dias_depois, 'receita_extrapola', pti.receita_extrapola, 'aplica_taxas', pti.aplica_taxas, 'taxa_regime_id', pti.taxa_regime_id, 'periodos_calc', pti.periodos_calc, 'distribuicao', pti.distribuicao, 'parcela_percentual', pti.parcela_percentual, 'parcela_ancora', pti.parcela_ancora, 'parcela_dias', pti.parcela_dias)
            ELSE NULL::jsonb
        END AS indireto_config,
        CASE
            WHEN i.indireto_id IS NOT NULL THEN COALESCE(pti.custo_total_calc, 0::numeric)::numeric(18,2)
            WHEN COALESCE(pr.item_custo_unit, snap.custo_unit) IS NOT NULL AND t.quantidade_alocada IS NOT NULL THEN (COALESCE(pr.item_custo_unit, snap.custo_unit) * t.quantidade_alocada)::numeric(18,2)
            ELSE 0::numeric(18,2)
        END AS custo_total_calc,
        CASE
            WHEN i.indireto_id IS NOT NULL THEN COALESCE(pti.receita_total_calc, 0::numeric)::numeric(18,2)
            WHEN i.tipo = 'servico_grupo'::text AND COALESCE(pr.item_quantidade, i.quantidade_referencia) > 0::numeric AND t.quantidade_alocada IS NOT NULL THEN (COALESCE(pr.item_venda_total, i.venda_total_calc) / COALESCE(pr.item_quantidade, i.quantidade_referencia) * t.quantidade_alocada * m.frac)::numeric(18,2)
            WHEN i.tipo = 'receita'::text AND i.venda_unitaria IS NOT NULL AND t.quantidade_alocada IS NOT NULL THEN (i.venda_unitaria * t.quantidade_alocada)::numeric(18,2)
            ELSE 0::numeric(18,2)
        END AS receita_total_calc,
        CASE
            WHEN i.indireto_id IS NOT NULL THEN pti.custo_taxas_calc
            ELSE NULL::numeric
        END AS custo_taxas_calc,
        CASE
            WHEN COALESCE(pr.item_custo_unit, snap.custo_unit) IS NOT NULL AND t.quantidade_alocada IS NOT NULL THEN (COALESCE(pr.item_custo_unit, snap.custo_unit) * t.quantidade_alocada)::numeric(14,2)
            ELSE 0::numeric(14,2)
        END AS custo_total_tarefa,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'cor', e.cor, 'tipo', e.tipo, 'ordem', e.ordem, 'qtd_equipes', pte.qtd_equipes, 'producao_diaria_efetiva', COALESCE(pr.producao_diaria_cpu, snap.producao_diaria_qtde) * t.qtd_equipes::numeric * t.coef_producao) ORDER BY e.ordem, e.nome) AS jsonb_agg
           FROM planejamento_tarefa_equipe pte
             JOIN equipe e ON e.id = pte.equipe_id
          WHERE pte.tarefa_id = t.id), '[]'::jsonb) AS equipes,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', d.id, 'predecessora_id', d.predecessora_id, 'tipo', d.tipo, 'origem', d.origem, 'atraso_min', d.atraso_min, 'atraso_max', d.atraso_max, 'dias_uteis', d.dias_uteis)) AS jsonb_agg
           FROM planejamento_dependencia d
          WHERE d.sucessora_id = t.id), '[]'::jsonb) AS predecessoras,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', d.id, 'sucessora_id', d.sucessora_id, 'tipo', d.tipo, 'origem', d.origem, 'atraso_min', d.atraso_min, 'atraso_max', d.atraso_max, 'dias_uteis', d.dias_uteis)) AS jsonb_agg
           FROM planejamento_dependencia d
          WHERE d.predecessora_id = t.id), '[]'::jsonb) AS sucessoras,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('semana_segunda', ps.semana_segunda, 'quantidade_planejada', ps.quantidade_planejada) ORDER BY ps.semana_segunda) AS jsonb_agg
           FROM planejamento_tarefa_perfil_semana ps
          WHERE ps.tarefa_id = t.id), '[]'::jsonb) AS perfil_semanas,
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
                    WHEN l.trecho_id IS NOT NULL AND t.item_orcamentario_id IS NOT NULL THEN trecho_servico_disponivel(l.trecho_id, t.item_orcamentario_id)
                    ELSE false
                END) ORDER BY l.ordem, l.inicio_m) AS jsonb_agg
           FROM planejamento_tarefa_local l
             LEFT JOIN obra_trecho tr ON tr.id = l.trecho_id
          WHERE l.tarefa_id = t.id), '[]'::jsonb) AS locais,
        CASE
            WHEN i.indireto_id IS NULL THEN NULL::jsonb
            WHEN p.is_baseline THEN pr.indireto_analitico
            ELSE indireto_analitico_json(i.indireto_id)
        END AS indireto_analitico,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('semana_segunda', w.semana_segunda, 'custo', w.custo, 'receita', w.receita) ORDER BY w.semana_segunda) AS jsonb_agg
           FROM planejamento_tarefa_indireto_semana w
          WHERE w.tarefa_id = t.id), '[]'::jsonb) AS indireto_semanas,
    m.perc AS medicao_perc,
    CASE
            WHEN i.indireto_id IS NOT NULL THEN true
            ELSE COALESCE(pr.sofre_fator_mes, sp.sofre_fator_mes, true)
        END AS sofre_fator_mes,
        CASE
            WHEN i.tipo = 'receita'::text THEN i.venda_unitaria
            WHEN i.tipo = 'servico_grupo'::text AND COALESCE(pr.item_quantidade, i.quantidade_referencia) > 0::numeric THEN (COALESCE(pr.item_venda_total, i.venda_total_calc) / COALESCE(pr.item_quantidade, i.quantidade_referencia))::numeric(18,4)
            ELSE NULL::numeric
        END AS venda_unitaria_contrato
   FROM planejamento_tarefa t
     JOIN planejamento p ON p.id = t.planejamento_id
     LEFT JOIN item_orcamentario i ON i.id = t.item_orcamentario_id
     LEFT JOIN servico s ON s.id = i.servico_id
     LEFT JOIN vw_servico_vivo snap ON snap.servico_id = i.servico_id
     LEFT JOIN planejamento_lb_premissa pr ON pr.tarefa_id = t.id
     LEFT JOIN planejamento_tarefa_indireto pti ON pti.tarefa_id = t.id
     LEFT JOIN servico_parametro sp ON sp.item_orcamentario_id = t.item_orcamentario_id
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN i.indireto_id IS NULL THEN COALESCE(pr.medicao_perc, sp.medicao_perc, 100::numeric)
                    ELSE 100::numeric
                END::numeric(6,2) AS perc,
                CASE
                    WHEN i.indireto_id IS NULL THEN COALESCE(pr.medicao_perc, sp.medicao_perc, 100::numeric) / 100::numeric
                    ELSE 1::numeric
                END AS frac) m;

-- 1. painel do app: o executado também sai × o % de medição
CREATE OR REPLACE FUNCTION public.campo_painel_base(_obra_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ref uuid;
  v_ref_nome text;
  v_ref_vigente boolean;
  v_trava date;
  v_reajuste boolean;
  v jsonb;
begin
  perform public.campo_assert_painel(_obra_id);
  v_ref := public.planejamento_referencia(_obra_id);
  select nome, vigente, travada_em::date into v_ref_nome, v_ref_vigente, v_trava
    from public.planejamento where id = v_ref;
  v_reajuste := exists (select 1 from public.orcamento_reajuste where obra_id = _obra_id and status = 'aplicado');

  with
  pxr as (select * from public.vw_acompanhamento_previsto_x_realizado where obra_id = _obra_id),
  io as (
    select i.id, i.codigo, i.ordem, i.descricao, i.unidade_referencia, i.quantidade_referencia as q, i.venda_total_calc,
           coalesce(i.venda_unitaria, i.venda_total_calc / nullif(i.quantidade_referencia, 0), 0) as venda_u,
           coalesce(sp.medicao_perc, 100) / 100 as mfrac
      from public.item_orcamentario i
      left join public.servico_parametro sp on sp.item_orcamentario_id = i.id
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
  ),
  -- venda da premissa da linha de base por serviço (mapaPrecosDiretas do web)
  precos as (
    select distinct on (t.item_orcamentario_id) t.item_orcamentario_id as item_id,
           coalesce(t.venda_unitaria_item, 0) as venda_lb
      from public.vw_planejamento_tarefa_completa t
     where t.planejamento_id = v_ref and not coalesce(t.is_indireto, false) and t.item_orcamentario_id is not null
     order by t.item_orcamentario_id, t.id
  ),
  valor_atual as (select io.id, public.fn_valor_servico_em(io.id, '9999-12-31') as valor from io),
  cs as (
    select c.item_orcamentario_id as item_id, c.data, coalesce(c.planejado_dia, 0) as plan,
           coalesce(c.realizado_dia, 0) as real
      from public.vw_acompanhamento_curva_s c
     where c.obra_id = _obra_id
  ),
  -- produção do dia limitada a 100% do serviço (producaoLimitada do web)
  lim as (
    select c.item_id, c.data, c.real,
           case when coalesce(io.q, 0) > 0
                then greatest(0, least(c.real, io.q - coalesce(sum(c.real) over w, 0)))
                else c.real end as cabe
      from cs c left join io on io.id = c.item_id
     where c.real > 0
    window w as (partition by c.item_id order by c.data rows between unbounded preceding and 1 preceding)
  ),
  exec as (
    select l.item_id,
           sum(l.cabe * (case when v_reajuste then public.fn_valor_servico_em(l.item_id, l.data) else va.valor end) / io.q * io.mfrac)
             as total,
           sum(l.cabe * (case when v_reajuste then public.fn_valor_servico_em(l.item_id, l.data) else va.valor end) / io.q * io.mfrac)
             filter (where date_trunc('month', l.data) = date_trunc('month', hoje)) as mes
      from lim l
      join io on io.id = l.item_id and io.q > 0
      join precos p on p.item_id = l.item_id
      join valor_atual va on va.id = l.item_id
     where l.data <= hoje
     group by l.item_id
  ),
  excedente as (select item_id, sum(real - cabe) as qtd from lim group by item_id having sum(real - cabe) > 0),
  plan as (
    select c.item_id,
           sum(c.plan * p.venda_lb *
               case when v_trava is null or not v_reajuste then 1
                    else coalesce(public.fn_valor_servico_em(c.item_id, c.data)
                                  / nullif(public.fn_valor_servico_em(c.item_id, v_trava), 0), 1) end) as total
      from cs c join precos p on p.item_id = c.item_id
     where c.data <= hoje and c.plan > 0
     group by c.item_id
  ),
  prod as (
    select p.*, p.quantidade * p.fator_conversao as qtd
      from public.acompanhamento_producao p
     where p.obra_id = _obra_id and p.data >= hoje - 30 and p.data <= hoje
  ),
  dias14 as (select generate_series(hoje - 13, hoje, interval '1 day')::date as d),
  servicos as (
    select jsonb_agg(jsonb_build_object(
             'id', x.item_orcamentario_id,
             'codigo', x.codigo,
             'ordem', (select o.ordem from io o where o.id = x.item_orcamentario_id),
             'descricao', x.descricao,
             'unidade', x.unidade,
             'qtd_plan', x.qtd_plan,
             'qtd_real', x.qtd_real,
             'pct_avanco', x.pct_avanco,
             'pct_esperado', x.pct_esperado_hoje,
             'status', x.status,
             'desvio_dias', x.desvio_dias_estimado,
             'inicio', x.data_inicio_plan,
             'fim', x.data_fim_plan,
             'ritmo_plan', x.producao_diaria_plan,
             'media_7d', (select round(sum(qtd) / nullif(count(distinct data), 0), 4)
                            from prod where item_orcamentario_id = x.item_orcamentario_id and data > hoje - 7),
             'dias14', (select jsonb_agg(coalesce((select sum(qtd) from prod
                                                    where item_orcamentario_id = x.item_orcamentario_id
                                                      and data = d14.d), 0) order by d14.d)
                          from dias14 d14),
             'valor_executado', round(coalesce(e.total, 0), 2),
             'valor_previsto', round(coalesce(pl.total, 0), 2),
             'excedente_qtd', ex.qtd
           ) order by (select o.ordem from io o where o.id = x.item_orcamentario_id) nulls last, public.codigo_natural(x.codigo) collate "C") as j
      from pxr x
      left join exec e on e.item_id = x.item_orcamentario_id
      left join plan pl on pl.item_id = x.item_orcamentario_id
      left join excedente ex on ex.item_id = x.item_orcamentario_id
  ),
  -- curva física semanal (% ponderado pela venda, como o avanço do dashboard)
  peso as (
    select x.item_orcamentario_id as item_id, io.venda_u as w, coalesce(x.qtd_plan, 0) as qp
      from pxr x join io on io.id = x.item_orcamentario_id
  ),
  semanas as (
    select date_trunc('week', c.data)::date as s,
           sum(c.plan * pe.w) as p,
           sum(c.real * pe.w) as r
      from cs c join peso pe on pe.item_id = c.item_id
     group by 1
  ),
  semanas_acum as (
    select s,
           sum(p) over (order by s) / nullif((select sum(qp * w) from peso), 0) as pa,
           sum(r) over (order by s) / nullif((select sum(qp * w) from peso), 0) as ra
      from semanas
  ),
  curva as (
    select jsonb_agg(jsonb_build_object(
             's', s,
             'p', round(pa, 4),
             'r', case when s <= hoje then round(ra, 4) end
           ) order by s) as j
      from semanas_acum
  ),
  grupos_eq as (
    select coalesce(p.equipe_id::text, '') as k, max(e.nome) as nome,
           bool_or(p.data = hoje) as hoje, bool_or(p.data > hoje - 7) as semana,
           count(distinct p.data) as dias_30d, count(*) filter (where p.data > hoje - 7) as registros_7d,
           max(p.data) as ultimo
      from prod p left join public.equipe e on e.id = p.equipe_id
     group by 1
  ),
  serv_eq as (
    select coalesce(p.equipe_id::text, '') as k, p.item_orcamentario_id as item_id,
           sum(p.qtd) filter (where p.data = hoje) as hoje,
           sum(p.qtd) filter (where p.data > hoje - 7) as d7,
           sum(p.qtd) as d30,
           count(distinct p.data) as dias
      from prod p
     where p.item_orcamentario_id is not null
     group by 1, 2
  ),
  equipes as (
    select jsonb_agg(jsonb_build_object(
             'id', nullif(g.k, ''),
             'nome', coalesce(g.nome, 'Sem equipe'),
             'lancou_hoje', g.hoje,
             'ativa_semana', g.semana,
             'dias_30d', g.dias_30d,
             'registros_7d', g.registros_7d,
             'ultimo', g.ultimo,
             'servicos', (select jsonb_agg(jsonb_build_object(
                                 'id', se.item_id, 'codigo', io.codigo, 'descricao', io.descricao,
                                 'unidade', io.unidade_referencia, 'hoje', se.hoje, 'd7', se.d7, 'd30', se.d30,
                                 'dias', se.dias,
                                 'aderencia', (select pe.pct_aderencia_meta
                                                 from public.vw_acompanhamento_produtividade_equipe pe
                                                where pe.obra_id = _obra_id and pe.equipe_id::text = g.k
                                                  and pe.item_orcamentario_id = se.item_id
                                                limit 1)
                               ) order by se.d30 desc nulls last)
                            from serv_eq se left join io on io.id = se.item_id
                           where se.k = g.k)
           ) order by g.hoje, g.nome) as j
      from grupos_eq g
  ),
  grupos_enc as (
    select coalesce(p.encarregado_id::text, '') as k, max(coalesce(en.apelido, en.nome)) as nome,
           bool_or(p.data = hoje) as hoje, bool_or(p.data > hoje - 7) as semana,
           count(distinct p.data) as dias_30d, count(*) filter (where p.data > hoje - 7) as registros_7d,
           max(p.data) as ultimo
      from prod p left join public.encarregado en on en.id = p.encarregado_id
     group by 1
  ),
  serv_enc as (
    select coalesce(p.encarregado_id::text, '') as k, p.item_orcamentario_id as item_id,
           sum(p.qtd) filter (where p.data = hoje) as hoje,
           sum(p.qtd) filter (where p.data > hoje - 7) as d7,
           sum(p.qtd) as d30,
           count(distinct p.data) as dias
      from prod p
     where p.item_orcamentario_id is not null
     group by 1, 2
  ),
  encarregados as (
    select jsonb_agg(jsonb_build_object(
             'id', nullif(g.k, ''),
             'nome', coalesce(g.nome, 'Sem encarregado'),
             'lancou_hoje', g.hoje,
             'ativa_semana', g.semana,
             'dias_30d', g.dias_30d,
             'registros_7d', g.registros_7d,
             'ultimo', g.ultimo,
             'servicos', (select jsonb_agg(jsonb_build_object(
                                 'id', se.item_id, 'codigo', io.codigo, 'descricao', io.descricao,
                                 'unidade', io.unidade_referencia, 'hoje', se.hoje, 'd7', se.d7, 'd30', se.d30,
                                 'dias', se.dias
                               ) order by se.d30 desc nulls last)
                            from serv_enc se left join io on io.id = se.item_id
                           where se.k = g.k)
           ) order by g.hoje, g.nome) as j
      from grupos_enc g
  ),
  ultimos as (
    select jsonb_agg(u.j order by u.data desc, u.created_at desc) as j
      from (select p.data, p.created_at,
                   jsonb_build_object(
                     'data', p.data, 'codigo', i.codigo, 'descricao', coalesce(i.descricao, p.servico_nome),
                     'qtd', p.qtd, 'unidade', coalesce(i.unidade_referencia, p.unidade),
                     'equipe', e.nome, 'encarregado', coalesce(en.apelido, en.nome),
                     'estacas', nullif(concat_ws(' – ', p.estaca_inicial, p.estaca_final), ''),
                     'origem', p.origem, 'por', pr.nome) as j
              from prod p
              left join public.item_orcamentario i on i.id = p.item_orcamentario_id
              left join public.equipe e on e.id = p.equipe_id
              left join public.encarregado en on en.id = p.encarregado_id
              left join public.profiles pr on pr.id = p.criado_por
             order by p.data desc, p.created_at desc
             limit 30) u
  )
  select jsonb_build_object(
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome) from public.obras o where o.id = _obra_id),
    'hoje', hoje,
    'referencia', case when v_ref is null then null
                       else jsonb_build_object('nome', v_ref_nome, 'vigente', v_ref_vigente) end,
    'resumo', jsonb_build_object(
      'avanco', (select round(sum(coalesce(x.qtd_real, 0) * io.venda_u) / nullif(sum(coalesce(x.qtd_plan, 0) * io.venda_u), 0), 4)
                   from pxr x join io on io.id = x.item_orcamentario_id),
      'esperado', (select round(sum(coalesce(x.pct_esperado_hoje, 0) * coalesce(x.qtd_plan, 0) * io.venda_u)
                                / nullif(sum(coalesce(x.qtd_plan, 0) * io.venda_u), 0), 4)
                     from pxr x join io on io.id = x.item_orcamentario_id),
      'registros_hoje', (select count(*) from prod where data = hoje),
      'registros_7d', (select count(*) from prod where data > hoje - 7),
      'registros_30d', (select count(*) from prod),
      'servicos_hoje', (select count(distinct item_orcamentario_id) from prod where data = hoje),
      'servicos_7d', (select count(distinct item_orcamentario_id) from prod where data > hoje - 7),
      'dias_30d', (select count(distinct data) from prod),
      'equipes_hoje', (select count(distinct equipe_id) from prod where data = hoje),
      'equipes_7d', (select count(distinct equipe_id) from prod where data > hoje - 7),
      'ultimo_lancamento', (select max(data) from public.acompanhamento_producao where obra_id = _obra_id)
    ),
    'financeiro', jsonb_build_object(
      'contrato', (select round(coalesce(sum(venda_total_calc), 0), 2) from public.item_orcamentario
                    where obra_id = _obra_id and tipo = 'receita'),
      'servicos', (select round(coalesce(sum(venda_total_calc), 0), 2) from io),
      'executado', (select round(coalesce(sum(total), 0), 2) from exec),
      'executado_mes', (select round(coalesce(sum(mes), 0), 2) from exec),
      'previsto', (select round(coalesce(sum(total), 0), 2) from plan),
      'servicos_alem_contrato', (select count(*) from excedente)
    ),
    'curva', coalesce((select j from curva), '[]'::jsonb),
    'servicos', coalesce((select j from servicos), '[]'::jsonb),
    'equipes', coalesce((select j from equipes), '[]'::jsonb),
    'encarregados', coalesce((select j from encarregados), '[]'::jsonb),
    'ultimos', coalesce((select j from ultimos), '[]'::jsonb)
  ) into v;

  return v || jsonb_build_object('versao', md5(v::text), 'gerado_em', now());
end $$;

-- 4. trocar o serviço da tarefa (plano em edição), refazendo as quantidades que vêm dos locais
CREATE OR REPLACE FUNCTION public.planejamento_tarefa_trocar_servico(_tarefa_id uuid, _item_id uuid, _quantidade numeric DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record; novo record; antigo record; l record; q_total numeric; n_locais int; n int := 0;
  avisos text[] := '{}'; q_nova numeric; v_usado numeric; v_qtd numeric;
  v_plan uuid; v_tipo text; v_ind uuid;
begin
  select t.planejamento_id, t.tipo_no, i.indireto_id into v_plan, v_tipo, v_ind
    from public.planejamento_tarefa t left join public.item_orcamentario i on i.id = t.item_orcamentario_id
   where t.id = _tarefa_id;
  if v_plan is null then raise exception 'Tarefa não encontrada'; end if;
  perform public.fn_plano_assert_editavel(v_plan);
  if v_tipo <> 'tarefa' then raise exception 'Só tarefas trocam de serviço (a tarefa-resumo não tem serviço)'; end if;
  if v_ind is not null then raise exception 'Tarefa de indireto não troca de serviço'; end if;
  a := public.fn_tarefa_assert_editavel(_tarefa_id);
  select id, obra_id, tipo, indireto_id, servico_id, codigo, descricao, unidade_referencia, quantidade_referencia
    into novo from public.item_orcamentario where id = _item_id;
  if novo.id is null or novo.obra_id <> a.obra_id then raise exception 'Serviço não encontrado nesta obra'; end if;
  if novo.tipo <> 'servico_grupo' then raise exception 'Escolha um serviço da planilha (agrupador com composição)'; end if;
  if novo.indireto_id is not null then raise exception 'Tarefa de serviço só troca por outro serviço, não por indireto'; end if;
  if novo.servico_id is null then
    raise exception 'O serviço "%" não tem composição vinculada e não pode ser planejado', novo.descricao;
  end if;
  if _quantidade is not null and _quantidade <= 0 then raise exception 'A quantidade da tarefa precisa ser maior que zero'; end if;
  if a.item_id is not distinct from _item_id and _quantidade is null then
    return jsonb_build_object('locais', 0, 'avisos', '[]'::jsonb,
      'quantidade', (select quantidade_alocada from public.planejamento_tarefa where id = _tarefa_id));
  end if;
  select unidade_referencia, descricao into antigo from public.item_orcamentario where id = a.item_id;
  if _quantidade is null and a.item_id is not null
     and lower(btrim(coalesce(antigo.unidade_referencia, ''))) is distinct from lower(btrim(coalesce(novo.unidade_referencia, ''))) then
    raise exception 'O serviço novo usa outra unidade (% → %): informe a quantidade da tarefa',
      coalesce(nullif(btrim(antigo.unidade_referencia), ''), 'sem unidade'), coalesce(nullif(btrim(novo.unidade_referencia), ''), 'sem unidade');
  end if;

  select coalesce(sum(quantidade), 0), count(*) into q_total, n_locais
    from public.planejamento_tarefa_local where tarefa_id = _tarefa_id;

  -- a troca do serviço não confere o limite aqui (as quantidades ainda são as do serviço antigo): a conta vem no fim
  perform set_config('infrawork.trecho_sync', '1', true);
  update public.planejamento_tarefa set item_orcamentario_id = _item_id where id = _tarefa_id;
  perform set_config('infrawork.trecho_sync', '', true);

  perform set_config('infrawork.locais_lote', '1', true);
  for l in select * from public.planejamento_tarefa_local where tarefa_id = _tarefa_id order by ordem, inicio_m nulls first, id loop
    if _quantidade is not null then
      -- quantidade informada: todos os locais ficam manuais, na proporção de antes
      q_nova := case when q_total > 0 then round(_quantidade * l.quantidade / q_total, 4)
                     else round(_quantidade / n_locais, 4) end;
      update public.planejamento_tarefa_local set qtd_origem = 'manual', quantidade = q_nova where id = l.id;
    elsif l.qtd_origem = 'trecho' then
      if l.trecho_id is not null and public.trecho_servico_disponivel(l.trecho_id, _item_id)
         and public.trecho_qtd_faixa(l.trecho_id, _item_id, l.inicio_m, l.fim_m) > 0 then
        update public.planejamento_tarefa_local set qtd_origem = 'trecho' where id = l.id;  -- o gatilho recalcula
      else
        update public.planejamento_tarefa_local set qtd_origem = 'manual' where id = l.id;
        avisos := avisos || format('Local %s ficou com a quantidade digitada (%s): o trecho não tem quantidade do serviço novo nessa faixa',
          coalesce((select tr.nome from public.obra_trecho tr where tr.id = l.trecho_id), 'sem trecho')
            || case when l.inicio_m is not null then format(' (%s–%s m)', round(l.inicio_m, 1), round(l.fim_m, 1)) else '' end,
          round(l.quantidade, 4));
      end if;
    end if;
    n := n + 1;
  end loop;
  perform set_config('infrawork.locais_lote', '', true);
  perform public.fn_locais_validar(_tarefa_id);

  if n_locais = 0 and _quantidade is not null then
    update public.planejamento_tarefa set quantidade_alocada = round(_quantidade, 4) where id = _tarefa_id;
  end if;

  -- a soma das tarefas do serviço novo não passa do orçamento
  select quantidade_alocada into v_qtd from public.planejamento_tarefa where id = _tarefa_id;
  select coalesce(sum(quantidade_alocada), 0) into v_usado
    from public.planejamento_tarefa
   where planejamento_id = a.planejamento_id and item_orcamentario_id = _item_id and tipo_no = 'tarefa' and id <> _tarefa_id;
  if v_usado + coalesce(v_qtd, 0) > coalesce(novo.quantidade_referencia, 0) + 0.0001 then
    raise exception 'Quantidade acima do serviço "%": % já programado + % > % do orçamento (restam %)',
      novo.descricao, round(v_usado, 4), round(coalesce(v_qtd, 0), 4), round(coalesce(novo.quantidade_referencia, 0), 4),
      round(greatest(coalesce(novo.quantidade_referencia, 0) - v_usado, 0), 4);
  end if;
  return jsonb_build_object('locais', n, 'avisos', to_jsonb(avisos), 'quantidade', v_qtd);
end $function$;
comment on function public.planejamento_tarefa_trocar_servico(uuid, uuid, numeric) is
  'Troca o serviço de uma tarefa do plano em edição. Locais com quantidade do trecho são recalculados (sem quantidade do serviço novo, ficam manuais, com aviso); com _quantidade, todos ficam manuais na proporção de antes. Unidade diferente exige _quantidade.';
revoke execute on function public.planejamento_tarefa_trocar_servico(uuid, uuid, numeric) from public, anon;
grant execute on function public.planejamento_tarefa_trocar_servico(uuid, uuid, numeric) to authenticated, service_role;
