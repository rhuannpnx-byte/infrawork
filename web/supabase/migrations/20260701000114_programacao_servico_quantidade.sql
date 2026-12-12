-- 0114 · Programação com serviço e quantidade (fase 4 do app de campo por tarefas)
--
-- O item da programação nasce ligado a um serviço. Com o serviço dá para calcular a quantidade prevista (extensão ×
-- lados, ou a área cadastrada em Locais e serviços) e medir o avanço pela quantidade lançada, no web, no dashboard e
-- no app. A equipe passa a concluir o trecho pelo app e a foto e a produção ficam ligadas a ele.
--
--   * programacao_item: item_orcamentario_id, quantidade_prevista, quantidade_manual, concluido_em, concluido_por;
--   * acompanhamento_producao e acompanhamento_foto: programacao_item_id;
--   * fn_programacao_item_previsto (interna) e programacao_item_prever (a prévia do diálogo);
--   * vw_programacao_item_execucao: serviço, previsto, executado, avanço (uma regra só) e concluído;
--   * vw_programacao_semana_resumo: itens concluídos pela mesma regra e o avanço médio dos itens;
--   * salvar, copiar, sugerir e "trazer o que faltou" levam o serviço e a quantidade; enviar confere o serviço;
--   * campo_programacao manda o serviço, o previsto, o executado, os lançamentos ligados e as fotos, e não manda o trecho concluído na obra
--     montada pelo organograma; campo_sync_producao e campo_registrar_foto aceitam o trecho programado;
--   * campo_sync_programacao (nova): a equipe conclui o trecho pelo app; programacao_item_reabrir desfaz.

-- ── 1. Colunas ───────────────────────────────────────────────────────────────────────────────────────────────

alter table public.programacao_item
  add column if not exists item_orcamentario_id uuid references public.item_orcamentario(id) on delete set null,
  add column if not exists quantidade_prevista numeric,
  add column if not exists quantidade_manual boolean not null default false,
  add column if not exists concluido_em timestamptz,
  add column if not exists concluido_por uuid references public.profiles(id) on delete set null;

comment on column public.programacao_item.item_orcamentario_id is
  'O serviço programado. Na obra montada pelo organograma é obrigatório no item novo ou editado e sai do pacote do tipo da equipe.';
comment on column public.programacao_item.quantidade_prevista is
  'Quantidade prevista, na unidade do serviço. Calculada (extensão × lados, ou a área de Locais e serviços) ou digitada.';
comment on column public.programacao_item.quantidade_manual is
  'true = a quantidade prevista foi digitada pelo planejador e não é recalculada.';
comment on column public.programacao_item.concluido_em is
  'Quando a equipe concluiu o trecho pelo app (vale mesmo abaixo de 100%: a área real era menor que a prevista).';

alter table public.acompanhamento_producao
  add column if not exists programacao_item_id uuid references public.programacao_item(id) on delete set null;
alter table public.acompanhamento_foto
  add column if not exists programacao_item_id uuid references public.programacao_item(id) on delete set null;

create index if not exists idx_programacao_item_servico on public.programacao_item (item_orcamentario_id)
  where item_orcamentario_id is not null;
create index if not exists idx_acomp_producao_programacao_item on public.acompanhamento_producao (programacao_item_id)
  where programacao_item_id is not null;
create index if not exists idx_acomp_foto_programacao_item on public.acompanhamento_foto (programacao_item_id)
  where programacao_item_id is not null;

-- ── 2. Quantidade prevista ───────────────────────────────────────────────────────────────────────────────────

-- Serviço medido por extensão (m, km): extensão do trecho × número de lados. Serviço medido por área (m², ha): a soma
-- das quantidades cadastradas em Locais e serviços no trecho e nos lados (as do serviço; sem elas, as gerais do local).
-- O resto (contagem, volume, área sem cadastro) não tem como calcular: fica para o planejador digitar.
create or replace function public.fn_programacao_item_previsto(_i public.programacao_item)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_un text;
  v_tipo text;
  v_lo numeric;
  v_hi numeric;
  v_area numeric;
  v_do_servico boolean;
begin
  if _i.item_orcamentario_id is null or _i.trecho_id is null or _i.posicao_inicio_m is null then return null; end if;
  -- a unidade do serviço é a do catálogo (a mesma que o app usa para lançar)
  select translate(lower(btrim(coalesce(sv.unidade, io.unidade_referencia, io.unidade, ''))), '²³. ', '23') into v_un
    from public.item_orcamentario io
    left join public.servico sv on sv.id = io.servico_id
   where io.id = _i.item_orcamentario_id;
  select t.tipo into v_tipo from public.obra_trecho t where t.id = _i.trecho_id;
  if v_tipo is distinct from 'eixo' then return null; end if;
  v_lo := least(_i.posicao_inicio_m, coalesce(_i.posicao_fim_m, _i.posicao_inicio_m));
  v_hi := greatest(_i.posicao_inicio_m, coalesce(_i.posicao_fim_m, _i.posicao_inicio_m));
  if v_hi <= v_lo then return null; end if;
  if v_un in ('m', 'km') then
    return round((v_hi - v_lo) * greatest(coalesce(cardinality(_i.lados), 0), 1) / case v_un when 'km' then 1000 else 1 end, 4);
  end if;
  if v_un in ('m2', 'ha') then
    v_do_servico := exists (select 1 from public.obra_trecho_memoria m
                             where m.trecho_id = _i.trecho_id and m.item_orcamentario_id = _i.item_orcamentario_id);
    select sum(m.area_m2 * (least(m.posicao_fim_m, v_hi) - greatest(m.posicao_inicio_m, v_lo))
               / (m.posicao_fim_m - m.posicao_inicio_m))
      into v_area
      from public.obra_trecho_memoria m
     where m.trecho_id = _i.trecho_id
       and case when v_do_servico then m.item_orcamentario_id = _i.item_orcamentario_id
                else m.item_orcamentario_id is null end
       and m.posicao_fim_m > m.posicao_inicio_m
       and m.posicao_inicio_m < v_hi and m.posicao_fim_m > v_lo
       and (coalesce(cardinality(_i.lados), 0) = 0 or m.lado is null or m.lado = any(_i.lados));
    if coalesce(v_area, 0) <= 0 then return null; end if;
    return round(v_area / case v_un when 'ha' then 10000 else 1 end, 4);
  end if;
  return null;
end $$;

revoke execute on function public.fn_programacao_item_previsto(public.programacao_item) from public, anon, authenticated;

-- A prévia do diálogo do item: a quantidade que o sistema calcularia para o serviço, o trecho e os lados escolhidos.
create or replace function public.programacao_item_prever(_obra_id uuid, _item jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  i public.programacao_item;
  v_un text;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem permissão para ver a programação desta obra' using errcode = '42501';
  end if;
  i.obra_id := _obra_id;
  i.item_orcamentario_id := nullif(_item->>'item_orcamentario_id', '')::uuid;
  i.trecho_id := nullif(_item->>'trecho_id', '')::uuid;
  i.posicao_inicio_m := nullif(_item->>'posicao_inicio_m', '')::numeric;
  i.posicao_fim_m := nullif(_item->>'posicao_fim_m', '')::numeric;
  i.lados := coalesce((select array_agg(upper(btrim(x)))
                         from jsonb_array_elements_text(case when jsonb_typeof(_item->'lados') = 'array'
                                                             then _item->'lados' else '[]'::jsonb end) x), '{}');
  select coalesce(sv.unidade, io.unidade_referencia, io.unidade) into v_un
    from public.item_orcamentario io
    left join public.servico sv on sv.id = io.servico_id
   where io.id = i.item_orcamentario_id and io.obra_id = _obra_id;
  if not found
     or not exists (select 1 from public.obra_trecho t where t.id = i.trecho_id and t.obra_id = _obra_id) then
    return jsonb_build_object('quantidade', null, 'unidade', v_un);
  end if;
  return jsonb_build_object('quantidade', public.fn_programacao_item_previsto(i), 'unidade', v_un);
end $$;

-- ── 3. Gatilho do item: serviço do pacote, quantidade prevista e o concluir da equipe ─────────────────────────

CREATE OR REPLACE FUNCTION public.fn_programacao_item_antes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sem record;
  v_fr record;
  v_eq record;
  v_equipe record;
  tr record;
  v_lado text;
  v_srv record;
begin
  if public.excluindo_obra() then return new; end if;
  if tg_op = 'INSERT' or new.semana_id is distinct from old.semana_id then
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
    if v_sem.obra_id is null then raise exception 'Semana da programação inexistente'; end if;
    if tg_op = 'UPDATE' and v_sem.obra_id <> old.obra_id then raise exception 'O item não muda de obra'; end if;
    new.obra_id := v_sem.obra_id;
  elsif new.obra_id is distinct from old.obra_id then
    raise exception 'O item não muda de obra';
  else
    select obra_id, inicio, situacao into v_sem from public.programacao_semana where id = new.semana_id;
  end if;

  -- cascata que só zera equipe, equipamento ou item de demanda excluídos
  if tg_op = 'UPDATE'
     and (new.equipe_id, new.equipamento_id, new.demanda_item_id, new.item_orcamentario_id)
         is distinct from (old.equipe_id, old.equipamento_id, old.demanda_item_id, old.item_orcamentario_id)
     and (new.equipe_id is not distinct from old.equipe_id
          or (new.equipe_id is null and not exists (select 1 from public.equipe where id = old.equipe_id)))
     and (new.equipamento_id is not distinct from old.equipamento_id
          or (new.equipamento_id is null and not exists (select 1 from public.obra_equipamento where id = old.equipamento_id)))
     and (new.demanda_item_id is not distinct from old.demanda_item_id
          or (new.demanda_item_id is null and not exists (select 1 from public.demanda_item where id = old.demanda_item_id)))
     and (new.item_orcamentario_id is not distinct from old.item_orcamentario_id
          or (new.item_orcamentario_id is null
              and not exists (select 1 from public.item_orcamentario where id = old.item_orcamentario_id)))
     and (new.semana_id, new.frente_id, new.trecho_id, new.lados, new.posicao_inicio_m, new.posicao_fim_m, new.dias,
          new.area, new.interdicao, new.obs, new.ordem, new.quantidade_prevista, new.quantidade_manual,
          new.concluido_em, new.concluido_por)
         is not distinct from
         (old.semana_id, old.frente_id, old.trecho_id, old.lados, old.posicao_inicio_m, old.posicao_fim_m, old.dias,
          old.area, old.interdicao, old.obs, old.ordem, old.quantidade_prevista, old.quantidade_manual,
          old.concluido_em, old.concluido_por) then
    new.updated_at := now();
    return new;
  end if;
  -- a equipe concluiu o trecho pelo app (ou o escritório reabriu): só isso muda, e vale na semana já enviada
  if tg_op = 'UPDATE'
     and (new.concluido_em, new.concluido_por) is distinct from (old.concluido_em, old.concluido_por)
     and (new.semana_id, new.frente_id, new.equipe_id, new.equipamento_id, new.trecho_id, new.lados,
          new.posicao_inicio_m, new.posicao_fim_m, new.dias, new.area, new.interdicao, new.obs, new.ordem,
          new.demanda_item_id, new.item_orcamentario_id, new.quantidade_prevista, new.quantidade_manual)
         is not distinct from
         (old.semana_id, old.frente_id, old.equipe_id, old.equipamento_id, old.trecho_id, old.lados,
          old.posicao_inicio_m, old.posicao_fim_m, old.dias, old.area, old.interdicao, old.obs, old.ordem,
          old.demanda_item_id, old.item_orcamentario_id, old.quantidade_prevista, old.quantidade_manual) then
    new.updated_at := now();
    return new;
  end if;

  if v_sem.situacao = 'enviada' then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if tg_op = 'UPDATE' and new.semana_id <> old.semana_id
     and exists (select 1 from public.programacao_semana where id = old.semana_id and situacao = 'enviada') then
    raise exception 'O item é de uma programação já enviada: reabra-a para alterar';
  end if;

  -- textos, lados e dias normalizados
  new.area := coalesce(nullif(btrim(new.area), ''), 'Conservação');
  new.interdicao := nullif(btrim(new.interdicao), '');
  new.obs := nullif(btrim(new.obs), '');
  select l into v_lado from (select upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s
   where l not in ('LD', 'CC', 'LE') limit 1;
  if v_lado is not null then raise exception 'Lado inválido: % (use LD, CC ou LE)', v_lado; end if;
  select coalesce(array_agg(l order by array_position(array['LD', 'CC', 'LE'], l)), '{}') into new.lados
    from (select distinct upper(btrim(x)) as l from unnest(new.lados) x where nullif(btrim(x), '') is not null) s;
  if exists (select 1 from unnest(new.dias) d where d < 1 or d > 7) then
    raise exception 'Dia da semana inválido: % (1 = segunda … 7 = domingo)',
      (select d from unnest(new.dias) d where d < 1 or d > 7 limit 1);
  end if;
  select coalesce(array_agg(d order by d), '{}') into new.dias
    from (select distinct d from unnest(new.dias) d where d is not null) s;
  if cardinality(new.dias) = 7 then new.dias := '{}'; end if;

  -- frente e executor
  if tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id or new.equipe_id is distinct from old.equipe_id
     or new.equipamento_id is distinct from old.equipamento_id then
    select f.obra_id, f.nome, f.executor, f.ativa into v_fr from public.obra_frente f where f.id = new.frente_id;
    if v_fr.obra_id is null or v_fr.obra_id <> new.obra_id then raise exception 'Frente de outra obra'; end if;
    if not v_fr.ativa and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id) then
      raise exception 'A frente "%" está inativa', v_fr.nome;
    end if;
    if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id) then
      select q.obra_id, q.nome, q.ativo into v_equipe from public.equipe q where q.id = new.equipe_id;
      if v_equipe.obra_id is null or v_equipe.obra_id <> new.obra_id then raise exception 'Equipe de outra obra'; end if;
      if not v_equipe.ativo then raise exception 'A equipe "%" está inativa', v_equipe.nome; end if;
    end if;
    if new.equipamento_id is not null and (tg_op = 'INSERT' or new.equipamento_id is distinct from old.equipamento_id) then
      select e.obra_id, e.apelido, e.ativo, e.equipe_id into v_eq from public.obra_equipamento e where e.id = new.equipamento_id;
      if v_eq.obra_id is null or v_eq.obra_id <> new.obra_id then raise exception 'Equipamento de outra obra'; end if;
      if not v_eq.ativo then raise exception 'O equipamento "%" está inativo nesta obra', v_eq.apelido; end if;
      -- sem equipe informada, vale a do equipamento
      if new.equipe_id is null then new.equipe_id := v_eq.equipe_id; end if;
    end if;
    if new.equipe_id is null and public.fn_obra_tem_organograma(new.obra_id) then
      raise exception 'Escolha a equipe do item da programação (a obra distribui o trabalho pelas equipes do organograma)';
    end if;
    -- no organograma a equipe basta (o tipo dela é a frente e ela tem os seus equipamentos)
    if v_fr.executor = 'equipamento' and new.equipamento_id is null and new.equipe_id is not null
       and not exists (select 1 from public.equipe q where q.id = new.equipe_id and q.frente_id = new.frente_id) then
      raise exception 'A frente "%" é executada por equipamento: escolha o equipamento (a equipe vem dele)', v_fr.nome;
    end if;
    if v_fr.executor = 'equipe' and new.equipamento_id is not null then
      raise exception 'A frente "%" é executada por equipe: escolha a equipe, não o equipamento', v_fr.nome;
    end if;
  end if;

  -- local, posição e lados
  if tg_op = 'INSERT' or new.trecho_id is distinct from old.trecho_id
     or new.posicao_inicio_m is distinct from old.posicao_inicio_m or new.posicao_fim_m is distinct from old.posicao_fim_m
     or new.lados is distinct from old.lados then
    select t.id, t.obra_id, t.nome, t.tipo, t.comprimento_m, t.lado_rotulos into tr
      from public.obra_trecho t where t.id = new.trecho_id;
    if tr.id is null or tr.obra_id <> new.obra_id then raise exception 'Local de outra obra'; end if;
    if tr.tipo = 'area' then
      new.posicao_inicio_m := null;
      new.posicao_fim_m := null;
    else
      if new.posicao_inicio_m is null and new.posicao_fim_m is not null then
        new.posicao_inicio_m := new.posicao_fim_m;
        new.posicao_fim_m := null;
      end if;
      if new.posicao_inicio_m is null then
        raise exception 'Informe o km inicial do item no local "%"', tr.nome;
      end if;
      if new.posicao_fim_m = new.posicao_inicio_m then new.posicao_fim_m := null; end if;
      if least(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) < -0.005
         or greatest(new.posicao_inicio_m, coalesce(new.posicao_fim_m, new.posicao_inicio_m)) > tr.comprimento_m + 0.005 then
        raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
      end if;
    end if;
    if tr.lado_rotulos is null then
      if cardinality(new.lados) > 0 then
        raise exception 'O local "%" não tem lados: deixe os lados do item vazios', tr.nome;
      end if;
    else
      if cardinality(new.lados) = 0 then
        raise exception 'Informe ao menos um lado do item: o local "%" tem %', tr.nome,
          (select string_agg(k || ' (' || (tr.lado_rotulos ->> k) || ')', ', '
                             order by array_position(array['LD', 'CC', 'LE'], k))
             from jsonb_object_keys(tr.lado_rotulos) k);
      end if;
      foreach v_lado in array new.lados loop
        if not (tr.lado_rotulos ? v_lado) then
          raise exception 'O local "%" não tem o lado %', tr.nome, v_lado;
        end if;
      end loop;
    end if;
  end if;

  if new.demanda_item_id is not null and (tg_op = 'INSERT' or new.demanda_item_id is distinct from old.demanda_item_id)
     and not exists (select 1 from public.demanda_item i where i.id = new.demanda_item_id and i.obra_id = new.obra_id) then
    raise exception 'Item de demanda de outra obra';
  end if;
  -- serviço: da obra e, quando o tipo da equipe tem pacote, do pacote dele (a mesma regra do item de demanda)
  if new.item_orcamentario_id is not null
     and (tg_op = 'INSERT' or new.item_orcamentario_id is distinct from old.item_orcamentario_id
          or new.frente_id is distinct from old.frente_id) then
    select io.obra_id, io.descricao into v_srv from public.item_orcamentario io where io.id = new.item_orcamentario_id;
    if v_srv.obra_id is distinct from new.obra_id then raise exception 'Serviço de outra obra'; end if;
    if exists (select 1 from public.obra_frente_servico s where s.frente_id = new.frente_id)
       and not exists (select 1 from public.obra_frente_servico s
                        where s.frente_id = new.frente_id and s.item_orcamentario_id = new.item_orcamentario_id) then
      raise exception 'O serviço "%" não está no pacote do tipo "%" (a equipe do item lança só os serviços do tipo dela)',
        v_srv.descricao, (select nome from public.obra_frente where id = new.frente_id);
    end if;
  end if;
  -- organograma: o item novo ou editado leva o serviço (dele saem a quantidade prevista e o avanço). O item copiado
  -- de uma semana antiga pode vir sem ele: fica marcado na tela e a semana não é enviada assim
  if new.item_orcamentario_id is null and public.fn_obra_tem_organograma(new.obra_id)
     and coalesce(current_setting('infrawork.programacao_copia', true), '') <> '1' then
    raise exception 'Escolha o serviço do item da programação (o avanço do trecho é medido pela quantidade dele)';
  end if;
  -- quantidade prevista: a digitada vale; sem ela, a calculada pelo serviço, pelo trecho e pelos lados
  if new.quantidade_prevista is not null and new.quantidade_prevista < 0 then
    raise exception 'A quantidade prevista não pode ser negativa';
  end if;
  if new.quantidade_manual and new.quantidade_prevista is null then new.quantidade_manual := false; end if;
  if not new.quantidade_manual then
    new.quantidade_prevista := public.fn_programacao_item_previsto(new);
  end if;
  new.updated_at := now();
  return new;
end
$function$;

-- ── 4. Views: o avanço do item numa regra só ─────────────────────────────────────────────────────────────────

-- As colunas novas entram no fim (create or replace não reordena). `avanco_percentual` é o que a tela, o dashboard e o
-- app mostram; `concluido` é a regra única de "cumprido" (antes o web usava 99,5% e o banco 99,95%).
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
                  WHERE p.obra_id = i.obra_id AND p.frente_id = i.frente_id AND p.trecho_id = i.trecho_id AND p.data >= s.inicio AND p.data <= (s.inicio + 6) AND (i.equipamento_id IS NULL OR p.equipamento_id = i.equipamento_id) AND (i.equipamento_id IS NOT NULL OR i.equipe_id IS NULL OR p.equipe_id = i.equipe_id) AND (p.lado IS NULL OR cardinality(i.lados) = 0 OR (p.lado = ANY (i.lados))) AND (t.tipo = 'area'::text OR x.medida = 'extensao'::text AND p.posicao_inicio_m < x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) > x.lo OR x.medida <> 'extensao'::text AND p.posicao_inicio_m <= x.hi AND COALESCE(p.posicao_fim_m, p.posicao_inicio_m) >= x.lo)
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
     -- a quantidade lançada do serviço: o que a equipe ligou ao trecho pelo app, mais o lançamento solto do mesmo
     -- serviço e executor dentro do trecho na semana (na proporção do que caiu dentro dele)
     LEFT JOIN LATERAL ( SELECT sum(z.q) AS executada,
            count(*) AS n
           FROM ( SELECT p.quantidade *
                        CASE
                            WHEN p.programacao_item_id = i.id THEN 1::numeric
                            WHEN t.tipo = 'area'::text OR x.ext = 0::numeric OR p.posicao_inicio_m IS NULL OR COALESCE(p.posicao_fim_m, p.posicao_inicio_m) = p.posicao_inicio_m THEN 1::numeric
                            ELSE GREATEST(0::numeric, LEAST(GREATEST(p.posicao_inicio_m, p.posicao_fim_m), x.hi) - GREATEST(LEAST(p.posicao_inicio_m, p.posicao_fim_m), x.lo)) / abs(p.posicao_fim_m - p.posicao_inicio_m)
                        END AS q
                   FROM acompanhamento_producao p
                  WHERE p.obra_id = i.obra_id AND p.item_orcamentario_id = i.item_orcamentario_id AND (p.programacao_item_id = i.id OR p.programacao_item_id IS NULL AND p.trecho_id = i.trecho_id AND p.data >= s.inicio AND p.data <= (s.inicio + 6) AND (i.equipamento_id IS NULL OR p.equipamento_id = i.equipamento_id) AND (i.equipamento_id IS NOT NULL OR i.equipe_id IS NULL OR p.equipe_id = i.equipe_id) AND (p.lado IS NULL OR cardinality(i.lados) = 0 OR (p.lado = ANY (i.lados))) AND (t.tipo = 'area'::text OR p.posicao_inicio_m IS NULL OR LEAST(p.posicao_inicio_m, COALESCE(p.posicao_fim_m, p.posicao_inicio_m)) <= x.hi AND GREATEST(p.posicao_inicio_m, COALESCE(p.posicao_fim_m, p.posicao_inicio_m)) >= x.lo))) z) qx ON i.item_orcamentario_id IS NOT NULL
     -- o avanço do item, numa regra só: concluído pela equipe; a quantidade lançada sobre a prevista; sem quantidade,
     -- o trecho coberto; sem trecho, ter lançamento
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

-- O resumo da semana: concluídos pela regra do item e o avanço médio dos itens (serviços de unidades diferentes não
-- se somam; cada item vale o seu percentual).
create or replace view public.vw_programacao_semana_resumo with (security_invoker = true) as

 SELECT s.id,
    s.obra_id,
    s.inicio,
    s.inicio + 6 AS fim,
    s.situacao,
    s.enviada_em,
    s.enviada_por,
    pr.nome AS enviada_por_nome,
    s.obs,
    s.inicio = date_trunc('week'::text, (now() AT TIME ZONE 'America/Sao_Paulo'::text))::date AS semana_atual,
    COALESCE(r.itens, 0::bigint) AS itens,
    COALESCE(r.itens_com_execucao, 0::bigint) AS itens_com_execucao,
    COALESCE(r.itens_concluidos, 0::bigint) AS itens_concluidos,
    r.extensao_programada_m,
    r.extensao_executada_m,
    r.percentual_executado,
    COALESCE(r.lancamentos, 0::numeric) AS lancamentos,
    COALESCE(r.frentes, '[]'::jsonb) AS frentes,
    s.created_at,
    s.updated_at,
    r.avanco_percentual
   FROM programacao_semana s
     LEFT JOIN profiles pr ON pr.id = s.enviada_por
     LEFT JOIN LATERAL ( WITH v AS MATERIALIZED (
                 SELECT v0.id,
                    v0.semana_id,
                    v0.obra_id,
                    v0.semana_inicio,
                    v0.semana_fim,
                    v0.semana_situacao,
                    v0.ordem,
                    v0.frente_id,
                    v0.frente_nome,
                    v0.frente_layout,
                    v0.frente_executor,
                    v0.frente_ordem,
                    v0.equipamento_id,
                    v0.equipamento_apelido,
                    v0.equipe_id,
                    v0.equipe_nome,
                    v0.executor_nome,
                    v0.trecho_id,
                    v0.trecho_nome,
                    v0.trecho_tipo,
                    v0.trecho_unidade,
                    v0.lados,
                    v0.lados_rotulos,
                    v0.lados_texto,
                    v0.posicao_inicio_m,
                    v0.posicao_fim_m,
                    v0.km_inicial,
                    v0.km_final,
                    v0.dias,
                    v0.area,
                    v0.interdicao,
                    v0.obs,
                    v0.demanda_item_id,
                    v0.demanda_tipo,
                    v0.demanda_numero,
                    v0.demanda_situacao,
                    v0.medida,
                    v0.extensao_programada_m,
                    v0.extensao_executada_m,
                    v0.percentual_executado,
                    v0.lancamentos,
                    v0.ultimo_lancamento,
                    v0.created_at,
                    v0.updated_at,
                    v0.avanco_percentual,
                    v0.concluido
                   FROM vw_programacao_item_execucao v0
                  WHERE v0.semana_id = s.id
                )
         SELECT count(*) AS itens,
            count(*) FILTER (WHERE v.lancamentos > 0) AS itens_com_execucao,
            count(*) FILTER (WHERE v.concluido) AS itens_concluidos,
            round(avg(v.avanco_percentual), 1) AS avanco_percentual,
            sum(v.extensao_programada_m) AS extensao_programada_m,
            sum(v.extensao_executada_m) AS extensao_executada_m,
            round(100::numeric * sum(v.extensao_executada_m) / NULLIF(sum(v.extensao_programada_m), 0::numeric), 1) AS percentual_executado,
            sum(v.lancamentos) AS lancamentos,
            ( SELECT jsonb_agg(jsonb_build_object('frente_id', g.frente_id, 'frente_nome', g.frente_nome, 'itens', g.itens, 'itens_com_execucao', g.com, 'extensao_programada_m', g.prog, 'extensao_executada_m', g.exe, 'percentual_executado', round(100::numeric * g.exe / NULLIF(g.prog, 0::numeric), 1), 'lancamentos', g.lanc, 'avanco_percentual', g.avanco, 'itens_concluidos', g.conc) ORDER BY g.frente_ordem, g.frente_nome) AS jsonb_agg
                   FROM ( SELECT v_1.frente_id,
                            v_1.frente_nome,
                            v_1.frente_ordem,
                            count(*) AS itens,
                            count(*) FILTER (WHERE v_1.lancamentos > 0) AS com,
                            sum(v_1.extensao_programada_m) AS prog,
                            sum(v_1.extensao_executada_m) AS exe,
                            sum(v_1.lancamentos) AS lanc,
                            round(avg(v_1.avanco_percentual), 1) AS avanco,
                            count(*) FILTER (WHERE v_1.concluido) AS conc
                           FROM v v_1
                          GROUP BY v_1.frente_id, v_1.frente_nome, v_1.frente_ordem) g) AS frentes
           FROM v) r ON true;

-- ── 5. Salvar, copiar, sugerir, trazer o que faltou e enviar ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.programacao_salvar(_obra_id uuid, _dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_inicio date;
  v_txt text;
  v_sem record;
  it jsonb;
  n bigint;
  v_item uuid;
  v_ord integer;
  -- o item de demanda (id, obra, local, lado, posições, frente e equipe)
  v_dem uuid;
  v_dem_obra uuid;
  v_dem_trecho uuid;
  v_dem_lado text[];
  v_dem_pi numeric;
  v_dem_pf numeric;
  v_dem_frente uuid;
  v_dem_equipe uuid;
  v_dem_srv uuid;
  v_trecho uuid;
  v_tr record;
  v_pi numeric;
  v_pf numeric;
  v_kmi numeric;
  v_kmf numeric;
  v_pos boolean;
  v_lados text[];
  v_tok text;
  v_cod text;
  v_dias smallint[];
  v_frente uuid;
  v_exec text;
  v_msg text;
  v_code text;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then
    raise exception 'Mande a programação como um objeto { inicio, obs?, itens }';
  end if;
  v_id := nullif(_dados->>'id', '')::uuid;
  v_txt := nullif(btrim(_dados->>'inicio'), '');
  if v_txt is not null then
    begin
      v_inicio := case when v_txt ~ '^\d{1,2}/\d{1,2}/\d{4}$' then to_date(v_txt, 'DD/MM/YYYY') else v_txt::date end;
    exception when others then
      raise exception 'Data inválida: % (use AAAA-MM-DD ou DD/MM/AAAA)', v_txt;
    end;
    if extract(isodow from v_inicio) <> 1 then
      raise exception '%', public.fn_programacao_segunda_msg(v_inicio);
    end if;
  end if;

  if v_id is not null then
    select id, inicio, situacao into v_sem from public.programacao_semana where id = v_id and obra_id = _obra_id;
    if v_sem.id is null then raise exception 'Semana da programação não encontrada nesta obra'; end if;
  else
    if v_inicio is null then raise exception 'Informe o início da semana (a segunda-feira, AAAA-MM-DD)'; end if;
    select id, inicio, situacao into v_sem from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio;
    if v_sem.id is null then
      insert into public.programacao_semana (obra_id, inicio) values (_obra_id, v_inicio)
      returning id, inicio, situacao into v_sem;
    end if;
    v_id := v_sem.id;
  end if;
  if v_sem.situacao = 'enviada'
     and ((v_inicio is not null and v_inicio <> v_sem.inicio) or _dados ? 'obs'
          or (jsonb_typeof(_dados->'itens') = 'array' and jsonb_array_length(_dados->'itens') > 0)) then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_sem.inicio, 'DD/MM/YYYY');
  end if;
  if v_inicio is not null and v_inicio <> v_sem.inicio then
    if exists (select 1 from public.programacao_semana where obra_id = _obra_id and inicio = v_inicio) then
      raise exception 'Já existe a programação da semana de % nesta obra', to_char(v_inicio, 'DD/MM/YYYY');
    end if;
    update public.programacao_semana set inicio = v_inicio where id = v_id;
  end if;
  if _dados ? 'obs' then
    update public.programacao_semana set obs = _dados->>'obs' where id = v_id;
  end if;

  if _dados ? 'itens' and _dados->'itens' <> 'null'::jsonb then
    if jsonb_typeof(_dados->'itens') <> 'array' then raise exception 'itens deve ser a lista dos itens da semana'; end if;
    if jsonb_array_length(_dados->'itens') > 1000 then raise exception 'Até 1.000 itens por semana'; end if;
    select coalesce(max(ordem), 0) into v_ord from public.programacao_item where semana_id = v_id;
    for it, n in select e.v, e.ord from jsonb_array_elements(_dados->'itens') with ordinality as e(v, ord) loop
      begin
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_item := nullif(it->>'id', '')::uuid;
        if coalesce((it->>'remover')::boolean, false) then
          if v_item is null then raise exception 'para remover, informe o id do item'; end if;
          delete from public.programacao_item where id = v_item and semana_id = v_id;
          if not found then raise exception 'item não encontrado nesta semana'; end if;
          continue;
        end if;
        if v_item is not null and not exists (select 1 from public.programacao_item where id = v_item and semana_id = v_id) then
          raise exception 'item não encontrado nesta semana';
        end if;

        -- a demanda que o item vai atender (no item novo sem local, ela dá o local, o km, o lado, a frente e a equipe)
        v_dem := null; v_dem_obra := null; v_dem_trecho := null; v_dem_lado := null;
        v_dem_pi := null; v_dem_pf := null; v_dem_frente := null; v_dem_equipe := null; v_dem_srv := null;
        if nullif(it->>'demanda_item_id', '') is not null then
          select di.id, di.obra_id, di.trecho_id, di.lados, di.posicao_inicio_m, di.posicao_fim_m, di.frente_id, di.equipe_id,
                 di.item_orcamentario_id
            into v_dem, v_dem_obra, v_dem_trecho, v_dem_lado, v_dem_pi, v_dem_pf, v_dem_frente, v_dem_equipe, v_dem_srv
            from public.demanda_item di where di.id = (it->>'demanda_item_id')::uuid;
          if v_dem is null or v_dem_obra <> _obra_id then raise exception 'Item de demanda de outra obra'; end if;
        end if;

        -- local e posição: metros internos ou o km na unidade do local
        v_trecho := case when it ? 'trecho_id' then nullif(it->>'trecho_id', '')::uuid
                         when v_item is not null then (select trecho_id from public.programacao_item where id = v_item)
                         else v_dem_trecho end;
        v_pi := nullif(it->>'posicao_inicio_m', '')::numeric;
        v_pf := nullif(it->>'posicao_fim_m', '')::numeric;
        v_kmi := nullif(it->>'km_inicial', '')::numeric;
        v_kmf := nullif(it->>'km_final', '')::numeric;
        v_pos := it ? 'posicao_inicio_m' or it ? 'posicao_fim_m' or v_kmi is not null or v_kmf is not null;
        if v_pi is null and v_pf is null and (v_kmi is not null or v_kmf is not null) and v_trecho is not null then
          v_pi := public.fn_trecho_posicao_km(v_trecho, v_kmi);
          v_pf := public.fn_trecho_posicao_km(v_trecho, v_kmf);
        end if;
        if v_item is null and not v_pos and not (it ? 'trecho_id') and v_dem is not null then
          v_pi := v_dem_pi;
          v_pf := v_dem_pf;
          v_pos := true;
        end if;

        -- lados: códigos ou o nome do lado no local; lista ou texto separado por "/", "," ou ";"
        v_lados := null;
        if it ? 'lados' and it->'lados' <> 'null'::jsonb then
          select t.nome, t.lado_rotulos into v_tr from public.obra_trecho t where t.id = v_trecho;
          v_lados := '{}';
          for v_tok in
            select btrim(x) from (
              select jsonb_array_elements_text(it->'lados') as x where jsonb_typeof(it->'lados') = 'array'
              union all
              select regexp_split_to_table(it->>'lados', '\s*[/,;]\s*') where jsonb_typeof(it->'lados') = 'string') s
             where nullif(btrim(x), '') is not null
          loop
            v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
            if v_cod is null and v_tr.lado_rotulos is not null then
              select key into v_cod from jsonb_each_text(v_tr.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
            end if;
            if v_cod is null then
              raise exception 'O local "%" não tem o lado "%" (use LD, CC ou LE%)', coalesce(v_tr.nome, '?'), v_tok,
                coalesce(', ou ' || (select string_agg(value, ', ') from jsonb_each_text(v_tr.lado_rotulos)), '');
            end if;
            v_lados := v_lados || v_cod;
          end loop;
        elsif v_item is null and v_dem is not null and cardinality(v_dem_lado) > 0 and not (it ? 'trecho_id') then
          v_lados := v_dem_lado;
        end if;

        v_dias := null;
        if it ? 'dias' and it->'dias' <> 'null'::jsonb then
          if jsonb_typeof(it->'dias') <> 'array' then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end if;
          begin
            select coalesce(array_agg(x::smallint), '{}') into v_dias from jsonb_array_elements_text(it->'dias') x;
          exception when others then
            raise exception 'dias deve ser a lista dos dias da semana (1 = segunda … 7 = domingo)';
          end;
        end if;

        if v_item is null then
          -- sem a frente: a da demanda; no organograma, o tipo da equipe (ou o da equipe do equipamento)
          v_frente := coalesce(nullif(it->>'frente_id', '')::uuid, v_dem_frente,
                               public.fn_tipo_da_equipe(coalesce(nullif(it->>'equipe_id', '')::uuid, v_dem_equipe),
                                                        nullif(it->>'equipamento_id', '')::uuid));
          if v_frente is null then raise exception 'Informe a frente do item (frente_id)'; end if;
          if v_trecho is null then raise exception 'Informe o local do item (trecho_id)'; end if;
          select executor into v_exec from public.obra_frente where id = v_frente;
          v_ord := v_ord + 1;
          insert into public.programacao_item
            (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
             dias, area, interdicao, obs, ordem, demanda_item_id, item_orcamentario_id, quantidade_prevista,
             quantidade_manual)
          values
            (v_id, _obra_id, v_frente,
             case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                  when v_dem is not null and (v_exec = 'equipe' or exists (
                         select 1 from public.equipe q where q.id = v_dem_equipe and q.frente_id = v_frente))
                    then v_dem_equipe end,
             nullif(it->>'equipamento_id', '')::uuid, v_trecho, coalesce(v_lados, '{}'), v_pi, v_pf, coalesce(v_dias, '{}'),
             it->>'area', it->>'interdicao', it->>'obs', coalesce(nullif(it->>'ordem', '')::integer, v_ord), v_dem,
             -- o serviço: o informado; sem ele, o do item de demanda que o trecho atende
             coalesce(nullif(it->>'item_orcamentario_id', '')::uuid, v_dem_srv),
             -- a quantidade informada é a digitada pelo planejador; sem ela, o gatilho calcula
             nullif(it->>'quantidade_prevista', '')::numeric,
             nullif(it->>'quantidade_prevista', '') is not null
               and coalesce((it->>'quantidade_manual')::boolean, true));
        else
          update public.programacao_item set
            frente_id = case when it ? 'frente_id' then nullif(it->>'frente_id', '')::uuid else frente_id end,
            equipe_id = case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                             when it ? 'equipamento_id' then null else equipe_id end,
            equipamento_id = case when it ? 'equipamento_id' then nullif(it->>'equipamento_id', '')::uuid else equipamento_id end,
            trecho_id = v_trecho,
            lados = coalesce(v_lados, lados),
            posicao_inicio_m = case when v_pos then v_pi else posicao_inicio_m end,
            posicao_fim_m = case when v_pos then v_pf else posicao_fim_m end,
            dias = coalesce(v_dias, dias),
            area = case when it ? 'area' then it->>'area' else area end,
            interdicao = case when it ? 'interdicao' then it->>'interdicao' else interdicao end,
            obs = case when it ? 'obs' then it->>'obs' else obs end,
            ordem = case when it ? 'ordem' then coalesce(nullif(it->>'ordem', '')::integer, ordem) else ordem end,
            demanda_item_id = case when it ? 'demanda_item_id' then nullif(it->>'demanda_item_id', '')::uuid else demanda_item_id end,
            item_orcamentario_id = case when it ? 'item_orcamentario_id' then nullif(it->>'item_orcamentario_id', '')::uuid
                                        else item_orcamentario_id end,
            quantidade_prevista = case when it ? 'quantidade_prevista' then nullif(it->>'quantidade_prevista', '')::numeric
                                       else quantidade_prevista end,
            quantidade_manual = case when it ? 'quantidade_manual' then coalesce((it->>'quantidade_manual')::boolean, false)
                                     when it ? 'quantidade_prevista' then nullif(it->>'quantidade_prevista', '') is not null
                                     else quantidade_manual end
           where id = v_item and semana_id = v_id;
        end if;
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('Item %s: %s', n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return v_id;
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_copiar(_obra_id uuid, _de date, _para date, _substituir boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_de uuid;
  v_para record;
  n integer;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if _de is null or _para is null then raise exception 'Informe a semana de origem e a de destino'; end if;
  if extract(isodow from _de) <> 1 then raise exception '%', public.fn_programacao_segunda_msg(_de); end if;
  if extract(isodow from _para) <> 1 then raise exception '%', public.fn_programacao_segunda_msg(_para); end if;
  if _de = _para then raise exception 'A semana de destino é a mesma da origem'; end if;
  select id into v_de from public.programacao_semana where obra_id = _obra_id and inicio = _de;
  if v_de is null or not exists (select 1 from public.programacao_item where semana_id = v_de) then
    raise exception 'A semana de % não tem programação para copiar', to_char(_de, 'DD/MM/YYYY');
  end if;
  select id, situacao into v_para from public.programacao_semana where obra_id = _obra_id and inicio = _para;
  if v_para.id is not null then
    if v_para.situacao = 'enviada' then
      raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(_para, 'DD/MM/YYYY');
    end if;
    select count(*) into n from public.programacao_item where semana_id = v_para.id;
    if n > 0 and not coalesce(_substituir, false) then
      raise exception 'A semana de % já tem % itens: copie com substituir para trocá-los', to_char(_para, 'DD/MM/YYYY'), n;
    end if;
    delete from public.programacao_item where semana_id = v_para.id;
  else
    insert into public.programacao_semana (obra_id, inicio) values (_obra_id, _para) returning id, situacao into v_para;
  end if;
  -- o item antigo sem serviço é copiado assim mesmo (fica marcado na tela; a semana não é enviada sem o serviço)
  perform set_config('infrawork.programacao_copia', '1', true);
  insert into public.programacao_item
    (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m, dias,
     area, interdicao, obs, ordem, demanda_item_id, item_orcamentario_id, quantidade_prevista, quantidade_manual)
  select v_para.id, _obra_id, i.frente_id, i.equipe_id, i.equipamento_id, i.trecho_id, i.lados, i.posicao_inicio_m,
         i.posicao_fim_m, i.dias, i.area, i.interdicao, i.obs, i.ordem,
         case when di.situacao in ('aberto', 'em_atendimento') then i.demanda_item_id end,
         -- o serviço que saiu do pacote do tipo não acompanha; a quantidade digitada sim (a calculada é refeita)
         case when not exists (select 1 from public.obra_frente_servico s where s.frente_id = i.frente_id)
                or exists (select 1 from public.obra_frente_servico s
                            where s.frente_id = i.frente_id and s.item_orcamentario_id = i.item_orcamentario_id)
              then i.item_orcamentario_id end,
         case when i.quantidade_manual then i.quantidade_prevista end, i.quantidade_manual
    from public.programacao_item i
    join public.obra_frente f on f.id = i.frente_id and f.ativa
    left join public.obra_equipamento e on e.id = i.equipamento_id
    left join public.equipe q on q.id = i.equipe_id
    left join public.demanda_item di on di.id = i.demanda_item_id
   where i.semana_id = v_de
     and (i.equipamento_id is null or e.ativo)
     and (i.equipe_id is null or q.ativo)
   order by i.ordem, i.created_at;
  perform set_config('infrawork.programacao_copia', '', true);
  return v_para.id;
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_sugerir(_obra_id uuid, _inicio date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_fim date;
  v_ini date;
  v_dias smallint[];
  v_n integer;
  r record;
  c record;
  g record;
  lu record;
  tr record;
  v_datas date[];
  v_media numeric;
  v_dias_trab integer;
  v_limiar numeric;
  v_bmin numeric;
  v_bmax numeric;
  v_pdata date;
  v_pmin numeric;
  v_pmax numeric;
  v_cresce boolean;
  v_origem text;
  v_gi numeric;
  v_gf numeric;
  v_txt text;
  v_comb jsonb;
  v_lados text[];
  v_ext numeric;
  v_pi numeric;
  v_pf numeric;
  v_motivo text;
  v_prop jsonb;
  v_eqp uuid;
  v_equipe uuid;
  v_out jsonb := '[]'::jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if _inicio is null then raise exception 'Informe a semana (a segunda-feira)'; end if;
  if extract(isodow from _inicio) <> 1 then raise exception '%', public.fn_programacao_segunda_msg(_inicio); end if;
  v_fim := least(_inicio - 1, v_hoje);
  v_ini := v_fim - 13;
  select coalesce(array_agg(extract(isodow from d)::smallint order by d), '{}') into v_dias
    from public.fn_calendario_dias_trabalho(_obra_id, _inicio, _inicio + 6) d;
  v_n := cardinality(v_dias);

  for r in
    select distinct b.frente_id, b.ex_id, f.nome as frente_nome, f.layout, f.executor, f.ordem as frente_ordem,
           oe.apelido, q.id as equipe_id, q.nome as equipe_nome, coalesce(oe.apelido, q.nome) as ex_nome
      from (select p.frente_id,
                   case when fx.executor = 'equipamento' then p.equipamento_id else p.equipe_id end as ex_id
              from public.acompanhamento_producao p
              join public.obra_frente fx on fx.id = p.frente_id
             where p.obra_id = _obra_id and fx.ativa and p.trecho_id is not null and p.posicao_inicio_m is not null
               and p.data between v_fim - 59 and v_fim) b
      join public.obra_frente f on f.id = b.frente_id
      left join public.obra_equipamento oe on f.executor = 'equipamento' and oe.id = b.ex_id
      left join public.equipe q on q.id = case when f.executor = 'equipamento' then oe.equipe_id else b.ex_id end
     where b.ex_id is not null
       and coalesce(case when f.executor = 'equipamento' then oe.ativo else q.ativo end, false)
     order by f.ordem, f.nome, ex_nome
  loop
    v_eqp := case when r.executor = 'equipamento' then r.ex_id end;
    v_equipe := r.equipe_id;
    -- os dois últimos dias trabalhados na frente
    select array_agg(x.data order by x.data desc) into v_datas
      from (select distinct p.data
              from public.acompanhamento_producao p
             where p.obra_id = _obra_id and p.frente_id = r.frente_id
               and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
               and p.trecho_id is not null and p.posicao_inicio_m is not null and p.data <= v_fim
             order by p.data desc limit 2) x;

    v_comb := '[]'::jsonb;
    for c in
      select distinct p.trecho_id, p.lado
        from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.frente_id = r.frente_id
         and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
         and p.trecho_id is not null and p.posicao_inicio_m is not null and p.data = any (v_datas)
       order by p.trecho_id, p.lado
    loop
      -- o último lançamento do local e lado
      select p.data, p.posicao_inicio_m as pi, coalesce(p.posicao_fim_m, p.posicao_inicio_m) as pf, p.gps into lu
        from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.frente_id = r.frente_id
         and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
         and p.trecho_id = c.trecho_id and p.lado is not distinct from c.lado and p.posicao_inicio_m is not null
         and p.data <= v_fim
       order by p.data desc, p.created_at desc, p.id desc
       limit 1;

      -- produção média diária na janela: a união das faixas de cada dia, na média dos dias trabalhados
      select round(avg(y.ext), 3), count(*) into v_media, v_dias_trab
        from (select x.data, sum(greatest(0, x.b - greatest(x.a, coalesce(x.ant, x.a)))) as ext
                from (select p.data, p.posicao_inicio_m as a, coalesce(p.posicao_fim_m, p.posicao_inicio_m) as b,
                             max(coalesce(p.posicao_fim_m, p.posicao_inicio_m)) over (
                               partition by p.data order by p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)
                               rows between unbounded preceding and 1 preceding) as ant
                        from public.acompanhamento_producao p
                       where p.obra_id = _obra_id and p.frente_id = r.frente_id
                         and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
                         and p.trecho_id = c.trecho_id and p.lado is not distinct from c.lado
                         and p.posicao_inicio_m is not null and p.data between v_ini and v_fim) x
               group by x.data) y
       where y.ext > 0;
      if v_dias_trab = 0 then v_media := null; end if;
      v_limiar := greatest(2000, 2 * coalesce(v_media, 0));

      -- onde parou: o último lançamento e os que o tocam (até 100 m) no mesmo dia
      select min(p.posicao_inicio_m), max(coalesce(p.posicao_fim_m, p.posicao_inicio_m)) into v_bmin, v_bmax
        from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.frente_id = r.frente_id
         and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
         and p.trecho_id = c.trecho_id and p.lado is not distinct from c.lado and p.data = lu.data
         and p.posicao_inicio_m is not null
         and greatest(p.posicao_inicio_m, lu.pi) - least(coalesce(p.posicao_fim_m, p.posicao_inicio_m), lu.pf) <= 100;

      -- sentido: o dia anterior em que trabalhou perto daí
      v_cresce := null;
      v_origem := null;
      select max(p.data) into v_pdata
        from public.acompanhamento_producao p
       where p.obra_id = _obra_id and p.frente_id = r.frente_id
         and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
         and p.trecho_id = c.trecho_id and p.lado is not distinct from c.lado and p.data < lu.data
         and p.posicao_inicio_m is not null
         and greatest(p.posicao_inicio_m, v_bmin) - least(coalesce(p.posicao_fim_m, p.posicao_inicio_m), v_bmax) <= v_limiar;
      if v_pdata is not null then
        select min(p.posicao_inicio_m), max(coalesce(p.posicao_fim_m, p.posicao_inicio_m)) into v_pmin, v_pmax
          from public.acompanhamento_producao p
         where p.obra_id = _obra_id and p.frente_id = r.frente_id
           and (case when r.executor = 'equipamento' then p.equipamento_id else p.equipe_id end) = r.ex_id
           and p.trecho_id = c.trecho_id and p.lado is not distinct from c.lado and p.data = v_pdata
           and p.posicao_inicio_m is not null
           and greatest(p.posicao_inicio_m, v_bmin) - least(coalesce(p.posicao_fim_m, p.posicao_inicio_m), v_bmax) <= v_limiar;
        if v_bmin + v_bmax > v_pmin + v_pmax then
          v_cresce := true; v_origem := 'historico';
        elsif v_bmin + v_bmax < v_pmin + v_pmax then
          v_cresce := false; v_origem := 'historico';
        end if;
      end if;
      if v_cresce is null then
        v_gi := null;
        v_gf := null;
        v_txt := lu.gps #>> '{inicio,posicao_m}';
        if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gi := v_txt::numeric; end if;
        v_txt := lu.gps #>> '{fim,posicao_m}';
        if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gf := v_txt::numeric; end if;
        if v_gi is not null and v_gf is not null and v_gi <> v_gf then
          v_cresce := v_gf > v_gi; v_origem := 'gps';
        end if;
      end if;
      if v_cresce is null then
        -- sem histórico nem GPS: km crescente
        select coalesce(t.geometry_sentido, 'natural') <> 'invertido' into v_cresce from public.obra_trecho t where t.id = c.trecho_id;
        v_origem := 'padrao';
      end if;

      v_comb := v_comb || jsonb_build_object(
        'trecho_id', c.trecho_id, 'lado', c.lado, 'data', lu.data, 'cresce', v_cresce, 'origem', v_origem,
        'ponta', case when v_cresce then v_bmax else v_bmin end, 'media', v_media, 'dias', v_dias_trab);
    end loop;

    -- lados que pararam no mesmo ponto (até 50 m) e no mesmo sentido viram uma sugestão só
    for g in
      with cb as (
        select * from jsonb_to_recordset(v_comb)
          as x(trecho_id uuid, lado text, data date, cresce boolean, origem text, ponta numeric, media numeric, dias integer)
      ), ord as (
        select cb.*,
               case when lag(cb.ponta) over w is null or abs(cb.ponta - lag(cb.ponta) over w) > 50 then 1 else 0 end as novo
          from cb window w as (partition by cb.trecho_id, cb.cresce order by cb.ponta, cb.lado)
      ), grp as (
        select ord.*, sum(ord.novo) over (partition by ord.trecho_id, ord.cresce order by ord.ponta, ord.lado
                                          rows unbounded preceding) as gid
          from ord
      )
      select grp.trecho_id, grp.cresce, grp.gid,
             case when grp.cresce then max(grp.ponta) else min(grp.ponta) end as ponta,
             array_remove(array_agg(grp.lado order by array_position(array['LD', 'CC', 'LE'], grp.lado)), null) as lados,
             bool_or(grp.lado is null) as sem_lado,
             max(grp.data) as data,
             round(avg(grp.media)) as media,
             max(grp.dias) as dias,
             (array_agg(grp.origem order by case grp.origem when 'historico' then 1 when 'gps' then 2 else 3 end))[1] as origem
        from grp
       group by grp.trecho_id, grp.cresce, grp.gid
       order by min(grp.ponta)
    loop
      select t.nome, t.comprimento_m, t.lado_rotulos, t.marcador_valor_inicial, t.unidade_espaco_padrao,
             t.unidade_custom_divisor_m, t.geometry_sentido
        into tr from public.obra_trecho t where t.id = g.trecho_id;
      -- lançamento sem lado vale para os lados todos do local
      v_lados := case when g.sem_lado and tr.lado_rotulos is not null
                      then (select array_agg(k order by array_position(array['LD', 'CC', 'LE'], k)) from jsonb_object_keys(tr.lado_rotulos) k)
                      when g.sem_lado then '{}'::text[]
                      else g.lados end;
      v_motivo := null;
      v_prop := null;
      if r.layout not in ('area_lado', 'area_tres_lados', 'extensao', 'extensao_lados') then
        v_motivo := 'frente_por_ponto';
      elsif g.media is null then
        v_motivo := 'sem_producao_recente';
      elsif v_n = 0 then
        v_motivo := 'semana_sem_dia_util';
      else
        v_ext := round(g.media * v_n);
        v_pi := g.ponta;
        v_pf := case when g.cresce then least(g.ponta + v_ext, tr.comprimento_m) else greatest(g.ponta - v_ext, 0) end;
        if abs(v_pf - v_pi) < 1 then
          v_motivo := 'fim_do_local';
        else
          v_prop := jsonb_build_object(
            'frente_id', r.frente_id, 'equipamento_id', v_eqp, 'equipe_id', v_equipe, 'trecho_id', g.trecho_id,
            -- o serviço: o último que este executor lançou na frente e no local; sem lançamento, o único do pacote
            'item_orcamentario_id', coalesce(
              (select p.item_orcamentario_id from public.acompanhamento_producao p
                where p.obra_id = _obra_id and p.frente_id = r.frente_id and p.trecho_id = g.trecho_id
                  and p.item_orcamentario_id is not null
                  and (v_eqp is null or p.equipamento_id = v_eqp)
                  and (v_eqp is not null or v_equipe is null or p.equipe_id = v_equipe)
                  and (not exists (select 1 from public.obra_frente_servico s where s.frente_id = r.frente_id)
                       or exists (select 1 from public.obra_frente_servico s
                                   where s.frente_id = r.frente_id and s.item_orcamentario_id = p.item_orcamentario_id))
                order by p.data desc, p.created_at desc limit 1),
              (select (array_agg(s.item_orcamentario_id))[1] from public.obra_frente_servico s
                where s.frente_id = r.frente_id having count(*) = 1)),
            'lados', to_jsonb(v_lados), 'posicao_inicio_m', v_pi, 'posicao_fim_m', v_pf,
            'km_inicial', public.fn_posicao_para_km(v_pi, tr.marcador_valor_inicial, tr.unidade_espaco_padrao,
                                                     tr.unidade_custom_divisor_m, tr.geometry_sentido),
            'km_final', public.fn_posicao_para_km(v_pf, tr.marcador_valor_inicial, tr.unidade_espaco_padrao,
                                                   tr.unidade_custom_divisor_m, tr.geometry_sentido),
            'dias', case when v_n = 7 then '[]'::jsonb else to_jsonb(v_dias) end,
            'extensao_m', abs(v_pf - v_pi),
            'limitado_pelo_fim', abs(v_pf - v_pi) < v_ext - 0.5);
        end if;
      end if;
      v_out := v_out || jsonb_build_object(
        'frente_id', r.frente_id, 'frente_nome', r.frente_nome, 'frente_layout', r.layout, 'executor', r.executor,
        'equipamento_id', v_eqp, 'equipamento_apelido', r.apelido, 'equipe_id', v_equipe, 'equipe_nome', r.equipe_nome,
        'trecho_id', g.trecho_id, 'trecho_nome', tr.nome, 'lados', to_jsonb(v_lados),
        'lados_texto', (select string_agg(coalesce(tr.lado_rotulos ->> u.l, u.l), ' / ' order by u.o)
                          from unnest(v_lados) with ordinality as u(l, o)),
        'onde_parou', jsonb_build_object(
          'data', g.data, 'posicao_m', g.ponta,
          'km', public.fn_posicao_para_km(g.ponta, tr.marcador_valor_inicial, tr.unidade_espaco_padrao,
                                          tr.unidade_custom_divisor_m, tr.geometry_sentido)),
        'sentido', case when g.cresce = (coalesce(tr.geometry_sentido, 'natural') <> 'invertido') then 'crescente' else 'decrescente' end,
        'sentido_origem', g.origem,
        'dias_trabalhados', g.dias,
        'media_diaria_m', g.media,
        'proposta', v_prop,
        'motivo', v_motivo,
        'ja_programado', exists (
          select 1 from public.programacao_item i join public.programacao_semana s on s.id = i.semana_id
           where s.obra_id = _obra_id and s.inicio = _inicio and i.frente_id = r.frente_id and i.trecho_id = g.trecho_id
             and case when r.executor = 'equipamento' then i.equipamento_id = r.ex_id else i.equipe_id = r.ex_id end));
    end loop;
  end loop;

  return jsonb_build_object(
    'inicio', _inicio, 'fim', _inicio + 6, 'janela', jsonb_build_object('de', v_ini, 'ate', v_fim),
    'dias_uteis', to_jsonb(v_dias), 'sugestoes', v_out);
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_absorver(_obra_id uuid, _inicio date, _simular boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ant uuid;
  v_sem record;
  r record;
  g record;
  n integer := 0;
  v_removidos integer := 0;
  v_ord integer;
begin
  if not public.chamada_autorizada(_obra_id, 'gerir') then
    raise exception 'Sem permissão para programar nesta obra' using errcode = '42501';
  end if;
  if _inicio is null then raise exception 'Informe a semana'; end if;
  if extract(isodow from _inicio) <> 1 then raise exception '%', public.fn_programacao_segunda_msg(_inicio); end if;
  select id into v_ant from public.programacao_semana where obra_id = _obra_id and inicio = _inicio - 7;
  if v_ant is null or not exists (select 1 from public.programacao_item where semana_id = v_ant) then
    if _simular then return 0; end if;
    raise exception 'A semana de % não tem programação', to_char(_inicio - 7, 'DD/MM/YYYY');
  end if;
  select id, situacao into v_sem from public.programacao_semana where obra_id = _obra_id and inicio = _inicio;
  if _simular then
    -- só conta o que entraria (cada lacuna por faixa vira um item), sem gravar nem criar a semana
    select count(*) into n
      from (
        select x.id, x.medida, x.lancamentos, x.concluido
          from public.vw_programacao_item_execucao x
          join public.obra_frente f on f.id = x.frente_id and f.ativa
          left join public.obra_equipamento e on e.id = x.equipamento_id
          left join public.equipe q on q.id = x.equipe_id
          left join public.demanda_item di on di.id = x.demanda_item_id
         where x.semana_id = v_ant
           and (x.equipamento_id is null or e.ativo)
           and (x.equipe_id is null or q.ativo)
           and (x.demanda_item_id is null or di.situacao in ('aberto', 'em_atendimento'))
           and not x.concluido
           and not exists (select 1 from public.programacao_item k where k.semana_id = v_sem.id and k.absorvido_de = x.id)
      ) x
      cross join lateral (
        select 1 from (select distinct l.de_m, l.ate_m from public.fn_programacao_item_lacunas(x.id) l) g
         where x.medida = 'extensao'
        union all
        select 1 where x.medida <> 'extensao'
      ) t;
    return n;
  end if;
  if v_sem.id is null then
    insert into public.programacao_semana (obra_id, inicio) values (_obra_id, _inicio) returning id, situacao into v_sem;
  elsif v_sem.situacao = 'enviada' then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(_inicio, 'DD/MM/YYYY');
  else
    -- a semana anterior pode ainda estar em curso: o que veio de um item dela é refeito com o executado de agora (o
    -- trecho feito depois sai), desde que nada do que veio dele tenha sido editado ou tenha lançamento nesta semana
    with fontes as (
      select k.absorvido_de as fonte
        from public.programacao_item k
        left join public.vw_programacao_item_execucao x on x.id = k.id
       where k.semana_id = v_sem.id and k.absorvido_de is not null
       group by k.absorvido_de
      having bool_and(k.updated_at <= k.created_at and coalesce(x.lancamentos, 0) = 0)
    ), fora as (
      delete from public.programacao_item k using fontes f
       where k.semana_id = v_sem.id and k.absorvido_de = f.fonte
      returning 1
    )
    select count(*) into v_removidos from fora;
  end if;
  select coalesce(max(ordem), 0) into v_ord from public.programacao_item where semana_id = v_sem.id;
  -- o item antigo sem serviço vem assim mesmo (fica marcado na tela; a semana não é enviada sem o serviço)
  perform set_config('infrawork.programacao_copia', '1', true);

  for r in
    select x.*, i.posicao_inicio_m > i.posicao_fim_m as decrescente
      from public.vw_programacao_item_execucao x
      join public.programacao_item i on i.id = x.id
      join public.obra_frente f on f.id = x.frente_id and f.ativa
      left join public.obra_equipamento e on e.id = x.equipamento_id
      left join public.equipe q on q.id = x.equipe_id
      left join public.demanda_item di on di.id = x.demanda_item_id
     where x.semana_id = v_ant
       and (x.equipamento_id is null or e.ativo)
       and (x.equipe_id is null or q.ativo)
       and (x.demanda_item_id is null or di.situacao in ('aberto', 'em_atendimento'))
       and not x.concluido
       and not exists (select 1 from public.programacao_item k where k.semana_id = v_sem.id and k.absorvido_de = x.id)
     order by x.ordem, x.created_at
  loop
    if r.medida = 'extensao' then
      for g in
        select array_remove(array_agg(l.lado order by array_position(array['LD', 'CC', 'LE'], l.lado)), null) as lados,
               l.de_m, l.ate_m
          from public.fn_programacao_item_lacunas(r.id) l
         group by l.de_m, l.ate_m
         order by l.de_m
      loop
        v_ord := v_ord + 1;
        insert into public.programacao_item
          (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
           dias, area, interdicao, obs, ordem, demanda_item_id, absorvido_de, item_orcamentario_id,
           quantidade_prevista, quantidade_manual)
        values
          (v_sem.id, _obra_id, r.frente_id, r.equipe_id, r.equipamento_id, r.trecho_id, g.lados,
           case when r.decrescente then g.ate_m else g.de_m end, case when r.decrescente then g.de_m else g.ate_m end,
           '{}', r.area, r.interdicao, r.obs, v_ord, r.demanda_item_id, r.id, r.item_orcamentario_id,
           -- a quantidade digitada vem na proporção do trecho que faltou; a calculada é refeita pelo gatilho
           case when r.quantidade_manual and r.extensao_programada_m > 0
                then round(r.quantidade_prevista * (g.ate_m - g.de_m) * greatest(coalesce(cardinality(g.lados), 0), 1)
                           / r.extensao_programada_m, 4) end,
           coalesce(r.quantidade_manual, false) and r.extensao_programada_m > 0);
        n := n + 1;
      end loop;
    else
      v_ord := v_ord + 1;
      insert into public.programacao_item
        (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
         dias, area, interdicao, obs, ordem, demanda_item_id, absorvido_de, item_orcamentario_id, quantidade_prevista,
         quantidade_manual)
      select v_sem.id, _obra_id, i.frente_id, i.equipe_id, i.equipamento_id, i.trecho_id, i.lados, i.posicao_inicio_m,
             i.posicao_fim_m, '{}', i.area, i.interdicao, i.obs, v_ord, r.demanda_item_id, i.id, i.item_orcamentario_id,
             -- vem o que faltou da quantidade digitada
             case when i.quantidade_manual and i.quantidade_prevista is not null
                  then greatest(i.quantidade_prevista - coalesce(r.quantidade_executada, 0), 0) end,
             i.quantidade_manual and i.quantidade_prevista is not null
        from public.programacao_item i where i.id = r.id;
      n := n + 1;
    end if;
  end loop;
  perform set_config('infrawork.programacao_copia', '', true);
  -- o saldo: positivo = itens que entraram; negativo = itens que saíram porque foram executados na anterior
  return n - v_removidos;
end
$function$;

CREATE OR REPLACE FUNCTION public.programacao_enviar(_semana_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v record;
  v_res jsonb;
  n integer;
begin
  select id, obra_id, situacao into v from public.programacao_semana where id = _semana_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'gerir') then
    raise exception 'Semana da programação não encontrada ou sem permissão para enviar' using errcode = '42501';
  end if;
  -- no organograma a equipe lança pelo serviço do item: a semana não vai para o app com item sem serviço
  if v.situacao <> 'enviada' and public.fn_obra_tem_organograma(v.obra_id) then
    select count(*) into n from public.programacao_item where semana_id = _semana_id and item_orcamentario_id is null;
    if n > 0 then
      raise exception '% da programação sem serviço: escolha o serviço antes de enviar',
        case when n = 1 then '1 item' else n || ' itens' end;
    end if;
  end if;
  if v.situacao <> 'enviada' then
    update public.programacao_semana set situacao = 'enviada' where id = _semana_id;
  end if;
  select to_jsonb(r) into v_res from public.vw_programacao_semana_resumo r where r.id = _semana_id;
  return v_res;
end
$function$;

-- ── 6. App de campo ──────────────────────────────────────────────────────────────────────────────────────────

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

CREATE OR REPLACE FUNCTION public.campo_sync_producao(_registros jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r jsonb; v_uuid uuid; v_obra uuid; v_id uuid; v_dono uuid; v_mat numeric;
  v_controla boolean; v_obrig boolean; v_rec uuid; v_unid text;
  m jsonb; v_med boolean;
  aceitos jsonb := '[]'::jsonb; rejeitados jsonb := '[]'::jsonb; v_msg text;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if jsonb_typeof(_registros) <> 'array' or jsonb_array_length(_registros) > 200 then
    raise exception 'Envie de 1 a 200 registros';
  end if;
  for r in select * from jsonb_array_elements(_registros) loop
    begin
      v_uuid := (r->>'app_uuid')::uuid;
      v_obra := (r->>'obra_id')::uuid;
      if v_uuid is null or v_obra is null then raise exception 'app_uuid e obra_id são obrigatórios'; end if;
      perform public.campo_assert(v_obra);
      select id, criado_por into v_id, v_dono from public.acompanhamento_producao where app_uuid = v_uuid and obra_id = v_obra;
      if v_id is not null and (public.nivel_modulo('acompanhamento') <> 'editar') and v_dono is distinct from auth.uid() then
        raise exception 'Lançamento de outro usuário';
      end if;

      if coalesce((r->>'excluir')::boolean, false) then
        if v_id is not null then delete from public.acompanhamento_producao where id = v_id; end if;
        aceitos := aceitos || to_jsonb(v_uuid::text);
        continue;
      end if;

      v_controla := false; v_obrig := false; v_rec := null; v_unid := null;
      select true, material_obrigatorio, material_recurso_id, material_unidade
        into v_controla, v_obrig, v_rec, v_unid
        from public.servico_parametro
       where item_orcamentario_id = (r->>'item_orcamentario_id')::uuid and controla_material;
      v_controla := coalesce(v_controla, false);
      v_mat := nullif(r->>'material_qtd', '')::numeric;
      if v_controla and v_obrig and v_mat is null then
        raise exception 'Informe a quantidade de material aplicado';
      end if;

      m := r->'medida';
      v_med := coalesce(jsonb_typeof(m) = 'object', false);

      if v_id is null then
        insert into public.acompanhamento_producao
          (app_uuid, obra_id, data, item_orcamentario_id, servico_nome, equipe_id, encarregado_id, quantidade,
           frente, estaca_inicial, estaca_final, trecho_id, posicao_inicio_m, posicao_fim_m, obs, origem,
           frente_id, equipamento_id, lado, faixa, comprimento_m, largura_m, espessura_m, chuva, gps,
           programacao_item_id)
        values
          (v_uuid, v_obra, (r->>'data')::date, (r->>'item_orcamentario_id')::uuid, '',
           nullif(r->>'equipe_id', '')::uuid, nullif(r->>'encarregado_id', '')::uuid,
           (r->>'quantidade')::numeric, nullif(r->>'frente', ''), nullif(r->>'estaca_inicial', ''),
           nullif(r->>'estaca_final', ''), nullif(r->>'trecho_id', '')::uuid,
           nullif(r->>'posicao_inicio_m', '')::numeric, nullif(r->>'posicao_fim_m', '')::numeric,
           nullif(r->>'obs', ''), 'campo',
           nullif(m->>'frente_id', '')::uuid, nullif(m->>'equipamento_id', '')::uuid,
           nullif(btrim(m->>'lado'), ''), nullif(btrim(m->>'faixa'), ''),
           nullif(m->>'comprimento_m', '')::numeric, nullif(m->>'largura_m', '')::numeric,
           nullif(m->>'espessura_m', '')::numeric, coalesce((m->>'chuva')::boolean, false),
           case when jsonb_typeof(m->'gps') = 'object' then m->'gps' end,
           -- o trecho programado de onde o lançamento saiu (o item apagado ou de outra obra não segura o envio)
           (select pi.id from public.programacao_item pi
             where pi.id = nullif(r->>'programacao_item_id', '')::uuid and pi.obra_id = v_obra))
        returning id into v_id;
      else
        update public.acompanhamento_producao set
          data = (r->>'data')::date, item_orcamentario_id = (r->>'item_orcamentario_id')::uuid,
          servico_id = null, servico_nome = '', unidade = null,
          equipe_id = nullif(r->>'equipe_id', '')::uuid, encarregado_id = nullif(r->>'encarregado_id', '')::uuid,
          quantidade = (r->>'quantidade')::numeric, frente = nullif(r->>'frente', ''),
          estaca_inicial = nullif(r->>'estaca_inicial', ''), estaca_final = nullif(r->>'estaca_final', ''),
          trecho_id = nullif(r->>'trecho_id', '')::uuid,
          programacao_item_id = case when r ? 'programacao_item_id'
                                     then (select pi.id from public.programacao_item pi
                                            where pi.id = nullif(r->>'programacao_item_id', '')::uuid and pi.obra_id = v_obra)
                                     else programacao_item_id end,
          posicao_inicio_m = nullif(r->>'posicao_inicio_m', '')::numeric,
          posicao_fim_m = nullif(r->>'posicao_fim_m', '')::numeric,
          obs = nullif(r->>'obs', ''),
          frente_id = case when v_med then nullif(m->>'frente_id', '')::uuid else frente_id end,
          equipamento_id = case when v_med then nullif(m->>'equipamento_id', '')::uuid else equipamento_id end,
          lado = case when v_med then nullif(btrim(m->>'lado'), '') else lado end,
          faixa = case when v_med then nullif(btrim(m->>'faixa'), '') else faixa end,
          comprimento_m = case when v_med then nullif(m->>'comprimento_m', '')::numeric else comprimento_m end,
          largura_m = case when v_med then nullif(m->>'largura_m', '')::numeric else largura_m end,
          espessura_m = case when v_med then nullif(m->>'espessura_m', '')::numeric else espessura_m end,
          chuva = case when v_med then coalesce((m->>'chuva')::boolean, false) else chuva end,
          gps = case when v_med then case when jsonb_typeof(m->'gps') = 'object' then m->'gps' end else gps end
         where id = v_id;
      end if;

      delete from public.acompanhamento_producao_material where producao_id = v_id;
      if v_controla and v_mat is not null then
        insert into public.acompanhamento_producao_material (producao_id, recurso_id, nome, quantidade, unidade)
        values (v_id, v_rec, '', v_mat, v_unid);
      end if;
      aceitos := aceitos || to_jsonb(v_uuid::text);
    exception when others then
      get stacked diagnostics v_msg = message_text;
      rejeitados := rejeitados || jsonb_build_object('app_uuid', r->>'app_uuid', 'motivo', v_msg);
    end;
  end loop;
  return jsonb_build_object('aceitos', aceitos, 'rejeitados', rejeitados);
end $function$;

CREATE OR REPLACE FUNCTION public.campo_registrar_foto(_meta jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uuid uuid := (_meta->>'app_uuid')::uuid; v_obra uuid := (_meta->>'obra_id')::uuid;
  v_id uuid; v_prod uuid; v_item uuid; v_nome text;
  v_dem uuid := nullif(_meta->>'demanda_item_id', '')::uuid; v_papel text := nullif(btrim(_meta->>'papel'), '');
  v_trecho uuid := nullif(_meta->>'trecho_id', '')::uuid; v_pos numeric := nullif(_meta->>'posicao_m', '')::numeric;
  v_tr record;
begin
  if auth.uid() is null then raise exception 'Sessão expirada'; end if;
  if v_uuid is null or v_obra is null or nullif(_meta->>'storage_key', '') is null then
    raise exception 'app_uuid, obra_id e storage_key são obrigatórios';
  end if;
  perform public.campo_assert(v_obra);
  if split_part(_meta->>'storage_key', '/', 2) <> v_obra::text then
    raise exception 'Arquivo fora da pasta da obra';
  end if;
  select id into v_id from public.acompanhamento_foto where app_uuid = v_uuid;
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicada', true); end if;
  if v_dem is not null then
    if not exists (select 1 from public.demanda_item where id = v_dem and obra_id = v_obra) then
      raise exception 'Item de demanda de outra obra';
    end if;
    v_papel := coalesce(v_papel, 'correcao');
    if v_papel <> 'correcao' then raise exception 'Pelo app só entra a foto de correção da demanda'; end if;
  elsif v_papel is not null then
    raise exception 'A foto de correção precisa do item da demanda (demanda_item_id)';
  end if;
  v_prod := coalesce(nullif(_meta->>'producao_id', '')::uuid,
                     (select id from public.acompanhamento_producao
                       where app_uuid = nullif(_meta->>'producao_app_uuid', '')::uuid));
  v_item := nullif(_meta->>'item_orcamentario_id', '')::uuid;
  if v_item is not null then
    select descricao into v_nome from public.item_orcamentario where id = v_item and obra_id = v_obra;
    if v_nome is null then raise exception 'Serviço de outra obra'; end if;
  end if;
  -- a foto espera na fila do aparelho: o local apagado (ou que não é da obra) depois que o app baixou o catálogo não
  -- a segura, ela entra sem ele; a posição que não cabe mais no local (traçado trocado) entra vazia
  if v_trecho is null then
    v_pos := null;
  else
    select t.tipo, coalesce(t.comprimento_m, t.geometry_comprimento_m) as comprimento_m into v_tr
      from public.obra_trecho t where t.id = v_trecho and t.obra_id = v_obra;
    if not found then
      v_trecho := null;
      v_pos := null;
    elsif v_tr.tipo = 'area' or v_pos < -0.005 or v_pos > v_tr.comprimento_m + 0.005 then
      v_pos := null;
    end if;
  end if;
  insert into public.acompanhamento_foto
    (app_uuid, obra_id, producao_id, item_orcamentario_id, servico_nome, encarregado_id, lat, lng, captured_at,
     storage_key, mime, size_bytes, width, height, obs, demanda_item_id, papel, trecho_id, posicao_m,
     programacao_item_id)
  values
    (v_uuid, v_obra, v_prod, v_item, v_nome, nullif(_meta->>'encarregado_id', '')::uuid,
     nullif(_meta->>'lat', '')::numeric, nullif(_meta->>'lng', '')::numeric,
     coalesce(nullif(_meta->>'captured_at', '')::timestamptz, now()),
     _meta->>'storage_key', nullif(_meta->>'mime', ''), nullif(_meta->>'size_bytes', '')::bigint,
     nullif(_meta->>'width', '')::int, nullif(_meta->>'height', '')::int, nullif(_meta->>'obs', ''),
     v_dem, v_papel, v_trecho, v_pos,
     -- a foto do trecho programado (o item apagado ou de outra obra não segura a foto)
     (select pi.id from public.programacao_item pi
       where pi.id = nullif(_meta->>'programacao_item_id', '')::uuid and pi.obra_id = v_obra))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicada', false);
end $function$;

-- A equipe conclui o trecho programado pelo app (um toque, sem observação). O registro repetido não faz nada, e o
-- item que saiu da programação é aceito sem efeito, para não ficar preso na fila do aparelho.
create or replace function public.campo_sync_programacao(_registros jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
      v_eqs := public.fn_login_equipes(v.obra_id);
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
end $$;

-- O escritório desfaz o "concluído" da equipe (concluiu por engano): o trecho volta para o app com o avanço lançado.
create or replace function public.programacao_item_reabrir(_item_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_obra uuid;
begin
  select obra_id into v_obra from public.programacao_item where id = _item_id;
  if v_obra is null or not public.chamada_autorizada(v_obra, 'gerir') then
    raise exception 'Item da programação não encontrado ou sem permissão para programar' using errcode = '42501';
  end if;
  update public.programacao_item set concluido_em = null, concluido_por = null
   where id = _item_id and concluido_em is not null;
end $$;

-- ── 7. Itens que já existem ──────────────────────────────────────────────────────────────────────────────────

-- O serviço do item antigo: o do item de demanda que ele atende; sem demanda, o serviço único do tipo. O que não dá
-- para deduzir fica sem serviço (marcado na tela) e a regra só cobra o item novo ou editado.
alter table public.programacao_item disable trigger trg_programacao_item_antes;

update public.programacao_item i
   set item_orcamentario_id = di.item_orcamentario_id
  from public.demanda_item di
 where i.item_orcamentario_id is null
   and di.id = i.demanda_item_id
   and di.item_orcamentario_id is not null
   and (not exists (select 1 from public.obra_frente_servico s where s.frente_id = i.frente_id)
        or exists (select 1 from public.obra_frente_servico s
                    where s.frente_id = i.frente_id and s.item_orcamentario_id = di.item_orcamentario_id));

update public.programacao_item i
   set item_orcamentario_id = u.item
  from (select s.frente_id, (array_agg(s.item_orcamentario_id))[1] as item
          from public.obra_frente_servico s group by s.frente_id having count(*) = 1) u
 where i.item_orcamentario_id is null and u.frente_id = i.frente_id;

update public.programacao_item i
   set quantidade_prevista = public.fn_programacao_item_previsto(i)
 where i.item_orcamentario_id is not null and i.quantidade_prevista is null;

alter table public.programacao_item enable trigger trg_programacao_item_antes;
