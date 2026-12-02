-- 0083 — Programação semanal (conserva, etapa 3): o que cada frente de serviço vai fazer na semana, por executor,
-- local, lados e km, com a área e a interdição que o centro de operação do cliente pede para avisar a sinalização.
-- Substitui o cronograma semanal feito à mão (enviado toda quinta) e o liga ao que foi executado.
--
--   1. programacao_semana: a semana da obra (sempre começa na segunda-feira), rascunho ou enviada.
--   2. programacao_item: cada linha da semana: frente, executor (equipamento ou equipe), local, lados, km de/até,
--      dias, área, interdição, observação e, quando o item foi programado para atender uma demanda, o item dela.
--   3. vw_programacao_item_execucao: o item com os nomes, o km na numeração do local e o executado na semana pelos
--      lançamentos de produção; vw_programacao_semana_resumo: a semana com os totais, também por frente.
--   4. Funções: programacao_salvar, programacao_enviar, programacao_reabrir, programacao_copiar,
--      programacao_sugerir (não grava) e, no app, campo_programacao.
--   5. Auxiliares: fn_posicao_para_km (posição → km na numeração do local, usada pelas views) e
--      fn_calendario_dias_trabalho (os dias de trabalho do calendário padrão da obra, para a sugestão).
--
-- Regras:
--   * A semana começa na segunda-feira (o banco recusa outro dia e diz qual segunda usar) e é única por obra.
--     Situação: rascunho → enviada (programacao_enviar; exige itens; o banco grava quando e quem) → rascunho de novo
--     (programacao_reabrir; enviada_em/enviada_por ficam com o último envio: rascunho com enviada_em = reaberta).
--     Semana enviada é travada: os itens, o início e a observação só mudam depois de reabrir, e ela não é excluída.
--   * Item: frente da obra (ativa ao entrar), local da obra, lados e posição conferidos contra o local como na
--     produção e nas demandas. Posição em metros internos do local (ou km na unidade do local, que o banco converte).
--     A ordem de início e fim é mantida: diz o sentido do trabalho, como no cronograma do centro de operação (km
--     393,6 → 385). Sem a final = um ponto. Em área, sem posição. Lados: ao menos um quando o local tem lados (só os
--     dele); local sem lados = nenhum. Dias: 1 = segunda … 7 = domingo; vazio = a semana toda.
--   * Executor coerente com a frente: frente por equipamento aceita o equipamento (a equipe vem dele) e recusa só a
--     equipe; frente por equipe aceita a equipe e recusa o equipamento. Sem executor = a frente toda.
--   * Executado (vw_programacao_item_execucao): os lançamentos da semana (segunda a domingo, qualquer dia, porque a
--     programação é indicativa) da mesma frente, do mesmo executor quando o item tem (equipamento; sem ele, a
--     equipe), no mesmo local, com lado do item (lançamento sem lado vale para todos os lados do item) e cuja faixa
--     entra na do item (no item de extensão, encostar na ponta não conta; no ponto, tocar basta). Em frente de extensão (layouts area_lado, area_tres_lados, extensao, extensao_lados) com o item
--     num trecho do eixo: programado = extensão do item × nº de lados; executado = soma, por lado, da união das
--     faixas recortadas à do item (o mesmo trecho lançado duas vezes conta uma); % = executado ÷ programado. Nas
--     demais (contagem, dimensões, ponto, item num ponto ou em área): o número de lançamentos na faixa.
--   * Sugestão (programacao_sugerir, não grava): para cada executor ativo com lançamento na frente nos últimos 60
--     dias, por local e lado trabalhados nos dois últimos dias dele: onde parou (o último lançamento e os que o
--     tocam no mesmo dia), o sentido (comparado com o dia anterior em que trabalhou perto — até o dobro da média
--     diária, no mínimo 2 km; sem ele, o GPS do último lançamento; sem ele, km crescente) e a produção média diária
--     das 2 semanas antes da semana (até hoje): a união das faixas de cada dia, na média dos dias trabalhados.
--     Lados que pararam no mesmo ponto (até 50 m) e no mesmo sentido viram uma proposta só. Proposta = o próximo
--     trecho a partir de onde parou, no mesmo sentido, com a média × os dias de trabalho da semana no calendário
--     padrão da obra (semana padrão, feriados, Páscoa, folgas e horários excepcionais), sem passar do fim do local.
--     Sem produção nas 2 semanas, frente por ponto/contagem, semana sem dia de trabalho ou fim do local: sem
--     proposta, com o motivo.
--   * Leitura: quem lança produção na obra (o cliente não). Gravação: quem planeja a obra. As views são security
--     invoker e juntam o cadastro e a produção, que o apontador não lê pela RLS: ele recebe a semana atual e a
--     próxima, com o executado, por campo_programacao.

-- ── 1. Semana ────────────────────────────────────────────────────────────────────────────────────────────────
create table public.programacao_semana (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- a segunda-feira da semana
  inicio date not null,
  situacao text not null default 'rascunho',
  -- o último envio (o banco grava); em rascunho com enviada_em = reaberta depois de enviada
  enviada_em timestamptz,
  enviada_por uuid references public.profiles(id) on delete set null,
  obs text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_programacao_semana unique (obra_id, inicio),
  constraint chk_programacao_semana_segunda check (extract(isodow from inicio) = 1),
  constraint chk_programacao_semana_situacao check (situacao in ('rascunho', 'enviada')),
  constraint chk_programacao_semana_obs check (char_length(coalesce(obs, '')) <= 2000)
);
comment on table public.programacao_semana is
  'Programação semanal da obra (o cronograma que vai ao centro de operação do cliente): começa na segunda-feira; rascunho ou enviada (travada até reabrir).';
comment on column public.programacao_semana.enviada_em is
  'Último envio (gravado pelo banco). Em rascunho com enviada_em preenchida: reaberta depois de enviada.';

-- O dia da semana que começa a programação, por extenso.
create function public.fn_programacao_segunda_msg(_d date) returns text
language sql immutable
set search_path to 'public'
as $$
  select format('A semana da programação começa na segunda-feira: %s é %s; use %s',
                to_char(_d, 'DD/MM/YYYY'),
                (array['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado',
                       'domingo'])[extract(isodow from _d)::int],
                to_char(_d - (extract(isodow from _d)::int - 1), 'DD/MM/YYYY'))
$$;
revoke execute on function public.fn_programacao_segunda_msg(date) from public, anon, authenticated;

create function public.fn_programacao_semana_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'UPDATE' and new.obra_id <> old.obra_id then
    raise exception 'A programação não muda de obra';
  end if;
  if extract(isodow from new.inicio) <> 1 then
    raise exception '%', public.fn_programacao_segunda_msg(new.inicio);
  end if;
  new.obs := nullif(btrim(new.obs), '');
  if tg_op = 'INSERT' then
    if new.situacao = 'enviada' then
      raise exception 'Crie a programação como rascunho e envie depois de lançar os itens';
    end if;
    new.enviada_em := null;
    new.enviada_por := null;
  else
    if old.situacao = 'enviada' and new.situacao = 'enviada'
       and (new.inicio is distinct from old.inicio or new.obs is distinct from old.obs) then
      raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(old.inicio, 'DD/MM/YYYY');
    end if;
    if new.situacao = 'enviada' and old.situacao <> 'enviada' then
      if not exists (select 1 from public.programacao_item where semana_id = new.id) then
        raise exception 'A programação da semana de % não tem itens para enviar', to_char(new.inicio, 'DD/MM/YYYY');
      end if;
      new.enviada_em := now();
      new.enviada_por := auth.uid();
    else
      -- quando e quem enviou são do banco (a cascata da exclusão do usuário, que só zera a coluna, passa)
      new.enviada_em := old.enviada_em;
      if not (new.enviada_por is null and old.enviada_por is not null
              and not exists (select 1 from public.profiles where id = old.enviada_por)) then
        new.enviada_por := old.enviada_por;
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_programacao_semana_antes() from public, anon, authenticated;
create trigger trg_programacao_semana_antes before insert or update on public.programacao_semana
  for each row execute function public.fn_programacao_semana_antes();

-- A semana enviada não é excluída (reabra antes); a exclusão da obra passa.
create function public.fn_programacao_semana_excluir() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if old.situacao = 'enviada' and not public.excluindo_obra()
     and exists (select 1 from public.obras where id = old.obra_id) then
    raise exception 'A programação da semana de % já foi enviada: reabra-a antes de excluir', to_char(old.inicio, 'DD/MM/YYYY');
  end if;
  return old;
end
$$;
revoke execute on function public.fn_programacao_semana_excluir() from public, anon, authenticated;
create trigger trg_programacao_semana_excluir before delete on public.programacao_semana
  for each row execute function public.fn_programacao_semana_excluir();

-- ── 2. Itens ─────────────────────────────────────────────────────────────────────────────────────────────────
create table public.programacao_item (
  id uuid primary key default gen_random_uuid(),
  semana_id uuid not null references public.programacao_semana(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  frente_id uuid not null references public.obra_frente(id) on delete cascade,
  -- executor: o equipamento (frente por equipamento; a equipe vem dele) ou a equipe; sem os dois = a frente toda
  equipe_id uuid references public.equipe(id) on delete set null,
  equipamento_id uuid references public.obra_equipamento(id) on delete set null,
  trecho_id uuid not null references public.obra_trecho(id) on delete cascade,
  -- LD, CC, LE (ao menos um quando o local tem lados)
  lados text[] not null default '{}',
  -- metros internos do local, na ordem do trabalho (início → fim); sem a final = um ponto; área = sem posição
  posicao_inicio_m numeric(14,3),
  posicao_fim_m numeric(14,3),
  -- 1 = segunda … 7 = domingo; vazio = a semana toda
  dias smallint[] not null default '{}',
  area text not null default 'Conservação',
  interdicao text,
  obs text,
  ordem integer not null default 0,
  -- o item de demanda do cliente que este item vai atender
  demanda_item_id uuid references public.demanda_item(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_programacao_item_lados check (lados <@ array['LD', 'CC', 'LE']::text[]),
  constraint chk_programacao_item_dias check (dias <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  constraint chk_programacao_item_textos check (
    char_length(area) between 1 and 60 and char_length(coalesce(interdicao, '')) <= 60
    and char_length(coalesce(obs, '')) <= 300)
);
comment on table public.programacao_item is
  'Linha da programação semanal: frente, executor (equipamento ou equipe), local, lados, km de/até (na ordem do trabalho), dias, área, interdição e observação; o executado vem de vw_programacao_item_execucao.';
comment on column public.programacao_item.lados is 'Lados do local (LD, CC, LE): ao menos um quando o local tem lados.';
comment on column public.programacao_item.dias is 'Dias da semana (1 = segunda … 7 = domingo); vazio = a semana toda.';
comment on column public.programacao_item.interdicao is 'Interdição pedida ao centro de operação ("Sem interdição", "Acostamento", "Faixa").';
create index idx_programacao_item_semana on public.programacao_item (semana_id, ordem);
create index idx_programacao_item_obra on public.programacao_item (obra_id);
create index idx_programacao_item_frente on public.programacao_item (frente_id);
create index idx_programacao_item_trecho on public.programacao_item (trecho_id);
create index idx_programacao_item_equipamento on public.programacao_item (equipamento_id) where equipamento_id is not null;
create index idx_programacao_item_equipe on public.programacao_item (equipe_id) where equipe_id is not null;
create index idx_programacao_item_demanda on public.programacao_item (demanda_item_id) where demanda_item_id is not null;

-- A obra vem da semana; semana enviada travada; frente, executor, local, posição e lados conferidos quando mudam
-- (as cascatas que só zeram equipe, equipamento ou item de demanda passam, mesmo na semana enviada).
create function public.fn_programacao_item_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_sem record;
  v_fr record;
  v_eq record;
  v_equipe record;
  tr record;
  v_lado text;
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
     and (new.equipe_id, new.equipamento_id, new.demanda_item_id) is distinct from (old.equipe_id, old.equipamento_id, old.demanda_item_id)
     and (new.equipe_id is not distinct from old.equipe_id
          or (new.equipe_id is null and not exists (select 1 from public.equipe where id = old.equipe_id)))
     and (new.equipamento_id is not distinct from old.equipamento_id
          or (new.equipamento_id is null and not exists (select 1 from public.obra_equipamento where id = old.equipamento_id)))
     and (new.demanda_item_id is not distinct from old.demanda_item_id
          or (new.demanda_item_id is null and not exists (select 1 from public.demanda_item where id = old.demanda_item_id)))
     and (new.semana_id, new.frente_id, new.trecho_id, new.lados, new.posicao_inicio_m, new.posicao_fim_m, new.dias,
          new.area, new.interdicao, new.obs, new.ordem)
         is not distinct from
         (old.semana_id, old.frente_id, old.trecho_id, old.lados, old.posicao_inicio_m, old.posicao_fim_m, old.dias,
          old.area, old.interdicao, old.obs, old.ordem) then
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
    if v_fr.executor = 'equipamento' and new.equipamento_id is null and new.equipe_id is not null then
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
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_programacao_item_antes() from public, anon, authenticated;
create trigger trg_programacao_item_antes before insert or update on public.programacao_item
  for each row execute function public.fn_programacao_item_antes();

-- Item de semana enviada não sai (reabra antes); as cascatas da semana, da frente, do local e da obra passam.
create function public.fn_programacao_item_excluir() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_inicio date;
begin
  if public.excluindo_obra() then return old; end if;
  select inicio into v_inicio from public.programacao_semana where id = old.semana_id and situacao = 'enviada';
  if v_inicio is not null
     and exists (select 1 from public.obra_frente where id = old.frente_id)
     and exists (select 1 from public.obra_trecho where id = old.trecho_id)
     and exists (select 1 from public.obras where id = old.obra_id) then
    raise exception 'A programação da semana de % já foi enviada: reabra-a para alterar', to_char(v_inicio, 'DD/MM/YYYY');
  end if;
  return old;
end
$$;
revoke execute on function public.fn_programacao_item_excluir() from public, anon, authenticated;
create trigger trg_programacao_item_excluir before delete on public.programacao_item
  for each row execute function public.fn_programacao_item_excluir();

-- ── 3. Auxiliares ────────────────────────────────────────────────────────────────────────────────────────────
-- Posição (metros internos) → km na unidade do local, pela numeração dele (o inverso de fn_trecho_posicao_km).
-- Só conta, não lê tabela: as views chamam com as colunas do local.
create function public.fn_posicao_para_km(_posicao_m numeric, _valor_inicial numeric, _unidade text, _divisor_m numeric,
                                          _sentido text) returns numeric
language sql immutable
set search_path to 'public'
as $$
  select case when _posicao_m is null then null else trim_scale(round(
           case when _sentido = 'invertido' then coalesce(_valor_inicial, 0) - _posicao_m / d.div
                else coalesce(_valor_inicial, 0) + _posicao_m / d.div end, 6)) end
    from (select (case _unidade when 'km' then 1000 when 'estaca' then 20 when 'm' then 1
                                else coalesce(nullif(_divisor_m, 0), 1) end)::numeric as div) d
$$;

-- Os dias de trabalho entre _de e _ate pelo calendário padrão da obra: a semana padrão (ou o horário excepcional
-- que cobre o dia) com horas, fora os feriados (fixos e todo ano), a Páscoa (Carnaval, Sexta-feira Santa e Corpus
-- Christi) e a folga anual em dia da semana. Obra sem calendário: segunda a sexta.
create function public.fn_calendario_dias_trabalho(_obra_id uuid, _de date, _ate date) returns setof date
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_cal record;
  d date;
  v_h numeric;
  v_ano integer;
  a integer; b integer; c integer; dd integer; e integer; f integer; g integer; h integer; i integer; k integer;
  l integer; m integer;
  v_pascoa date;
  v_feriado boolean;
begin
  select id, semana into v_cal from public.calendario where obra_id = _obra_id and padrao limit 1;
  d := _de;
  while d <= _ate loop
    if v_cal.id is null then
      v_h := case when extract(isodow from d) <= 5 then 8 else 0 end;
    else
      select (x.semana -> (extract(isodow from d)::int - 1) ->> 'horas')::numeric into v_h
        from public.calendario_definicao x
       where x.calendario_id = v_cal.id and x.tipo = 'horario_excecao' and d between x.data_inicio and x.data_fim
       order by x.data_inicio desc, x.ordem desc
       limit 1;
      v_h := coalesce(v_h, (v_cal.semana -> (extract(isodow from d)::int - 1) ->> 'horas')::numeric, 0);
      if v_h > 0 then
        -- Páscoa do ano (algoritmo gregoriano anônimo)
        v_ano := extract(year from d)::int;
        a := v_ano % 19; b := v_ano / 100; c := v_ano % 100; dd := b / 4; e := b % 4; f := (b + 8) / 25;
        g := (b - f + 1) / 3; h := (19 * a + b - dd - g + 15) % 30; i := c / 4; k := c % 4;
        l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
        v_pascoa := make_date(v_ano, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
        select exists (
          select 1 from public.calendario_definicao x
           where x.calendario_id = v_cal.id
             and ((x.tipo = 'feriado' and x.data_inicio is not null and x.data_fim is not null and (
                     (not x.todo_ano and d between x.data_inicio and x.data_fim)
                     or (x.todo_ano and case when to_char(x.data_inicio, 'MMDD') <= to_char(x.data_fim, 'MMDD')
                                             then to_char(d, 'MMDD') between to_char(x.data_inicio, 'MMDD') and to_char(x.data_fim, 'MMDD')
                                             else to_char(d, 'MMDD') >= to_char(x.data_inicio, 'MMDD')
                                                  or to_char(d, 'MMDD') <= to_char(x.data_fim, 'MMDD') end)))
                  or (x.tipo = 'pascoa' and d in (v_pascoa - 48, v_pascoa - 47, v_pascoa - 2, v_pascoa + 60))
                  or (x.tipo = 'folga_semana' and x.data_inicio is not null and x.dia_semana is not null
                      and d = (select b0 + ((x.dia_semana - (extract(isodow from b0)::int - 1) + 7) % 7)
                                 from (select (x.data_inicio + make_interval(years => v_ano - extract(year from x.data_inicio)::int))::date as b0) s)))
        ) into v_feriado;
        if v_feriado then v_h := 0; end if;
      end if;
    end if;
    if v_h > 0 then return next d; end if;
    d := d + 1;
  end loop;
end
$$;
revoke execute on function public.fn_calendario_dias_trabalho(uuid, date, date) from public, anon, authenticated;

-- ── 4. O que as telas leem ───────────────────────────────────────────────────────────────────────────────────
-- O item com os nomes, o km na numeração do local e o executado na semana (regra no cabeçalho).
create view public.vw_programacao_item_execucao with (security_invoker = 'true') as
 select i.id,
    i.semana_id,
    i.obra_id,
    s.inicio as semana_inicio,
    (s.inicio + 6) as semana_fim,
    s.situacao as semana_situacao,
    i.ordem,
    i.frente_id,
    f.nome as frente_nome,
    f.layout as frente_layout,
    f.executor as frente_executor,
    f.ordem as frente_ordem,
    i.equipamento_id,
    oe.apelido as equipamento_apelido,
    i.equipe_id,
    q.nome as equipe_nome,
    coalesce(oe.apelido, q.nome) as executor_nome,
    i.trecho_id,
    t.nome as trecho_nome,
    t.tipo as trecho_tipo,
    t.unidade_espaco_padrao as trecho_unidade,
    i.lados,
    ( select coalesce(jsonb_agg(jsonb_build_object('lado', u.l, 'rotulo', coalesce(t.lado_rotulos ->> u.l, u.l)) order by u.o), '[]'::jsonb)
        from unnest(i.lados) with ordinality as u(l, o)) as lados_rotulos,
    ( select string_agg(coalesce(t.lado_rotulos ->> u.l, u.l), ' / ' order by u.o)
        from unnest(i.lados) with ordinality as u(l, o)) as lados_texto,
    i.posicao_inicio_m,
    i.posicao_fim_m,
    public.fn_posicao_para_km(i.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                              t.unidade_custom_divisor_m, t.geometry_sentido) as km_inicial,
    public.fn_posicao_para_km(i.posicao_fim_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                              t.unidade_custom_divisor_m, t.geometry_sentido) as km_final,
    i.dias,
    i.area,
    i.interdicao,
    i.obs,
    i.demanda_item_id,
    dmt.nome as demanda_tipo,
    dm.numero as demanda_numero,
    di.situacao as demanda_situacao,
    x.medida,
    case when x.medida = 'extensao' then x.ext * greatest(cardinality(i.lados), 1) end as extensao_programada_m,
    case when x.medida = 'extensao' then round(coalesce(ex.executada, 0), 3) end as extensao_executada_m,
    case when x.medida = 'extensao'
         then round(100 * coalesce(ex.executada, 0) / (x.ext * greatest(cardinality(i.lados), 1)), 1) end as percentual_executado,
    coalesce(ex.lancamentos, 0) as lancamentos,
    ex.ultimo_lancamento,
    i.created_at,
    i.updated_at
   from public.programacao_item i
     join public.programacao_semana s on s.id = i.semana_id
     join public.obra_frente f on f.id = i.frente_id
     join public.obra_trecho t on t.id = i.trecho_id
     left join public.obra_equipamento oe on oe.id = i.equipamento_id
     left join public.equipe q on q.id = i.equipe_id
     left join public.demanda_item di on di.id = i.demanda_item_id
     left join public.demanda dm on dm.id = di.demanda_id
     left join public.obra_demanda_tipo dmt on dmt.id = dm.tipo_id
     cross join lateral (
       select least(i.posicao_inicio_m, coalesce(i.posicao_fim_m, i.posicao_inicio_m)) as lo,
              greatest(i.posicao_inicio_m, coalesce(i.posicao_fim_m, i.posicao_inicio_m)) as hi,
              abs(coalesce(i.posicao_fim_m, i.posicao_inicio_m) - i.posicao_inicio_m) as ext,
              case when f.layout in ('area_lado', 'area_tres_lados', 'extensao', 'extensao_lados') and t.tipo = 'eixo'
                        and i.posicao_fim_m is not null and i.posicao_fim_m <> i.posicao_inicio_m
                   then 'extensao' else 'contagem' end as medida) x
     left join lateral (
       with m as (
         select p.data, p.lado, p.posicao_inicio_m as pi, coalesce(p.posicao_fim_m, p.posicao_inicio_m) as pf
           from public.acompanhamento_producao p
          where p.obra_id = i.obra_id and p.frente_id = i.frente_id and p.trecho_id = i.trecho_id
            and p.data between s.inicio and s.inicio + 6
            and (i.equipamento_id is null or p.equipamento_id = i.equipamento_id)
            and (i.equipamento_id is not null or i.equipe_id is null or p.equipe_id = i.equipe_id)
            and (p.lado is null or cardinality(i.lados) = 0 or p.lado = any (i.lados))
            -- na extensão, a faixa tem de entrar na do item (encostar na ponta não conta); no ponto, tocar basta
            and (t.tipo = 'area'
                 or (x.medida = 'extensao' and p.posicao_inicio_m < x.hi
                     and coalesce(p.posicao_fim_m, p.posicao_inicio_m) > x.lo)
                 or (x.medida <> 'extensao' and p.posicao_inicio_m <= x.hi
                     and coalesce(p.posicao_fim_m, p.posicao_inicio_m) >= x.lo))
       ), seg as (
         select u.lado, greatest(m.pi, x.lo) as a, least(m.pf, x.hi) as b
           from m
           cross join unnest(case when cardinality(i.lados) = 0 then array[null::text] else i.lados end) as u(lado)
          where x.medida = 'extensao' and (m.lado is null or u.lado is null or m.lado = u.lado)
       ), ord as (
         select seg.a, seg.b,
                max(seg.b) over (partition by seg.lado order by seg.a, seg.b rows between unbounded preceding and 1 preceding) as ant
           from seg where seg.b > seg.a
       )
       select (select count(*) from m) as lancamentos,
              (select max(m.data) from m) as ultimo_lancamento,
              (select sum(greatest(0, ord.b - greatest(ord.a, coalesce(ord.ant, ord.a)))) from ord) as executada
     ) ex on true;

-- A semana com os totais (e por frente). lancamentos soma os de cada item: um lançamento que cai em dois itens
-- conta nos dois. Concluído = extensão a 100% (≥ 99,95%) ou, na contagem, ao menos um lançamento.
create view public.vw_programacao_semana_resumo with (security_invoker = 'true') as
 select s.id,
    s.obra_id,
    s.inicio,
    (s.inicio + 6) as fim,
    s.situacao,
    s.enviada_em,
    s.enviada_por,
    pr.nome as enviada_por_nome,
    s.obs,
    (s.inicio = (date_trunc('week', (now() at time zone 'America/Sao_Paulo')))::date) as semana_atual,
    coalesce(r.itens, 0) as itens,
    coalesce(r.itens_com_execucao, 0) as itens_com_execucao,
    coalesce(r.itens_concluidos, 0) as itens_concluidos,
    r.extensao_programada_m,
    r.extensao_executada_m,
    r.percentual_executado,
    coalesce(r.lancamentos, 0) as lancamentos,
    coalesce(r.frentes, '[]'::jsonb) as frentes,
    s.created_at,
    s.updated_at
   from public.programacao_semana s
     left join public.profiles pr on pr.id = s.enviada_por
     left join lateral (
       with v as materialized (
         select * from public.vw_programacao_item_execucao v0 where v0.semana_id = s.id
       )
       select count(*) as itens,
              count(*) filter (where v.lancamentos > 0) as itens_com_execucao,
              count(*) filter (where (v.medida = 'extensao' and v.percentual_executado >= 99.95)
                                  or (v.medida = 'contagem' and v.lancamentos > 0)) as itens_concluidos,
              sum(v.extensao_programada_m) as extensao_programada_m,
              sum(v.extensao_executada_m) as extensao_executada_m,
              round(100 * sum(v.extensao_executada_m) / nullif(sum(v.extensao_programada_m), 0), 1) as percentual_executado,
              sum(v.lancamentos) as lancamentos,
              ( select jsonb_agg(jsonb_build_object(
                         'frente_id', g.frente_id, 'frente_nome', g.frente_nome, 'itens', g.itens,
                         'itens_com_execucao', g.com, 'extensao_programada_m', g.prog, 'extensao_executada_m', g.exe,
                         'percentual_executado', round(100 * g.exe / nullif(g.prog, 0), 1), 'lancamentos', g.lanc)
                       order by g.frente_ordem, g.frente_nome)
                  from (select v.frente_id, v.frente_nome, v.frente_ordem, count(*) as itens,
                               count(*) filter (where v.lancamentos > 0) as com, sum(v.extensao_programada_m) as prog,
                               sum(v.extensao_executada_m) as exe, sum(v.lancamentos) as lanc
                          from v group by v.frente_id, v.frente_nome, v.frente_ordem) g) as frentes
         from v
     ) r on true;

-- ── 5. Gravação (quem planeja a obra) ────────────────────────────────────────────────────────────────────────
-- Cria ou altera a semana com os itens, numa transação. _dados:
--   { id? | inicio (a segunda-feira: AAAA-MM-DD ou DD/MM/AAAA), obs?,
--     itens?: [{ id?, remover?, frente_id, equipamento_id?, equipe_id?, trecho_id, lados (códigos LD/CC/LE ou o
--                nome do lado no local: "Sul"), posicao_inicio_m? | km_inicial?, posicao_fim_m? | km_final?,
--                dias? ([1..7]), area?, interdicao?, obs?, ordem?, demanda_item_id? }] }
-- Sem id, a semana da obra com o mesmo início é usada (criada se não existe). Item com id altera só o que vem (a
-- chave nula limpa); sem id cria; remover: true exclui. Item novo com demanda_item_id e sem local copia da demanda o
-- local, o km, o lado, a frente e a equipe (frente por equipe). Trocar o equipamento sem dizer a equipe refaz a
-- equipe pela do equipamento. Erro num item desfaz tudo e diz qual ("Item 2: …"). Devolve o id da semana.
create function public.programacao_salvar(_obra_id uuid, _dados jsonb) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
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
  v_dem_lado text;
  v_dem_pi numeric;
  v_dem_pf numeric;
  v_dem_frente uuid;
  v_dem_equipe uuid;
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
  if not public.chamada_autorizada(_obra_id, 'planejar') then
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
        v_dem_pi := null; v_dem_pf := null; v_dem_frente := null; v_dem_equipe := null;
        if nullif(it->>'demanda_item_id', '') is not null then
          select di.id, di.obra_id, di.trecho_id, di.lado, di.posicao_inicio_m, di.posicao_fim_m, di.frente_id, di.equipe_id
            into v_dem, v_dem_obra, v_dem_trecho, v_dem_lado, v_dem_pi, v_dem_pf, v_dem_frente, v_dem_equipe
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
        elsif v_item is null and v_dem is not null and v_dem_lado is not null and not (it ? 'trecho_id') then
          v_lados := array[v_dem_lado];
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
          v_frente := coalesce(nullif(it->>'frente_id', '')::uuid, v_dem_frente);
          if v_frente is null then raise exception 'Informe a frente do item (frente_id)'; end if;
          if v_trecho is null then raise exception 'Informe o local do item (trecho_id)'; end if;
          select executor into v_exec from public.obra_frente where id = v_frente;
          v_ord := v_ord + 1;
          insert into public.programacao_item
            (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m,
             dias, area, interdicao, obs, ordem, demanda_item_id)
          values
            (v_id, _obra_id, v_frente,
             case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid
                  when v_dem is not null and v_exec = 'equipe' then v_dem_equipe end,
             nullif(it->>'equipamento_id', '')::uuid, v_trecho, coalesce(v_lados, '{}'), v_pi, v_pf, coalesce(v_dias, '{}'),
             it->>'area', it->>'interdicao', it->>'obs', coalesce(nullif(it->>'ordem', '')::integer, v_ord), v_dem);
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
            demanda_item_id = case when it ? 'demanda_item_id' then nullif(it->>'demanda_item_id', '')::uuid else demanda_item_id end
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
$$;

-- Envia a semana (marca enviada; o banco grava quando e quem). Exige itens. Já enviada: devolve como está.
-- Devolve a semana como em vw_programacao_semana_resumo.
create function public.programacao_enviar(_semana_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
  v_res jsonb;
begin
  select id, obra_id, situacao into v from public.programacao_semana where id = _semana_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'planejar') then
    raise exception 'Semana da programação não encontrada ou sem permissão para enviar' using errcode = '42501';
  end if;
  if v.situacao <> 'enviada' then
    update public.programacao_semana set situacao = 'enviada' where id = _semana_id;
  end if;
  select to_jsonb(r) into v_res from public.vw_programacao_semana_resumo r where r.id = _semana_id;
  return v_res;
end
$$;

-- Reabre a semana enviada (volta a rascunho; enviada_em/enviada_por ficam com o último envio). Devolve a semana.
create function public.programacao_reabrir(_semana_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
  v_res jsonb;
begin
  select id, obra_id, situacao into v from public.programacao_semana where id = _semana_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'planejar') then
    raise exception 'Semana da programação não encontrada ou sem permissão para reabrir' using errcode = '42501';
  end if;
  if v.situacao <> 'rascunho' then
    update public.programacao_semana set situacao = 'rascunho' where id = _semana_id;
  end if;
  select to_jsonb(r) into v_res from public.vw_programacao_semana_resumo r where r.id = _semana_id;
  return v_res;
end
$$;

-- Copia os itens da semana _de para a semana _para (criada em rascunho se não existe). Recusa se o destino já tem
-- itens, a menos de _substituir (troca os itens), e se o destino foi enviado. Ficam de fora os itens de frente,
-- equipamento ou equipe inativos; o item de demanda só segue se ainda estiver pendente. Devolve o id do destino.
create function public.programacao_copiar(_obra_id uuid, _de date, _para date, _substituir boolean default false)
returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_de uuid;
  v_para record;
  n integer;
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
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
  insert into public.programacao_item
    (semana_id, obra_id, frente_id, equipe_id, equipamento_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m, dias,
     area, interdicao, obs, ordem, demanda_item_id)
  select v_para.id, _obra_id, i.frente_id, i.equipe_id, i.equipamento_id, i.trecho_id, i.lados, i.posicao_inicio_m,
         i.posicao_fim_m, i.dias, i.area, i.interdicao, i.obs, i.ordem,
         case when di.situacao in ('aberto', 'em_atendimento') then i.demanda_item_id end
    from public.programacao_item i
    join public.obra_frente f on f.id = i.frente_id and f.ativa
    left join public.obra_equipamento e on e.id = i.equipamento_id
    left join public.equipe q on q.id = i.equipe_id
    left join public.demanda_item di on di.id = i.demanda_item_id
   where i.semana_id = v_de
     and (i.equipamento_id is null or e.ativo)
     and (i.equipe_id is null or q.ativo)
   order by i.ordem, i.created_at;
  return v_para.id;
end
$$;

-- ── 6. Sugestão (não grava) ──────────────────────────────────────────────────────────────────────────────────
-- Para a semana _inicio, por executor ativo de cada frente ativa (equipamento na frente por equipamento, equipe na
-- frente por equipe) com lançamento nos últimos 60 dias, e por local e lado dos dois últimos dias dele: onde parou,
-- o sentido, a produção média diária das 2 semanas antes (até hoje) e a proposta (regra no cabeçalho). Devolve
-- { inicio, fim, janela: { de, ate }, dias_uteis: [1..7], sugestoes: [{ frente_id, frente_nome, frente_layout,
--   executor ('equipamento' | 'equipe'), equipamento_id, equipamento_apelido, equipe_id, equipe_nome, trecho_id,
--   trecho_nome, lados, lados_texto, onde_parou: { data, posicao_m, km }, sentido ('crescente' | 'decrescente', no
--   km do local), sentido_origem ('historico' | 'gps' | 'padrao'), dias_trabalhados, media_diaria_m,
--   proposta: { frente_id, equipamento_id, equipe_id, trecho_id, lados, posicao_inicio_m, posicao_fim_m, km_inicial,
--   km_final, dias, extensao_m, limitado_pelo_fim } | null, motivo, ja_programado }] }.
-- motivo (sem proposta): sem_producao_recente | frente_por_ponto | semana_sem_dia_util | fim_do_local.
create function public.programacao_sugerir(_obra_id uuid, _inicio date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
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
  if not public.chamada_autorizada(_obra_id, 'planejar') then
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
$$;

-- ── 7. App de campo ──────────────────────────────────────────────────────────────────────────────────────────
-- A semana atual e a próxima (rascunho ou enviada; o app mostra a situação), com os itens: frente, executor, local,
-- lados com o nome, km de/até na numeração do local, dias, área, interdição, observação, a demanda e o executado até
-- agora. `versao` é o md5 do conteúdo: com _versao igual à atual, só { versao, sem_mudanca: true }.
create function public.campo_programacao(_obra_id uuid, _versao text default null) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v jsonb;
  v_versao text;
  v_seg date := (date_trunc('week', (now() at time zone 'America/Sao_Paulo')))::date;
begin
  perform public.campo_assert(_obra_id);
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
               from public.vw_programacao_item_execucao x where x.semana_id = s.id), '[]'::jsonb))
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
$$;

-- ── 8. Regras de acesso ──────────────────────────────────────────────────────────────────────────────────────
-- Leitura: quem lança produção na obra (god, adm, engenheiro, apoio e apontador; o cliente não). Gravação: quem
-- planeja a obra (pelas funções ou direto, com as mesmas regras dos gatilhos).
alter table public.programacao_semana enable row level security;
alter table public.programacao_item enable row level security;

create policy programacao_semana_select on public.programacao_semana for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy programacao_semana_insert on public.programacao_semana for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy programacao_semana_update on public.programacao_semana for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy programacao_semana_delete on public.programacao_semana for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy programacao_item_select on public.programacao_item for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy programacao_item_insert on public.programacao_item for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy programacao_item_update on public.programacao_item for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy programacao_item_delete on public.programacao_item for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

revoke all on table public.programacao_semana, public.programacao_item, public.vw_programacao_item_execucao,
  public.vw_programacao_semana_resumo from anon;
