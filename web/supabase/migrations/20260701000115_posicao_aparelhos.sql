-- 0115 · Posição dos aparelhos do app de campo e o mapa "Posições"
--
-- A empresa que tem a capacidade `posicao_aparelhos` ligada passa a registrar, nas obras de conserva, a posição do
-- aparelho enquanto o app de campo está aberto (a cada minuto ou a cada 100 m; sem rede o aparelho guarda e envia
-- depois). No web, a página Posições mostra as equipes no mapa, as demandas e a programação, e a linha do tempo.
--
--   1. `campo_posicao`: uma linha por posição. Ninguém lê nem grava a tabela direto: só as funções abaixo.
--   2. `fn_obra_registra_posicao` (interna): a obra é de conserva e a empresa tem a capacidade.
--   3. `campo_posicao_config`: o app pergunta se a obra registra posição, e com que intervalo e distância.
--   4. `campo_sync_posicoes`: o app envia as posições (lote ≤ 500, idempotente pelo app_uuid).
--      Só a conta de campo (apontador: equipe ou encarregado) é registrada; quem abre o app com conta de escritório
--      (engenheiro, administrador) não tem a posição coletada nem aceita.
--   5. `posicoes_mapa`: o que a página Posições desenha num período — os aparelhos com a trilha, as demandas e os
--      trechos programados com os lançamentos de cada um (a mesma regra de `vw_programacao_item_execucao`).
--
-- Sem a capacidade nada muda: o app não coleta, `campo_sync_posicoes` recusa e a página não aparece.

create table if not exists public.campo_posicao (
  id bigint generated always as identity primary key,
  app_uuid uuid not null unique,
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- a conta que estava no aparelho e o aparelho (a mesma conta de equipe pode estar em mais de um celular)
  user_id uuid not null,
  aparelho_id uuid not null,
  -- de quem é a conta no organograma, na hora da posição
  equipe_id uuid references public.equipe(id) on delete set null,
  encarregado_id uuid references public.encarregado(id) on delete set null,
  -- a hora do aparelho
  registrado_em timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  precisao_m real,
  velocidade_ms real,
  rumo_graus real,
  recebido_em timestamptz not null default now()
);
create index if not exists idx_campo_posicao_obra_quando on public.campo_posicao (obra_id, registrado_em);
create index if not exists idx_campo_posicao_aparelho
  on public.campo_posicao (obra_id, user_id, aparelho_id, registrado_em desc);
alter table public.campo_posicao enable row level security;
revoke all on public.campo_posicao from anon, authenticated;

-- a obra registra a posição dos aparelhos? (obra de conserva de empresa com a capacidade)
create or replace function public.fn_obra_registra_posicao(_obra_id uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from public.obras o
     where o.id = _obra_id
       and o.modalidade = 'conserva'
       and public.empresa_tem(o.empresa_id, 'posicao_aparelhos', false))
$function$;
revoke execute on function public.fn_obra_registra_posicao(uuid) from public, anon, authenticated;

-- o que o app precisa saber da obra para coletar
create or replace function public.campo_posicao_config(_obra_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  perform public.campo_assert(_obra_id);
  return jsonb_build_object(
    'ligado', public.fn_obra_registra_posicao(_obra_id) and public.auth_role() = 'apontador',
    'intervalo_s', 60,
    'distancia_m', 100);
end $function$;
revoke execute on function public.campo_posicao_config(uuid) from public, anon;
grant execute on function public.campo_posicao_config(uuid) to authenticated, service_role;

-- as posições do aparelho: [{ app_uuid, obra_id, aparelho_id, em (ms), lat, lng, precisao_m?, velocidade_ms?, rumo? }]
create or replace function public.campo_sync_posicoes(_registros jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_campo constant boolean := coalesce(public.auth_role() = 'apontador', false);
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_aceitos jsonb;
  v_rejeitados jsonb;
begin
  if v_user is null then
    raise exception 'Sem permissão para enviar posições';
  end if;
  if _registros is null or jsonb_typeof(_registros) <> 'array' then
    raise exception 'Envie a lista de posições';
  end if;
  if jsonb_array_length(_registros) > 500 then
    raise exception 'No máximo 500 posições por envio';
  end if;

  with lidos as materialized (
    select e.r, e.n,
           coalesce(e.r ->> 'app_uuid', '') ~ v_uuid
             and coalesce(e.r ->> 'obra_id', '') ~ v_uuid
             and coalesce(e.r ->> 'aparelho_id', '') ~ v_uuid
             and jsonb_typeof(e.r -> 'em') = 'number'
             and jsonb_typeof(e.r -> 'lat') = 'number'
             and jsonb_typeof(e.r -> 'lng') = 'number' as formato
      from jsonb_array_elements(_registros) with ordinality e(r, n)
  ), bem as materialized (
    select l.n,
           (l.r ->> 'app_uuid')::uuid as app_uuid,
           (l.r ->> 'obra_id')::uuid as obra_id,
           (l.r ->> 'aparelho_id')::uuid as aparelho_id,
           to_timestamp((l.r ->> 'em')::double precision / 1000.0) as em,
           (l.r ->> 'lat')::double precision as lat,
           (l.r ->> 'lng')::double precision as lng,
           case when jsonb_typeof(l.r -> 'precisao_m') = 'number'
                then least((l.r ->> 'precisao_m')::double precision, 100000)::real end as precisao_m,
           case when jsonb_typeof(l.r -> 'velocidade_ms') = 'number'
                then least((l.r ->> 'velocidade_ms')::double precision, 1000)::real end as velocidade_ms,
           case when jsonb_typeof(l.r -> 'rumo') = 'number'
                then least((l.r ->> 'rumo')::double precision, 360)::real end as rumo_graus
      from lidos l
     where l.formato
  ), obras as materialized (
    select o.obra_id,
           public.pode_lancar_producao(o.obra_id) as pode,
           public.fn_obra_registra_posicao(o.obra_id) as registra,
           -- a conta é de UMA equipe da obra (a de várias equipes não diz qual)
           (select case when count(*) = 1 then (array_agg(q.id))[1] end
              from public.equipe q
             where q.obra_id = o.obra_id and q.ativo and q.user_id = v_user) as equipe_id,
           (select en.id from public.encarregado en
             where en.obra_id = o.obra_id and en.ativo and en.user_id = v_user
             order by en.nome limit 1) as encarregado_id
      from (select distinct b.obra_id from bem b) o
  ), julgados as materialized (
    select l.n, l.r ->> 'app_uuid' as app_uuid_txt, b.app_uuid,
           case
             when not l.formato then 'Posição inválida'
             when not v_campo then 'Só a conta de campo registra a posição do aparelho'
             when not coalesce(o.pode, false) then 'Sem permissão para lançar nesta obra'
             when not coalesce(o.registra, false) then 'A obra não registra a posição dos aparelhos'
             when b.lat not between -90 and 90 or b.lng not between -180 and 180 then 'Posição inválida'
             when b.em > now() + interval '10 minutes' or b.em < now() - interval '45 days'
               then 'Posição fora do prazo de envio'
           end as motivo
      from lidos l
      left join bem b on b.n = l.n
      left join obras o on o.obra_id = b.obra_id
  ), gravadas as (
    insert into public.campo_posicao
      (app_uuid, obra_id, user_id, aparelho_id, equipe_id, encarregado_id, registrado_em, lat, lng,
       precisao_m, velocidade_ms, rumo_graus)
    select b.app_uuid, b.obra_id, v_user, b.aparelho_id, o.equipe_id, o.encarregado_id, b.em, b.lat, b.lng,
           b.precisao_m, b.velocidade_ms, b.rumo_graus
      from julgados j
      join bem b on b.n = j.n
      join obras o on o.obra_id = b.obra_id
     where j.motivo is null
    on conflict (app_uuid) do nothing
    returning 1
  )
  select coalesce((select jsonb_agg(j.app_uuid order by j.n) from julgados j where j.motivo is null), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('app_uuid', j.app_uuid_txt, 'motivo', j.motivo) order by j.n)
                     from julgados j where j.motivo is not null), '[]'::jsonb)
    into v_aceitos, v_rejeitados
    from (select count(*) from gravadas) g;

  return jsonb_build_object('aceitos', v_aceitos, 'rejeitados', v_rejeitados);
end $function$;
revoke execute on function public.campo_sync_posicoes(jsonb) from public, anon;
grant execute on function public.campo_sync_posicoes(jsonb) to authenticated, service_role;

-- o que a página Posições desenha num período (até 31 dias)
create or replace function public.posicoes_mapa(_obra_id uuid, _de timestamptz, _ate timestamptz)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_passo integer;
  v_dia_de date;
  v_dia_ate date;
  v jsonb;
begin
  -- quem acompanha a obra pelo escritório (não o cliente, nem a conta de campo)
  if auth.uid() is null or not public.pode_ver_acompanhamento(_obra_id) or public.auth_role() = 'cliente' then
    raise exception 'Sem permissão para ver as posições desta obra';
  end if;
  if not public.fn_obra_registra_posicao(_obra_id) then
    raise exception 'Esta obra não registra a posição dos aparelhos';
  end if;
  if _de is null or _ate is null or _ate <= _de then
    raise exception 'Informe o começo e o fim do período';
  end if;
  if _ate - _de > interval '31 days' then
    raise exception 'O período vai até 31 dias';
  end if;
  -- até um dia e meio vai a trilha inteira; acima disso, um ponto a cada passo (cerca de 2.000 por aparelho)
  v_passo := case when _ate - _de <= interval '36 hours' then 0
                  else ceil(extract(epoch from (_ate - _de)) / 2000.0)::integer end;
  v_dia_de := (_de at time zone 'America/Sao_Paulo')::date;
  v_dia_ate := (_ate at time zone 'America/Sao_Paulo')::date;

  select jsonb_build_object(
    'de', extract(epoch from _de)::bigint,
    'ate', extract(epoch from _ate)::bigint,
    'agora', extract(epoch from now())::bigint,
    'passo_s', v_passo,
    -- aparelhos com posição no período ou nos últimos 7 dias: a última posição conhecida e a trilha do período
    'aparelhos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.user_id::text || ':' || c.aparelho_id::text,
               'tipo', case when u.equipe_id is not null then 'equipe'
                            when u.encarregado_id is not null then 'encarregado' else 'usuario' end,
               'equipe_id', u.equipe_id,
               'encarregado_id', coalesce(u.encarregado_id, q.encarregado_id),
               'nome', coalesce(q.nome, en.nome, pf.nome, 'Aparelho'),
               'ultima', jsonb_build_array(extract(epoch from u.registrado_em)::bigint,
                                           round(u.lat::numeric, 6), round(u.lng::numeric, 6),
                                           round(u.precisao_m::numeric)),
               'pontos', coalesce(t.pontos, '[]'::jsonb))
             order by coalesce(q.nome, en.nome, pf.nome, 'Aparelho'), c.aparelho_id)
        from (select distinct p.user_id, p.aparelho_id
                from public.campo_posicao p
               where p.obra_id = _obra_id
                 and ((p.registrado_em >= _de and p.registrado_em <= _ate)
                      or p.registrado_em >= now() - interval '7 days')) c
        cross join lateral (
          select p.equipe_id, p.encarregado_id, p.registrado_em, p.lat, p.lng, p.precisao_m
            from public.campo_posicao p
           where p.obra_id = _obra_id and p.user_id = c.user_id and p.aparelho_id = c.aparelho_id
           order by p.registrado_em desc
           limit 1) u
        left join lateral (
          select jsonb_agg(jsonb_build_array(extract(epoch from r.registrado_em)::bigint,
                                             round(r.lat::numeric, 6), round(r.lng::numeric, 6))
                           order by r.registrado_em) as pontos
            from (select distinct on (coalesce(floor(extract(epoch from p.registrado_em) / nullif(v_passo, 0))::bigint, p.id))
                         p.registrado_em, p.lat, p.lng
                    from public.campo_posicao p
                   where p.obra_id = _obra_id and p.user_id = c.user_id and p.aparelho_id = c.aparelho_id
                     and p.registrado_em >= _de and p.registrado_em <= _ate
                   order by coalesce(floor(extract(epoch from p.registrado_em) / nullif(v_passo, 0))::bigint, p.id),
                            p.registrado_em) r) t on true
        left join public.equipe q on q.id = u.equipe_id
        left join public.encarregado en on en.id = u.encarregado_id
        left join public.profiles pf on pf.id = c.user_id), '[]'::jsonb),
    -- itens de demanda recebidos até o fim do período e ainda não atendidos antes dele
    'demandas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'numero', d.numero, 'tipo', d.tipo_nome, 'ordem', d.ordem,
               'titulo', nullif(btrim(concat_ws(' — ', nullif(btrim(d.elemento), ''), nullif(btrim(d.acao), ''))), ''),
               'servico', d.servico_nome, 'unidade', d.servico_unidade,
               'equipe_id', d.equipe_id, 'equipe', d.equipe_nome,
               'encarregado_id', q.encarregado_id,
               'trecho_id', d.trecho_id, 'trecho', d.trecho_nome,
               'pi', d.posicao_inicio_m, 'pf', d.posicao_fim_m,
               'km_ini', public.fn_posicao_para_km(d.posicao_inicio_m, t.marcador_valor_inicial,
                           t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido),
               'km_fim', public.fn_posicao_para_km(d.posicao_fim_m, t.marcador_valor_inicial,
                           t.unidade_espaco_padrao, t.unidade_custom_divisor_m, t.geometry_sentido),
               'lados', (select string_agg(coalesce(t.lado_rotulos ->> x.l, x.l), ' / ' order by x.o)
                           from unnest(d.lados) with ordinality x(l, o)),
               'recebida', extract(epoch from d.recebida_em)::bigint,
               'prazo', extract(epoch from d.prazo_efetivo)::bigint,
               'atendido', case when d.situacao = 'atendido' then extract(epoch from d.atendido_em)::bigint end,
               'lancamentos', coalesce((
                 select jsonb_agg(jsonb_build_array(extract(epoch from z.quando)::bigint, z.quantidade)
                                  order by z.quando)
                   from (select p.quantidade,
                                case when (p.created_at at time zone 'America/Sao_Paulo')::date = p.data
                                     then p.created_at
                                     else (p.data + time '17:00') at time zone 'America/Sao_Paulo' end as quando
                           from public.acompanhamento_producao p
                          where p.obra_id = _obra_id and p.demanda_item_id = d.id) z), '[]'::jsonb))
             order by d.recebida_em, d.numero, d.ordem)
        from public.vw_demanda_item d
        left join public.obra_trecho t on t.id = d.trecho_id
        left join public.equipe q on q.id = d.equipe_id
       where d.obra_id = _obra_id
         and d.situacao <> 'cancelado'
         and d.recebida_em <= _ate
         and (d.situacao <> 'atendido' or d.atendido_em >= _de)), '[]'::jsonb),
    -- trechos das semanas enviadas que tocam o período, com os lançamentos que contam para cada um
    -- (as condições são as de `vw_programacao_item_execucao`: mudou lá, muda aqui)
    'programacao', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'semana', i.semana_inicio,
               'servico', i.servico_nome, 'unidade', i.servico_unidade,
               'equipe_id', i.equipe_id, 'executor', i.executor_nome,
               'encarregado_id', q.encarregado_id,
               'trecho_id', i.trecho_id, 'trecho', i.trecho_nome,
               'pi', i.posicao_inicio_m, 'pf', i.posicao_fim_m,
               'km_ini', i.km_inicial, 'km_fim', i.km_final,
               'lados', i.lados_texto, 'n_lados', cardinality(i.lados),
               'medida', i.medida,
               'previsto', i.quantidade_prevista,
               'concluido', extract(epoch from i.concluido_em)::bigint,
               'demanda_item_id', i.demanda_item_id,
               'lancamentos', coalesce(l.lista, '[]'::jsonb))
             order by i.semana_inicio, i.ordem)
        from public.vw_programacao_item_execucao i
        left join public.equipe q on q.id = i.equipe_id
        cross join lateral (
          select least(i.posicao_inicio_m, coalesce(i.posicao_fim_m, i.posicao_inicio_m)) as lo,
                 greatest(i.posicao_inicio_m, coalesce(i.posicao_fim_m, i.posicao_inicio_m)) as hi,
                 abs(coalesce(i.posicao_fim_m, i.posicao_inicio_m) - i.posicao_inicio_m) as ext) x
        left join lateral (
          select jsonb_agg(jsonb_build_array(extract(epoch from z.quando)::bigint, round(z.q, 4), z.a, z.b, z.lado)
                           order by z.quando) as lista
            from (select case when (p.created_at at time zone 'America/Sao_Paulo')::date = p.data
                              then p.created_at
                              else (p.data + time '17:00') at time zone 'America/Sao_Paulo' end as quando,
                         p.quantidade * case
                           when i.item_orcamentario_id is null or p.programacao_item_id = i.id then 1
                           when i.trecho_tipo = 'area' or x.ext = 0 or p.posicao_inicio_m is null
                                or coalesce(p.posicao_fim_m, p.posicao_inicio_m) = p.posicao_inicio_m then 1
                           else greatest(0, least(greatest(p.posicao_inicio_m, p.posicao_fim_m), x.hi)
                                            - greatest(least(p.posicao_inicio_m, p.posicao_fim_m), x.lo))
                                / abs(p.posicao_fim_m - p.posicao_inicio_m)
                         end as q,
                         least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as a,
                         greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as b,
                         p.lado
                    from public.acompanhamento_producao p
                   where p.obra_id = i.obra_id
                     and case when i.item_orcamentario_id is not null then
                           p.item_orcamentario_id = i.item_orcamentario_id
                           and (p.programacao_item_id = i.id
                                or (p.programacao_item_id is null
                                    and p.trecho_id = i.trecho_id
                                    and p.data >= i.semana_inicio and p.data <= i.semana_fim
                                    and (i.equipamento_id is null or p.equipamento_id = i.equipamento_id)
                                    and (i.equipamento_id is not null or i.equipe_id is null
                                         or p.equipe_id = i.equipe_id)
                                    and (p.lado is null or cardinality(i.lados) = 0 or p.lado = any (i.lados))
                                    and (i.trecho_tipo = 'area' or p.posicao_inicio_m is null
                                         or (least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) <= x.hi
                                             and greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) >= x.lo))))
                         else
                           p.frente_id = i.frente_id
                           and p.trecho_id = i.trecho_id
                           and p.data >= i.semana_inicio and p.data <= i.semana_fim
                           and (i.equipamento_id is null or p.equipamento_id = i.equipamento_id)
                           and (i.equipamento_id is not null or i.equipe_id is null or p.equipe_id = i.equipe_id)
                           and (p.lado is null or cardinality(i.lados) = 0 or p.lado = any (i.lados))
                           and (i.trecho_tipo = 'area'
                                or (i.medida = 'extensao' and p.posicao_inicio_m < x.hi
                                    and coalesce(p.posicao_fim_m, p.posicao_inicio_m) > x.lo)
                                or (i.medida <> 'extensao' and p.posicao_inicio_m <= x.hi
                                    and coalesce(p.posicao_fim_m, p.posicao_inicio_m) >= x.lo))
                         end) z) l on true
       where i.obra_id = _obra_id
         and i.semana_situacao = 'enviada'
         and i.semana_inicio <= v_dia_ate
         and i.semana_fim >= v_dia_de), '[]'::jsonb)
  ) into v;
  return v;
end $function$;
revoke execute on function public.posicoes_mapa(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.posicoes_mapa(uuid, timestamptz, timestamptz) to authenticated, service_role;
