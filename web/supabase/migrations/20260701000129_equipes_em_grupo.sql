-- Equipes em grupo (capacidade `equipes_em_grupo`, por empresa).
--
-- Na conserva, um grupo de tratores (a "Roçada mecanizada 01") pode trabalhar junto ou cada trator por conta, a
-- critério do encarregado. Cada trator tem a sua equipe e o seu login (TP 01, TP 02…) e a equipe dele "faz parte do
-- grupo" (`equipe.grupo_id`):
--   - o que o escritório programa ou distribui para o grupo (trecho da programação, item de demanda) aparece também
--     no app de cada equipe do grupo, que inicia, lança, fotografa e conclui por ela mesma;
--   - o que cada uma lança no trecho do grupo soma no avanço do trecho;
--   - a conta do grupo continua lançando direto no grupo, com o trator de qualquer equipe dele.
-- A jornada, as tarefas em andamento e os lançamentos continuam de cada equipe. Um nível só: o grupo não faz parte de
-- outro grupo, e a equipe que é grupo de outras não entra em grupo.
--
-- Sem a capacidade a equipe não ganha grupo e nada muda.

-- ── 1. a equipe ganha o grupo ──────────────────────────────────────────────────────────────────────────────────

alter table public.equipe add column if not exists grupo_id uuid references public.equipe (id) on delete set null;

comment on column public.equipe.grupo_id is
  'A equipe faz parte deste grupo (capacidade equipes_em_grupo): o trabalho programado ou distribuído para o grupo '
  'aparece também no app dela, e o que ela lança no trecho do grupo soma no avanço dele.';

create index if not exists idx_equipe_grupo on public.equipe (grupo_id) where grupo_id is not null;

create or replace function public.fn_equipe_grupo_confere()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_g record;
begin
  if new.grupo_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.grupo_id is not distinct from old.grupo_id then return new; end if;
  if not public.empresa_tem((select o.empresa_id from public.obras o where o.id = new.obra_id), 'equipes_em_grupo', false) then
    raise exception 'A empresa não usa equipes em grupo';
  end if;
  if new.grupo_id = new.id then raise exception 'A equipe não pode ser o grupo dela mesma'; end if;
  select q.obra_id, q.nome, q.grupo_id into v_g from public.equipe q where q.id = new.grupo_id;
  if v_g.obra_id is distinct from new.obra_id then raise exception 'O grupo escolhido é de outra obra'; end if;
  if v_g.grupo_id is not null then
    raise exception 'A equipe "%" já faz parte de outro grupo: escolha o grupo dela', v_g.nome;
  end if;
  if exists (select 1 from public.equipe q where q.grupo_id = new.id) then
    raise exception 'A equipe "%" é o grupo de outras equipes: ela não entra em outro grupo', new.nome;
  end if;
  return new;
end
$$;

revoke execute on function public.fn_equipe_grupo_confere() from public, anon, authenticated;

drop trigger if exists trg_equipe_grupo_confere on public.equipe;
create trigger trg_equipe_grupo_confere
  before insert or update of grupo_id on public.equipe
  for each row execute function public.fn_equipe_grupo_confere();

-- ── 2. o que o login vê: as equipes dele e os grupos delas ─────────────────────────────────────────────────────

create or replace function public.fn_login_equipes_ver(_obra_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case when s.v is null then null
              else s.v || coalesce((select array_agg(distinct q.grupo_id) from public.equipe q
                                     where q.id = any (s.v) and q.grupo_id is not null
                                       and not (q.grupo_id = any (s.v))), '{}'::uuid[]) end
    from (select public.fn_login_equipes(_obra_id) as v) s
$$;

comment on function public.fn_login_equipes_ver(uuid) is
  'O trabalho que o usuário da sessão vê no app: o das equipes dele (fn_login_equipes) e o dos grupos de que elas '
  'fazem parte; null quando ele vê tudo. Lançar, abrir a jornada e iniciar a tarefa continuam por fn_login_equipes.';

revoke execute on function public.fn_login_equipes_ver(uuid) from public, anon, authenticated;

-- ── 3. (as funções abaixo trocam fn_login_equipes por fn_login_equipes_ver só onde o app lê ou atende o item) ───

-- ── 4. o app: o TP vê e atende o que é do grupo ──────────────────────────────────────────────────────────────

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
  v_org boolean;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes_ver(_obra_id);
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
               -- a posição na fila da equipe (Rotinas › Fila das equipes); sem ela, o app ordena pelo prazo
               'prioridade', (select p.posicao from public.equipe_tarefa_prioridade p
                               where p.demanda_item_id = it.id and p.equipe_id = it.equipe_id),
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
                                                     'unidade', ap.unidade, 'lado', ap.lado,
                                                     -- o trator: no grupo, mostra qual TP lançou
                                                     'equipamento', (select oe.apelido from public.obra_equipamento oe
                                                                      where oe.id = ap.equipamento_id))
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
  v_org boolean;
begin
  perform public.campo_assert(_obra_id);
  v_eqs := public.fn_login_equipes_ver(_obra_id);
  -- na obra montada pelo organograma o trecho concluído (pela equipe, ou a 100%) sai do app
  v_org := public.fn_obra_tem_organograma(_obra_id);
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
                      'servico', case when x.item_orcamentario_id is not null then jsonb_build_object(
                                   'id', x.item_orcamentario_id, 'nome', x.servico_nome, 'unidade', x.servico_unidade) end,
                      'quantidade_prevista', x.quantidade_prevista, 'quantidade_executada', x.quantidade_executada,
                      'avanco_percentual', x.avanco_percentual, 'concluido', x.concluido, 'fotos', x.fotos,
                      -- a posição na fila da equipe (Rotinas › Fila das equipes)
                      'prioridade', (select p.posicao from public.equipe_tarefa_prioridade p
                                      where p.programacao_item_id = x.id and p.equipe_id = x.equipe_id),
                      -- os lançamentos que a equipe ligou ao trecho pelo app (a lista do passo 1 da tarefa)
                      'producoes', coalesce((
                        select jsonb_agg(jsonb_build_object('id', ap.id, 'app_uuid', ap.app_uuid, 'data', ap.data,
                                                            'servico_nome', ap.servico_nome, 'quantidade', ap.quantidade,
                                                            'unidade', ap.unidade, 'lado', ap.lado,
                                                            -- o trator: no grupo, mostra qual TP lançou
                                                            'equipamento', (select oe.apelido from public.obra_equipamento oe
                                                                             where oe.id = ap.equipamento_id))
                                         order by ap.data, ap.id)
                          from public.acompanhamento_producao ap where ap.programacao_item_id = x.id), '[]'::jsonb),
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
                and not (v_org and x.concluido)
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

CREATE OR REPLACE FUNCTION public.campo_sync_programacao(_registros jsonb)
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
  v_eqs uuid[];
  aceitos jsonb := '[]'::jsonb;
  rejeitados jsonb := '[]'::jsonb;
  v_msg text;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if jsonb_typeof(_registros) is distinct from 'array' or jsonb_array_length(_registros) > 200 then
    raise exception 'Envie de 1 a 200 registros';
  end if;
  for r in select * from jsonb_array_elements(_registros) loop
    begin
      v_uuid := nullif(r->>'app_uuid', '')::uuid;
      v_item := nullif(r->>'item_id', '')::uuid;
      if v_uuid is null or v_item is null then raise exception 'app_uuid e item_id são obrigatórios'; end if;
      if coalesce(nullif(r->>'tipo', ''), 'concluir') <> 'concluir' then
        raise exception 'Tipo de registro desconhecido: %', r->>'tipo';
      end if;
      select i.id, i.obra_id, i.equipe_id, i.equipamento_id, i.concluido_em into v
        from public.programacao_item i where i.id = v_item;
      if v.id is null then
        if nullif(r->>'obra_id', '') is null then raise exception 'Trecho programado não encontrado'; end if;
        perform public.campo_assert((r->>'obra_id')::uuid);
        aceitos := aceitos || to_jsonb(v_uuid::text);
        continue;
      end if;
      if nullif(r->>'obra_id', '') is not null and (r->>'obra_id')::uuid <> v.obra_id then
        raise exception 'Trecho programado de outra obra';
      end if;
      perform public.campo_assert(v.obra_id);
      v_eqs := public.fn_login_equipes_ver(v.obra_id);
      if v_eqs is not null
         and not coalesce(v.equipe_id = any(v_eqs), false)
         and not exists (select 1 from public.obra_equipamento e
                          where e.id = v.equipamento_id and e.equipe_id = any(v_eqs)) then
        raise exception 'O trecho programado é de outra equipe';
      end if;
      if v.concluido_em is null then
        update public.programacao_item
           set concluido_em = coalesce(nullif(r->>'em', '')::timestamptz, now()), concluido_por = auth.uid()
         where id = v.id;
      end if;
      aceitos := aceitos || to_jsonb(v_uuid::text);
    exception when others then
      get stacked diagnostics v_msg = message_text;
      rejeitados := rejeitados || jsonb_build_object('app_uuid', r->>'app_uuid', 'motivo', v_msg);
    end;
  end loop;
  return jsonb_build_object('aceitos', aceitos, 'rejeitados', rejeitados);
end $function$;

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
      if public.fn_login_equipes_ver(v.obra_id) is not null
         and (v.equipe_id is null or not (v.equipe_id = any(public.fn_login_equipes_ver(v.obra_id)))) then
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

-- ── 5. o catálogo: o grupo de cada equipe; a conta do grupo recebe os tratores das equipes dele ───────────────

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
               'material_pela_quantidade', coalesce(p.material_pela_quantidade, false),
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
               'equipe_id', e.equipe_id,
               -- o grupo da equipe do equipamento: a conta do grupo lança com os tratores das equipes dele
               'grupo_id', (select q.grupo_id from public.equipe q where q.id = e.equipe_id))
             order by e.apelido)
        from public.obra_equipamento e
        left join public.frota_veiculo fv on fv.id = e.veiculo_id
       where e.obra_id = _obra_id and e.ativo
         and (v_eqs is null or e.equipe_id = any(v_eqs)
              or e.equipe_id in (select q.id from public.equipe q where q.grupo_id = any(v_eqs) and q.ativo))),
      '[]'::jsonb),
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nome', e.nome, 'encarregado_id', e.encarregado_id,
               'frente_id', e.frente_id, 'base', e.base,
               'grupo_id', e.grupo_id, 'grupo_nome', (select g.nome from public.equipe g where g.id = e.grupo_id),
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

-- ── 6. o organograma grava o grupo ───────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.conserva_equipe_salvar(_obra_id uuid, _equipe jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := nullif(_equipe->>'id', '')::uuid;
  v_nome text := nullif(btrim(_equipe->>'nome'), '');
  f record;
  v_ids uuid[] := '{}';
  v_fid uuid;
begin
  if not coalesce((public.pode_planejar_obra(_obra_id) or public.pode_gerir_acompanhamento(_obra_id)), false) then
    raise exception 'Sem permissão para alterar as equipes desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_equipe) is distinct from 'object' then
    raise exception '_equipe deve ser um objeto com o nome, o tipo, o contrato e o encarregado da equipe';
  end if;

  if v_id is null then
    if v_nome is null then raise exception 'Informe o nome da equipe'; end if;
    insert into public.equipe (obra_id, nome, tipo, cor, frente_id, contrato_id, encarregado_id, base, user_id, ativo, ordem,
                               grupo_id)
    values (_obra_id, v_nome, coalesce(nullif(_equipe->>'tipo', ''), 'Geral'),
            coalesce(nullif(_equipe->>'cor', ''), '#3b82f6'),
            nullif(_equipe->>'frente_id', '')::uuid, nullif(_equipe->>'contrato_id', '')::uuid,
            nullif(_equipe->>'encarregado_id', '')::uuid, _equipe->>'base', nullif(_equipe->>'user_id', '')::uuid,
            coalesce((_equipe->>'ativo')::boolean, true),
            coalesce((select max(ordem) + 1 from public.equipe where obra_id = _obra_id), 0),
            nullif(_equipe->>'grupo_id', '')::uuid)
    returning id into v_id;
  else
    if not exists (select 1 from public.equipe where id = v_id and obra_id = _obra_id) then
      raise exception 'Equipe não encontrada nesta obra';
    end if;
    if _equipe ? 'nome' and v_nome is null then raise exception 'Informe o nome da equipe'; end if;
    update public.equipe q set
      nome = case when _equipe ? 'nome' then v_nome else q.nome end,
      frente_id = case when _equipe ? 'frente_id' then nullif(_equipe->>'frente_id', '')::uuid else q.frente_id end,
      contrato_id = case when _equipe ? 'contrato_id' then nullif(_equipe->>'contrato_id', '')::uuid else q.contrato_id end,
      encarregado_id = case when _equipe ? 'encarregado_id'
                            then nullif(_equipe->>'encarregado_id', '')::uuid else q.encarregado_id end,
      base = case when _equipe ? 'base' then _equipe->>'base' else q.base end,
      grupo_id = case when _equipe ? 'grupo_id' then nullif(_equipe->>'grupo_id', '')::uuid else q.grupo_id end,
      user_id = case when _equipe ? 'user_id' then nullif(_equipe->>'user_id', '')::uuid else q.user_id end,
      ativo = case when _equipe ? 'ativo' then coalesce((_equipe->>'ativo')::boolean, true) else q.ativo end,
      cor = case when _equipe ? 'cor' and nullif(_equipe->>'cor', '') is not null then _equipe->>'cor' else q.cor end
     where q.id = v_id;
  end if;

  if _equipe ? 'fiscais' then
    if jsonb_typeof(_equipe->'fiscais') is distinct from 'array' then
      raise exception 'fiscais deve ser a lista dos fiscais da equipe';
    end if;
    for f in select e.v, e.ord from jsonb_array_elements(_equipe->'fiscais') with ordinality as e(v, ord) loop
      v_fid := nullif(f.v->>'id', '')::uuid;
      if nullif(btrim(f.v->>'nome'), '') is null then raise exception 'Informe o nome do fiscal'; end if;
      if v_fid is not null and exists (select 1 from public.equipe_fiscal where id = v_fid and equipe_id = v_id) then
        update public.equipe_fiscal
           set nome = f.v->>'nome', telefone = f.v->>'telefone',
               equipamento_id = nullif(f.v->>'equipamento_id', '')::uuid, ordem = f.ord
         where id = v_fid;
      else
        insert into public.equipe_fiscal (obra_id, equipe_id, nome, telefone, equipamento_id, ordem)
        values (_obra_id, v_id, f.v->>'nome', f.v->>'telefone', nullif(f.v->>'equipamento_id', '')::uuid, f.ord)
        returning id into v_fid;
      end if;
      v_ids := v_ids || v_fid;
      -- o equipamento do fiscal é da equipe (o lançamento por equipamento tira a equipe dele)
      update public.obra_equipamento set equipe_id = v_id
       where id = nullif(f.v->>'equipamento_id', '')::uuid and obra_id = _obra_id
         and equipe_id is distinct from v_id;
    end loop;
    delete from public.equipe_fiscal where equipe_id = v_id and not (id = any (v_ids));
  end if;
  return v_id;
end
$function$;

-- ── 7. o avanço do trecho do grupo soma o que as equipes dele lançaram ───────────────────────────────────────

create or replace view public.vw_programacao_item_execucao with (security_invoker = true) as
SELECT i.id,
    i.semana_id,
    i.obra_id,
    s.inicio AS semana_inicio,
    s.inicio + 6 AS semana_fim,
    s.situacao AS semana_situacao,
    i.ordem,
    i.frente_id,
    f.nome AS frente_nome,
    f.layout AS frente_layout,
    f.executor AS frente_executor,
    f.ordem AS frente_ordem,
    i.equipamento_id,
    oe.apelido AS equipamento_apelido,
    i.equipe_id,
    q.nome AS equipe_nome,
    COALESCE(oe.apelido, q.nome) AS executor_nome,
    i.trecho_id,
    t.nome AS trecho_nome,
    t.tipo AS trecho_tipo,
    t.unidade_espaco_padrao AS trecho_unidade,
    i.lados,
    ( SELECT COALESCE(jsonb_agg(jsonb_build_object('lado', u.l, 'rotulo', COALESCE(t.lado_rotulos ->> u.l, u.l)) ORDER BY u.o), '[]'::jsonb) AS "coalesce"
           FROM unnest(i.lados) WITH ORDINALITY u(l, o)) AS lados_rotulos,
    ( SELECT string_agg(COALESCE(t.lado_rotulos ->> u.l, u.l), ' / '::text ORDER BY u.o) AS string_agg
           FROM unnest(i.lados) WITH ORDINALITY u(l, o)) AS lados_texto,
    i.posicao_inicio_m,
    i.posicao_fim_m,
    fn_posicao_para_km(i.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido) AS km_inicial,
    fn_posicao_para_km(i.posicao_fim_m, t.marcador_valor_inicial, t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido) AS km_final,
    i.dias,
    i.area,
    i.interdicao,
    i.obs,
    i.demanda_item_id,
    dmt.nome AS demanda_tipo,
    dm.numero AS demanda_numero,
    di.situacao AS demanda_situacao,
    x.medida,
        CASE
            WHEN x.medida = 'extensao'::text THEN x.ext * GREATEST(cardinality(i.lados), 1)::numeric
            ELSE NULL::numeric
        END AS extensao_programada_m,
        CASE
            WHEN x.medida = 'extensao'::text THEN round(COALESCE(ex.executada, 0::numeric), 3)
            ELSE NULL::numeric
        END AS extensao_executada_m,
        CASE
            WHEN x.medida = 'extensao'::text THEN round(100::numeric * COALESCE(ex.executada, 0::numeric) / (x.ext * GREATEST(cardinality(i.lados), 1)::numeric), 1)
            ELSE NULL::numeric
        END AS percentual_executado,
    COALESCE(ex.lancamentos, 0::bigint) AS lancamentos,
    ex.ultimo_lancamento,
    i.created_at,
    i.updated_at,
    i.absorvido_de,
    i.item_orcamentario_id,
    COALESCE(NULLIF(btrim(fs.rotulo), ''::text), io.descricao) AS servico_nome,
    COALESCE(sv.unidade, io.unidade_referencia, io.unidade) AS servico_unidade,
    i.quantidade_prevista,
    i.quantidade_manual,
        CASE
            WHEN i.item_orcamentario_id IS NOT NULL THEN round(COALESCE(qx.executada, 0::numeric), 4)
            ELSE NULL::numeric
        END AS quantidade_executada,
    av.avanco AS avanco_percentual,
    av.avanco >= 99.95 AS concluido,
    i.concluido_em,
    i.concluido_por,
    ( SELECT count(*) AS count
           FROM acompanhamento_foto ft
          WHERE ft.programacao_item_id = i.id) AS fotos
   FROM programacao_item i
     JOIN programacao_semana s ON s.id = i.semana_id
     JOIN obra_frente f ON f.id = i.frente_id
     JOIN obra_trecho t ON t.id = i.trecho_id
     LEFT JOIN obra_equipamento oe ON oe.id = i.equipamento_id
     LEFT JOIN equipe q ON q.id = i.equipe_id
     LEFT JOIN demanda_item di ON di.id = i.demanda_item_id
     LEFT JOIN demanda dm ON dm.id = di.demanda_id
     LEFT JOIN obra_demanda_tipo dmt ON dmt.id = dm.tipo_id
     LEFT JOIN item_orcamentario io ON io.id = i.item_orcamentario_id
     LEFT JOIN servico sv ON sv.id = io.servico_id
     LEFT JOIN obra_frente_servico fs ON fs.frente_id = i.frente_id AND fs.item_orcamentario_id = i.item_orcamentario_id
     CROSS JOIN LATERAL ( SELECT LEAST(i.posicao_inicio_m, COALESCE(i.posicao_fim_m, i.posicao_inicio_m)) AS lo,
            GREATEST(i.posicao_inicio_m, COALESCE(i.posicao_fim_m, i.posicao_inicio_m)) AS hi,
            abs(COALESCE(i.posicao_fim_m, i.posicao_inicio_m) - i.posicao_inicio_m) AS ext,
                CASE
                    WHEN (f.layout = ANY (ARRAY['area_lado'::text, 'area_tres_lados'::text, 'extensao'::text, 'extensao_lados'::text])) AND t.tipo = 'eixo'::text AND i.posicao_fim_m IS NOT NULL AND i.posicao_fim_m <> i.posicao_inicio_m THEN 'extensao'::text
                    ELSE 'contagem'::text
                END AS medida) x
     LEFT JOIN LATERAL ( WITH m AS (
                 SELECT p.data,
                    p.lado,
                    p.posicao_inicio_m AS pi,
                    COALESCE(p.posicao_fim_m, p.posicao_inicio_m) AS pf
                   FROM acompanhamento_producao p
                  WHERE p.obra_id = i.obra_id AND p.frente_id = i.frente_id AND p.trecho_id = i.trecho_id AND p.data >= s.inicio AND p.data <= (s.inicio + 6) AND (i.equipamento_id IS NULL OR p.equipamento_id = i.equipamento_id OR p.programacao_item_id = i.id) AND (i.equipamento_id IS NOT NULL OR i.equipe_id IS NULL OR p.equipe_id = i.equipe_id OR (p.equipe_id IN ( SELECT g.id FROM equipe g WHERE g.grupo_id = i.equipe_id))) AND (p.lado IS NULL OR cardinality(i.lados) = 0 OR (p.lado = ANY (i.lados))) AND (t.tipo = 'area'::text OR x.medida = 'extensao'::text AND p.posicao_inicio_m < x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) > x.lo OR x.medida <> 'extensao'::text AND p.posicao_inicio_m <= x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) >= x.lo)
                ), seg AS (
                 SELECT u.lado,
                    GREATEST(m.pi, x.lo) AS a,
                    LEAST(m.pf, x.hi) AS b
                   FROM m
                     CROSS JOIN unnest(
                        CASE
                            WHEN cardinality(i.lados) = 0 THEN ARRAY[NULL::text]
                            ELSE i.lados
                        END) u(lado)
                  WHERE x.medida = 'extensao'::text AND (m.lado IS NULL OR u.lado IS NULL OR m.lado = u.lado)
                ), ord AS (
                 SELECT seg.a,
                    seg.b,
                    max(seg.b) OVER (PARTITION BY seg.lado ORDER BY seg.a, seg.b ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS ant
                   FROM seg
                  WHERE seg.b > seg.a
                )
         SELECT ( SELECT count(*) AS count
                   FROM m) AS lancamentos,
            ( SELECT max(m.data) AS max
                   FROM m) AS ultimo_lancamento,
            ( SELECT sum(GREATEST(0::numeric, ord.b - GREATEST(ord.a, COALESCE(ord.ant, ord.a)))) AS sum
                   FROM ord) AS executada) ex ON true
     LEFT JOIN LATERAL ( SELECT sum(z.q) AS executada,
            count(*) AS n
           FROM ( SELECT p.quantidade *
                        CASE
                            WHEN p.programacao_item_id = i.id THEN 1::numeric
                            WHEN t.tipo = 'area'::text OR x.ext = 0::numeric OR p.posicao_inicio_m IS NULL OR COALESCE(p.posicao_fim_m, p.posicao_inicio_m) = p.posicao_inicio_m THEN 1::numeric
                            ELSE GREATEST(0::numeric, LEAST(GREATEST(p.posicao_inicio_m, p.posicao_fim_m), x.hi) - GREATEST(LEAST(p.posicao_inicio_m, p.posicao_fim_m), x.lo)) / abs(p.posicao_fim_m - p.posicao_inicio_m)
                        END AS q
                   FROM acompanhamento_producao p
                  WHERE p.obra_id = i.obra_id AND p.item_orcamentario_id = i.item_orcamentario_id AND (p.programacao_item_id = i.id OR p.programacao_item_id IS NULL AND p.trecho_id = i.trecho_id AND p.data >= s.inicio AND p.data <= (s.inicio + 6) AND (i.equipamento_id IS NULL OR p.equipamento_id = i.equipamento_id) AND (i.equipamento_id IS NOT NULL OR i.equipe_id IS NULL OR p.equipe_id = i.equipe_id OR (p.equipe_id IN ( SELECT g.id FROM equipe g WHERE g.grupo_id = i.equipe_id))) AND (p.lado IS NULL OR cardinality(i.lados) = 0 OR (p.lado = ANY (i.lados))) AND (t.tipo = 'area'::text OR p.posicao_inicio_m IS NULL OR LEAST(p.posicao_inicio_m, COALESCE(p.posicao_fim_m, p.posicao_inicio_m)) <= x.hi AND GREATEST(p.posicao_inicio_m, COALESCE(p.posicao_fim_m, p.posicao_inicio_m)) >= x.lo))) z) qx ON i.item_orcamentario_id IS NOT NULL
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN i.concluido_em IS NOT NULL THEN 100::numeric
                    WHEN i.item_orcamentario_id IS NOT NULL AND i.quantidade_prevista > 0::numeric THEN LEAST(100::numeric, round(100::numeric * COALESCE(qx.executada, 0::numeric) / i.quantidade_prevista, 1))
                    WHEN x.medida = 'extensao'::text THEN LEAST(100::numeric, round(100::numeric * COALESCE(ex.executada, 0::numeric) / (x.ext * GREATEST(cardinality(i.lados), 1)::numeric), 1))
                    WHEN i.item_orcamentario_id IS NOT NULL THEN
                    CASE
                        WHEN COALESCE(qx.n, 0::bigint) > 0 THEN 100::numeric
                        ELSE 0::numeric
                    END
                    WHEN COALESCE(ex.lancamentos, 0::bigint) > 0 THEN 100::numeric
                    ELSE 0::numeric
                END AS avanco) av;
