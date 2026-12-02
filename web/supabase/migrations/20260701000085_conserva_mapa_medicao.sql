-- 0085 — Conserva, etapa 5: mapa da rodovia e medição por contrato. Vale para qualquer obra com frentes e contratos
-- (o menu fica na conserva).
--
--   1. obra_trecho_memoria: a memória de quantidades do local — a área (m²) de cada faixa de km em cada lado (a
--      área roçável que as abas de memória da planilha do cliente dão por km: canteiro, norte, sul). Gravada por
--      trecho_memoria_salvar (km na numeração do local ou posição; lados pelo código ou pelo nome).
--   2. obra_frente.meta_diaria: a meta de produção por dia de trabalho, por lado ({"LD":960,"CC":5694,"LE":1248}, ou
--      {"total": n} em local sem lados), na unidade da forma de medir (m² nas frentes de área, m nas de extensão, a
--      contagem nas de contagem e ponto, m³ nas de dimensões). fn_obra_frente_antes é redefinida para conferi-la.
--   3. conserva_mapa (não grava): o local dividido em faixas de 1.000, 500 ou 200 m alinhadas à numeração e, em cada
--      faixa e lado, o executado (a união das faixas lançadas: o mesmo trecho lançado duas vezes conta uma), a área
--      da memória e a área dela coberta, o % coberto, a última execução, o número de lançamentos e a quantidade na
--      unidade de cada serviço (a reincidência dos remendos: lançamentos e toneladas por km).
--   4. obra_contrato_item: o preço unitário de cada serviço no contrato, com vigência (null = desde sempre);
--      contrato_precos_salvar grava em lote.
--   5. obra_medicao: a medição do contrato num período (número sequencial por contrato, aberta ou fechada, o retrato
--      dos valores no fechamento). conserva_medicao calcula sem gravar; medicao_salvar, medicao_fechar e
--      medicao_reabrir; vw_obra_medicao para as telas e o cliente.
--   6. Travas da medição fechada: os lançamentos do contrato no período (fn_acomp_prod_trava_medicao), os preços que
--      ela usou, a frente que tem lançamentos nela (excluir ou trocar de contrato), a vigência e a exclusão do contrato.
--   7. Auxiliares internos: fn_data_texto (AAAA-MM-DD ou DD/MM/AAAA), fn_producao_contrato (o contrato de um
--      lançamento) e fn_medicao_calcular (a conta da medição, sem conferir permissão).
--
-- Por que uma tabela nova para a memória: as quantidades por local (trecho_quantidade_*) guardam a quantidade de cada
-- SERVIÇO do orçamento por segmento, em versões, presas à cadeia do orçamento e do plano (a soma dos locais não passa
-- da quantidade do serviço, e a linha de base trava a edição); não têm lado. A memória da conserva é do LOCAL (a área
-- roçável de cada km e lado, a mesma para a roçada mecanizada e a manual), recorrente a cada ciclo e sem limite de
-- orçamento.
--
-- Regras:
--   * Contrato de um lançamento: o da frente dele; sem frente (o que veio do SIGA, o histórico anterior às frentes),
--     o contrato das frentes que têm o serviço, quando todas são do mesmo contrato. Só entram os lançamentos dentro da
--     vigência do contrato (quando ela existe). A frente "efetiva" do mapa segue a mesma ideia: sem frente, a única
--     frente que tem o serviço.
--   * Memória: faixas por local, lado e serviço (serviço vazio = a memória geral do local, usada pelo mapa; com
--     serviço = a de um serviço que tem área própria, como o cerca a cerca), sem sobreposição; faixa gravada em ordem
--     crescente de posição, dentro do local; local sem lados = lado vazio; área = a informada ou extensão × largura;
--     linha com área zero não é gravada. trecho_memoria_salvar com _substituir (padrão) troca a memória do local nos
--     serviços que vieram nas linhas (a geral, se veio linha sem serviço); lista vazia com _substituir apaga a memória
--     inteira do local. Erro numa linha desfaz tudo e diz qual ("Linha 3: …").
--   * Mapa: faixas alinhadas à numeração do local (km 164,0–165,0; com valor inicial 189,5 a primeira vai de 189,5 a
--     190,0). Filtro: frentes, servicos, lados, de, ate (padrão: hoje), ciclo_dias (só a última passada: os
--     lançamentos dos últimos N dias até `ate`; a última execução continua olhando o período todo), passo_m (1.000,
--     500 ou 200), km_inicial e km_final (juntos), memoria_servico_id. Executado = união das faixas dos lançamentos de
--     extensão (todas as frentes filtradas juntas: mecanizada + manual = "serviço acabado"), recortada à faixa; a
--     largura lançada não entra: a área coberta é a da memória dentro do executado. % coberto = área coberta ÷ área
--     da memória; sem memória na faixa, extensão executada ÷ extensão da faixa. Quantidade: a de cada lançamento na
--     unidade do serviço, repartida entre as faixas pela extensão (o ponto vai inteiro para a faixa em que cai);
--     unidades diferentes nunca se somam. Lançamento sem lado em local com lados fica no grupo "sem lado" (lado nulo).
--     Meta (só com frentes no filtro): a soma das metas das frentes no lado; dias para completar = o que falta da
--     memória (frentes de área) ou da extensão (frentes de extensão) ÷ meta.
--   * Preço vigente numa data: o do serviço no contrato, ativo, com a maior vigência até a data (vigência vazia vale
--     desde sempre). Único por contrato, serviço e vigência; preço maior que zero.
--   * Medição: quantidade = Σ (quantidade × fator de conversão) dos lançamentos do contrato, na unidade do serviço;
--     cada lançamento usa o preço vigente na sua data; valor de cada faixa de preço = round(quantidade × preço, 2).
--     Período [de, ate]; anterior = tudo do contrato antes de `de`; acumulado = anterior + período. Serviços do
--     contrato = os das frentes dele, os que têm preço nele e os que têm lançamento. Sem preço: aviso "sem_preco"
--     (nenhum preço ativo) ou "lancamentos_sem_preco" (lançamento antes da primeira vigência): a quantidade aparece,
--     o valor não. Só valores (R$) se somam entre serviços.
--   * obra_medicao: número = o seguinte do contrato; períodos do mesmo contrato não se cruzam; aberta → fechada
--     (medicao_fechar: grava o retrato em itens, resumo e total; o período já terminou — fim até hoje — e nenhuma
--     medição aberta do contrato vem antes) → aberta (medicao_reabrir: só a última fechada do contrato; fechada_em e o
--     retrato ficam com o último fechamento). Fechada não muda nem é excluída; a situação, o retrato e as marcas só
--     são gravados pelas funções.
--   * Trava: com a medição fechada, incluir, alterar ou excluir lançamento do contrato com data no período é recusado
--     ("O lançamento de 10/11/2026 cai na medição nº 2 do contrato 10 (01/11/2026 a 30/11/2026), que está fechada:
--     reabra a medição para alterá-lo"). Passam: a leitura automática do sistema externo (infrawork.siga_sync, o mesmo
--     desvio da 0079), que marca a medição como alterada depois do fechamento (alterada_em e a lista alteracoes, as
--     100 últimas); a exclusão da obra; mudanças que não mexem no lançamento (o item de demanda ligado, o estado no
--     sistema externo, a posição do celular) e as cascatas que só zeram equipe, encarregado ou equipamento excluídos.
--     Também recusados: mudar o preço que uma medição fechada usou (o serviço teve lançamento nela), excluir ou trocar
--     o contrato de uma frente com lançamento numa medição fechada, mudar a vigência do contrato de forma que mude o
--     que entra numa medição fechada, e excluir o contrato com medição fechada.
--   * Leitura: memória e mapa — quem lança na obra (o apontador também; o cliente não). Preços e medição calculada — a
--     equipe interna da obra (god, adm, engenheiro e apoio, o mesmo escopo do orçamento; o apontador e o cliente não).
--     Medição gravada — a equipe interna lê todas; o cliente da obra lê só as fechadas (como o diário aprovado), com o
--     contrato no retrato. Gravação: memória, por quem planeja a obra; preços e medição, por quem edita o orçamento
--     (hoje os mesmos papéis de 'planejar': god, adm da empresa e engenheiro da obra; preço e medição são valores do
--     contrato, como a planilha de venda).

-- ── 1. Auxiliares ────────────────────────────────────────────────────────────────────────────────────────────
-- Data informada em texto: AAAA-MM-DD ou DD/MM/AAAA (vazio = null).
create function public.fn_data_texto(_txt text, _campo text) returns date
language plpgsql stable
set search_path to 'public'
as $$
declare
  v text := nullif(btrim(_txt), '');
begin
  if v is null then return null; end if;
  begin
    if v ~ '^\d{1,2}/\d{1,2}/\d{4}$' then return to_date(v, 'DD/MM/YYYY'); end if;
    if v ~ '^\d{4}-\d{2}-\d{2}' then return left(v, 10)::date; end if;
  exception when others then
    null;
  end;
  raise exception 'Data inválida em %: % (use AAAA-MM-DD ou DD/MM/AAAA)', _campo, v;
end
$$;
revoke execute on function public.fn_data_texto(text, text) from public, anon, authenticated;

-- O contrato de um lançamento: o da frente; sem frente, o das frentes que têm o serviço, quando todas são do mesmo.
create function public.fn_producao_contrato(_frente_id uuid, _item_id uuid) returns uuid
language sql stable security definer
set search_path to 'public'
as $$
  select case
           when _frente_id is not null then (select f.contrato_id from public.obra_frente f where f.id = _frente_id)
           else (select (array_agg(f.contrato_id))[1]
                   from public.obra_frente_servico fs
                   join public.obra_frente f on f.id = fs.frente_id
                  where fs.item_orcamentario_id = _item_id
                 having count(distinct f.contrato_id) = 1 and bool_and(f.contrato_id is not null))
         end
$$;
revoke execute on function public.fn_producao_contrato(uuid, uuid) from public, anon, authenticated;

-- ── 2. Memória de quantidades por local ──────────────────────────────────────────────────────────────────────
create table public.obra_trecho_memoria (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  trecho_id uuid not null references public.obra_trecho(id) on delete cascade,
  -- o serviço que tem área própria; null = a memória geral do local (usada pelo mapa)
  item_orcamentario_id uuid references public.item_orcamentario(id) on delete cascade,
  -- LD, CC, LE; null só em local sem lados
  lado text,
  -- metros internos do local, em ordem crescente
  posicao_inicio_m numeric(14,3) not null,
  posicao_fim_m numeric(14,3) not null,
  area_m2 numeric(14,3) not null,
  largura_m numeric(10,3),
  -- o nome da coluna na planilha de origem ("Canteiro", "NORTE")
  rotulo text,
  origem text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_obra_trecho_memoria_lado check (lado in ('LD', 'CC', 'LE')),
  constraint chk_obra_trecho_memoria_faixa check (posicao_inicio_m >= 0 and posicao_fim_m > posicao_inicio_m),
  constraint chk_obra_trecho_memoria_area check (area_m2 >= 0),
  constraint chk_obra_trecho_memoria_largura check (largura_m is null or largura_m > 0),
  constraint chk_obra_trecho_memoria_origem check (origem in ('importacao', 'manual')),
  constraint chk_obra_trecho_memoria_rotulo check (char_length(coalesce(rotulo, '')) <= 60)
);
comment on table public.obra_trecho_memoria is
  'Memória de quantidades do local: a área (m²) de cada faixa de km em cada lado (a área roçável de cada km). Base do % coberto no mapa da rodovia (conserva_mapa).';
comment on column public.obra_trecho_memoria.item_orcamentario_id is
  'Serviço com área própria (ex.: cerca a cerca); null = a memória geral do local, a que o mapa usa por padrão.';
create index idx_obra_trecho_memoria_trecho on public.obra_trecho_memoria (trecho_id, lado, posicao_inicio_m);
create index idx_obra_trecho_memoria_obra on public.obra_trecho_memoria (obra_id);
create index idx_obra_trecho_memoria_item on public.obra_trecho_memoria (item_orcamentario_id)
  where item_orcamentario_id is not null;

create function public.fn_obra_trecho_memoria_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  t record;
  v_x numeric;
  v_a numeric;
  v_b numeric;
  v_km text;
begin
  if tg_op = 'UPDATE' and new.trecho_id <> old.trecho_id then
    raise exception 'A faixa da memória não muda de local: exclua-a e grave no outro local';
  end if;
  select id, obra_id, nome, tipo, comprimento_m, lado_rotulos, marcador_valor_inicial, unidade_espaco_padrao,
         unidade_custom_divisor_m, geometry_sentido
    into t from public.obra_trecho where id = new.trecho_id;
  if t.id is null then raise exception 'Local inexistente'; end if;
  if t.tipo <> 'eixo' then
    raise exception 'A memória de quantidades é por faixa de km: o local "%" é uma área', t.nome;
  end if;
  new.obra_id := t.obra_id;

  -- faixa em ordem crescente, dentro do local
  if new.posicao_inicio_m is null or new.posicao_fim_m is null then
    raise exception 'Informe o início e o fim da faixa da memória no local "%"', t.nome;
  end if;
  if new.posicao_fim_m < new.posicao_inicio_m then
    v_x := new.posicao_inicio_m;
    new.posicao_inicio_m := new.posicao_fim_m;
    new.posicao_fim_m := v_x;
  end if;
  if new.posicao_fim_m = new.posicao_inicio_m then
    raise exception 'A faixa da memória precisa de início e fim diferentes (local "%")', t.nome;
  end if;
  if new.posicao_inicio_m < -0.005 or new.posicao_fim_m > t.comprimento_m + 0.005 then
    raise exception 'Faixa da memória fora do local "%": km % a %, e o local vai do km % ao %', t.nome,
      replace(public.fn_posicao_para_km(new.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ','),
      replace(public.fn_posicao_para_km(new.posicao_fim_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ','),
      replace(public.fn_posicao_para_km(0, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ','),
      replace(public.fn_posicao_para_km(t.comprimento_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ',');
  end if;
  new.posicao_inicio_m := greatest(new.posicao_inicio_m, 0);
  new.posicao_fim_m := least(new.posicao_fim_m, t.comprimento_m);
  v_km := replace(public.fn_posicao_para_km(new.posicao_inicio_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                            t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ',')
          || ' a ' ||
          replace(public.fn_posicao_para_km(new.posicao_fim_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                            t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ',');

  -- lado: os do local; local sem lados, nenhum
  new.lado := nullif(upper(btrim(new.lado)), '');
  if t.lado_rotulos is null then
    if new.lado is not null then
      raise exception 'O local "%" não tem lados: deixe o lado da memória vazio', t.nome;
    end if;
  else
    if new.lado is null then
      raise exception 'Informe o lado da faixa da memória (km %): o local "%" tem %', v_km, t.nome,
        (select string_agg(k || ' (' || (t.lado_rotulos ->> k) || ')', ', ' order by array_position(array['LD', 'CC', 'LE'], k))
           from jsonb_object_keys(t.lado_rotulos) k);
    end if;
    if not (t.lado_rotulos ? new.lado) then
      raise exception 'O local "%" não tem o lado %', t.nome, new.lado;
    end if;
  end if;

  if new.item_orcamentario_id is not null
     and (tg_op = 'INSERT' or new.item_orcamentario_id is distinct from old.item_orcamentario_id)
     and not exists (select 1 from public.item_orcamentario i
                      where i.id = new.item_orcamentario_id and i.obra_id = new.obra_id
                        and i.tipo = 'servico_grupo' and i.indireto_id is null) then
    raise exception 'O serviço da memória não é um serviço desta obra';
  end if;

  -- área: a informada; sem ela, extensão × largura
  if new.area_m2 is null then
    if new.largura_m is null then
      raise exception 'Informe a área (m²) ou a largura da faixa da memória (local "%", km %)', t.nome, v_km;
    end if;
    new.area_m2 := round((new.posicao_fim_m - new.posicao_inicio_m) * new.largura_m, 3);
  end if;
  new.rotulo := nullif(btrim(new.rotulo), '');

  -- sem sobreposição no mesmo local, lado e serviço
  select m.posicao_inicio_m, m.posicao_fim_m into v_a, v_b
    from public.obra_trecho_memoria m
   where m.trecho_id = new.trecho_id and m.lado is not distinct from new.lado
     and m.item_orcamentario_id is not distinct from new.item_orcamentario_id and m.id <> new.id
     and m.posicao_inicio_m < new.posicao_fim_m and m.posicao_fim_m > new.posicao_inicio_m
   order by m.posicao_inicio_m
   limit 1;
  if v_a is not null then
    raise exception 'A faixa do km % (lado %) cruza a do km % a %, já gravada na memória do local "%"', v_km,
      coalesce(t.lado_rotulos ->> new.lado, 'sem lado'),
      replace(public.fn_posicao_para_km(v_a, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ','),
      replace(public.fn_posicao_para_km(v_b, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                        t.unidade_custom_divisor_m, t.geometry_sentido)::text, '.', ','),
      t.nome;
  end if;
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.fn_obra_trecho_memoria_antes() from public, anon, authenticated;
create trigger trg_obra_trecho_memoria_antes before insert or update on public.obra_trecho_memoria
  for each row execute function public.fn_obra_trecho_memoria_antes();

-- Grava a memória de um local. _linhas: [{ lado (LD/CC/LE ou o nome no local), km_inicial + km_final | km (até o km
-- seguinte na numeração do local) | posicao_inicio_m + posicao_fim_m, area_m2 | largura_m, item_orcamentario_id?,
-- rotulo?, origem? ('manual' | 'importacao') }]. Regras no cabeçalho. Devolve o número de faixas gravadas.
create function public.trecho_memoria_salvar(_trecho_id uuid, _linhas jsonb, _substituir boolean default true)
returns integer
language plpgsql security definer
set search_path to 'public'
as $$
declare
  t record;
  l jsonb;
  n bigint;
  v_ins integer := 0;
  v_tok text;
  v_lado text;
  v_pi numeric;
  v_pf numeric;
  v_km numeric;
  v_kmf numeric;
  v_area numeric;
  v_larg numeric;
  v_origem text;
  v_itens uuid[];
  v_geral boolean;
  v_msg text;
  v_code text;
begin
  select id, obra_id, nome, tipo, lado_rotulos into t from public.obra_trecho where id = _trecho_id;
  if t.id is null or not public.chamada_autorizada(t.obra_id, 'planejar') then
    raise exception 'Sem permissão para alterar a memória deste local' using errcode = '42501';
  end if;
  if t.tipo <> 'eixo' then
    raise exception 'A memória de quantidades é por faixa de km: o local "%" é uma área', t.nome;
  end if;
  if jsonb_typeof(_linhas) is distinct from 'array' then
    raise exception '_linhas deve ser a lista das faixas da memória [{ lado, km_inicial, km_final (ou km), area_m2 (ou largura_m) }]';
  end if;
  if jsonb_array_length(_linhas) > 20000 then raise exception 'Até 20.000 linhas por vez'; end if;

  if coalesce(_substituir, true) then
    if jsonb_array_length(_linhas) = 0 then
      delete from public.obra_trecho_memoria where trecho_id = _trecho_id;
    else
      select coalesce(array_agg(distinct (e->>'item_orcamentario_id')::uuid)
                        filter (where nullif(e->>'item_orcamentario_id', '') is not null), '{}'),
             bool_or(nullif(e->>'item_orcamentario_id', '') is null)
        into v_itens, v_geral
        from jsonb_array_elements(_linhas) e
       where jsonb_typeof(e) = 'object';
      delete from public.obra_trecho_memoria m
       where m.trecho_id = _trecho_id
         and ((m.item_orcamentario_id is null and coalesce(v_geral, false)) or m.item_orcamentario_id = any (v_itens));
    end if;
  end if;

  for l, n in select e.v, e.ord from jsonb_array_elements(_linhas) with ordinality as e(v, ord) loop
    begin
      if jsonb_typeof(l) <> 'object' then raise exception 'cada linha é um objeto'; end if;
      -- lado: o código ou o nome do lado no local
      v_lado := null;
      v_tok := nullif(btrim(l->>'lado'), '');
      if v_tok is not null then
        v_lado := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
        if v_lado is null and t.lado_rotulos is not null then
          select key into v_lado from jsonb_each_text(t.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
        end if;
        if v_lado is null then
          raise exception 'O local "%" não tem o lado "%" (use LD, CC ou LE%)', t.nome, v_tok,
            coalesce(', ou ' || (select string_agg(value, ', ') from jsonb_each_text(t.lado_rotulos)), '');
        end if;
      end if;
      -- faixa: metros internos, km de/até ou um km (até o seguinte na numeração do local)
      v_pi := nullif(l->>'posicao_inicio_m', '')::numeric;
      v_pf := nullif(l->>'posicao_fim_m', '')::numeric;
      if v_pi is null and v_pf is null then
        v_km := coalesce(nullif(l->>'km_inicial', '')::numeric, nullif(l->>'km', '')::numeric);
        v_kmf := coalesce(nullif(l->>'km_final', '')::numeric,
                          case when nullif(l->>'km_inicial', '') is null and nullif(l->>'km', '') is not null then v_km + 1 end);
        if v_km is null or v_kmf is null then
          raise exception 'informe km_inicial e km_final (ou km, para a faixa até o km seguinte), ou posicao_inicio_m e posicao_fim_m';
        end if;
        v_pi := public.fn_trecho_posicao_km(_trecho_id, v_km);
        v_pf := public.fn_trecho_posicao_km(_trecho_id, v_kmf);
      elsif v_pi is null or v_pf is null then
        raise exception 'informe posicao_inicio_m e posicao_fim_m';
      end if;
      v_area := nullif(l->>'area_m2', '')::numeric;
      v_larg := nullif(l->>'largura_m', '')::numeric;
      if v_area is null and v_larg is null then raise exception 'informe a área (area_m2) ou a largura (largura_m)'; end if;
      if v_area < 0 then raise exception 'área negativa: %', v_area; end if;
      if v_larg <= 0 then raise exception 'a largura deve ser maior que zero'; end if;
      v_origem := coalesce(nullif(btrim(l->>'origem'), ''), 'manual');
      if v_origem not in ('manual', 'importacao') then
        raise exception 'origem inválida: % (use manual ou importacao)', v_origem;
      end if;
      -- linha com área zero não é gravada
      if v_area = 0 then continue; end if;
      insert into public.obra_trecho_memoria
        (obra_id, trecho_id, item_orcamentario_id, lado, posicao_inicio_m, posicao_fim_m, area_m2, largura_m, rotulo, origem)
      values
        (t.obra_id, _trecho_id, nullif(l->>'item_orcamentario_id', '')::uuid, v_lado, v_pi, v_pf, v_area, v_larg,
         l->>'rotulo', v_origem);
      v_ins := v_ins + 1;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('Linha %s: %s', n, v_msg), errcode = v_code;
    end;
  end loop;
  return v_ins;
end
$$;

-- ── 3. Meta diária da frente ─────────────────────────────────────────────────────────────────────────────────
alter table public.obra_frente add column meta_diaria jsonb;
comment on column public.obra_frente.meta_diaria is
  'Meta de produção por dia de trabalho, por lado: {"LD": 960, "CC": 5694, "LE": 1248} (ou {"total": n} em local sem lados), na unidade da forma de medir: m² nas frentes de área (a mesma da memória de quantidades), m nas de extensão, m³ nas de dimensões e a contagem nas de contagem e ponto.';

-- O mesmo da 0078, mais a meta diária (um número vira {"total": n}).
create or replace function public.fn_obra_frente_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  r record;
begin
  new.nome := btrim(new.nome);
  if new.contrato_id is not null
     and (tg_op = 'INSERT' or new.contrato_id is distinct from old.contrato_id
          or new.obra_id is distinct from old.obra_id)
     and not exists (select 1 from public.obra_contrato c where c.id = new.contrato_id and c.obra_id = new.obra_id) then
    raise exception 'Contrato de outra obra';
  end if;
  if new.meta_diaria is not null and (tg_op = 'INSERT' or new.meta_diaria is distinct from old.meta_diaria) then
    if jsonb_typeof(new.meta_diaria) = 'number' then
      new.meta_diaria := jsonb_build_object('total', new.meta_diaria);
    end if;
    if jsonb_typeof(new.meta_diaria) <> 'object' then
      raise exception 'A meta diária da frente "%" é por lado: {"LD": 960, "CC": 5694, "LE": 1248} (ou {"total": n})', new.nome;
    end if;
    for r in select key, value from jsonb_each(new.meta_diaria) loop
      if r.key not in ('LD', 'CC', 'LE', 'total') then
        raise exception 'Lado inválido na meta diária da frente "%": % (use LD, CC, LE ou total)', new.nome, r.key;
      end if;
      if jsonb_typeof(r.value) <> 'number' or (r.value #>> '{}')::numeric <= 0 then
        raise exception 'A meta diária do lado % da frente "%" deve ser um número maior que zero', r.key, new.nome;
      end if;
    end loop;
    if new.meta_diaria = '{}'::jsonb then new.meta_diaria := null; end if;
  end if;
  new.updated_at := now();
  return new;
end
$$;

-- ── 4. Preços do contrato ────────────────────────────────────────────────────────────────────────────────────
create table public.obra_contrato_item (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  -- o serviço (agrupador do orçamento)
  item_orcamentario_id uuid not null references public.item_orcamentario(id) on delete cascade,
  preco_unitario numeric(14,4) not null,
  -- null = desde sempre
  vigencia_inicio date,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_contrato_item unique nulls not distinct (contrato_id, item_orcamentario_id, vigencia_inicio),
  constraint chk_obra_contrato_item_preco check (preco_unitario > 0)
);
comment on table public.obra_contrato_item is
  'Preço unitário de cada serviço no contrato, com vigência (null = desde sempre). Na medição, cada lançamento usa o preço ativo com a maior vigência até a data dele.';
create index idx_obra_contrato_item_obra on public.obra_contrato_item (obra_id);
create index idx_obra_contrato_item_item on public.obra_contrato_item (item_orcamentario_id);

-- Confere o preço e recusa o que muda o valor de uma medição fechada (o serviço teve lançamento nela e o período da
-- vigência alterada a cruza). As cascatas da exclusão da obra, do contrato e do serviço passam.
create function public.fn_obra_contrato_item_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_contrato uuid;
  v_item uuid;
  v_id uuid;
  v_obra uuid;
  v_ctr text;
  v_desc text;
  v_ini date;
  v_ref date;
  v_fim date;
  v_num integer;
  v_mi date;
  v_mf date;
begin
  if public.excluindo_obra() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.obra_contrato where id = old.contrato_id)
       or not exists (select 1 from public.item_orcamentario where id = old.item_orcamentario_id) then
      return old;
    end if;
    v_contrato := old.contrato_id; v_item := old.item_orcamentario_id; v_id := old.id;
    v_ini := coalesce(old.vigencia_inicio, '-infinity'::date);
    v_ref := v_ini;
  else
    if tg_op = 'UPDATE' and (new.contrato_id <> old.contrato_id or new.item_orcamentario_id <> old.item_orcamentario_id) then
      raise exception 'O preço não muda de contrato nem de serviço: exclua-o e grave outro';
    end if;
    select c.obra_id into v_obra from public.obra_contrato c where c.id = new.contrato_id;
    if v_obra is null then raise exception 'Contrato inexistente'; end if;
    new.obra_id := v_obra;
    if tg_op = 'INSERT' and not exists (
         select 1 from public.item_orcamentario i
          where i.id = new.item_orcamentario_id and i.obra_id = v_obra and i.tipo = 'servico_grupo' and i.indireto_id is null) then
      raise exception 'O serviço do preço não é um serviço desta obra';
    end if;
    if new.preco_unitario is null or new.preco_unitario <= 0 then
      raise exception 'O preço unitário deve ser maior que zero';
    end if;
    if exists (select 1 from public.obra_contrato_item ci
                where ci.contrato_id = new.contrato_id and ci.item_orcamentario_id = new.item_orcamentario_id
                  and ci.vigencia_inicio is not distinct from new.vigencia_inicio and ci.id <> new.id) then
      select descricao into v_desc from public.item_orcamentario where id = new.item_orcamentario_id;
      raise exception 'O serviço "%" já tem preço %', v_desc,
        coalesce('com vigência a partir de ' || to_char(new.vigencia_inicio, 'DD/MM/YYYY'), 'desde sempre (sem vigência)');
    end if;
    new.updated_at := now();
    if tg_op = 'UPDATE' and (new.preco_unitario, new.vigencia_inicio, new.ativo)
                            is not distinct from (old.preco_unitario, old.vigencia_inicio, old.ativo) then
      return new;
    end if;
    v_contrato := new.contrato_id; v_item := new.item_orcamentario_id; v_id := new.id;
    if tg_op = 'INSERT' then
      v_ini := coalesce(new.vigencia_inicio, '-infinity'::date);
      v_ref := v_ini;
    else
      v_ini := least(coalesce(old.vigencia_inicio, '-infinity'::date), coalesce(new.vigencia_inicio, '-infinity'::date));
      v_ref := greatest(coalesce(old.vigencia_inicio, '-infinity'::date), coalesce(new.vigencia_inicio, '-infinity'::date));
    end if;
  end if;

  -- até onde o preço alterado vale: a próxima vigência ativa do mesmo serviço
  select min(ci.vigencia_inicio) - 1 into v_fim
    from public.obra_contrato_item ci
   where ci.contrato_id = v_contrato and ci.item_orcamentario_id = v_item and ci.ativo and ci.id <> v_id
     and coalesce(ci.vigencia_inicio, '-infinity'::date) > v_ref;
  select m.numero, m.periodo_inicio, m.periodo_fim into v_num, v_mi, v_mf
    from public.obra_medicao m
   where m.contrato_id = v_contrato and m.situacao = 'fechada'
     and m.periodo_fim >= v_ini and (v_fim is null or m.periodo_inicio <= v_fim)
     and exists (select 1 from jsonb_array_elements(coalesce(m.itens, '[]'::jsonb)) e
                  where e->>'item_orcamentario_id' = v_item::text
                    and coalesce((e->>'lancamentos_periodo')::integer, 0) > 0)
   order by m.periodo_inicio
   limit 1;
  if v_num is not null then
    select numero into v_ctr from public.obra_contrato where id = v_contrato;
    select descricao into v_desc from public.item_orcamentario where id = v_item;
    raise exception 'A medição nº % do contrato % (% a %) está fechada e usa o preço de "%": reabra a medição para mudar esse preço',
      v_num, v_ctr, to_char(v_mi, 'DD/MM/YYYY'), to_char(v_mf, 'DD/MM/YYYY'), v_desc;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
revoke execute on function public.fn_obra_contrato_item_antes() from public, anon, authenticated;

-- Grava preços do contrato em lote. _itens: [{ id?, item_orcamentario_id, preco_unitario, vigencia_inicio?
-- (AAAA-MM-DD ou DD/MM/AAAA; vazio = desde sempre), ativo?, remover? }]. Sem id, o preço do mesmo serviço e vigência
-- é alterado (ou criado); com id, só o que vem muda (vigência inclusive); remover: true exclui. Erro num preço desfaz
-- tudo e diz qual ("Preço 2: …"). Devolve os preços do contrato.
create function public.contrato_precos_salvar(_contrato_id uuid, _itens jsonb) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  c record;
  it jsonb;
  n bigint;
  v_id uuid;
  v_item uuid;
  v_vig date;
  v_preco numeric;
  v_txt text;
  v_msg text;
  v_code text;
begin
  select id, obra_id, numero into c from public.obra_contrato where id = _contrato_id;
  if c.id is null or not public.chamada_autorizada(c.obra_id, 'orcamento') then
    raise exception 'Contrato não encontrado ou sem permissão para alterar os preços' using errcode = '42501';
  end if;
  if jsonb_typeof(_itens) is distinct from 'array' then
    raise exception '_itens deve ser a lista dos preços [{ item_orcamentario_id, preco_unitario, vigencia_inicio?, ativo?, remover? }]';
  end if;
  if jsonb_array_length(_itens) > 2000 then raise exception 'Até 2.000 preços por vez'; end if;

  for it, n in select e.v, e.ord from jsonb_array_elements(_itens) with ordinality as e(v, ord) loop
    begin
      if jsonb_typeof(it) <> 'object' then raise exception 'cada preço é um objeto'; end if;
      v_id := nullif(it->>'id', '')::uuid;
      v_item := nullif(it->>'item_orcamentario_id', '')::uuid;
      v_vig := public.fn_data_texto(it->>'vigencia_inicio', 'vigencia_inicio');
      v_txt := nullif(btrim(it->>'preco_unitario'), '');
      if v_txt ~ '^\d+,\d+$' then v_txt := replace(v_txt, ',', '.'); end if;
      v_preco := v_txt::numeric;
      if v_id is null and v_item is not null then
        select ci.id into v_id from public.obra_contrato_item ci
         where ci.contrato_id = c.id and ci.item_orcamentario_id = v_item and ci.vigencia_inicio is not distinct from v_vig;
        if v_id is not null then
          -- achado pelo serviço e vigência: a vigência não muda
          it := it - 'vigencia_inicio';
        end if;
      end if;
      if coalesce((it->>'remover')::boolean, false) then
        if v_id is null then raise exception 'preço não encontrado para remover'; end if;
        delete from public.obra_contrato_item where id = v_id and contrato_id = c.id;
        if not found then raise exception 'preço não encontrado neste contrato'; end if;
        continue;
      end if;
      if v_id is null then
        if v_item is null then raise exception 'informe o serviço (item_orcamentario_id)'; end if;
        if v_preco is null then raise exception 'informe o preço unitário'; end if;
        insert into public.obra_contrato_item (obra_id, contrato_id, item_orcamentario_id, preco_unitario, vigencia_inicio, ativo)
        values (c.obra_id, c.id, v_item, v_preco, v_vig, coalesce((it->>'ativo')::boolean, true));
      else
        update public.obra_contrato_item set
          preco_unitario = coalesce(v_preco, preco_unitario),
          vigencia_inicio = case when it ? 'vigencia_inicio' then v_vig else vigencia_inicio end,
          ativo = case when it ? 'ativo' then coalesce((it->>'ativo')::boolean, true) else ativo end
         where id = v_id and contrato_id = c.id;
        if not found then raise exception 'preço não encontrado neste contrato'; end if;
      end if;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      raise exception using message = format('Preço %s: %s', n, v_msg), errcode = v_code;
    end;
  end loop;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', ci.id, 'item_orcamentario_id', ci.item_orcamentario_id, 'codigo', i.codigo, 'descricao', i.descricao,
             'unidade', coalesce(s.unidade, i.unidade_referencia), 'preco_unitario', ci.preco_unitario,
             'vigencia_inicio', ci.vigencia_inicio, 'ativo', ci.ativo)
           order by i.ordem, i.codigo, ci.vigencia_inicio nulls first)
      from public.obra_contrato_item ci
      join public.item_orcamentario i on i.id = ci.item_orcamentario_id
      left join public.servico s on s.id = i.servico_id
     where ci.contrato_id = c.id), '[]'::jsonb);
end
$$;

-- ── 5. Medição ───────────────────────────────────────────────────────────────────────────────────────────────
create table public.obra_medicao (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  contrato_id uuid not null references public.obra_contrato(id) on delete cascade,
  -- sequencial por contrato (o banco dá)
  numero integer not null,
  periodo_inicio date not null,
  periodo_fim date not null,
  situacao text not null default 'aberta',
  -- o último fechamento (o banco grava); aberta com fechada_em = reaberta depois de fechada
  fechada_em timestamptz,
  fechada_por uuid references public.profiles(id) on delete set null,
  -- o retrato do último fechamento: os itens de conserva_medicao, e o contrato, os totais e os avisos
  itens jsonb,
  resumo jsonb,
  total numeric(16,2),
  -- a leitura do sistema externo mexeu num lançamento do período depois do fechamento
  alterada_em timestamptz,
  alteracoes jsonb not null default '[]'::jsonb,
  obs text,
  criado_por uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_obra_medicao_numero unique (contrato_id, numero),
  constraint chk_obra_medicao_periodo check (periodo_fim >= periodo_inicio),
  constraint chk_obra_medicao_situacao check (situacao in ('aberta', 'fechada')),
  constraint chk_obra_medicao_obs check (char_length(coalesce(obs, '')) <= 2000),
  constraint chk_obra_medicao_alteracoes check (jsonb_typeof(alteracoes) = 'array')
);
comment on table public.obra_medicao is
  'Medição do contrato num período: aberta ou fechada (o retrato dos valores fica em itens, resumo e total). Fechada trava os lançamentos do contrato no período.';
comment on column public.obra_medicao.alteracoes is
  'O que a leitura automática do sistema externo mudou nos lançamentos do período depois do fechamento (as 100 últimas): [{ em, op, lancamento_id, data, item_orcamentario_id, quantidade_antes, quantidade_depois, origem }].';
create index idx_obra_medicao_contrato on public.obra_medicao (contrato_id, periodo_inicio);
create index idx_obra_medicao_fechada on public.obra_medicao (obra_id) where situacao = 'fechada';

-- Número, contrato da obra, períodos sem cruzar, e a medição fechada travada. A situação, o retrato e as marcas só
-- mudam pelas funções (infrawork.medicao_op: fechar, reabrir ou marcar).
create function public.fn_obra_medicao_antes() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_op text := coalesce(current_setting('infrawork.medicao_op', true), '');
  v_obra uuid;
  v_ctr text;
  v_num integer;
  v_mi date;
  v_mf date;
begin
  if public.excluindo_obra() then return new; end if;
  new.obs := nullif(btrim(new.obs), '');
  if tg_op = 'INSERT' then
    select obra_id, numero into v_obra, v_ctr from public.obra_contrato where id = new.contrato_id;
    if v_obra is null or v_obra <> new.obra_id then raise exception 'Contrato de outra obra'; end if;
    if new.situacao = 'fechada' then
      raise exception 'Crie a medição aberta e feche-a depois (o fechamento grava o retrato dos valores)';
    end if;
    perform pg_advisory_xact_lock(hashtext('obra_medicao:' || new.contrato_id::text));
    select coalesce(max(numero), 0) + 1 into new.numero from public.obra_medicao where contrato_id = new.contrato_id;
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
      elsif v_op = 'reabrir' and new.situacao = 'aberta' then
        -- o retrato e o último fechamento ficam
        new.periodo_inicio := old.periodo_inicio; new.periodo_fim := old.periodo_fim;
        new.fechada_em := old.fechada_em; new.fechada_por := old.fechada_por; new.itens := old.itens;
        new.resumo := old.resumo; new.total := old.total; new.obs := old.obs;
        new.alterada_em := old.alterada_em; new.alteracoes := old.alteracoes;
      elsif (new.periodo_inicio, new.periodo_fim, new.situacao, new.obs, new.itens, new.resumo, new.total, new.fechada_em,
             new.alterada_em, new.alteracoes)
            is distinct from
            (old.periodo_inicio, old.periodo_fim, old.situacao, old.obs, old.itens, old.resumo, old.total, old.fechada_em,
             old.alterada_em, old.alteracoes)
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
revoke execute on function public.fn_obra_medicao_antes() from public, anon, authenticated;
create trigger trg_obra_medicao_antes before insert or update on public.obra_medicao
  for each row execute function public.fn_obra_medicao_antes();

-- Medição fechada não é excluída (reabra antes); a exclusão da obra e a do contrato passam.
create function public.fn_obra_medicao_excluir() returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_ctr text;
begin
  if old.situacao = 'fechada' and not public.excluindo_obra() then
    select numero into v_ctr from public.obra_contrato where id = old.contrato_id;
    if v_ctr is not null then
      raise exception 'A medição nº % do contrato % está fechada: reabra-a antes de excluir', old.numero, v_ctr;
    end if;
  end if;
  return old;
end
$$;
revoke execute on function public.fn_obra_medicao_excluir() from public, anon, authenticated;
create trigger trg_obra_medicao_excluir before delete on public.obra_medicao
  for each row execute function public.fn_obra_medicao_excluir();

-- A conta da medição do contrato no período [_de, _ate] (regras no cabeçalho). Sem conferir permissão: quem chama
-- confere (conserva_medicao, medicao_fechar). Devolve { contrato, de, ate, itens, totais, avisos, medicoes,
-- calculado_em }.
create function public.fn_medicao_calcular(_contrato_id uuid, _de date, _ate date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  c record;
  v_itens jsonb;
  v_totais jsonb;
  v_avisos jsonb;
  v_medicoes jsonb;
begin
  select id, obra_id, numero, nome, cliente, vigencia_inicio, vigencia_fim into c
    from public.obra_contrato where id = _contrato_id;
  if c.id is null then raise exception 'Contrato não encontrado'; end if;

  with unico as (
    select fs.item_orcamentario_id as item, (array_agg(f.contrato_id))[1] as contrato_id
      from public.obra_frente_servico fs
      join public.obra_frente f on f.id = fs.frente_id
     where fs.obra_id = c.obra_id
     group by fs.item_orcamentario_id
    having count(distinct f.contrato_id) = 1 and bool_and(f.contrato_id is not null)
  ), lanc as (
    select p.item_orcamentario_id as item, p.data, round(p.quantidade * p.fator_conversao, 4) as qtd
      from public.acompanhamento_producao p
      left join public.obra_frente f on f.id = p.frente_id
      left join unico u on p.frente_id is null and u.item = p.item_orcamentario_id
     where p.obra_id = c.obra_id and p.item_orcamentario_id is not null and p.data <= _ate
       and coalesce(f.contrato_id, u.contrato_id) = c.id
       and (c.vigencia_inicio is null or p.data >= c.vigencia_inicio)
       and (c.vigencia_fim is null or p.data <= c.vigencia_fim)
  ), lp as (
    select l.item, l.data, l.qtd, pr.id as preco_id, pr.preco_unitario, pr.vigencia_inicio,
           case when l.data < _de then 'anterior' else 'periodo' end as fase
      from lanc l
      left join lateral (
        select ci.id, ci.preco_unitario, ci.vigencia_inicio
          from public.obra_contrato_item ci
         where ci.contrato_id = c.id and ci.item_orcamentario_id = l.item and ci.ativo
           and coalesce(ci.vigencia_inicio, '-infinity'::date) <= l.data
         order by ci.vigencia_inicio desc nulls last
         limit 1) pr on true
  ), seg as (
    select lp.item, lp.fase, lp.preco_id, lp.preco_unitario, lp.vigencia_inicio, sum(lp.qtd) as qtd, count(*) as n,
           min(lp.data) as de, max(lp.data) as ate,
           case when lp.preco_id is null then 0::numeric else round(sum(lp.qtd) * lp.preco_unitario, 2) end as valor
      from lp
     group by lp.item, lp.fase, lp.preco_id, lp.preco_unitario, lp.vigencia_inicio
  ), ag as (
    select s.item,
           coalesce(sum(s.qtd) filter (where s.fase = 'periodo'), 0) as q_per,
           coalesce(sum(s.n) filter (where s.fase = 'periodo'), 0) as n_per,
           coalesce(sum(s.valor) filter (where s.fase = 'periodo'), 0) as v_per,
           coalesce(sum(s.qtd) filter (where s.fase = 'periodo' and s.preco_id is null), 0) as q_sem,
           coalesce(sum(s.n) filter (where s.fase = 'periodo' and s.preco_id is null), 0) as n_sem,
           coalesce(sum(s.qtd) filter (where s.fase = 'anterior'), 0) as q_ant,
           coalesce(sum(s.n) filter (where s.fase = 'anterior'), 0) as n_ant,
           coalesce(sum(s.valor) filter (where s.fase = 'anterior'), 0) as v_ant
      from seg s
     group by s.item
  ), servs as (
    select fs.item_orcamentario_id as item
      from public.obra_frente_servico fs join public.obra_frente f on f.id = fs.frente_id
     where f.contrato_id = c.id
    union
    select ci.item_orcamentario_id from public.obra_contrato_item ci where ci.contrato_id = c.id
    union
    select l.item from lanc l
  ), it as (
    select s.item, i.codigo, i.descricao, i.ordem, coalesce(sv.unidade, i.unidade_referencia) as unidade,
           coalesce(ag.q_per, 0) as q_per, coalesce(ag.n_per, 0) as n_per, coalesce(ag.v_per, 0) as v_per,
           coalesce(ag.q_sem, 0) as q_sem, coalesce(ag.n_sem, 0) as n_sem,
           coalesce(ag.q_ant, 0) as q_ant, coalesce(ag.n_ant, 0) as n_ant, coalesce(ag.v_ant, 0) as v_ant,
           exists (select 1 from public.obra_contrato_item ci
                    where ci.contrato_id = c.id and ci.item_orcamentario_id = s.item and ci.ativo) as tem_preco,
           pa.preco_unitario as preco_atual, pa.vigencia_inicio as preco_atual_vigencia
      from servs s
      join public.item_orcamentario i on i.id = s.item
      left join public.servico sv on sv.id = i.servico_id
      left join ag on ag.item = s.item
      left join lateral (
        select ci.preco_unitario, ci.vigencia_inicio
          from public.obra_contrato_item ci
         where ci.contrato_id = c.id and ci.item_orcamentario_id = s.item and ci.ativo
           and coalesce(ci.vigencia_inicio, '-infinity'::date) <= _ate
         order by ci.vigencia_inicio desc nulls last
         limit 1) pa on true
  ), itj as (
    select it.*,
           case when not it.tem_preco then 'sem_preco' when it.n_sem > 0 then 'lancamentos_sem_preco' end as aviso
      from it
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'item_orcamentario_id', x.item, 'codigo', x.codigo, 'descricao', x.descricao, 'unidade', x.unidade,
           'frentes', coalesce((
             select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome) order by f.ordem, f.nome)
               from public.obra_frente_servico fs join public.obra_frente f on f.id = fs.frente_id
              where fs.item_orcamentario_id = x.item and f.contrato_id = c.id), '[]'::jsonb),
           'preco_unitario', x.preco_atual, 'preco_vigencia_inicio', x.preco_atual_vigencia,
           'quantidade_periodo', round(x.q_per, 4), 'lancamentos_periodo', x.n_per, 'valor_periodo', round(x.v_per, 2),
           'quantidade_sem_preco_periodo', round(x.q_sem, 4), 'lancamentos_sem_preco_periodo', x.n_sem,
           'quantidade_anterior', round(x.q_ant, 4), 'lancamentos_anteriores', x.n_ant, 'valor_anterior', round(x.v_ant, 2),
           'quantidade_acumulada', round(x.q_ant + x.q_per, 4), 'valor_acumulado', round(x.v_ant + x.v_per, 2),
           'precos_periodo', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'preco_unitario', s.preco_unitario, 'vigencia_inicio', s.vigencia_inicio,
                      'quantidade', round(s.qtd, 4), 'lancamentos', s.n, 'valor', s.valor, 'de', s.de, 'ate', s.ate)
                    order by s.de)
               from seg s where s.item = x.item and s.fase = 'periodo'), '[]'::jsonb),
           'aviso', x.aviso)
         order by x.ordem, x.codigo), '[]'::jsonb),
         jsonb_build_object(
           'valor_periodo', coalesce(round(sum(x.v_per), 2), 0),
           'valor_anterior', coalesce(round(sum(x.v_ant), 2), 0),
           'valor_acumulado', coalesce(round(sum(x.v_ant + x.v_per), 2), 0),
           'lancamentos_periodo', coalesce(sum(x.n_per), 0),
           'lancamentos_sem_preco_periodo', coalesce(sum(x.n_sem), 0),
           'itens', count(*),
           'itens_sem_preco', count(*) filter (where x.aviso is not null)),
         coalesce(jsonb_agg(format('"%s": %s lançamento(s) do período sem preço vigente no contrato — %s %s ficam fora do valor',
                                   x.descricao, x.n_sem, replace(trim_scale(round(x.q_sem, 4))::text, '.', ','), x.unidade)
                            order by x.ordem, x.codigo) filter (where x.n_sem > 0), '[]'::jsonb)
    into v_itens, v_totais, v_avisos
    from itj x;

  if (c.vigencia_inicio is not null and _de < c.vigencia_inicio) or (c.vigencia_fim is not null and _ate > c.vigencia_fim) then
    v_avisos := v_avisos || to_jsonb(format('O período passa da vigência do contrato (%s a %s): só entram os lançamentos dentro dela',
      coalesce(to_char(c.vigencia_inicio, 'DD/MM/YYYY'), 'sem início'), coalesce(to_char(c.vigencia_fim, 'DD/MM/YYYY'), 'sem fim')));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'numero', m.numero, 'situacao', m.situacao,
                                               'periodo_inicio', m.periodo_inicio, 'periodo_fim', m.periodo_fim)
                            order by m.periodo_inicio), '[]'::jsonb)
    into v_medicoes
    from public.obra_medicao m
   where m.contrato_id = c.id and m.periodo_inicio <= _ate and m.periodo_fim >= _de;

  return jsonb_build_object(
    'contrato', jsonb_build_object('id', c.id, 'numero', c.numero, 'nome', c.nome, 'cliente', c.cliente,
                                   'vigencia_inicio', c.vigencia_inicio, 'vigencia_fim', c.vigencia_fim),
    'de', _de, 'ate', _ate, 'itens', v_itens, 'totais', v_totais, 'avisos', v_avisos, 'medicoes', v_medicoes,
    'calculado_em', now());
end
$$;
revoke execute on function public.fn_medicao_calcular(uuid, date, date) from public, anon, authenticated;

-- A medição do contrato num período, calculada na hora (não grava). A equipe interna da obra.
create function public.conserva_medicao(_obra_id uuid, _contrato_id uuid, _de date, _ate date) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if not public.chamada_autorizada(_obra_id, 'ver') then
    raise exception 'Sem acesso à medição desta obra' using errcode = '42501';
  end if;
  if not exists (select 1 from public.obra_contrato where id = _contrato_id and obra_id = _obra_id) then
    raise exception 'Contrato não encontrado nesta obra';
  end if;
  if _de is null or _ate is null then raise exception 'Informe o período da medição (de e até)'; end if;
  if _ate < _de then
    raise exception 'O fim do período (%) é antes do início (%)', to_char(_ate, 'DD/MM/YYYY'), to_char(_de, 'DD/MM/YYYY');
  end if;
  return public.fn_medicao_calcular(_contrato_id, _de, _ate) || jsonb_build_object('obra_id', _obra_id);
end
$$;

-- O que as telas e o cliente leem: a medição com o contrato (do retrato, quando o leitor não vê o contrato), quem
-- fechou e se ela pode ser reaberta (é a última fechada do contrato).
create view public.vw_obra_medicao with (security_invoker = 'true') as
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
    m.updated_at
   from public.obra_medicao m
     left join public.obra_contrato c on c.id = m.contrato_id
     left join public.profiles pr on pr.id = m.fechada_por;

-- Cria ou altera a medição (aberta). _dados: { id? | contrato_id, periodo_inicio?, periodo_fim, obs? }. Sem
-- periodo_inicio, a medição nova começa no dia seguinte ao fim da última do contrato (sem ela, no início da vigência
-- do contrato). Na alteração, só o que vem muda. Devolve o id.
create function public.medicao_salvar(_obra_id uuid, _dados jsonb) returns uuid
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_ctr uuid;
  v_ini date;
  v_fim date;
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
    insert into public.obra_medicao (obra_id, contrato_id, numero, periodo_inicio, periodo_fim, obs)
    values (_obra_id, v_ctr, 0, v_ini, v_fim, _dados->>'obs')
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
      obs = case when _dados ? 'obs' then _dados->>'obs' else obs end
     where id = v_id;
  end if;
  return v_id;
end
$$;

-- Fecha a medição: grava o retrato (itens, resumo e total) e trava os lançamentos do contrato no período. Exige o
-- período terminado (fim até hoje) e nenhuma medição aberta do contrato antes desta. Já fechada: devolve como está.
-- Devolve a medição como em vw_obra_medicao.
create function public.medicao_fechar(_medicao_id uuid) returns jsonb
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
      resumo = jsonb_build_object(
        'contrato', v_calc->'contrato', 'totais', v_calc->'totais', 'avisos', v_calc->'avisos',
        'calculado_em', v_calc->'calculado_em',
        'fechada_por_nome', (select nome from public.profiles where id = auth.uid())),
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

-- Reabre a medição fechada (só a última fechada do contrato): destrava os lançamentos do período. fechada_em,
-- fechada_por e o retrato ficam com o último fechamento. Devolve a medição como em vw_obra_medicao.
create function public.medicao_reabrir(_medicao_id uuid) returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  m record;
  v_num integer;
  v_mi date;
  v_mf date;
  v_res jsonb;
begin
  select id, obra_id, contrato_id, numero, periodo_inicio, situacao into m from public.obra_medicao where id = _medicao_id;
  if m.id is null or not public.chamada_autorizada(m.obra_id, 'orcamento') then
    raise exception 'Medição não encontrada ou sem permissão para reabrir' using errcode = '42501';
  end if;
  if m.situacao = 'fechada' then
    select x.numero, x.periodo_inicio, x.periodo_fim into v_num, v_mi, v_mf
      from public.obra_medicao x
     where x.contrato_id = m.contrato_id and x.situacao = 'fechada' and x.id <> m.id and x.periodo_inicio > m.periodo_inicio
     order by x.periodo_inicio desc
     limit 1;
    if v_num is not null then
      raise exception 'Reabra antes a medição nº % (% a %), que vem depois desta', v_num, to_char(v_mi, 'DD/MM/YYYY'),
        to_char(v_mf, 'DD/MM/YYYY');
    end if;
    perform set_config('infrawork.medicao_op', 'reabrir', true);
    update public.obra_medicao set situacao = 'aberta' where id = m.id;
    perform set_config('infrawork.medicao_op', '', true);
  end if;
  select to_jsonb(v) into v_res from public.vw_obra_medicao v where v.id = m.id;
  return v_res;
end
$$;

-- ── 6. Travas da medição fechada ─────────────────────────────────────────────────────────────────────────────
-- Lançamento do contrato com data numa medição fechada: incluir, alterar ou excluir é recusado. A leitura automática
-- do sistema externo passa e marca a medição. Roda depois dos outros gatilhos de antes (ordem alfabética): a
-- quantidade já está calculada e a frente preenchida.
create function public.fn_acomp_prod_trava_medicao() returns trigger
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
  -- caminho rápido: a obra não tem medição fechada
  if not exists (select 1 from public.obra_medicao m where m.obra_id = v_obra and m.situacao = 'fechada') then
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
      from public.obra_medicao m
     where m.contrato_id = public.fn_producao_contrato(old.frente_id, old.item_orcamentario_id)
       and m.situacao = 'fechada' and old.data between m.periodo_inicio and m.periodo_fim
     limit 1;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select m.id into v_mn
      from public.obra_medicao m
     where m.contrato_id = public.fn_producao_contrato(new.frente_id, new.item_orcamentario_id)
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
revoke execute on function public.fn_acomp_prod_trava_medicao() from public, anon, authenticated;
create trigger trg_acomp_prod_trava_medicao before insert or update or delete on public.acompanhamento_producao
  for each row execute function public.fn_acomp_prod_trava_medicao();

-- Frente com lançamento numa medição fechada (do contrato de antes ou do novo) não é excluída nem muda de contrato.
create function public.fn_obra_frente_trava_medicao() returns trigger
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
   where m.situacao = 'fechada'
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
revoke execute on function public.fn_obra_frente_trava_medicao() from public, anon, authenticated;
create trigger trg_obra_frente_trava_medicao before update of contrato_id or delete on public.obra_frente
  for each row execute function public.fn_obra_frente_trava_medicao();

-- Contrato com medição fechada não é excluído, e a vigência só muda se nenhuma medição fechada mudar o que entra nela.
create function public.fn_obra_contrato_trava_medicao() returns trigger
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
  if (new.vigencia_inicio, new.vigencia_fim) is not distinct from (old.vigencia_inicio, old.vigencia_fim) then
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
revoke execute on function public.fn_obra_contrato_trava_medicao() from public, anon, authenticated;
create trigger trg_obra_contrato_trava_medicao before update of vigencia_inicio, vigencia_fim or delete on public.obra_contrato
  for each row execute function public.fn_obra_contrato_trava_medicao();

create trigger trg_obra_contrato_item_antes before insert or update or delete on public.obra_contrato_item
  for each row execute function public.fn_obra_contrato_item_antes();

-- ── 7. Mapa da rodovia ───────────────────────────────────────────────────────────────────────────────────────
-- O local em faixas × lados com o executado, a memória e as quantidades (regras no cabeçalho). _filtro:
-- { frentes?, servicos?, lados?, de?, ate?, ciclo_dias?, passo_m? (1000 | 500 | 200), km_inicial?, km_final?,
-- memoria_servico_id? }. Devolve { trecho, filtro, faixas: [{ ordem, posicao_inicio_m, posicao_fim_m, extensao_m,
-- km_inicial, km_final, lados: [{ lado, rotulo, extensao_executada_m, percentual_extensao, area_memoria_m2,
-- area_coberta_m2, percentual_coberto, lancamentos, ultima_execucao, dias_desde_ultima, quantidades: [{ unidade,
-- quantidade }] }] }], lados: [totais por lado, com a meta], totais, servicos, frentes, sem_posicao }.
create function public.conserva_mapa(_obra_id uuid, _trecho_id uuid, _filtro jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  t record;
  f jsonb := coalesce(_filtro, '{}'::jsonb);
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_passo numeric;
  v_de date;
  v_ate date;
  v_ciclo integer;
  v_de_ef date;
  v_frentes uuid[];
  v_servicos uuid[];
  v_lados text[];
  v_tok text;
  v_cod text;
  v_mem uuid;
  v_meta_base text;
  v_div numeric;
  v_m0 numeric;
  v_r numeric;
  v_off numeric;
  v_kmax integer;
  v_lo numeric;
  v_hi numeric;
  v_a numeric;
  v_b numeric;
  v_res jsonb;
begin
  if not public.chamada_autorizada(_obra_id, 'lancar') then
    raise exception 'Sem acesso ao mapa desta obra' using errcode = '42501';
  end if;
  select id, obra_id, nome, tipo, comprimento_m, lado_rotulos, marcador_valor_inicial, unidade_espaco_padrao,
         unidade_custom_divisor_m, geometry_sentido
    into t from public.obra_trecho where id = _trecho_id and obra_id = _obra_id;
  if t.id is null then raise exception 'Local não encontrado nesta obra'; end if;
  if t.tipo <> 'eixo' then raise exception 'O mapa é por faixa de km: o local "%" é uma área', t.nome; end if;
  if jsonb_typeof(f) <> 'object' then
    raise exception '_filtro deve ser um objeto { frentes?, servicos?, lados?, de?, ate?, ciclo_dias?, passo_m?, km_inicial?, km_final?, memoria_servico_id? }';
  end if;

  v_passo := coalesce(nullif(f->>'passo_m', '')::numeric, 1000);
  if v_passo not in (200, 500, 1000) then
    raise exception 'passo_m deve ser 1.000, 500 ou 200 m (veio %)', v_passo;
  end if;
  v_ate := coalesce(public.fn_data_texto(f->>'ate', 'ate'), v_hoje);
  v_de := public.fn_data_texto(f->>'de', 'de');
  if v_de > v_ate then
    raise exception 'O início do período (%) é depois do fim (%)', to_char(v_de, 'DD/MM/YYYY'), to_char(v_ate, 'DD/MM/YYYY');
  end if;
  v_de_ef := v_de;
  if nullif(f->>'ciclo_dias', '') is not null then
    v_ciclo := (f->>'ciclo_dias')::integer;
    if v_ciclo < 1 or v_ciclo > 3660 then raise exception 'ciclo_dias deve ser de 1 a 3.660 dias'; end if;
    v_de_ef := greatest(coalesce(v_de, v_ate - v_ciclo + 1), v_ate - v_ciclo + 1);
  end if;

  if f ? 'frentes' and f->'frentes' <> 'null'::jsonb then
    select array_agg(distinct x::uuid) into v_frentes
      from jsonb_array_elements_text(case jsonb_typeof(f->'frentes') when 'array' then f->'frentes'
                                          else jsonb_build_array(f->'frentes') end) x;
    if exists (select 1 from unnest(v_frentes) u
                where not exists (select 1 from public.obra_frente fr where fr.id = u and fr.obra_id = _obra_id)) then
      raise exception 'Frente de outra obra (ou inexistente) no filtro do mapa';
    end if;
    select case when bool_and(fr.layout in ('area_lado', 'area_tres_lados')) then 'area'
                when bool_and(fr.layout in ('extensao', 'extensao_lados')) then 'extensao' end
      into v_meta_base from public.obra_frente fr where fr.id = any (v_frentes);
  end if;
  if f ? 'servicos' and f->'servicos' <> 'null'::jsonb then
    select array_agg(distinct x::uuid) into v_servicos
      from jsonb_array_elements_text(case jsonb_typeof(f->'servicos') when 'array' then f->'servicos'
                                          else jsonb_build_array(f->'servicos') end) x;
    if exists (select 1 from unnest(v_servicos) u
                where not exists (select 1 from public.item_orcamentario i where i.id = u and i.obra_id = _obra_id)) then
      raise exception 'Serviço de outra obra (ou inexistente) no filtro do mapa';
    end if;
  end if;
  if f ? 'lados' and f->'lados' <> 'null'::jsonb then
    v_lados := '{}';
    for v_tok in
      select btrim(x) from jsonb_array_elements_text(case jsonb_typeof(f->'lados') when 'array' then f->'lados'
                                                          else jsonb_build_array(f->'lados') end) x
       where nullif(btrim(x), '') is not null
    loop
      v_cod := case when upper(v_tok) in ('LD', 'CC', 'LE') then upper(v_tok) end;
      if v_cod is null and t.lado_rotulos is not null then
        select key into v_cod from jsonb_each_text(t.lado_rotulos) where lower(btrim(value)) = lower(v_tok) limit 1;
      end if;
      if v_cod is null or t.lado_rotulos is null or not (t.lado_rotulos ? v_cod) then
        raise exception 'O local "%" não tem o lado "%"', t.nome, v_tok;
      end if;
      v_lados := v_lados || v_cod;
    end loop;
    if cardinality(v_lados) = 0 then v_lados := null; end if;
  end if;
  v_mem := nullif(f->>'memoria_servico_id', '')::uuid;

  -- o trecho do local a mapear
  v_lo := 0;
  v_hi := t.comprimento_m;
  if nullif(f->>'km_inicial', '') is not null or nullif(f->>'km_final', '') is not null then
    if nullif(f->>'km_inicial', '') is null or nullif(f->>'km_final', '') is null then
      raise exception 'Informe km_inicial e km_final juntos';
    end if;
    v_a := public.fn_trecho_posicao_km(_trecho_id, (f->>'km_inicial')::numeric);
    v_b := public.fn_trecho_posicao_km(_trecho_id, (f->>'km_final')::numeric);
    v_lo := greatest(least(v_a, v_b), 0);
    v_hi := least(greatest(v_a, v_b), t.comprimento_m);
    if v_hi <= v_lo then
      raise exception 'O trecho de km % a % fica fora do local "%"', f->>'km_inicial', f->>'km_final', t.nome;
    end if;
  end if;

  -- faixas alinhadas à numeração do local: M = valor inicial × divisor ± posição; corte onde M é múltiplo do passo
  v_div := case t.unidade_espaco_padrao when 'km' then 1000 when 'estaca' then 20 when 'm' then 1
                else coalesce(nullif(t.unidade_custom_divisor_m, 0), 1) end;
  v_m0 := coalesce(t.marcador_valor_inicial, 0) * v_div;
  v_r := mod(mod(v_m0, v_passo) + v_passo, v_passo);
  v_off := case when t.geometry_sentido = 'invertido' then v_r else mod(v_passo - v_r, v_passo) end;
  if v_off = 0 then v_off := v_passo; end if;

  v_kmax := case when t.comprimento_m <= v_off then 0 else ceil((t.comprimento_m - v_off) / v_passo)::integer end;

  -- faixa k: [0, v_off] para k = 0; [v_off + (k − 1) × passo, v_off + k × passo] depois; a última termina no fim do
  -- local. Cada lançamento (e cada faixa da memória) vai às faixas que toca pela conta, sem junção por intervalo.
  with fx as materialized (
    select row_number() over (order by x.k) as ordem, x.k, x.lo, x.hi
      from (select g as k,
                   case when g = 0 then 0::numeric else v_off + (g - 1) * v_passo end as lo,
                   case when g = v_kmax then t.comprimento_m else least(v_off + g * v_passo, t.comprimento_m) end as hi
              from generate_series(0, v_kmax) g) x
     where x.hi > x.lo and x.hi > v_lo and x.lo < v_hi
  ), unica as (
    select fs.item_orcamentario_id as item, (array_agg(fs.frente_id))[1] as frente_id
      from public.obra_frente_servico fs
     where fs.obra_id = _obra_id
     group by fs.item_orcamentario_id
    having count(*) = 1
  ), lanc0 as (
    select p.id, p.data, coalesce(p.lado, '-') as lk, p.item_orcamentario_id as item,
           coalesce(p.frente_id, u.frente_id) as frente_id,
           least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as a,
           greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) as b,
           p.quantidade * p.fator_conversao as qtd,
           coalesce(sv.unidade, io.unidade_referencia, p.unidade) as unidade,
           (v_de_ef is null or p.data >= v_de_ef) as no_ciclo
      from public.acompanhamento_producao p
      left join unica u on p.frente_id is null and u.item = p.item_orcamentario_id
      left join public.item_orcamentario io on io.id = p.item_orcamentario_id
      left join public.servico sv on sv.id = io.servico_id
     where p.obra_id = _obra_id and p.trecho_id = _trecho_id and p.posicao_inicio_m is not null
       and p.data <= v_ate and (v_de is null or p.data >= v_de)
       and (v_frentes is null or coalesce(p.frente_id, u.frente_id) = any (v_frentes))
       and (v_servicos is null or p.item_orcamentario_id = any (v_servicos))
       and (v_lados is null or p.lado = any (v_lados))
       and greatest(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) >= v_lo
       and least(p.posicao_inicio_m, coalesce(p.posicao_fim_m, p.posicao_inicio_m)) <= v_hi
  ), lanc_todos as materialized (
    select l.*, k.k1,
           case when l.b = l.a then k.k1 when l.b <= v_off then 0
                else least(ceil((l.b - v_off) / v_passo)::integer, v_kmax) end as k2
      from lanc0 l
      cross join lateral (
        select case when l.a < v_off then 0 else least(floor((l.a - v_off) / v_passo)::integer + 1, v_kmax) end as k1) k
  ), lx as materialized (
    -- lançamento × faixa que ele toca (o de extensão, com sobreposição; o ponto, na faixa em que cai)
    select l.id, l.data, l.lk, l.item, l.frente_id, l.a, l.b, l.qtd, l.unidade, l.no_ciclo, fx.ordem, fx.lo, fx.hi
      from lanc_todos l
      cross join lateral generate_series(l.k1, l.k2) g(k)
      join fx on fx.k = g.k
     where l.b = l.a or least(l.b, fx.hi) > greatest(l.a, fx.lo)
  ), ld as (
    select k.lado, k.lado as lk, t.lado_rotulos ->> k.lado as rotulo, k.o
      from unnest(array['LD', 'CC', 'LE']) with ordinality as k(lado, o)
     where t.lado_rotulos ? k.lado and (v_lados is null or k.lado = any (v_lados))
    union all
    select null, '-', case when t.lado_rotulos is null then null else 'Sem lado' end, 4
     where t.lado_rotulos is null or exists (select 1 from lanc_todos l where l.lk = '-')
  ), seg as (
    select x.ordem, x.lk, greatest(x.a, x.lo) as sa, least(x.b, x.hi) as sb
      from lx x
     where x.no_ciclo and x.b > x.a
  ), seg2 as (
    select s.*, max(s.sb) over (partition by s.ordem, s.lk order by s.sa, s.sb
                                rows between unbounded preceding and 1 preceding) as ant
      from seg s
  ), ilha1 as (
    select s.ordem, s.lk, s.sa, s.sb,
           sum(case when s.ant is null or s.sa > s.ant then 1 else 0 end)
             over (partition by s.ordem, s.lk order by s.sa, s.sb rows unbounded preceding) as g
      from seg2 s
  ), ilha as (
    select i.ordem, i.lk, min(i.sa) as ia, max(i.sb) as ib from ilha1 i group by i.ordem, i.lk, i.g
  ), cob as (
    select i.ordem, i.lk, sum(i.ib - i.ia) as ext from ilha i group by i.ordem, i.lk
  ), mem0 as (
    select coalesce(m.lado, '-') as lk, m.posicao_inicio_m as ma, m.posicao_fim_m as mb, m.area_m2,
           case when m.posicao_inicio_m < v_off then 0
                else least(floor((m.posicao_inicio_m - v_off) / v_passo)::integer + 1, v_kmax) end as k1,
           case when m.posicao_fim_m <= v_off then 0
                else least(ceil((m.posicao_fim_m - v_off) / v_passo)::integer, v_kmax) end as k2
      from public.obra_trecho_memoria m
     where m.trecho_id = _trecho_id and m.item_orcamentario_id is not distinct from v_mem
       and (v_lados is null or m.lado = any (v_lados))
       and m.posicao_fim_m > v_lo and m.posicao_inicio_m < v_hi
  ), memx as materialized (
    select fx.ordem, m.lk, m.ma, m.mb, m.area_m2, fx.lo, fx.hi
      from mem0 m
      cross join lateral generate_series(m.k1, m.k2) g(k)
      join fx on fx.k = g.k
     where least(m.mb, fx.hi) > greatest(m.ma, fx.lo)
  ), memf as (
    select m.ordem, m.lk, sum(m.area_m2 * (least(m.mb, m.hi) - greatest(m.ma, m.lo)) / (m.mb - m.ma)) as area
      from memx m
     group by m.ordem, m.lk
  ), memc as (
    select i.ordem, i.lk, sum(m.area_m2 * (least(m.mb, i.ib) - greatest(m.ma, i.ia)) / (m.mb - m.ma)) as area
      from ilha i join memx m on m.ordem = i.ordem and m.lk = i.lk and m.ma < i.ib and m.mb > i.ia
     group by i.ordem, i.lk
  ), qf as (
    select x.ordem, x.lk, x.id, x.item, x.data, x.unidade,
           case when x.b > x.a then x.qtd * (least(x.b, x.hi) - greatest(x.a, x.lo)) / (x.b - x.a) else x.qtd end as q
      from lx x
     where x.no_ciclo
  ), qun as (
    select q.ordem, q.lk, q.unidade, sum(q.q) as q from qf q group by q.ordem, q.lk, q.unidade
  ), qj as (
    select q.ordem, q.lk,
           jsonb_agg(jsonb_build_object('unidade', q.unidade, 'quantidade', round(q.q, 4)) order by q.unidade) as quantidades
      from qun q group by q.ordem, q.lk
  ), qn as (
    select q.ordem, q.lk, count(distinct q.id) as n from qf q group by q.ordem, q.lk
  ), ult as (
    select x.ordem, x.lk, max(x.data) as ultima from lx x group by x.ordem, x.lk
  ), grade as materialized (
    select fx.ordem, fx.lo, fx.hi, ld.lado, ld.lk, ld.rotulo, ld.o,
           round(coalesce(cob.ext, 0), 3) as ext,
           round(memf.area, 2) as area_mem,
           round(coalesce(memc.area, 0), 2) as area_cob,
           coalesce(qn.n, 0) as n,
           ult.ultima,
           qj.quantidades
      from fx
      cross join ld
      left join cob on cob.ordem = fx.ordem and cob.lk = ld.lk
      left join memf on memf.ordem = fx.ordem and memf.lk = ld.lk
      left join memc on memc.ordem = fx.ordem and memc.lk = ld.lk
      left join qn on qn.ordem = fx.ordem and qn.lk = ld.lk
      left join ult on ult.ordem = fx.ordem and ult.lk = ld.lk
      left join qj on qj.ordem = fx.ordem and qj.lk = ld.lk
  ), gl as (
    select g.ordem,
           jsonb_agg(jsonb_build_object(
             'lado', g.lado, 'rotulo', g.rotulo,
             'extensao_executada_m', g.ext,
             'percentual_extensao', round(100 * g.ext / (g.hi - g.lo), 1),
             'area_memoria_m2', g.area_mem,
             'area_coberta_m2', case when g.area_mem is not null then g.area_cob end,
             'percentual_coberto', case when coalesce(g.area_mem, 0) > 0 then round(100 * g.area_cob / g.area_mem, 1)
                                        else round(100 * g.ext / (g.hi - g.lo), 1) end,
             'lancamentos', g.n,
             'ultima_execucao', g.ultima,
             'dias_desde_ultima', v_ate - g.ultima,
             'quantidades', coalesce(g.quantidades, '[]'::jsonb))
             order by g.o) as lados
      from grade g group by g.ordem
  ), tl as (
    select g.lado, g.lk, g.rotulo, g.o,
           sum(g.hi - g.lo) as ext_total, sum(g.ext) as ext_exec, sum(g.area_mem) as area_mem,
           sum(g.area_cob) filter (where g.area_mem is not null) as area_cob,
           max(g.ultima) as ultima
      from grade g group by g.lado, g.lk, g.rotulo, g.o
  ), tln as (
    select q.lk, count(distinct q.id) as n from qf q group by q.lk
  ), tlu as (
    select q.lk, jsonb_agg(jsonb_build_object('unidade', q.unidade, 'quantidade', round(q.q, 4)) order by q.unidade) as quantidades
      from (select q.lk, q.unidade, sum(q.q) as q from qf q group by q.lk, q.unidade) q
     group by q.lk
  ), tlm as (
    select tl.*, (select sum((fr.meta_diaria ->> (case when tl.lk = '-' then 'total' else tl.lk end))::numeric)
                    from public.obra_frente fr where fr.id = any (v_frentes)) as meta
      from tl
  )
  select jsonb_build_object(
    'trecho', jsonb_build_object(
      'id', t.id, 'nome', t.nome, 'comprimento_m', t.comprimento_m, 'unidade', t.unidade_espaco_padrao,
      'marcador_valor_inicial', t.marcador_valor_inicial, 'geometry_sentido', t.geometry_sentido,
      'km_inicial', public.fn_posicao_para_km(0, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                              t.unidade_custom_divisor_m, t.geometry_sentido),
      'km_final', public.fn_posicao_para_km(t.comprimento_m, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                            t.unidade_custom_divisor_m, t.geometry_sentido),
      'lados', coalesce((select jsonb_agg(jsonb_build_object('lado', k, 'rotulo', t.lado_rotulos ->> k)
                                          order by array_position(array['LD', 'CC', 'LE'], k))
                           from jsonb_object_keys(t.lado_rotulos) k), '[]'::jsonb)),
    'filtro', jsonb_build_object(
      'frentes', to_jsonb(v_frentes), 'servicos', to_jsonb(v_servicos), 'lados', to_jsonb(v_lados),
      'de', v_de, 'ate', v_ate, 'ciclo_dias', v_ciclo, 'ciclo_de', case when v_ciclo is not null then v_de_ef end,
      'passo_m', v_passo, 'memoria_servico_id', v_mem,
      'posicao_inicio_m', v_lo, 'posicao_fim_m', v_hi),
    'faixas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ordem', fx.ordem, 'posicao_inicio_m', fx.lo, 'posicao_fim_m', fx.hi, 'extensao_m', fx.hi - fx.lo,
               'km_inicial', public.fn_posicao_para_km(fx.lo, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                                       t.unidade_custom_divisor_m, t.geometry_sentido),
               'km_final', public.fn_posicao_para_km(fx.hi, t.marcador_valor_inicial, t.unidade_espaco_padrao,
                                                     t.unidade_custom_divisor_m, t.geometry_sentido),
               'lados', gl.lados)
             order by fx.ordem)
        from fx join gl on gl.ordem = fx.ordem), '[]'::jsonb),
    'lados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lado', x.lado, 'rotulo', x.rotulo,
               'extensao_m', x.ext_total, 'extensao_executada_m', round(x.ext_exec, 3),
               'area_memoria_m2', round(x.area_mem, 2), 'area_coberta_m2', round(x.area_cob, 2),
               'percentual_coberto', case when coalesce(x.area_mem, 0) > 0 then round(100 * x.area_cob / x.area_mem, 1)
                                          when x.ext_total > 0 then round(100 * x.ext_exec / x.ext_total, 1) end,
               'lancamentos', coalesce(tln.n, 0),
               'quantidades', coalesce(tlu.quantidades, '[]'::jsonb),
               'ultima_execucao', x.ultima,
               'meta_diaria', x.meta,
               'dias_para_completar',
                 case when x.meta > 0 and v_meta_base = 'area' and coalesce(x.area_mem, 0) > 0
                        then ceil(greatest(x.area_mem - coalesce(x.area_cob, 0), 0) / x.meta)
                      when x.meta > 0 and v_meta_base = 'extensao'
                        then ceil(greatest(x.ext_total - x.ext_exec, 0) / x.meta) end)
             order by x.o)
        from tlm x
        left join tln on tln.lk = x.lk
        left join tlu on tlu.lk = x.lk), '[]'::jsonb),
    'totais', (
      select jsonb_build_object(
               'extensao_m', (select sum(fx.hi - fx.lo) from fx),
               'extensao_lados_m', sum(x.ext_total),
               'extensao_executada_m', round(sum(x.ext_exec), 3),
               'area_memoria_m2', round(sum(x.area_mem), 2),
               'area_coberta_m2', round(sum(x.area_cob), 2),
               'percentual_coberto', case when coalesce(sum(x.area_mem), 0) > 0
                                            then round(100 * coalesce(sum(x.area_cob), 0) / sum(x.area_mem), 1)
                                          when sum(x.ext_total) > 0 then round(100 * sum(x.ext_exec) / sum(x.ext_total), 1) end,
               'lancamentos', (select count(distinct q.id) from qf q),
               'quantidades', coalesce((
                 select jsonb_agg(jsonb_build_object('unidade', u.unidade, 'quantidade', round(u.q, 4)) order by u.unidade)
                   from (select q.unidade, sum(q.q) as q from qf q group by q.unidade) u), '[]'::jsonb),
               'ultima_execucao', max(x.ultima))
        from tl x),
    'servicos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item_orcamentario_id', s.item, 'descricao', i.descricao, 'unidade', s.unidade,
               'lancamentos', s.n, 'quantidade', round(s.q, 4))
             order by i.ordem, i.codigo)
        from (select q.item, q.unidade, count(distinct q.id) as n, sum(q.q) as q from qf q group by q.item, q.unidade) s
        left join public.item_orcamentario i on i.id = s.item), '[]'::jsonb),
    'frentes', coalesce((
      select jsonb_agg(jsonb_build_object('id', fr.id, 'nome', fr.nome, 'layout', fr.layout, 'meta_diaria', fr.meta_diaria)
                       order by fr.ordem, fr.nome)
        from public.obra_frente fr
       where fr.id = any (v_frentes)
          or (v_frentes is null and fr.id in (select distinct q.frente_id from lanc_todos q where q.no_ciclo))), '[]'::jsonb),
    'sem_posicao', (
      select count(*)
        from public.acompanhamento_producao p
        left join unica u on p.frente_id is null and u.item = p.item_orcamentario_id
       where p.obra_id = _obra_id and p.trecho_id = _trecho_id and p.posicao_inicio_m is null
         and p.data <= v_ate and (v_de_ef is null or p.data >= v_de_ef)
         and (v_frentes is null or coalesce(p.frente_id, u.frente_id) = any (v_frentes))
         and (v_servicos is null or p.item_orcamentario_id = any (v_servicos))))
    into v_res;
  return v_res;
end
$$;

-- ── 8. Regras de acesso ──────────────────────────────────────────────────────────────────────────────────────
alter table public.obra_trecho_memoria enable row level security;
alter table public.obra_contrato_item enable row level security;
alter table public.obra_medicao enable row level security;

-- memória: quem lança na obra lê; quem planeja grava
create policy obra_trecho_memoria_select on public.obra_trecho_memoria for select to authenticated
  using (obra_id in (select public.obras_permitidas('lancar')));
create policy obra_trecho_memoria_insert on public.obra_trecho_memoria for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_trecho_memoria_update on public.obra_trecho_memoria for update to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')))
  with check (obra_id in (select public.obras_permitidas('planejar')));
create policy obra_trecho_memoria_delete on public.obra_trecho_memoria for delete to authenticated
  using (obra_id in (select public.obras_permitidas('planejar')));

-- preços: a equipe interna da obra lê (o apontador e o cliente não); quem edita o orçamento grava
create policy obra_contrato_item_select on public.obra_contrato_item for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe')));
create policy obra_contrato_item_insert on public.obra_contrato_item for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_contrato_item_update on public.obra_contrato_item for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_contrato_item_delete on public.obra_contrato_item for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

-- medição: a equipe interna lê todas; o cliente da obra, só as fechadas; quem edita o orçamento grava
create policy obra_medicao_select on public.obra_medicao for select to authenticated
  using (obra_id in (select public.obras_permitidas('equipe'))
         or (situacao = 'fechada' and obra_id in (select public.obras_permitidas('acompanhamento'))));
create policy obra_medicao_insert on public.obra_medicao for insert to authenticated
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_medicao_update on public.obra_medicao for update to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')))
  with check (obra_id in (select public.obras_permitidas('orcamento')));
create policy obra_medicao_delete on public.obra_medicao for delete to authenticated
  using (obra_id in (select public.obras_permitidas('orcamento')));

revoke all on table public.obra_trecho_memoria, public.obra_contrato_item, public.obra_medicao, public.vw_obra_medicao
  from anon;
