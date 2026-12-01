-- 0079 — Forma de medir do serviço: a produção passa a aceitar lançamento por medida (extensão, área, volume,
-- contagem), com frente, equipamento, lado, faixa, chuva e a posição do celular.
--
--   1. servico_parametro ganha a forma de medir (modo_medicao), o fator que leva a medida à unidade do serviço
--      (medida_fator) e o que o formulário pede (lado, faixa, chuva, posição do celular).
--   2. acompanhamento_producao ganha a frente, o equipamento, o lado, a faixa, as medidas, a chuva e o GPS.
--   3. fn_acomp_prod_before_write calcula a quantidade pela medida e confere frente, equipamento e lado.
--   4. producao_salvar e campo_sync_producao aceitam as chaves novas; campo_catalogo leva os serviços com medida
--      numa chave própria, as frentes, os equipamentos e os lados; a view da produção ganha as colunas no fim.
--   5. conserva_servico_salvar: o serviço lançável da obra de conserva numa transação.
-- Serviço com a forma "quantidade" (todos os que existem hoje) continua exatamente como era.
--
-- A conta (o banco é quem calcula; app, web e MCP mandam as medidas e recebem o mesmo número):
--   extensao           quantidade = comprimento × fator            comprimento = |posição final − posição inicial|
--   extensao_largura   quantidade = comprimento × largura × fator
--   dimensoes          quantidade = comprimento × largura × espessura × fator
--   contagem           quantidade = a digitada
--   quantidade         quantidade = a digitada (como sempre)
-- As medidas são guardadas em metros (comprimento com 3 casas, largura com 3, espessura com 4) e a conta usa os
-- valores já arredondados para essas casas. A quantidade é arredondada em 4 casas, a precisão da coluna (round do
-- Postgres: meio para longe do zero). O fator leva metros, m² ou m³ à unidade do serviço: ha = 0,0001; km = 0,001;
-- t de massa asfáltica = 2,4. Com medida, a quantidade mandada por quem chama é ignorada.
--
-- Decisões:
--   * A medida é refeita no lançamento novo e quando muda algo que entra nela (serviço, quantidade, local,
--     posições, medidas, lado, faixa). Mudar só a observação ou a data não refaz a conta, e as cascatas que zeram
--     frente, equipamento, equipe ou encarregado passam.
--   * As regras novas não valem para o que o SIGA manda: o lançamento de origem `siga` e o nosso que volta de lá na
--     leitura (gravado com infrawork.siga_sync). O SIGA é a verdade e não tem lado, largura nem frente.
--   * Extensão e dimensões são medidas no eixo: a parametrização liga `exige_local` sozinha. Lado, faixa, chuva e
--     posição do celular só existem em serviço com forma de medir; na forma "quantidade" ficam desligados (o app
--     antigo não saberia mandar).
--   * Frente: a informada tem de ser da obra e conter o serviço; sem ela, o serviço que está numa única frente
--     ativa ganha essa frente, e o que está em mais de uma é recusado. Frente que lança por equipamento exige o
--     equipamento; na importação (origem `importacao`, a planilha do cliente) aceita a equipe no lugar, porque o
--     histórico anterior ao lançamento por equipamento foi feito por equipe. O equipamento tem de ser da obra e
--     estar ativo; sem equipe no lançamento, vale a do equipamento (e o encarregado dela, como já acontece quando a
--     equipe é informada).
--   * gps: { inicio?: { lat, lng, precisao_m?, posicao_m?, em? }, fim?: { … } }, livre para o app. gps_desvio_m é
--     calculado: a maior diferença entre a posição do lançamento e a posição pelo celular (posicao_m), no melhor
--     dos dois pareamentos (o banco pode trocar início e fim de ordem). Sem posicao_m no gps, null.
--   * Na edição por producao_salvar, a chave nova que não vem fica como está (a tela antiga não apaga o que não
--     conhece); a que vem nula limpa. Em campo_sync_producao as chaves novas vêm dentro de `medida`; sem `medida`
--     o reenvio não toca nelas.
--   * A view não expõe o gps (cliente_producao devolve a view inteira ao cliente): só gps_desvio_m e tem_gps.

-- ── 1. Parametrização: a forma de medir ──────────────────────────────────────────────────────────────────────
alter table public.servico_parametro
  add column modo_medicao text not null default 'quantidade',
  add column medida_fator numeric not null default 1,
  add column pede_lado boolean not null default false,
  add column pede_faixa boolean not null default false,
  add column pede_chuva boolean not null default false,
  add column pede_gps boolean not null default false,
  add constraint chk_sp_modo_medicao
    check (modo_medicao in ('quantidade', 'extensao', 'extensao_largura', 'dimensoes', 'contagem')),
  add constraint chk_sp_medida_fator check (medida_fator > 0);
comment on column public.servico_parametro.modo_medicao is
  'Forma de medir: quantidade (digitada), extensao (posição final − inicial), extensao_largura (× largura), dimensoes (comprimento × largura × espessura) ou contagem (digitada, com posição e lado).';
comment on column public.servico_parametro.medida_fator is
  'Multiplica a medida em metros, m² ou m³ para dar a quantidade na unidade do serviço: ha = 0,0001; km = 0,001; t = 2,4.';

create or replace function public.fn_servico_parametro_antes() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_item record; v_rec record;
begin
  select obra_id, tipo into v_item from public.item_orcamentario where id = new.item_orcamentario_id;
  if v_item.obra_id is null then raise exception 'Serviço do orçamento inexistente'; end if;
  if v_item.tipo <> 'servico_grupo' then raise exception 'Só serviços (agrupadores) são parametrizados'; end if;
  new.obra_id := v_item.obra_id;
  if new.controla_material then
    if new.material_recurso_id is null then
      raise exception 'Escolha o material controlado do serviço';
    end if;
    select obra_id, grupo, unidade into v_rec from public.recurso where id = new.material_recurso_id;
    if v_rec.obra_id is distinct from new.obra_id then raise exception 'Material de outra obra'; end if;
    if v_rec.grupo <> 'MATERIAL' then raise exception 'O recurso escolhido não é um material'; end if;
    new.material_unidade := coalesce(nullif(trim(new.material_unidade), ''), v_rec.unidade);
  else
    new.material_recurso_id := null;
    new.material_unidade := null;
  end if;
  -- forma de medir
  if new.modo_medicao <> 'quantidade' and new.modo_lancamento = 'viagens' then
    raise exception 'Serviço lançado por viagens é medido pela quantidade das viagens: a forma de medir fica em "quantidade"';
  end if;
  if new.modo_medicao = 'quantidade' then
    new.medida_fator := 1;
    new.pede_lado := false; new.pede_faixa := false; new.pede_chuva := false; new.pede_gps := false;
  elsif new.modo_medicao = 'contagem' then
    new.medida_fator := 1;
  else
    -- extensão e dimensões são medidas no eixo
    new.exige_local := true;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

-- ── 2. Produção: frente, equipamento, lado, faixa, medidas, chuva e GPS ──────────────────────────────────────
alter table public.acompanhamento_producao
  add column frente_id uuid references public.obra_frente(id) on delete set null,
  add column equipamento_id uuid references public.obra_equipamento(id) on delete set null,
  add column lado text,
  add column faixa text,
  add column comprimento_m numeric(14,3),
  add column largura_m numeric(10,3),
  add column espessura_m numeric(10,4),
  add column chuva boolean not null default false,
  add column gps jsonb,
  add column gps_desvio_m numeric(14,3),
  add constraint chk_acomp_prod_lado check (lado in ('LD', 'CC', 'LE')),
  add constraint chk_acomp_prod_faixa check (char_length(faixa) <= 20),
  add constraint chk_acomp_prod_medidas check (
    (comprimento_m is null or comprimento_m > 0) and (largura_m is null or largura_m > 0)
    and (espessura_m is null or espessura_m > 0)),
  add constraint chk_acomp_prod_gps check (gps is null or (jsonb_typeof(gps) = 'object' and length(gps::text) <= 4000));
comment on column public.acompanhamento_producao.frente_id is
  'Frente de serviço do lançamento (obra_frente). A coluna de texto `frente` continua sendo a frente livre de antes.';
comment on column public.acompanhamento_producao.lado is
  'Lado do local: LD, CC ou LE (o nome de cada um está em obra_trecho.lado_rotulos).';
comment on column public.acompanhamento_producao.gps is
  'Posição do celular no lançamento: { inicio?: { lat, lng, precisao_m?, posicao_m?, em? }, fim?: { … } }. Não sai na view (o cliente a lê).';
comment on column public.acompanhamento_producao.gps_desvio_m is
  'Maior diferença, em metros, entre a posição do lançamento e a posição pelo celular (gps.inicio/fim.posicao_m). Calculada pelo banco; null sem posição do celular.';
create index idx_acomp_prod_frente on public.acompanhamento_producao (frente_id, data) where frente_id is not null;
create index idx_acomp_prod_equipamento on public.acompanhamento_producao (equipamento_id, data)
  where equipamento_id is not null;

-- ── 3. A regra da produção, agora com a medida ───────────────────────────────────────────────────────────────
create or replace function public.fn_acomp_prod_before_write() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare v_item record; v_par record; v_tr record;
        v_siga boolean := new.origem = 'siga';
        -- as regras da medida, da frente e do equipamento não valem para o que o SIGA manda (o lançamento de lá e
        -- o nosso que volta de lá na leitura)
        v_externo boolean := new.origem = 'siga' or coalesce(current_setting('infrawork.siga_sync', true), '') = '1';
        v_tem_par boolean := false;
        v_modo text := 'quantidade';
        v_mudou boolean;
        v_local record;
        v_frente record;
        v_eq record;
        v_equipe record;
        v_n integer;
        v_gi numeric; v_gf numeric; v_txt text;
begin
  if new.item_orcamentario_id is not null then
    select i.obra_id, i.tipo, i.servico_id, i.descricao,
           coalesce(s.unidade, i.unidade_referencia) as unidade
      into v_item
      from public.item_orcamentario i
      left join public.servico s on s.id = i.servico_id
     where i.id = new.item_orcamentario_id;
    if v_item.obra_id is null then raise exception 'Item orçamentário inexistente'; end if;
    if v_item.obra_id <> new.obra_id then raise exception 'Item orçamentário de outra obra'; end if;
    if v_item.tipo <> 'servico_grupo' then raise exception 'Só itens com composição (servico_grupo) recebem produção'; end if;
    if v_item.servico_id is null then
      raise exception 'Agrupamento sem composição vinculada não recebe produção — vincule uma composição no orçamento';
    end if;
    new.servico_id   := coalesce(new.servico_id, v_item.servico_id);
    new.servico_nome := coalesce(nullif(trim(new.servico_nome), ''), v_item.descricao);
    new.unidade      := coalesce(new.unidade, v_item.unidade);

    -- parametrização do serviço (vale para lançamentos novos e para quem muda quantidade/serviço)
    select * into v_par from public.servico_parametro where item_orcamentario_id = new.item_orcamentario_id;
    v_tem_par := found;
    if v_tem_par and not v_siga then
      if v_par.modo_lancamento = 'viagens' and new.origem <> 'viagens'
         and (tg_op = 'INSERT' or new.quantidade is distinct from old.quantidade
              or new.item_orcamentario_id is distinct from old.item_orcamentario_id) then
        raise exception 'O serviço "%" é alimentado por viagens: lance as viagens do dia', v_item.descricao;
      end if;
      -- observação desligada vale para o apontador (a nota "N viagens" da produção das viagens fica)
      if not v_par.habilita_obs and new.origem <> 'viagens' then new.obs := null; end if;
      if v_par.exige_local and new.origem <> 'viagens' then
        if new.trecho_id is null then
          raise exception 'Informe o local do lançamento de "%"', v_item.descricao;
        end if;
        select tipo into v_tr from public.obra_trecho where id = new.trecho_id;
        if v_tr.tipo = 'eixo' and new.posicao_inicio_m is null then
          raise exception 'Informe as estacas inicial e final do lançamento de "%"', v_item.descricao;
        end if;
      end if;
    end if;

    -- medida, lado, faixa, frente e equipamento
    if not v_externo and new.origem <> 'viagens' then
      if v_tem_par then v_modo := v_par.modo_medicao; end if;
      v_mudou := tg_op = 'INSERT'
        or new.item_orcamentario_id is distinct from old.item_orcamentario_id
        or new.quantidade is distinct from old.quantidade
        or new.trecho_id is distinct from old.trecho_id
        or new.posicao_inicio_m is distinct from old.posicao_inicio_m
        or new.posicao_fim_m is distinct from old.posicao_fim_m
        or new.comprimento_m is distinct from old.comprimento_m
        or new.largura_m is distinct from old.largura_m
        or new.espessura_m is distinct from old.espessura_m
        or new.lado is distinct from old.lado
        or new.faixa is distinct from old.faixa;

      if v_mudou then
        if new.trecho_id is not null then
          select t.nome, t.tipo, t.comprimento_m, t.lado_rotulos into v_local
            from public.obra_trecho t where t.id = new.trecho_id;
        end if;

        -- a quantidade pela medida (a que veio de quem chama é ignorada)
        if v_modo in ('extensao', 'extensao_largura', 'dimensoes') then
          if new.trecho_id is null then
            raise exception 'O serviço "%" é medido no eixo: informe um local com estaqueamento', v_item.descricao;
          end if;
          if v_local.tipo is distinct from 'eixo' then
            raise exception 'O serviço "%" é medido no eixo: informe um local com estaqueamento', v_item.descricao;
          end if;
          if v_modo = 'dimensoes' then
            if new.comprimento_m is null or new.largura_m is null or new.espessura_m is null then
              raise exception 'Informe o comprimento, a largura e a espessura do lançamento de "%"', v_item.descricao;
            end if;
            if new.posicao_inicio_m is null then
              raise exception 'Informe a posição do lançamento de "%"', v_item.descricao;
            end if;
            -- sem a posição final, ela é a inicial mais o comprimento, sem passar do fim do local
            if new.posicao_fim_m is null then
              new.posicao_fim_m := least(new.posicao_inicio_m + new.comprimento_m,
                                         greatest(v_local.comprimento_m, new.posicao_inicio_m));
            end if;
            new.quantidade := round(new.comprimento_m * new.largura_m * new.espessura_m * v_par.medida_fator, 4);
          else
            if new.posicao_inicio_m is null or new.posicao_fim_m is null then
              raise exception 'Informe a posição inicial e a final do lançamento de "%"', v_item.descricao;
            end if;
            if new.posicao_fim_m = new.posicao_inicio_m then
              raise exception 'A posição final do lançamento de "%" deve ser diferente da inicial', v_item.descricao;
            end if;
            new.comprimento_m := abs(new.posicao_fim_m - new.posicao_inicio_m);
            if v_modo = 'extensao' then
              new.quantidade := round(new.comprimento_m * v_par.medida_fator, 4);
            else
              if new.largura_m is null then
                raise exception 'Informe a largura do lançamento de "%"', v_item.descricao;
              end if;
              new.quantidade := round(new.comprimento_m * new.largura_m * v_par.medida_fator, 4);
            end if;
          end if;
        elsif v_modo = 'contagem' then
          if new.quantidade is null then
            raise exception 'Informe a quantidade do lançamento de "%"', v_item.descricao;
          end if;
          -- contagem num ponto: a posição final é a inicial
          if new.posicao_fim_m is null and new.posicao_inicio_m is not null then
            new.posicao_fim_m := new.posicao_inicio_m;
          end if;
        end if;

        -- lado e faixa
        new.faixa := nullif(btrim(new.faixa), '');
        if v_tem_par and v_par.pede_lado and new.lado is null then
          raise exception 'Informe o lado do lançamento de "%"', v_item.descricao;
        end if;
        if new.lado is not null then
          if new.trecho_id is null then
            raise exception 'Informe o local do lançamento de "%" para dizer o lado', v_item.descricao;
          end if;
          if v_local.lado_rotulos is null or not (v_local.lado_rotulos ? new.lado) then
            raise exception 'O local "%" não tem o lado %', v_local.nome, new.lado;
          end if;
        end if;
        if v_tem_par and v_par.pede_faixa and new.faixa is null then
          raise exception 'Informe a faixa do lançamento de "%"', v_item.descricao;
        end if;
      end if;

      -- frente: confere a informada; sem ela, vale a única frente ativa do serviço (a cascata da exclusão da
      -- frente, que só zera a coluna, passa)
      if (tg_op = 'INSERT' or new.item_orcamentario_id is distinct from old.item_orcamentario_id
          or new.frente_id is distinct from old.frente_id)
         and not (tg_op = 'UPDATE' and new.frente_id is null and old.frente_id is not null
                  and not exists (select 1 from public.obra_frente f where f.id = old.frente_id)) then
        if new.frente_id is not null then
          select f.obra_id, f.nome into v_frente from public.obra_frente f where f.id = new.frente_id;
          if v_frente.obra_id is null or v_frente.obra_id <> new.obra_id then
            raise exception 'Frente de outra obra';
          end if;
          if not exists (select 1 from public.obra_frente_servico fs
                          where fs.frente_id = new.frente_id and fs.item_orcamentario_id = new.item_orcamentario_id) then
            raise exception 'O serviço "%" não está na frente "%"', v_item.descricao, v_frente.nome;
          end if;
        else
          select count(*), (array_agg(f.id))[1] into v_n, new.frente_id
            from public.obra_frente_servico fs
            join public.obra_frente f on f.id = fs.frente_id
           where fs.item_orcamentario_id = new.item_orcamentario_id and f.ativa;
          if v_n > 1 then
            raise exception 'O serviço "%" está em mais de uma frente: informe a frente do lançamento', v_item.descricao;
          end if;
        end if;
      end if;

      -- equipamento: da obra e ativo (conferido quando entra ou muda)
      if new.equipamento_id is not null then
        select e.obra_id, e.ativo, e.equipe_id, e.apelido into v_eq
          from public.obra_equipamento e where e.id = new.equipamento_id;
        if tg_op = 'INSERT' or new.equipamento_id is distinct from old.equipamento_id then
          if v_eq.obra_id is null or v_eq.obra_id <> new.obra_id then
            raise exception 'Equipamento de outra obra';
          end if;
          if not v_eq.ativo then
            raise exception 'O equipamento "%" está inativo nesta obra', v_eq.apelido;
          end if;
        end if;
        -- sem equipe informada, vale a do equipamento (e o encarregado dela)
        if new.equipe_id is null and v_eq.equipe_id is not null then
          select q.id, q.encarregado_id into v_equipe
            from public.equipe q where q.id = v_eq.equipe_id and q.obra_id = new.obra_id;
          if v_equipe.id is not null then
            new.equipe_id := v_equipe.id;
            if new.encarregado_id is null then new.encarregado_id := v_equipe.encarregado_id; end if;
          end if;
        end if;
      end if;

      -- frente que lança por equipamento (a cascata da exclusão do equipamento passa). Na importação da planilha
      -- do cliente, a equipe vale no lugar do equipamento: o histórico anterior ao lançamento por equipamento foi
      -- feito por equipe.
      if new.frente_id is not null and new.equipamento_id is null
         and (tg_op = 'INSERT' or new.frente_id is distinct from old.frente_id
              or new.equipamento_id is distinct from old.equipamento_id)
         and not (tg_op = 'UPDATE' and old.equipamento_id is not null
                  and not exists (select 1 from public.obra_equipamento e where e.id = old.equipamento_id)) then
        select f.nome, f.executor into v_frente from public.obra_frente f where f.id = new.frente_id;
        if v_frente.executor = 'equipamento' then
          if new.origem = 'importacao' then
            if new.equipe_id is null then
              raise exception 'A frente "%" lança por equipamento: informe o equipamento ou, na importação, a equipe', v_frente.nome;
            end if;
          else
            raise exception 'A frente "%" lança por equipamento: informe o equipamento', v_frente.nome;
          end if;
        end if;
      end if;
    end if;
  end if;
  -- a produção das viagens só muda pelas viagens (exclusões em cascata — `set null` de item/equipe — passam)
  if new.origem = 'viagens' and coalesce(current_setting('infrawork.viagens_sync', true), '') <> '1'
     and (tg_op = 'INSERT' or new.origem is distinct from old.origem
          or new.quantidade is distinct from old.quantidade or new.data is distinct from old.data
          or new.trecho_id is distinct from old.trecho_id
          or new.posicao_inicio_m is distinct from old.posicao_inicio_m
          or new.posicao_fim_m is distinct from old.posicao_fim_m) then
    raise exception 'A produção das viagens é calculada pelas viagens do dia';
  end if;
  if new.servico_nome is null or trim(new.servico_nome) = '' then
    raise exception 'servico_nome obrigatório';
  end if;
  if new.equipe_id is not null and not exists (
    select 1 from public.equipe e where e.id = new.equipe_id and e.obra_id = new.obra_id
  ) then raise exception 'Equipe de outra obra'; end if;
  if new.encarregado_id is not null and not exists (
    select 1 from public.encarregado en where en.id = new.encarregado_id and en.obra_id = new.obra_id
  ) then raise exception 'Encarregado de outra obra'; end if;
  if new.data > current_date + 1 and not v_siga then raise exception 'Data no futuro'; end if;

  -- diferença entre a posição do lançamento e a posição pelo celular (o melhor dos dois pareamentos: outro
  -- gatilho pode trocar início e fim de ordem)
  new.gps_desvio_m := null;
  if new.gps is not null and new.posicao_inicio_m is not null then
    v_txt := new.gps #>> '{inicio,posicao_m}';
    if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gi := v_txt::numeric; end if;
    v_txt := new.gps #>> '{fim,posicao_m}';
    if v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' then v_gf := v_txt::numeric; end if;
    if v_gi is not null or v_gf is not null then
      new.gps_desvio_m := round(least(
        greatest(abs(v_gi - new.posicao_inicio_m), abs(v_gf - coalesce(new.posicao_fim_m, new.posicao_inicio_m))),
        greatest(abs(v_gi - coalesce(new.posicao_fim_m, new.posicao_inicio_m)), abs(v_gf - new.posicao_inicio_m))), 3);
    end if;
  end if;

  if tg_op = 'INSERT' then new.criado_por := coalesce(new.criado_por, auth.uid()); end if;
  new.updated_at := now();
  return new;
end $$;

-- ── 4. Gravação: web e MCP ───────────────────────────────────────────────────────────────────────────────────
-- Cada lançamento aceita também frente_id, equipamento_id, lado, faixa, comprimento_m, largura_m, espessura_m,
-- chuva e gps. Na edição, a chave que não vem fica como está; a que vem nula limpa.
create or replace function public.producao_salvar(_registros jsonb, _origem text default 'app', _importacao_id uuid default null)
returns jsonb
language plpgsql
set search_path to 'public'
as $$
declare
  r jsonb;
  v_id uuid;
  ids uuid[] := '{}';
begin
  if jsonb_typeof(_registros) <> 'array' then
    raise exception '_registros deve ser uma lista de lançamentos';
  end if;
  if _origem not in ('app', 'importacao') then
    raise exception 'origem inválida: %', _origem;
  end if;

  for r in select * from jsonb_array_elements(_registros) loop
    v_id := nullif(r->>'id', '')::uuid;
    if v_id is null then
      insert into public.acompanhamento_producao
        (obra_id, data, item_orcamentario_id, equipe_id, encarregado_id, quantidade, frente, estaca_inicial,
         estaca_final, trecho_id, posicao_inicio_m, posicao_fim_m, obs, origem, importacao_id,
         frente_id, equipamento_id, lado, faixa, comprimento_m, largura_m, espessura_m, chuva, gps)
      values
        ((r->>'obra_id')::uuid, (r->>'data')::date, (r->>'item_orcamentario_id')::uuid,
         nullif(r->>'equipe_id', '')::uuid, nullif(r->>'encarregado_id', '')::uuid, (r->>'quantidade')::numeric,
         nullif(btrim(r->>'frente'), ''), nullif(btrim(r->>'estaca_inicial'), ''), nullif(btrim(r->>'estaca_final'), ''),
         nullif(r->>'trecho_id', '')::uuid,
         case when nullif(r->>'trecho_id', '') is not null then nullif(r->>'posicao_inicio_m', '')::numeric end,
         case when nullif(r->>'trecho_id', '') is not null then nullif(r->>'posicao_fim_m', '')::numeric end,
         nullif(btrim(r->>'obs'), ''), _origem, _importacao_id,
         nullif(r->>'frente_id', '')::uuid, nullif(r->>'equipamento_id', '')::uuid,
         nullif(btrim(r->>'lado'), ''), nullif(btrim(r->>'faixa'), ''),
         nullif(r->>'comprimento_m', '')::numeric, nullif(r->>'largura_m', '')::numeric,
         nullif(r->>'espessura_m', '')::numeric, coalesce((r->>'chuva')::boolean, false),
         case when jsonb_typeof(r->'gps') = 'object' then r->'gps' end)
      returning id into v_id;
    else
      update public.acompanhamento_producao set
        data = (r->>'data')::date,
        item_orcamentario_id = (r->>'item_orcamentario_id')::uuid,
        equipe_id = nullif(r->>'equipe_id', '')::uuid,
        encarregado_id = nullif(r->>'encarregado_id', '')::uuid,
        quantidade = (r->>'quantidade')::numeric,
        frente = nullif(btrim(r->>'frente'), ''),
        estaca_inicial = nullif(btrim(r->>'estaca_inicial'), ''),
        estaca_final = nullif(btrim(r->>'estaca_final'), ''),
        trecho_id = nullif(r->>'trecho_id', '')::uuid,
        posicao_inicio_m = case when nullif(r->>'trecho_id', '') is not null then nullif(r->>'posicao_inicio_m', '')::numeric end,
        posicao_fim_m = case when nullif(r->>'trecho_id', '') is not null then nullif(r->>'posicao_fim_m', '')::numeric end,
        obs = nullif(btrim(r->>'obs'), ''),
        frente_id = case when r ? 'frente_id' then nullif(r->>'frente_id', '')::uuid else frente_id end,
        equipamento_id = case when r ? 'equipamento_id' then nullif(r->>'equipamento_id', '')::uuid else equipamento_id end,
        lado = case when r ? 'lado' then nullif(btrim(r->>'lado'), '') else lado end,
        faixa = case when r ? 'faixa' then nullif(btrim(r->>'faixa'), '') else faixa end,
        comprimento_m = case when r ? 'comprimento_m' then nullif(r->>'comprimento_m', '')::numeric else comprimento_m end,
        largura_m = case when r ? 'largura_m' then nullif(r->>'largura_m', '')::numeric else largura_m end,
        espessura_m = case when r ? 'espessura_m' then nullif(r->>'espessura_m', '')::numeric else espessura_m end,
        chuva = case when r ? 'chuva' then coalesce((r->>'chuva')::boolean, false) else chuva end,
        gps = case when r ? 'gps' then case when jsonb_typeof(r->'gps') = 'object' then r->'gps' end else gps end
       where id = v_id;
      if not found then raise exception 'Lançamento não encontrado ou sem permissão para editar'; end if;
    end if;

    -- materiais: presentes = substituem os do lançamento; ausentes na edição = ficam como estão
    if r ? 'materiais' then
      if nullif(r->>'id', '') is not null then
        delete from public.acompanhamento_producao_material where producao_id = v_id;
      end if;
      insert into public.acompanhamento_producao_material (producao_id, nome, quantidade, unidade, recurso_id)
      select v_id, btrim(coalesce(m->>'nome', '')), nullif(m->>'quantidade', '')::numeric,
             nullif(btrim(m->>'unidade'), ''), nullif(m->>'recurso_id', '')::uuid
        from jsonb_array_elements(coalesce(r->'materiais', '[]'::jsonb)) m
       where btrim(coalesce(m->>'nome', '')) <> '' or nullif(m->>'recurso_id', '') is not null;
    end if;
    ids := ids || v_id;
  end loop;

  return jsonb_build_object('ids', to_jsonb(ids), 'importacao_id', _importacao_id);
end
$$;

-- ── 5. Gravação: app de campo ────────────────────────────────────────────────────────────────────────────────
-- O registro aceita o objeto opcional `medida`: { frente_id, equipamento_id, lado, faixa, comprimento_m,
-- largura_m, espessura_m, chuva, gps }. No reenvio, as colunas novas só mudam quando o registro traz `medida`
-- (o app antigo não apaga o que não conhece).
create or replace function public.campo_sync_producao(_registros jsonb) returns jsonb
    language plpgsql security definer
    set search_path to 'public'
    as $$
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
      if v_id is not null and public.auth_role() in ('apoio', 'apontador') and v_dono is distinct from auth.uid() then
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
           frente_id, equipamento_id, lado, faixa, comprimento_m, largura_m, espessura_m, chuva, gps)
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
           case when jsonb_typeof(m->'gps') = 'object' then m->'gps' end)
        returning id into v_id;
      else
        update public.acompanhamento_producao set
          data = (r->>'data')::date, item_orcamentario_id = (r->>'item_orcamentario_id')::uuid,
          servico_id = null, servico_nome = '', unidade = null,
          equipe_id = nullif(r->>'equipe_id', '')::uuid, encarregado_id = nullif(r->>'encarregado_id', '')::uuid,
          quantidade = (r->>'quantidade')::numeric, frente = nullif(r->>'frente', ''),
          estaca_inicial = nullif(r->>'estaca_inicial', ''), estaca_final = nullif(r->>'estaca_final', ''),
          trecho_id = nullif(r->>'trecho_id', '')::uuid,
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
end $$;

-- ── 6. Catálogo do app de campo ──────────────────────────────────────────────────────────────────────────────
-- O que muda: obra.modalidade; os serviços com forma de medir saem de `servicos` (o app antigo não os enxerga) e
-- vão para `servicos_medida`, com a forma, o fator e o que o formulário pede; `frentes` (ativas, com o contrato e
-- os serviços) e `equipamentos` (ativos, com o apelido); cada local leva os lados e a versão do eixo (o traçado
-- vem por campo_eixos).
create or replace function public.campo_catalogo(_obra_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v jsonb;
  v_modo text;
  v_carreteiro text;
  v_parte text;
begin
  perform public.campo_assert(_obra_id);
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
                                      'parte_diaria_externa', v_parte)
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
       where f.obra_id = _obra_id and f.ativa), '[]'::jsonb),
    'equipamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'apelido', e.apelido, 'prefixo', fv.prefixo, 'tipo', fv.tipo, 'modelo', fv.modelo,
               'equipe_id', e.equipe_id)
             order by e.apelido)
        from public.obra_equipamento e
        join public.frota_veiculo fv on fv.id = e.veiculo_id
       where e.obra_id = _obra_id and e.ativo), '[]'::jsonb),
    'equipes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'nome', e.nome, 'encarregado_id', e.encarregado_id,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'equipe' and d.interno_id = e.id))
             order by e.ordem, e.nome)
        from public.equipe e
       where e.obra_id = _obra_id and e.ativo and not coalesce(e.is_sistema, false)), '[]'::jsonb),
    'encarregados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', en.id, 'nome', en.nome, 'apelido', en.apelido,
               'externa', v_modo is not null and exists (
                    select 1 from public.integracao_de_para d
                     where d.obra_id = _obra_id and d.tipo = 'encarregado' and d.interno_id = en.id))
             order by en.nome)
        from public.encarregado en
       where en.obra_id = _obra_id and en.ativo), '[]'::jsonb),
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
        from public.transporte_rota r where r.obra_id = _obra_id), '[]'::jsonb)
  ) into v;
  return v || jsonb_build_object('versao', md5(v::text));
end $$;

-- ── 7. O que a tela lê ───────────────────────────────────────────────────────────────────────────────────────
-- As colunas novas entram no fim (frente, contrato, equipamento, lado, faixa, medidas, chuva, desvio do GPS e se há
-- GPS). A chuva do lançamento que veio do SIGA é a de lá (guardada em `externo`). O gps em si não sai.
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
    (p.gps is not null) as tem_gps
   from ((((((((((((public.acompanhamento_producao p
     left join public.equipe e on ((e.id = p.equipe_id)))
     left join public.encarregado en on ((en.id = p.encarregado_id)))
     left join public.item_orcamentario io on ((io.id = p.item_orcamentario_id)))
     left join public.servico s on ((s.id = p.servico_id)))
     left join public.profiles pr on ((pr.id = p.criado_por)))
     left join public.obra_trecho tr on ((tr.id = p.trecho_id)))
     left join public.planejamento pl on (((pl.obra_id = p.obra_id) and (pl.id = public.planejamento_referencia(p.obra_id)))))
     left join ( select pt.planejamento_id,
            pt.item_orcamentario_id,
            min(pt.data_inicio) as data_inicio,
            max(pt.data_fim) as data_fim,
            (array_agg(pt.id order by pt.data_inicio))[1] as tarefa_id
           from public.planejamento_tarefa pt
          where (pt.item_orcamentario_id is not null)
          group by pt.planejamento_id, pt.item_orcamentario_id) pta on (((pta.planejamento_id = pl.id) and (pta.item_orcamentario_id = p.item_orcamentario_id))))
     left join public.obra_frente fr on ((fr.id = p.frente_id)))
     left join public.obra_contrato ct on ((ct.id = fr.contrato_id)))
     left join public.obra_equipamento oe on ((oe.id = p.equipamento_id)))
     left join public.frota_veiculo fv on ((fv.id = oe.veiculo_id)));

-- ── 8. Serviço lançável da obra de conserva ──────────────────────────────────────────────────────────────────
-- O serviço de conserva é um agrupador do orçamento com quantidade manual (zero, ou a do contrato) ligado a um
-- serviço de custo sem composição: é o que a produção exige para receber lançamento. Preço de venda não entra
-- aqui: no modelo ele mora na planilha de venda (receitas), e o agrupador não tem coluna de preço.
-- Cria (sem id) ou altera (com id = o item do orçamento) o serviço: o agrupador do orçamento, o serviço de custo
-- sem composição ligado a ele e a parametrização do lançamento. _servico:
--   { id?, descricao, unidade, codigo?, quantidade?,
--     modo_medicao?, medida_fator?, pede_lado?, pede_faixa?, pede_chuva?, pede_gps?,
--     exige_local?, habilita_obs?, controla_material?, material_recurso_id?, material_unidade?, material_obrigatorio? }
-- Na alteração, o que não vem fica como está. `codigo` é o do serviço de custo (sem ele, CS001, CS002…) e
-- `quantidade` é a de referência (a do contrato, quando houver). Roda com as permissões de quem chama: valem as
-- regras de acesso do orçamento, a trava da cadeia e os gatilhos da parametrização.
create function public.conserva_servico_salvar(_obra_id uuid, _servico jsonb) returns uuid
language plpgsql
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_desc text;
  v_un text;
  v_cod text;
  v_qtd numeric;
  v_serv uuid;
  v_item_id uuid;
  v_desc_atual text;
  v_un_atual text;
  n integer;
begin
  if not public.pode_editar_orcamento(_obra_id) then
    raise exception 'Sem permissão para cadastrar serviços nesta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(_servico) is distinct from 'object' then
    raise exception '_servico deve ser um objeto com a descrição, a unidade e a forma de medir';
  end if;
  if (select modalidade from public.obras where id = _obra_id) is distinct from 'conserva' then
    raise exception 'Serviço sem composição só é cadastrado em obra de conserva: nas demais, o serviço vem do orçamento';
  end if;
  if nullif(_servico->>'preco_venda', '') is not null or nullif(_servico->>'venda_unitaria', '') is not null then
    raise exception 'O preço de venda não é gravado no serviço: ele fica na planilha de venda do orçamento';
  end if;
  v_id := nullif(_servico->>'id', '')::uuid;
  v_desc := nullif(btrim(_servico->>'descricao'), '');
  v_un := nullif(btrim(_servico->>'unidade'), '');
  v_cod := nullif(btrim(_servico->>'codigo'), '');
  v_qtd := nullif(_servico->>'quantidade', '')::numeric;
  if v_qtd < 0 then raise exception 'A quantidade do serviço não pode ser negativa'; end if;

  if v_id is null then
    if v_desc is null then raise exception 'Informe a descrição do serviço'; end if;
    if v_un is null then raise exception 'Informe a unidade do serviço'; end if;
  else
    select i.id, i.servico_id, i.descricao, i.unidade_referencia into v_item_id, v_serv, v_desc_atual, v_un_atual
      from public.item_orcamentario i
     where i.id = v_id and i.obra_id = _obra_id and i.tipo = 'servico_grupo' and i.indireto_id is null;
    if v_item_id is null then raise exception 'Serviço não encontrado nesta obra'; end if;
  end if;

  if v_serv is null then
    -- o serviço de custo, sem composição
    if v_cod is null then
      perform pg_advisory_xact_lock(hashtext('conserva_servico:' || _obra_id::text));
      select coalesce(max(substring(codigo from '^CS([0-9]+)$')::integer), 0) + 1 into n
        from public.servico where obra_id = _obra_id;
      v_cod := 'CS' || lpad(n::text, 3, '0');
    elsif exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    if coalesce(v_un, v_un_atual) is null then
      raise exception 'Informe a unidade do serviço';
    end if;
    insert into public.servico (obra_id, codigo, nome, unidade)
    values (_obra_id, v_cod, coalesce(v_desc, v_desc_atual), coalesce(v_un, v_un_atual))
    returning id into v_serv;
  elsif not exists (select 1 from public.cpu c where c.servico_id = v_serv)
    and not exists (select 1 from public.servico_cpu_link l where l.servico_id = v_serv) then
    -- serviço sem composição: o nome, a unidade e o código acompanham o cadastro (com composição, não: são dela)
    if v_cod is not null
       and exists (select 1 from public.servico where obra_id = _obra_id and codigo = v_cod and id <> v_serv) then
      raise exception 'Já existe um serviço com o código "%" nesta obra', v_cod;
    end if;
    update public.servico
       set nome = coalesce(v_desc, nome), unidade = coalesce(v_un, unidade), codigo = coalesce(v_cod, codigo)
     where id = v_serv
       and (nome is distinct from coalesce(v_desc, nome) or unidade is distinct from coalesce(v_un, unidade)
            or codigo is distinct from coalesce(v_cod, codigo));
  end if;

  if v_id is null then
    insert into public.item_orcamentario
      (obra_id, tipo, descricao, servico_id, unidade_referencia, qtd_ref_modo, quantidade_referencia)
    values (_obra_id, 'servico_grupo', v_desc, v_serv, v_un, 'manual', coalesce(v_qtd, 0))
    returning id into v_id;
  else
    update public.item_orcamentario
       set descricao = coalesce(v_desc, descricao),
           servico_id = v_serv,
           unidade_referencia = coalesce(v_un, unidade_referencia),
           quantidade_referencia = case when v_qtd is not null and qtd_ref_modo = 'manual' then v_qtd
                                        else quantidade_referencia end
     where id = v_id
       and (descricao is distinct from coalesce(v_desc, descricao)
            or servico_id is distinct from v_serv
            or unidade_referencia is distinct from coalesce(v_un, unidade_referencia)
            or (v_qtd is not null and qtd_ref_modo = 'manual' and quantidade_referencia is distinct from v_qtd));
  end if;

  -- parametrização do lançamento: o que não veio fica como está (ou no padrão, se a linha é nova). Os valores vêm
  -- direto do pedido: num `on conflict`, a linha proposta já teria passado pelo gatilho com a forma padrão.
  if exists (select 1 from public.servico_parametro where item_orcamentario_id = v_id) then
    update public.servico_parametro p set
      modo_medicao = case when _servico ? 'modo_medicao'
                          then coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade') else p.modo_medicao end,
      medida_fator = case when _servico ? 'medida_fator'
                          then coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1) else p.medida_fator end,
      pede_lado = case when _servico ? 'pede_lado' then coalesce((_servico->>'pede_lado')::boolean, false) else p.pede_lado end,
      pede_faixa = case when _servico ? 'pede_faixa' then coalesce((_servico->>'pede_faixa')::boolean, false) else p.pede_faixa end,
      pede_chuva = case when _servico ? 'pede_chuva' then coalesce((_servico->>'pede_chuva')::boolean, false) else p.pede_chuva end,
      pede_gps = case when _servico ? 'pede_gps' then coalesce((_servico->>'pede_gps')::boolean, false) else p.pede_gps end,
      exige_local = case when _servico ? 'exige_local' then coalesce((_servico->>'exige_local')::boolean, false) else p.exige_local end,
      habilita_obs = case when _servico ? 'habilita_obs' then coalesce((_servico->>'habilita_obs')::boolean, true) else p.habilita_obs end,
      controla_material = case when _servico ? 'controla_material'
                               then coalesce((_servico->>'controla_material')::boolean, false) else p.controla_material end,
      material_recurso_id = case when _servico ? 'material_recurso_id'
                                 then nullif(_servico->>'material_recurso_id', '')::uuid else p.material_recurso_id end,
      material_unidade = case when _servico ? 'material_unidade'
                              then nullif(btrim(_servico->>'material_unidade'), '') else p.material_unidade end,
      material_obrigatorio = case when _servico ? 'material_obrigatorio'
                                  then coalesce((_servico->>'material_obrigatorio')::boolean, true) else p.material_obrigatorio end
     where p.item_orcamentario_id = v_id;
  else
    insert into public.servico_parametro
      (item_orcamentario_id, obra_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps,
       exige_local, habilita_obs, controla_material, material_recurso_id, material_unidade, material_obrigatorio)
    values (
      v_id, _obra_id,
      coalesce(nullif(_servico->>'modo_medicao', ''), 'quantidade'),
      coalesce(nullif(_servico->>'medida_fator', '')::numeric, 1),
      coalesce((_servico->>'pede_lado')::boolean, false),
      coalesce((_servico->>'pede_faixa')::boolean, false),
      coalesce((_servico->>'pede_chuva')::boolean, false),
      coalesce((_servico->>'pede_gps')::boolean, false),
      coalesce((_servico->>'exige_local')::boolean, false),
      coalesce((_servico->>'habilita_obs')::boolean, true),
      coalesce((_servico->>'controla_material')::boolean, false),
      nullif(_servico->>'material_recurso_id', '')::uuid,
      nullif(btrim(_servico->>'material_unidade'), ''),
      coalesce((_servico->>'material_obrigatorio')::boolean, true));
  end if;
  return v_id;
end
$$;
