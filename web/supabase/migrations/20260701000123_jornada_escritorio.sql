-- 0123: a abertura de jornada pelo escritório (sobre a 0122).
--
-- Quem gere o acompanhamento da obra (adm, engenheiro e apoio com o módulo em edição) lança pelo web a jornada da
-- equipe que não abriu no app e edita qualquer jornada, também a que veio do app: o efetivo, a hora, o local e a
-- selfie (troca por uma foto enviada do computador, ou remove); e exclui a jornada. Vale para qualquer dia passado.
-- Fica registrado: a jornada guarda a origem (app ou escritório) e a última edição, e toda mudança (do app ou do
-- escritório) vai para o histórico. A selfie trocada ou removida fica marcada como excluída (sai da jornada e do
-- diário; o arquivo continua no armazenamento).
--
-- A conta da equipe segue abrindo e corrigindo pelo app (campo_sync_jornada, que agora valida o efetivo pela mesma
-- regra do escritório, fn_jornada_efetivo).

-- ─── a jornada: origem e a última edição do escritório ────────────────────────────────────────────────────────
alter table public.equipe_jornada
  add column if not exists origem text not null default 'app',
  add column if not exists editada_em timestamptz,
  add column if not exists editada_por uuid references public.profiles(id) on delete set null;
alter table public.equipe_jornada drop constraint if exists chk_equipe_jornada_origem;
alter table public.equipe_jornada
  add constraint chk_equipe_jornada_origem check (origem in ('app', 'web'));

-- ─── o histórico: cada abertura, correção, lançamento, edição e exclusão ─────────────────────────────────────
create table if not exists public.equipe_jornada_historico (
  id uuid primary key default gen_random_uuid(),
  jornada_id uuid not null,
  obra_id uuid not null references public.obras(id) on delete cascade,
  equipe_id uuid references public.equipe(id) on delete set null,
  data date not null,
  acao text not null check (acao in ('aberta', 'corrigida', 'lancada', 'editada', 'excluida')),
  origem text not null check (origem in ('app', 'web')),
  -- { aberta_em, efetivo, foto_app_uuid, local_texto } antes e depois (null na abertura / na exclusão)
  antes jsonb,
  depois jsonb,
  por uuid references public.profiles(id) on delete set null,
  -- o nome de quem fez, como estava na hora (a tela mostra sem depender da leitura dos perfis)
  por_nome text,
  em timestamptz not null default now()
);
create index if not exists idx_equipe_jornada_hist_jornada on public.equipe_jornada_historico (jornada_id, em);
create index if not exists idx_equipe_jornada_hist_obra_data on public.equipe_jornada_historico (obra_id, data);
alter table public.equipe_jornada_historico enable row level security;
revoke all on public.equipe_jornada_historico from anon, authenticated;
grant select on public.equipe_jornada_historico to authenticated;
drop policy if exists equipe_jornada_historico_select on public.equipe_jornada_historico;
create policy equipe_jornada_historico_select on public.equipe_jornada_historico for select to authenticated
  using (obra_id in (select public.obras_permitidas('acompanhamento')));

-- a origem da mudança vem da função que grava: jornada_salvar e jornada_excluir marcam 'web' na transação; o resto
-- (campo_sync_jornada) é o app. A exclusão em cascata (obra ou equipe apagada) não entra no histórico.
create or replace function public.fn_equipe_jornada_historico()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_origem text := case when current_setting('infrawork.jornada_origem', true) = 'web' then 'web' else 'app' end;
  v_antes jsonb;
  v_depois jsonb;
  v_nome text := (select p.nome from public.profiles p where p.id = auth.uid());
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return null; end if;
    v_antes := jsonb_build_object('aberta_em', old.aberta_em, 'efetivo', old.efetivo,
                                  'foto_app_uuid', old.foto_app_uuid, 'local_texto', old.local_texto);
    insert into public.equipe_jornada_historico (jornada_id, obra_id, equipe_id, data, acao, origem, antes, por, por_nome)
    values (old.id, old.obra_id, old.equipe_id, old.data, 'excluida', v_origem, v_antes, auth.uid(), v_nome);
    return null;
  end if;
  v_depois := jsonb_build_object('aberta_em', new.aberta_em, 'efetivo', new.efetivo,
                                 'foto_app_uuid', new.foto_app_uuid, 'local_texto', new.local_texto);
  if tg_op = 'UPDATE' then
    v_antes := jsonb_build_object('aberta_em', old.aberta_em, 'efetivo', old.efetivo,
                                  'foto_app_uuid', old.foto_app_uuid, 'local_texto', old.local_texto);
    -- o mesmo envio de novo (ou só a posição do aparelho) não é mudança
    if v_antes = v_depois then return null; end if;
  end if;
  insert into public.equipe_jornada_historico (jornada_id, obra_id, equipe_id, data, acao, origem, antes, depois, por,
                                               por_nome)
  values (new.id, new.obra_id, new.equipe_id, new.data,
          case when tg_op = 'INSERT' then case v_origem when 'web' then 'lancada' else 'aberta' end
               else case v_origem when 'web' then 'editada' else 'corrigida' end end,
          v_origem, v_antes, v_depois, auth.uid(), v_nome);
  return null;
end $function$;
revoke execute on function public.fn_equipe_jornada_historico() from public, anon, authenticated;
drop trigger if exists trg_equipe_jornada_historico on public.equipe_jornada;
create trigger trg_equipe_jornada_historico
  after insert or update or delete on public.equipe_jornada
  for each row execute function public.fn_equipe_jornada_historico();

-- ─── a foto: a selfie trocada ou removida pelo escritório pode ser marcada como excluída ─────────────────────
-- (até aqui só o adm marcava; o engenheiro passa a poder, só na selfie da jornada e só por jornada_salvar e
-- jornada_excluir, que marcam a transação)
create or replace function public.fn_acomp_foto_update_whitelist()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.auth_role() in ('god', 'adm') or auth.uid() is null then
    return new;
  end if;
  if old.papel = 'jornada' and current_setting('infrawork.jornada_origem', true) = 'web'
     and new.storage_key = old.storage_key and new.producao_id is not distinct from old.producao_id
     and new.obra_id = old.obra_id and new.lat is not distinct from old.lat and new.lng is not distinct from old.lng
     and new.captured_at is not distinct from old.captured_at then
    return new;
  end if;
  if new.storage_key <> old.storage_key or new.producao_id is distinct from old.producao_id
     or new.obra_id <> old.obra_id or new.excluida_em is distinct from old.excluida_em
     or new.lat is distinct from old.lat or new.lng is distinct from old.lng
     or new.captured_at is distinct from old.captured_at then
    raise exception 'Só a observação da foto pode ser alterada';
  end if;
  return new;
end $function$;

-- ─── o efetivo: uma regra para o app e para o escritório ─────────────────────────────────────────────────────
-- [{categoria: mao_de_obra|equipamento, descricao, quantidade (inteiro 0 a 999), padrao?, vinculo?}] → limpo
create or replace function public.fn_jornada_efetivo(_ef jsonb)
returns jsonb
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  v_x jsonb;
  v_q numeric;
  v_lim jsonb := '[]'::jsonb;
begin
  if _ef is null or jsonb_typeof(_ef) <> 'array' or jsonb_array_length(_ef) = 0 then
    raise exception 'Informe o efetivo da equipe';
  end if;
  if jsonb_array_length(_ef) > 100 then raise exception 'O efetivo passa de 100 linhas'; end if;
  for v_x in select * from jsonb_array_elements(_ef) loop
    if coalesce(v_x->>'categoria', '') not in ('mao_de_obra', 'equipamento') then
      raise exception 'Linha do efetivo sem categoria (mão de obra ou equipamento)';
    end if;
    if nullif(btrim(v_x->>'descricao'), '') is null then raise exception 'Linha do efetivo sem a função ou o equipamento'; end if;
    v_q := nullif(v_x->>'quantidade', '')::numeric;
    if v_q is null or v_q < 0 or v_q <> trunc(v_q) or v_q > 999 then
      raise exception 'Quantidade inválida em "%": use um número inteiro de 0 a 999', btrim(v_x->>'descricao');
    end if;
    v_lim := v_lim || jsonb_build_array(jsonb_build_object(
      'categoria', v_x->>'categoria', 'descricao', left(btrim(v_x->>'descricao'), 120), 'quantidade', v_q,
      'padrao', case when nullif(v_x->>'padrao', '') is not null then (v_x->>'padrao')::numeric end,
      'vinculo', case when v_x->>'vinculo' = 'terceiros' then 'terceiros' else 'propria' end));
  end loop;
  return v_lim;
end $function$;
revoke execute on function public.fn_jornada_efetivo(jsonb) from public, anon, authenticated;

-- o app: a mesma gravação da 0122, com o efetivo pela regra comum
create or replace function public.fn_jornada_gravar(_jornada jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id uuid := nullif(_jornada->>'id', '')::uuid;
  v_obra uuid := nullif(_jornada->>'obra_id', '')::uuid;
  v_eq uuid := nullif(_jornada->>'equipe_id', '')::uuid;
  v_data date := nullif(_jornada->>'data', '')::date;
  v_eqs uuid[];
  v_trecho uuid := nullif(_jornada->>'trecho_id', '')::uuid;
  v_pos numeric := nullif(_jornada->>'posicao_m', '')::numeric;
  v_existe public.equipe_jornada;
  v_lim jsonb;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if v_id is null or v_obra is null or v_eq is null or v_data is null then
    raise exception 'id, obra_id, equipe_id e data são obrigatórios';
  end if;
  perform public.campo_assert(v_obra);
  if not public.fn_obra_jornada(v_obra) then raise exception 'A obra não registra a abertura de jornada'; end if;
  v_eqs := public.fn_login_equipes(v_obra);
  if v_eqs is null or not (v_eq = any(v_eqs)) then
    raise exception 'Só a conta da equipe ou do encarregado dela abre a jornada';
  end if;
  if v_data > hoje then raise exception 'A jornada de % ainda não pode ser aberta: a data é futura', to_char(v_data, 'DD/MM/YYYY'); end if;
  if v_data < hoje - 3 then raise exception 'A jornada de % passou do prazo de envio (3 dias)', to_char(v_data, 'DD/MM/YYYY'); end if;
  v_lim := public.fn_jornada_efetivo(_jornada->'efetivo');
  -- o local que não é da obra (ou foi apagado) não segura a jornada
  if v_trecho is not null and not exists (select 1 from public.obra_trecho t where t.id = v_trecho and t.obra_id = v_obra) then
    v_trecho := null;
    v_pos := null;
  end if;

  select * into v_existe from public.equipe_jornada where equipe_id = v_eq and data = v_data;
  if v_existe.id is null then
    insert into public.equipe_jornada
      (id, obra_id, equipe_id, data, aberta_em, aberta_por, efetivo, foto_app_uuid, lat, lng, trecho_id, posicao_m,
       local_texto)
    values
      (v_id, v_obra, v_eq, v_data, coalesce(nullif(_jornada->>'aberta_em', '')::timestamptz, now()), auth.uid(), v_lim,
       nullif(_jornada->>'foto_app_uuid', '')::uuid, nullif(_jornada->>'lat', '')::double precision,
       nullif(_jornada->>'lng', '')::double precision, v_trecho, v_pos, nullif(left(btrim(_jornada->>'local_texto'), 200), ''))
    returning * into v_existe;
  elsif v_existe.obra_id <> v_obra then
    raise exception 'Equipe de outra obra';
  else
    -- correção no dia (ou o mesmo envio de novo): vale o último efetivo; a selfie nova troca a anterior
    update public.equipe_jornada
       set efetivo = v_lim,
           foto_app_uuid = coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid),
           lat = coalesce(nullif(_jornada->>'lat', '')::double precision, lat),
           lng = coalesce(nullif(_jornada->>'lng', '')::double precision, lng),
           trecho_id = coalesce(v_trecho, trecho_id),
           posicao_m = case when v_trecho is not null then v_pos else posicao_m end,
           local_texto = coalesce(nullif(left(btrim(_jornada->>'local_texto'), 200), ''), local_texto),
           corrigida_em = case when efetivo is distinct from v_lim
                                 or foto_app_uuid is distinct from coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid)
                               then now() else corrigida_em end,
           corrigida_por = case when efetivo is distinct from v_lim
                                  or foto_app_uuid is distinct from coalesce(nullif(_jornada->>'foto_app_uuid', '')::uuid, foto_app_uuid)
                                then auth.uid() else corrigida_por end
     where id = v_existe.id
    returning * into v_existe;
  end if;
  return public.fn_jornada_json(v_existe);
end $function$;
revoke execute on function public.fn_jornada_gravar(jsonb) from public, anon, authenticated;

-- a jornada como o app e o web leem: + a origem e a última edição do escritório
create or replace function public.fn_jornada_json(_j public.equipe_jornada)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select case when _j.id is null then null else jsonb_build_object(
    'id', _j.id, 'obra_id', _j.obra_id, 'equipe_id', _j.equipe_id, 'data', _j.data, 'aberta_em', _j.aberta_em,
    'hora', to_char(_j.aberta_em at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'aberta_por', (select p.nome from public.profiles p where p.id = _j.aberta_por),
    'efetivo', _j.efetivo, 'foto_app_uuid', _j.foto_app_uuid,
    'foto', (select jsonb_build_object('id', f.id, 'storage_bucket', f.storage_bucket, 'storage_key', f.storage_key,
                                       'width', f.width, 'height', f.height, 'captured_at', f.captured_at)
               from public.acompanhamento_foto f
              where f.app_uuid = _j.foto_app_uuid and f.obra_id = _j.obra_id and f.excluida_em is null),
    'lat', _j.lat, 'lng', _j.lng, 'trecho_id', _j.trecho_id, 'posicao_m', _j.posicao_m,
    'local_texto', _j.local_texto, 'corrigida_em', _j.corrigida_em,
    'corrigida_por', (select p.nome from public.profiles p where p.id = _j.corrigida_por),
    'origem', _j.origem, 'editada_em', _j.editada_em,
    'editada_por', (select p.nome from public.profiles p where p.id = _j.editada_por)) end
$function$;
revoke execute on function public.fn_jornada_json(public.equipe_jornada) from public, anon, authenticated;

-- ─── o escritório lança ou edita ─────────────────────────────────────────────────────────────────────────────
-- _jornada: { equipe_id, data, hora 'HH:MM' (obrigatória ao lançar), efetivo: [...], local_texto? (a chave
--   presente troca o local; vazio apaga), foto?: { storage_key, size_bytes?, width?, height?, captured_at?, lat?,
--   lng? } (a foto já enviada para <empresa>/<obra>/jornada/), remover_foto?: true, id? (ao lançar) }
-- Uma jornada por equipe e dia: a que existe é editada (venha do app ou do escritório).
create or replace function public.jornada_salvar(_obra_id uuid, _jornada jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_eq uuid := nullif(_jornada->>'equipe_id', '')::uuid;
  v_data date := nullif(_jornada->>'data', '')::date;
  v_hora text := nullif(btrim(_jornada->>'hora'), '');
  v_foto jsonb := _jornada->'foto';
  v_aberta timestamptz;
  v_lim jsonb;
  v_j public.equipe_jornada;
  v_key text;
  v_cap timestamptz;
  v_app uuid;
  v_trocar boolean := false;
  v_local text;
  v_muda_local boolean := _jornada ? 'local_texto';
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if _obra_id is null or not public.pode_gerir_acompanhamento(_obra_id) then
    raise exception 'Sem permissão para lançar ou editar a jornada desta obra' using errcode = '42501';
  end if;
  if not public.fn_obra_jornada(_obra_id) then raise exception 'A obra não registra a abertura de jornada'; end if;
  if v_eq is null or v_data is null then raise exception 'equipe_id e data são obrigatórios'; end if;
  if not exists (select 1 from public.equipe e
                  where e.id = v_eq and e.obra_id = _obra_id and not coalesce(e.is_sistema, false)) then
    raise exception 'Equipe de outra obra';
  end if;
  if v_data > hoje then
    raise exception 'A jornada de % ainda não pode ser lançada: a data é futura', to_char(v_data, 'DD/MM/YYYY');
  end if;
  v_lim := public.fn_jornada_efetivo(_jornada->'efetivo');
  if v_hora is not null then
    if v_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Hora da abertura inválida: use HH:MM'; end if;
    v_aberta := (v_data + v_hora::time) at time zone 'America/Sao_Paulo';
    if v_aberta > now() then raise exception 'A hora da abertura ainda não chegou'; end if;
  end if;
  v_local := nullif(left(btrim(coalesce(_jornada->>'local_texto', '')), 200), '');

  perform set_config('infrawork.jornada_origem', 'web', true);
  select * into v_j from public.equipe_jornada where equipe_id = v_eq and data = v_data for update;
  if v_j.id is not null and v_j.obra_id <> _obra_id then raise exception 'Equipe de outra obra'; end if;
  if v_j.id is null and v_aberta is null then raise exception 'Informe a hora da abertura'; end if;

  -- a foto nova (já no armazenamento, na pasta da jornada da obra) vira a selfie da jornada
  if v_foto is not null and jsonb_typeof(v_foto) = 'object' then
    v_key := nullif(btrim(v_foto->>'storage_key'), '');
    if v_key is null
       or v_key not like public.obra_empresa(_obra_id)::text || '/' || _obra_id::text || '/jornada/%' then
      raise exception 'A foto precisa estar na pasta da jornada da obra';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'acompanhamento-fotos' and o.name = v_key) then
      raise exception 'A foto não chegou ao armazenamento: envie de novo';
    end if;
    if exists (select 1 from public.acompanhamento_foto f where f.storage_key = v_key) then
      raise exception 'Esta foto já está registrada';
    end if;
    -- a hora da foto é a dela quando é do mesmo dia; senão a da abertura (o diário junta as fotos pelo dia)
    v_cap := nullif(v_foto->>'captured_at', '')::timestamptz;
    if v_cap is null or (v_cap at time zone 'America/Sao_Paulo')::date <> v_data then
      v_cap := coalesce(v_aberta, v_j.aberta_em);
    end if;
    v_app := gen_random_uuid();
    insert into public.acompanhamento_foto
      (obra_id, papel, app_uuid, storage_bucket, storage_key, mime, size_bytes, width, height, captured_at, lat, lng,
       enviado_por)
    values
      (_obra_id, 'jornada', v_app, 'acompanhamento-fotos', v_key, 'image/jpeg',
       nullif(v_foto->>'size_bytes', '')::bigint, nullif(v_foto->>'width', '')::int, nullif(v_foto->>'height', '')::int,
       v_cap, nullif(v_foto->>'lat', '')::numeric, nullif(v_foto->>'lng', '')::numeric, auth.uid());
    v_trocar := true;
  elsif coalesce((_jornada->>'remover_foto')::boolean, false) then
    v_trocar := true;
  end if;

  if v_j.id is null then
    insert into public.equipe_jornada
      (id, obra_id, equipe_id, data, aberta_em, aberta_por, efetivo, foto_app_uuid, local_texto, origem)
    values
      (coalesce(nullif(_jornada->>'id', '')::uuid, gen_random_uuid()), _obra_id, v_eq, v_data, v_aberta, auth.uid(),
       v_lim, v_app, v_local, 'web')
    returning * into v_j;
    return public.fn_jornada_json(v_j);
  end if;

  -- a selfie trocada (ou removida) sai da jornada e do diário
  if v_trocar and v_j.foto_app_uuid is not null then
    update public.acompanhamento_foto
       set excluida_em = now(), excluida_por = auth.uid()
     where app_uuid = v_j.foto_app_uuid and obra_id = _obra_id and papel = 'jornada' and excluida_em is null;
  end if;
  if v_lim is distinct from v_j.efetivo
     or (v_aberta is not null and v_aberta is distinct from v_j.aberta_em)
     or v_trocar
     or (v_muda_local and v_local is distinct from v_j.local_texto) then
    update public.equipe_jornada
       set efetivo = v_lim,
           aberta_em = coalesce(v_aberta, aberta_em),
           foto_app_uuid = case when v_trocar then v_app else foto_app_uuid end,
           local_texto = case when v_muda_local then v_local else local_texto end,
           editada_em = now(),
           editada_por = auth.uid()
     where id = v_j.id
    returning * into v_j;
  end if;
  return public.fn_jornada_json(v_j);
end $function$;
revoke execute on function public.jornada_salvar(uuid, jsonb) from public, anon;
grant execute on function public.jornada_salvar(uuid, jsonb) to authenticated, service_role;

-- o escritório exclui a jornada (a selfie fica marcada como excluída; o histórico guarda o que havia)
create or replace function public.jornada_excluir(_jornada_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_j public.equipe_jornada;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  select * into v_j from public.equipe_jornada where id = _jornada_id for update;
  if v_j.id is null or not public.pode_gerir_acompanhamento(v_j.obra_id) then
    raise exception 'Jornada não encontrada ou sem permissão para excluir' using errcode = '42501';
  end if;
  perform set_config('infrawork.jornada_origem', 'web', true);
  if v_j.foto_app_uuid is not null then
    update public.acompanhamento_foto
       set excluida_em = now(), excluida_por = auth.uid()
     where app_uuid = v_j.foto_app_uuid and obra_id = v_j.obra_id and papel = 'jornada' and excluida_em is null;
  end if;
  delete from public.equipe_jornada where id = v_j.id;
  return jsonb_build_object('excluida', v_j.id, 'equipe_id', v_j.equipe_id, 'data', v_j.data);
end $function$;
revoke execute on function public.jornada_excluir(uuid) from public, anon;
grant execute on function public.jornada_excluir(uuid) to authenticated, service_role;
