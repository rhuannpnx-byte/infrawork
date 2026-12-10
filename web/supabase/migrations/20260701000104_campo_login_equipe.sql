-- 0104: o app de campo da obra de conserva distribui o trabalho pelo organograma
--
--   1. fn_login_equipes: o login da equipe vê só a equipe; o do encarregado, as equipes dele; os demais, tudo
--   2. o login ganha acesso à obra no app (só o apontador, quando ainda não tinha)
--   3. catálogo: equipes, encarregados, equipamentos e tipos do login; a equipe leva tipo, contrato, base e fiscais
--   4. demandas e programação do app: só as das equipes do login
--   5. gravação: o login lança e atende só pelas equipes dele (a equipe única entra sozinha)

-- ── 1. as equipes do login ──────────────────────────────────────────────────────────────────────────────────

create or replace function public.fn_login_equipes(_obra_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null then null
    when exists (select 1 from public.equipe q where q.obra_id = _obra_id and q.ativo and q.user_id = auth.uid())
      then (select array_agg(q.id) from public.equipe q
             where q.obra_id = _obra_id and q.ativo and q.user_id = auth.uid())
    when exists (select 1 from public.encarregado en where en.obra_id = _obra_id and en.ativo and en.user_id = auth.uid())
      then coalesce((select array_agg(q.id order by q.ordem, q.nome)
                       from public.equipe q
                       join public.encarregado en on en.id = q.encarregado_id
                      where q.obra_id = _obra_id and q.ativo and en.ativo and en.user_id = auth.uid()),
                    '{}'::uuid[])
  end
$$;

comment on function public.fn_login_equipes(uuid) is
  'Equipes que o usuário da sessão atende no app: a da equipe cujo login é ele, ou as do encarregado cujo login é ele; '
  'null quando ele não é login de equipe nem de encarregado (vê tudo).';

revoke execute on function public.fn_login_equipes(uuid) from public, anon, authenticated;

-- ── 2. o login ganha acesso à obra ──────────────────────────────────────────────────────────────────────────

create or replace function public.fn_login_garante_acesso(_obra_id uuid, _user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles p where p.id = _user_id and p.role = 'apontador')
     and not exists (select 1 from public.obra_permissoes op where op.obra_id = _obra_id and op.user_id = _user_id) then
    insert into public.obra_permissoes (obra_id, user_id, concedido_por) values (_obra_id, _user_id, auth.uid());
  end if;
end
$$;

revoke execute on function public.fn_login_garante_acesso(uuid, uuid) from public, anon, authenticated;

create or replace function public.fn_equipe_organograma()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.frente_id is not null
     and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_frente f where f.id = new.frente_id and f.obra_id = new.obra_id) then
    raise exception 'O tipo de equipe é de outra obra';
  end if;
  if new.contrato_id is not null
     and (tg_op = 'INSERT' or new.contrato_id is distinct from old.contrato_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_contrato c where c.id = new.contrato_id and c.obra_id = new.obra_id) then
    raise exception 'O contrato é de outra obra';
  end if;
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    perform public.fn_login_da_obra(new.obra_id, new.user_id, 'equipe', new.id);
    perform public.fn_login_garante_acesso(new.obra_id, new.user_id);
  end if;
  new.base := nullif(btrim(new.base), '');
  return new;
end
$$;

create or replace function public.fn_encarregado_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) then
    perform public.fn_login_da_obra(new.obra_id, new.user_id, 'encarregado', new.id);
    perform public.fn_login_garante_acesso(new.obra_id, new.user_id);
  end if;
  return new;
end
$$;

-- ── 3 e 4. catálogo, demandas e programação do app ──────────────────────────────────────────────────────────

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
        join public.frota_veiculo fv on fv.id = e.veiculo_id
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

CREATE OR REPLACE FUNCTION public.campo_demandas(_obra_id uuid, _versao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_versao text;
  v_eqs uuid[];
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  with it as (
    select i.*, d.numero, d.tipo_id, d.descricao as demanda_descricao, d.origem, d.recebida_em,
           dt.nome as tipo_nome,
           coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo_efetivo
      from public.demanda_item i
      join public.demanda d on d.id = i.demanda_id
      join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     where i.obra_id = _obra_id
       and (i.situacao in ('aberto', 'em_atendimento') or i.atendido_em >= now() - interval '7 days')
       and (v_eqs is null or i.equipe_id = any(v_eqs))
  )
  select jsonb_build_object(
    'tipos', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'descricao', t.descricao,
                                          'prazo_horas', t.prazo_horas) order by t.ordem, t.nome)
        from public.obra_demanda_tipo t where t.obra_id = _obra_id and t.ativo), '[]'::jsonb),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', it.id, 'demanda_id', it.demanda_id, 'tipo_id', it.tipo_id, 'tipo', it.tipo_nome,
               'numero', it.numero, 'demanda_descricao', it.demanda_descricao, 'origem', it.origem,
               'recebida_em', it.recebida_em, 'prazo_em', it.prazo_efetivo, 'ordem', it.ordem, 'grupo', it.grupo,
               'equipe_id', it.equipe_id, 'equipe_nome', e.nome, 'frente_id', it.frente_id, 'frente_nome', fr.nome,
               'trecho_id', it.trecho_id, 'trecho_nome', t.nome, 'lado', it.lado,
               'lado_rotulo', t.lado_rotulos ->> it.lado, 'posicao_inicio_m', it.posicao_inicio_m,
               'posicao_fim_m', it.posicao_fim_m, 'local_texto', it.local_texto, 'lado_texto', it.lado_texto,
               'km_texto', it.km_texto, 'elemento', it.elemento, 'acao', it.acao, 'detalhe', it.detalhe,
               'extras', it.extras, 'situacao', it.situacao, 'atendido_em', it.atendido_em,
               'atendido_por', it.atendido_por, 'atendido_por_nome', pr.nome, 'obs_atendimento', it.obs_atendimento,
               'app_uuid', it.app_uuid,
               'evidencias', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ft.id, 'storage_key', ft.storage_key, 'mime', ft.mime,
                                                     'width', ft.width, 'height', ft.height, 'size_bytes', ft.size_bytes)
                                  order by ft.created_at, ft.id)
                   from public.acompanhamento_foto ft
                  where ft.demanda_item_id = it.id and ft.papel = 'evidencia' and ft.excluida_em is null), '[]'::jsonb),
               'correcoes', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ft.id, 'storage_key', ft.storage_key, 'app_uuid', ft.app_uuid,
                                                     'captured_at', ft.captured_at, 'enviado_por', ft.enviado_por)
                                  order by ft.created_at, ft.id)
                   from public.acompanhamento_foto ft
                  where ft.demanda_item_id = it.id and ft.papel = 'correcao' and ft.excluida_em is null), '[]'::jsonb),
               'producoes', coalesce((
                 select jsonb_agg(jsonb_build_object('id', ap.id, 'app_uuid', ap.app_uuid, 'data', ap.data,
                                                     'servico_nome', ap.servico_nome, 'quantidade', ap.quantidade,
                                                     'unidade', ap.unidade)
                                  order by ap.data, ap.id)
                   from public.acompanhamento_producao ap where ap.demanda_item_id = it.id), '[]'::jsonb))
             order by it.prazo_efetivo nulls last, it.numero, it.ordem, it.id)
        from it
        left join public.equipe e on e.id = it.equipe_id
        left join public.obra_frente fr on fr.id = it.frente_id
        left join public.obra_trecho t on t.id = it.trecho_id
        left join public.profiles pr on pr.id = it.atendido_por), '[]'::jsonb)
  ) into v;
  v_versao := md5(v::text);
  if _versao is not null and _versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'sem_mudanca', true);
  end if;
  return v || jsonb_build_object('versao', v_versao, 'sem_mudanca', false, 'gerado_em', now());
end
$function$;

CREATE OR REPLACE FUNCTION public.campo_programacao(_obra_id uuid, _versao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_versao text;
  v_seg date := (date_trunc('week', (now() at time zone 'America/Sao_Paulo')))::date;
  v_eqs uuid[];
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  select jsonb_build_object('semanas', coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'inicio', s.inicio, 'fim', s.inicio + 6, 'atual', s.inicio = v_seg, 'situacao', s.situacao,
           'enviada_em', s.enviada_em, 'obs', s.obs,
           'itens', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', x.id, 'ordem', x.ordem, 'frente_id', x.frente_id, 'frente_nome', x.frente_nome,
                      'frente_layout', x.frente_layout,
                      'executor', case when x.equipamento_id is not null then 'equipamento'
                                       when x.equipe_id is not null then 'equipe' end,
                      'equipamento_id', x.equipamento_id, 'equipamento_apelido', x.equipamento_apelido,
                      'equipe_id', x.equipe_id, 'equipe_nome', x.equipe_nome,
                      'trecho_id', x.trecho_id, 'trecho_nome', x.trecho_nome, 'trecho_unidade', x.trecho_unidade,
                      'lados', x.lados_rotulos, 'lados_texto', x.lados_texto,
                      'posicao_inicio_m', x.posicao_inicio_m, 'posicao_fim_m', x.posicao_fim_m,
                      'km_inicial', x.km_inicial, 'km_final', x.km_final, 'dias', to_jsonb(x.dias), 'area', x.area,
                      'interdicao', x.interdicao, 'obs', x.obs,
                      'demanda', case when x.demanda_item_id is not null then jsonb_build_object(
                                   'item_id', x.demanda_item_id, 'tipo', x.demanda_tipo, 'numero', x.demanda_numero,
                                   'situacao', x.demanda_situacao) end,
                      'executado', jsonb_build_object(
                                   'medida', x.medida, 'extensao_programada_m', x.extensao_programada_m,
                                   'extensao_executada_m', x.extensao_executada_m,
                                   'percentual', x.percentual_executado, 'lancamentos', x.lancamentos,
                                   'ultimo_lancamento', x.ultimo_lancamento))
                    order by x.frente_ordem, x.frente_nome, x.ordem, x.id)
               from public.vw_programacao_item_execucao x
              where x.semana_id = s.id
                and (v_eqs is null or x.equipe_id = any(v_eqs)
                     or x.equipamento_id in (select e.id from public.obra_equipamento e
                                              where e.equipe_id = any(v_eqs)))), '[]'::jsonb))
         order by s.inicio), '[]'::jsonb))
    into v
    from public.programacao_semana s
   where s.obra_id = _obra_id and s.inicio in (v_seg, v_seg + 7);
  v_versao := md5(v::text);
  if _versao is not null and _versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'sem_mudanca', true);
  end if;
  return v || jsonb_build_object('versao', v_versao, 'sem_mudanca', false, 'gerado_em', now());
end
$function$;

-- ── 5. gravação pelo login ─────────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.campo_sync_demanda(_registros jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r jsonb;
  v_uuid uuid;
  v_item uuid;
  v record;
  v_sit text;
  v_prod uuid;
  v_prod_rec record;
  v_proprio boolean;
  aceitos jsonb := '[]'::jsonb;
  rejeitados jsonb := '[]'::jsonb;
  v_msg text;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if jsonb_typeof(_registros) is distinct from 'array' or jsonb_array_length(_registros) > 200 then
    raise exception 'Envie de 1 a 200 registros';
  end if;
  v_proprio := (public.nivel_modulo('acompanhamento') <> 'editar');
  for r in select * from jsonb_array_elements(_registros) loop
    begin
      v_uuid := nullif(r->>'app_uuid', '')::uuid;
      v_item := nullif(r->>'item_id', '')::uuid;
      if v_uuid is null or v_item is null then raise exception 'app_uuid e item_id são obrigatórios'; end if;
      select i.id, i.obra_id, i.situacao, i.atendido_por, i.app_uuid, i.equipe_id into v
        from public.demanda_item i where i.id = v_item;
      if v.id is null then raise exception 'Item de demanda não encontrado'; end if;
      if nullif(r->>'obra_id', '') is not null and (r->>'obra_id')::uuid <> v.obra_id then
        raise exception 'Item de outra obra';
      end if;
      perform public.campo_assert(v.obra_id);
      if public.fn_login_equipes(v.obra_id) is not null
         and (v.equipe_id is null or not (v.equipe_id = any(public.fn_login_equipes(v.obra_id)))) then
        raise exception 'O item de demanda é de outra equipe';
      end if;
      if v.app_uuid is not distinct from v_uuid
         or exists (select 1 from public.demanda_item_registro g where g.app_uuid = v_uuid) then
        -- reenvio de um registro já aplicado (o último ou um anterior)
        aceitos := aceitos || to_jsonb(v_uuid::text);
        continue;
      end if;
      v_sit := coalesce(nullif(btrim(r->>'situacao'), ''), 'atendido');
      if v_sit not in ('aberto', 'em_atendimento', 'atendido') then
        raise exception 'Situação inválida pelo app: % (use atendido, em_atendimento ou aberto)', v_sit;
      end if;
      if v.situacao = 'cancelado' then raise exception 'O item foi cancelado pelo escritório'; end if;
      if v.situacao = 'atendido' and v_sit <> 'atendido' and v_proprio and v.atendido_por is distinct from auth.uid() then
        raise exception 'Item atendido por outro usuário';
      end if;

      v_prod := nullif(r->>'producao_id', '')::uuid;
      if v_prod is null and nullif(r->>'producao_app_uuid', '') is not null then
        select id into v_prod from public.acompanhamento_producao
         where app_uuid = (r->>'producao_app_uuid')::uuid and obra_id = v.obra_id;
        if v_prod is null then
          raise exception 'O lançamento ligado ainda não chegou: envie a produção antes';
        end if;
      end if;
      if v_prod is not null then
        select p.id, p.obra_id, p.criado_por, p.demanda_item_id into v_prod_rec
          from public.acompanhamento_producao p where p.id = v_prod;
        if v_prod_rec.id is null or v_prod_rec.obra_id <> v.obra_id then raise exception 'Lançamento de outra obra'; end if;
        if v_proprio and v_prod_rec.criado_por is distinct from auth.uid() then
          raise exception 'Lançamento de outro usuário';
        end if;
        if v_prod_rec.demanda_item_id is not null and v_prod_rec.demanda_item_id <> v_item then
          raise exception 'O lançamento já atende outro item de demanda';
        end if;
        if v_prod_rec.demanda_item_id is null then
          update public.acompanhamento_producao set demanda_item_id = v_item where id = v_prod;
        end if;
      end if;

      update public.demanda_item set
        situacao = v_sit,
        atendido_em = case when v_sit = 'atendido' and situacao <> 'atendido'
                           then least(coalesce(nullif(r->>'atendido_em', '')::timestamptz, now()), now()) else atendido_em end,
        atendido_por = case when v_sit <> 'aberto' and situacao <> v_sit then auth.uid() else atendido_por end,
        obs_atendimento = case when r ? 'obs' then r->>'obs' else obs_atendimento end,
        app_uuid = v_uuid
       where id = v_item;
      insert into public.demanda_item_registro (app_uuid, item_id) values (v_uuid, v_item) on conflict (app_uuid) do nothing;
      aceitos := aceitos || to_jsonb(v_uuid::text);
    exception when others then
      get stacked diagnostics v_msg = message_text;
      rejeitados := rejeitados || jsonb_build_object('app_uuid', r->>'app_uuid', 'motivo', v_msg);
    end;
  end loop;
  return jsonb_build_object('aceitos', aceitos, 'rejeitados', rejeitados);
end
$function$;

-- Antes das demais regras (o nome ordena os gatilhos): o login de uma equipe só lança por ela.
create or replace function public.fn_acomp_prod_login_antes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_eqs uuid[];
begin
  if new.origem in ('siga', 'viagens') or coalesce(current_setting('infrawork.siga_sync', true), '') = '1' then
    return new;
  end if;
  if new.equipe_id is null and new.equipamento_id is null then
    v_eqs := public.fn_login_equipes(new.obra_id);
    if v_eqs is not null and cardinality(v_eqs) = 1 then
      new.equipe_id := v_eqs[1];
    end if;
  end if;
  return new;
end
$$;

revoke execute on function public.fn_acomp_prod_login_antes() from public, anon, authenticated;

drop trigger if exists trg_a0_login_equipe on public.acompanhamento_producao;
create trigger trg_a0_login_equipe
  before insert on public.acompanhamento_producao
  for each row execute function public.fn_acomp_prod_login_antes();

-- Depois da equipe que vem do equipamento: confere que é uma equipe do login.
create or replace function public.fn_acomp_prod_login_confere()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_eqs uuid[];
begin
  if new.origem in ('siga', 'viagens') or coalesce(current_setting('infrawork.siga_sync', true), '') = '1' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.equipe_id is not distinct from old.equipe_id
     and new.equipamento_id is not distinct from old.equipamento_id then
    return new;
  end if;
  v_eqs := public.fn_login_equipes(new.obra_id);
  if v_eqs is null then
    return new;
  end if;
  if new.equipe_id is null then
    raise exception 'Informe a equipe do lançamento';
  end if;
  if not (new.equipe_id = any(v_eqs)) then
    raise exception 'A equipe do lançamento não é das suas equipes nesta obra';
  end if;
  return new;
end
$$;

revoke execute on function public.fn_acomp_prod_login_confere() from public, anon, authenticated;

drop trigger if exists trg_acomp_prod_login_equipe on public.acompanhamento_producao;
create trigger trg_acomp_prod_login_equipe
  before insert or update on public.acompanhamento_producao
  for each row execute function public.fn_acomp_prod_login_confere();
