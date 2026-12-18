-- Tipo de equipe com item de quantidade padrão zero (o equipamento ou a função que a equipe usa só às vezes: a
-- multifuncional vem com a minicarregadeira ou com a retroescavadeira, por exemplo).
--   1. obra_frente_recurso aceita quantidade zero (antes: maior que zero).
--   2. diario_montar: a equipe que não abriu a jornada entra com o padrão sem os itens em zero. Na jornada, as linhas
--      em zero já ficavam de fora. O app de campo e a página da jornada continuam recebendo o item em zero, para a
--      equipe ou o escritório lançar a quantidade do dia.

alter table public.obra_frente_recurso drop constraint if exists chk_obra_frente_recurso_qtd;
alter table public.obra_frente_recurso
  add constraint chk_obra_frente_recurso_qtd check (quantidade >= 0);

CREATE OR REPLACE FUNCTION public.diario_montar(_obra_id uuid, _data date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_obra record;
  v_dia record;
  v_ult record;
  v_cal jsonb;
  v_ini time;
  v_fim time;
  v_exp_origem jsonb;
  v_res jsonb;
  v_equipes jsonb;
  v_efetivo jsonb;
  v_ef_origem jsonb;
  v_fotos_total bigint;
  v_avisos jsonb := '[]'::jsonb;
  v_dow smallint := extract(isodow from _data)::smallint;
  v_adm jsonb;
  v_eq_obra jsonb;
  v_comp boolean;
  v_eqp_comp jsonb;
  v_prog jsonb;
  v_jornada boolean := public.fn_obra_jornada(_obra_id);
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem permissão para montar o diário desta obra' using errcode = '42501';
  end if;
  if _data is null then raise exception 'Informe o dia do diário (AAAA-MM-DD)'; end if;
  if _data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'O diário de % ainda não pode ser feito: a data é futura', to_char(_data, 'DD/MM/YYYY');
  end if;
  select id, nome, codigo, modalidade into v_obra from public.obras where id = _obra_id;
  if v_obra.id is null then raise exception 'Obra não encontrada'; end if;

  select d.id, d.situacao, d.aprovado_em into v_dia from public.obra_diario d where d.obra_id = _obra_id and d.data = _data;

  -- equipes com lançamento no dia
  select coalesce(jsonb_agg(jsonb_build_object('equipe_id', x.id, 'nome', x.nome, 'tipo', x.tipo, 'lancamentos', x.n)
                            order by x.ordem, x.nome), '[]'::jsonb)
    into v_equipes
    from (select e.id, e.nome, e.tipo, e.ordem, count(*) as n
            from public.acompanhamento_producao p
            join public.equipe e on e.id = p.equipe_id
           where p.obra_id = _obra_id and p.data = _data
           group by e.id, e.nome, e.tipo, e.ordem) x;

  -- a administração da obra: as pessoas e os equipamentos que entram em todo diário e não são de equipe de campo
  select coalesce(jsonb_agg(jsonb_build_object('categoria', a.categoria, 'descricao', a.descricao,
                                               'quantidade', trim_scale(a.quantidade), 'vinculo', a.vinculo)
                            order by a.ordem, a.descricao), '[]'::jsonb)
    into v_adm
    from public.obra_diario_administracao a
   where a.obra_id = _obra_id;

  -- as equipes da obra, com o que cada uma fez no dia (lançamentos, demandas atendidas, programação do dia) e os
  -- recursos do tipo (a composição que a equipe leva ao diário). Sugerida: lançou ou atendeu demanda no dia.
  with lan as (
    select coalesce(p.equipe_id, oe.equipe_id) as equipe_id, count(*) as n
      from public.acompanhamento_producao p
      left join public.obra_equipamento oe on oe.id = p.equipamento_id
     where p.obra_id = _obra_id and p.data = _data and coalesce(p.equipe_id, oe.equipe_id) is not null
     group by 1
  ), dem as (
    select i.equipe_id, count(*) as n from public.demanda_item i
     where i.obra_id = _obra_id and i.situacao = 'atendido' and i.equipe_id is not null
       and (i.atendido_em at time zone 'America/Sao_Paulo')::date = _data
     group by i.equipe_id
  ), prg as (
    select i.equipe_id, count(*) as n from public.programacao_item i
      join public.programacao_semana s on s.id = i.semana_id
     where i.obra_id = _obra_id and i.equipe_id is not null and _data between s.inicio and s.inicio + 6
       and (cardinality(i.dias) = 0 or v_dow = any(i.dias))
     group by i.equipe_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'equipe_id', e.id, 'nome', e.nome, 'tipo', f.nome, 'frente_id', e.frente_id,
           'encarregado_id', e.encarregado_id, 'encarregado', en.nome, 'contrato_id', e.contrato_id,
           'lancamentos', coalesce(lan.n, 0), 'demandas', coalesce(dem.n, 0), 'programacao', coalesce(prg.n, 0),
           'sugerida', coalesce(lan.n, 0) + coalesce(dem.n, 0) > 0 or j.id is not null,
           'jornada', case when j.id is not null then jsonb_build_object(
                        'id', j.id, 'aberta_em', j.aberta_em,
                        'hora', to_char(j.aberta_em at time zone 'America/Sao_Paulo', 'HH24:MI'),
                        'corrigida_em', j.corrigida_em, 'local_texto', j.local_texto) end,
           'sem_jornada', v_jornada and j.id is null,
           'recursos', case when j.id is not null then
                         coalesce((select jsonb_agg(jsonb_build_object('categoria', x->>'categoria', 'descricao', x->>'descricao',
                                                                       'quantidade', (x->>'quantidade')::numeric,
                                                                       'vinculo', coalesce(x->>'vinculo', 'propria'))
                                                    order by o)
                                     from jsonb_array_elements(j.efetivo) with ordinality y(x, o)
                                    where (x->>'quantidade')::numeric > 0), '[]'::jsonb)
                       else coalesce((select jsonb_agg(jsonb_build_object('categoria', r.categoria, 'descricao', r.descricao,
                                                                     'quantidade', trim_scale(r.quantidade),
                                                                     'vinculo', r.vinculo) order by r.ordem, r.descricao)
                                   from public.obra_frente_recurso r
                                  where r.frente_id = e.frente_id and r.categoria in ('mao_de_obra', 'equipamento')
                                    and r.quantidade > 0),
                                '[]'::jsonb) end)
           order by en.nome nulls last, e.ordem, e.nome), '[]'::jsonb)
    into v_eq_obra
    from public.equipe e
    left join public.obra_frente f on f.id = e.frente_id
    left join public.encarregado en on en.id = e.encarregado_id
    left join lan on lan.equipe_id = e.id
    left join dem on dem.equipe_id = e.id
    left join prg on prg.equipe_id = e.id
    left join public.equipe_jornada j on v_jornada and j.equipe_id = e.id and j.data = _data
   where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false);

  v_comp := jsonb_array_length(v_adm) > 0
            or exists (select 1 from public.obra_frente_recurso r
                        where r.obra_id = _obra_id and r.categoria in ('mao_de_obra', 'equipamento'))
            or (v_jornada and exists (select 1 from public.equipe_jornada j where j.obra_id = _obra_id and j.data = _data));

  -- efetivo e expediente. Com a estrutura da obra (administração ou recursos nos tipos de equipe): a administração e as
  -- equipes sugeridas, cada uma com os recursos do tipo. Sem ela: os do último diário; sem ele, as equipes do dia.
  select d.data, d.efetivo into v_ult
    from public.obra_diario d
   where d.obra_id = _obra_id and d.data < _data and jsonb_array_length(d.efetivo) > 0
   order by d.data desc limit 1;
  if v_comp then
    select coalesce(jsonb_agg(x.v order by x.o1, x.o2), '[]'::jsonb) into v_efetivo
      from (select 0::bigint as o1, a.o as o2,
                   jsonb_build_object('funcao', a.v->>'descricao', 'quantidade', (a.v->>'quantidade')::numeric,
                                      'vinculo', coalesce(a.v->>'vinculo', 'propria'), 'grupo', 'administracao') as v
              from jsonb_array_elements(v_adm) with ordinality a(v, o)
             where a.v->>'categoria' = 'mao_de_obra'
            union all
            select e.o, r.o,
                   jsonb_build_object('funcao', r.v->>'descricao', 'quantidade', (r.v->>'quantidade')::numeric,
                                      'vinculo', coalesce(r.v->>'vinculo', 'propria'), 'grupo', 'equipe',
                                      'equipe_id', e.v->>'equipe_id', 'equipe_nome', e.v->>'nome')
              from jsonb_array_elements(v_eq_obra) with ordinality e(v, o)
              cross join lateral jsonb_array_elements(e.v->'recursos') with ordinality r(v, o)
             where (e.v->>'sugerida')::boolean and r.v->>'categoria' = 'mao_de_obra') x;
    select coalesce(jsonb_agg(x.v order by x.o1, x.o2), '[]'::jsonb) into v_eqp_comp
      from (select 0::bigint as o1, a.o as o2,
                   jsonb_build_object('descricao', a.v->>'descricao', 'quantidade', (a.v->>'quantidade')::numeric,
                                      'horas', null, 'grupo', 'administracao') as v
              from jsonb_array_elements(v_adm) with ordinality a(v, o)
             where a.v->>'categoria' = 'equipamento'
            union all
            select e.o, r.o,
                   jsonb_build_object('descricao', r.v->>'descricao', 'quantidade', (r.v->>'quantidade')::numeric,
                                      'horas', null, 'grupo', 'equipe',
                                      'equipe_id', e.v->>'equipe_id', 'equipe_nome', e.v->>'nome')
              from jsonb_array_elements(v_eq_obra) with ordinality e(v, o)
              cross join lateral jsonb_array_elements(e.v->'recursos') with ordinality r(v, o)
             where (e.v->>'sugerida')::boolean and r.v->>'categoria' = 'equipamento') x;
    v_ef_origem := jsonb_build_object('tipo', 'composicao',
                     'equipes', (select count(*) from jsonb_array_elements(v_eq_obra) e
                                  where (e->>'sugerida')::boolean));
  elsif v_ult.data is not null then
    v_efetivo := v_ult.efetivo;
    v_ef_origem := jsonb_build_object('tipo', 'ultimo_diario', 'data', v_ult.data);
  else
    select coalesce(jsonb_agg(jsonb_build_object('funcao', x->>'nome', 'quantidade', null, 'equipe_id', x->>'equipe_id')), '[]'::jsonb)
      into v_efetivo from jsonb_array_elements(v_equipes) x;
    v_ef_origem := case when jsonb_array_length(v_efetivo) > 0 then jsonb_build_object('tipo', 'equipes') end;
  end if;

  select d.data, d.expediente_inicio, d.expediente_fim into v_ult
    from public.obra_diario d
   where d.obra_id = _obra_id and d.data < _data and d.expediente_inicio is not null
   order by d.data desc limit 1;
  if v_ult.data is not null then
    v_ini := v_ult.expediente_inicio;
    v_fim := v_ult.expediente_fim;
    v_exp_origem := jsonb_build_object('tipo', 'ultimo_diario', 'data', v_ult.data);
  else
    select c.semana -> (extract(isodow from _data)::integer - 1) into v_cal
      from public.calendario c where c.obra_id = _obra_id and c.padrao order by c.ordem limit 1;
    if coalesce(nullif(v_cal->>'horas', '')::numeric, 0) > 0 and coalesce(v_cal->>'inicio', '') ~ '^\d{1,2}:\d{2}' then
      v_ini := (v_cal->>'inicio')::time;
      v_fim := v_ini + make_interval(mins => round((v_cal->>'horas')::numeric * 60)::integer);
      v_exp_origem := jsonb_build_object('tipo', 'calendario', 'horas', (v_cal->>'horas')::numeric);
    end if;
  end if;

  select count(*) into v_fotos_total
    from public.acompanhamento_foto f
    left join public.acompanhamento_producao pp on pp.id = f.producao_id
    left join public.demanda_item di on di.id = f.demanda_item_id
   where f.obra_id = _obra_id and f.excluida_em is null and f.papel is distinct from 'evidencia'
     and ((f.captured_at at time zone 'America/Sao_Paulo')::date = _data
          or pp.data = _data
          or (f.papel = 'correcao' and di.situacao = 'atendido'
              and (di.atendido_em at time zone 'America/Sao_Paulo')::date = _data))
     -- a selfie refeita (a que não ficou na jornada) não entra
     and (f.papel is distinct from 'jornada'
          or exists (select 1 from public.equipe_jornada j where j.obra_id = _obra_id and j.foto_app_uuid = f.app_uuid));
  if v_fotos_total > 500 then
    v_avisos := v_avisos || jsonb_build_array(format('O dia tem %s fotos: vieram as 500 primeiras', v_fotos_total));
  end if;

  -- a programação do dia (itens da semana marcados para o dia da semana, ou sem dia marcado), com o que foi lançado
  -- neles no dia e o executado na semana
  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', v.id, 'equipe_id', v.equipe_id, 'executor', v.executor_nome, 'frente', v.frente_nome,
           'local', v.trecho_nome, 'km_inicial', v.km_inicial, 'km_final', v.km_final, 'lados', v.lados_texto,
           'demanda', case when v.demanda_item_id is not null then concat_ws(' ', v.demanda_tipo, v.demanda_numero) end,
           'percentual_semana', v.percentual_executado, 'lancamentos_semana', v.lancamentos,
           'lancamentos_no_dia', (
             select count(*) from public.acompanhamento_producao p
              where p.obra_id = _obra_id and p.data = _data and p.frente_id = v.frente_id and p.trecho_id = v.trecho_id
                and (v.equipamento_id is null or p.equipamento_id = v.equipamento_id)
                and (v.equipamento_id is not null or v.equipe_id is null or p.equipe_id = v.equipe_id)
                and (p.lado is null or cardinality(v.lados) = 0 or p.lado = any(v.lados))
                and (v.trecho_tipo = 'area' or v.posicao_inicio_m is null or p.posicao_inicio_m is null
                     or (p.posicao_inicio_m <= greatest(v.posicao_inicio_m, coalesce(v.posicao_fim_m, v.posicao_inicio_m))
                         and coalesce(p.posicao_fim_m, p.posicao_inicio_m)
                             >= least(v.posicao_inicio_m, coalesce(v.posicao_fim_m, v.posicao_inicio_m))))),
           'obs', v.obs)
           order by v.frente_ordem, v.executor_nome nulls last, v.trecho_nome, v.km_inicial nulls last), '[]'::jsonb)
    into v_prog
    from public.vw_programacao_item_execucao v
   where v.obra_id = _obra_id and _data between v.semana_inicio and v.semana_fim
     and (cardinality(v.dias) = 0 or v_dow = any(v.dias));

  with p as materialized (
    select p.id,
           coalesce(f.nome, nullif(btrim(p.frente), '')) as frente,
           p.frente_id,
           f.ordem as frente_ordem,
           coalesce(fs.rotulo, p.servico_nome) as servico,
           p.item_orcamentario_id,
           p.trecho_id,
           t.nome as local,
           t.tipo as trecho_tipo,
           p.lado,
           coalesce(t.lado_rotulos ->> p.lado, p.lado) as lado_rotulo,
           least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as lo,
           greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as hi,
           case when p.posicao_inicio_m is null and coalesce(nullif(btrim(p.estaca_inicial), ''), nullif(btrim(p.estaca_final), '')) is not null
                then concat_ws(' a ', nullif(btrim(p.estaca_inicial), ''), nullif(btrim(p.estaca_final), '')) end as estacas,
           p.quantidade,
           p.unidade,
           p.chuva,
           p.equipamento_id,
           coalesce(oe.apelido, e.nome) as executor,
           coalesce(p.equipe_id, oe.equipe_id) as equipe_id,
           coalesce(e.nome, eo.nome) as equipe_nome,
           exists (select 1 from public.programacao_item pi
                     join public.programacao_semana ps on ps.id = pi.semana_id
                    where pi.obra_id = _obra_id and _data between ps.inicio and ps.inicio + 6
                      and pi.frente_id = p.frente_id and pi.trecho_id = p.trecho_id
                      and (pi.equipamento_id is null or p.equipamento_id = pi.equipamento_id)
                      and (pi.equipamento_id is not null or pi.equipe_id is null or p.equipe_id = pi.equipe_id)
                      and (p.lado is null or cardinality(pi.lados) = 0 or p.lado = any(pi.lados))
                      and (t.tipo = 'area' or p.posicao_inicio_m is null
                           or (p.posicao_inicio_m <= greatest(pi.posicao_inicio_m, coalesce(pi.posicao_fim_m, pi.posicao_inicio_m))
                               and coalesce(p.posicao_fim_m, p.posicao_inicio_m)
                                   >= least(pi.posicao_inicio_m, coalesce(pi.posicao_fim_m, pi.posicao_inicio_m))))) as programado,
           nullif(btrim(p.obs), '') as obs,
           public.fn_diario_hora_local(coalesce(p.gps -> 'inicio' ->> 'em', p.gps -> 'fim' ->> 'em')) as hora,
           md5(concat_ws('|', coalesce(f.nome, nullif(btrim(p.frente), ''), '-'), coalesce(fs.rotulo, p.servico_nome, '-'),
                         coalesce(p.trecho_id::text, '-'), coalesce(p.lado, '-'), coalesce(p.unidade, '-'),
                         coalesce(p.equipe_id, oe.equipe_id)::text)) as gk
      from public.acompanhamento_producao p
      left join public.obra_frente f on f.id = p.frente_id
      left join public.obra_frente_servico fs on fs.frente_id = p.frente_id and fs.item_orcamentario_id = p.item_orcamentario_id
      left join public.obra_trecho t on t.id = p.trecho_id
      left join public.obra_equipamento oe on oe.id = p.equipamento_id
      left join public.equipe e on e.id = p.equipe_id
      left join public.equipe eo on eo.id = oe.equipe_id
     where p.obra_id = _obra_id and p.data = _data
  ),
  grp as (
    select gk,
           min(frente) as frente,
           (array_agg(frente_id) filter (where frente_id is not null))[1] as frente_id,
           min(frente_ordem) as frente_ordem,
           min(servico) as servico,
           (array_agg(item_orcamentario_id) filter (where item_orcamentario_id is not null))[1] as item_id,
           (array_agg(trecho_id) filter (where trecho_id is not null))[1] as trecho_id,
           (array_agg(equipe_id) filter (where equipe_id is not null))[1] as equipe_id,
           min(equipe_nome) as equipe_nome,
           bool_or(programado) as programado,
           min(local) as local,
           min(lado) as lado,
           min(lado_rotulo) as lado_rotulo,
           min(unidade) as unidade,
           trim_scale(round(sum(quantidade), 4)) as qtd,
           count(*) as n,
           bool_or(chuva) as chuva,
           string_agg(distinct executor, ', ' order by executor) as executor,
           string_agg(distinct estacas, '; ' order by estacas) as estacas,
           left(string_agg(distinct obs, '; ' order by obs), 1000) as obs
      from p group by gk
  ),
  -- faixas: os trechos lançados juntados (ordena por início; começa outra quando o início passa do maior fim anterior)
  ilha as (
    select gk, lo, hi,
           sum(case when prev is null or lo > prev then 1 else 0 end) over (partition by gk order by lo, hi, id) as ilha
      from (select gk, id, lo, hi,
                   max(hi) over (partition by gk order by lo, hi, id rows between unbounded preceding and 1 preceding) as prev
              from p where lo is not null and coalesce(trecho_tipo, 'eixo') <> 'area') x
  ),
  fx as (
    select i.gk, trim_scale(round(least(k.a, k.b), 3)) as k1, trim_scale(round(greatest(k.a, k.b), 3)) as k2
      from (select gk, min(lo) as lo, max(hi) as hi from ilha group by gk, ilha) i
      join grp g on g.gk = i.gk
      join public.obra_trecho t on t.id = g.trecho_id
      cross join lateral (
        select public.fn_posicao_para_km(i.lo, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                         t.unidade_custom_divisor_m, t.geometry_sentido) as a,
               public.fn_posicao_para_km(i.hi, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                         t.unidade_custom_divisor_m, t.geometry_sentido) as b) k
  ),
  fxg as (
    select gk,
           jsonb_agg(jsonb_build_object('km_inicial', k1, 'km_final', k2) order by k1) as faixas,
           string_agg(public.fn_diario_num_texto(k1)
                      || case when k2 > k1 then ' a ' || public.fn_diario_num_texto(k2) else '' end, '; ' order by k1) as km_texto,
           min(k1) as km_min
      from fx group by gk
  ),
  ativ as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'frente', g.frente, 'frente_id', g.frente_id, 'servico', g.servico, 'item_orcamentario_id', g.item_id,
             'local', g.local, 'trecho_id', g.trecho_id, 'lado', g.lado, 'lado_rotulo', g.lado_rotulo,
             'faixas', coalesce(x.faixas, '[]'::jsonb), 'km_texto', coalesce(x.km_texto, g.estacas),
             'quantidade', g.qtd, 'unidade', g.unidade, 'executor', g.executor, 'lancamentos', g.n,
             'chuva', g.chuva, 'obs', g.obs, 'equipe_id', g.equipe_id, 'equipe_nome', g.equipe_nome,
             'programado', g.programado, 'texto_diario', nullif(btrim(sp.texto_diario), ''))
             order by g.frente_ordem nulls last, g.frente nulls last, g.servico, g.equipe_nome nulls first,
                      g.local nulls last, x.km_min nulls last, g.lado nulls first), '[]'::jsonb) as lista
      from grp g left join fxg x on x.gk = g.gk
      left join public.servico_parametro sp on sp.item_orcamentario_id = g.item_id
  ),
  clima as (
    select count(*) as n,
           count(*) filter (where chuva) as n_chuva,
           coalesce(bool_or(chuva and (hora is null or hora < 12)), false) as cm,
           coalesce(bool_or(chuva and (hora is null or hora between 12 and 17)), false) as ct,
           coalesce(bool_or(chuva and hora >= 18), false) as cn,
           coalesce(to_jsonb(array_agg(distinct frente) filter (where chuva and frente is not null)), '[]'::jsonb) as frentes,
           coalesce(to_jsonb(array_agg(distinct local) filter (where chuva and local is not null)), '[]'::jsonb) as locais
      from p
  ),
  eqp as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'descricao', case when v.id is null then oe.apelido
                               else coalesce(nullif(btrim(v.modelo), ''), initcap(v.tipo)) || ' (' || v.prefixo || ')' end,
             'apelido', oe.apelido, 'equipamento_id', oe.id, 'quantidade', 1, 'horas', null, 'lancamentos', x.n,
             'frentes', x.frentes)
             order by oe.apelido), '[]'::jsonb) as lista
      from (select equipamento_id, count(*) as n,
                   coalesce(to_jsonb(array_agg(distinct frente) filter (where frente is not null)), '[]'::jsonb) as frentes
              from p where equipamento_id is not null group by equipamento_id) x
      join public.obra_equipamento oe on oe.id = x.equipamento_id
      left join public.frota_veiculo v on v.id = oe.veiculo_id
  ),
  ft as (
    select f.id, f.storage_bucket, f.storage_key, f.mime, f.width, f.height, f.captured_at, f.lat, f.lng,
           coalesce(f.papel, 'producao') as papel, f.producao_id, f.demanda_item_id,
           to_char(f.captured_at at time zone 'America/Sao_Paulo', 'HH24:MI') as hora,
           case when f.papel = 'correcao' then concat_ws(' — ', di.elemento, di.acao)
                when f.papel = 'jornada' then concat_ws(' · ', 'Abertura de jornada', eqj.nome)
                else coalesce(fs.rotulo, pp.servico_nome, f.servico_nome) end as servico,
           coalesce(fr.nome, nullif(btrim(pp.frente), '')) as frente,
           coalesce(tp.nome, td.nome, di.local_texto) as local,
           case when pp.posicao_inicio_m is not null then
                  public.fn_diario_num_texto(least(kp.a, coalesce(kp.b, kp.a)))
                  || case when kp.b is not null and kp.b <> kp.a
                          then ' a ' || public.fn_diario_num_texto(greatest(kp.a, kp.b)) else '' end
                when di.id is not null then
                  coalesce(di.km_texto, public.fn_diario_num_texto(public.fn_posicao_para_km(di.posicao_inicio_m,
                    td.marcador_valor_inicial, td.unidade_espaco_padrao, td.unidade_custom_divisor_m, td.geometry_sentido)))
           end as km_texto,
           coalesce(tp.lado_rotulos ->> pp.lado, pp.lado, public.fn_lados_rotulo(di.lados, td.lado_rotulos), di.lado_texto)
             as lado_rotulo,
           coalesce(oe.apelido, eq.nome, eqj.nome) as executor,
           case when dm.id is not null then dt.nome || ' ' || dm.numero end as demanda,
           df.foto_id is not null as no_diario,
           df.legenda
      from public.acompanhamento_foto f
      left join public.acompanhamento_producao pp on pp.id = f.producao_id
      left join public.obra_frente fr on fr.id = pp.frente_id
      left join public.obra_frente_servico fs on fs.frente_id = pp.frente_id and fs.item_orcamentario_id = pp.item_orcamentario_id
      left join public.obra_trecho tp on tp.id = pp.trecho_id
      left join public.obra_equipamento oe on oe.id = pp.equipamento_id
      left join public.equipe eq on eq.id = pp.equipe_id
      left join public.demanda_item di on di.id = f.demanda_item_id
      left join public.demanda dm on dm.id = di.demanda_id
      left join public.obra_demanda_tipo dt on dt.id = dm.tipo_id
      left join public.obra_trecho td on td.id = di.trecho_id
      left join public.obra_diario_foto df on df.diario_id = v_dia.id and df.foto_id = f.id
      left join public.equipe_jornada jj on f.papel = 'jornada' and jj.obra_id = _obra_id and jj.foto_app_uuid = f.app_uuid
      left join public.equipe eqj on eqj.id = jj.equipe_id
      cross join lateral (
        select public.fn_posicao_para_km(pp.posicao_inicio_m, tp.marcador_valor_inicial, tp.unidade_espaco_padrao,
                                         tp.unidade_custom_divisor_m, tp.geometry_sentido) as a,
               public.fn_posicao_para_km(pp.posicao_fim_m, tp.marcador_valor_inicial, tp.unidade_espaco_padrao,
                                         tp.unidade_custom_divisor_m, tp.geometry_sentido) as b) kp
     where f.obra_id = _obra_id and f.excluida_em is null and f.papel is distinct from 'evidencia'
       and ((f.captured_at at time zone 'America/Sao_Paulo')::date = _data
            or pp.data = _data
            or (f.papel = 'correcao' and di.situacao = 'atendido'
                and (di.atendido_em at time zone 'America/Sao_Paulo')::date = _data))
       and (f.papel is distinct from 'jornada' or jj.id is not null)
     order by f.captured_at, f.id
     limit 500
  ),
  fts as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'foto_id', ft.id, 'storage_bucket', ft.storage_bucket, 'storage_key', ft.storage_key, 'mime', ft.mime,
             'width', ft.width, 'height', ft.height, 'captured_at', ft.captured_at, 'hora', ft.hora,
             'lat', ft.lat, 'lng', ft.lng, 'papel', ft.papel, 'producao_id', ft.producao_id,
             'demanda_item_id', ft.demanda_item_id, 'servico', ft.servico, 'frente', ft.frente, 'local', ft.local,
             'km_texto', ft.km_texto, 'lado_rotulo', ft.lado_rotulo, 'executor', ft.executor, 'demanda', ft.demanda,
             'legenda_sugerida', nullif(concat_ws(' · ',
                case when ft.papel = 'correcao' then concat_ws(': ', 'Correção ' || ft.demanda, nullif(ft.servico, ''))
                     else coalesce(ft.servico, ft.frente) end,
                ft.local || coalesce(' km ' || ft.km_texto, ''),
                ft.lado_rotulo), ''),
             'no_diario', ft.no_diario, 'legenda', ft.legenda)
             order by ft.captured_at, ft.id), '[]'::jsonb) as lista
      from ft
  )
  select jsonb_build_object(
           'obra', jsonb_build_object('id', v_obra.id, 'nome', v_obra.nome, 'codigo', v_obra.codigo,
                                      'modalidade', v_obra.modalidade),
           'data', _data,
           'dia_semana', extract(isodow from _data)::integer,
           'diario', case when v_dia.id is not null then jsonb_build_object(
                       'id', v_dia.id, 'situacao', v_dia.situacao, 'aprovado_em', v_dia.aprovado_em,
                       'fotos', (select count(*) from public.obra_diario_foto x where x.diario_id = v_dia.id)) end,
           'lancamentos', c.n,
           'clima', jsonb_build_object(
                      'manha', case when c.cm then 'chuva' when c.n > 0 then 'bom' end,
                      'tarde', case when c.ct then 'chuva' when c.n > 0 then 'bom' end,
                      'noite', case when c.cn then 'chuva' end),
           'chuva', jsonb_build_object('lancamentos', c.n_chuva, 'frentes', c.frentes, 'locais', c.locais),
           'chuva_mm', null,
           'expediente_inicio', left(v_ini::text, 5),
           'expediente_fim', left(v_fim::text, 5),
           'expediente_origem', v_exp_origem,
           'efetivo', v_efetivo,
           'efetivo_origem', v_ef_origem,
           'equipes', v_equipes,
           'administracao', v_adm,
           'equipes_da_obra', v_eq_obra,
           'programacao', v_prog,
           'equipamentos', case when v_comp then v_eqp_comp else (select lista from eqp) end,
           'atividades', (select lista from ativ),
           'demandas', public.fn_diario_demandas(_obra_id, _data),
           'fotos', (select lista from fts),
           'fotos_total', v_fotos_total,
           'avisos', v_avisos)
    into v_res
    from clima c;
  return v_res;
end
$function$;

revoke execute on function public.diario_montar(uuid, date) from public, anon;
grant execute on function public.diario_montar(uuid, date) to authenticated, service_role;
