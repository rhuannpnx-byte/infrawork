-- 0101: a conserva sem a medição. O módulo de medição da conserva saiu do sistema (09/12/2026): os preços do contrato
-- e a medição por produção (0085) e a medição por disponibilidade, com presença, extras, materiais, rateios, boletim
-- importado e o painel do contrato (0087). Saem as tabelas com os dados delas, as funções, as views, as travas que a
-- medição fechada punha nos lançamentos, nas frentes e nos contratos, as colunas do contrato que só a medição usava e a
-- capacidade conserva_disponibilidade. O contrato continua (número, nome, cliente, vigência), com as frentes, os
-- lançamentos, o mapa da rodovia e a memória de quantidades. O que o boletim importado criou no orçamento da obra
-- (etapa e receitas do contrato) não é apagado aqui.

-- as travas da medição fechada (lançamento, frente e contrato) e a regra do contrato por disponibilidade
drop trigger if exists trg_acomp_prod_trava_medicao on public.acompanhamento_producao;
drop trigger if exists trg_obra_frente_trava_medicao on public.obra_frente;
drop trigger if exists trg_obra_contrato_trava_medicao on public.obra_contrato;
drop trigger if exists trg_obra_contrato_medicao_antes on public.obra_contrato;

drop view if exists public.vw_contrato_resumo;
drop view if exists public.vw_obra_medicao;

-- as funções chamadas pela tela e pelo MCP
drop function if exists public.conserva_painel(uuid, date);
drop function if exists public.contrato_bm_importar(uuid, jsonb);
drop function if exists public.contrato_rateio_salvar(uuid, jsonb);
drop function if exists public.contrato_material_salvar(uuid, jsonb);
drop function if exists public.contrato_presenca_preencher(uuid, date, date, uuid[], boolean);
drop function if exists public.contrato_presenca_salvar(uuid, jsonb);
drop function if exists public.contrato_medicao_itens_salvar(uuid, jsonb);
drop function if exists public.medicao_reabrir(uuid);
drop function if exists public.medicao_fechar(uuid);
drop function if exists public.medicao_salvar(uuid, jsonb);
drop function if exists public.conserva_medicao(uuid, uuid, date, date);
drop function if exists public.contrato_precos_salvar(uuid, jsonb);

-- as contas internas
drop function if exists public.fn_medicao_calcular(uuid, date, date);
drop function if exists public.fn_medicao_disponibilidade(uuid, date, date);
drop function if exists public.fn_medicao_producao(uuid, date, date);
drop function if exists public.fn_disp_periodo(uuid, date, date, numeric);
drop function if exists public.fn_contrato_item_preco(uuid, date);
drop function if exists public.fn_contrato_dias_uteis(uuid, date, date);
drop function if exists public.fn_contrato_dias(uuid, date, date);
drop function if exists public.fn_contrato_medicao_fechada_em(uuid, date);
drop function if exists public.fn_numero_texto(jsonb);
drop function if exists public.fn_producao_contrato(uuid, uuid);
drop type if exists public.medicao_disp_item;

-- as funções de gatilho das travas
drop function if exists public.fn_acomp_prod_trava_medicao();
drop function if exists public.fn_obra_frente_trava_medicao();
drop function if exists public.fn_obra_contrato_trava_medicao();
drop function if exists public.fn_obra_contrato_medicao_antes();

-- as tabelas (com as políticas, os índices e os gatilhos delas)
drop table if exists public.obra_contrato_rateio;
drop table if exists public.contrato_material;
drop table if exists public.contrato_presenca;
drop table if exists public.contrato_medicao_item;
drop table if exists public.contrato_medicao_grupo;
drop table if exists public.obra_medicao;
drop table if exists public.obra_contrato_item;

drop function if exists public.fn_obra_contrato_rateio_antes();
drop function if exists public.fn_contrato_material_antes();
drop function if exists public.fn_contrato_presenca_antes();
drop function if exists public.fn_contrato_medicao_item_antes();
drop function if exists public.fn_contrato_medicao_grupo_antes();
drop function if exists public.fn_obra_medicao_excluir();
drop function if exists public.fn_obra_medicao_antes();
drop function if exists public.fn_obra_contrato_item_antes();

-- o contrato fica só com o que é dele
alter table public.obra_contrato
  drop column if exists forma_medicao,
  drop column if exists etapa_id,
  drop column if exists bdi_materiais,
  drop column if exists peso_sabado,
  drop column if exists peso_domingo,
  drop column if exists peso_feriado,
  drop column if exists medicao_numero_inicial,
  drop column if exists rateio_municipio;

-- a capacidade da empresa que ligava a medição por disponibilidade
delete from public.empresa_capacidade where chave = 'conserva_disponibilidade';
