-- 0087 — Medição por disponibilidade (contrato de conserva pago por equipe e equipamento à disposição) e o painel do
-- contrato. Só para a empresa com a capacidade conserva_disponibilidade (empresa_capacidade): sem ela, o contrato não
-- vira "por disponibilidade" e grupos, materiais e rateio só entram em contrato por disponibilidade; para as demais
-- empresas nada muda (a forma padrão continua a da 0085, por produção).
--
--   1. obra_contrato ganha a forma de medir (producao = a da 0085, pelos lançamentos × preço do serviço;
--      disponibilidade = pela presença diária de cada item), a etapa do orçamento com a planilha do contrato, o BDI dos
--      materiais, os pesos de sábado, domingo e feriado, o número da primeira medição feita no sistema e a regra do
--      rateio por município (percentual fixo ou pela produção no trecho de cada município).
--   2. contrato_medicao_grupo e contrato_medicao_item: os grupos (equipes) e os itens (pessoas, equipamentos, kits)
--      do contrato, com o preço exato (6 casas, como na planilha do contrato), a quantidade mobilizada, o modo de medir
--      (disponibilidade ou quantidade, para o que é pago por km ou unidade) e o saldo medido antes do sistema. O grupo
--      extra é a equipe fora do contrato, cobrada à parte com preço próprio.
--   3. contrato_presenca: a memória diária (quantos do item estavam à disposição no dia, e o peso quando foge da
--      regra). contrato_material: os materiais fornecidos, cobrados com o BDI do contrato. obra_contrato_rateio: o
--      rateio do valor por município e centro de custo.
--   4. A conta (fn_medicao_disponibilidade) e o dispatcher fn_medicao_calcular (a conta da 0085 vira
--      fn_medicao_producao). medicao_fechar grava no retrato também os grupos, os materiais e os rateios.
--   5. Gravação: contrato_medicao_itens_salvar, contrato_presenca_salvar, contrato_presenca_preencher,
--      contrato_material_salvar, contrato_rateio_salvar e contrato_bm_importar (o boletim do cliente inteiro: a
--      planilha do contrato no orçamento, os itens, a memória, os materiais e a medição do período).
--   6. Leitura: vw_contrato_resumo (contratado e medido por contrato, para o Início) e conserva_painel (o painel dos
--      contratos por disponibilidade: valores, série das medições, prévia do período aberto, mobilização, extras,
--      produção e demandas).
--
-- Regras da disponibilidade:
--   * Dia útil = de segunda a sexta, dia de trabalho do calendário padrão da obra (fn_calendario_dias_trabalho:
--     feriados, Páscoa, folgas). Sábado pesa peso_sabado e domingo, peso_domingo, mesmo que a obra trabalhe neles;
--     dia de semana parado (feriado) pesa peso_feriado. Dia útil pesa 1. A presença pode ter peso próprio (a exceção
--     da planilha, como 2 × 1,54). A importação do boletim só guarda o peso que difere do dia.
--   * Item por disponibilidade: quantidade do período = Σ (presença × peso) ÷ dias úteis do período (os dias da
--     medição, quando ela os informa; senão, os do calendário). É a quantidade de "meses à disposição" (6 roçadores no
--     mês todo = 6). Item por quantidade (km da carreta, acionamentos): Σ presença, sem peso.
--   * Preço = o do item (exato), corrigido pelo reajuste da receita ligada (preço da receita no fim do período ÷ o
--     preço original dela). Valor = quantidade × preço, sem arredondar por item; os totais saem com 2 casas.
--   * Contratado = a quantidade da receita ligada (segue os aditivos) ou a do item. Anterior = o saldo inicial do item
--     + as quantidades das medições do contrato que terminam antes do período (a fechada pelo retrato; a aberta,
--     calculada). Acumulado = anterior + período. Passar do contratado gera aviso, não bloqueia.
--   * Extras (grupos extra) e materiais (custo × (1 + BDI)) somam à parte: o boletim do contrato não os inclui.
--   * Rateio por projeto: o valor do período dos grupos do contrato, pela apropriação de cada grupo. Rateio por
--     município: o informado na medição (rateio_manual, da importação); senão, percentual = os percentuais fixos do
--     contrato; producao = os lançamentos do contrato no período cuja posição inicial cai na faixa de km de cada
--     município (no local dela), divididos pelo total.
--   * Trava: com a medição fechada, presença e material do contrato com data no período não mudam, e o item com
--     presença nela não é excluído (desative-o). Contrato por disponibilidade não trava os lançamentos de produção,
--     nem a frente, nem a vigência (o valor não depende deles). A forma de medir não muda com medição fechada.
--   * Número: o seguinte do contrato, a partir de medicao_numero_inicial (a primeira medição feita no sistema).
--   * Leitura: a equipe interna da obra lê o cadastro, a presença e os materiais; quem edita o orçamento grava (os
--     mesmos papéis das medições). O painel: quem vê a obra (o cliente não).

-- ── 1. Contrato ──────────────────────────────────────────────────────────────────────────────────────────────
alter table public.obra_contrato
  add column forma_medicao text not null default 'producao',
  add column etapa_id uuid references public.item_orcamentario(id) on delete set null,
  add column bdi_materiais numeric(8,6) not null default 0,
  add column peso_sabado numeric(6,4) not null default 1.5,
  add column peso_domingo numeric(6,4) not null default 2,
  add column peso_feriado numeric(6,4) not null default 2,
  add column medicao_numero_inicial integer not null default 1,
  add column rateio_municipio text not null default 'percentual',
  add constraint chk_obra_contrato_forma check (forma_medicao in ('producao', 'disponibilidade')),
  add constraint chk_obra_contrato_bdi check (bdi_materiais >= 0 and bdi_materiais < 10),
  add constraint chk_obra_contrato_pesos check (peso_sabado > 0 and peso_domingo > 0 and peso_feriado > 0),
  add constraint chk_obra_contrato_numero_inicial check (medicao_numero_inicial between 1 and 100000),
  add constraint chk_obra_contrato_rateio check (rateio_municipio in ('percentual', 'producao'));
comment on column public.obra_contrato.forma_medicao is
  'producao = lançamentos × preço do serviço (0085); disponibilidade = presença diária dos itens do contrato × preço por mês.';
comment on column public.obra_contrato.etapa_id is 'A etapa do orçamento com a planilha do contrato (grupos e itens).';
comment on column public.obra_contrato.medicao_numero_inicial is
  'Número da primeira medição feita no sistema (as anteriores entram como saldo inicial dos itens).';

-- A etapa do contrato é uma etapa raiz do orçamento da mesma obra.
create function public.fn_obra_contrato_medicao_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  -- a medição por disponibilidade é uma capacidade da empresa
  if new.forma_medicao = 'disponibilidade'
     and (tg_op = 'INSERT' or old.forma_medicao is distinct from 'disponibilidade')
     and not public.empresa_tem((select o.empresa_id from public.obras o where o.id = new.obra_id),
                                'conserva_disponibilidade', false) then
    raise exception 'A medição por disponibilidade não está habilitada para esta empresa' using errcode = '42501';
  end if;
  if new.etapa_id is not null and (tg_op = 'INSERT' or new.etapa_id is distinct from old.etapa_id) then
    if not exists (select 1 from public.item_orcamentario i
                    where i.id = new.etapa_id and i.obra_id = new.obra_id and i.tipo = 'etapa' and i.parent_id is null) then
      raise exception 'A planilha do contrato é uma etapa principal do orçamento desta obra';
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.fn_obra_contrato_medicao_antes() from public, anon, authenticated;
create trigger trg_obra_contrato_medicao_antes before insert or update of etapa_id, forma_medicao on public.obra_contrato
  for each row execute function public.fn_obra_contrato_medicao_antes();

-- ── 2. Grupos e itens da medição ─────────────────────────────────────────────────────────────────────────────
create table public.contrato_medicao_grupo (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  nome text not null,
  -- equipe fora do contrato, cobrada à parte
  extra boolean not null default false,
  -- o número do grupo na planilha do contrato ("1")
  codigo text,
  etapa_id uuid references public.item_orcamentario(id) on delete set null,
  -- a equipe da obra que lança a produção do grupo (para o custo por unidade produzida)
  equipe_id uuid references public.equipe(id) on delete set null,
  -- o projeto do rateio ("6.509.01 CON.MAN.01")
  apropriacao text,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_contrato_medicao_grupo unique (contrato_id, extra, nome),
  constraint chk_contrato_medicao_grupo_nome check (btrim(nome) <> '' and char_length(nome) <= 200)
);
comment on table public.contrato_medicao_grupo is
  'Grupos (equipes) do contrato medido por disponibilidade. extra = equipe fora do contrato, cobrada à parte com preço próprio.';
create index idx_contrato_medicao_grupo_obra on public.contrato_medicao_grupo (obra_id);

create table public.contrato_medicao_item (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  grupo_id uuid not null references public.contrato_medicao_grupo(id) on delete cascade,
  -- a receita do orçamento (a linha da planilha do contrato); o extra não tem
  receita_id uuid references public.item_orcamentario(id) on delete set null,
  -- o número do item na planilha do contrato ("1.1")
  codigo text,
  descricao text not null,
  unidade text not null,
  modo text not null default 'disponibilidade',
  -- quantos o grupo tem do item (6 roçadores)
  mobilizada numeric(12,4) not null default 1,
  -- o preço do contrato, exato (por mês, no modo disponibilidade)
  preco_unitario numeric(18,6) not null,
  -- sem receita ligada (null no extra)
  quantidade_contratada numeric(16,6),
  -- o que foi medido antes da primeira medição no sistema
  acumulado_inicial numeric(20,10) not null default 0,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_contrato_medicao_item_codigo unique (contrato_id, codigo),
  constraint chk_contrato_medicao_item_modo check (modo in ('disponibilidade', 'quantidade')),
  constraint chk_contrato_medicao_item_mob check (mobilizada > 0),
  constraint chk_contrato_medicao_item_preco check (preco_unitario > 0),
  constraint chk_contrato_medicao_item_qtd check (quantidade_contratada is null or quantidade_contratada >= 0),
  constraint chk_contrato_medicao_item_ini check (acumulado_inicial >= 0),
  constraint chk_contrato_medicao_item_desc check (btrim(descricao) <> '' and char_length(descricao) <= 500),
  constraint chk_contrato_medicao_item_unid check (btrim(unidade) <> '' and char_length(unidade) <= 40)
);
comment on table public.contrato_medicao_item is
  'Itens do contrato medido por disponibilidade: preço exato, quantidade mobilizada no grupo, modo (disponibilidade ou quantidade) e saldo inicial.';
create index idx_contrato_medicao_item_grupo on public.contrato_medicao_item (grupo_id, ordem);
create index idx_contrato_medicao_item_obra on public.contrato_medicao_item (obra_id);
create index idx_contrato_medicao_item_receita on public.contrato_medicao_item (receita_id) where receita_id is not null;

-- ── 3. Presença, materiais e rateio ──────────────────────────────────────────────────────────────────────────
create table public.contrato_presenca (
  item_id uuid not null references public.contrato_medicao_item(id) on delete cascade,
  dia date not null,
  -- até 6 casas: a memória do cliente tem fração de dia como 0,83525
  quantidade numeric(14,6) not null,
  -- peso próprio do dia (null = o do dia: 1, sábado, domingo ou feriado)
  peso numeric(6,4),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (item_id, dia),
  constraint chk_contrato_presenca_qtd check (quantidade >= 0),
  constraint chk_contrato_presenca_peso check (peso is null or peso > 0)
);
comment on table public.contrato_presenca is
  'Memória diária da disponibilidade: quantos do item estavam à disposição no dia (no modo quantidade, a quantidade do dia, como os km).';
create index idx_contrato_presenca_contrato on public.contrato_presenca (contrato_id, dia);
create index idx_contrato_presenca_obra on public.contrato_presenca (obra_id);

create table public.contrato_material (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  data date not null,
  descricao text not null,
  unidade text,
  quantidade numeric(14,4) not null,
  custo_unitario numeric(14,4) not null,
  -- nota fiscal
  documento text,
  fornecedor text,
  obs text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_contrato_material_qtd check (quantidade > 0),
  constraint chk_contrato_material_custo check (custo_unitario >= 0),
  constraint chk_contrato_material_desc check (btrim(descricao) <> '' and char_length(descricao) <= 500)
);
comment on table public.contrato_material is
  'Materiais fornecidos no contrato por disponibilidade: valor = quantidade × custo × (1 + BDI do contrato), cobrado como extra.';
create index idx_contrato_material_contrato on public.contrato_material (contrato_id, data);
create index idx_contrato_material_obra on public.contrato_material (obra_id);

create table public.obra_contrato_rateio (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  municipio text not null,
  rodovia text,
  centro_custo text,
  -- 0 a 1 (rateio percentual)
  percentual numeric(9,6),
  -- a faixa do município no local (rateio pela produção), em km na numeração do local
  trecho_id uuid references public.obra_trecho(id) on delete set null,
  km_inicial numeric(12,4),
  km_final numeric(12,4),
  ordem integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_contrato_rateio unique nulls not distinct (contrato_id, municipio, centro_custo),
  constraint chk_obra_contrato_rateio_pct check (percentual is null or (percentual >= 0 and percentual <= 1)),
  constraint chk_obra_contrato_rateio_mun check (btrim(municipio) <> '' and char_length(municipio) <= 200)
);
comment on table public.obra_contrato_rateio is
  'Rateio do valor medido por município e centro de custo: percentual fixo, ou a faixa de km do município no local (rateio pela produção).';
create index idx_obra_contrato_rateio_obra on public.obra_contrato_rateio (obra_id);

-- ── 4. Medição ───────────────────────────────────────────────────────────────────────────────────────────────
alter table public.obra_medicao
  add column dias_uteis numeric(6,2),
  add column rateio_manual jsonb,
  add constraint chk_obra_medicao_dias_uteis check (dias_uteis is null or dias_uteis > 0),
  add constraint chk_obra_medicao_rateio_manual check (rateio_manual is null or jsonb_typeof(rateio_manual) = 'array');
comment on column public.obra_medicao.dias_uteis is
  'Dias úteis da medição por disponibilidade quando diferem do calendário da obra (null = os do calendário).';
comment on column public.obra_medicao.rateio_manual is
  'Rateio por município informado (da importação do boletim): [{ municipio, rodovia?, centro_custo?, percentual }].';

-- Número a partir do número inicial do contrato; os dias úteis e o rateio informado também travam na fechada.
create or replace function public.fn_obra_medicao_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_op text := coalesce(current_setting('infrawork.medicao_op', true), '');
  v_obra uuid;
  v_ctr text;
  v_ini integer;
  v_num integer;
  v_mi date;
  v_mf date;
begin
  if public.excluindo_obra() then return new; end if;
  new.obs := nullif(btrim(new.obs), '');
  if tg_op = 'INSERT' then
    select obra_id, numero, medicao_numero_inicial into v_obra, v_ctr, v_ini
      from public.obra_contrato where id = new.contrato_id;
    if v_obra is null or v_obra <> new.obra_id then raise exception 'Contrato de outra obra'; end if;
    if new.situacao = 'fechada' then
      raise exception 'Crie a medição aberta e feche-a depois (o fechamento grava o retrato dos valores)';
    end if;
    perform pg_advisory_xact_lock(hashtext('obra_medicao:' || new.contrato_id::text));
    select greatest(coalesce(max(numero), 0) + 1, coalesce(v_ini, 1)) into new.numero
      from public.obra_medicao where contrato_id = new.contrato_id;
    new.situacao := 'aberta';
    new.fechada_em := null;
    new.fechada_por := null;
    new.itens := null;
    new.resumo := null;
    new.total := null;
    new.alterada_em := null;
    new.alteracoes := '[]'::jsonb;
    new.criado_por := coalesce(auth.uid(), new.criado_por);
  else
    if new.obra_id <> old.obra_id or new.contrato_id <> old.contrato_id then
      raise exception 'A medição não muda de obra nem de contrato';
    end if;
    select numero into v_ctr from public.obra_contrato where id = new.contrato_id;
    new.numero := old.numero;
    if not (new.criado_por is null and old.criado_por is not null
            and not exists (select 1 from public.profiles where id = old.criado_por)) then
      new.criado_por := old.criado_por;
    end if;
    if old.situacao = 'fechada' then
      if v_op = 'marcar' then
        -- só as marcas da leitura externa
        new.periodo_inicio := old.periodo_inicio; new.periodo_fim := old.periodo_fim; new.situacao := old.situacao;
        new.fechada_em := old.fechada_em; new.fechada_por := old.fechada_por; new.itens := old.itens;
        new.resumo := old.resumo; new.total := old.total; new.obs := old.obs;
        new.dias_uteis := old.dias_uteis; new.rateio_manual := old.rateio_manual;
      elsif v_op = 'reabrir' and new.situacao = 'aberta' then
        -- o retrato e o último fechamento ficam
        new.periodo_inicio := old.periodo_inicio; new.periodo_fim := old.periodo_fim;
        new.fechada_em := old.fechada_em; new.fechada_por := old.fechada_por; new.itens := old.itens;
        new.resumo := old.resumo; new.total := old.total; new.obs := old.obs;
        new.alterada_em := old.alterada_em; new.alteracoes := old.alteracoes;
        new.dias_uteis := old.dias_uteis; new.rateio_manual := old.rateio_manual;
      elsif (new.periodo_inicio, new.periodo_fim, new.situacao, new.obs, new.itens, new.resumo, new.total, new.fechada_em,
             new.alterada_em, new.alteracoes, new.dias_uteis, new.rateio_manual)
            is distinct from
            (old.periodo_inicio, old.periodo_fim, old.situacao, old.obs, old.itens, old.resumo, old.total, old.fechada_em,
             old.alterada_em, old.alteracoes, old.dias_uteis, old.rateio_manual)
         or (new.fechada_por is distinct from old.fechada_por
             and not (new.fechada_por is null and not exists (select 1 from public.profiles where id = old.fechada_por))) then
        raise exception 'A medição nº % do contrato % está fechada: reabra-a para alterar', old.numero, v_ctr;
      end if;
      new.updated_at := now();
      return new;
    end if;
    -- aberta: a situação, o retrato e as marcas são do banco
    if new.situacao = 'fechada' and v_op <> 'fechar' then
      raise exception 'Feche a medição pela função de fechamento (medicao_fechar): é ela que grava o retrato dos valores';
    end if;
    if v_op <> 'fechar' then
      new.itens := old.itens; new.resumo := old.resumo; new.total := old.total; new.fechada_em := old.fechada_em;
      new.alterada_em := old.alterada_em; new.alteracoes := old.alteracoes;
      if not (new.fechada_por is null and old.fechada_por is not null
              and not exists (select 1 from public.profiles where id = old.fechada_por)) then
        new.fechada_por := old.fechada_por;
      end if;
    end if;
  end if;

  if new.periodo_fim < new.periodo_inicio then
    raise exception 'O fim do período (%) é antes do início (%)', to_char(new.periodo_fim, 'DD/MM/YYYY'),
      to_char(new.periodo_inicio, 'DD/MM/YYYY');
  end if;
  if tg_op = 'INSERT' or (new.periodo_inicio, new.periodo_fim) is distinct from (old.periodo_inicio, old.periodo_fim) then
    perform pg_advisory_xact_lock(hashtext('obra_medicao:' || new.contrato_id::text));
    select m.numero, m.periodo_inicio, m.periodo_fim into v_num, v_mi, v_mf
      from public.obra_medicao m
     where m.contrato_id = new.contrato_id and m.id <> new.id
       and m.periodo_inicio <= new.periodo_fim and m.periodo_fim >= new.periodo_inicio
     order by m.periodo_inicio
     limit 1;
    if v_num is not null then
      raise exception 'O período de % a % cruza o da medição nº % do contrato % (% a %)',
        to_char(new.periodo_inicio, 'DD/MM/YYYY'), to_char(new.periodo_fim, 'DD/MM/YYYY'), v_num, v_ctr,
        to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY');
    end if;
  end if;
  new.updated_at := now();
  return new;
end
$$;

-- ── 5. Gatilhos do cadastro, da presença e dos materiais ─────────────────────────────────────────────────────
-- A medição fechada do contrato que cobre o dia (null = nenhuma).
create function public.fn_contrato_medicao_fechada_em(_contrato_id uuid, _dia date) returns text
language sql stable security definer
set search_path to 'public'
as $$
  select format('a medição nº %s do contrato %s (%s a %s), que está fechada', m.numero, c.numero,
                to_char(m.periodo_inicio, 'DD/MM/YYYY'), to_char(m.periodo_fim, 'DD/MM/YYYY'))
    from public.obra_medicao m join public.obra_contrato c on c.id = m.contrato_id
   where m.contrato_id = _contrato_id and m.situacao = 'fechada' and _dia between m.periodo_inicio and m.periodo_fim
   order by m.periodo_inicio
   limit 1
$$;
revoke execute on function public.fn_contrato_medicao_fechada_em(uuid, date) from public, anon, authenticated;

create function public.fn_contrato_medicao_grupo_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_forma text;
begin
  if tg_op = 'UPDATE' and new.contrato_id <> old.contrato_id then
    raise exception 'O grupo não muda de contrato';
  end if;
  select obra_id, forma_medicao into v_obra, v_forma from public.obra_contrato where id = new.contrato_id;
  if v_obra is null then raise exception 'Contrato inexistente'; end if;
  if tg_op = 'INSERT' and v_forma <> 'disponibilidade' then
    raise exception 'Os grupos da medição são do contrato medido por disponibilidade';
  end if;
  new.obra_id := v_obra;
  new.nome := btrim(new.nome);
  new.codigo := nullif(btrim(new.codigo), '');
  new.apropriacao := nullif(btrim(new.apropriacao), '');
  if new.etapa_id is not null and (tg_op = 'INSERT' or new.etapa_id is distinct from old.etapa_id)
     and not exists (select 1 from public.item_orcamentario i
                      where i.id = new.etapa_id and i.obra_id = v_obra and i.tipo = 'etapa') then
    raise exception 'A etapa do grupo "%" não é uma etapa do orçamento desta obra', new.nome;
  end if;
  if new.equipe_id is not null and (tg_op = 'INSERT' or new.equipe_id is distinct from old.equipe_id)
     and not exists (select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = v_obra) then
    raise exception 'A equipe do grupo "%" não é desta obra', new.nome;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_contrato_medicao_grupo_antes() from public, anon, authenticated;
create trigger trg_contrato_medicao_grupo_antes before insert or update on public.contrato_medicao_grupo
  for each row execute function public.fn_contrato_medicao_grupo_antes();

create function public.fn_contrato_medicao_item_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  g record;
  v_dia date;
  v_med text;
begin
  if tg_op = 'DELETE' then
    if public.excluindo_obra() or not exists (select 1 from public.obra_contrato where id = old.contrato_id) then
      return old;
    end if;
    select p.dia into v_dia
      from public.contrato_presenca p
     where p.item_id = old.id
       and exists (select 1 from public.obra_medicao m
                    where m.contrato_id = old.contrato_id and m.situacao = 'fechada'
                      and p.dia between m.periodo_inicio and m.periodo_fim)
     order by p.dia
     limit 1;
    if v_dia is not null then
      v_med := public.fn_contrato_medicao_fechada_em(old.contrato_id, v_dia);
      raise exception 'O item "%" tem presença em % : desative-o em vez de excluir (ou reabra a medição)', old.descricao, v_med;
    end if;
    return old;
  end if;
  select id, obra_id, contrato_id into g from public.contrato_medicao_grupo where id = new.grupo_id;
  if g.id is null then raise exception 'Grupo inexistente'; end if;
  if tg_op = 'UPDATE' and g.contrato_id <> old.contrato_id then
    raise exception 'O item não muda de contrato';
  end if;
  -- depois de uma medição fechada, o preço, a forma de medir e o medido antes do sistema ficam: mudariam o anterior
  -- das próximas (o preço muda por reajuste ou aditivo da receita no orçamento; ou reabra a medição)
  if tg_op = 'UPDATE' and (new.preco_unitario is distinct from old.preco_unitario
                           or new.modo is distinct from old.modo
                           or new.acumulado_inicial is distinct from old.acumulado_inicial) then
    select format('a medição nº %s (%s a %s)', m.numero, to_char(m.periodo_inicio, 'DD/MM/YYYY'), to_char(m.periodo_fim, 'DD/MM/YYYY'))
      into v_med
      from public.obra_medicao m
     where m.contrato_id = old.contrato_id and m.situacao = 'fechada'
     order by m.periodo_fim desc
     limit 1;
    if v_med is not null then
      raise exception 'O item "%" já entrou em %, que está fechada: o preço, a forma de medir e o medido antes do sistema não mudam (preço novo entra por reajuste ou aditivo no orçamento; ou reabra a medição)', old.descricao, v_med;
    end if;
  end if;
  new.obra_id := g.obra_id;
  new.contrato_id := g.contrato_id;
  new.descricao := btrim(new.descricao);
  new.unidade := btrim(new.unidade);
  new.codigo := nullif(btrim(new.codigo), '');
  if new.receita_id is not null and (tg_op = 'INSERT' or new.receita_id is distinct from old.receita_id)
     and not exists (select 1 from public.item_orcamentario i
                      where i.id = new.receita_id and i.obra_id = g.obra_id and i.tipo = 'receita') then
    raise exception 'A linha do orçamento do item "%" não é uma receita desta obra', new.descricao;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_contrato_medicao_item_antes() from public, anon, authenticated;
create trigger trg_contrato_medicao_item_antes before insert or update or delete on public.contrato_medicao_item
  for each row execute function public.fn_contrato_medicao_item_antes();

-- Presença: obra e contrato vêm do item; dia numa medição fechada é recusado.
create function public.fn_contrato_presenca_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_med text;
  i record;
begin
  if public.excluindo_obra() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    -- a cascata da exclusão do item ou do contrato passa (a do item já foi conferida no gatilho dele)
    if tg_op = 'DELETE' and not exists (select 1 from public.contrato_medicao_item where id = old.item_id) then
      return old;
    end if;
    v_med := public.fn_contrato_medicao_fechada_em(old.contrato_id, old.dia);
    if v_med is not null then
      raise exception 'A presença de % cai na %: reabra a medição para alterá-la', to_char(old.dia, 'DD/MM/YYYY'), v_med;
    end if;
    if tg_op = 'DELETE' then return old; end if;
  end if;
  select id, obra_id, contrato_id into i from public.contrato_medicao_item where id = new.item_id;
  if i.id is null then raise exception 'Item inexistente'; end if;
  new.obra_id := i.obra_id;
  new.contrato_id := i.contrato_id;
  v_med := public.fn_contrato_medicao_fechada_em(new.contrato_id, new.dia);
  if v_med is not null then
    raise exception 'A presença de % cai na %: reabra a medição para alterá-la', to_char(new.dia, 'DD/MM/YYYY'), v_med;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_contrato_presenca_antes() from public, anon, authenticated;
create trigger trg_contrato_presenca_antes before insert or update or delete on public.contrato_presenca
  for each row execute function public.fn_contrato_presenca_antes();

create function public.fn_contrato_material_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_med text;
  v_obra uuid;
  v_forma text;
begin
  if public.excluindo_obra() or (tg_op = 'DELETE' and not exists (select 1 from public.obra_contrato where id = old.contrato_id)) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_med := public.fn_contrato_medicao_fechada_em(old.contrato_id, old.data);
    if v_med is not null then
      raise exception 'O material de % cai na %: reabra a medição para alterá-lo', to_char(old.data, 'DD/MM/YYYY'), v_med;
    end if;
    if tg_op = 'DELETE' then return old; end if;
    if new.contrato_id <> old.contrato_id then raise exception 'O material não muda de contrato'; end if;
  end if;
  select obra_id, forma_medicao into v_obra, v_forma from public.obra_contrato where id = new.contrato_id;
  if v_obra is null then raise exception 'Contrato inexistente'; end if;
  if tg_op = 'INSERT' and v_forma <> 'disponibilidade' then
    raise exception 'Os materiais da medição são do contrato medido por disponibilidade';
  end if;
  new.obra_id := v_obra;
  new.descricao := btrim(new.descricao);
  new.unidade := nullif(btrim(new.unidade), '');
  new.documento := nullif(btrim(new.documento), '');
  new.fornecedor := nullif(btrim(new.fornecedor), '');
  new.obs := nullif(btrim(new.obs), '');
  v_med := public.fn_contrato_medicao_fechada_em(new.contrato_id, new.data);
  if v_med is not null then
    raise exception 'O material de % cai na %: reabra a medição para lançá-lo', to_char(new.data, 'DD/MM/YYYY'), v_med;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_contrato_material_antes() from public, anon, authenticated;
create trigger trg_contrato_material_antes before insert or update or delete on public.contrato_material
  for each row execute function public.fn_contrato_material_antes();

create function public.fn_obra_contrato_rateio_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_forma text;
begin
  select obra_id, forma_medicao into v_obra, v_forma from public.obra_contrato where id = new.contrato_id;
  if v_obra is null then raise exception 'Contrato inexistente'; end if;
  if tg_op = 'INSERT' and v_forma <> 'disponibilidade' then
    raise exception 'O rateio por município é do contrato medido por disponibilidade';
  end if;
  new.obra_id := v_obra;
  new.municipio := btrim(new.municipio);
  new.rodovia := nullif(btrim(new.rodovia), '');
  new.centro_custo := nullif(btrim(new.centro_custo), '');
  if new.trecho_id is not null and not exists (select 1 from public.obra_trecho t where t.id = new.trecho_id and t.obra_id = v_obra) then
    raise exception 'O local do município "%" não é desta obra', new.municipio;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_obra_contrato_rateio_antes() from public, anon, authenticated;
create trigger trg_obra_contrato_rateio_antes before insert or update on public.obra_contrato_rateio
  for each row execute function public.fn_obra_contrato_rateio_antes();

-- ── 6. Travas da 0085: só para o contrato medido pela produção ──────────────────────────────────────────────
create or replace function public.fn_acomp_prod_trava_medicao() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_obra uuid;
  v_mo uuid;
  v_mn uuid;
  v_num integer;
  v_ctr text;
  v_mi date;
  v_mf date;
  v_data date;
  v_reg jsonb;
begin
  if public.excluindo_obra() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  v_obra := case when tg_op = 'DELETE' then old.obra_id else new.obra_id end;
  -- caminho rápido: a obra não tem medição fechada de contrato medido pela produção
  if not exists (select 1 from public.obra_medicao m join public.obra_contrato c on c.id = m.contrato_id
                  where m.obra_id = v_obra and m.situacao = 'fechada' and c.forma_medicao = 'producao') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  -- mudança que não mexe no lançamento (item de demanda, estado no sistema externo, posição do celular) e cascatas
  -- que só zeram equipe, encarregado ou equipamento excluídos
  if tg_op = 'UPDATE'
     and (new.obra_id, new.data, new.item_orcamentario_id, new.quantidade, new.fator_conversao, new.unidade, new.frente_id,
          new.trecho_id, new.posicao_inicio_m, new.posicao_fim_m, new.lado, new.faixa, new.comprimento_m, new.largura_m,
          new.espessura_m, new.chuva, new.obs, new.origem, new.servico_id, new.servico_nome)
         is not distinct from
         (old.obra_id, old.data, old.item_orcamentario_id, old.quantidade, old.fator_conversao, old.unidade, old.frente_id,
          old.trecho_id, old.posicao_inicio_m, old.posicao_fim_m, old.lado, old.faixa, old.comprimento_m, old.largura_m,
          old.espessura_m, old.chuva, old.obs, old.origem, old.servico_id, old.servico_nome)
     and (new.equipe_id is not distinct from old.equipe_id
          or (new.equipe_id is null and not exists (select 1 from public.equipe where id = old.equipe_id)))
     and (new.encarregado_id is not distinct from old.encarregado_id
          or (new.encarregado_id is null and not exists (select 1 from public.encarregado where id = old.encarregado_id)))
     and (new.equipamento_id is not distinct from old.equipamento_id
          or (new.equipamento_id is null and not exists (select 1 from public.obra_equipamento where id = old.equipamento_id))) then
    return new;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    select m.id into v_mo
      from public.obra_medicao m join public.obra_contrato c on c.id = m.contrato_id
     where m.contrato_id = public.fn_producao_contrato(old.frente_id, old.item_orcamentario_id)
       and c.forma_medicao = 'producao'
       and m.situacao = 'fechada' and old.data between m.periodo_inicio and m.periodo_fim
     limit 1;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select m.id into v_mn
      from public.obra_medicao m join public.obra_contrato c on c.id = m.contrato_id
     where m.contrato_id = public.fn_producao_contrato(new.frente_id, new.item_orcamentario_id)
       and c.forma_medicao = 'producao'
       and m.situacao = 'fechada' and new.data between m.periodo_inicio and m.periodo_fim
     limit 1;
  end if;
  if v_mo is null and v_mn is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  -- a leitura automática do sistema externo não é recusada: a medição fica marcada
  if coalesce(current_setting('infrawork.siga_sync', true), '') = '1' then
    v_reg := jsonb_build_object(
      'em', now(),
      'op', case tg_op when 'INSERT' then 'incluido' when 'UPDATE' then 'alterado' else 'excluido' end,
      'lancamento_id', case when tg_op = 'DELETE' then old.id else new.id end,
      'data', case when tg_op = 'DELETE' then old.data else new.data end,
      'item_orcamentario_id', case when tg_op = 'DELETE' then old.item_orcamentario_id else new.item_orcamentario_id end,
      'quantidade_antes', case when tg_op <> 'INSERT' then old.quantidade end,
      'quantidade_depois', case when tg_op <> 'DELETE' then new.quantidade end,
      'origem', case when tg_op = 'DELETE' then old.origem else new.origem end);
    perform set_config('infrawork.medicao_op', 'marcar', true);
    update public.obra_medicao m
       set alterada_em = now(),
           alteracoes = (case when jsonb_array_length(m.alteracoes) >= 100 then m.alteracoes - 0 else m.alteracoes end)
                        || jsonb_build_array(v_reg)
     where m.id in (v_mo, v_mn);
    perform set_config('infrawork.medicao_op', '', true);
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select m.numero, c.numero, m.periodo_inicio, m.periodo_fim into v_num, v_ctr, v_mi, v_mf
    from public.obra_medicao m join public.obra_contrato c on c.id = m.contrato_id
   where m.id = coalesce(v_mo, v_mn);
  v_data := case when v_mo is not null then old.data else new.data end;
  raise exception 'O lançamento de % cai na medição nº % do contrato % (% a %), que está fechada: reabra a medição para %',
    to_char(v_data, 'DD/MM/YYYY'), v_num, v_ctr, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY'),
    case tg_op when 'INSERT' then 'lançar nesse período' when 'UPDATE' then 'alterá-lo' else 'excluí-lo' end;
end
$$;

create or replace function public.fn_obra_frente_trava_medicao() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_num integer;
  v_ctr text;
  v_mi date;
  v_mf date;
begin
  if public.excluindo_obra() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.contrato_id is not distinct from old.contrato_id then return new; end if;
  select m.numero, c.numero, m.periodo_inicio, m.periodo_fim into v_num, v_ctr, v_mi, v_mf
    from public.obra_medicao m
    join public.obra_contrato c on c.id = m.contrato_id
   where m.situacao = 'fechada' and c.forma_medicao = 'producao'
     and (m.contrato_id = old.contrato_id or (tg_op = 'UPDATE' and m.contrato_id = new.contrato_id))
     and exists (select 1 from public.acompanhamento_producao p
                  where p.frente_id = old.id and p.data between m.periodo_inicio and m.periodo_fim)
   order by m.periodo_inicio
   limit 1;
  if v_num is not null then
    raise exception 'A frente "%" tem lançamentos na medição nº % do contrato % (% a %), que está fechada: reabra a medição antes de %',
      old.nome, v_num, v_ctr, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY'),
      case tg_op when 'DELETE' then 'excluir a frente (ou desative-a)' else 'mudar o contrato da frente' end;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;

-- Contrato: com medição fechada, não é excluído nem muda a forma de medir; a vigência só trava no medido pela produção.
create or replace function public.fn_obra_contrato_trava_medicao() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_num integer;
  v_mi date;
  v_mf date;
begin
  if public.excluindo_obra() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    select m.numero, m.periodo_inicio, m.periodo_fim into v_num, v_mi, v_mf
      from public.obra_medicao m where m.contrato_id = old.id and m.situacao = 'fechada'
     order by m.periodo_inicio limit 1;
    if v_num is not null then
      raise exception 'O contrato % tem a medição nº % (% a %) fechada: reabra as medições antes de excluir o contrato',
        old.numero, v_num, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY');
    end if;
    return old;
  end if;
  if new.forma_medicao is distinct from old.forma_medicao then
    select m.numero, m.periodo_inicio, m.periodo_fim into v_num, v_mi, v_mf
      from public.obra_medicao m where m.contrato_id = old.id and m.situacao = 'fechada'
     order by m.periodo_inicio limit 1;
    if v_num is not null then
      raise exception 'O contrato % tem a medição nº % (% a %) fechada: a forma de medir não muda depois de uma medição fechada',
        old.numero, v_num, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY');
    end if;
  end if;
  if new.forma_medicao <> 'producao'
     or (new.vigencia_inicio, new.vigencia_fim) is not distinct from (old.vigencia_inicio, old.vigencia_fim) then
    return new;
  end if;
  select m.numero, m.periodo_inicio, m.periodo_fim into v_num, v_mi, v_mf
    from public.obra_medicao m
   where m.contrato_id = old.id and m.situacao = 'fechada'
     and (greatest(m.periodo_inicio, coalesce(old.vigencia_inicio, '-infinity'::date))
            is distinct from greatest(m.periodo_inicio, coalesce(new.vigencia_inicio, '-infinity'::date))
          or least(m.periodo_fim, coalesce(old.vigencia_fim, 'infinity'::date))
            is distinct from least(m.periodo_fim, coalesce(new.vigencia_fim, 'infinity'::date)))
   order by m.periodo_inicio limit 1;
  if v_num is not null then
    raise exception 'A vigência nova muda o que entra na medição nº % do contrato % (% a %), que está fechada: reabra a medição antes',
      v_num, old.numero, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY');
  end if;
  return new;
end
$$;
drop trigger trg_obra_contrato_trava_medicao on public.obra_contrato;
create trigger trg_obra_contrato_trava_medicao
  before update of vigencia_inicio, vigencia_fim, forma_medicao or delete on public.obra_contrato
  for each row execute function public.fn_obra_contrato_trava_medicao();

-- ── 7. A conta ───────────────────────────────────────────────────────────────────────────────────────────────
-- Os dias do período com o tipo (util, sabado, domingo, feriado) e o peso pelo contrato.
create function public.fn_contrato_dias(_contrato_id uuid, _de date, _ate date)
returns table (dia date, tipo text, peso numeric)
language sql stable security definer
set search_path to 'public'
as $$
  with c as (
    select obra_id, peso_sabado, peso_domingo, peso_feriado from public.obra_contrato where id = _contrato_id
  ), u as (
    select x as dia from c cross join lateral public.fn_calendario_dias_trabalho(c.obra_id, _de, _ate) x
  ), t as (
    select g::date as dia from generate_series(_de::timestamp, _ate::timestamp, interval '1 day') g
  )
  -- sábado e domingo pelo dia da semana (mesmo que a obra trabalhe no sábado); de segunda a sexta, o calendário
  -- diz se é dia útil ou feriado
  select t.dia,
         case when extract(isodow from t.dia) = 6 then 'sabado'
              when extract(isodow from t.dia) = 7 then 'domingo'
              when u.dia is not null then 'util'
              else 'feriado' end,
         case when extract(isodow from t.dia) = 6 then c.peso_sabado
              when extract(isodow from t.dia) = 7 then c.peso_domingo
              when u.dia is not null then 1::numeric
              else c.peso_feriado end
    from t cross join c left join u on u.dia = t.dia
   order by t.dia
$$;
revoke execute on function public.fn_contrato_dias(uuid, date, date) from public, anon, authenticated;

-- Dias úteis do período: os informados na medição de mesmo período; senão, os do calendário.
create function public.fn_contrato_dias_uteis(_contrato_id uuid, _de date, _ate date) returns numeric
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(
    (select m.dias_uteis from public.obra_medicao m
      where m.contrato_id = _contrato_id and m.periodo_inicio = _de and m.periodo_fim = _ate),
    (select count(*)::numeric from public.fn_contrato_dias(_contrato_id, _de, _ate) d where d.tipo = 'util'))
$$;
revoke execute on function public.fn_contrato_dias_uteis(uuid, date, date) from public, anon, authenticated;

-- A quantidade de cada item do contrato no período (regras no cabeçalho).
create function public.fn_disp_periodo(_contrato_id uuid, _de date, _ate date, _dias_uteis numeric)
returns table (item_id uuid, quantidade numeric, soma_ponderada numeric, presenca numeric, dias integer)
language sql stable security definer
set search_path to 'public'
as $$
  with d as (select * from public.fn_contrato_dias(_contrato_id, _de, _ate)),
  p as (
    select p.item_id, p.quantidade, p.quantidade * coalesce(p.peso, d.peso) as pond
      from public.contrato_presenca p join d on d.dia = p.dia
     where p.contrato_id = _contrato_id and p.dia between _de and _ate
  )
  select i.id,
         case when i.modo = 'quantidade' then coalesce(sum(p.quantidade), 0)
              when coalesce(_dias_uteis, 0) > 0 then coalesce(sum(p.pond), 0) / _dias_uteis
              else 0 end,
         coalesce(sum(p.pond), 0),
         coalesce(sum(p.quantidade), 0),
         count(*) filter (where p.quantidade > 0)::integer
    from public.contrato_medicao_item i
    left join p on p.item_id = i.id
   where i.contrato_id = _contrato_id
   group by i.id, i.modo
$$;
revoke execute on function public.fn_disp_periodo(uuid, date, date, numeric) from public, anon, authenticated;

-- O preço do item numa data: o exato, corrigido pelo reajuste da receita ligada.
create function public.fn_contrato_item_preco(_item_id uuid, _data date) returns numeric
language sql stable security definer
set search_path to 'public'
as $$
  select i.preco_unitario * coalesce(
           (select case when orig.p > 0 then atual.p / orig.p end
              from public.item_orcamentario r
              cross join lateral (
                select coalesce((select ri.preco_antes from public.orcamento_reajuste_item ri
                                   join public.orcamento_reajuste re on re.id = ri.reajuste_id
                                  where ri.receita_id = r.id and re.status = 'aplicado' and re.data > _data
                                  order by re.data limit 1), r.venda_unitaria) as p) atual
              cross join lateral (
                select coalesce((select ri.preco_antes from public.orcamento_reajuste_item ri
                                   join public.orcamento_reajuste re on re.id = ri.reajuste_id
                                  where ri.receita_id = r.id and re.status = 'aplicado'
                                  order by re.data limit 1), r.venda_unitaria) as p) orig
             where r.id = i.receita_id), 1)
    from public.contrato_medicao_item i
   where i.id = _item_id
$$;
revoke execute on function public.fn_contrato_item_preco(uuid, date) from public, anon, authenticated;

-- Uma linha de item na conta (valores sem arredondar).
create type public.medicao_disp_item as (
  item_id uuid, grupo_id uuid, grupo text, grupo_codigo text, grupo_ordem integer, extra boolean, apropriacao text,
  equipe_id uuid, codigo text, descricao text, unidade text, modo text, mobilizada numeric, ordem integer,
  ativo boolean, preco numeric, q_contr numeric, q_ant numeric, q_per numeric, soma numeric, presenca numeric,
  dias integer
);

-- A medição por disponibilidade do contrato em [_de, _ate] (regras no cabeçalho). Sem conferir permissão.
create function public.fn_medicao_disponibilidade(_contrato_id uuid, _de date, _ate date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  c record;
  v_du numeric;
  v_du_cal integer;
  v_dias jsonb;
  v_manual jsonb;
  v_base public.medicao_disp_item[];
  v_itens jsonb;
  v_grupos jsonb;
  v_tot record;
  v_mat jsonb;
  v_mat_custo numeric;
  v_rproj jsonb;
  v_rmun jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_medicoes jsonb;
  v_soma_pct numeric;
  v_n_rows integer;
  v_n_lanc numeric;
begin
  select * into c from public.obra_contrato where id = _contrato_id;
  if c.id is null then raise exception 'Contrato não encontrado'; end if;

  select count(*) filter (where d.tipo = 'util'),
         coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'tipo', d.tipo, 'peso', d.peso) order by d.dia), '[]'::jsonb)
    into v_du_cal, v_dias
    from public.fn_contrato_dias(c.id, _de, _ate) d;
  select m.dias_uteis, m.rateio_manual into v_du, v_manual
    from public.obra_medicao m where m.contrato_id = c.id and m.periodo_inicio = _de and m.periodo_fim = _ate;
  v_du := coalesce(v_du, v_du_cal);

  -- os itens: contratado, anterior, período, acumulado (valores sem arredondar até o fim); item inativo sem nada
  -- medido não entra
  with ant_fech as (
    select (e->>'item_id')::uuid as item_id, sum((e->>'quantidade_periodo')::numeric) as q
      from public.obra_medicao m
      cross join lateral jsonb_array_elements(coalesce(m.itens, '[]'::jsonb)) e
     where m.contrato_id = c.id and m.situacao = 'fechada' and m.periodo_fim < _de and e ? 'item_id'
     group by 1
  ), ant_aberta as (
    select x.item_id, sum(x.quantidade) as q
      from public.obra_medicao m
      cross join lateral public.fn_disp_periodo(c.id, m.periodo_inicio, m.periodo_fim,
                           public.fn_contrato_dias_uteis(c.id, m.periodo_inicio, m.periodo_fim)) x
     where m.contrato_id = c.id and m.situacao = 'aberta' and m.periodo_fim < _de
     group by 1
  ), per as (
    select * from public.fn_disp_periodo(c.id, _de, _ate, v_du)
  ), b as (
    select i.id, g.id as gid, g.nome, g.codigo as gcod, g.ordem as gord, g.extra, g.apropriacao, g.equipe_id, i.codigo,
           i.descricao, i.unidade, i.modo, i.mobilizada, i.ordem, i.ativo, public.fn_contrato_item_preco(i.id, _ate) as preco,
           case when g.extra then null else coalesce(r.quantidade, i.quantidade_contratada) end as q_contr,
           i.acumulado_inicial + coalesce(af.q, 0) + coalesce(aa.q, 0) as q_ant,
           coalesce(per.quantidade, 0) as q_per, coalesce(per.soma_ponderada, 0) as soma,
           coalesce(per.presenca, 0) as presenca, coalesce(per.dias, 0) as dias
      from public.contrato_medicao_item i
      join public.contrato_medicao_grupo g on g.id = i.grupo_id
      left join public.item_orcamentario r on r.id = i.receita_id
      left join ant_fech af on af.item_id = i.id
      left join ant_aberta aa on aa.item_id = i.id
      left join per on per.item_id = i.id
     where i.contrato_id = c.id
  )
  select coalesce(array_agg(row(b.id, b.gid, b.nome, b.gcod, b.gord, b.extra, b.apropriacao, b.equipe_id, b.codigo,
                                b.descricao, b.unidade, b.modo, b.mobilizada, b.ordem, b.ativo, b.preco, b.q_contr, b.q_ant,
                                b.q_per, b.soma, b.presenca, b.dias)::public.medicao_disp_item), '{}')
    into v_base
    from b
   where b.ativo or b.q_per <> 0 or b.q_ant <> 0;

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', x.item_id, 'grupo_id', x.grupo_id, 'grupo', x.grupo, 'extra', x.extra, 'codigo', x.codigo,
           'descricao', x.descricao, 'unidade', x.unidade, 'modo', x.modo, 'mobilizada', x.mobilizada,
           'ativo', x.ativo, 'preco_unitario', round(x.preco, 6),
           'quantidade_contratada', round(x.q_contr, 10), 'valor_contratado', round(x.q_contr * x.preco, 6),
           'quantidade_anterior', round(x.q_ant, 10), 'valor_anterior', round(x.q_ant * x.preco, 6),
           'quantidade_periodo', round(x.q_per, 10), 'valor_periodo', round(x.q_per * x.preco, 6),
           'quantidade_acumulada', round(x.q_ant + x.q_per, 10), 'valor_acumulado', round((x.q_ant + x.q_per) * x.preco, 6),
           'quantidade_saldo', round(x.q_contr - x.q_ant - x.q_per, 10),
           'valor_saldo', round((x.q_contr - x.q_ant - x.q_per) * x.preco, 6),
           'percentual', case when x.q_contr > 0 then round((x.q_ant + x.q_per) / x.q_contr, 6) end,
           'disponibilidade', case when x.modo = 'disponibilidade' then round(x.q_per / x.mobilizada, 6) end,
           'valor_mobilizacao_plena', case when x.modo = 'disponibilidade' then round(x.mobilizada * x.preco, 6) end,
           'presenca', x.presenca, 'soma_ponderada', x.soma, 'dias_presenca', x.dias,
           'aviso', case when x.q_contr is not null and x.q_ant + x.q_per > x.q_contr then 'acima_do_contratado' end)
         order by x.extra, x.grupo_ordem, x.grupo, x.ordem, x.codigo), '[]'::jsonb)
    into v_itens
    from unnest(v_base) x;

  select coalesce(jsonb_agg(jsonb_build_object(
           'grupo_id', g.grupo_id, 'nome', g.grupo, 'codigo', g.grupo_codigo, 'extra', g.extra,
           'apropriacao', g.apropriacao, 'equipe_id', g.equipe_id,
           'equipe_nome', (select e.nome from public.equipe e where e.id = g.equipe_id),
           'itens', g.n,
           'valor_contratado', round(g.v_contr, 2), 'valor_anterior', round(g.v_ant, 2),
           'valor_periodo', round(g.v_per, 2), 'valor_acumulado', round(g.v_ant + g.v_per, 2),
           'valor_saldo', round(g.v_contr - g.v_ant - g.v_per, 2),
           'percentual', case when g.v_contr > 0 then round((g.v_ant + g.v_per) / g.v_contr, 6) end,
           'valor_mobilizacao_plena', round(g.v_plena, 2),
           'valor_disponibilidade_medido', round(g.v_per_disp, 2),
           'disponibilidade', case when g.v_plena > 0 then round(g.v_per_disp / g.v_plena, 6) end)
         order by g.extra, g.grupo_ordem, g.grupo), '[]'::jsonb)
    into v_grupos
    from (select x.grupo_id, x.grupo, x.grupo_codigo, x.grupo_ordem, x.extra, x.apropriacao, x.equipe_id, count(*) as n,
                 coalesce(sum(x.q_contr * x.preco), 0) as v_contr, sum(x.q_ant * x.preco) as v_ant,
                 sum(x.q_per * x.preco) as v_per,
                 coalesce(sum(x.mobilizada * x.preco) filter (where x.modo = 'disponibilidade'), 0) as v_plena,
                 coalesce(sum(x.q_per * x.preco) filter (where x.modo = 'disponibilidade'), 0) as v_per_disp
            from unnest(v_base) x
           group by x.grupo_id, x.grupo, x.grupo_codigo, x.grupo_ordem, x.extra, x.apropriacao, x.equipe_id) g;

  select coalesce(sum(x.q_contr * x.preco) filter (where not x.extra), 0) as v_contr,
         coalesce(sum(x.q_ant * x.preco) filter (where not x.extra), 0) as v_ant,
         coalesce(sum(x.q_per * x.preco) filter (where not x.extra), 0) as v_per,
         coalesce(sum(x.q_ant * x.preco) filter (where x.extra), 0) as e_ant,
         coalesce(sum(x.q_per * x.preco) filter (where x.extra), 0) as e_per,
         coalesce(sum(x.mobilizada * x.preco) filter (where not x.extra and x.modo = 'disponibilidade'), 0) as v_plena,
         coalesce(sum(x.q_per * x.preco) filter (where not x.extra and x.modo = 'disponibilidade'), 0) as v_per_disp,
         count(*) filter (where not x.extra) as n_itens,
         count(*) filter (where x.extra) as n_extras,
         count(*) filter (where x.q_contr is not null and x.q_ant + x.q_per > x.q_contr) as n_acima,
         count(*) filter (where not x.ativo and x.q_per > 0) as n_inativo
    into v_tot
    from unnest(v_base) x;

  -- materiais
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'data', m.data, 'descricao', m.descricao, 'unidade', m.unidade, 'quantidade', m.quantidade,
           'custo_unitario', m.custo_unitario, 'custo_total', round(m.quantidade * m.custo_unitario, 6),
           'valor', round(m.quantidade * m.custo_unitario * (1 + c.bdi_materiais), 6),
           'documento', m.documento, 'fornecedor', m.fornecedor, 'obs', m.obs)
         order by m.data, m.created_at), '[]'::jsonb),
         coalesce(sum(m.quantidade * m.custo_unitario), 0)
    into v_mat, v_mat_custo
    from public.contrato_material m
   where m.contrato_id = c.id and m.data between _de and _ate;

  -- rateio por projeto (os grupos do contrato)
  select coalesce(jsonb_agg(jsonb_build_object('apropriacao', r.apropriacao, 'valor', round(r.v, 2)) order by r.apropriacao nulls last), '[]'::jsonb)
    into v_rproj
    from (select x.apropriacao, sum(x.q_per * x.preco) as v from unnest(v_base) x where not x.extra group by x.apropriacao) r;

  -- rateio por município
  if v_manual is not null and jsonb_array_length(v_manual) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
             'municipio', e->>'municipio', 'rodovia', e->>'rodovia', 'centro_custo', e->>'centro_custo',
             'percentual', (e->>'percentual')::numeric, 'valor', round((e->>'percentual')::numeric * v_tot.v_per, 2),
             'origem', 'informado') order by n), '[]'::jsonb),
           sum((e->>'percentual')::numeric)
      into v_rmun, v_soma_pct
      from jsonb_array_elements(v_manual) with ordinality as t(e, n);
  elsif c.rateio_municipio = 'percentual' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'municipio', r.municipio, 'rodovia', r.rodovia, 'centro_custo', r.centro_custo, 'percentual', r.percentual,
             'valor', round(coalesce(r.percentual, 0) * v_tot.v_per, 2), 'origem', 'percentual')
           order by r.ordem, r.municipio, r.centro_custo), '[]'::jsonb),
           sum(coalesce(r.percentual, 0)), count(*)
      into v_rmun, v_soma_pct, v_n_rows
      from public.obra_contrato_rateio r where r.contrato_id = c.id;
    if v_n_rows = 0 then v_soma_pct := null; end if;
  else
    with l as (
      select p.id, p.trecho_id,
             public.fn_posicao_para_km(p.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                       t.unidade_custom_divisor_m, t.geometry_sentido) as km
        from public.acompanhamento_producao p
        join public.obra_trecho t on t.id = p.trecho_id
       where p.obra_id = c.obra_id and p.data between _de and _ate and p.posicao_inicio_m is not null
         and public.fn_producao_contrato(p.frente_id, p.item_orcamentario_id) = c.id
    ), cnt as (
      select r.id, r.ordem, r.municipio, r.rodovia, r.centro_custo,
             (select count(*) from l where l.trecho_id = r.trecho_id
                and l.km >= least(r.km_inicial, r.km_final) and l.km < greatest(r.km_inicial, r.km_final)) as n
        from public.obra_contrato_rateio r
       where r.contrato_id = c.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'municipio', cnt.municipio, 'rodovia', cnt.rodovia, 'centro_custo', cnt.centro_custo, 'lancamentos', cnt.n,
             'percentual', case when tot.n > 0 then round(cnt.n / tot.n, 6) end,
             'valor', case when tot.n > 0 then round(cnt.n / tot.n * v_tot.v_per, 2) end, 'origem', 'producao')
           order by cnt.ordem, cnt.municipio), '[]'::jsonb),
           max(tot.n)
      into v_rmun, v_n_lanc
      from cnt cross join (select sum(n)::numeric as n from cnt) tot;
    if coalesce(v_n_lanc, 0) = 0 and jsonb_array_length(v_rmun) > 0 then
      v_avisos := v_avisos || to_jsonb('Rateio por município: nenhum lançamento do contrato no período caiu nas faixas de km dos municípios'::text);
    end if;
  end if;

  -- avisos
  if v_du <= 0 then
    v_avisos := v_avisos || to_jsonb('O período não tem dia útil no calendário da obra: os itens por disponibilidade ficam sem quantidade'::text);
  end if;
  if v_tot.n_acima > 0 then
    v_avisos := v_avisos || to_jsonb(format('%s %s do contrato passa%s da quantidade contratada', v_tot.n_acima,
      case when v_tot.n_acima = 1 then 'item' else 'itens' end, case when v_tot.n_acima = 1 then '' else 'm' end));
  end if;
  if v_tot.v_contr > 0 and v_tot.v_ant + v_tot.v_per > v_tot.v_contr then
    v_avisos := v_avisos || to_jsonb(format('O contrato fica medido em %s%% do valor contratado',
      replace(to_char(round((v_tot.v_ant + v_tot.v_per) / v_tot.v_contr * 100, 1), 'FM999990.0'), '.', ',')));
  end if;
  if c.vigencia_fim is not null and _ate > c.vigencia_fim then
    v_avisos := v_avisos || to_jsonb(format('O período passa do fim da vigência do contrato (%s)', to_char(c.vigencia_fim, 'DD/MM/YYYY')));
  end if;
  if c.vigencia_inicio is not null and _de < c.vigencia_inicio then
    v_avisos := v_avisos || to_jsonb(format('O período começa antes da vigência do contrato (%s)', to_char(c.vigencia_inicio, 'DD/MM/YYYY')));
  end if;
  if v_soma_pct is not null and abs(v_soma_pct - 1) > 0.0001 then
    v_avisos := v_avisos || to_jsonb(format('Os percentuais do rateio por município somam %s%%, não 100%%',
      replace(to_char(round(v_soma_pct * 100, 2), 'FM999990.00'), '.', ',')));
  end if;
  if v_tot.n_inativo > 0 then
    v_avisos := v_avisos || to_jsonb(format('%s %s desativado%s com presença no período', v_tot.n_inativo,
      case when v_tot.n_inativo = 1 then 'item' else 'itens' end, case when v_tot.n_inativo = 1 then '' else 's' end));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'numero', m.numero, 'situacao', m.situacao,
                                               'periodo_inicio', m.periodo_inicio, 'periodo_fim', m.periodo_fim)
                            order by m.periodo_inicio), '[]'::jsonb)
    into v_medicoes
    from public.obra_medicao m
   where m.contrato_id = c.id and m.periodo_inicio <= _ate and m.periodo_fim >= _de;

  return jsonb_build_object(
    'forma', 'disponibilidade',
    'contrato', jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente,
                                   'vigencia_inicio', c.vigencia_inicio, 'vigencia_fim', c.vigencia_fim,
                                   'forma_medicao', c.forma_medicao, 'bdi_materiais', c.bdi_materiais,
                                   'peso_sabado', c.peso_sabado, 'peso_domingo', c.peso_domingo,
                                   'peso_feriado', c.peso_feriado, 'rateio_municipio', c.rateio_municipio),
    'de', _de, 'ate', _ate,
    'dias_uteis', v_du, 'dias_uteis_calendario', v_du_cal, 'dias', v_dias,
    'itens', v_itens, 'grupos', v_grupos, 'materiais', v_mat,
    'totais', jsonb_build_object(
      'valor_contratado', round(v_tot.v_contr, 2),
      'valor_anterior', round(v_tot.v_ant, 2),
      'valor_periodo', round(v_tot.v_per, 2),
      'valor_acumulado', round(v_tot.v_ant + v_tot.v_per, 2),
      'valor_saldo', round(v_tot.v_contr - v_tot.v_ant - v_tot.v_per, 2),
      'percentual', case when v_tot.v_contr > 0 then round((v_tot.v_ant + v_tot.v_per) / v_tot.v_contr, 6) end,
      'valor_mobilizacao_plena', round(v_tot.v_plena, 2),
      'valor_disponibilidade_medido', round(v_tot.v_per_disp, 2),
      'extras_anterior', round(v_tot.e_ant, 2),
      'extras_periodo', round(v_tot.e_per, 2),
      'extras_acumulado', round(v_tot.e_ant + v_tot.e_per, 2),
      'materiais_custo', round(v_mat_custo, 2),
      'materiais_bdi', c.bdi_materiais,
      'materiais_periodo', round(v_mat_custo * (1 + c.bdi_materiais), 2),
      'extra_periodo', round(v_tot.e_per + v_mat_custo * (1 + c.bdi_materiais), 2),
      'total_periodo', round(v_tot.v_per + v_tot.e_per + v_mat_custo * (1 + c.bdi_materiais), 2),
      'itens', v_tot.n_itens, 'itens_extras', v_tot.n_extras, 'itens_acima_contratado', v_tot.n_acima,
      'lancamentos_periodo', 0, 'lancamentos_sem_preco_periodo', 0, 'itens_sem_preco', 0),
    'rateio_projetos', v_rproj, 'rateio_municipios', coalesce(v_rmun, '[]'::jsonb),
    'avisos', v_avisos, 'medicoes', v_medicoes, 'calculado_em', now());
end
$$;
revoke execute on function public.fn_medicao_disponibilidade(uuid, date, date) from public, anon, authenticated;

-- A conta da 0085 fica com o nome da forma; fn_medicao_calcular escolhe pela forma do contrato.
alter function public.fn_medicao_calcular(uuid, date, date) rename to fn_medicao_producao;
revoke execute on function public.fn_medicao_producao(uuid, date, date) from public, anon, authenticated;

create function public.fn_medicao_calcular(_contrato_id uuid, _de date, _ate date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if (select forma_medicao from public.obra_contrato where id = _contrato_id) = 'disponibilidade' then
    return public.fn_medicao_disponibilidade(_contrato_id, _de, _ate);
  end if;
  return public.fn_medicao_producao(_contrato_id, _de, _ate) || jsonb_build_object('forma', 'producao');
end
$$;
revoke execute on function public.fn_medicao_calcular(uuid, date, date) from public, anon, authenticated;

-- O que as telas leem: a forma de medir, os dias úteis e o rateio informado entram no fim.
create or replace view public.vw_obra_medicao with (security_invoker = 'true') as
 select m.id,
    m.obra_id,
    m.contrato_id,
    coalesce(c.numero, m.resumo #>> '{contrato,numero}') as contrato_numero,
    coalesce(c.nome, m.resumo #>> '{contrato,nome}') as contrato_nome,
    m.numero,
    m.periodo_inicio,
    m.periodo_fim,
    m.situacao,
    m.fechada_em,
    m.fechada_por,
    coalesce(pr.nome, m.resumo ->> 'fechada_por_nome') as fechada_por_nome,
    m.total,
    m.itens,
    m.resumo,
    m.alterada_em,
    (m.alterada_em is not null) as alterada_depois_do_fechamento,
    jsonb_array_length(m.alteracoes) as alteracoes_qtd,
    m.alteracoes,
    (m.situacao = 'fechada' and not exists (
       select 1 from public.obra_medicao m2
        where m2.contrato_id = m.contrato_id and m2.situacao = 'fechada' and m2.periodo_inicio > m.periodo_inicio)) as pode_reabrir,
    m.obs,
    m.criado_por,
    m.created_at,
    m.updated_at,
    coalesce(c.forma_medicao, m.resumo #>> '{contrato,forma_medicao}', 'producao') as forma_medicao,
    m.dias_uteis,
    m.rateio_manual
   from public.obra_medicao m
     left join public.obra_contrato c on c.id = m.contrato_id
     left join public.profiles pr on pr.id = m.fechada_por;

-- Cria ou altera a medição (aberta). _dados: { id? | contrato_id, periodo_inicio?, periodo_fim, obs?, dias_uteis?,
-- rateio_manual? }. Sem periodo_inicio, a medição nova começa no dia seguinte ao fim da última do contrato (sem ela,
-- no início da vigência do contrato). Na alteração, só o que vem muda (dias_uteis e rateio_manual null = os do
-- calendário e do contrato). Devolve o id.
create or replace function public.medicao_salvar(_obra_id uuid, _dados jsonb) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_ctr uuid;
  v_ini date;
  v_fim date;
  v_du numeric;
  v_rm jsonb;
  m record;
  c record;
begin
  if not public.chamada_autorizada(_obra_id, 'orcamento') then
    raise exception 'Sem permissão para alterar as medições desta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados) is distinct from 'object' then
    raise exception 'Mande a medição como um objeto { contrato_id, periodo_inicio?, periodo_fim, obs? }';
  end if;
  v_id := nullif(_dados->>'id', '')::uuid;
  v_ini := public.fn_data_texto(_dados->>'periodo_inicio', 'periodo_inicio');
  v_fim := public.fn_data_texto(_dados->>'periodo_fim', 'periodo_fim');
  v_du := nullif(replace(btrim(coalesce(_dados->>'dias_uteis', '')), ',', '.'), '')::numeric;
  if v_du is not null and v_du <= 0 then raise exception 'Os dias úteis devem ser maiores que zero (vazio = os do calendário)'; end if;
  v_rm := case when jsonb_typeof(_dados->'rateio_manual') = 'array' and jsonb_array_length(_dados->'rateio_manual') > 0
               then _dados->'rateio_manual' end;
  if _dados ? 'rateio_manual' and jsonb_typeof(_dados->'rateio_manual') not in ('array', 'null') then
    raise exception 'rateio_manual deve ser a lista [{ municipio, rodovia?, centro_custo?, percentual }] (ou null)';
  end if;
  if v_rm is not null and exists (select 1 from jsonb_array_elements(v_rm) e
                                   where nullif(btrim(e->>'municipio'), '') is null
                                      or (e->>'percentual') is null or (e->>'percentual')::numeric < 0
                                      or (e->>'percentual')::numeric > 1) then
    raise exception 'Cada linha do rateio informado tem o município e o percentual (de 0 a 1)';
  end if;
  if v_id is null then
    v_ctr := nullif(_dados->>'contrato_id', '')::uuid;
    if v_ctr is null then raise exception 'Informe o contrato da medição (contrato_id)'; end if;
    select id, numero, vigencia_inicio into c from public.obra_contrato where id = v_ctr and obra_id = _obra_id;
    if c.id is null then raise exception 'Contrato não encontrado nesta obra'; end if;
    if v_fim is null then raise exception 'Informe o fim do período da medição (periodo_fim)'; end if;
    if v_ini is null then
      select max(periodo_fim) + 1 into v_ini from public.obra_medicao where contrato_id = v_ctr;
      v_ini := coalesce(v_ini, c.vigencia_inicio);
      if v_ini is null then
        raise exception 'Informe o início do período (periodo_inicio): é a primeira medição do contrato % e ele não tem início de vigência', c.numero;
      end if;
    end if;
    insert into public.obra_medicao (obra_id, contrato_id, numero, periodo_inicio, periodo_fim, obs, dias_uteis, rateio_manual)
    values (_obra_id, v_ctr, 0, v_ini, v_fim, _dados->>'obs', v_du, v_rm)
    returning id into v_id;
  else
    select id, numero, situacao, contrato_id into m from public.obra_medicao where id = v_id and obra_id = _obra_id;
    if m.id is null then raise exception 'Medição não encontrada nesta obra'; end if;
    if nullif(_dados->>'contrato_id', '') is not null and (_dados->>'contrato_id')::uuid <> m.contrato_id then
      raise exception 'A medição não muda de contrato: crie outra no contrato certo';
    end if;
    update public.obra_medicao set
      periodo_inicio = coalesce(v_ini, periodo_inicio),
      periodo_fim = coalesce(v_fim, periodo_fim),
      obs = case when _dados ? 'obs' then _dados->>'obs' else obs end,
      dias_uteis = case when _dados ? 'dias_uteis' then v_du else dias_uteis end,
      rateio_manual = case when _dados ? 'rateio_manual' then v_rm else rateio_manual end
     where id = v_id;
  end if;
  return v_id;
end
$$;

-- Fecha a medição: grava o retrato (itens, resumo e total). O resumo leva o que a conta devolve além dos itens (na
-- disponibilidade: grupos, materiais, rateios e dias). total = o valor do período do contrato.
create or replace function public.medicao_fechar(_medicao_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  m record;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_num integer;
  v_mi date;
  v_mf date;
  v_calc jsonb;
  v_res jsonb;
begin
  select id, obra_id, contrato_id, numero, periodo_inicio, periodo_fim, situacao into m
    from public.obra_medicao where id = _medicao_id;
  if m.id is null or not public.chamada_autorizada(m.obra_id, 'orcamento') then
    raise exception 'Medição não encontrada ou sem permissão para fechar' using errcode = '42501';
  end if;
  if m.situacao = 'aberta' then
    if m.periodo_fim > v_hoje then
      raise exception 'A medição nº % vai até %: feche-a a partir desse dia', m.numero, to_char(m.periodo_fim, 'DD/MM/YYYY');
    end if;
    select x.numero, x.periodo_inicio, x.periodo_fim into v_num, v_mi, v_mf
      from public.obra_medicao x
     where x.contrato_id = m.contrato_id and x.situacao = 'aberta' and x.id <> m.id and x.periodo_inicio < m.periodo_inicio
     order by x.periodo_inicio
     limit 1;
    if v_num is not null then
      raise exception 'Feche antes a medição nº % (% a %), que vem antes desta', v_num, to_char(v_mi, 'DD/MM/YYYY'),
        to_char(v_mf, 'DD/MM/YYYY');
    end if;
    v_calc := public.fn_medicao_calcular(m.contrato_id, m.periodo_inicio, m.periodo_fim);
    perform set_config('infrawork.medicao_op', 'fechar', true);
    update public.obra_medicao set
      situacao = 'fechada',
      fechada_em = now(),
      fechada_por = auth.uid(),
      itens = v_calc->'itens',
      resumo = (v_calc - 'itens' - 'medicoes' - 'obra_id')
               || jsonb_build_object('fechada_por_nome', (select nome from public.profiles where id = auth.uid())),
      total = (v_calc #>> '{totais,valor_periodo}')::numeric,
      alterada_em = null,
      alteracoes = '[]'::jsonb
     where id = m.id;
    perform set_config('infrawork.medicao_op', '', true);
  end if;
  select to_jsonb(v) into v_res from public.vw_obra_medicao v where v.id = m.id;
  return v_res;
end
$$;

-- ── 8. Gravação ──────────────────────────────────────────────────────────────────────────────────────────────
-- Número em texto ("1.234,56", "1234.56" ou número) → numeric.
create function public.fn_numero_texto(_v jsonb) returns numeric
language plpgsql immutable
set search_path to 'public'
as $$
declare
  t text;
begin
  if _v is null or jsonb_typeof(_v) = 'null' then return null; end if;
  if jsonb_typeof(_v) = 'number' then return (_v #>> '{}')::numeric; end if;
  t := btrim(_v #>> '{}');
  if t = '' then return null; end if;
  if t ~ ',' then t := replace(replace(t, '.', ''), ',', '.'); end if;
  return t::numeric;
end
$$;
revoke execute on function public.fn_numero_texto(jsonb) from public, anon, authenticated;

-- Grupos e itens da medição em lote. _dados: { grupos: [{ id?, nome, extra?, codigo?, etapa_id?, equipe_id?,
-- apropriacao?, ordem?, ativo?, remover?, itens?: [{ id?, codigo?, descricao, unidade, modo?, mobilizada?,
-- preco_unitario, quantidade_contratada?, receita_id?, acumulado_inicial?, ordem?, ativo?, remover? }] }] }. Sem id, o
-- grupo é achado pelo nome (e extra) e o item pelo código no contrato (o extra, pela descrição no grupo); com id, só o
-- que vem muda. Erro desfaz tudo e diz onde ("Grupo 2, item 3: …"). Devolve { grupos, itens }.
create function public.contrato_medicao_itens_salvar(_contrato_id uuid, _dados jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  g jsonb;
  it jsonb;
  ng bigint;
  ni bigint;
  v_gid uuid;
  v_iid uuid;
  v_extra boolean;
  v_nome text;
  v_cod text;
  v_desc text;
  v_msg text;
  v_code text;
  v_onde text;
  v_ng integer := 0;
  v_ni integer := 0;
begin
  select id, obra_id, numero into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar os itens da medição' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados->'grupos') is distinct from 'array' then
    raise exception 'Mande { grupos: [{ nome, extra?, itens: [...] }] }';
  end if;
  perform pg_advisory_xact_lock(hashtext('contrato_medicao:' || c.id::text));
  for g, ng in select e.v, e.ord from jsonb_array_elements(_dados->'grupos') with ordinality as e(v, ord) loop
    v_onde := format('Grupo %s', ng);
    begin
      if jsonb_typeof(g) <> 'object' then raise exception 'cada grupo é um objeto'; end if;
      v_gid := nullif(g->>'id', '')::uuid;
      v_extra := coalesce((g->>'extra')::boolean, false);
      v_nome := nullif(btrim(g->>'nome'), '');
      if v_gid is null and v_nome is not null then
        select id into v_gid from public.contrato_medicao_grupo
         where contrato_id = c.id and extra = v_extra and lower(nome) = lower(v_nome);
      end if;
      if coalesce((g->>'remover')::boolean, false) then
        if v_gid is null then raise exception 'grupo não encontrado para remover'; end if;
        delete from public.contrato_medicao_grupo where id = v_gid and contrato_id = c.id;
        continue;
      end if;
      if v_gid is null then
        if v_nome is null then raise exception 'informe o nome do grupo'; end if;
        insert into public.contrato_medicao_grupo (obra_id, contrato_id, nome, extra, codigo, etapa_id, equipe_id, apropriacao, ordem, ativo)
        values (c.obra_id, c.id, v_nome, v_extra, g->>'codigo', nullif(g->>'etapa_id', '')::uuid, nullif(g->>'equipe_id', '')::uuid,
                g->>'apropriacao', coalesce((g->>'ordem')::integer, ng::integer * 10), coalesce((g->>'ativo')::boolean, true))
        returning id into v_gid;
      else
        update public.contrato_medicao_grupo set
          nome = coalesce(v_nome, nome),
          extra = case when g ? 'extra' then v_extra else extra end,
          codigo = case when g ? 'codigo' then g->>'codigo' else codigo end,
          etapa_id = case when g ? 'etapa_id' then nullif(g->>'etapa_id', '')::uuid else etapa_id end,
          equipe_id = case when g ? 'equipe_id' then nullif(g->>'equipe_id', '')::uuid else equipe_id end,
          apropriacao = case when g ? 'apropriacao' then g->>'apropriacao' else apropriacao end,
          ordem = coalesce((g->>'ordem')::integer, ordem),
          ativo = coalesce((g->>'ativo')::boolean, ativo)
         where id = v_gid and contrato_id = c.id;
        if not found then raise exception 'grupo não encontrado neste contrato'; end if;
      end if;
      v_ng := v_ng + 1;
      select extra into v_extra from public.contrato_medicao_grupo where id = v_gid;

      for it, ni in select e.v, e.ord from jsonb_array_elements(coalesce(g->'itens', '[]'::jsonb)) with ordinality as e(v, ord) loop
        v_onde := format('Grupo %s, item %s', ng, ni);
        if jsonb_typeof(it) <> 'object' then raise exception 'cada item é um objeto'; end if;
        v_iid := nullif(it->>'id', '')::uuid;
        v_cod := nullif(btrim(it->>'codigo'), '');
        v_desc := nullif(btrim(it->>'descricao'), '');
        if v_iid is null and v_cod is not null then
          select id into v_iid from public.contrato_medicao_item where contrato_id = c.id and codigo = v_cod;
        end if;
        if v_iid is null and v_cod is null and v_desc is not null then
          select id into v_iid from public.contrato_medicao_item
           where grupo_id = v_gid and codigo is null and lower(descricao) = lower(v_desc)
           order by ordem limit 1;
        end if;
        if coalesce((it->>'remover')::boolean, false) then
          if v_iid is null then raise exception 'item não encontrado para remover'; end if;
          delete from public.contrato_medicao_item where id = v_iid and contrato_id = c.id;
          continue;
        end if;
        if v_iid is null then
          if v_desc is null then raise exception 'informe a descrição do item'; end if;
          if nullif(btrim(it->>'unidade'), '') is null then raise exception 'informe a unidade do item "%"', v_desc; end if;
          if public.fn_numero_texto(it->'preco_unitario') is null then raise exception 'informe o preço do item "%"', v_desc; end if;
          insert into public.contrato_medicao_item (obra_id, contrato_id, grupo_id, receita_id, codigo, descricao, unidade, modo,
                                                     mobilizada, preco_unitario, quantidade_contratada, acumulado_inicial, ordem, ativo)
          values (c.obra_id, c.id, v_gid, nullif(it->>'receita_id', '')::uuid, v_cod, v_desc, it->>'unidade',
                  coalesce(nullif(it->>'modo', ''), 'disponibilidade'),
                  coalesce(public.fn_numero_texto(it->'mobilizada'), 1),
                  public.fn_numero_texto(it->'preco_unitario'),
                  case when v_extra then null else public.fn_numero_texto(it->'quantidade_contratada') end,
                  coalesce(public.fn_numero_texto(it->'acumulado_inicial'), 0),
                  coalesce((it->>'ordem')::integer, ni::integer * 10), coalesce((it->>'ativo')::boolean, true));
        else
          update public.contrato_medicao_item set
            grupo_id = v_gid,
            receita_id = case when it ? 'receita_id' then nullif(it->>'receita_id', '')::uuid else receita_id end,
            codigo = case when it ? 'codigo' then v_cod else codigo end,
            descricao = coalesce(v_desc, descricao),
            unidade = coalesce(nullif(btrim(it->>'unidade'), ''), unidade),
            modo = coalesce(nullif(it->>'modo', ''), modo),
            mobilizada = coalesce(public.fn_numero_texto(it->'mobilizada'), mobilizada),
            preco_unitario = coalesce(public.fn_numero_texto(it->'preco_unitario'), preco_unitario),
            quantidade_contratada = case when it ? 'quantidade_contratada' then public.fn_numero_texto(it->'quantidade_contratada')
                                         else quantidade_contratada end,
            acumulado_inicial = coalesce(public.fn_numero_texto(it->'acumulado_inicial'), acumulado_inicial),
            ordem = coalesce((it->>'ordem')::integer, ordem),
            ativo = coalesce((it->>'ativo')::boolean, ativo)
           where id = v_iid and contrato_id = c.id;
          if not found then raise exception 'item não encontrado neste contrato'; end if;
        end if;
        v_ni := v_ni + 1;
      end loop;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('%s: %s', v_onde, v_msg), errcode = v_code;
    end;
  end loop;
  return jsonb_build_object('grupos', v_ng, 'itens', v_ni);
end
$$;

-- Presença em lote. _linhas: [{ item_id, dia (AAAA-MM-DD ou DD/MM/AAAA), quantidade, peso? }]. Quantidade 0 (ou
-- vazia) sem peso apaga o dia. Devolve { gravados, apagados }.
create function public.contrato_presenca_salvar(_contrato_id uuid, _linhas jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  l jsonb;
  n bigint;
  v_item uuid;
  v_dia date;
  v_q numeric;
  v_p numeric;
  v_g integer := 0;
  v_a integer := 0;
  v_msg text;
  v_code text;
begin
  select id, obra_id into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar a presença' using errcode = '42501';
  end if;
  if jsonb_typeof(_linhas) is distinct from 'array' then
    raise exception '_linhas deve ser a lista [{ item_id, dia, quantidade, peso? }]';
  end if;
  if jsonb_array_length(_linhas) > 20000 then raise exception 'Até 20.000 dias por vez'; end if;
  for l, n in select e.v, e.ord from jsonb_array_elements(_linhas) with ordinality as e(v, ord) loop
    begin
      v_item := nullif(l->>'item_id', '')::uuid;
      if v_item is null or not exists (select 1 from public.contrato_medicao_item where id = v_item and contrato_id = c.id) then
        raise exception 'item não encontrado neste contrato';
      end if;
      v_dia := public.fn_data_texto(l->>'dia', 'dia');
      if v_dia is null then raise exception 'informe o dia'; end if;
      v_q := coalesce(public.fn_numero_texto(l->'quantidade'), 0);
      v_p := public.fn_numero_texto(l->'peso');
      if v_q < 0 then raise exception 'a quantidade não pode ser negativa'; end if;
      if v_p is not null and v_p <= 0 then raise exception 'o peso deve ser maior que zero'; end if;
      if v_q = 0 and v_p is null then
        delete from public.contrato_presenca where item_id = v_item and dia = v_dia;
        if found then v_a := v_a + 1; end if;
      else
        insert into public.contrato_presenca (item_id, dia, quantidade, peso, obra_id, contrato_id)
        values (v_item, v_dia, v_q, v_p, c.obra_id, c.id)
        on conflict (item_id, dia) do update set quantidade = excluded.quantidade, peso = excluded.peso
          where (contrato_presenca.quantidade, contrato_presenca.peso) is distinct from (excluded.quantidade, excluded.peso);
        v_g := v_g + 1;
      end if;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('Linha %s: %s', n, v_msg), errcode = v_code;
    end;
  end loop;
  return jsonb_build_object('gravados', v_g, 'apagados', v_a);
end
$$;

-- Preenche a presença com a equipe completa (a quantidade mobilizada) nos dias úteis do período, nos itens ativos
-- por disponibilidade (_itens: só esses). Sem _sobrescrever, o dia já preenchido fica. Devolve { gravados }.
create function public.contrato_presenca_preencher(_contrato_id uuid, _de date, _ate date, _itens uuid[] default null,
                                                   _sobrescrever boolean default false) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  v_n integer;
begin
  select id, obra_id into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar a presença' using errcode = '42501';
  end if;
  if _de is null or _ate is null or _ate < _de then raise exception 'Informe o período (de e até)'; end if;
  if _ate - _de > 62 then raise exception 'Preencha até dois meses por vez'; end if;
  insert into public.contrato_presenca (item_id, dia, quantidade, peso, obra_id, contrato_id)
  select i.id, d.dia, i.mobilizada, null, c.obra_id, c.id
    from public.contrato_medicao_item i
    cross join public.fn_contrato_dias(c.id, _de, _ate) d
   where i.contrato_id = c.id and i.ativo and i.modo = 'disponibilidade' and d.tipo = 'util'
     and (_itens is null or i.id = any(_itens))
  on conflict (item_id, dia) do update set quantidade = excluded.quantidade, peso = null
    where _sobrescrever and (contrato_presenca.quantidade, contrato_presenca.peso) is distinct from (excluded.quantidade, null::numeric);
  get diagnostics v_n = row_count;
  return jsonb_build_object('gravados', v_n);
end
$$;

-- Materiais em lote. _itens: [{ id?, data, descricao, unidade?, quantidade, custo_unitario, documento?,
-- fornecedor?, obs?, remover? }]. Devolve { gravados, removidos }.
create function public.contrato_material_salvar(_contrato_id uuid, _itens jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  it jsonb;
  n bigint;
  v_id uuid;
  v_g integer := 0;
  v_r integer := 0;
  v_msg text;
  v_code text;
begin
  select id, obra_id into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar os materiais' using errcode = '42501';
  end if;
  if jsonb_typeof(_itens) is distinct from 'array' then
    raise exception '_itens deve ser a lista [{ data, descricao, quantidade, custo_unitario, ... }]';
  end if;
  for it, n in select e.v, e.ord from jsonb_array_elements(_itens) with ordinality as e(v, ord) loop
    begin
      v_id := nullif(it->>'id', '')::uuid;
      if coalesce((it->>'remover')::boolean, false) then
        delete from public.contrato_material where id = v_id and contrato_id = c.id;
        if not found then raise exception 'material não encontrado neste contrato'; end if;
        v_r := v_r + 1;
        continue;
      end if;
      if v_id is null then
        insert into public.contrato_material (obra_id, contrato_id, data, descricao, unidade, quantidade, custo_unitario,
                                              documento, fornecedor, obs)
        values (c.obra_id, c.id, public.fn_data_texto(it->>'data', 'data'), it->>'descricao', it->>'unidade',
                public.fn_numero_texto(it->'quantidade'), public.fn_numero_texto(it->'custo_unitario'),
                it->>'documento', it->>'fornecedor', it->>'obs');
      else
        update public.contrato_material set
          data = coalesce(public.fn_data_texto(it->>'data', 'data'), data),
          descricao = coalesce(nullif(btrim(it->>'descricao'), ''), descricao),
          unidade = case when it ? 'unidade' then it->>'unidade' else unidade end,
          quantidade = coalesce(public.fn_numero_texto(it->'quantidade'), quantidade),
          custo_unitario = coalesce(public.fn_numero_texto(it->'custo_unitario'), custo_unitario),
          documento = case when it ? 'documento' then it->>'documento' else documento end,
          fornecedor = case when it ? 'fornecedor' then it->>'fornecedor' else fornecedor end,
          obs = case when it ? 'obs' then it->>'obs' else obs end
         where id = v_id and contrato_id = c.id;
        if not found then raise exception 'material não encontrado neste contrato'; end if;
      end if;
      v_g := v_g + 1;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('Material %s: %s', n, v_msg), errcode = v_code;
    end;
  end loop;
  return jsonb_build_object('gravados', v_g, 'removidos', v_r);
end
$$;

-- O rateio por município do contrato (troca o que havia). _dados: { modo?: percentual | producao, linhas: [{
-- municipio, rodovia?, centro_custo?, percentual?, trecho_id?, km_inicial?, km_final? }] }. Devolve as linhas.
create function public.contrato_rateio_salvar(_contrato_id uuid, _dados jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  l jsonb;
  n bigint;
  v_msg text;
  v_code text;
begin
  select id, obra_id into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar o rateio' using errcode = '42501';
  end if;
  if _dados ? 'modo' then
    update public.obra_contrato set rateio_municipio = _dados->>'modo' where id = c.id;
  end if;
  if _dados ? 'linhas' then
    if jsonb_typeof(_dados->'linhas') <> 'array' then raise exception 'linhas deve ser uma lista'; end if;
    delete from public.obra_contrato_rateio where contrato_id = c.id;
    for l, n in select e.v, e.ord from jsonb_array_elements(_dados->'linhas') with ordinality as e(v, ord) loop
      begin
        insert into public.obra_contrato_rateio (obra_id, contrato_id, municipio, rodovia, centro_custo, percentual,
                                                 trecho_id, km_inicial, km_final, ordem)
        values (c.obra_id, c.id, l->>'municipio', l->>'rodovia', l->>'centro_custo', public.fn_numero_texto(l->'percentual'),
                nullif(l->>'trecho_id', '')::uuid, public.fn_numero_texto(l->'km_inicial'), public.fn_numero_texto(l->'km_final'),
                n::integer * 10);
      exception when others then
        get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
        raise exception using message = format('Linha %s: %s', n, v_msg), errcode = v_code;
      end;
    end loop;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.ordem) from public.obra_contrato_rateio r where r.contrato_id = c.id),
                  '[]'::jsonb);
end
$$;

-- O boletim do cliente inteiro (a planilha lida pelo web ou pelo MCP). _dados: {
--   contrato?: { nome?, vigencia_inicio?, vigencia_fim?, bdi_materiais? },
--   orcamento?: true (padrão) — a planilha do contrato entra no orçamento: uma etapa do contrato, uma por grupo e a
--     receita de cada item (preço com 2 casas); o que já existe pelo código só é ligado (mudança é por aditivo),
--   grupos: [{ codigo?, nome, extra?, apropriacao?, itens: [{ codigo?, descricao, unidade, quantidade_contratada?,
--     preco_unitario, mobilizada?, modo?, acumulado_inicial?, presenca?: [{ dia, quantidade, peso? }] }] }],
--   periodo?: { inicio, fim, numero?, dias_uteis? } — a medição do período (criada se não existir; numero só vale
--     na primeira do contrato), com a presença e os materiais do período trocados pelos do boletim,
--   materiais?: [{ data, descricao, unidade?, quantidade, custo_unitario, documento?, fornecedor? }],
--   rateio_municipios?: [{ municipio, rodovia?, centro_custo?, percentual }] — o rateio informado da medição }.
-- Contrato por produção passa a ser por disponibilidade (sem medição fechada). Devolve { etapa_id, medicao_id,
-- grupos, itens, presencas, materiais, receitas_criadas }.
create function public.contrato_bm_importar(_contrato_id uuid, _dados jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  v_etapa uuid;
  v_raiz text;
  v_ord integer;
  g jsonb;
  it jsonb;
  p jsonb;
  ng bigint;
  ni bigint;
  v_gid uuid;
  v_get uuid;
  v_iid uuid;
  v_rec uuid;
  v_extra boolean;
  v_gcod text;
  v_icod text;
  v_ocod text;
  v_ini date;
  v_fim date;
  v_num integer;
  v_du numeric;
  v_med uuid;
  v_ocup text;
  v_ng integer := 0;
  v_ni integer := 0;
  v_np integer := 0;
  v_nm integer := 0;
  v_nr integer := 0;
  v_orc boolean := coalesce((_dados->>'orcamento')::boolean, true);
  v_msg text;
  v_code text;
  v_onde text := 'Contrato';
  v_occ integer;
begin
  select * into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para importar o boletim' using errcode = '42501';
  end if;
  if jsonb_typeof(_dados->'grupos') is distinct from 'array' or jsonb_array_length(_dados->'grupos') = 0 then
    raise exception 'O boletim não tem grupos com itens';
  end if;
  perform pg_advisory_xact_lock(hashtext('contrato_medicao:' || c.id::text));

  v_ini := public.fn_data_texto(_dados #>> '{periodo,inicio}', 'periodo.inicio');
  v_fim := public.fn_data_texto(_dados #>> '{periodo,fim}', 'periodo.fim');
  if (v_ini is null) <> (v_fim is null) or v_fim < v_ini then raise exception 'Informe o período inteiro (início e fim)'; end if;
  if v_ini is not null then
    v_ocup := (select format('a medição nº %s (%s a %s) está fechada', m.numero, to_char(m.periodo_inicio, 'DD/MM/YYYY'),
                             to_char(m.periodo_fim, 'DD/MM/YYYY'))
                 from public.obra_medicao m
                where m.contrato_id = c.id and m.situacao = 'fechada' and m.periodo_inicio <= v_fim and m.periodo_fim >= v_ini
                limit 1);
    if v_ocup is not null then raise exception 'O período do boletim cruza o de uma medição fechada: %', v_ocup; end if;
  end if;

  -- o contrato
  if c.forma_medicao <> 'disponibilidade' then
    update public.obra_contrato set forma_medicao = 'disponibilidade' where id = c.id;
  end if;
  update public.obra_contrato set
    nome = coalesce(nullif(btrim(_dados #>> '{contrato,nome}'), ''), nome),
    vigencia_inicio = coalesce(public.fn_data_texto(_dados #>> '{contrato,vigencia_inicio}', 'vigencia_inicio'), vigencia_inicio),
    vigencia_fim = coalesce(public.fn_data_texto(_dados #>> '{contrato,vigencia_fim}', 'vigencia_fim'), vigencia_fim),
    bdi_materiais = coalesce(public.fn_numero_texto(_dados #> '{contrato,bdi_materiais}'), bdi_materiais)
   where id = c.id;
  select * into c from public.obra_contrato where id = c.id;

  -- a etapa do contrato no orçamento
  if v_orc then
    v_etapa := c.etapa_id;
    if v_etapa is null then
      select coalesce(max(codigo::integer), 0) + 1 into v_raiz
        from public.item_orcamentario where obra_id = c.obra_id and parent_id is null and codigo ~ '^[0-9]+$';
      select coalesce(max(ordem), 0) + 10 into v_ord from public.item_orcamentario where obra_id = c.obra_id and parent_id is null;
      insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo, ordem)
      values (c.obra_id, null, v_raiz, left('Contrato ' || c.numero || coalesce(' – ' || c.nome, ''), 500), 'etapa', v_ord)
      returning id into v_etapa;
      update public.obra_contrato set etapa_id = v_etapa where id = c.id;
    end if;
    select codigo into v_raiz from public.item_orcamentario where id = v_etapa;
  end if;

  for g, ng in select e.v, e.ord from jsonb_array_elements(_dados->'grupos') with ordinality as e(v, ord) loop
    v_onde := format('Grupo %s', ng);
    begin
      v_extra := coalesce((g->>'extra')::boolean, false);
      if nullif(btrim(g->>'nome'), '') is null then raise exception 'o grupo não tem nome'; end if;
      v_gcod := coalesce(nullif(btrim(g->>'codigo'), ''), ng::text);
      v_get := null;
      if v_orc and not v_extra then
        if v_gcod !~ '^[0-9]+$' then raise exception 'o número do grupo deve ser inteiro (veio "%")', v_gcod; end if;
        select id into v_get from public.item_orcamentario where obra_id = c.obra_id and codigo = v_raiz || '.' || v_gcod;
        if v_get is null then
          insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo, ordem)
          values (c.obra_id, v_etapa, v_raiz || '.' || v_gcod, left(btrim(g->>'nome'), 500), 'etapa', v_gcod::integer * 10)
          returning id into v_get;
        end if;
      end if;
      select id into v_gid from public.contrato_medicao_grupo
       where contrato_id = c.id and extra = v_extra and lower(nome) = lower(btrim(g->>'nome'));
      if v_gid is null then
        insert into public.contrato_medicao_grupo (obra_id, contrato_id, nome, extra, codigo, etapa_id, apropriacao, ordem)
        values (c.obra_id, c.id, btrim(g->>'nome'), v_extra, case when v_extra then null else v_gcod end, v_get,
                g->>'apropriacao', ng::integer * 10)
        returning id into v_gid;
      else
        update public.contrato_medicao_grupo set
          codigo = case when v_extra then codigo else v_gcod end,
          etapa_id = coalesce(v_get, etapa_id),
          apropriacao = coalesce(nullif(btrim(g->>'apropriacao'), ''), apropriacao),
          ordem = ng::integer * 10, ativo = true
         where id = v_gid;
      end if;
      v_ng := v_ng + 1;

      for it, ni in select e.v, e.ord from jsonb_array_elements(coalesce(g->'itens', '[]'::jsonb)) with ordinality as e(v, ord) loop
        v_onde := format('Grupo %s, item %s', ng, ni);
        if nullif(btrim(it->>'descricao'), '') is null then raise exception 'o item não tem descrição'; end if;
        if nullif(btrim(it->>'unidade'), '') is null then raise exception 'o item "%" não tem unidade', it->>'descricao'; end if;
        if coalesce(public.fn_numero_texto(it->'preco_unitario'), 0) <= 0 then
          raise exception 'o item "%" não tem preço', it->>'descricao';
        end if;
        v_icod := case when v_extra then null else nullif(btrim(it->>'codigo'), '') end;
        if not v_extra and v_icod is null then raise exception 'o item "%" não tem número', it->>'descricao'; end if;
        v_rec := null;
        if v_orc and not v_extra then
          if v_icod !~ '^[0-9]+(\.[0-9]+)*$' then raise exception 'número do item inválido: "%"', v_icod; end if;
          v_ocod := v_raiz || '.' || v_icod;
          select id into v_rec from public.item_orcamentario where obra_id = c.obra_id and codigo = v_ocod;
          if v_rec is null then
            if coalesce(public.fn_numero_texto(it->'quantidade_contratada'), 0) <= 0 then
              raise exception 'o item "%" não tem a quantidade do contrato', it->>'descricao';
            end if;
            insert into public.item_orcamentario (obra_id, parent_id, codigo, descricao, tipo, unidade, quantidade,
                                                  venda_unitaria, ordem)
            values (c.obra_id, v_get, v_ocod, left(btrim(it->>'descricao'), 500), 'receita', btrim(it->>'unidade'),
                    public.fn_numero_texto(it->'quantidade_contratada'),
                    round(public.fn_numero_texto(it->'preco_unitario'), 2), ni::integer * 10)
            returning id into v_rec;
            v_nr := v_nr + 1;
          elsif not exists (select 1 from public.item_orcamentario where id = v_rec and tipo = 'receita') then
            raise exception 'o código % do orçamento já existe e não é uma receita', v_ocod;
          end if;
        end if;
        -- o item: pelo código (contrato) ou pela descrição na mesma ordem de ocorrência (extra)
        v_iid := null;
        if v_icod is not null then
          select id into v_iid from public.contrato_medicao_item where contrato_id = c.id and codigo = v_icod;
        else
          select count(*) into v_occ
            from jsonb_array_elements(g->'itens') with ordinality as e(v, ord)
           where e.ord < ni and lower(btrim(e.v->>'descricao')) = lower(btrim(it->>'descricao'));
          select id into v_iid from public.contrato_medicao_item
           where grupo_id = v_gid and codigo is null and lower(descricao) = lower(btrim(it->>'descricao'))
           order by ordem, created_at offset v_occ limit 1;
        end if;
        if v_iid is null then
          insert into public.contrato_medicao_item (obra_id, contrato_id, grupo_id, receita_id, codigo, descricao, unidade, modo,
                                                     mobilizada, preco_unitario, quantidade_contratada, acumulado_inicial, ordem)
          values (c.obra_id, c.id, v_gid, v_rec, v_icod, btrim(it->>'descricao'), btrim(it->>'unidade'),
                  coalesce(nullif(it->>'modo', ''), 'disponibilidade'), coalesce(public.fn_numero_texto(it->'mobilizada'), 1),
                  public.fn_numero_texto(it->'preco_unitario'),
                  case when v_extra then null else public.fn_numero_texto(it->'quantidade_contratada') end,
                  coalesce(public.fn_numero_texto(it->'acumulado_inicial'), 0), ni::integer * 10)
          returning id into v_iid;
        else
          update public.contrato_medicao_item set
            grupo_id = v_gid, receita_id = coalesce(v_rec, receita_id), descricao = btrim(it->>'descricao'),
            unidade = btrim(it->>'unidade'), modo = coalesce(nullif(it->>'modo', ''), modo),
            mobilizada = coalesce(public.fn_numero_texto(it->'mobilizada'), mobilizada),
            preco_unitario = public.fn_numero_texto(it->'preco_unitario'),
            quantidade_contratada = case when v_extra then null
                                         else coalesce(public.fn_numero_texto(it->'quantidade_contratada'), quantidade_contratada) end,
            acumulado_inicial = coalesce(public.fn_numero_texto(it->'acumulado_inicial'), acumulado_inicial),
            ordem = ni::integer * 10, ativo = true
           where id = v_iid;
        end if;
        v_ni := v_ni + 1;

        if v_ini is not null then
          delete from public.contrato_presenca where item_id = v_iid and dia between v_ini and v_fim;
          for p in select e from jsonb_array_elements(coalesce(it->'presenca', '[]'::jsonb)) e loop
            if public.fn_data_texto(p->>'dia', 'dia') not between v_ini and v_fim then
              raise exception 'a presença de % está fora do período do boletim', p->>'dia';
            end if;
            if coalesce(public.fn_numero_texto(p->'quantidade'), 0) > 0 or public.fn_numero_texto(p->'peso') is not null then
              insert into public.contrato_presenca (item_id, dia, quantidade, peso, obra_id, contrato_id)
              values (v_iid, public.fn_data_texto(p->>'dia', 'dia'), coalesce(public.fn_numero_texto(p->'quantidade'), 0),
                      public.fn_numero_texto(p->'peso'), c.obra_id, c.id);
              v_np := v_np + 1;
            end if;
          end loop;
        end if;
      end loop;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('%s: %s', v_onde, v_msg), errcode = v_code;
    end;
  end loop;

  -- o peso igual ao do dia no calendário (sábado, domingo, feriado ou dia útil) não fica escrito na presença
  if v_ini is not null then
    update public.contrato_presenca p set peso = null
      from public.fn_contrato_dias(c.id, v_ini, v_fim) d
     where p.contrato_id = c.id and p.dia = d.dia and p.peso is not null and p.peso = d.peso;
  end if;

  -- a medição do período, os materiais e o rateio informado
  if v_ini is not null then
    v_onde := 'Medição';
    begin
      select id into v_med from public.obra_medicao where contrato_id = c.id and periodo_inicio = v_ini and periodo_fim = v_fim;
      v_num := nullif(_dados #>> '{periodo,numero}', '')::integer;
      if v_med is null and v_num is not null and not exists (select 1 from public.obra_medicao where contrato_id = c.id) then
        update public.obra_contrato set medicao_numero_inicial = v_num where id = c.id;
      end if;
      v_du := public.fn_numero_texto(_dados #> '{periodo,dias_uteis}');
      if v_du is not null
         and v_du = (select count(*) from public.fn_contrato_dias(c.id, v_ini, v_fim) d where d.tipo = 'util') then
        v_du := null;
      end if;
      if v_med is null then
        insert into public.obra_medicao (obra_id, contrato_id, numero, periodo_inicio, periodo_fim, dias_uteis, rateio_manual)
        values (c.obra_id, c.id, 0, v_ini, v_fim, v_du,
                case when jsonb_typeof(_dados->'rateio_municipios') = 'array' and jsonb_array_length(_dados->'rateio_municipios') > 0
                     then _dados->'rateio_municipios' end)
        returning id into v_med;
      else
        update public.obra_medicao set dias_uteis = v_du,
          rateio_manual = case when jsonb_typeof(_dados->'rateio_municipios') = 'array' and jsonb_array_length(_dados->'rateio_municipios') > 0
                               then _dados->'rateio_municipios' else rateio_manual end
         where id = v_med;
      end if;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('%s: %s', v_onde, v_msg), errcode = v_code;
    end;

    if jsonb_typeof(_dados->'materiais') = 'array' then
      delete from public.contrato_material where contrato_id = c.id and data between v_ini and v_fim;
      for it, ni in select e.v, e.ord from jsonb_array_elements(_dados->'materiais') with ordinality as e(v, ord) loop
        begin
          insert into public.contrato_material (obra_id, contrato_id, data, descricao, unidade, quantidade, custo_unitario,
                                                documento, fornecedor, obs)
          values (c.obra_id, c.id, coalesce(public.fn_data_texto(it->>'data', 'data'), v_ini), it->>'descricao', it->>'unidade',
                  public.fn_numero_texto(it->'quantidade'), public.fn_numero_texto(it->'custo_unitario'),
                  it->>'documento', it->>'fornecedor', it->>'obs');
          v_nm := v_nm + 1;
        exception when others then
          get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
          raise exception using message = format('Material %s: %s', ni, v_msg), errcode = v_code;
        end;
      end loop;
    end if;
  end if;

  return jsonb_build_object('etapa_id', v_etapa, 'medicao_id', v_med, 'grupos', v_ng, 'itens', v_ni, 'presencas', v_np,
                            'materiais', v_nm, 'receitas_criadas', v_nr);
end
$$;

-- ── 9. Leitura ───────────────────────────────────────────────────────────────────────────────────────────────
-- Por contrato medido por disponibilidade: o valor contratado e o medido (saldo inicial + medições fechadas), a
-- vigência e as medições abertas vencidas. O Início lê para a carteira.
create view public.vw_contrato_resumo with (security_invoker = 'true') as
 select c.id as contrato_id,
    c.obra_id,
    c.numero,
    c.nome,
    c.forma_medicao,
    c.vigencia_inicio,
    c.vigencia_fim,
    c.ativo,
    coalesce(v.valor_contratado, 0) as valor_contratado,
    coalesce(v.valor_inicial, 0) as valor_inicial,
    coalesce(f.valor_fechado, 0) as valor_medido_fechado,
    round(coalesce(v.valor_inicial, 0) + coalesce(f.valor_fechado, 0), 2) as valor_medido,
    coalesce(f.medicoes_fechadas, 0) as medicoes_fechadas,
    f.ultima_fechada_fim,
    coalesce(a.abertas_vencidas, 0) as abertas_vencidas,
    a.primeira_aberta_vencida_fim
   from public.obra_contrato c
   left join lateral (
     select round(sum(coalesce(r.quantidade, i.quantidade_contratada) * i.preco_unitario) filter (where not g.extra), 2) as valor_contratado,
            sum(i.acumulado_inicial * i.preco_unitario) filter (where not g.extra) as valor_inicial
       from public.contrato_medicao_item i
       join public.contrato_medicao_grupo g on g.id = i.grupo_id
       left join public.item_orcamentario r on r.id = i.receita_id
      where i.contrato_id = c.id) v on true
   left join lateral (
     select sum(m.total) as valor_fechado, count(*) as medicoes_fechadas, max(m.periodo_fim) as ultima_fechada_fim
       from public.obra_medicao m where m.contrato_id = c.id and m.situacao = 'fechada') f on true
   left join lateral (
     select count(*) as abertas_vencidas, min(m.periodo_fim) as primeira_aberta_vencida_fim
       from public.obra_medicao m
      where m.contrato_id = c.id and m.situacao = 'aberta' and m.periodo_fim < (now() at time zone 'America/Sao_Paulo')::date) a on true
  where c.forma_medicao = 'disponibilidade';

-- O painel dos contratos por disponibilidade da obra (para a data _ate, padrão hoje). Por contrato: os valores, o
-- prazo, o ritmo, a série das medições, a prévia do período aberto (a medição aberta mais antiga; sem ela, o mês da
-- data) com grupos, extras e materiais, a produção do período por frente e serviço e por grupo (a equipe ligada) e
-- os alertas. Na obra: as demandas abertas, vencidas e atendidas no mês. Quem vê a obra (o cliente não).
create function public.conserva_painel(_obra_id uuid, _ate date default null) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_hoje date := coalesce(_ate, (now() at time zone 'America/Sao_Paulo')::date);
  c record;
  r record;
  ab record;
  v_de date;
  v_fim date;
  v_calc jsonb;
  v_serie jsonb;
  v_prod jsonb;
  v_prod_grupo jsonb;
  v_alertas jsonb;
  v_res jsonb := '[]'::jsonb;
  v_meses_dec numeric;
  v_media numeric;
  v_saldo numeric;
  v_meses_rest numeric;
  v_prazo numeric;
  v_dem jsonb;
  v_ini_mes date := date_trunc('month', v_hoje)::date;
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso ao painel desta obra' using errcode = '42501';
  end if;

  for c in select * from public.obra_contrato where obra_id = _obra_id and forma_medicao = 'disponibilidade'
            order by ativo desc, ordem, numero loop
    select * into r from public.vw_contrato_resumo where contrato_id = c.id;
    -- o período da prévia
    select m.id, m.numero, m.periodo_inicio, m.periodo_fim into ab
      from public.obra_medicao m where m.contrato_id = c.id and m.situacao = 'aberta'
     order by m.periodo_inicio limit 1;
    if ab.id is not null then
      v_de := ab.periodo_inicio; v_fim := ab.periodo_fim;
    else
      v_de := greatest(v_ini_mes, coalesce(r.ultima_fechada_fim + 1, v_ini_mes));
      v_fim := (date_trunc('month', v_de) + interval '1 month - 1 day')::date;
    end if;
    v_calc := public.fn_medicao_disponibilidade(c.id, v_de, v_fim);

    -- a série: o saldo inicial e as medições fechadas, e a prévia
    select coalesce(jsonb_agg(s.j order by s.fim nulls first), '[]'::jsonb) into v_serie
      from (
        select null::date as fim, jsonb_build_object('rotulo', 'Antes do sistema', 'numero', null, 'situacao', 'inicial',
                 'periodo_inicio', c.vigencia_inicio,
                 'periodo_fim', (select min(m.periodo_inicio) - 1 from public.obra_medicao m where m.contrato_id = c.id),
                 'valor', round(r.valor_inicial, 2), 'extra', null) as j
         where r.valor_inicial > 0
        union all
        select m.periodo_fim, jsonb_build_object('rotulo', 'Medição nº ' || m.numero, 'numero', m.numero, 'situacao', 'fechada',
                 'periodo_inicio', m.periodo_inicio, 'periodo_fim', m.periodo_fim, 'valor', m.total,
                 'extra', (m.resumo #>> '{totais,extra_periodo}')::numeric)
          from public.obra_medicao m where m.contrato_id = c.id and m.situacao = 'fechada'
        union all
        select v_fim, jsonb_build_object('rotulo', coalesce('Medição nº ' || ab.numero, 'Prévia'), 'numero', ab.numero,
                 'situacao', 'previa', 'periodo_inicio', v_de, 'periodo_fim', v_fim,
                 'valor', (v_calc #>> '{totais,valor_periodo}')::numeric,
                 'extra', (v_calc #>> '{totais,extra_periodo}')::numeric)
      ) s;

    -- produção do período: por frente e serviço, e por grupo (a equipe ligada)
    with l as (
      select p.frente_id, p.equipe_id, p.data, coalesce(p.item_orcamentario_id::text, p.servico_nome) as chave,
             coalesce(i.descricao, p.servico_nome) as servico, coalesce(sv.unidade, i.unidade_referencia, p.unidade) as unidade,
             p.quantidade * p.fator_conversao as q
        from public.acompanhamento_producao p
        left join public.item_orcamentario i on i.id = p.item_orcamentario_id
        left join public.servico sv on sv.id = i.servico_id
       where p.obra_id = c.obra_id and p.data between v_de and least(v_fim, v_hoje)
         and public.fn_producao_contrato(p.frente_id, p.item_orcamentario_id) = c.id
    )
    select coalesce(jsonb_agg(jsonb_build_object('frente', x.frente, 'servico', x.servico, 'unidade', x.unidade,
                                                 'quantidade', round(x.q, 4), 'lancamentos', x.n, 'dias', x.dias)
                              order by x.frente nulls last, x.servico), '[]'::jsonb)
      into v_prod
      from (select f.nome as frente, l.servico, l.unidade, sum(l.q) as q, count(*) as n, count(distinct l.data) as dias
              from l left join public.obra_frente f on f.id = l.frente_id
             group by f.nome, l.servico, l.unidade) x;

    select coalesce(jsonb_agg(jsonb_build_object('grupo_id', x.grupo_id, 'unidade', x.unidade, 'servico', x.servico,
                                                 'quantidade', round(x.q, 4), 'lancamentos', x.n)
                              order by x.grupo_id, x.servico), '[]'::jsonb)
      into v_prod_grupo
      from (select g.id as grupo_id, coalesce(i.descricao, p.servico_nome) as servico,
                   coalesce(sv.unidade, i.unidade_referencia, p.unidade) as unidade,
                   sum(p.quantidade * p.fator_conversao) as q, count(*) as n
              from public.contrato_medicao_grupo g
              join public.acompanhamento_producao p on p.equipe_id = g.equipe_id
              left join public.item_orcamentario i on i.id = p.item_orcamentario_id
              left join public.servico sv on sv.id = i.servico_id
             where g.contrato_id = c.id and g.equipe_id is not null and p.obra_id = c.obra_id
               and p.data between v_de and least(v_fim, v_hoje)
             group by g.id, coalesce(i.descricao, p.servico_nome), coalesce(sv.unidade, i.unidade_referencia, p.unidade)) x;

    -- prazo e ritmo
    v_prazo := case when c.vigencia_inicio is not null and c.vigencia_fim is not null and c.vigencia_fim > c.vigencia_inicio
                    then round(greatest(least(v_hoje, c.vigencia_fim) - c.vigencia_inicio + 1, 0)::numeric
                               / (c.vigencia_fim - c.vigencia_inicio + 1), 6) end;
    v_meses_dec := case when c.vigencia_inicio is not null and r.ultima_fechada_fim is not null
                        then (r.ultima_fechada_fim - c.vigencia_inicio + 1) / 30.4375 end;
    v_media := case when v_meses_dec > 0 then r.valor_medido / v_meses_dec end;
    v_saldo := r.valor_contratado - r.valor_medido;
    v_meses_rest := case when c.vigencia_fim is not null then greatest(c.vigencia_fim - v_hoje, 0) / 30.4375 end;

    v_alertas := '[]'::jsonb;
    if r.valor_contratado > 0 and r.valor_medido > r.valor_contratado then
      v_alertas := v_alertas || to_jsonb(format('Contrato %s medido em %s%% do valor contratado', c.numero,
        replace(to_char(round(r.valor_medido / r.valor_contratado * 100, 1), 'FM999990.0'), '.', ',')));
    end if;
    if c.vigencia_fim is not null and v_hoje > c.vigencia_fim then
      v_alertas := v_alertas || to_jsonb(format('A vigência do contrato %s terminou em %s', c.numero, to_char(c.vigencia_fim, 'DD/MM/YYYY')));
    elsif v_media > 0 and v_saldo > 0 and v_meses_rest is not null and v_saldo / v_media < v_meses_rest - 1 then
      v_alertas := v_alertas || to_jsonb(format('No ritmo atual, o saldo do contrato %s acaba em %s meses, antes do fim da vigência (faltam %s)',
        c.numero, replace(to_char(round(v_saldo / v_media, 1), 'FM99990.0'), '.', ','),
        replace(to_char(round(v_meses_rest, 1), 'FM99990.0'), '.', ',')));
    end if;
    if r.abertas_vencidas > 0 then
      v_alertas := v_alertas || to_jsonb(format('O contrato %s tem %s medição(ões) com o período terminado e ainda aberta(s)',
        c.numero, r.abertas_vencidas));
    end if;

    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'contrato', v_calc->'contrato',
      'valor_contratado', r.valor_contratado, 'valor_inicial', round(r.valor_inicial, 2),
      'valor_medido', r.valor_medido, 'valor_saldo', round(v_saldo, 2),
      'percentual_medido', case when r.valor_contratado > 0 then round(r.valor_medido / r.valor_contratado, 6) end,
      'prazo_decorrido', v_prazo,
      'meses_decorridos', round(v_meses_dec, 2), 'media_mensal', round(v_media, 2),
      'meses_restantes', round(v_meses_rest, 2),
      'meses_para_saldo', case when v_media > 0 then round(greatest(v_saldo, 0) / v_media, 2) end,
      'medicoes_fechadas', r.medicoes_fechadas, 'ultima_fechada_fim', r.ultima_fechada_fim,
      'extras_acumulado', (select coalesce(sum((m.resumo #>> '{totais,extra_periodo}')::numeric), 0)
                             from public.obra_medicao m where m.contrato_id = c.id and m.situacao = 'fechada'),
      'serie', v_serie,
      'previa', jsonb_build_object('medicao_id', ab.id, 'numero', ab.numero, 'de', v_de, 'ate', v_fim,
                                   'dias_uteis', v_calc->'dias_uteis', 'totais', v_calc->'totais',
                                   'grupos', v_calc->'grupos', 'avisos', v_calc->'avisos'),
      'producao', v_prod, 'producao_grupos', v_prod_grupo,
      'alertas', v_alertas));
  end loop;

  select jsonb_build_object(
           'abertas', count(*) filter (where i.situacao in ('aberto', 'em_atendimento')),
           'vencidas', count(*) filter (where i.situacao in ('aberto', 'em_atendimento') and coalesce(i.prazo_em, d.prazo_em) < now()),
           'atendidas_mes', count(*) filter (where i.situacao = 'atendido' and i.atendido_em >= v_ini_mes
                                               and i.atendido_em < (v_ini_mes + interval '1 month')))
    into v_dem
    from public.demanda_item i join public.demanda d on d.id = i.demanda_id
   where i.obra_id = _obra_id;

  return jsonb_build_object('ate', v_hoje, 'contratos', v_res, 'demandas', v_dem, 'calculado_em', now());
end
$$;

-- ── 10. Regras de acesso ─────────────────────────────────────────────────────────────────────────────────────
alter table public.contrato_medicao_grupo enable row level security;
alter table public.contrato_medicao_item enable row level security;
alter table public.contrato_presenca enable row level security;
alter table public.contrato_material enable row level security;
alter table public.obra_contrato_rateio enable row level security;

-- a equipe interna da obra lê; quem edita o orçamento grava (o mesmo das medições)
create policy contrato_medicao_grupo_select on public.contrato_medicao_grupo for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy contrato_medicao_grupo_insert on public.contrato_medicao_grupo for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_medicao_grupo_update on public.contrato_medicao_grupo for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_medicao_grupo_delete on public.contrato_medicao_grupo for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

create policy contrato_medicao_item_select on public.contrato_medicao_item for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy contrato_medicao_item_insert on public.contrato_medicao_item for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_medicao_item_update on public.contrato_medicao_item for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_medicao_item_delete on public.contrato_medicao_item for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

create policy contrato_presenca_select on public.contrato_presenca for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy contrato_presenca_insert on public.contrato_presenca for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_presenca_update on public.contrato_presenca for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_presenca_delete on public.contrato_presenca for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

create policy contrato_material_select on public.contrato_material for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy contrato_material_insert on public.contrato_material for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_material_update on public.contrato_material for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy contrato_material_delete on public.contrato_material for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

create policy obra_contrato_rateio_select on public.obra_contrato_rateio for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_contrato_rateio_insert on public.obra_contrato_rateio for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_contrato_rateio_update on public.obra_contrato_rateio for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_contrato_rateio_delete on public.obra_contrato_rateio for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

revoke all on table public.contrato_medicao_grupo, public.contrato_medicao_item, public.contrato_presenca,
  public.contrato_material, public.obra_contrato_rateio, public.vw_contrato_resumo from anon;
