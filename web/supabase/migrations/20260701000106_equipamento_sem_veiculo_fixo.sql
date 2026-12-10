-- 0106: equipamento da obra sem veículo fixo
--
-- O equipamento da obra ("TP 03") é uma vaga da equipe: o trator que ocupa a vaga pode entrar em manutenção e outro
-- assumir o mesmo TP. O veículo da frota passa a ser opcional; o app e o diário mostram o apelido quando não há
-- veículo. O lançamento continua apontando para o equipamento da obra, nunca para o veículo.
--
-- O organograma passa a ser montado só pela Parametrização (encarregado, equipe, tipo): a importação por planilha sai.

alter table public.obra_equipamento alter column veiculo_id drop not null;

comment on column public.obra_equipamento.veiculo_id is
  'Veículo da frota que ocupa a vaga, quando fixo. Nulo: a vaga (TP) não tem trator fixo.';

-- o veículo, quando informado, continua sendo da empresa da obra
create or replace function public.fn_obra_equipamento_antes()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  new.apelido := btrim(new.apelido);
  if new.veiculo_id is not null
     and (tg_op = 'INSERT' or new.veiculo_id is distinct from old.veiculo_id or new.obra_id is distinct from old.obra_id) then
    if not exists (select 1 from public.frota_veiculo v
                    where v.id = new.veiculo_id and v.empresa_id = public.obra_empresa(new.obra_id)) then
      raise exception 'Veículo de outra empresa';
    end if;
  end if;
  if new.equipe_id is not null
     and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id) then
    raise exception 'Equipe de outra obra';
  end if;
  new.updated_at := now();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION public.campo_catalogo(_obra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_modo text;
  v_carreteiro text;
  v_parte text;
  v_eqs uuid[];
  v_login text;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  v_login := case when v_eqs is null then null
                  when exists (select 1 from public.equipe q where q.obra_id = _obra_id and q.user_id = auth.uid()
                                  and q.ativo) then 'equipe'
                  else 'encarregado' end;
  select gravacao, gravacao_carreteiro, gravacao_parte_diaria into v_modo, v_carreteiro, v_parte
    from public.integracao_obra where obra_id = _obra_id;
  with sv as (
    select i.ordem, i.codigo as cod, coalesce(p.modo_medicao, 'quantidade') as modo_medicao,
           jsonb_build_object(
               'id', i.id, 'codigo', i.codigo, 'descricao', i.descricao,
               'unidade', coalesce(s.unidade, i.unidade_referencia),
               'modo_lancamento', coalesce(p.modo_lancamento, 'quantidade'),
               'controla_material', coalesce(p.controla_material, false),
               'material', case when p.controla_material then jsonb_build_object(
                             'id', r.id, 'nome', r.nome, 'unidade', coalesce(p.material_unidade, r.unidade)) end,
               'material_obrigatorio', coalesce(p.material_obrigatorio, true),
               'habilita_obs', coalesce(p.habilita_obs, true),
               'exige_local', coalesce(p.exige_local, false),
               'medicao_viagem', coalesce(p.medicao_viagem, 'volume')) as base,
           jsonb_build_object(
               'modo_medicao', p.modo_medicao, 'medida_fator', p.medida_fator,
               'pede_lado', p.pede_lado, 'pede_faixa', p.pede_faixa,
               'pede_chuva', p.pede_chuva, 'pede_gps', p.pede_gps) as medida
      from public.item_orcamentario i
      join public.servico s on s.id = i.servico_id
      left join public.servico_parametro p on p.item_orcamentario_id = i.id
      left join public.recurso r on r.id = p.material_recurso_id
     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
       and (v_modo is null
            or coalesce(p.modo_lancamento, 'quantidade') = 'viagens'
            or (v_modo <> 'desligada' and exists (
                  select 1 from public.integracao_de_para d
                   where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id and not d.ignorado)))
  )
  select jsonb_build_object(
    'obra', (select jsonb_build_object('id', o.id, 'codigo', o.codigo, 'nome', o.nome, 'empresa_id', o.empresa_id,
                                      'modalidade', o.modalidade,
                                      'aponta_encarregado', o.aponta_encarregado,
                                      'producao_externa', case when v_modo is not null then 'siga' end,
                                      'gravacao_externa', v_modo,
                                      'carreteiro_externo', v_carreteiro,
                                      'parte_diaria_externa', v_parte,
                                      'organograma', exists (
                                         select 1 from public.equipe q
                                          where q.obra_id = o.id and q.ativo and q.frente_id is not null))
               from public.obras o where o.id = _obra_id),
    'servicos', coalesce((
      select jsonb_agg(sv.base order by sv.ordem, sv.cod) from sv where sv.modo_medicao = 'quantidade'), '[]'::jsonb),
    'servicos_medida', coalesce((
      select jsonb_agg(sv.base || sv.medida order by sv.ordem, sv.cod) from sv where sv.modo_medicao <> 'quantidade'),
      '[]'::jsonb),
    'frentes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nome', f.nome,
               'contrato', case when c.id is not null then
                             jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome) end,
               'layout', f.layout, 'executor', f.executor,
               'servicos', coalesce((
                 select jsonb_agg(fs.item_orcamentario_id order by fs.ordem, fs.item_orcamentario_id)
                   from public.obra_frente_servico fs where fs.frente_id = f.id), '[]'::jsonb),
               'rotulos', coalesce((
                 select jsonb_object_agg(fs.item_orcamentario_id, fs.rotulo)
                   from public.obra_frente_servico fs where fs.frente_id = f.id and fs.rotulo is not null),
                 '{}'::jsonb))
             order by f.ordem, f.nome)
        from public.obra_frente f
        left join public.obra_contrato c on c.id = f.contrato_id
       where f.obra_id = _obra_id and f.ativa
         and (v_eqs is null
              or f.id in (select q.frente_id from public.equipe q where q.id = any(v_eqs))
              or not exists (select 1 from public.equipe q where q.id = any(v_eqs) and q.frente_id is not null))),
      '[]'::jsonb),
    'equipamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'apelido', e.apelido, 'prefixo', fv.prefixo, 'tipo', fv.tipo, 'modelo', fv.modelo,
               'equipe_id', e.equipe_id)
             order by e.apelido)
        from public.obra_equipamento e
        left join public.frota_veiculo fv on fv.id = e.veiculo_id
       where e.obra_id = _obra_id and e.ativo and (v_eqs is null or e.equipe_id = any(v_eqs))), '[]'::jsonb),
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nome', e.nome, 'encarregado_id', e.encarregado_id,
               'frente_id', e.frente_id, 'base', e.base,
               'contrato', case when c.id is not null then
                             jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome) end,
               'fiscais', coalesce((
                 select jsonb_agg(jsonb_build_object('nome', fi.nome, 'equipamento_id', fi.equipamento_id)
                                  order by fi.ordem, fi.nome)
                   from public.equipe_fiscal fi where fi.equipe_id = e.id), '[]'::jsonb),
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'equipe' and d.interno_id = e.id))
             order by e.ordem, e.nome)
        from public.equipe e
        left join public.obra_contrato c on c.id = e.contrato_id
       where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false)
         and (v_eqs is null or e.id = any(v_eqs))), '[]'::jsonb),
    'encarregados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', en.id, 'nome', en.nome, 'apelido', en.apelido,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'encarregado' and d.interno_id = en.id))
             order by en.nome)
        from public.encarregado en
       where en.obra_id = _obra_id and en.ativo
         and (v_eqs is null or en.id in (select q.encarregado_id from public.equipe q where q.id = any(v_eqs)))),
      '[]'::jsonb),
    'locais', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'tipo', t.tipo, 'ordem', t.ordem,
               'comprimento_m', t.comprimento_m, 'geometry_comprimento_m', t.geometry_comprimento_m,
               'unidade_espaco_padrao', t.unidade_espaco_padrao, 'unidade_custom_label', t.unidade_custom_label,
               'unidade_custom_divisor_m', t.unidade_custom_divisor_m,
               'marcador_valor_inicial', t.marcador_valor_inicial, 'geometry_sentido', t.geometry_sentido,
               'lado_rotulos', t.lado_rotulos,
               'eixo_versao', public.fn_eixo_versao(t.id),
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'local' and d.interno_id = t.id))
             order by t.tipo, t.ordem, t.nome)
        from public.obra_trecho t where t.obra_id = _obra_id), '[]'::jsonb),
    'veiculos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'prefixo', v.prefixo, 'placa', v.placa, 'tipo', v.tipo, 'modelo', v.modelo,
               'proprietario', v.proprietario, 'capacidade_m3', v.capacidade_m3, 'capacidade_t', v.capacidade_t)
             order by v.prefixo)
        from public.veiculos_da_obra(_obra_id) v), '[]'::jsonb),
    'origens_destinos', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome, 'tipo', l.tipo, 'trecho_id', l.trecho_id,
                                       'estaca_acesso_m', l.estaca_acesso_m, 'distancia_acesso_km', l.distancia_acesso_km)
             order by l.nome)
        from public.transporte_local l where l.obra_id = _obra_id and l.ativo), '[]'::jsonb),
    'rotas', coalesce((
      select jsonb_agg(jsonb_build_object('origem_id', r.origem_id, 'destino_id', r.destino_id, 'dmt_km', r.dmt_km))
        from public.transporte_rota r where r.obra_id = _obra_id), '[]'::jsonb),
    'login', jsonb_build_object('tipo', v_login, 'equipes', to_jsonb(v_eqs))
  ) into v;
  return v || jsonb_build_object('versao', md5(v::text));
end $function$;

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

  -- efetivo e expediente: os do último diário; sem ele, as equipes do dia e o calendário padrão
  select d.data, d.efetivo into v_ult
    from public.obra_diario d
   where d.obra_id = _obra_id and d.data < _data and jsonb_array_length(d.efetivo) > 0
   order by d.data desc limit 1;
  if v_ult.data is not null then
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
              and (di.atendido_em at time zone 'America/Sao_Paulo')::date = _data));
  if v_fotos_total > 500 then
    v_avisos := v_avisos || jsonb_build_array(format('O dia tem %s fotos: vieram as 500 primeiras', v_fotos_total));
  end if;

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
           nullif(btrim(p.obs), '') as obs,
           public.fn_diario_hora_local(coalesce(p.gps -> 'inicio' ->> 'em', p.gps -> 'fim' ->> 'em')) as hora,
           md5(concat_ws('|', coalesce(f.nome, nullif(btrim(p.frente), ''), '-'), coalesce(fs.rotulo, p.servico_nome, '-'),
                         coalesce(p.trecho_id::text, '-'), coalesce(p.lado, '-'), coalesce(p.unidade, '-'))) as gk
      from public.acompanhamento_producao p
      left join public.obra_frente f on f.id = p.frente_id
      left join public.obra_frente_servico fs on fs.frente_id = p.frente_id and fs.item_orcamentario_id = p.item_orcamentario_id
      left join public.obra_trecho t on t.id = p.trecho_id
      left join public.obra_equipamento oe on oe.id = p.equipamento_id
      left join public.equipe e on e.id = p.equipe_id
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
             'chuva', g.chuva, 'obs', g.obs)
             order by g.frente_ordem nulls last, g.frente nulls last, g.servico, g.local nulls last, x.km_min nulls last,
                      g.lado nulls first), '[]'::jsonb) as lista
      from grp g left join fxg x on x.gk = g.gk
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
           coalesce(tp.lado_rotulos ->> pp.lado, pp.lado, td.lado_rotulos ->> di.lado, di.lado_texto, di.lado) as lado_rotulo,
           coalesce(oe.apelido, eq.nome) as executor,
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
           'equipamentos', (select lista from eqp),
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

-- ── a importação do organograma por planilha sai ──────────────────────────────────────────────────────────────
drop function if exists public.conserva_organograma_importar(uuid, jsonb);
