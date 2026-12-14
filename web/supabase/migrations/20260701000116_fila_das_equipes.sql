-- 0116 · Fila das equipes (Rotinas › Fila das equipes)
--
-- O escritório arrasta as tarefas de cada equipe (os itens de demanda por fazer e os trechos programados da semana)
-- para dizer o que vem primeiro. A ordem vale no app da equipe: a lista "Para fazer" começa pelas tarefas com
-- posição, na ordem dada; as sem posição (as que chegaram depois) vêm em seguida, pelo prazo.
--
--   * equipe_tarefa_prioridade: a posição de cada tarefa na fila da equipe. Fica fora do item de demanda e do item
--     da programação: a semana enviada continua travada para edição e reordenar não mexe nela. A posição vale só
--     enquanto o item é da mesma equipe (o item que muda de equipe entra no fim da fila da nova);
--   * equipe_tarefas_ordenar: grava a fila inteira de uma equipe (quem gere a obra, como a programação);
--   * campo_demandas e campo_programacao mandam a posição ("prioridade") de cada tarefa ao app.

-- ── 1. Tabela ────────────────────────────────────────────────────────────────────────────────────────────────

create table public.equipe_tarefa_prioridade (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  equipe_id uuid not null references public.equipe(id) on delete cascade,
  demanda_item_id uuid references public.demanda_item(id) on delete cascade,
  programacao_item_id uuid references public.programacao_item(id) on delete cascade,
  -- 1 = a primeira tarefa da equipe
  posicao integer not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.profiles(id) on delete set null,
  constraint chk_equipe_tarefa_prioridade_item check (num_nonnulls(demanda_item_id, programacao_item_id) = 1),
  constraint chk_equipe_tarefa_prioridade_posicao check (posicao >= 1)
);
comment on table public.equipe_tarefa_prioridade is
  'A ordem das tarefas de cada equipe (Rotinas › Fila das equipes): a posição do item de demanda ou do trecho programado na fila da equipe, que o app usa para ordenar a lista "Para fazer". Vale só enquanto o item é da equipe.';
create unique index uq_equipe_tarefa_prioridade_demanda on public.equipe_tarefa_prioridade (demanda_item_id)
  where demanda_item_id is not null;
create unique index uq_equipe_tarefa_prioridade_programacao on public.equipe_tarefa_prioridade (programacao_item_id)
  where programacao_item_id is not null;
create index idx_equipe_tarefa_prioridade_equipe on public.equipe_tarefa_prioridade (equipe_id, posicao);
create index idx_equipe_tarefa_prioridade_obra on public.equipe_tarefa_prioridade (obra_id);

alter table public.equipe_tarefa_prioridade enable row level security;
revoke all on table public.equipe_tarefa_prioridade from anon, authenticated;
grant select on table public.equipe_tarefa_prioridade to authenticated;
-- leitura como a da programação; a gravação é só pela função (sem política de escrita)
create policy equipe_tarefa_prioridade_select on public.equipe_tarefa_prioridade for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));

-- ── 2. Gravar a fila de uma equipe ───────────────────────────────────────────────────────────────────────────

-- _tarefas: a fila inteira da equipe, na ordem: [{ "tipo": "demanda" | "programacao", "id": "…" }, …]
create or replace function public.equipe_tarefas_ordenar(_obra_id uuid, _equipe_id uuid, _tarefas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_tipo text;
  v_id uuid;
  n integer := 0;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para ordenar as tarefas das equipes desta obra' using errcode = '42501';
  end if;
  if not exists (select 1 from public.equipe e where e.id = _equipe_id and e.obra_id = _obra_id) then
    raise exception 'Equipe de outra obra';
  end if;
  if jsonb_typeof(_tarefas) is distinct from 'array' or jsonb_array_length(_tarefas) > 1000 then
    raise exception 'Mande a fila como uma lista de até 1000 tarefas [{ tipo, id }]';
  end if;

  delete from public.equipe_tarefa_prioridade where equipe_id = _equipe_id;
  for r in select x.t, x.k from jsonb_array_elements(_tarefas) with ordinality as x(t, k) loop
    v_tipo := r.t->>'tipo';
    v_id := nullif(r.t->>'id', '')::uuid;
    if v_tipo = 'demanda' then
      if not exists (select 1 from public.demanda_item i
                      where i.id = v_id and i.obra_id = _obra_id and i.equipe_id = _equipe_id) then
        raise exception 'Um item de demanda da lista não é mais desta equipe: recarregue a página';
      end if;
      -- o item que estava na fila de outra equipe sai dela
      delete from public.equipe_tarefa_prioridade where demanda_item_id = v_id;
      insert into public.equipe_tarefa_prioridade (obra_id, equipe_id, demanda_item_id, posicao, atualizado_por)
      values (_obra_id, _equipe_id, v_id, r.k, auth.uid());
    elsif v_tipo = 'programacao' then
      if not exists (select 1 from public.programacao_item i
                      where i.id = v_id and i.obra_id = _obra_id and i.equipe_id = _equipe_id) then
        raise exception 'Um trecho programado da lista não é mais desta equipe: recarregue a página';
      end if;
      delete from public.equipe_tarefa_prioridade where programacao_item_id = v_id;
      insert into public.equipe_tarefa_prioridade (obra_id, equipe_id, programacao_item_id, posicao, atualizado_por)
      values (_obra_id, _equipe_id, v_id, r.k, auth.uid());
    else
      raise exception 'Tipo de tarefa inválido: % (use demanda ou programacao)', coalesce(v_tipo, 'vazio');
    end if;
    n := n + 1;
  end loop;
  return n;
end
$$;
comment on function public.equipe_tarefas_ordenar(uuid, uuid, jsonb) is
  'Grava a fila de uma equipe (Rotinas › Fila das equipes): a lista inteira, na ordem, de itens de demanda e trechos programados dela. Quem gere a obra.';
revoke execute on function public.equipe_tarefas_ordenar(uuid, uuid, jsonb) from public, anon;
grant execute on function public.equipe_tarefas_ordenar(uuid, uuid, jsonb) to authenticated;

-- ── 3. O app recebe a posição de cada tarefa ─────────────────────────────────────────────────────────────────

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
  v_eqs := public.fn_login_equipes(_obra_id);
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
                                                            'unidade', ap.unidade, 'lado', ap.lado)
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
