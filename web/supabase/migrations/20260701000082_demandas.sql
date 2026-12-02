-- 0082 — Demandas do cliente (conserva, etapa 2): pedidos formais com prazo, como o termo de ocorrência do fiscal,
-- o levantamento de pontos a corrigir e os pedidos do centro de operação. Nada por cliente: cada obra tem os seus
-- TIPOS DE DEMANDA (nome curto, descrição e prazo padrão em horas).
--
--   1. obra_demanda_tipo: os tipos de demanda da obra.
--   2. demanda: o pedido (tipo, número, quem enviou, quando chegou, prazo, lote de importação e arquivo).
--   3. demanda_item: cada ponto do pedido (local, lado, km, elemento, ação, detalhe, prazo próprio) e o atendimento
--      (situação, quando, quem, observação; app_uuid para o reenvio do app).
--   4. acompanhamento_foto ganha demanda_item_id e papel (evidencia = a foto do pedido; correcao = a resposta) e
--      acompanhamento_producao ganha demanda_item_id (o lançamento feito para atender o item).
--   5. vw_demanda_item e vw_demanda_resumo: prazo efetivo, vencido/vencendo e a situação da demanda pelos itens.
--   6. Funções: demanda_tipos_salvar, demanda_salvar, demandas_importar, demandas_importacao_desfazer,
--      demanda_item_atender, demanda_foto_registrar; no app, campo_demandas, campo_sync_demanda e
--      campo_registrar_foto (aceita a foto de correção do item).
--   7. acompanhamento_alerta aceita o tipo demanda_prazo (a Edge Function de alertas gera um por item).
--   8. As views da produção e das fotos ganham as colunas no fim; a galeria deixa de fora a foto de evidência (é a
--      foto que o cliente mandou, não um registro da obra).
--      O resumo da obra (vw_acompanhamento_obra_resumo) também a deixa fora do total de fotos, das fotos com
--      posição e da cobertura fotográfica.
--   9. obra_prontidao: a obra de conserva ganha a etapa "Tipos de demanda" (aviso sem tipo; nunca pendência).
--  10. Storage: quem lança na obra lê as fotos da pasta <empresa>/<obra>/demanda/ (o apontador vê a evidência).
--
-- Regras:
--   * Prazo efetivo do item = o prazo do item; sem ele, o da demanda; sem ele, a chegada da demanda + o prazo padrão
--     do tipo (horas). Prazo informado só com a data (AAAA-MM-DD ou DD/MM/AAAA) vale até o fim desse dia no fuso
--     -03:00 (23:59:59). A chegada informada só com a data vale do começo do dia (00:00 -03:00).
--   * Situação do item: aberto → em_atendimento → atendido, ou cancelado. atendido_em e atendido_por são gravados
--     pelo banco na mudança (atendido e cancelado: quando e quem encerrou; em_atendimento: quem pegou); reabrir
--     (aberto) limpa os dois. Foto de correção num item aberto o põe em atendimento.
--   * Situação da demanda (derivada dos itens): sem itens = aberta; nenhum item pendente (aberto ou em atendimento)
--     = atendida (com ao menos um atendido) ou cancelada (todos cancelados); pendentes com algum atendido ou em
--     atendimento = em_atendimento; senão aberta. Prazo da demanda = o menor prazo efetivo entre os itens pendentes.
--     Vencido = prazo antes de agora; vencendo = prazo nas próximas 6 h (só itens pendentes).
--   * Leitura: quem lança produção na obra (god, adm, engenheiro, apoio, apontador); o cliente da obra não lê.
--     Gravação dos tipos, das demandas e da importação: quem planeja a obra. Atender: quem lança produção (apoio e
--     apontador só ligam lançamentos próprios e só reabrem o que eles mesmos atenderam); cancelar e reabrir item
--     cancelado: quem planeja.
--   * Posição: metros internos do local, como na produção (km_inicial/km_final na unidade do local também valem: o
--     banco converte pela numeração do local). Sem local, a posição e o lado ficam vazios e o texto original fica em
--     local_texto, lado_texto e km_texto.
--   * Fotos de evidência e de correção ficam no bucket acompanhamento-fotos, em <empresa>/<obra>/demanda/<uuid>.jpg.
--     Item ou demanda excluídos deixam as fotos sem item (demanda_item_id nulo): quem exclui apaga os arquivos pela
--     Edge Function acompanhamento-foto-delete (as funções de exclusão devolvem os ids).

-- ── 1. Tipos de demanda ──────────────────────────────────────────────────────────────────────────────────────
create table public.obra_demanda_tipo (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- nome curto ("TRO")
  nome text not null,
  descricao text,
  -- prazo padrão, em horas, contado da chegada da demanda (sem ele, o prazo vem da demanda ou do item)
  prazo_horas integer,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_obra_demanda_tipo_nome check (btrim(nome) <> '' and char_length(nome) <= 30),
  constraint chk_obra_demanda_tipo_prazo check (prazo_horas is null or prazo_horas between 1 and 8760)
);
comment on table public.obra_demanda_tipo is
  'Tipos de demanda do cliente na obra (pedido do fiscal, levantamento de pontos, pedido do centro de operação…), com o prazo padrão em horas.';
create unique index uq_obra_demanda_tipo_nome on public.obra_demanda_tipo (obra_id, lower(nome));

create function public.fn_obra_demanda_tipo_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  new.nome := btrim(new.nome);
  new.descricao := nullif(btrim(new.descricao), '');
  if tg_op = 'UPDATE' and new.obra_id <> old.obra_id then
    raise exception 'O tipo de demanda não muda de obra';
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_obra_demanda_tipo_antes() from public, anon, authenticated;
create trigger trg_obra_demanda_tipo_antes before insert or update on public.obra_demanda_tipo
  for each row execute function public.fn_obra_demanda_tipo_antes();

-- ── 2. Demandas ──────────────────────────────────────────────────────────────────────────────────────────────
create table public.demanda (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- sem cascata: o tipo com demandas não é excluído (desative-o)
  tipo_id uuid not null references public.obra_demanda_tipo(id),
  numero text not null,
  descricao text,
  -- quem enviou (o fiscal, o centro de operação…)
  origem text,
  recebida_em timestamptz not null default now(),
  prazo_em timestamptz,
  -- lote da importação (desfeito inteiro por demandas_importacao_desfazer) e o arquivo de onde veio
  importacao_id uuid,
  arquivo_nome text,
  criado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_demanda_numero unique (obra_id, tipo_id, numero),
  constraint chk_demanda_numero check (btrim(numero) <> '' and char_length(numero) <= 60)
);
comment on table public.demanda is
  'Pedido formal do cliente com prazo (o termo de ocorrência do fiscal, o levantamento de pontos, o pedido do centro de operação). A situação vem dos itens (vw_demanda_resumo).';
create index idx_demanda_obra on public.demanda (obra_id, recebida_em desc);
create index idx_demanda_tipo on public.demanda (tipo_id);
create index idx_demanda_importacao on public.demanda (importacao_id) where importacao_id is not null;

create function public.fn_demanda_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  new.numero := btrim(new.numero);
  new.descricao := nullif(btrim(new.descricao), '');
  new.origem := nullif(btrim(new.origem), '');
  new.arquivo_nome := nullif(btrim(new.arquivo_nome), '');
  if tg_op = 'UPDATE' and new.obra_id <> old.obra_id then
    raise exception 'A demanda não muda de obra';
  end if;
  if (tg_op = 'INSERT' or new.tipo_id is distinct from old.tipo_id)
     and not exists (select 1 from public.obra_demanda_tipo t where t.id = new.tipo_id and t.obra_id = new.obra_id) then
    raise exception 'Tipo de demanda de outra obra';
  end if;
  if tg_op = 'INSERT' then
    new.criado_por := coalesce(new.criado_por, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_demanda_antes() from public, anon, authenticated;
create trigger trg_demanda_antes before insert or update on public.demanda
  for each row execute function public.fn_demanda_antes();

-- ── 3. Itens da demanda ──────────────────────────────────────────────────────────────────────────────────────
create table public.demanda_item (
  id uuid primary key default gen_random_uuid(),
  demanda_id uuid not null references public.demanda(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  ordem integer not null default 0,
  -- a quem o pedido foi endereçado, como veio (a aba da planilha: "Equipe Roçada")
  grupo text,
  equipe_id uuid references public.equipe(id) on delete set null,
  frente_id uuid references public.obra_frente(id) on delete set null,
  trecho_id uuid references public.obra_trecho(id) on delete set null,
  lado text,
  -- metros internos do local, como na produção (sem a final = um ponto)
  posicao_inicio_m numeric(14,3),
  posicao_fim_m numeric(14,3),
  -- como veio no pedido: a rodovia, o sentido e o km
  local_texto text,
  lado_texto text,
  km_texto text,
  elemento text,
  acao text,
  -- o resto do pedido em texto ("Tipo: PARE · Dimensão: 0,60 m") e as colunas que não têm lugar, como vieram
  detalhe text,
  extras jsonb,
  -- prazo próprio do item (sobrepõe o da demanda)
  prazo_em timestamptz,
  situacao text not null default 'aberto',
  -- atendido/cancelado: quando e quem encerrou; em_atendimento: quem pegou
  atendido_em timestamptz,
  atendido_por uuid references public.profiles(id) on delete set null,
  obs_atendimento text,
  -- o último registro do app aplicado ao item (reenvio do mesmo registro não muda nada)
  app_uuid uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_demanda_item_lado check (lado in ('LD', 'CC', 'LE')),
  constraint chk_demanda_item_situacao check (situacao in ('aberto', 'em_atendimento', 'atendido', 'cancelado')),
  constraint chk_demanda_item_extras check (extras is null or (jsonb_typeof(extras) = 'object' and length(extras::text) <= 4000)),
  constraint chk_demanda_item_textos check (
    char_length(coalesce(grupo, '')) <= 120 and char_length(coalesce(local_texto, '')) <= 120
    and char_length(coalesce(lado_texto, '')) <= 60 and char_length(coalesce(km_texto, '')) <= 60
    and char_length(coalesce(elemento, '')) <= 300 and char_length(coalesce(acao, '')) <= 300
    and char_length(coalesce(detalhe, '')) <= 2000 and char_length(coalesce(obs_atendimento, '')) <= 2000)
);
comment on table public.demanda_item is
  'Ponto de uma demanda do cliente: onde (local, lado, km), o quê (elemento, ação, detalhe), o prazo próprio e o atendimento (situação, quando, quem, observação). Fotos de evidência e de correção em acompanhamento_foto (demanda_item_id, papel).';
comment on column public.demanda_item.situacao is
  'aberto | em_atendimento | atendido | cancelado. atendido_em/atendido_por são gravados pelo banco na mudança.';
create index idx_demanda_item_demanda on public.demanda_item (demanda_id, ordem);
create index idx_demanda_item_obra on public.demanda_item (obra_id, situacao);
create index idx_demanda_item_trecho on public.demanda_item (trecho_id) where trecho_id is not null;
create index idx_demanda_item_equipe on public.demanda_item (equipe_id) where equipe_id is not null;
create index idx_demanda_item_frente on public.demanda_item (frente_id) where frente_id is not null;
create unique index uq_demanda_item_app_uuid on public.demanda_item (app_uuid) where app_uuid is not null;

-- A obra vem da demanda; equipe, frente e local da mesma obra; posição e lado conferidos contra o local (só quando
-- mudam: as cascatas que zeram equipe, frente ou local passam); atendido_em/atendido_por na mudança da situação.
create function public.fn_demanda_item_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  tr record;
  v_cascata boolean;
  v_em timestamptz;
  v_por uuid;
  v_tmp numeric;
begin
  if tg_op = 'INSERT' or new.demanda_id is distinct from old.demanda_id then
    select obra_id into v_obra from public.demanda where id = new.demanda_id;
    if v_obra is null then raise exception 'Demanda inexistente'; end if;
    if tg_op = 'UPDATE' and v_obra <> old.obra_id then raise exception 'O item não muda de obra'; end if;
    new.obra_id := v_obra;
  elsif new.obra_id is distinct from old.obra_id then
    raise exception 'O item não muda de obra';
  end if;

  new.grupo := nullif(btrim(new.grupo), '');
  new.local_texto := nullif(btrim(new.local_texto), '');
  new.lado_texto := nullif(btrim(new.lado_texto), '');
  new.km_texto := nullif(btrim(new.km_texto), '');
  new.elemento := nullif(btrim(new.elemento), '');
  new.acao := nullif(btrim(new.acao), '');
  new.detalhe := nullif(btrim(new.detalhe), '');
  new.obs_atendimento := nullif(btrim(new.obs_atendimento), '');
  new.lado := nullif(upper(btrim(new.lado)), '');
  if new.extras = '{}'::jsonb then new.extras := null; end if;

  if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id)
     and not exists (select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id) then
    raise exception 'Equipe de outra obra';
  end if;
  if new.frente_id is not null and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id)
     and not exists (select 1 from public.obra_frente f where f.id = new.frente_id and f.obra_id = new.obra_id) then
    raise exception 'Frente de outra obra';
  end if;

  if tg_op = 'INSERT' or new.trecho_id is distinct from old.trecho_id
     or new.posicao_inicio_m is distinct from old.posicao_inicio_m
     or new.posicao_fim_m is distinct from old.posicao_fim_m
     or new.lado is distinct from old.lado then
    if new.trecho_id is null then
      new.posicao_inicio_m := null;
      new.posicao_fim_m := null;
      v_cascata := tg_op = 'UPDATE' and old.trecho_id is not null
                   and not exists (select 1 from public.obra_trecho t where t.id = old.trecho_id);
      if v_cascata then
        new.lado := null;
      elsif new.lado is not null then
        raise exception 'Informe o local do item para dizer o lado';
      end if;
    else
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
        if new.posicao_fim_m is not null and new.posicao_inicio_m > new.posicao_fim_m then
          v_tmp := new.posicao_inicio_m;
          new.posicao_inicio_m := new.posicao_fim_m;
          new.posicao_fim_m := v_tmp;
        end if;
        if new.posicao_inicio_m < -0.005
           or coalesce(new.posicao_fim_m, new.posicao_inicio_m) > tr.comprimento_m + 0.005 then
          raise exception 'Posição fora do local "%" (0 a % m)', tr.nome, round(tr.comprimento_m, 2);
        end if;
      end if;
      if new.lado is not null and (tr.lado_rotulos is null or not (tr.lado_rotulos ? new.lado)) then
        raise exception 'O local "%" não tem o lado %', tr.nome, new.lado;
      end if;
    end if;
  end if;

  -- atendimento: o banco grava quando e quem na mudança da situação (o que quem chama mandou vale)
  if tg_op = 'INSERT' or new.situacao is distinct from old.situacao then
    v_em := case when tg_op = 'INSERT' then new.atendido_em
                 when new.atendido_em is distinct from old.atendido_em then new.atendido_em end;
    v_por := case when tg_op = 'INSERT' then new.atendido_por
                  when new.atendido_por is distinct from old.atendido_por then new.atendido_por end;
    if new.situacao = 'aberto' then
      new.atendido_em := null;
      new.atendido_por := null;
    elsif new.situacao = 'em_atendimento' then
      new.atendido_em := null;
      new.atendido_por := coalesce(v_por, auth.uid());
    else
      new.atendido_em := coalesce(v_em, now());
      new.atendido_por := coalesce(v_por, auth.uid());
    end if;
  elsif new.situacao = 'aberto' then
    new.atendido_em := null;
    new.atendido_por := null;
  elsif new.situacao = 'em_atendimento' then
    new.atendido_em := null;
  end if;
  if new.atendido_em > now() + interval '10 minutes' then
    raise exception 'A data do atendimento está no futuro';
  end if;

  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_demanda_item_antes() from public, anon, authenticated;
create trigger trg_demanda_item_antes before insert or update on public.demanda_item
  for each row execute function public.fn_demanda_item_antes();

-- ── 4. Fotos e lançamentos ligados ao item ───────────────────────────────────────────────────────────────────
alter table public.acompanhamento_foto
  add column demanda_item_id uuid references public.demanda_item(id) on delete set null,
  add column papel text,
  add constraint chk_acomp_foto_papel check (papel in ('evidencia', 'correcao'));
comment on column public.acompanhamento_foto.demanda_item_id is
  'Item de demanda do cliente a que a foto pertence (papel diz se é a evidência do pedido ou a correção). Item excluído deixa a foto sem item.';
comment on column public.acompanhamento_foto.papel is
  'evidencia = a foto que veio com o pedido do cliente (fora da galeria); correcao = a foto da resposta.';
create index idx_acomp_foto_demanda_item on public.acompanhamento_foto (demanda_item_id) where demanda_item_id is not null;

alter table public.acompanhamento_producao
  add column demanda_item_id uuid references public.demanda_item(id) on delete set null;
comment on column public.acompanhamento_producao.demanda_item_id is
  'Item de demanda do cliente que o lançamento atendeu (ligado por demanda_item_atender ou campo_sync_demanda).';
create index idx_acomp_prod_demanda_item on public.acompanhamento_producao (demanda_item_id)
  where demanda_item_id is not null;

-- Foto ligada ao item: item da mesma obra; papel obrigatório (padrão correção); a evidência é de quem cadastra as
-- demandas e não se liga a um lançamento. A cascata que tira o item (exclusão) passa.
create function public.fn_acomp_foto_demanda() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
begin
  if new.demanda_item_id is null then
    if tg_op = 'INSERT' and new.papel is not null then
      raise exception 'A foto de evidência ou de correção precisa do item da demanda';
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' or new.demanda_item_id is distinct from old.demanda_item_id or new.papel is distinct from old.papel then
    select obra_id into v_obra from public.demanda_item where id = new.demanda_item_id;
    if v_obra is null then raise exception 'Item de demanda inexistente'; end if;
    if v_obra <> new.obra_id then raise exception 'Item de demanda de outra obra'; end if;
    new.papel := coalesce(new.papel, 'correcao');
    if new.papel = 'evidencia' then
      if new.producao_id is not null then
        raise exception 'A foto de evidência é a do pedido: não se liga a um lançamento';
      end if;
      if auth.uid() is not null and not public.pode_planejar_obra(new.obra_id) then
        raise exception 'Só quem cadastra as demandas anexa a foto de evidência' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.fn_acomp_foto_demanda() from public, anon, authenticated;
create trigger trg_acomp_foto_demanda before insert or update of demanda_item_id, papel on public.acompanhamento_foto
  for each row execute function public.fn_acomp_foto_demanda();

-- A foto de correção que chega num item aberto o põe em atendimento (quem mandou a foto pegou o item).
create function public.fn_acomp_foto_demanda_depois() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.papel = 'correcao' and new.demanda_item_id is not null and new.excluida_em is null then
    update public.demanda_item
       set situacao = 'em_atendimento', atendido_por = coalesce(new.enviado_por, auth.uid())
     where id = new.demanda_item_id and situacao = 'aberto';
  end if;
  return null;
end
$$;
revoke execute on function public.fn_acomp_foto_demanda_depois() from public, anon, authenticated;
create trigger trg_acomp_foto_demanda_depois after insert on public.acompanhamento_foto
  for each row execute function public.fn_acomp_foto_demanda_depois();

-- Lançamento ligado ao item: item da mesma obra (a cascata que tira o item passa).
create function public.fn_acomp_prod_demanda() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.demanda_item_id is not null
     and (tg_op = 'INSERT' or new.demanda_item_id is distinct from old.demanda_item_id or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.demanda_item i where i.id = new.demanda_item_id and i.obra_id = new.obra_id) then
    raise exception 'Item de demanda de outra obra';
  end if;
  return new;
end
$$;
revoke execute on function public.fn_acomp_prod_demanda() from public, anon, authenticated;
create trigger trg_acomp_prod_demanda before insert or update of demanda_item_id, obra_id on public.acompanhamento_producao
  for each row execute function public.fn_acomp_prod_demanda();

-- ── 5. O que as telas leem ───────────────────────────────────────────────────────────────────────────────────
-- O item com a demanda, o tipo, o prazo efetivo e de onde ele veio (item, demanda ou tipo), vencido/vencendo
-- (pendentes: prazo antes de agora / nas próximas 6 h), atendido fora do prazo e as contagens de fotos e lançamentos.
create view public.vw_demanda_item with (security_invoker = 'true') as
 select i.id,
    i.demanda_id,
    i.obra_id,
    d.tipo_id,
    dt.nome as tipo_nome,
    d.numero,
    d.descricao as demanda_descricao,
    d.origem,
    d.recebida_em,
    d.importacao_id,
    i.ordem,
    i.grupo,
    i.equipe_id,
    e.nome as equipe_nome,
    i.frente_id,
    f.nome as frente_nome,
    i.trecho_id,
    t.nome as trecho_nome,
    t.tipo as trecho_tipo,
    i.lado,
    (t.lado_rotulos ->> i.lado) as lado_rotulo,
    i.posicao_inicio_m,
    i.posicao_fim_m,
    i.local_texto,
    i.lado_texto,
    i.km_texto,
    i.elemento,
    i.acao,
    i.detalhe,
    i.extras,
    i.prazo_em,
    pz.prazo_efetivo,
    pz.prazo_origem,
    i.situacao,
    (i.situacao in ('aberto', 'em_atendimento') and pz.prazo_efetivo < now()) as vencido,
    (i.situacao in ('aberto', 'em_atendimento') and pz.prazo_efetivo >= now()
       and pz.prazo_efetivo < now() + interval '6 hours') as vencendo,
    (i.situacao = 'atendido' and i.atendido_em > pz.prazo_efetivo) as atendido_fora_do_prazo,
    i.atendido_em,
    i.atendido_por,
    pr.nome as atendido_por_nome,
    i.obs_atendimento,
    i.app_uuid,
    ( select count(*) from public.acompanhamento_foto ft
       where ft.demanda_item_id = i.id and ft.papel = 'evidencia' and ft.excluida_em is null) as fotos_evidencia,
    ( select count(*) from public.acompanhamento_foto ft
       where ft.demanda_item_id = i.id and ft.papel = 'correcao' and ft.excluida_em is null) as fotos_correcao,
    ( select count(*) from public.acompanhamento_producao ap where ap.demanda_item_id = i.id) as producoes,
    i.created_at,
    i.updated_at
   from public.demanda_item i
     join public.demanda d on d.id = i.demanda_id
     join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     cross join lateral (
       select coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo_efetivo,
              case when i.prazo_em is not null then 'item'
                   when d.prazo_em is not null then 'demanda'
                   when dt.prazo_horas is not null then 'tipo' end as prazo_origem) pz
     left join public.equipe e on e.id = i.equipe_id
     left join public.obra_frente f on f.id = i.frente_id
     left join public.obra_trecho t on t.id = i.trecho_id
     left join public.profiles pr on pr.id = i.atendido_por;

-- A demanda com os totais por situação, a situação derivada e o prazo (o menor dos itens pendentes; sem itens, o da
-- própria demanda ou da chegada + o prazo do tipo).
create view public.vw_demanda_resumo with (security_invoker = 'true') as
 select d.id,
    d.obra_id,
    d.tipo_id,
    dt.nome as tipo_nome,
    d.numero,
    d.descricao,
    d.origem,
    d.recebida_em,
    d.prazo_em,
    d.importacao_id,
    d.arquivo_nome,
    d.criado_por,
    d.created_at,
    d.updated_at,
    s.total as itens_total,
    s.abertos as itens_abertos,
    s.em_atendimento as itens_em_atendimento,
    s.atendidos as itens_atendidos,
    s.cancelados as itens_cancelados,
    s.vencidos as itens_vencidos,
    s.vencendo as itens_vencendo,
    s.fora_do_prazo as itens_atendidos_fora_do_prazo,
    s.sem_correcao as itens_atendidos_sem_foto,
    case when s.total = 0 then coalesce(d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas))
         else s.prazo end as prazo_efetivo,
    case when s.total = 0 then 'aberta'
         when s.abertos + s.em_atendimento = 0 and s.atendidos > 0 then 'atendida'
         when s.abertos + s.em_atendimento = 0 then 'cancelada'
         when s.em_atendimento > 0 or s.atendidos > 0 then 'em_atendimento'
         else 'aberta' end as situacao,
    (s.vencidos > 0 or (s.total = 0 and coalesce(d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) < now())) as vencida,
    (s.vencidos = 0 and s.vencendo > 0) as vencendo,
    s.ultimo_atendimento
   from public.demanda d
     join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     cross join lateral (
       select count(*) as total,
              count(*) filter (where i.situacao = 'aberto') as abertos,
              count(*) filter (where i.situacao = 'em_atendimento') as em_atendimento,
              count(*) filter (where i.situacao = 'atendido') as atendidos,
              count(*) filter (where i.situacao = 'cancelado') as cancelados,
              count(*) filter (where i.situacao in ('aberto', 'em_atendimento') and x.prazo < now()) as vencidos,
              count(*) filter (where i.situacao in ('aberto', 'em_atendimento') and x.prazo >= now()
                                 and x.prazo < now() + interval '6 hours') as vencendo,
              count(*) filter (where i.situacao = 'atendido' and i.atendido_em > x.prazo) as fora_do_prazo,
              count(*) filter (where i.situacao = 'atendido' and not exists (
                                 select 1 from public.acompanhamento_foto ft
                                  where ft.demanda_item_id = i.id and ft.papel = 'correcao' and ft.excluida_em is null))
                as sem_correcao,
              min(x.prazo) filter (where i.situacao in ('aberto', 'em_atendimento')) as prazo,
              max(i.atendido_em) filter (where i.situacao = 'atendido') as ultimo_atendimento
         from public.demanda_item i
         cross join lateral (
           select coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo) x
        where i.demanda_id = d.id) s;

-- ── 6. Auxiliares internas ───────────────────────────────────────────────────────────────────────────────────
-- Momento informado em texto. Só a data (AAAA-MM-DD ou DD/MM/AAAA) vale o fim do dia (_fim_do_dia) ou o começo, no
-- fuso -03:00; com hora, vale como veio (sem fuso, -03:00).
create function public.fn_demanda_momento(_v text, _fim_do_dia boolean) returns timestamptz
language plpgsql stable
set search_path to 'public'
as $$
declare
  v text := nullif(btrim(_v), '');
  v_hora text := case when _fim_do_dia then ' 23:59:59-03' else ' 00:00:00-03' end;
begin
  if v is null then return null; end if;
  begin
    if v ~ '^\d{4}-\d{2}-\d{2}$' then
      return (v::date::text || v_hora)::timestamptz;
    elsif v ~ '^\d{1,2}/\d{1,2}/\d{4}$' then
      return (to_date(v, 'DD/MM/YYYY')::text || v_hora)::timestamptz;
    elsif v ~ '(Z|[+-]\d{2}(:?\d{2})?)$' then
      return v::timestamptz;
    else
      return (v::timestamp::text || '-03')::timestamptz;
    end if;
  exception when others then
    raise exception 'Data inválida: % (use AAAA-MM-DD, DD/MM/AAAA ou data e hora ISO)', v;
  end;
end
$$;
revoke execute on function public.fn_demanda_momento(text, boolean) from public, anon, authenticated;

-- Posição (metros internos) do km informado na unidade do local, pela numeração dele (a mesma conta dos marcos).
create function public.fn_trecho_posicao_km(_trecho_id uuid, _km numeric) returns numeric
language sql stable security definer
set search_path to 'public'
as $$
  select round(
           (case when t.geometry_sentido = 'invertido' then coalesce(t.marcador_valor_inicial, 0) - _km
                 else _km - coalesce(t.marcador_valor_inicial, 0) end)
           * (case t.unidade_espaco_padrao when 'km' then 1000 when 'estaca' then 20 when 'm' then 1
                   else coalesce(t.unidade_custom_divisor_m, 1) end), 3)
    from public.obra_trecho t
   where t.id = _trecho_id and t.tipo = 'eixo' and _km is not null
$$;
revoke execute on function public.fn_trecho_posicao_km(uuid, numeric) from public, anon, authenticated;

-- Registra (ou reaproveita) a foto de um item. _f: { storage_key, app_uuid?, mime?, size_bytes?, width?, height?,
-- lat?, lng?, captured_at?, obs? }. O arquivo tem de estar na pasta da obra. Reenvio (mesmo app_uuid, ou o mesmo
-- arquivo no mesmo item) devolve a foto que existe.
create function public.fn_demanda_foto_inserir(_item_id uuid, _f jsonb, _papel text) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_key text;
  v_app uuid;
  v_id uuid;
begin
  select obra_id into v_obra from public.demanda_item where id = _item_id;
  if v_obra is null then raise exception 'Item de demanda inexistente'; end if;
  if jsonb_typeof(_f) is distinct from 'object' then
    raise exception 'Cada foto é um objeto { storage_key, mime?, size_bytes?, width?, height?, … }';
  end if;
  if _papel not in ('evidencia', 'correcao') then
    raise exception 'Papel da foto inválido: % (use evidencia ou correcao)', _papel;
  end if;
  v_key := nullif(btrim(_f->>'storage_key'), '');
  if v_key is null then raise exception 'Informe o storage_key da foto'; end if;
  if split_part(v_key, '/', 2) <> v_obra::text then raise exception 'Arquivo fora da pasta da obra'; end if;
  v_app := nullif(_f->>'app_uuid', '')::uuid;
  if v_app is not null then
    select id into v_id from public.acompanhamento_foto where app_uuid = v_app;
    if v_id is not null then return jsonb_build_object('id', v_id, 'duplicada', true); end if;
  end if;
  select id into v_id from public.acompanhamento_foto
   where demanda_item_id = _item_id and storage_key = v_key and excluida_em is null;
  if v_id is not null then
    update public.acompanhamento_foto set papel = _papel where id = v_id and papel is distinct from _papel;
    return jsonb_build_object('id', v_id, 'duplicada', true);
  end if;
  insert into public.acompanhamento_foto
    (app_uuid, obra_id, demanda_item_id, papel, lat, lng, captured_at, storage_key, mime, size_bytes, width, height, obs)
  values
    (v_app, v_obra, _item_id, _papel, nullif(_f->>'lat', '')::numeric, nullif(_f->>'lng', '')::numeric,
     coalesce(nullif(_f->>'captured_at', '')::timestamptz, now()), v_key, nullif(_f->>'mime', ''),
     nullif(_f->>'size_bytes', '')::bigint, nullif(_f->>'width', '')::int, nullif(_f->>'height', '')::int,
     nullif(btrim(_f->>'obs'), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicada', false);
end
$$;
revoke execute on function public.fn_demanda_foto_inserir(uuid, jsonb, text) from public, anon, authenticated;

-- Grava uma demanda (cabeçalho e itens) para demanda_salvar e demandas_importar. Quem chama já conferiu a
-- permissão. Na alteração (com id), a chave que não vem fica como está e a que vem nula limpa.
create function public.fn_demanda_gravar(_obra_id uuid, _d jsonb, _importacao_id uuid) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_id uuid := nullif(_d->>'id', '')::uuid;
  v_tipo uuid;
  v_tipo_nome text;
  v_ativo boolean;
  v_numero text;
  v_rotulo text;
  v_outra uuid;
  v_atual record;
  it jsonb;
  n bigint;
  v_ord integer;
  v_item uuid;
  v_sit text;
  v_trecho uuid;
  v_pos boolean;
  v_pi numeric;
  v_pf numeric;
  v_kmi numeric;
  v_kmf numeric;
  v_km_texto text;
  f jsonb;
  v_msg text;
  v_code text;
begin
  if jsonb_typeof(_d) is distinct from 'object' then
    raise exception 'Mande a demanda como um objeto { tipo_id ou tipo, numero, …, itens }';
  end if;
  -- o tipo, pelo id ou pelo nome curto
  v_tipo := nullif(_d->>'tipo_id', '')::uuid;
  if v_tipo is null and nullif(btrim(_d->>'tipo'), '') is not null then
    select id into v_tipo from public.obra_demanda_tipo
     where obra_id = _obra_id and lower(nome) = lower(btrim(_d->>'tipo'));
    if v_tipo is null then
      raise exception 'Tipo de demanda "%" não cadastrado nesta obra', btrim(_d->>'tipo');
    end if;
  end if;
  if v_tipo is not null then
    select nome, ativo into v_tipo_nome, v_ativo from public.obra_demanda_tipo where id = v_tipo and obra_id = _obra_id;
    if v_tipo_nome is null then raise exception 'Tipo de demanda de outra obra'; end if;
  end if;
  v_numero := nullif(btrim(_d->>'numero'), '');

  if v_id is null then
    if v_tipo is null then raise exception 'Informe o tipo da demanda (tipo_id ou o nome do tipo)'; end if;
    if not v_ativo then raise exception 'O tipo de demanda "%" está desativado', v_tipo_nome; end if;
    if v_numero is null then raise exception 'Informe o número da demanda'; end if;
    if exists (select 1 from public.demanda where obra_id = _obra_id and tipo_id = v_tipo and numero = v_numero) then
      raise exception 'Já existe a demanda % % nesta obra', v_tipo_nome, v_numero;
    end if;
    insert into public.demanda (obra_id, tipo_id, numero, descricao, origem, recebida_em, prazo_em, importacao_id, arquivo_nome)
    values (_obra_id, v_tipo, v_numero, _d->>'descricao', _d->>'origem',
            coalesce(public.fn_demanda_momento(_d->>'recebida_em', false), now()),
            public.fn_demanda_momento(_d->>'prazo_em', true), _importacao_id, _d->>'arquivo_nome')
    returning id into v_id;
  else
    select id, tipo_id, numero into v_atual from public.demanda where id = v_id and obra_id = _obra_id;
    if v_atual.id is null then raise exception 'Demanda não encontrada nesta obra'; end if;
    if _d ? 'numero' and v_numero is null then raise exception 'O número da demanda não pode ficar vazio'; end if;
    if coalesce(v_tipo, v_atual.tipo_id) <> v_atual.tipo_id or coalesce(v_numero, v_atual.numero) <> v_atual.numero then
      select id into v_outra from public.demanda
       where obra_id = _obra_id and tipo_id = coalesce(v_tipo, v_atual.tipo_id)
         and numero = coalesce(v_numero, v_atual.numero) and id <> v_id;
      if v_outra is not null then
        raise exception 'Já existe a demanda % % nesta obra',
          (select nome from public.obra_demanda_tipo where id = coalesce(v_tipo, v_atual.tipo_id)),
          coalesce(v_numero, v_atual.numero);
      end if;
    end if;
    update public.demanda set
      tipo_id = coalesce(v_tipo, tipo_id),
      numero = coalesce(v_numero, numero),
      descricao = case when _d ? 'descricao' then _d->>'descricao' else descricao end,
      origem = case when _d ? 'origem' then _d->>'origem' else origem end,
      recebida_em = case when _d ? 'recebida_em'
                         then coalesce(public.fn_demanda_momento(_d->>'recebida_em', false), recebida_em) else recebida_em end,
      prazo_em = case when _d ? 'prazo_em' then public.fn_demanda_momento(_d->>'prazo_em', true) else prazo_em end,
      arquivo_nome = case when _d ? 'arquivo_nome' then _d->>'arquivo_nome' else arquivo_nome end
     where id = v_id;
  end if;
  select dt.nome || ' ' || d.numero into v_rotulo
    from public.demanda d join public.obra_demanda_tipo dt on dt.id = d.tipo_id where d.id = v_id;

  -- itens: com id alteram, sem id criam, remover: true exclui (só o que não tem atendimento)
  if _d ? 'itens' and _d->'itens' <> 'null'::jsonb then
    if jsonb_typeof(_d->'itens') <> 'array' then raise exception 'itens deve ser a lista dos itens da demanda'; end if;
    if jsonb_array_length(_d->'itens') > 2000 then raise exception 'Até 2.000 itens por demanda'; end if;
    select coalesce(max(ordem), 0) into v_ord from public.demanda_item where demanda_id = v_id;
    for it, n in select e.v, e.ord from jsonb_array_elements(_d->'itens') with ordinality as e(v, ord) loop
      begin
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_item := nullif(it->>'id', '')::uuid;
        if coalesce((it->>'remover')::boolean, false) then
          if v_item is null then raise exception 'para remover, informe o id do item'; end if;
          select situacao into v_sit from public.demanda_item where id = v_item and demanda_id = v_id;
          if v_sit is null then raise exception 'item não encontrado nesta demanda'; end if;
          if v_sit in ('em_atendimento', 'atendido')
             or exists (select 1 from public.acompanhamento_producao where demanda_item_id = v_item) then
            raise exception 'o item já tem atendimento: cancele-o em vez de excluir';
          end if;
          delete from public.demanda_item where id = v_item;
          continue;
        end if;
        if nullif(it->>'situacao', '') is not null
           and it->>'situacao' not in ('aberto', 'em_atendimento', 'atendido', 'cancelado') then
          raise exception 'situação inválida: % (use aberto, em_atendimento, atendido ou cancelado)', it->>'situacao';
        end if;

        -- posição: em metros internos ou pelo km na unidade do local
        v_trecho := case when it ? 'trecho_id' then nullif(it->>'trecho_id', '')::uuid
                         when v_item is not null then (select trecho_id from public.demanda_item where id = v_item) end;
        v_pi := nullif(it->>'posicao_inicio_m', '')::numeric;
        v_pf := nullif(it->>'posicao_fim_m', '')::numeric;
        v_kmi := nullif(it->>'km_inicial', '')::numeric;
        v_kmf := nullif(it->>'km_final', '')::numeric;
        v_pos := it ? 'posicao_inicio_m' or it ? 'posicao_fim_m' or v_kmi is not null;
        if v_pi is null and v_pf is null and v_kmi is not null and v_trecho is not null then
          v_pi := public.fn_trecho_posicao_km(v_trecho, v_kmi);
          v_pf := public.fn_trecho_posicao_km(v_trecho, v_kmf);
        end if;
        v_km_texto := case when it ? 'km_texto' then it->>'km_texto'
                           when v_kmi is not null then replace(trim_scale(v_kmi)::text, '.', ',')
                                || coalesce(' a ' || replace(trim_scale(v_kmf)::text, '.', ','), '') end;

        if v_item is null then
          v_ord := v_ord + 1;
          insert into public.demanda_item
            (demanda_id, obra_id, ordem, grupo, equipe_id, frente_id, trecho_id, lado, posicao_inicio_m, posicao_fim_m,
             local_texto, lado_texto, km_texto, elemento, acao, detalhe, extras, prazo_em, situacao, atendido_em,
             obs_atendimento)
          values
            (v_id, _obra_id, coalesce(nullif(it->>'ordem', '')::integer, v_ord), it->>'grupo',
             nullif(it->>'equipe_id', '')::uuid, nullif(it->>'frente_id', '')::uuid, v_trecho, it->>'lado',
             v_pi, v_pf, it->>'local_texto', it->>'lado_texto', v_km_texto, it->>'elemento', it->>'acao',
             it->>'detalhe', case when jsonb_typeof(it->'extras') = 'object' then it->'extras' end,
             public.fn_demanda_momento(it->>'prazo_em', true), coalesce(nullif(it->>'situacao', ''), 'aberto'),
             nullif(it->>'atendido_em', '')::timestamptz, it->>'obs_atendimento')
          returning id into v_item;
        else
          update public.demanda_item set
            ordem = case when it ? 'ordem' then coalesce(nullif(it->>'ordem', '')::integer, ordem) else ordem end,
            grupo = case when it ? 'grupo' then it->>'grupo' else grupo end,
            equipe_id = case when it ? 'equipe_id' then nullif(it->>'equipe_id', '')::uuid else equipe_id end,
            frente_id = case when it ? 'frente_id' then nullif(it->>'frente_id', '')::uuid else frente_id end,
            trecho_id = v_trecho,
            lado = case when it ? 'lado' then it->>'lado' else lado end,
            posicao_inicio_m = case when v_pos then v_pi else posicao_inicio_m end,
            posicao_fim_m = case when v_pos then v_pf else posicao_fim_m end,
            local_texto = case when it ? 'local_texto' then it->>'local_texto' else local_texto end,
            lado_texto = case when it ? 'lado_texto' then it->>'lado_texto' else lado_texto end,
            km_texto = case when it ? 'km_texto' or v_kmi is not null then v_km_texto else km_texto end,
            elemento = case when it ? 'elemento' then it->>'elemento' else elemento end,
            acao = case when it ? 'acao' then it->>'acao' else acao end,
            detalhe = case when it ? 'detalhe' then it->>'detalhe' else detalhe end,
            extras = case when it ? 'extras' then case when jsonb_typeof(it->'extras') = 'object' then it->'extras' end
                          else extras end,
            prazo_em = case when it ? 'prazo_em' then public.fn_demanda_momento(it->>'prazo_em', true) else prazo_em end,
            situacao = case when nullif(it->>'situacao', '') is not null then it->>'situacao' else situacao end,
            atendido_em = case when nullif(it->>'atendido_em', '') is not null
                               then (it->>'atendido_em')::timestamptz else atendido_em end,
            obs_atendimento = case when it ? 'obs_atendimento' then it->>'obs_atendimento' else obs_atendimento end
           where id = v_item and demanda_id = v_id;
          if not found then raise exception 'item não encontrado nesta demanda'; end if;
        end if;

        -- fotos do pedido (evidências) e, no pedido que já veio respondido, as da correção
        if jsonb_typeof(it->'evidencias') = 'array' then
          for f in select * from jsonb_array_elements(it->'evidencias') loop
            perform public.fn_demanda_foto_inserir(v_item, f, 'evidencia');
          end loop;
        end if;
        if jsonb_typeof(it->'correcoes') = 'array' then
          for f in select * from jsonb_array_elements(it->'correcoes') loop
            perform public.fn_demanda_foto_inserir(v_item, f, 'correcao');
          end loop;
        end if;
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('%s, item %s: %s', v_rotulo, n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return v_id;
end
$$;
revoke execute on function public.fn_demanda_gravar(uuid, jsonb, uuid) from public, anon, authenticated;

-- 'lancar' passa a valer na checagem das funções: quem lança produção na obra.
create or replace function public.chamada_autorizada(_obra_id uuid, _permissao text)
returns boolean
language sql stable
set search_path to 'public'
as $$
  select pg_trigger_depth() > 0
      or coalesce(auth.role(), '') not in ('anon', 'authenticated')
      or coalesce(case _permissao
           when 'ver'       then public.pode_ver_obra(_obra_id) and public.auth_role() <> 'cliente'
           when 'orcamento' then public.pode_editar_orcamento(_obra_id)
           when 'planejar'  then public.pode_planejar_obra(_obra_id)
           when 'lancar'    then public.pode_lancar_producao(_obra_id)
         end, false)
$$;

-- ── 7. Gravação: tipos, demandas e importação (quem planeja a obra) ──────────────────────────────────────────
-- _tipos: [{ id?, nome, descricao?, prazo_horas?, ordem?, ativo?, remover? }]. Sem id, o tipo com o mesmo nome
-- (sem diferença de maiúsculas) é alterado em vez de duplicado, e o nome dele fica como estava (renomear, só pelo
-- id). Tipo com demandas não é excluído (desative-o).
-- Devolve os tipos da obra, com o número de demandas de cada um.
create function public.demanda_tipos_salvar(_obra_id uuid, _tipos jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  t jsonb;
  v_id uuid;
  v_nome text;
  v_prazo numeric;
  v_pelo_nome boolean;
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
    raise exception 'Sem permissão para alterar os tipos de demanda desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_tipos) is distinct from 'array' then
    raise exception '_tipos deve ser a lista dos tipos { id?, nome, descricao?, prazo_horas?, ordem?, ativo?, remover? }';
  end if;
  for t in select * from jsonb_array_elements(_tipos) loop
    if jsonb_typeof(t) <> 'object' then raise exception 'Cada tipo é um objeto { nome, prazo_horas?, … }'; end if;
    v_id := nullif(t->>'id', '')::uuid;
    v_nome := nullif(btrim(t->>'nome'), '');
    if coalesce((t->>'remover')::boolean, false) then
      if v_id is null then raise exception 'Para excluir, informe o id do tipo'; end if;
      select nome into v_nome from public.obra_demanda_tipo where id = v_id and obra_id = _obra_id;
      if v_nome is null then raise exception 'Tipo de demanda não encontrado nesta obra'; end if;
      if exists (select 1 from public.demanda where tipo_id = v_id) then
        raise exception 'O tipo "%" tem demandas: desative-o em vez de excluir', v_nome;
      end if;
      delete from public.obra_demanda_tipo where id = v_id;
      continue;
    end if;
    v_prazo := nullif(t->>'prazo_horas', '')::numeric;
    if v_prazo is not null and (v_prazo <> trunc(v_prazo) or v_prazo < 1 or v_prazo > 8760) then
      raise exception 'O prazo do tipo é em horas inteiras, de 1 a 8.760 (recebido: %)', t->>'prazo_horas';
    end if;
    v_pelo_nome := v_id is null;
    if v_id is null and v_nome is not null then
      select id into v_id from public.obra_demanda_tipo where obra_id = _obra_id and lower(nome) = lower(v_nome);
    end if;
    if v_id is null then
      if v_nome is null then raise exception 'Informe o nome do tipo de demanda'; end if;
      insert into public.obra_demanda_tipo (obra_id, nome, descricao, prazo_horas, ordem, ativo)
      values (_obra_id, v_nome, t->>'descricao', v_prazo::integer,
              coalesce(nullif(t->>'ordem', '')::integer, 0), coalesce((t->>'ativo')::boolean, true));
    else
      if t ? 'nome' and v_nome is null then raise exception 'O nome do tipo de demanda não pode ficar vazio'; end if;
      if v_nome is not null and exists (select 1 from public.obra_demanda_tipo
                                         where obra_id = _obra_id and lower(nome) = lower(v_nome) and id <> v_id) then
        raise exception 'Já existe o tipo de demanda "%" nesta obra', v_nome;
      end if;
      update public.obra_demanda_tipo set
        -- achado pelo nome, o nome fica como está (só muda pelo id)
        nome = case when v_pelo_nome then nome else coalesce(v_nome, nome) end,
        descricao = case when t ? 'descricao' then t->>'descricao' else descricao end,
        prazo_horas = case when t ? 'prazo_horas' then v_prazo::integer else prazo_horas end,
        ordem = case when t ? 'ordem' then coalesce(nullif(t->>'ordem', '')::integer, ordem) else ordem end,
        ativo = case when t ? 'ativo' then coalesce((t->>'ativo')::boolean, ativo) else ativo end
       where id = v_id and obra_id = _obra_id;
      if not found then raise exception 'Tipo de demanda não encontrado nesta obra'; end if;
    end if;
  end loop;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.id, 'nome', t.nome, 'descricao', t.descricao, 'prazo_horas', t.prazo_horas, 'ordem', t.ordem,
             'ativo', t.ativo, 'demandas', (select count(*) from public.demanda d where d.tipo_id = t.id))
           order by t.ordem, t.nome)
      from public.obra_demanda_tipo t where t.obra_id = _obra_id), '[]'::jsonb);
end
$$;

-- Cria ou altera uma demanda com os itens, numa transação. _dados:
--   { id?, tipo_id? | tipo? (o nome curto), numero, descricao?, origem?, recebida_em?, prazo_em?, arquivo_nome?,
--     itens?: [{ id?, remover?, ordem?, grupo?, equipe_id?, frente_id?, trecho_id?, lado?, posicao_inicio_m?,
--                posicao_fim_m?, km_inicial?, km_final?, local_texto?, lado_texto?, km_texto?, elemento?, acao?,
--                detalhe?, extras?, prazo_em?, situacao?, atendido_em?, obs_atendimento?,
--                evidencias?: [{ storage_key, … }], correcoes?: [{ storage_key, … }] }] }
-- Devolve o id da demanda. Erro num item desfaz tudo e diz qual ("TRO 123, item 2: …").
create function public.demanda_salvar(_obra_id uuid, _dados jsonb) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
    raise exception 'Sem permissão para cadastrar demandas nesta obra' using errcode = '42501';
  end if;
  return public.fn_demanda_gravar(_obra_id, _dados, null);
end
$$;

-- Grava um lote de demandas novas (a planilha do cliente já lida), num lote de importação. _lote:
--   { importacao_id?, arquivo_nome?, existentes?: 'recusar' (padrão) | 'ignorar', demandas: [ <como em
--     demanda_salvar, sem id> ] }   (ou só a lista de demandas)
-- A demanda que já existe na obra (mesmo tipo e número) recusa o lote, ou fica de fora com existentes 'ignorar'.
-- Devolve { importacao_id, demandas: [{ id, tipo, numero, itens: [ids na ordem] }], ignoradas: [{ id, tipo,
-- numero }], itens }. Erro em qualquer demanda desfaz o lote inteiro.
create function public.demandas_importar(_obra_id uuid, _lote jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_lista jsonb;
  v_imp uuid;
  v_existentes text;
  v_arquivo text;
  d jsonb;
  v_tipo uuid;
  v_tipo_nome text;
  v_numero text;
  v_atual record;
  v_id uuid;
  v_demandas jsonb := '[]'::jsonb;
  v_ignoradas jsonb := '[]'::jsonb;
  v_itens integer := 0;
  n bigint;
  v_msg text;
  v_code text;
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
    raise exception 'Sem permissão para importar demandas nesta obra' using errcode = '42501';
  end if;
  v_lista := case when jsonb_typeof(_lote) = 'array' then _lote else _lote->'demandas' end;
  if jsonb_typeof(v_lista) is distinct from 'array' or jsonb_array_length(v_lista) = 0 then
    raise exception 'Mande a lista de demandas do lote';
  end if;
  if jsonb_array_length(v_lista) > 500 then raise exception 'Até 500 demandas por lote'; end if;
  if jsonb_typeof(_lote) = 'object' then
    v_imp := nullif(_lote->>'importacao_id', '')::uuid;
    v_existentes := coalesce(nullif(_lote->>'existentes', ''), 'recusar');
    v_arquivo := nullif(btrim(_lote->>'arquivo_nome'), '');
  end if;
  v_imp := coalesce(v_imp, gen_random_uuid());
  v_existentes := coalesce(v_existentes, 'recusar');
  if v_existentes not in ('recusar', 'ignorar') then
    raise exception 'existentes deve ser recusar ou ignorar (recebido: %)', v_existentes;
  end if;
  if exists (select 1 from public.demanda where importacao_id = v_imp) then
    raise exception 'Este lote já foi importado: desfaça a importação antes de importar de novo';
  end if;

  for d, n in select e.v, e.ord from jsonb_array_elements(v_lista) with ordinality as e(v, ord) loop
    if jsonb_typeof(d) <> 'object' then raise exception 'Demanda % do lote: mande um objeto', n; end if;
    if nullif(d->>'id', '') is not null then
      raise exception 'Demanda % do lote: na importação as demandas são novas (sem id)', n;
    end if;
    v_tipo := nullif(d->>'tipo_id', '')::uuid;
    if v_tipo is null and nullif(btrim(d->>'tipo'), '') is not null then
      select id into v_tipo from public.obra_demanda_tipo
       where obra_id = _obra_id and lower(nome) = lower(btrim(d->>'tipo'));
    end if;
    v_numero := nullif(btrim(d->>'numero'), '');
    select dm.id, dm.importacao_id, dt.nome into v_atual
      from public.demanda dm join public.obra_demanda_tipo dt on dt.id = dm.tipo_id
     where dm.obra_id = _obra_id and dm.tipo_id = v_tipo and dm.numero = v_numero;
    if v_atual.id is not null then
      if v_atual.importacao_id = v_imp then
        raise exception 'A demanda % % aparece duas vezes no lote: junte os itens numa só', v_atual.nome, v_numero;
      end if;
      if v_existentes = 'ignorar' then
        v_ignoradas := v_ignoradas || jsonb_build_object('id', v_atual.id, 'tipo', v_atual.nome, 'numero', v_numero);
        continue;
      end if;
      raise exception 'A demanda % % já existe nesta obra: tire-a do lote ou importe com existentes "ignorar"',
        v_atual.nome, v_numero;
    end if;
    begin
      v_id := public.fn_demanda_gravar(
        _obra_id,
        case when v_arquivo is not null and not (d ? 'arquivo_nome') then d || jsonb_build_object('arquivo_nome', v_arquivo)
             else d end,
        v_imp);
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('Demanda %s do lote: %s', n, v_msg), errcode = v_code;
    end;
    select dt.nome into v_tipo_nome
      from public.demanda dm join public.obra_demanda_tipo dt on dt.id = dm.tipo_id where dm.id = v_id;
    v_demandas := v_demandas || jsonb_build_object(
      'id', v_id, 'tipo', v_tipo_nome, 'numero', v_numero,
      'itens', coalesce((select jsonb_agg(i.id order by i.ordem, i.created_at) from public.demanda_item i
                          where i.demanda_id = v_id), '[]'::jsonb));
    v_itens := v_itens + (select count(*) from public.demanda_item i where i.demanda_id = v_id);
  end loop;
  return jsonb_build_object('importacao_id', v_imp, 'demandas', v_demandas, 'ignoradas', v_ignoradas, 'itens', v_itens);
end
$$;

-- Desfaz um lote de importação: exclui as demandas dele. Recusa se algum item já foi atendido ou mexido depois da
-- importação (situação, foto de correção nova ou lançamento ligado). Devolve { demandas, itens, fotos: [ids] }:
-- as fotos dos itens excluídos ficam sem item, e quem desfaz apaga os arquivos (acompanhamento-foto-delete).
create function public.demandas_importacao_desfazer(_obra_id uuid, _importacao_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_demandas integer;
  v_itens integer;
  v_mexidos integer;
  v_exemplo text;
  v_fotos jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'planejar') then
    raise exception 'Sem permissão para desfazer importações de demandas nesta obra' using errcode = '42501';
  end if;
  select count(*) into v_demandas from public.demanda where obra_id = _obra_id and importacao_id = _importacao_id;
  if v_demandas = 0 then raise exception 'Nenhuma demanda desta importação nesta obra'; end if;
  select count(*), min(dt.nome || ' ' || d.numero) into v_mexidos, v_exemplo
    from public.demanda_item i
    join public.demanda d on d.id = i.demanda_id
    join public.obra_demanda_tipo dt on dt.id = d.tipo_id
   where d.obra_id = _obra_id and d.importacao_id = _importacao_id
     and (i.updated_at > i.created_at
          or exists (select 1 from public.acompanhamento_producao ap where ap.demanda_item_id = i.id)
          or exists (select 1 from public.acompanhamento_foto ft
                      where ft.demanda_item_id = i.id and ft.created_at > i.created_at));
  if v_mexidos > 0 then
    raise exception 'Há % itens desta importação atendidos ou alterados depois dela (ex.: %): cancele-os ou exclua as demandas uma a uma',
      v_mexidos, v_exemplo;
  end if;
  select coalesce(jsonb_agg(ft.id order by ft.id), '[]'::jsonb) into v_fotos
    from public.acompanhamento_foto ft
    join public.demanda_item i on i.id = ft.demanda_item_id
    join public.demanda d on d.id = i.demanda_id
   where d.obra_id = _obra_id and d.importacao_id = _importacao_id and ft.excluida_em is null;
  select count(*) into v_itens
    from public.demanda_item i join public.demanda d on d.id = i.demanda_id
   where d.obra_id = _obra_id and d.importacao_id = _importacao_id;
  delete from public.demanda where obra_id = _obra_id and importacao_id = _importacao_id;
  return jsonb_build_object('demandas', v_demandas, 'itens', v_itens, 'fotos', v_fotos);
end
$$;

-- ── 8. Atendimento (quem lança produção na obra) ─────────────────────────────────────────────────────────────
-- _dados: { situacao? ('atendido' padrão | 'em_atendimento' | 'aberto' = reabrir | 'cancelado'), obs?,
--           atendido_em?, producao_id? (liga o lançamento), desvincular_producao_id?,
--           fotos?: [{ storage_key, … }] (fotos de correção) }
-- Grava quem e quando (o banco, na mudança da situação). Cancelar e reabrir item cancelado: quem planeja a obra.
-- Apoio e apontador só ligam lançamentos próprios e só reabrem o que eles mesmos atenderam. Devolve o item como em
-- vw_demanda_item.
create function public.demanda_item_atender(_item_id uuid, _dados jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v record;
  v_sit text;
  v_planeja boolean;
  v_proprio boolean;
  v_prod record;
  v_prod_id uuid;
  f jsonb;
  v_res jsonb;
begin
  _dados := coalesce(_dados, '{}'::jsonb);
  select i.id, i.obra_id, i.situacao, i.atendido_por into v from public.demanda_item i where i.id = _item_id;
  if v.id is null or not public.chamada_autorizada(v.obra_id, 'lancar') then
    raise exception 'Item de demanda não encontrado ou sem permissão para atender' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) <> 'object' then raise exception '_dados deve ser um objeto { situacao?, obs?, … }'; end if;
  v_sit := coalesce(nullif(btrim(_dados->>'situacao'), ''), 'atendido');
  if v_sit not in ('aberto', 'em_atendimento', 'atendido', 'cancelado') then
    raise exception 'Situação inválida: % (use aberto, em_atendimento, atendido ou cancelado)', v_sit;
  end if;
  v_planeja := public.chamada_autorizada(v.obra_id, 'planejar');
  v_proprio := coalesce(public.auth_role()::text, '') in ('apoio', 'apontador');
  if v_sit = 'cancelado' and v.situacao <> 'cancelado' and not v_planeja then
    raise exception 'Só quem cadastra as demandas cancela um item' using errcode = '42501';
  end if;
  if v.situacao = 'cancelado' and v_sit <> 'cancelado' and not v_planeja then
    raise exception 'O item foi cancelado: só quem cadastra as demandas o reabre' using errcode = '42501';
  end if;
  if v.situacao = 'atendido' and v_sit in ('aberto', 'em_atendimento') and v_proprio
     and v.atendido_por is distinct from auth.uid() then
    raise exception 'Item atendido por outro usuário: peça ao escritório para reabrir' using errcode = '42501';
  end if;

  -- lançamento ligado
  v_prod_id := nullif(_dados->>'producao_id', '')::uuid;
  if v_prod_id is not null then
    select p.id, p.obra_id, p.criado_por, p.demanda_item_id into v_prod
      from public.acompanhamento_producao p where p.id = v_prod_id;
    if v_prod.id is null or v_prod.obra_id <> v.obra_id then raise exception 'Lançamento de outra obra'; end if;
    if v_proprio and v_prod.criado_por is distinct from auth.uid() then
      raise exception 'Lançamento de outro usuário';
    end if;
    if v_prod.demanda_item_id is not null and v_prod.demanda_item_id <> _item_id then
      raise exception 'O lançamento já atende outro item de demanda: desvincule-o antes';
    end if;
    if v_prod.demanda_item_id is null then
      update public.acompanhamento_producao set demanda_item_id = _item_id where id = v_prod_id;
    end if;
  end if;
  v_prod_id := nullif(_dados->>'desvincular_producao_id', '')::uuid;
  if v_prod_id is not null then
    select p.id, p.criado_por into v_prod from public.acompanhamento_producao p
     where p.id = v_prod_id and p.demanda_item_id = _item_id;
    if v_prod.id is null then raise exception 'Esse lançamento não está ligado a este item'; end if;
    if v_proprio and v_prod.criado_por is distinct from auth.uid() then
      raise exception 'Lançamento de outro usuário';
    end if;
    update public.acompanhamento_producao set demanda_item_id = null where id = v_prod_id;
  end if;

  -- fotos de correção
  if _dados ? 'fotos' then
    if jsonb_typeof(_dados->'fotos') <> 'array' then raise exception 'fotos deve ser a lista das fotos de correção'; end if;
    for f in select * from jsonb_array_elements(_dados->'fotos') loop
      perform public.fn_demanda_foto_inserir(_item_id, f, 'correcao');
    end loop;
  end if;

  update public.demanda_item set
    situacao = v_sit,
    atendido_em = case when v_sit in ('atendido', 'cancelado') and nullif(_dados->>'atendido_em', '') is not null
                       then (_dados->>'atendido_em')::timestamptz else atendido_em end,
    obs_atendimento = case when _dados ? 'obs' then _dados->>'obs' else obs_atendimento end
   where id = _item_id;

  select to_jsonb(x) into v_res from public.vw_demanda_item x where x.id = _item_id;
  return v_res;
end
$$;

-- Registra a foto de um item. _dados: { storage_key, papel? ('correcao' padrão | 'evidencia'), app_uuid?, mime?,
-- size_bytes?, width?, height?, lat?, lng?, captured_at?, obs? }. O arquivo vai antes para o bucket
-- acompanhamento-fotos, em <empresa>/<obra>/demanda/<uuid>.jpg. Evidência: quem planeja a obra; correção: quem
-- lança. Devolve { id, duplicada }.
create function public.demanda_foto_registrar(_item_id uuid, _dados jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_papel text;
begin
  select obra_id into v_obra from public.demanda_item where id = _item_id;
  v_papel := coalesce(nullif(btrim(_dados->>'papel'), ''), 'correcao');
  if v_papel not in ('evidencia', 'correcao') then
    raise exception 'Papel da foto inválido: % (use evidencia ou correcao)', v_papel;
  end if;
  if v_obra is null
     or not public.chamada_autorizada(v_obra, case when v_papel = 'evidencia' then 'planejar' else 'lancar' end) then
    raise exception 'Item de demanda não encontrado ou sem permissão para anexar a foto' using errcode = '42501';
  end if;
  return public.fn_demanda_foto_inserir(_item_id, _dados, v_papel);
end
$$;

-- ── 9. App de campo ──────────────────────────────────────────────────────────────────────────────────────────
-- Os itens abertos e em atendimento da obra e os encerrados (atendidos ou cancelados) nos últimos 7 dias, com a
-- demanda, o prazo efetivo, o local, o que fazer, as fotos de evidência e de correção e os lançamentos ligados, na
-- ordem do prazo. `versao` é o md5 do conteúdo: com _versao igual à atual, só { versao, sem_mudanca: true }.
create function public.campo_demandas(_obra_id uuid, _versao text default null) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v jsonb;
  v_versao text;
begin
  perform public.campo_assert(_obra_id);
  with it as (
    select i.*, d.numero, d.tipo_id, d.descricao as demanda_descricao, d.origem, d.recebida_em,
           dt.nome as tipo_nome,
           coalesce(i.prazo_em, d.prazo_em, d.recebida_em + make_interval(hours => dt.prazo_horas)) as prazo_efetivo
      from public.demanda_item i
      join public.demanda d on d.id = i.demanda_id
      join public.obra_demanda_tipo dt on dt.id = d.tipo_id
     where i.obra_id = _obra_id
       and (i.situacao in ('aberto', 'em_atendimento') or i.atendido_em >= now() - interval '7 days')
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
$$;

-- Registros de atendimento do app já aplicados (todos, não só o último do item): o reenvio atrasado de um registro
-- antigo é aceito sem ser aplicado de novo. Só as funções do app gravam e leem.
create table public.demanda_item_registro (
  app_uuid uuid primary key,
  item_id uuid not null references public.demanda_item(id) on delete cascade,
  aplicado_em timestamptz not null default now()
);
create index idx_demanda_item_registro_item on public.demanda_item_registro (item_id);
alter table public.demanda_item_registro enable row level security;
revoke all on table public.demanda_item_registro from anon, authenticated;
comment on table public.demanda_item_registro is
  'Atendimentos do app já aplicados (app_uuid): o reenvio é aceito sem mudar nada. Só as funções do app usam.';

-- Atendimentos vindos do app. Cada registro: { app_uuid, item_id, obra_id?, situacao? ('atendido' padrão |
-- 'em_atendimento' | 'aberto'), atendido_em? (quando foi feito, para o envio que chega depois), obs?,
-- producao_app_uuid? | producao_id? (o lançamento feito para atender: a produção vai antes pelo campo_sync_producao) }.
-- O mesmo app_uuid reenviado é aceito sem mudar nada. Resposta como a de campo_sync_producao: { aceitos: [app_uuid],
-- rejeitados: [{ app_uuid, motivo }] }.
create function public.campo_sync_demanda(_registros jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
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
  v_proprio := coalesce(public.auth_role()::text, '') in ('apoio', 'apontador');
  for r in select * from jsonb_array_elements(_registros) loop
    begin
      v_uuid := nullif(r->>'app_uuid', '')::uuid;
      v_item := nullif(r->>'item_id', '')::uuid;
      if v_uuid is null or v_item is null then raise exception 'app_uuid e item_id são obrigatórios'; end if;
      select i.id, i.obra_id, i.situacao, i.atendido_por, i.app_uuid into v
        from public.demanda_item i where i.id = v_item;
      if v.id is null then raise exception 'Item de demanda não encontrado'; end if;
      if nullif(r->>'obra_id', '') is not null and (r->>'obra_id')::uuid <> v.obra_id then
        raise exception 'Item de outra obra';
      end if;
      perform public.campo_assert(v.obra_id);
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
$$;

-- Foto do app: aceita também demanda_item_id e papel (só 'correcao' pelo app; sem papel, correção). O resto como era.
create or replace function public.campo_registrar_foto(_meta jsonb) returns jsonb
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_uuid uuid := (_meta->>'app_uuid')::uuid; v_obra uuid := (_meta->>'obra_id')::uuid;
  v_id uuid; v_prod uuid; v_item uuid; v_nome text;
  v_dem uuid := nullif(_meta->>'demanda_item_id', '')::uuid; v_papel text := nullif(btrim(_meta->>'papel'), '');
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
  insert into public.acompanhamento_foto
    (app_uuid, obra_id, producao_id, item_orcamentario_id, servico_nome, encarregado_id, lat, lng, captured_at,
     storage_key, mime, size_bytes, width, height, obs, demanda_item_id, papel)
  values
    (v_uuid, v_obra, v_prod, v_item, v_nome, nullif(_meta->>'encarregado_id', '')::uuid,
     nullif(_meta->>'lat', '')::numeric, nullif(_meta->>'lng', '')::numeric,
     coalesce(nullif(_meta->>'captured_at', '')::timestamptz, now()),
     _meta->>'storage_key', nullif(_meta->>'mime', ''), nullif(_meta->>'size_bytes', '')::bigint,
     nullif(_meta->>'width', '')::int, nullif(_meta->>'height', '')::int, nullif(_meta->>'obs', ''),
     v_dem, v_papel)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicada', false);
end $$;

-- ── 10. Alertas: o tipo novo ─────────────────────────────────────────────────────────────────────────────────
alter table public.acompanhamento_alerta drop constraint chk_acomp_alerta_tipo;
alter table public.acompanhamento_alerta
  add constraint chk_acomp_alerta_tipo check (tipo = any (array['producao_zero_dias'::text, 'desvio_quantidade'::text,
    'desvio_prazo'::text, 'sem_foto_periodo'::text, 'produtividade_baixa'::text, 'lancamento_sem_equipe'::text,
    'demanda_prazo'::text]));

-- ── 11. Views da produção e das fotos ────────────────────────────────────────────────────────────────────────
-- Produção: a view da 0080 com o item de demanda atendido, o tipo e o número da demanda no fim.
create or replace view public.vw_acompanhamento_producao_enriquecida with (security_invoker = 'true') as
 select p.id,
    p.obra_id,
    p.data,
    p.item_orcamentario_id,
    p.servico_id,
    p.servico_id as servico_planejamento_id,
    p.servico_nome,
    p.quantidade as qtd,
    ((p.quantidade * p.fator_conversao))::numeric(14,4) as qtd_convertida,
    p.fator_conversao,
    p.unidade,
    coalesce(s.unidade, io.unidade_referencia, p.unidade) as unidade_plano,
    coalesce(nullif(trim(both from p.frente), ''::text), '(sem frente)'::text) as frente,
    p.frente as frente_raw,
    p.estaca_inicial,
    p.estaca_final,
    p.obs,
    p.origem,
    p.importacao_id,
    p.criado_por,
    coalesce(pr.nome, p.externo->>'cadastrador') as criado_por_nome,
    p.created_at,
    p.updated_at,
    p.equipe_id,
    p.equipe_id as equipe_planejamento_id,
    coalesce(e.nome, p.externo->>'equipe', '—'::text) as equipe_display_nome,
    coalesce(e.cor, '#94a3b8'::text) as equipe_display_cor,
    e.tipo as equipe_tipo,
    p.encarregado_id,
    coalesce(en.apelido, en.nome, p.externo->>'encarregado') as encarregado_display_nome,
    s.codigo as servico_codigo,
    coalesce(s.nome, p.servico_nome) as servico_display_nome,
    s.unidade as servico_unidade,
    io.codigo as servico_grupo_codigo,
    io.descricao as servico_grupo_descricao,
    pta.tarefa_id as tarefa_baseline_id,
    pta.data_inicio as tarefa_data_inicio,
    pta.data_fim as tarefa_data_fim,
    ( select count(*) as count
           from public.acompanhamento_foto f
          where ((f.producao_id = p.id) and (f.excluida_em is null))) as fotos_count,
    p.trecho_id,
    p.posicao_inicio_m,
    p.posicao_fim_m,
    coalesce(tr.nome, p.externo->>'trecho') as trecho_nome,
    tr.tipo as trecho_tipo,
    ( select string_agg(trim(both from concat_ws(' '::text, to_char(m.quantidade, 'FM999999990.####'::text), m.unidade, m.nome)), '; '::text order by m.nome) as string_agg
           from public.acompanhamento_producao_material m
          where (m.producao_id = p.id)) as material_resumo,
    p.app_uuid,
    p.externo_id,
    p.frente_id,
    fr.nome as frente_nome,
    fr.layout as frente_layout,
    fr.contrato_id,
    ct.numero as contrato_numero,
    ct.nome as contrato_nome,
    p.equipamento_id,
    oe.apelido as equipamento_apelido,
    fv.prefixo as equipamento_prefixo,
    p.lado,
    (tr.lado_rotulos ->> p.lado) as lado_rotulo,
    p.faixa,
    p.comprimento_m,
    p.largura_m,
    p.espessura_m,
    (p.chuva or coalesce((p.externo->>'chuva')::boolean, false)) as chuva,
    p.gps_desvio_m,
    (p.gps is not null) as tem_gps,
    (p.externo -> 'divergente_siga') as divergente_siga,
    p.demanda_item_id,
    dmt.nome as demanda_tipo,
    dm.numero as demanda_numero
   from public.acompanhamento_producao p
     left join public.equipe e on e.id = p.equipe_id
     left join public.encarregado en on en.id = p.encarregado_id
     left join public.item_orcamentario io on io.id = p.item_orcamentario_id
     left join public.servico s on s.id = p.servico_id
     left join public.profiles pr on pr.id = p.criado_por
     left join public.obra_trecho tr on tr.id = p.trecho_id
     left join public.planejamento pl on pl.obra_id = p.obra_id and pl.id = public.planejamento_referencia(p.obra_id)
     left join ( select pt.planejamento_id,
            pt.item_orcamentario_id,
            min(pt.data_inicio) as data_inicio,
            max(pt.data_fim) as data_fim,
            (array_agg(pt.id order by pt.data_inicio))[1] as tarefa_id
           from public.planejamento_tarefa pt
          where (pt.item_orcamentario_id is not null)
          group by pt.planejamento_id, pt.item_orcamentario_id) pta
       on pta.planejamento_id = pl.id and pta.item_orcamentario_id = p.item_orcamentario_id
     left join public.obra_frente fr on fr.id = p.frente_id
     left join public.obra_contrato ct on ct.id = fr.contrato_id
     left join public.obra_equipamento oe on oe.id = p.equipamento_id
     left join public.frota_veiculo fv on fv.id = oe.veiculo_id
     left join public.demanda_item di on di.id = p.demanda_item_id
     left join public.demanda dm on dm.id = di.demanda_id
     left join public.obra_demanda_tipo dmt on dmt.id = dm.tipo_id;

-- Fotos (galeria): sem a foto de evidência das demandas (é a foto que o cliente mandou); o item e o papel no fim.
create or replace view public.vw_acompanhamento_foto_enriquecida with (security_invoker = 'true') as
 select f.id,
    f.obra_id,
    f.producao_id,
    f.item_orcamentario_id,
    f.lat,
    f.lng,
    f.captured_at,
    ((f.captured_at at time zone 'America/Sao_Paulo'::text))::date as captured_date,
    f.storage_bucket,
    f.storage_key,
    f.obs,
    f.size_bytes,
    f.mime,
    f.width,
    f.height,
    f.enviado_por,
    f.created_at,
    f.servico_nome,
    coalesce(s.nome, f.servico_nome) as servico_display_nome,
    s.codigo as servico_codigo,
    f.encarregado_id,
    coalesce(en.apelido, en.nome) as encarregado_display_nome,
    p.equipe_id,
    coalesce(e.nome, '—'::text) as equipe_display_nome,
    coalesce(e.cor, '#94a3b8'::text) as equipe_display_cor,
        case
            when (f.producao_id is not null) then 'direto'::text
            when (inf.id is not null) then 'inferido'::text
            else 'avulso'::text
        end as correlacao_producao,
    inf.id as producao_inferida_id,
    coalesce(nullif(trim(both from p.frente), ''::text), nullif(trim(both from inf.frente), ''::text), '(sem frente)'::text) as frente,
    f.demanda_item_id,
    f.papel
   from public.acompanhamento_foto f
     left join public.acompanhamento_producao p on p.id = f.producao_id
     left join public.equipe e on e.id = p.equipe_id
     left join public.encarregado en on en.id = f.encarregado_id
     left join public.item_orcamentario io on io.id = f.item_orcamentario_id
     left join public.servico s on s.id = io.servico_id
     left join lateral ( select p2.id,
            p2.frente
           from public.acompanhamento_producao p2
          where ((f.producao_id is null) and (f.item_orcamentario_id is not null) and (p2.obra_id = f.obra_id) and (p2.item_orcamentario_id = f.item_orcamentario_id) and ((p2.data >= (((f.captured_at at time zone 'America/Sao_Paulo'::text))::date - 1)) and (p2.data <= (((f.captured_at at time zone 'America/Sao_Paulo'::text))::date + 1))))
          order by (abs(extract(epoch from (((p2.data)::timestamp without time zone)::timestamp with time zone - f.captured_at))))
         limit 1) inf on true
  where f.excluida_em is null and f.papel is distinct from 'evidencia';

-- ── 12. Prontidão da obra de conserva: a etapa "Tipos de demanda" ────────────────────────────────────────────
-- A 0081 com a etapa nova depois dos equipamentos: aviso sem tipo ativo (nunca pendência); com tipos, ok, com os
-- tipos e os itens de demanda pendentes.
create or replace function public.obra_prontidao(_obra_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_plano record;
  v_ref uuid;
  v_ref_vigente boolean;
  etapas jsonb := '[]'::jsonb;
  n int; n2 int; n3 int; itens jsonb; v_ultima date;
  v_aponta boolean;
  v_siga boolean;
  v_conserva boolean;
  n4 int; n5 int; itens2 jsonb; v_txt text;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso a esta obra' using errcode = '42501';
  end if;
  select aponta_encarregado, modalidade = 'conserva' into v_aponta, v_conserva from obras where id = _obra_id;
  v_conserva := coalesce(v_conserva, false);

  if not v_conserva then
    -- 1. planilha de venda
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'receita';
    select count(*) into n2 from item_orcamentario r
     where r.obra_id = _obra_id and r.tipo = 'receita'
       and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id);
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]')
      into itens from (select r.id, r.codigo, r.descricao, r.ordem from item_orcamentario r
                        where r.obra_id = _obra_id and r.tipo = 'receita'
                          and not exists (select 1 from item_orc_alocacao a where a.receita_id = r.id)
                        order by r.ordem, r.codigo limit 30) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'orcamento', 'titulo', 'Planilha de venda',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Importe a planilha orçamentária da obra.'
                     when n2 > 0 then n2 || ' de ' || n || ' itens da planilha não estão em nenhum serviço: não entram em custo, plano nem produção.'
                     else 'Itens: ' || n || ', todos dentro de serviços.' end,
      'rota', '/orcamento/obra/plan-orc', 'itens', itens);

    -- 2. serviços com composição (sem ela o serviço não tem custo nem produção e some do lançamento)
    select count(*) into n from item_orcamentario where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
               and (i.servico_id is null
                    or not (exists (select 1 from cpu c where c.servico_id = i.servico_id)
                            or exists (select 1 from servico_cpu_link l where l.servico_id = i.servico_id)))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'composicoes', 'titulo', 'Serviços com composição',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n = 0 then 'Agrupe os itens da planilha em serviços.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços sem composição: sem custo, sem produção por dia e fora da lista de lançamento.'
                     else 'Serviços: ' || n || ', todos com composição.' end,
      'rota', case when n = 0 then '/orcamento/obra/plan-orc' else '/orcamento/servicos' end, 'itens', itens);
  else
    -- conserva 1. contratos e frentes de serviço
    select count(*) into n from obra_contrato where obra_id = _obra_id and ativo;
    select count(*) into n2 from obra_frente where obra_id = _obra_id and ativa;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]'), count(*)
      into itens, n3
      from obra_frente f
     where f.obra_id = _obra_id and f.ativa
       and not exists (select 1 from obra_frente_servico fs where fs.frente_id = f.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'frentes', 'titulo', 'Contratos e frentes de serviço',
      'situacao', case when n2 = 0 then 'pendente' when n3 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n2 = 0 then 'Cadastre os contratos e as frentes de serviço da obra.'
                     when n3 > 0 then n3 || ' de ' || n2 || ' frentes sem serviço: não aparecem no lançamento.'
                     else 'Frentes: ' || n2 || '; contratos: ' || n || '.' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);

    -- conserva 2. serviços e a forma de medir
    select count(*) into n from item_orcamentario
     where obra_id = _obra_id and tipo = 'servico_grupo' and indireto_id is null and servico_id is not null;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
      into itens, n2
      from (select i.id, i.codigo, i.descricao, i.ordem from item_orcamentario i
             where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null
               and not exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                                where fs.item_orcamentario_id = i.id and f.ativa)) x;
    select string_agg(rotulo || ': ' || qtd, '; ' order by ord) into v_txt
      from (select case m when 'extensao_largura' then 'extensão × largura' when 'extensao' then 'extensão'
                          when 'dimensoes' then 'dimensões' when 'contagem' then 'contagem' else 'quantidade' end as rotulo,
                   count(*) as qtd,
                   case m when 'extensao_largura' then 1 when 'extensao' then 2 when 'dimensoes' then 3
                          when 'contagem' then 4 else 5 end as ord
              from (select coalesce(p.modo_medicao, 'quantidade') as m
                      from item_orcamentario i
                      left join servico_parametro p on p.item_orcamentario_id = i.id
                     where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                       and i.servico_id is not null) s
             group by m) g;
    etapas := etapas || jsonb_build_object(
      'chave', 'medicao', 'titulo', 'Serviços e forma de medir',
      'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre os serviços da obra com a unidade e a forma de medir de cada um.'
                     when n2 > 0 then n2 || ' de ' || n || ' serviços fora das frentes: não aparecem no lançamento por frente.'
                     else 'Serviços: ' || n || ' (' || v_txt || ').' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);
  end if;

  -- 3. equipes (a obra que não aponta o encarregado no lançamento não é cobrada por equipe sem encarregado)
  select count(*), count(*) filter (where encarregado_id is null and v_aponta) into n, n2
    from equipe where obra_id = _obra_id and ativo and not is_sistema;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by ordem, nome), '[]') into itens
    from equipe where obra_id = _obra_id and ativo and not is_sistema and encarregado_id is null and v_aponta;
  etapas := etapas || jsonb_build_object(
    'chave', 'equipes', 'titulo', 'Equipes e encarregados',
    'situacao', case when n = 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
    'resumo', case when n = 0 and v_aponta then 'Cadastre as equipes da obra e o encarregado de cada uma.'
                   when n = 0 then 'Cadastre as equipes da obra.'
                   when n2 > 0 then n2 || ' de ' || n || ' equipes sem encarregado: o lançamento pede o encarregado à mão.'
                   when not v_aponta then 'Equipes: ' || n || '. O lançamento pede só a equipe.'
                   else 'Equipes: ' || n || ', todas com encarregado.' end,
    'rota', '/acompanhamento/equipes', 'itens', itens);

  if not v_conserva then
    -- 4. locais (eixos e áreas): exigidos quando algum serviço pede local ou quando o plano usa quantidades por local
    select count(*) into n from obra_trecho where obra_id = _obra_id;
    select count(*) into n2 from servico_parametro where obra_id = _obra_id and exige_local;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais da obra',
      'situacao', case when n > 0 then 'ok' when n2 > 0 then 'pendente' else 'opcional' end,
      'resumo', case when n > 0 then 'Locais: ' || n || ' (eixos e áreas).'
                     when n2 > 0 then 'Serviços que exigem local no lançamento: ' || n2 || ', mas a obra não tem locais.'
                     else 'Opcional: cadastre os eixos e as áreas para planejar e lançar por estaca.' end,
      'rota', '/planejamento/trechos', 'itens', '[]'::jsonb);

    -- 5. plano: o plano em edição ou, sem ele, a referência; serviços sem tarefa ou com quantidade a menos
    select p.* into v_plano from planejamento p where p.obra_id = _obra_id and not p.is_baseline order by p.created_at desc limit 1;
    if v_plano.id is null then
      select p.* into v_plano from planejamento p where p.id = public.planejamento_referencia(_obra_id);
    end if;
    if v_plano.id is null then
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços', 'situacao', 'pendente',
        'resumo', 'Crie o plano em edição com a data de início da obra.',
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    else
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao,
                                                   'planejado', planejado, 'orcado', orcado) order by ordem, codigo), '[]'),
             count(*)
        into itens, n
        from (select i.id, i.codigo, i.descricao, i.ordem, coalesce(i.quantidade_referencia, 0) as orcado,
                     coalesce((select sum(t.quantidade_alocada) from planejamento_tarefa t
                                where t.planejamento_id = v_plano.id and t.item_orcamentario_id = i.id), 0) as planejado
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null and i.servico_id is not null) x
       where planejado < orcado - 0.0005;
      etapas := etapas || jsonb_build_object(
        'chave', 'plano', 'titulo', 'Plano com todos os serviços',
        'situacao', case when n > 0 then 'pendente' else 'ok' end,
        'resumo', case when n > 0 then 'Serviços com quantidade fora do plano "' || v_plano.nome || '": ' || n || '.'
                       else 'Plano "' || v_plano.nome || '" cobre a quantidade de todos os serviços.' end,
        'rota', '/planejamento/cronograma', 'itens', itens, 'plano_id', v_plano.id);

      -- 6. cronograma calculado (só o plano em edição muda; a linha de base é travada já calculada)
      etapas := etapas || jsonb_build_object(
        'chave', 'cronograma', 'titulo', 'Cronograma calculado',
        'situacao', case when v_plano.is_baseline or (v_plano.calculo_rev is not distinct from v_plano.dados_rev and not v_plano.recalculo_pendente)
                         then 'ok' else 'pendente' end,
        'resumo', case when v_plano.is_baseline then 'Linha de base travada já calculada.'
                       when v_plano.calculo_rev is null then 'O plano "' || v_plano.nome || '" ainda não foi calculado: abra o cronograma.'
                       when v_plano.calculo_rev is distinct from v_plano.dados_rev or v_plano.recalculo_pendente
                         then 'O plano "' || v_plano.nome || '" mudou desde o último cálculo: abra o cronograma para recalcular.'
                       else 'Datas do plano "' || v_plano.nome || '" em dia com os dados.' end,
        'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
    end if;

    -- 7. linha de base vigente (régua do previsto)
    v_ref := public.planejamento_referencia(_obra_id);
    select vigente into v_ref_vigente from planejamento where id = v_ref;
    etapas := etapas || jsonb_build_object(
      'chave', 'linha_base', 'titulo', 'Linha de base vigente',
      'situacao', case when v_ref is null then 'pendente' when not v_ref_vigente then 'aviso' else 'ok' end,
      'resumo', case when v_ref is null then 'Trave o plano como linha de base e torne-a vigente: sem ela não há previsto.'
                     when not v_ref_vigente then 'Sem linha de base vigente: o previsto usa a última que foi vigente.'
                     else 'Previsto pela linha de base "' || (select nome from planejamento where id = v_ref) || '".' end,
      'rota', '/planejamento/cronograma', 'itens', '[]'::jsonb);
  else
    -- conserva 4. locais: eixos com os lados e o traçado
    select count(*), count(*) filter (where lado_rotulos is null), count(*) filter (where geometry_campo is null)
      into n, n2, n3
      from obra_trecho where obra_id = _obra_id and tipo = 'eixo';
    select count(*) filter (where pede_lado), count(*) filter (where pede_gps) into n4, n5
      from servico_parametro where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, nome), '[]') into itens
      from (select t.id, t.ordem, t.nome,
                   t.nome || ' (' || concat_ws(' e ',
                     case when t.lado_rotulos is null and n4 > 0 then 'sem lados' end,
                     case when t.geometry_campo is null and n5 > 0 then 'sem traçado' end) || ')' as descricao
              from obra_trecho t
             where t.obra_id = _obra_id and t.tipo = 'eixo'
               and ((t.lado_rotulos is null and n4 > 0) or (t.geometry_campo is null and n5 > 0))) x;
    etapas := etapas || jsonb_build_object(
      'chave', 'locais', 'titulo', 'Locais com eixo e lados',
      'situacao', case when n = 0 or (n4 > 0 and n2 = n) then 'pendente'
                       when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre as rodovias (eixos) da obra, com os lados e o traçado.'
                     when n4 > 0 and n2 = n then 'Serviços que pedem o lado: ' || n4 || ', mas nenhum eixo tem os lados cadastrados.'
                     when (n4 > 0 and n2 > 0) or (n5 > 0 and n3 > 0) then concat_ws(' ',
                       case when n4 > 0 and n2 > 0 then n2 || ' de ' || n || ' eixos sem os lados: não recebem lançamento de serviço que pede o lado.' end,
                       case when n5 > 0 and n3 > 0 then n3 || ' de ' || n || ' eixos sem traçado: o app não calcula o km pela posição do celular.' end)
                     else 'Eixos: ' || n || '; com lados: ' || (n - n2) || '; com traçado: ' || (n - n3) || '.' end,
      'rota', '/planejamento/trechos', 'itens', itens);

    -- conserva 5. equipamentos com apelido (o que a frente por equipamento escolhe no lançamento)
    select count(*), count(*) filter (where equipe_id is null) into n, n2
      from obra_equipamento where obra_id = _obra_id and ativo;
    select count(*) into n3 from obra_frente where obra_id = _obra_id and ativa and executor = 'equipamento';
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', apelido) order by apelido), '[]') into itens
      from obra_equipamento where obra_id = _obra_id and ativo and equipe_id is null;
    etapas := etapas || jsonb_build_object(
      'chave', 'equipamentos', 'titulo', 'Equipamentos da obra',
      'situacao', case when n = 0 and n3 > 0 then 'pendente' when n = 0 then 'opcional'
                       when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 and n3 > 0 then 'Frentes que lançam por equipamento: ' || n3 || ', mas a obra não tem equipamento com apelido.'
                     when n = 0 then 'Opcional: cadastre os equipamentos da obra com o apelido usado no campo.'
                     when n2 > 0 then n2 || ' de ' || n || ' equipamentos sem equipe: o lançamento pede a equipe à mão.'
                     else 'Equipamentos: ' || n || ', todos com equipe.' end,
      'rota', '/acompanhamento/conserva/cadastro', 'itens', itens);

    -- conserva 6. tipos de demanda do cliente (aviso sem tipo; nunca pendência: a obra lança sem demandas)
    select count(*), string_agg(nome || coalesce(' (' || prazo_horas || ' h)', ''), ', ' order by ordem, nome)
      into n, v_txt
      from obra_demanda_tipo where obra_id = _obra_id and ativo;
    select count(*) into n2 from demanda_item where obra_id = _obra_id and situacao in ('aberto', 'em_atendimento');
    etapas := etapas || jsonb_build_object(
      'chave', 'demandas', 'titulo', 'Tipos de demanda',
      'situacao', case when n = 0 then 'aviso' else 'ok' end,
      'resumo', case when n = 0 then 'Cadastre os tipos de demanda do cliente (o nome curto e o prazo em horas) para registrar os pedidos com prazo e o atendimento.'
                     else 'Tipos: ' || v_txt || '. Itens de demanda pendentes: ' || n2 || '.' end,
      'rota', '/acompanhamento/conserva/demandas', 'itens', '[]'::jsonb);
  end if;

  -- 8. lançamento por viagens: origens e destinos que fecham a DMT
  select count(*) into n from servico_parametro where obra_id = _obra_id and modo_lancamento = 'viagens';
  if n > 0 then
    select count(*) into n2 from transporte_local where obra_id = _obra_id and ativo;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', nome) order by nome), '[]'), count(*) into itens, n3
      from transporte_local l
     where l.obra_id = _obra_id and l.ativo and l.tipo <> 'pista'
       and (l.trecho_id is null or l.estaca_acesso_m is null)
       and not exists (select 1 from transporte_rota r where r.origem_id = l.id or r.destino_id = l.id);
    etapas := etapas || jsonb_build_object(
      'chave', 'transporte', 'titulo', 'Origens e destinos das viagens',
      'situacao', case when n2 = 0 or n3 > 0 then 'pendente' else 'ok' end,
      'resumo', case when n2 = 0 then 'Serviços lançados por viagens: ' || n || ', mas a obra não tem origens e destinos.'
                     when n3 > 0 then 'Locais sem estaca de acesso nem distância fixa: ' || n3 || '; a viagem com eles é recusada no campo.'
                     else 'Origens e destinos: ' || n2 || ', todos com DMT calculável.' end,
      'rota', '/acompanhamento/transporte', 'itens', itens);
  end if;

  -- 9. quem lança no campo
  select count(*) into n from obra_permissoes op join profiles p on p.id = op.user_id
   where op.obra_id = _obra_id and p.ativo and p.role = 'apontador';
  etapas := etapas || jsonb_build_object(
    'chave', 'campo', 'titulo', 'Apontadores no app de campo',
    'situacao', case when n > 0 then 'ok' else 'opcional' end,
    'resumo', case when n > 0 then 'Apontadores com acesso à obra: ' || n || '.'
                   else 'Opcional: libere a obra para os apontadores que lançam pelo app de campo.' end,
    'rota', '/gerencial/usuarios', 'itens', '[]'::jsonb);

  -- 10. vínculo com o SIGA (só em obra ligada a um projeto de lá)
  v_siga := exists (select 1 from integracao_obra where obra_id = _obra_id);
  if v_siga then
    select count(*) filter (where tipo = 'servico'), count(*) into n, n2 from vw_siga_pendencias where obra_id = _obra_id;
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ord), '[]') into itens
      from (select tipo || ':' || externo_id as id,
                   case tipo when 'servico' then 'Serviço' when 'equipe' then 'Equipe'
                             when 'encarregado' then 'Encarregado' else 'Local' end
                   || ': ' || coalesce(externo_nome, externo_id::text) || ' (lançamentos: ' || lancamentos || ')' as descricao,
                   row_number() over (order by (tipo = 'servico') desc, lancamentos desc, externo_id) as ord
              from vw_siga_pendencias where obra_id = _obra_id
             order by 3 limit 30) x;
    -- conserva: o serviço de frente sem serviço do SIGA ligado não lança (a trava da produção recusa)
    n4 := 0; itens2 := '[]'::jsonb;
    if v_conserva then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'descricao', descricao) order by ordem, codigo), '[]'), count(*)
        into itens2, n4
        from (select i.id, i.ordem, i.codigo, 'Serviço sem vínculo: ' || i.descricao as descricao
                from item_orcamentario i
               where i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null
                 and exists (select 1 from obra_frente_servico fs join obra_frente f on f.id = fs.frente_id
                              where fs.item_orcamentario_id = i.id and f.ativa)
                 and not exists (select 1 from integracao_de_para d
                                  where d.obra_id = _obra_id and d.tipo = 'servico' and d.interno_id = i.id
                                    and not d.ignorado)) x;
    end if;
    etapas := etapas || jsonb_build_object(
      'chave', 'siga', 'titulo', 'Vínculo com o SIGA',
      'situacao', case when n > 0 or n4 > 0 then 'pendente' when n2 > 0 then 'aviso' else 'ok' end,
      'resumo', case when n4 > 0 then 'Serviços das frentes sem serviço do SIGA ligado: ' || n4 || '; o lançamento deles é recusado.'
                     when n > 0 then 'Serviços do SIGA sem vínculo: ' || n || '; a produção deles não entra no previsto e realizado.'
                     when n2 > 0 then 'Equipes, encarregados ou locais do SIGA sem vínculo: ' || n2 || '.'
                     else 'Tudo que veio do SIGA está vinculado.' end,
      'rota', '/acompanhamento/siga', 'itens', itens2 || itens);
  end if;

  -- 11. produção
  select count(*), max(data) into n, v_ultima from acompanhamento_producao where obra_id = _obra_id;
  etapas := etapas || jsonb_build_object(
    'chave', 'producao', 'titulo', 'Produção lançada',
    'situacao', case when n > 0 then 'ok' else 'pendente' end,
    'resumo', case when n > 0 then 'Lançamentos: ' || n || '; o último em ' || to_char(v_ultima, 'DD/MM/YYYY') || '.'
                   when v_siga then 'Nenhuma produção veio do SIGA ainda.'
                   else 'Nenhuma produção lançada ainda.' end,
    'rota', case when v_siga then '/acompanhamento/siga' when v_conserva then '/acompanhamento/conserva'
                 else '/acompanhamento/lancar' end, 'itens', '[]'::jsonb);

  return jsonb_build_object(
    'etapas', etapas,
    'pendentes', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'pendente'),
    'avisos', (select count(*) from jsonb_array_elements(etapas) e where e->>'situacao' = 'aviso'));
end
$$;

-- ── 13. Storage: a pasta das demandas ────────────────────────────────────────────────────────────────────────
-- Quem lança na obra (o apontador inclusive) lê as fotos de <empresa>/<obra>/demanda/: a evidência que veio do
-- cliente e a correção de outro colega. A gravação segue a regra do bucket (quem lança na obra).
drop policy if exists "acomp_fotos_storage_select_demanda" on storage.objects;
create policy "acomp_fotos_storage_select_demanda" on storage.objects
  for select to authenticated
  using (((bucket_id = 'acompanhamento-fotos'::text) and (split_part(name, '/'::text, 3) = 'demanda'::text)
          and public.pode_lancar_producao((split_part(name, '/'::text, 2))::uuid)));

-- ── 14. Regras de acesso ─────────────────────────────────────────────────────────────────────────────────────
-- Leitura: quem lança produção na obra (god, adm, engenheiro, apoio e apontador; o cliente não). Gravação direta:
-- quem planeja (o atendimento passa pelas funções).
alter table public.obra_demanda_tipo enable row level security;
alter table public.demanda enable row level security;
alter table public.demanda_item enable row level security;

create policy obra_demanda_tipo_select on public.obra_demanda_tipo for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy obra_demanda_tipo_insert on public.obra_demanda_tipo for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_demanda_tipo_update on public.obra_demanda_tipo for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_demanda_tipo_delete on public.obra_demanda_tipo for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy demanda_select on public.demanda for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy demanda_insert on public.demanda for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy demanda_update on public.demanda for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy demanda_delete on public.demanda for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

create policy demanda_item_select on public.demanda_item for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy demanda_item_insert on public.demanda_item for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy demanda_item_update on public.demanda_item for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy demanda_item_delete on public.demanda_item for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

revoke all on table public.obra_demanda_tipo, public.demanda, public.demanda_item, public.vw_demanda_item,
  public.vw_demanda_resumo from anon;

-- ── 15. Resumo da obra: sem a foto de evidência ──────────────────────────────────────────────────────────────
-- A view da base com as fotos contadas sem a evidência das demandas (é a foto que o cliente mandou, não um registro
-- da obra): total, com posição e os dias com foto da cobertura fotográfica. Mesmas colunas, na mesma ordem (nenhuma
-- view depende desta).
create or replace view public.vw_acompanhamento_obra_resumo with (security_invoker = 'true') as
 select id as obra_id,
    ( select round(coalesce((sum((coalesce(pr.qtd_real, (0)::numeric) * coalesce(io.venda_unitaria, (io.venda_total_calc / nullif(io.quantidade_referencia, (0)::numeric)), (0)::numeric))) / nullif(sum((coalesce(pr.qtd_plan, (0)::numeric) * coalesce(io.venda_unitaria, (io.venda_total_calc / nullif(io.quantidade_referencia, (0)::numeric)), (0)::numeric))), (0)::numeric)), (0)::numeric), 4) as round
           from (public.vw_acompanhamento_previsto_x_realizado pr
             join public.item_orcamentario io on ((io.id = pr.item_orcamentario_id)))
          where ((pr.obra_id = o.id) and (io.indireto_id is null))) as avanco_pct,
    ( select coalesce(sum((p.quantidade * p.fator_conversao)), (0)::numeric) as "coalesce"
           from public.acompanhamento_producao p
          where ((p.obra_id = o.id) and (p.data >= (current_date - '30 days'::interval)))) as producao_30d_qtd,
    ( select count(*) as count
           from public.acompanhamento_producao p
          where ((p.obra_id = o.id) and (p.data >= (current_date - '30 days'::interval)))) as producao_30d_registros,
    ( select count(distinct p.data) as count
           from public.acompanhamento_producao p
          where ((p.obra_id = o.id) and (p.data >= (current_date - '30 days'::interval)))) as dias_com_apontamento,
    ( select count(distinct p.equipe_id) as count
           from public.acompanhamento_producao p
          where ((p.obra_id = o.id) and (p.data = current_date))) as equipes_ativas_hoje,
    ( select count(distinct p.equipe_id) as count
           from public.acompanhamento_producao p
          where ((p.obra_id = o.id) and (p.data >= (current_date - '7 days'::interval)))) as equipes_ativas_semana,
    ( select count(*) as count
           from public.acompanhamento_foto f
          where ((f.obra_id = o.id) and (f.excluida_em is null) and (f.papel is distinct from 'evidencia'))) as fotos_total,
    ( select count(*) as count
           from public.acompanhamento_foto f
          where ((f.obra_id = o.id) and (f.lat is not null) and (f.excluida_em is null)
                 and (f.papel is distinct from 'evidencia'))) as fotos_com_geo,
    ( with dias_prod as (
                 select distinct acompanhamento_producao.data
                   from public.acompanhamento_producao
                  where ((acompanhamento_producao.obra_id = o.id) and (acompanhamento_producao.data >= (current_date - '30 days'::interval)))
                ), dias_foto as (
                 select distinct ((acompanhamento_foto.captured_at at time zone 'America/Sao_Paulo'::text))::date as d
                   from public.acompanhamento_foto
                  where ((acompanhamento_foto.obra_id = o.id) and (acompanhamento_foto.captured_at >= (now() - '30 days'::interval))
                         and (acompanhamento_foto.excluida_em is null) and (acompanhamento_foto.papel is distinct from 'evidencia'))
                )
         select
                case
                    when (( select count(*) as count
                       from dias_prod) = 0) then null::numeric
                    else round(((( select count(*) as count
                       from dias_foto))::numeric / (( select count(*) as count
                       from dias_prod))::numeric), 4)
                end as round) as cobertura_fotografica_pct,
    ( select count(*) as count
           from public.acompanhamento_alerta a
          where ((a.obra_id = o.id) and (a.status = 'aberto'::text) and (a.severidade = 'critical'::text))) as alertas_criticos,
    ( select count(*) as count
           from public.acompanhamento_alerta a
          where ((a.obra_id = o.id) and (a.status = 'aberto'::text))) as alertas_abertos_total,
    ( select max(p.created_at) as max
           from public.acompanhamento_producao p
          where (p.obra_id = o.id)) as ultimo_lancamento_em,
    ( select max(p.data) as max
           from public.acompanhamento_producao p
          where (p.obra_id = o.id)) as data_ultima_producao,
    ( select count(*) as count
           from public.acompanhamento_producao p
          where (p.obra_id = o.id)) as lancamentos_total
   from public.obras o
  where (ativa = true);
