-- 0095 — Séries por serviço para o painel do serviço (web, app de campo e MCP).
--
-- O banco entrega as séries; a conta (dia elegível, média de 15 dias, atraso previsto, pares, ponte "Do plano ao
-- real", rendimento por equipe) é feita pelo módulo de análise, o mesmo no web (src/features/acompanhamento/lib/
-- analise-servico), no app (src/features/painel/analise, que calcula no aparelho, sem internet) e no MCP.
--
-- Por serviço (item do tipo servico_grupo, sem indiretos) com linha de base ou com produção:
--   - total, início e fim: os da linha de base de referência (planejamento_referencia), como no Previsto e realizado;
--   - meta: produção diária da composição, de UMA equipe (vw_servico_vivo), a mesma do app e da aderência;
--   - plano: [dia, quantidade, equipes] pelo perfil diário da linha de base (tarefa sem perfil diário: o semanal
--     repartido de segunda a sexta, a mesma reserva da curva S). Equipes do plano no dia = o pico de equipes
--     trabalhando ao mesmo tempo (qtd_equipes de cada tarefa, pelos intervalos calculados dos locais): no dia em que
--     uma tarefa termina e a seguinte do mesmo serviço começa, conta uma equipe, não duas;
--   - real: [dia, quantidade, equipes] = Σ quantidade × fator_conversao e as equipes que produziram (sem equipe conta
--     uma), até hoje.
-- E o calendário padrão da obra como uma linha de bits ('1' dia útil), do primeiro dia que a conta pode precisar até
-- dois anos à frente. Hoje é o dia de São Paulo, como no painel do app.
--
-- Quem vê a obra, menos o cliente (chamada_autorizada 'ver'): engenheiro, apoio, adm e god.

create function public.acompanhamento_series(_obra_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ref uuid;
  v_ref_nome text;
  v_ref_vigente boolean;
  v_de date;
  v_ate date;
  v_bits text;
  v jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso às séries dos serviços desta obra' using errcode = '42501';
  end if;

  v_ref := public.planejamento_referencia(_obra_id);
  select p.nome, p.vigente into v_ref_nome, v_ref_vigente
    from public.planejamento p where p.id = v_ref and p.obra_id = _obra_id;

  -- o calendário só é usado depois do fim previsto e antes do início (serviço que começou antes): do menor desses
  -- dias até dois anos à frente, com piso de três anos atrás
  select least(
           coalesce((select min(t.data_fim) from public.planejamento_tarefa t
                      where t.planejamento_id = v_ref and t.tipo_no = 'tarefa'), hoje),
           coalesce((select min(p.data) from public.acompanhamento_producao p
                      where p.obra_id = _obra_id and p.item_orcamentario_id is not null), hoje),
           hoje - 30)
    into v_de;
  v_de := greatest(v_de, hoje - 1095);
  v_ate := hoje + 730;
  with dt as (select d from public.fn_calendario_dias_trabalho(_obra_id, v_de, v_ate) as d)
  select string_agg(case when dt.d is null then '0' else '1' end, '' order by g.d::date)
    into v_bits
    from generate_series(v_de, v_ate, interval '1 day') as g(d)
    left join dt on dt.d = g.d::date;

  with
  io as (
    select i.id, i.codigo, i.descricao, i.unidade_referencia as unidade, i.servico_id
      from public.item_orcamentario i
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
  ),
  tar as (
    select t.id, t.item_orcamentario_id as s, greatest(1, t.qtd_equipes)::int as qtd_equipes,
           coalesce(t.quantidade_alocada, 0) as quantidade, t.data_inicio, t.data_fim, t.inicio_em, t.fim_em,
           exists (select 1 from public.planejamento_tarefa_perfil_dia x where x.tarefa_id = t.id) as tem_dia
      from public.planejamento_tarefa t
      join io on io.id = t.item_orcamentario_id
     where v_ref is not null and t.planejamento_id = v_ref and t.tipo_no = 'tarefa'
  ),
  plano_t as (
    select t.id, t.s, d.dia, d.quantidade as q
      from tar t join public.planejamento_tarefa_perfil_dia d on d.tarefa_id = t.id
     where d.quantidade > 0
    union all
    select t.id, t.s, (w.semana_segunda + g.i)::date, w.quantidade_planejada / 5.0
      from tar t
      join public.planejamento_tarefa_perfil_semana w on w.tarefa_id = t.id
      cross join generate_series(0, 4) as g(i)
     where not t.tem_dia and w.quantidade_planejada > 0
  ),
  -- intervalos de trabalho de cada tarefa: os locais calculados; sem eles, a tarefa inteira
  iv as (
    select w.tarefa_id, w.inicio_em, w.fim_em
      from public.planejamento_tarefa_wp w
      join tar t on t.id = w.tarefa_id
     where w.planejamento_id = v_ref and w.inicio_em is not null and w.fim_em > w.inicio_em
    union all
    select t.id, t.inicio_em, t.fim_em
      from tar t
     where t.inicio_em is not null and t.fim_em > t.inicio_em
       and not exists (select 1 from public.planejamento_tarefa_wp w
                        where w.planejamento_id = v_ref and w.tarefa_id = t.id)
  ),
  -- tarefa × dia × intervalo que toca o dia
  toca as (
    select x.s, x.dia, x.id, t.qtd_equipes,
           greatest(i.inicio_em, x.dia::timestamp) as ini, least(i.fim_em, (x.dia + 1)::timestamp) as fim
      from plano_t x
      join tar t on t.id = x.id
      join iv i on i.tarefa_id = x.id
     where i.inicio_em < (x.dia + 1)::timestamp and i.fim_em > x.dia::timestamp
  ),
  ev as (
    select s, dia, ini as ts, 1 as ord, qtd_equipes as delta from toca
    union all
    select s, dia, fim, 0, -qtd_equipes from toca
  ),
  pico as (
    select s, dia, max(acc) as eq
      from (select s, dia, sum(delta) over (partition by s, dia order by ts, ord) as acc from ev) z
     group by s, dia
  ),
  plano as (
    select x.s, x.dia, sum(x.q) as q,
           count(distinct x.id) as tarefas,
           count(distinct c.id) as com_intervalo,
           sum(t.qtd_equipes) as soma_eq,
           max(t.qtd_equipes) as max_eq
      from plano_t x
      join tar t on t.id = x.id
      left join (select distinct s, dia, id from toca) c on c.s = x.s and c.dia = x.dia and c.id = x.id
     group by x.s, x.dia
  ),
  plano_j as (
    select p.s,
           jsonb_agg(jsonb_build_array(
             p.dia, trim_scale(round(p.q, 4)),
             case when p.tarefas = p.com_intervalo then greatest(coalesce(k.eq, 0), p.max_eq) else p.soma_eq end
           ) order by p.dia) as j
      from plano p
      left join pico k on k.s = p.s and k.dia = p.dia
     where p.q > 0
     group by p.s
  ),
  lb as (
    select s, sum(quantidade) as total, min(data_inicio) as inicio, max(data_fim) as fim, bool_or(not tem_dia) as semanal
      from tar group by s
  ),
  realizado as (
    select p.item_orcamentario_id as s, p.data as dia,
           sum(p.quantidade * p.fator_conversao) as q,
           count(distinct coalesce(p.equipe_id::text, '-')) filter (where p.quantidade > 0) as eq
      from public.acompanhamento_producao p
      join io on io.id = p.item_orcamentario_id
     where p.obra_id = _obra_id and p.data <= hoje
     group by 1, 2
    having sum(p.quantidade * p.fator_conversao) > 0
  ),
  real_j as (
    select s, jsonb_agg(jsonb_build_array(dia, trim_scale(round(q, 4)), greatest(1, eq)) order by dia) as j
      from realizado group by s
  ),
  servicos as (
    select coalesce(jsonb_object_agg(io.id, jsonb_build_object(
             'codigo', io.codigo,
             'descricao', io.descricao,
             'unidade', io.unidade,
             'total', case when lb.total > 0 then trim_scale(round(lb.total, 4)) end,
             'meta', nullif(trim_scale(round(vv.producao_diaria_qtde, 4)), 0),
             'inicio', lb.inicio,
             'fim', lb.fim,
             'plano_semanal', coalesce(lb.semanal, false),
             'plano', coalesce(pj.j, '[]'::jsonb),
             'real', coalesce(rj.j, '[]'::jsonb))), '{}'::jsonb) as j
      from io
      left join lb on lb.s = io.id
      left join plano_j pj on pj.s = io.id
      left join real_j rj on rj.s = io.id
      left join public.vw_servico_vivo vv on vv.servico_id = io.servico_id
     where lb.s is not null or rj.s is not null
  )
  select jsonb_build_object(
    'v', 1,
    'hoje', hoje,
    'referencia', case when v_ref is null then null
                       else jsonb_build_object('id', v_ref, 'nome', v_ref_nome, 'vigente', coalesce(v_ref_vigente, false)) end,
    'calendario', jsonb_build_object('de', v_de, 'bits', coalesce(v_bits, '')),
    'servicos', (select j from servicos),
    'gerado_em', now())
    into v;
  return v;
end
$$;

comment on function public.acompanhamento_series(uuid) is
  'Séries por serviço para o painel do serviço: plano por dia com as equipes do plano, realizado por dia com as '
  'equipes que produziram, total, meta, início e fim da linha de base e o calendário padrão. A conta é do módulo '
  'de análise (web, app e MCP). Quem vê a obra, menos o cliente.';
