-- 0113 · App de campo: as demandas a fazer.
--
-- Na obra montada pelo organograma, o item de demanda é uma tarefa da equipe: o app mostra só o que falta fazer, e o
-- que foi concluído sai da lista (fica o contador "Enviados hoje" no aparelho). `campo_demandas` passa a devolver,
-- nessas obras, só os itens abertos ou em atendimento; nas outras, continua devolvendo também os atendidos e
-- cancelados dos últimos 7 dias.
--
-- Cada lançamento ligado ao item passa a levar o lado: o item que pede o serviço nos dois lados da pista é um só, e o
-- app mostra o lado que ainda falta lançar.
--
-- Só troca a função (mesma assinatura, mesmas permissões: `campo_assert` confere a obra no começo).

create or replace function public.campo_demandas(_obra_id uuid, _versao text default null)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v jsonb;
  v_versao text;
  v_eqs uuid[];
  v_org boolean;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes(_obra_id);
  v_org := public.fn_obra_tem_organograma(_obra_id);
  with it as (
    select i.*, d.numero, d.tipo_id, d.descricao as demanda_descricao, d.origem, d.recebida_em,
           dt.nome as tipo_nome,
           coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo_efetivo
      from public.demanda_item i
      join public.demanda d on d.id = i.demanda_id
      join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     where i.obra_id = _obra_id
       -- no organograma o app mostra só o que falta fazer: o item atendido ou cancelado sai da lista da equipe
       and (i.situacao in ('aberto', 'em_atendimento')
            or (not v_org and i.atendido_em >= now() - interval '7 days'))
       and (v_eqs is null or i.equipe_id = any(v_eqs))
       -- no organograma, o item sem equipe ainda não foi distribuído: não aparece no app
       and (i.equipe_id is not null or not v_org)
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
               'lado_rotulo', public.fn_lados_rotulo(it.lados, t.lado_rotulos), 'lados', to_jsonb(it.lados),
               'item_orcamentario_id', it.item_orcamentario_id, 'servico_nome', io.descricao,
               'posicao_inicio_m', it.posicao_inicio_m,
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
                                                     'unidade', ap.unidade, 'lado', ap.lado)
                                  order by ap.data, ap.id)
                   from public.acompanhamento_producao ap where ap.demanda_item_id = it.id), '[]'::jsonb))
             order by it.prazo_efetivo nulls last, it.numero, it.ordem, it.id)
        from it
        left join public.equipe e on e.id = it.equipe_id
        left join public.obra_frente fr on fr.id = it.frente_id
        left join public.obra_trecho t on t.id = it.trecho_id
        left join public.profiles pr on pr.id = it.atendido_por
        left join public.item_orcamentario io on io.id = it.item_orcamentario_id), '[]'::jsonb)
  ) into v;
  v_versao := md5(v::text);
  if _versao is not null and _versao = v_versao then
    return jsonb_build_object('versao', v_versao, 'sem_mudanca', true);
  end if;
  return v || jsonb_build_object('versao', v_versao, 'sem_mudanca', false, 'gerado_em', now());
end
$function$;
