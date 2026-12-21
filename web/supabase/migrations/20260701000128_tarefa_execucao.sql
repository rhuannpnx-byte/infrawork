-- 0128 · Tarefa em andamento: o início, as pausas e o tempo de execução (conserva)
--
-- Com a capacidade `execucao_tarefas` ligada na empresa, nas obras de conserva, a equipe inicia a tarefa no app
-- informando só o km inicial; ela fica em andamento (a produção e as fotos entram ao longo do serviço) até ser
-- finalizada. O app marca as pausas ("Pausar"/"Retomar") e o banco guarda o tempo efetivo de execução, por equipe e
-- por serviço. Vale para a tarefa de demanda, para o trecho programado e para a produção sem tarefa.
--
--   1. `tarefa_execucao`: uma por tarefa iniciada (o id nasce no aparelho). Ninguém grava direto: o app por
--      `campo_sync_execucao`, o escritório por `execucao_ajustar` e `execucao_excluir`.
--   2. `fn_execucao_tempos`: o tempo efetivo, o parado e o número de pausas. Um trecho de trabalho nunca passa do fim
--      do expediente do dia em que começou (quem esqueceu de pausar não soma a noite).
--   3. `campo_execucoes`: o que o app mostra em "Em andamento" (as tarefas abertas das equipes da conta).
--   4. `campo_sync_execucao`: o app grava o início, as pausas e a finalização (lote; a recusa de uma não segura as outras).
--   5. `execucoes_do_periodo`: a página "Tempo de execução" do web.
--
-- Sem a capacidade nada muda.

create table if not exists public.tarefa_execucao (
  id uuid primary key,
  obra_id uuid not null references public.obras(id) on delete cascade,
  equipe_id uuid not null references public.equipe(id) on delete cascade,
  equipamento_id uuid references public.obra_equipamento(id) on delete set null,
  origem text not null check (origem in ('demanda', 'programacao', 'avulsa')),
  demanda_item_id uuid references public.demanda_item(id) on delete set null,
  programacao_item_id uuid references public.programacao_item(id) on delete set null,
  item_orcamentario_id uuid references public.item_orcamentario(id) on delete set null,
  trecho_id uuid references public.obra_trecho(id) on delete set null,
  posicao_inicio_m numeric(14,3),
  local_texto text check (local_texto is null or char_length(local_texto) <= 200),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  iniciada_em timestamptz not null,
  iniciada_por uuid references public.profiles(id) on delete set null,
  -- [{de, ate, motivo}]: `ate` ausente = pausada agora; motivo 'fim_expediente' = pausa automática
  pausas jsonb not null default '[]'::jsonb check (jsonb_typeof(pausas) = 'array'),
  finalizada_em timestamptz,
  cancelada_em timestamptz,
  -- calculados pelo gatilho na finalização
  tempo_efetivo_s integer,
  tempo_parado_s integer,
  n_pausas integer not null default 0,
  -- os lançamentos e as fotos da tarefa, pelo app_uuid (as filas do aparelho chegam em qualquer ordem)
  producoes uuid[] not null default '{}',
  fotos uuid[] not null default '{}',
  -- a hora, no aparelho, da última mudança: o envio mais antigo não desfaz o mais novo
  atualizada_em timestamptz not null default now(),
  ajustada_em timestamptz,
  ajustada_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint chk_tarefa_execucao_fim check (finalizada_em is null or finalizada_em >= iniciada_em),
  constraint chk_tarefa_execucao_encerrada check (finalizada_em is null or cancelada_em is null)
);
create index if not exists idx_tarefa_execucao_obra_inicio on public.tarefa_execucao (obra_id, iniciada_em);
create index if not exists idx_tarefa_execucao_abertas on public.tarefa_execucao (obra_id, equipe_id)
  where finalizada_em is null and cancelada_em is null;
-- a mesma tarefa não fica aberta duas vezes (dois aparelhos iniciando a mesma tarefa sem sinal)
create unique index if not exists uq_tarefa_execucao_demanda_aberta on public.tarefa_execucao (demanda_item_id)
  where demanda_item_id is not null and finalizada_em is null and cancelada_em is null;
create unique index if not exists uq_tarefa_execucao_trecho_aberto on public.tarefa_execucao (programacao_item_id, equipe_id)
  where programacao_item_id is not null and finalizada_em is null and cancelada_em is null;
alter table public.tarefa_execucao enable row level security;
revoke all on public.tarefa_execucao from anon, authenticated;
grant select on public.tarefa_execucao to authenticated;
drop policy if exists tarefa_execucao_select on public.tarefa_execucao;
create policy tarefa_execucao_select on public.tarefa_execucao for select to authenticated
  using (obra_id in (select public.obras_permitidas('acompanhamento')));

-- ─── 1. a obra registra a execução das tarefas? ───────────────────────────────────────────────────────────────────
create or replace function public.fn_obra_execucao(_obra_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from public.obras o
     where o.id = _obra_id
       and o.modalidade = 'conserva'
       and public.empresa_tem(o.empresa_id, 'execucao_tarefas', false))
$function$;
revoke execute on function public.fn_obra_execucao(uuid) from public, anon, authenticated;

-- o fim do expediente: a pausa automática de quem esqueceu de pausar
create or replace function public.fn_execucao_fim_expediente()
returns time
language sql
immutable
set search_path to 'public'
as $function$ select time '18:00' $function$;
revoke execute on function public.fn_execucao_fim_expediente() from public, anon, authenticated;

-- ─── 2. as pausas conferidas e os tempos ──────────────────────────────────────────────────────────────────────────
-- Confere e normaliza as pausas: [{de, ate, motivo}] em ordem, dentro da execução, sem se cruzar.
create or replace function public.fn_execucao_pausas(_pausas jsonb, _inicio timestamptz, _fim timestamptz)
returns jsonb
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  v_x jsonb;
  v_de timestamptz;
  v_ate timestamptz;
  v_cursor timestamptz := _inicio;
  v_saida jsonb := '[]'::jsonb;
  v_aberta boolean := false;
begin
  if _pausas is null or jsonb_typeof(_pausas) = 'null' then return '[]'::jsonb; end if;
  if jsonb_typeof(_pausas) <> 'array' then raise exception 'pausas deve ser uma lista'; end if;
  if jsonb_array_length(_pausas) > 200 then raise exception 'No máximo 200 pausas por tarefa'; end if;
  for v_x in
    select p from jsonb_array_elements(_pausas) p order by nullif(p->>'de', '')::timestamptz
  loop
    if v_aberta then raise exception 'Só a última pausa pode estar aberta'; end if;
    v_de := nullif(v_x->>'de', '')::timestamptz;
    v_ate := nullif(v_x->>'ate', '')::timestamptz;
    if v_de is null then raise exception 'A pausa precisa da hora em que começou'; end if;
    if v_de < v_cursor then raise exception 'As pausas não podem se cruzar nem começar antes da tarefa'; end if;
    if v_ate is not null and v_ate < v_de then raise exception 'A pausa termina antes de começar'; end if;
    if _fim is not null then
      if v_de > _fim then raise exception 'A pausa começa depois do fim da tarefa'; end if;
      -- a tarefa finalizada fecha a pausa que ficou aberta
      v_ate := least(coalesce(v_ate, _fim), _fim);
    end if;
    v_aberta := v_ate is null;
    v_cursor := coalesce(v_ate, v_de);
    v_saida := v_saida || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'de', v_de, 'ate', v_ate, 'motivo', nullif(left(btrim(v_x->>'motivo'), 60), ''))));
  end loop;
  return v_saida;
end $function$;
revoke execute on function public.fn_execucao_pausas(jsonb, timestamptz, timestamptz) from public, anon, authenticated;

-- O tempo efetivo (s), o parado (s) e o número de pausas feitas pela equipe. Um trecho de trabalho vai até a pausa
-- seguinte, mas nunca passa do fim do expediente do dia em que começou (ou da meia-noite, se começou depois dele).
create or replace function public.fn_execucao_tempos(_inicio timestamptz, _pausas jsonb, _fim timestamptz,
  out efetivo_s integer, out parado_s integer, out n_pausas integer)
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  v_x jsonb;
  v_a timestamptz := _inicio;
  v_b timestamptz;
  v_total numeric := 0;
  v_fuso constant text := 'America/Sao_Paulo';
  v_exp constant time := public.fn_execucao_fim_expediente();

  -- até onde vai o trecho de trabalho que começou em `a`
  v_local timestamp;
  v_limite timestamptz;
begin
  n_pausas := 0;
  for v_x in
    select p from jsonb_array_elements(coalesce(_pausas, '[]'::jsonb)) p order by nullif(p->>'de', '')::timestamptz
  loop
    v_b := least(nullif(v_x->>'de', '')::timestamptz, _fim);
    if v_b > v_a then
      v_local := v_a at time zone v_fuso;
      v_limite := (case when v_local::time < v_exp then v_local::date + v_exp
                        else (v_local::date + 1)::timestamp end) at time zone v_fuso;
      v_total := v_total + greatest(0, extract(epoch from least(v_b, v_limite) - v_a));
    end if;
    if coalesce(v_x->>'motivo', '') <> 'fim_expediente' then n_pausas := n_pausas + 1; end if;
    v_a := greatest(v_a, coalesce(nullif(v_x->>'ate', '')::timestamptz, _fim));
  end loop;
  if _fim > v_a then
    v_local := v_a at time zone v_fuso;
    v_limite := (case when v_local::time < v_exp then v_local::date + v_exp
                      else (v_local::date + 1)::timestamp end) at time zone v_fuso;
    v_total := v_total + greatest(0, extract(epoch from least(_fim, v_limite) - v_a));
  end if;
  efetivo_s := round(v_total)::integer;
  parado_s := greatest(0, round(extract(epoch from _fim - _inicio))::integer - efetivo_s);
end $function$;
revoke execute on function public.fn_execucao_tempos(timestamptz, jsonb, timestamptz) from public, anon, authenticated;

create or replace function public.fn_tarefa_execucao_antes()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  v_t record;
begin
  new.pausas := public.fn_execucao_pausas(new.pausas, new.iniciada_em, new.finalizada_em);
  if new.finalizada_em is not null then
    select * into v_t from public.fn_execucao_tempos(new.iniciada_em, new.pausas, new.finalizada_em);
    new.tempo_efetivo_s := v_t.efetivo_s;
    new.tempo_parado_s := v_t.parado_s;
    new.n_pausas := v_t.n_pausas;
  else
    new.tempo_efetivo_s := null;
    new.tempo_parado_s := null;
    new.n_pausas := (select count(*) from jsonb_array_elements(new.pausas) p
                      where coalesce(p->>'motivo', '') <> 'fim_expediente');
  end if;
  return new;
end $function$;
revoke execute on function public.fn_tarefa_execucao_antes() from public, anon, authenticated;
drop trigger if exists trg_tarefa_execucao_antes on public.tarefa_execucao;
create trigger trg_tarefa_execucao_antes before insert or update on public.tarefa_execucao
  for each row execute function public.fn_tarefa_execucao_antes();

-- ─── 3. o que o app lê ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_execucao_json(_e public.tarefa_execucao)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', _e.id, 'obra_id', _e.obra_id, 'equipe_id', _e.equipe_id,
    'equipe_nome', (select q.nome from public.equipe q where q.id = _e.equipe_id),
    'equipamento_id', _e.equipamento_id, 'origem', _e.origem,
    'demanda_item_id', _e.demanda_item_id, 'programacao_item_id', _e.programacao_item_id,
    'item_orcamentario_id', _e.item_orcamentario_id,
    'servico_nome', (select i.descricao from public.item_orcamentario i where i.id = _e.item_orcamentario_id),
    'trecho_id', _e.trecho_id, 'posicao_inicio_m', _e.posicao_inicio_m, 'local_texto', _e.local_texto,
    'lat', _e.lat, 'lng', _e.lng,
    'iniciada_em', _e.iniciada_em, 'pausas', _e.pausas,
    'finalizada_em', _e.finalizada_em, 'cancelada_em', _e.cancelada_em,
    'tempo_efetivo_s', _e.tempo_efetivo_s, 'tempo_parado_s', _e.tempo_parado_s, 'n_pausas', _e.n_pausas,
    'atualizada_em', _e.atualizada_em)
$function$;
revoke execute on function public.fn_execucao_json(public.tarefa_execucao) from public, anon, authenticated;

-- As tarefas em andamento das equipes da conta (a da equipe, ou as do encarregado), para o "Em andamento" do app.
create or replace function public.campo_execucoes(_obra_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_eqs uuid[];
begin
  perform public.campo_assert(_obra_id);
  if not public.fn_obra_execucao(_obra_id) then
    return jsonb_build_object('ligado', false, 'abertas', '[]'::jsonb);
  end if;
  v_eqs := public.fn_login_equipes(_obra_id);
  return jsonb_build_object(
    'ligado', v_eqs is not null,
    'fim_expediente', to_char(public.fn_execucao_fim_expediente(), 'HH24:MI'),
    'agora', now(),
    'abertas', coalesce((
      select jsonb_agg(public.fn_execucao_json(e) order by e.iniciada_em)
        from public.tarefa_execucao e
       where e.obra_id = _obra_id and e.finalizada_em is null and e.cancelada_em is null
         and e.equipe_id = any(coalesce(v_eqs, '{}'::uuid[]))), '[]'::jsonb));
end $function$;

-- ─── 4. o app grava ───────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_execucao_gravar(_x jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid := nullif(_x->>'id', '')::uuid;
  v_obra uuid := nullif(_x->>'obra_id', '')::uuid;
  v_eq uuid := nullif(_x->>'equipe_id', '')::uuid;
  v_origem text := coalesce(nullif(_x->>'origem', ''), 'avulsa');
  v_dem uuid := nullif(_x->>'demanda_item_id', '')::uuid;
  v_prog uuid := nullif(_x->>'programacao_item_id', '')::uuid;
  v_serv uuid := nullif(_x->>'item_orcamentario_id', '')::uuid;
  v_equipamento uuid := nullif(_x->>'equipamento_id', '')::uuid;
  v_trecho uuid := nullif(_x->>'trecho_id', '')::uuid;
  v_pos numeric := nullif(_x->>'posicao_inicio_m', '')::numeric;
  v_inicio timestamptz := nullif(_x->>'iniciada_em', '')::timestamptz;
  v_fim timestamptz := nullif(_x->>'finalizada_em', '')::timestamptz;
  v_cancelada timestamptz := nullif(_x->>'cancelada_em', '')::timestamptz;
  v_atualizada timestamptz := coalesce(nullif(_x->>'atualizada_em', '')::timestamptz, now());
  v_prods uuid[] := coalesce((select array_agg(distinct v::uuid) from jsonb_array_elements_text(
    case when jsonb_typeof(_x->'producoes') = 'array' then _x->'producoes' else '[]'::jsonb end) v), '{}'::uuid[]);
  v_fotos uuid[] := coalesce((select array_agg(distinct v::uuid) from jsonb_array_elements_text(
    case when jsonb_typeof(_x->'fotos') = 'array' then _x->'fotos' else '[]'::jsonb end) v), '{}'::uuid[]);
  v_eqs uuid[];
  v_e public.tarefa_execucao;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if v_id is null or v_obra is null or v_eq is null or v_inicio is null then
    raise exception 'id, obra_id, equipe_id e iniciada_em são obrigatórios';
  end if;
  perform public.campo_assert(v_obra);
  if not public.fn_obra_execucao(v_obra) then raise exception 'A obra não registra o tempo de execução das tarefas'; end if;
  v_eqs := public.fn_login_equipes(v_obra);
  if v_eqs is null or not (v_eq = any(v_eqs)) then
    raise exception 'Só a conta da equipe ou do encarregado dela inicia a tarefa';
  end if;
  if v_origem not in ('demanda', 'programacao', 'avulsa') then raise exception 'Origem inválida: %', v_origem; end if;
  if v_inicio > now() + interval '10 minutes' then raise exception 'O início da tarefa está no futuro'; end if;
  if v_inicio < now() - interval '30 days' then raise exception 'A tarefa passou do prazo de envio (30 dias)'; end if;
  if v_fim is not null and v_fim > now() + interval '10 minutes' then raise exception 'O fim da tarefa está no futuro'; end if;
  if v_fim is not null and v_cancelada is not null then v_cancelada := null; end if;
  if v_cancelada is not null and v_cancelada > now() + interval '10 minutes' then v_cancelada := now(); end if;
  -- o que não é desta obra (ou foi apagado) não segura a tarefa
  if v_dem is not null and not exists (select 1 from public.demanda_item d where d.id = v_dem and d.obra_id = v_obra) then v_dem := null; end if;
  if v_prog is not null and not exists (select 1 from public.programacao_item p where p.id = v_prog and p.obra_id = v_obra) then v_prog := null; end if;
  if v_serv is not null and not exists (select 1 from public.item_orcamentario i where i.id = v_serv and i.obra_id = v_obra) then v_serv := null; end if;
  if v_equipamento is not null and not exists (select 1 from public.obra_equipamento q where q.id = v_equipamento and q.obra_id = v_obra) then v_equipamento := null; end if;
  if v_trecho is not null and not exists (select 1 from public.obra_trecho t where t.id = v_trecho and t.obra_id = v_obra) then
    v_trecho := null;
    v_pos := null;
  end if;
  if v_origem = 'demanda' and v_dem is null then raise exception 'O item da demanda não está mais na obra'; end if;
  if v_origem = 'programacao' and v_prog is null then raise exception 'O trecho programado não está mais na obra'; end if;

  select * into v_e from public.tarefa_execucao where id = v_id;
  if v_e.id is null then
    begin
      insert into public.tarefa_execucao
        (id, obra_id, equipe_id, equipamento_id, origem, demanda_item_id, programacao_item_id, item_orcamentario_id,
         trecho_id, posicao_inicio_m, local_texto, lat, lng, iniciada_em, iniciada_por, pausas, finalizada_em,
         cancelada_em, producoes, fotos, atualizada_em)
      values
        (v_id, v_obra, v_eq, v_equipamento, v_origem, v_dem, v_prog, v_serv, v_trecho, v_pos,
         nullif(left(btrim(_x->>'local_texto'), 200), ''), nullif(_x->>'lat', '')::double precision,
         nullif(_x->>'lng', '')::double precision, v_inicio, auth.uid(), coalesce(_x->'pausas', '[]'::jsonb), v_fim,
         v_cancelada, v_prods, v_fotos, v_atualizada)
      returning * into v_e;
    exception when unique_violation then
      raise exception 'Esta tarefa já foi iniciada em outro aparelho';
    end;
  elsif v_e.obra_id <> v_obra then
    raise exception 'Tarefa de outra obra';
  else
    -- os lançamentos e as fotos só se somam; o resto vale quando o envio é o mais novo e o escritório não ajustou
    update public.tarefa_execucao t
       set producoes = (select coalesce(array_agg(distinct v), '{}'::uuid[]) from unnest(t.producoes || v_prods) v),
           fotos = (select coalesce(array_agg(distinct v), '{}'::uuid[]) from unnest(t.fotos || v_fotos) v),
           item_orcamentario_id = coalesce(v_serv, t.item_orcamentario_id),
           equipamento_id = coalesce(v_equipamento, t.equipamento_id)
     where t.id = v_id
    returning * into v_e;
    if v_atualizada >= v_e.atualizada_em and v_e.ajustada_em is null then
      update public.tarefa_execucao t
         set iniciada_em = v_inicio,
             pausas = coalesce(_x->'pausas', '[]'::jsonb),
             finalizada_em = v_fim,
             cancelada_em = v_cancelada,
             trecho_id = coalesce(v_trecho, t.trecho_id),
             posicao_inicio_m = case when v_trecho is not null then v_pos else t.posicao_inicio_m end,
             local_texto = coalesce(nullif(left(btrim(_x->>'local_texto'), 200), ''), t.local_texto),
             lat = coalesce(nullif(_x->>'lat', '')::double precision, t.lat),
             lng = coalesce(nullif(_x->>'lng', '')::double precision, t.lng),
             atualizada_em = v_atualizada
       where t.id = v_id
      returning * into v_e;
    end if;
  end if;
  return public.fn_execucao_json(v_e);
end $function$;
revoke execute on function public.fn_execucao_gravar(jsonb) from public, anon, authenticated;

create or replace function public.campo_sync_execucao(_execucoes jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_x jsonb;
  v_aceitos jsonb := '[]'::jsonb;
  v_rejeitados jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if jsonb_typeof(_execucoes) is distinct from 'array' then raise exception '_execucoes deve ser a lista das tarefas'; end if;
  if jsonb_array_length(_execucoes) > 50 then raise exception 'No máximo 50 tarefas por envio'; end if;
  for v_x in select * from jsonb_array_elements(_execucoes) loop
    begin
      v_aceitos := v_aceitos || jsonb_build_array(public.fn_execucao_gravar(v_x));
    exception when others then
      v_rejeitados := v_rejeitados || jsonb_build_array(jsonb_build_object('app_uuid', v_x->>'id', 'motivo', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('aceitos', v_aceitos, 'rejeitados', v_rejeitados);
end $function$;

-- ─── 5. o escritório lê e ajusta ──────────────────────────────────────────────────────────────────────────────────
-- As tarefas iniciadas no período (pela data do início, no fuso da obra), com a equipe, o serviço, os tempos e a
-- quantidade lançada. A tarefa em andamento vem com o tempo corrido até agora.
create or replace function public.execucoes_do_periodo(_obra_id uuid, _de date, _ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_fuso constant text := 'America/Sao_Paulo';
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem permissão para ver esta obra' using errcode = '42501';
  end if;
  if not public.fn_obra_execucao(_obra_id) then
    raise exception 'A obra não registra o tempo de execução das tarefas';
  end if;
  if _de is null or _ate is null or _ate < _de then raise exception 'Período inválido'; end if;
  if _ate - _de > 92 then raise exception 'O período vai até 93 dias'; end if;
  return jsonb_build_object(
    'agora', now(),
    'fim_expediente', to_char(public.fn_execucao_fim_expediente(), 'HH24:MI'),
    'pode_ajustar', coalesce(public.pode_gerir_acompanhamento(_obra_id), false),
    'execucoes', coalesce((
      select jsonb_agg(x.j order by x.iniciada_em desc)
        from (
          select e.iniciada_em,
                 public.fn_execucao_json(e) || jsonb_build_object(
                   'data', (e.iniciada_em at time zone v_fuso)::date,
                   'tipo_id', q.frente_id,
                   'tipo_nome', (select f.nome from public.obra_frente f where f.id = q.frente_id),
                   'encarregado_nome', (select en.nome from public.encarregado en where en.id = q.encarregado_id),
                   'equipamento_nome', (select oe.apelido from public.obra_equipamento oe where oe.id = e.equipamento_id),
                   'servico_unidade', (select coalesce(s.unidade, i.unidade_referencia) from public.item_orcamentario i
                                        left join public.servico s on s.id = i.servico_id
                                       where i.id = e.item_orcamentario_id),
                   'tarefa', case e.origem
                     when 'demanda' then (select concat_ws(' ', tp.nome, d.numero) || ' · item ' || di.ordem
                                            from public.demanda_item di
                                            join public.demanda d on d.id = di.demanda_id
                                            left join public.obra_demanda_tipo tp on tp.id = d.tipo_id
                                           where di.id = e.demanda_item_id)
                     when 'programacao' then 'Trecho programado'
                     else 'Sem tarefa' end,
                   'iniciada_por_nome', (select p.nome from public.profiles p where p.id = e.iniciada_por),
                   'ajustada_em', e.ajustada_em,
                   'ajustada_por_nome', (select p.nome from public.profiles p where p.id = e.ajustada_por),
                   -- em andamento: os tempos corridos até agora
                   'corrido', case when e.finalizada_em is null and e.cancelada_em is null
                     then (select jsonb_build_object('efetivo_s', t.efetivo_s, 'parado_s', t.parado_s)
                             from public.fn_execucao_tempos(e.iniciada_em, e.pausas, now()) t) end,
                   'quantidade', (
                     select sum(p.quantidade) from public.acompanhamento_producao p
                      where p.obra_id = e.obra_id
                        and (p.app_uuid = any(e.producoes)
                             or (e.demanda_item_id is not null and p.demanda_item_id = e.demanda_item_id)
                             or (e.programacao_item_id is not null and p.programacao_item_id = e.programacao_item_id
                                 and p.equipe_id = e.equipe_id
                                 and p.data between (e.iniciada_em at time zone v_fuso)::date
                                                and (coalesce(e.finalizada_em, now()) at time zone v_fuso)::date))),
                   'lancamentos', (
                     select count(*) from public.acompanhamento_producao p
                      where p.obra_id = e.obra_id
                        and (p.app_uuid = any(e.producoes)
                             or (e.demanda_item_id is not null and p.demanda_item_id = e.demanda_item_id)
                             or (e.programacao_item_id is not null and p.programacao_item_id = e.programacao_item_id
                                 and p.equipe_id = e.equipe_id
                                 and p.data between (e.iniciada_em at time zone v_fuso)::date
                                                and (coalesce(e.finalizada_em, now()) at time zone v_fuso)::date)))
                 ) as j
            from public.tarefa_execucao e
            join public.equipe q on q.id = e.equipe_id
           where e.obra_id = _obra_id
             and e.cancelada_em is null
             and (e.iniciada_em at time zone v_fuso)::date between _de and _ate
        ) x), '[]'::jsonb));
end $function$;

-- O escritório acerta o início, o fim e as pausas (quem esqueceu de pausar ou de finalizar). Fica marcado quem ajustou;
-- depois do ajuste, o envio do aparelho não muda mais os horários.
create or replace function public.execucao_ajustar(_id uuid, _dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_e public.tarefa_execucao;
  v_inicio timestamptz;
  v_fim timestamptz;
begin
  select * into v_e from public.tarefa_execucao where id = _id;
  if v_e.id is null then raise exception 'Tarefa não encontrada'; end if;
  if not coalesce(public.pode_gerir_acompanhamento(v_e.obra_id), false) then
    raise exception 'Sem permissão para ajustar o tempo das tarefas desta obra' using errcode = '42501';
  end if;
  if not public.fn_obra_execucao(v_e.obra_id) then
    raise exception 'A obra não registra o tempo de execução das tarefas';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then raise exception '_dados deve ser um objeto'; end if;
  v_inicio := case when _dados ? 'iniciada_em' then nullif(_dados->>'iniciada_em', '')::timestamptz else v_e.iniciada_em end;
  v_fim := case when _dados ? 'finalizada_em' then nullif(_dados->>'finalizada_em', '')::timestamptz else v_e.finalizada_em end;
  if v_inicio is null then raise exception 'Informe a hora do início'; end if;
  if v_inicio > now() or (v_fim is not null and v_fim > now()) then raise exception 'O horário não pode ser no futuro'; end if;
  if v_fim is not null and v_fim < v_inicio then raise exception 'O fim não pode ser antes do início'; end if;
  begin
    update public.tarefa_execucao t
       set iniciada_em = v_inicio,
           finalizada_em = v_fim,
           cancelada_em = case when v_fim is not null then null else t.cancelada_em end,
           pausas = case when _dados ? 'pausas' then coalesce(_dados->'pausas', '[]'::jsonb) else t.pausas end,
           ajustada_em = now(),
           ajustada_por = auth.uid(),
           atualizada_em = now()
     where t.id = _id
    returning * into v_e;
  exception when unique_violation then
    raise exception 'Esta tarefa já tem outra execução em andamento';
  end;
  return public.fn_execucao_json(v_e);
end $function$;

create or replace function public.execucao_excluir(_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_obra uuid;
begin
  select obra_id into v_obra from public.tarefa_execucao where id = _id;
  if v_obra is null then raise exception 'Tarefa não encontrada'; end if;
  if not coalesce(public.pode_gerir_acompanhamento(v_obra), false) then
    raise exception 'Sem permissão para excluir o tempo das tarefas desta obra' using errcode = '42501';
  end if;
  delete from public.tarefa_execucao where id = _id;
  return _id;
end $function$;

revoke execute on function public.campo_execucoes(uuid) from public, anon;
revoke execute on function public.campo_sync_execucao(jsonb) from public, anon;
revoke execute on function public.execucoes_do_periodo(uuid, date, date) from public, anon;
revoke execute on function public.execucao_ajustar(uuid, jsonb) from public, anon;
revoke execute on function public.execucao_excluir(uuid) from public, anon;
grant execute on function public.campo_execucoes(uuid) to authenticated, service_role;
grant execute on function public.campo_sync_execucao(jsonb) to authenticated, service_role;
grant execute on function public.execucoes_do_periodo(uuid, date, date) to authenticated, service_role;
grant execute on function public.execucao_ajustar(uuid, jsonb) to authenticated, service_role;
grant execute on function public.execucao_excluir(uuid) to authenticated, service_role;
