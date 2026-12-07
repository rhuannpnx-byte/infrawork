import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { rpc } from '../contexto'
import { CONFIRMAR, exigir, ferramenta, pedirConfirmacao } from '../ferramenta'
import { contar, eq, gravar, ler } from '../lib/banco'
import { ARQUIVO, blobBase64 } from '../lib/planilha'
import { abrirPlanilhaConserva } from '@/lib/xlsx/conserva/abrir'
import {
  cadastroDaImportacao,
  lancamentoDaView,
  localDoTrecho,
  type FrenteBanco,
  type LinhaViewConserva,
  type ServicoBanco,
  type TrechoBanco
} from '@/lib/xlsx/conserva/dados'
import { gerarPlanilhaConserva } from '@/lib/xlsx/conserva/exportar'
import {
  gerarBoletimXlsx,
  nomeArquivoBoletim,
  type BoletimMedicao
} from '@/lib/xlsx/medicao-conserva/boletim'
import { gerarBmBuffer, nomeArquivoBm } from '@/lib/xlsx/medicao-conserva/bm-exportar'
import { lerBoletimBm, payloadImportacao } from '@/lib/xlsx/medicao-conserva/bm-importar'
import type { MedicaoDisponibilidade } from '@/types/conserva-medicao'
import {
  COLUNAS_MEMORIA_BOLETIM,
  lancamentosDoBoletim
} from '@/lib/xlsx/medicao-conserva/lancamentos'
import {
  completarServicos,
  lerPlanilhaConserva,
  montarImportacao,
  registrosDaImportacao,
  sugerirMapeamento,
  type Mapeamento
} from '@/lib/xlsx/conserva/importar'

const OBRA = z.string().uuid().describe('id da obra')
const DATA = z.string().describe('AAAA-MM-DD')

const MODO_MEDICAO = z.enum(['quantidade', 'extensao', 'extensao_largura', 'dimensoes', 'contagem'])
const LAYOUT = z.enum([
  'area_lado',
  'area_tres_lados',
  'extensao',
  'extensao_lados',
  'dimensoes',
  'ponto',
  'contagem'
])

// estrito: chave que a função do banco não conhece (preço de venda, por exemplo) é recusada, não descartada
const SERVICO = z
  .object({
    id: z
      .string()
      .uuid()
      .optional()
      .describe('item do orçamento (agrupador) a alterar; sem ele, cria o serviço'),
    descricao: z.string().optional(),
    unidade: z.string().optional().describe('unidade do serviço: ha, m², m, km, t, m³, un…'),
    codigo: z.string().optional().describe('código do serviço de custo; sem ele, CS001, CS002…'),
    quantidade: z.number().min(0).optional().describe('quantidade de referência (a do contrato)'),
    modo_medicao: MODO_MEDICAO.optional(),
    medida_fator: z
      .number()
      .positive()
      .optional()
      .describe('multiplica metros, m² ou m³ para dar a unidade: ha 0.0001, km 0.001, t 2.4'),
    pede_lado: z.boolean().optional(),
    pede_faixa: z.boolean().optional(),
    pede_chuva: z.boolean().optional(),
    pede_gps: z.boolean().optional(),
    exige_local: z.boolean().optional(),
    habilita_obs: z.boolean().optional(),
    controla_material: z.boolean().optional(),
    material_recurso_id: z.string().uuid().nullable().optional(),
    material_unidade: z.string().nullable().optional(),
    material_obrigatorio: z.boolean().optional()
  })
  .strict()

const SERVICO_DA_FRENTE = z.union([
  z.string().uuid(),
  z.object({
    item_orcamentario_id: z.string().uuid(),
    rotulo: z.string().nullable().optional().describe('nome do serviço dentro da frente'),
    ordem: z.number().int().optional()
  })
])

const META_LADO = z.number().positive().optional()
const META_DIARIA = z
  .object({ LD: META_LADO, CC: META_LADO, LE: META_LADO, total: META_LADO })
  .strict()

// memória de quantidades: uma faixa por linha (as abas de memória dão um km por linha, com a área de cada lado)
const LINHA_MEMORIA = z.object({
  lado: z
    .string()
    .optional()
    .describe(
      'LD, CC, LE ou o nome do lado no local ("Sul", "Canteiro"); vazio só em local sem lados'
    ),
  km: z
    .number()
    .optional()
    .describe(
      'a faixa vai deste km ao seguinte, na numeração do local (no lugar de km_inicial/km_final)'
    ),
  km_inicial: z.number().optional(),
  km_final: z.number().optional(),
  posicao_inicio_m: z.number().optional().describe('metros internos do local, no lugar do km'),
  posicao_fim_m: z.number().optional(),
  area_m2: z.number().min(0).optional().describe('área da faixa no lado (m²); zero não é gravada'),
  largura_m: z.number().positive().optional().describe('sem área: área = extensão × largura'),
  item_orcamentario_id: z
    .string()
    .uuid()
    .optional()
    .describe('serviço com área própria (ex.: cerca a cerca); sem ele, a memória geral do local'),
  rotulo: z.string().optional().describe('o nome da coluna na planilha ("Canteiro", "NORTE")'),
  origem: z.enum(['manual', 'importacao']).optional()
})

const FILTRO_MAPA = z
  .object({
    frentes: z
      .array(z.string().uuid())
      .optional()
      .describe('frentes juntas (mecanizada + manual = "serviço acabado": a cobertura é a união)'),
    servicos: z.array(z.string().uuid()).optional().describe('serviços (item do orçamento)'),
    lados: z.array(z.string()).optional().describe('LD, CC, LE ou o nome do lado no local'),
    de: DATA.optional(),
    ate: DATA.optional().describe('padrão: hoje'),
    ciclo_dias: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('só a última passada: os lançamentos dos últimos N dias até "ate"'),
    passo_m: z
      .union([z.literal(1000), z.literal(500), z.literal(200)])
      .optional()
      .describe('tamanho da faixa (padrão 1.000 m)'),
    km_inicial: z.number().optional().describe('recorte do local (com km_final)'),
    km_final: z.number().optional(),
    memoria_servico_id: z
      .string()
      .uuid()
      .optional()
      .describe('usa a memória deste serviço no lugar da geral do local')
  })
  .strict()

const PRECO = z.object({
  id: z.string().uuid().optional().describe('o preço a alterar (com ele, a vigência também muda)'),
  item_orcamentario_id: z.string().uuid().optional().describe('o serviço (item do orçamento)'),
  preco_unitario: z.number().positive().optional().describe('R$ por unidade do serviço'),
  vigencia_inicio: DATA.nullable()
    .optional()
    .describe('a partir de quando vale; vazio = desde sempre'),
  ativo: z.boolean().optional(),
  remover: z.boolean().optional()
})

const MEDICAO = z
  .object({
    id: z.string().uuid().optional().describe('a medição a alterar (aberta); sem ele, cria'),
    contrato_id: z.string().uuid().optional(),
    periodo_inicio: DATA.optional().describe(
      'sem ele, o dia seguinte ao fim da última do contrato'
    ),
    periodo_fim: DATA.optional(),
    obs: z.string().nullable().optional(),
    dias_uteis: z
      .number()
      .positive()
      .nullable()
      .optional()
      .describe(
        'só no contrato por disponibilidade: os dias úteis do boletim, quando o cliente usar outra contagem; null volta ao calendário da obra'
      )
  })
  .strict()

/** Um grupo da medição por disponibilidade, com os itens (contrato_medicao_itens_salvar). */
const ITEM_DISP = z
  .object({
    id: z.string().uuid().optional().describe('o item a alterar; sem ele, acha pelo codigo (ou pela descrição no extra) ou cria'),
    codigo: z.string().nullable().optional().describe('número no contrato ("1.1"); extra não tem'),
    descricao: z.string().optional(),
    unidade: z.string().optional().describe('vb/mês, mês, km, un…'),
    modo: z
      .enum(['disponibilidade', 'quantidade'])
      .optional()
      .describe('disponibilidade (padrão): presença ponderada ÷ dias úteis; quantidade: soma do período (km, un)'),
    mobilizada: z.number().min(0).optional().describe('quantos ficam à disposição com a equipe completa'),
    preco_unitario: z.number().min(0).optional().describe('preço exato do contrato (até 6 casas)'),
    quantidade_contratada: z.number().min(0).nullable().optional().describe('sem receita do orçamento ligada'),
    acumulado_inicial: z.number().optional().describe('quantidade medida antes do sistema (boletins anteriores)'),
    receita_id: z.string().uuid().nullable().optional().describe('a receita do orçamento (o contratado segue os aditivos)'),
    ordem: z.number().int().optional(),
    ativo: z.boolean().optional(),
    remover: z.boolean().optional()
  })
  .strict()
const GRUPO_DISP = z
  .object({
    id: z.string().uuid().optional().describe('o grupo a alterar; sem ele, acha pelo nome ou cria'),
    nome: z.string().optional(),
    extra: z.boolean().optional().describe('equipe extra, cobrada à parte do contrato'),
    codigo: z.string().nullable().optional().describe('número do grupo no contrato ("1")'),
    equipe_id: z.string().uuid().nullable().optional().describe('a equipe que lança a produção do grupo'),
    apropriacao: z.string().nullable().optional().describe('projeto do rateio ("6.509.01 CON.MAN.01")'),
    etapa_id: z.string().uuid().nullable().optional().describe('a etapa do orçamento do grupo'),
    ordem: z.number().int().optional(),
    ativo: z.boolean().optional(),
    remover: z.boolean().optional(),
    itens: z.array(ITEM_DISP).optional()
  })
  .strict()
const PRESENCA = z
  .object({
    item_id: z.string().uuid(),
    dia: DATA,
    quantidade: z.number().min(0).nullable().describe('quantos do item no dia; 0 ou null sem peso apaga o dia'),
    peso: z.number().positive().nullable().optional().describe('peso próprio do dia (sem ele, o do dia: 1, sábado, domingo, feriado)')
  })
  .strict()
const MATERIAL = z
  .object({
    id: z.string().uuid().optional(),
    data: DATA.optional(),
    descricao: z.string().optional(),
    unidade: z.string().nullable().optional(),
    quantidade: z.number().min(0).optional(),
    custo_unitario: z.number().min(0).optional().describe('custo; o boletim soma o BDI do contrato'),
    documento: z.string().nullable().optional().describe('nota fiscal'),
    fornecedor: z.string().nullable().optional(),
    obs: z.string().nullable().optional(),
    remover: z.boolean().optional()
  })
  .strict()
const RATEIO_LINHA = z
  .object({
    municipio: z.string(),
    rodovia: z.string().nullable().optional(),
    centro_custo: z.string().nullable().optional(),
    percentual: z.number().min(0).max(1).nullable().optional().describe('0 a 1 (modo percentual)'),
    trecho_id: z.string().uuid().nullable().optional().describe('modo producao: o local'),
    km_inicial: z.number().nullable().optional(),
    km_final: z.number().nullable().optional()
  })
  .strict()

const COLUNAS_MEDICAO =
  'id, contrato_id, contrato_numero, contrato_nome, numero, periodo_inicio, periodo_fim, situacao, fechada_em, ' +
  'fechada_por_nome, total, alterada_em, alterada_depois_do_fechamento, alteracoes_qtd, pode_reabrir, obs'

interface FaixaMapa {
  km_inicial: number
  lados: { lado: string | null; lancamentos: number; area_memoria_m2: number | null }[]
  [k: string]: unknown
}

/** Só as chaves que vieram (a que não vem fica como está na edição). */
function campos<T extends Record<string, unknown>>(a: T, chaves: readonly (keyof T)[]) {
  const p: Record<string, unknown> = {}
  for (const k of chaves) if (a[k] !== undefined) p[k as string] = a[k]
  return p
}

export const conserva = ferramenta({
  nome: 'conserva',
  modulo: 'acompanhamento',
  titulo: 'Obra de conserva: contratos, frentes, serviços, equipamentos, mapa da rodovia e medição',
  descricao:
    'Cadastro da obra de conserva (obras.definir_modalidade "conserva"; a empresa precisa da capacidade conserva). ' +
    'acao: contratos | contrato_salvar (sem id cria: numero) | contrato_excluir | frentes (com os serviços de cada ' +
    'uma) | frente_salvar (sem id cria: nome, layout, executor equipe|equipamento) | frente_excluir | ' +
    'frente_servicos (id da frente + servicos: troca a lista de serviços da frente) | servicos (os serviços com a ' +
    'forma de medir e as frentes) | servico_salvar (servico: cria ou altera o serviço lançável sem passar pelo ' +
    'orçamento: descricao, unidade e a forma de medir; preço de venda não entra aqui) | equipamentos | ' +
    'equipamento_salvar (sem id cria: veiculo_id da frota + apelido do campo, ex. "TP 01", e a equipe) | ' +
    'equipamento_excluir | planilha_exportar (a planilha de produção do contrato, "Produção diária <obra> ' +
    'contrato <número>.xlsx" em base64: uma aba por frente, com as colunas, fórmulas e totais do layout de cada ' +
    'frente; contrato pelo id ou pelo numero; de/ate opcionais) | planilha_importar (a planilha de produção do ' +
    'contrato em arquivo_base64 ou url: sem confirmar devolve a prévia, com as associações ' +
    'sugeridas aba → frente, BR → local, descrição → serviço e nome → equipe/equipamento, os totais da planilha ao ' +
    'lado dos recalculados e os problemas de cada linha; corrija as associações em mapeamento e confirme; grava ' +
    'por producao_salvar com origem importacao e devolve importacao_id, que producao.desfazer_importacao desfaz). ' +
    'Forma de medir (modo_medicao): quantidade (digitada), extensao (posição final − ' +
    'inicial), extensao_largura (× largura), dimensoes (comprimento × largura × espessura), contagem (digitada, ' +
    'com posição e lado); medida_fator leva metros, m² ou m³ à unidade do serviço (ha 0.0001, km 0.001, t 2.4). ' +
    'layout é o desenho da aba na planilha de produção; serviço por contagem numa aba de extensão leva a ' +
    'quantidade na coluna de produção (sem ela, a importação conta 1 por linha). O lançamento é em producao. ' +
    'Mapa e medição: memoria (trecho_id opcional: as faixas de área por km e lado, com o resumo) | memoria_salvar ' +
    '(trecho_id + linhas: um km por linha com a área de cada lado; substituir, padrão true, troca a memória do ' +
    'local nos serviços que vieram — pede confirmação) | mapa (trecho_id + filtro: o local em faixas × lados com o ' +
    'executado pela união das faixas lançadas, a área da memória coberta, o % coberto, a última execução, os ' +
    'lançamentos e a quantidade por unidade — reincidência dos remendos; faixas: com_lancamento (padrão), todas ou ' +
    'nenhuma; ordem km ou lancamentos; limite_faixas) | precos (contrato_id ou numero opcional) | precos_salvar ' +
    '(contrato + itens: preço unitário por serviço com vigência) | medicao (contrato + de/ate: a medição calculada, ' +
    'sem gravar) | medicoes (as gravadas; medicao_id dá uma com o retrato) | medicao_salvar (medicao: { id? | ' +
    'contrato_id, periodo_inicio?, periodo_fim, obs?, dias_uteis? }) | medicao_fechar (medicao_id; sem confirmar devolve a ' +
    'prévia: fechada, trava os lançamentos do contrato no período e os preços que ela usou) | medicao_reabrir ' +
    '(medicao_id; só a última fechada do contrato) | medicao_excluir (medicao_id; aberta) | medicao_xlsx ' +
    '(medicao_id: o boletim de medição em base64, "Boletim de medição <obra> contrato <n> nº <x>.xlsx", com a aba ' +
    'Boletim e uma aba de memória por serviço com os lançamentos do período; a fechada sai do retrato do ' +
    'fechamento, a aberta da conta da hora; contrato por disponibilidade sai no desenho do boletim do cliente: Planilha, ' +
    'Memoria com a presença, extras, materiais e rateios). ' +
    'Contrato por disponibilidade (só na empresa com a capacidade conserva_disponibilidade, que a IA não liga; ' +
    'forma_medicao "disponibilidade"; contrato_salvar aceita forma_medicao, ' +
    'bdi_materiais 0–1, peso_sabado/peso_domingo/peso_feriado, medicao_numero_inicial e rateio_municipio ' +
    'percentual|producao): cada item é pessoa, equipamento ou kit com preço por mês; quantidade do período = soma da ' +
    'presença × peso do dia ÷ dias úteis do período; valor = quantidade × preço; extras (equipes à parte) e materiais ' +
    '(custo × (1 + BDI)) entram como EXTRA. itens_medicao (contrato: grupos com os itens) | itens_medicao_salvar ' +
    '(contrato + grupos_medicao) | presenca (contrato + de/ate) | presenca_salvar (contrato + presenca: [{ item_id, dia, ' +
    'quantidade, peso? }]) | presenca_preencher (contrato + de/ate, itens opcionais: a equipe completa nos dias úteis ' +
    'vazios; sobrescrever troca também os lançados) | materiais (contrato + de/ate) | materiais_salvar (contrato + ' +
    'materiais) | rateio (contrato: as linhas do rateio por município) | rateio_salvar (contrato + rateio: { modo?, ' +
    'linhas? }, linhas trocam todas) | bm_importar (contrato + arquivo_base64 ou url do boletim do cliente: sem ' +
    'confirmar devolve a prévia com os totais lidos e os do arquivo; com confirmar grava itens, orçamento, presença, ' +
    'materiais e a medição do período; acumulado_inicial grava o acumulado anterior como saldo inicial, só no primeiro ' +
    'boletim) | painel (o painel dos contratos por disponibilidade: medido × contratado, prazo, ritmo, prévia do mês, ' +
    'mobilização por grupo, extras, produção das equipes, alertas e demandas; ate opcional). frente_salvar aceita ' +
    'meta_diaria por lado ({"LD":960,"CC":5694,"LE":1248}, na unidade da forma de medir).',
  entrada: {
    acao: z.enum([
      'contratos',
      'contrato_salvar',
      'contrato_excluir',
      'frentes',
      'frente_salvar',
      'frente_excluir',
      'frente_servicos',
      'servicos',
      'servico_salvar',
      'equipamentos',
      'equipamento_salvar',
      'equipamento_excluir',
      'planilha_exportar',
      'planilha_importar',
      'memoria',
      'memoria_salvar',
      'mapa',
      'precos',
      'precos_salvar',
      'medicao',
      'medicoes',
      'medicao_salvar',
      'medicao_fechar',
      'medicao_reabrir',
      'medicao_excluir',
      'medicao_xlsx',
      'itens_medicao',
      'itens_medicao_salvar',
      'presenca',
      'presenca_salvar',
      'presenca_preencher',
      'materiais',
      'materiais_salvar',
      'rateio',
      'rateio_salvar',
      'bm_importar',
      'painel'
    ]),
    obra_id: OBRA,
    id: z
      .string()
      .uuid()
      .optional()
      .describe(
        'contrato, frente ou equipamento, conforme a ação (sem id, salvar cria); nas ações planilha_*, o contrato'
      ),
    numero: z
      .string()
      .optional()
      .describe(
        'contrato: número, único na obra (nas ações planilha_*, precos*, medicao e medicoes, serve no lugar do id do contrato)'
      ),
    nome: z.string().nullable().optional().describe('contrato ou frente'),
    cliente: z.string().nullable().optional(),
    vigencia_inicio: DATA.nullable().optional(),
    vigencia_fim: DATA.nullable().optional(),
    ativo: z.boolean().optional().describe('contrato ou equipamento'),
    ordem: z.number().int().optional(),
    contrato_id: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .describe('frente: o contrato dela; precos*, medicao, medicoes e medicao_salvar: o contrato'),
    meta_diaria: z
      .union([META_DIARIA, z.number().positive()])
      .nullable()
      .optional()
      .describe(
        'frente: meta por dia de trabalho por lado, na unidade da forma de medir (m² na área, m na extensão); um número vira o total'
      ),
    layout: LAYOUT.optional(),
    executor: z
      .enum(['equipe', 'equipamento'])
      .optional()
      .describe('frente: o lançamento escolhe a equipe ou o equipamento (a equipe vem dele)'),
    ativa: z.boolean().optional().describe('frente'),
    servicos: z
      .array(SERVICO_DA_FRENTE)
      .optional()
      .describe(
        'frente_servicos: ids dos serviços (item do orçamento), na ordem, ou objetos com rotulo'
      ),
    servico: SERVICO.optional(),
    veiculo_id: z.string().uuid().optional().describe('equipamento: veículo da frota da empresa'),
    apelido: z.string().optional().describe('equipamento: como o campo o chama nesta obra'),
    equipe_id: z.string().uuid().nullable().optional().describe('equipamento: a equipe dele'),
    de: DATA.optional().describe(
      'planilha_exportar: primeiro dia (sem ele, desde o começo); medicao: o início do período'
    ),
    ate: DATA.optional().describe('planilha_exportar: último dia; medicao: o fim do período'),
    trecho_id: z
      .string()
      .uuid()
      .optional()
      .describe('memoria, memoria_salvar e mapa: o local (eixo)'),
    linhas: z.array(LINHA_MEMORIA).optional().describe('memoria_salvar'),
    substituir: z
      .boolean()
      .optional()
      .describe('memoria_salvar: troca a memória do local nos serviços das linhas (padrão true)'),
    filtro: FILTRO_MAPA.optional().describe('mapa'),
    faixas: z
      .enum(['com_lancamento', 'todas', 'nenhuma'])
      .optional()
      .describe(
        'mapa: com_lancamento (padrão: só as faixas e lados com lançamento), todas (a grade inteira, grande em local longo) ou nenhuma (só os totais)'
      ),
    ordem_faixas: z
      .enum(['km', 'lancamentos'])
      .optional()
      .describe('mapa: em ordem de km (padrão) ou das faixas com mais lançamentos (reincidência)'),
    limite_faixas: z.number().int().min(1).max(5000).optional().describe('mapa: padrão 300'),
    itens: z.array(PRECO).optional().describe('precos_salvar'),
    medicao_id: z
      .string()
      .uuid()
      .optional()
      .describe('medicoes, medicao_fechar, medicao_reabrir, medicao_excluir, medicao_xlsx'),
    medicao: MEDICAO.optional().describe('medicao_salvar'),
    forma_medicao: z
      .enum(['producao', 'disponibilidade'])
      .optional()
      .describe(
        'contrato_salvar: producao (quantidade lançada × preço) ou disponibilidade (presença; só com a capacidade conserva_disponibilidade da empresa)'
      ),
    bdi_materiais: z.number().min(0).max(9.99).optional().describe('contrato_salvar: BDI dos materiais, 0 a 1 (0.6523)'),
    peso_sabado: z.number().positive().optional().describe('contrato_salvar: padrão 1.5'),
    peso_domingo: z.number().positive().optional().describe('contrato_salvar: padrão 2'),
    peso_feriado: z.number().positive().optional().describe('contrato_salvar: padrão 2'),
    medicao_numero_inicial: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('contrato_salvar: o número da primeira medição feita no sistema (continua a numeração do cliente)'),
    rateio_municipio: z.enum(['percentual', 'producao']).optional().describe('contrato_salvar'),
    grupos_medicao: z.array(GRUPO_DISP).optional().describe('itens_medicao_salvar'),
    presenca: z.array(PRESENCA).optional().describe('presenca_salvar'),
    itens_presenca: z
      .array(z.string().uuid())
      .optional()
      .describe('presenca_preencher: só estes itens (sem ele, todos os ativos)'),
    sobrescrever: z.boolean().optional().describe('presenca_preencher: troca também os dias já lançados'),
    materiais: z.array(MATERIAL).optional().describe('materiais_salvar'),
    rateio: z
      .object({
        modo: z.enum(['percentual', 'producao']).optional(),
        linhas: z.array(RATEIO_LINHA).optional()
      })
      .strict()
      .optional()
      .describe('rateio_salvar'),
    acumulado_inicial: z
      .boolean()
      .optional()
      .describe('bm_importar: grava o acumulado anterior do boletim como saldo inicial dos itens (primeiro boletim)'),
    orcamento: z
      .boolean()
      .optional()
      .describe('bm_importar: cria a etapa e as receitas do contrato no orçamento (padrão true)'),
    ...ARQUIVO,
    mapeamento: z
      .object({
        abas: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe('nome da aba → frente_id (null = a aba fica de fora)'),
        locais: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe('texto da BR → trecho_id'),
        servicos: z
          .record(z.string(), z.string().uuid().nullable())
          .optional()
          .describe(
            'chave "frente_id::descrição" (vem na prévia) → item_orcamentario_id (null = fora)'
          ),
        executores: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe(
            'chave do nome (vem na prévia) → "equipe:<id>" ou "equipamento:<id>" (null = sem equipe)'
          ),
        executor_padrao: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe('nome da aba → "equipe:<id>" ou "equipamento:<id>" das linhas sem equipe')
      })
      .optional()
      .describe('planilha_importar: correções das associações sugeridas na prévia'),
    confirmar: CONFIRMAR
  },
  destrutiva: true,
  cobre: {
    tabelas: [
      'obra_contrato',
      'obra_frente',
      'obra_frente_servico',
      'obra_equipamento',
      'obra_trecho_memoria',
      'obra_contrato_item',
      'obra_medicao',
      'contrato_medicao_grupo',
      'contrato_medicao_item',
      'contrato_presenca',
      'contrato_material',
      'obra_contrato_rateio'
    ],
    rpcs: [
      'conserva_frente_servicos_salvar',
      'conserva_servico_salvar',
      'producao_salvar',
      'trecho_memoria_salvar',
      'conserva_mapa',
      'contrato_precos_salvar',
      'conserva_medicao',
      'medicao_salvar',
      'medicao_fechar',
      'medicao_reabrir',
      'contrato_medicao_itens_salvar',
      'contrato_presenca_salvar',
      'contrato_presenca_preencher',
      'contrato_material_salvar',
      'contrato_rateio_salvar',
      'contrato_bm_importar',
      'conserva_painel'
    ]
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    const daObra = [eq('obra_id', a.obra_id)]
    /** O contrato pelo id (contrato_id) ou pelo número. */
    const contratoDe = async (): Promise<string> => {
      if (a.contrato_id) return a.contrato_id
      if (a.numero) {
        const [c] = await ler<{ id: string }>('obra_contrato', {
          colunas: 'id, numero',
          filtros: [...daObra, eq('numero', a.numero.trim())]
        })
        if (c) return c.id
        throw new Error(`Contrato ${a.numero} não encontrado nesta obra.`)
      }
      throw new Error(`A ação "${a.acao}" precisa do contrato: contrato_id ou numero.`)
    }
    const medicaoDa = async (medicaoId: string) => {
      const [m] = await ler<{
        id: string
        contrato_id: string
        contrato_numero: string
        numero: number
        periodo_inicio: string
        periodo_fim: string
        situacao: string
      }>('vw_obra_medicao', { colunas: COLUNAS_MEDICAO, filtros: [...daObra, eq('id', medicaoId)] })
      if (!m) throw new Error('Medição não encontrada nesta obra.')
      return m
    }
    switch (a.acao) {
      // ── contratos ──
      case 'contratos':
        return ler('obra_contrato', {
          filtros: daObra,
          ordem: [{ coluna: 'ordem' }, { coluna: 'numero' }]
        })
      case 'contrato_salvar': {
        const p = campos(a, [
          'numero',
          'nome',
          'cliente',
          'vigencia_inicio',
          'vigencia_fim',
          'ativo',
          'ordem',
          'forma_medicao',
          'bdi_materiais',
          'peso_sabado',
          'peso_domingo',
          'peso_feriado',
          'medicao_numero_inicial',
          'rateio_municipio'
        ])
        if (a.id)
          return (await gravar('obra_contrato', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_contrato', 'insert', {
            ...p,
            obra_id: a.obra_id,
            numero: exigir(a.numero, 'numero', a.acao).trim()
          })
        )[0]
      }
      case 'contrato_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir contrato', {
          id: id(),
          frentes_que_ficam_sem_contrato: await contar('obra_frente', [eq('contrato_id', id())])
        })
        if (pedido) return pedido
        await gravar('obra_contrato', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }

      // ── frentes ──
      case 'frentes': {
        const [frentes, servicos] = await Promise.all([
          ler<{ id: string }>('obra_frente', {
            filtros: daObra,
            ordem: [{ coluna: 'ordem' }, { coluna: 'nome' }]
          }),
          ler<{ frente_id: string; item_orcamentario_id: string; rotulo: string | null }>(
            'obra_frente_servico',
            {
              colunas: 'frente_id, item_orcamentario_id, rotulo, ordem',
              filtros: daObra,
              ordem: [{ coluna: 'ordem' }, { coluna: 'item_orcamentario_id' }]
            }
          )
        ])
        return frentes.map((f) => ({
          ...f,
          servicos: servicos
            .filter((s) => s.frente_id === f.id)
            .map((s) => ({ item_orcamentario_id: s.item_orcamentario_id, rotulo: s.rotulo }))
        }))
      }
      case 'frente_salvar': {
        const p = campos(a, [
          'nome',
          'contrato_id',
          'layout',
          'executor',
          'ordem',
          'ativa',
          'meta_diaria'
        ])
        if (a.id) return (await gravar('obra_frente', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_frente', 'insert', {
            ...p,
            obra_id: a.obra_id,
            nome: exigir(a.nome, 'nome', a.acao).trim(),
            layout: exigir(a.layout, 'layout', a.acao)
          })
        )[0]
      }
      case 'frente_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir frente de serviço', {
          id: id(),
          servicos_na_frente: await contar('obra_frente_servico', [eq('frente_id', id())]),
          lancamentos_que_ficam_sem_frente: await contar('acompanhamento_producao', [
            eq('frente_id', id())
          ])
        })
        if (pedido) return pedido
        await gravar('obra_frente', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }
      case 'frente_servicos': {
        const lista = exigir(a.servicos, 'servicos', a.acao)
        const gravados = await rpc<number>('conserva_frente_servicos_salvar', {
          _frente_id: id(),
          _servicos: lista
        })
        return { frente_id: id(), servicos: gravados }
      }

      // ── serviços ──
      case 'servicos': {
        const [itens, pars, naFrente] = await Promise.all([
          ler<{ id: string }>('item_orcamentario', {
            colunas:
              'id, codigo, descricao, unidade_referencia, quantidade_referencia, servico:servico_id(codigo, unidade)',
            filtros: [
              ...daObra,
              eq('tipo', 'servico_grupo'),
              { coluna: 'indireto_id', op: 'is', valor: null },
              { coluna: 'servico_id', op: 'not_is', valor: null }
            ],
            ordem: [{ coluna: 'ordem' }, { coluna: 'codigo' }]
          }),
          ler<{ item_orcamentario_id: string }>('servico_parametro', { filtros: daObra }),
          ler<{ frente_id: string; item_orcamentario_id: string }>('obra_frente_servico', {
            colunas: 'frente_id, item_orcamentario_id',
            filtros: daObra,
            ordem: [{ coluna: 'frente_id' }]
          })
        ])
        const parDe = new Map(pars.map((p) => [p.item_orcamentario_id, p]))
        return itens.map((i) => ({
          ...i,
          parametro: parDe.get(i.id) ?? null,
          frentes: naFrente.filter((f) => f.item_orcamentario_id === i.id).map((f) => f.frente_id)
        }))
      }
      case 'servico_salvar': {
        const servico = exigir(a.servico, 'servico', a.acao)
        const item = await rpc<string>('conserva_servico_salvar', {
          _obra_id: a.obra_id,
          _servico: servico
        })
        return { id: item }
      }

      // ── equipamentos ──
      case 'equipamentos':
        return ler('obra_equipamento', {
          colunas:
            'id, apelido, ativo, equipe_id, veiculo_id, veiculo:veiculo_id(prefixo, placa, tipo, modelo), equipe:equipe_id(nome)',
          filtros: daObra,
          ordem: [{ coluna: 'apelido' }]
        })
      case 'equipamento_salvar': {
        const p = campos(a, ['veiculo_id', 'apelido', 'equipe_id', 'ativo'])
        if (a.id)
          return (await gravar('obra_equipamento', 'update', p, [eq('id', a.id), ...daObra]))[0]
        return (
          await gravar('obra_equipamento', 'insert', {
            ...p,
            obra_id: a.obra_id,
            veiculo_id: exigir(a.veiculo_id, 'veiculo_id', a.acao),
            apelido: exigir(a.apelido, 'apelido', a.acao).trim()
          })
        )[0]
      }
      case 'equipamento_excluir': {
        const pedido = pedirConfirmacao(a.confirmar, 'excluir equipamento da obra', {
          id: id(),
          lancamentos_que_ficam_sem_equipamento: await contar('acompanhamento_producao', [
            eq('equipamento_id', id())
          ])
        })
        if (pedido) return pedido
        await gravar('obra_equipamento', 'delete', null, [eq('id', id()), ...daObra])
        return { excluido: id() }
      }

      // ── planilha de produção do contrato ──
      case 'planilha_exportar': {
        const c = await dadosDoContrato(a.obra_id, a.id, a.numero)
        const linhas = c.frentes.length
          ? await ler<LinhaViewConserva>('vw_acompanhamento_producao_enriquecida', {
              colunas: COLUNAS_VIEW,
              filtros: [
                ...daObra,
                { coluna: 'frente_id', op: 'in', valor: c.frentes.map((f) => f.id) },
                ...(a.de ? [{ coluna: 'data', op: 'gte' as const, valor: a.de }] : []),
                ...(a.ate ? [{ coluna: 'data', op: 'lte' as const, valor: a.ate }] : [])
              ],
              ordem: [{ coluna: 'data' }],
              limite: 100_000
            })
          : []
        const toneladas = await toneladasDosLancamentos(linhas.map((l) => l.id))
        const r = await gerarPlanilhaConserva({
          obraCodigo: c.obraCodigo,
          contrato: { numero: c.contrato.numero, nome: c.contrato.nome },
          frentes: c.frentes.filter(
            (f) => f.ativa !== false || linhas.some((l) => l.frente_id === f.id)
          ),
          lancamentos: linhas.map((l) =>
            lancamentoDaView(
              { ...l, toneladas: toneladas.get(l.id) ?? null },
              c.frentes,
              c.servicos
            )
          ),
          locais: c.trechos.map(localDoTrecho)
        })
        return {
          arquivo: r.nomeArquivo,
          abas: r.abas.map((x) => ({ aba: x.nome, linhas: x.linhas.length })),
          lancamentos: linhas.length,
          base64: await blobBase64(r.blob)
        }
      }
      case 'planilha_importar': {
        let buf: Uint8Array
        if (a.arquivo_base64)
          buf = Buffer.from(a.arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64')
        else if (a.url) {
          const resp = await fetch(a.url)
          if (!resp.ok) throw new Error(`Não consegui baixar a planilha (${resp.status}).`)
          buf = new Uint8Array(await resp.arrayBuffer())
        } else throw new Error('Mande arquivo_base64 ou url.')
        const c = await dadosDoContrato(a.obra_id, a.id, a.numero)
        const [equipes, equipamentos] = await Promise.all([
          ler<{ id: string; nome: string }>('equipe', {
            colunas: 'id, nome',
            filtros: [...daObra, eq('ativo', true), eq('is_sistema', false)]
          }),
          ler<{ id: string; apelido: string; equipe_id: string | null; ativo: boolean }>(
            'obra_equipamento',
            { colunas: 'id, apelido, equipe_id, ativo', filtros: daObra }
          )
        ])
        const cadastro = cadastroDaImportacao({
          frentes: c.frentes,
          servicos: c.servicos,
          trechos: c.trechos,
          equipes,
          equipamentos
        })
        const abas = lerPlanilhaConserva(await abrirPlanilhaConserva(buf))
        const sugerido = sugerirMapeamento(abas, cadastro)
        const m = a.mapeamento
        const mapa: Mapeamento = completarServicos(abas, cadastro, {
          abas: { ...sugerido.abas, ...(m?.abas ?? {}) },
          locais: { ...sugerido.locais, ...(m?.locais ?? {}) },
          servicos: { ...sugerido.servicos, ...(m?.servicos ?? {}) },
          executores: { ...sugerido.executores, ...(m?.executores ?? {}) },
          executorPadrao: m?.executor_padrao ?? {}
        })
        const r = montarImportacao(abas, cadastro, mapa, {
          hojeISO: new Date().toISOString().slice(0, 10)
        })
        const registros = registrosDaImportacao(r, a.obra_id)
        const problemas = (tipo: 'erros' | 'avisos'): string[] =>
          r.lancamentos
            .filter((l) => l[tipo].length && (tipo === 'avisos' || !l.pular))
            .map(
              (l) =>
                `${l.aba} linha ${l.linha}${l.lado ? ` (${l.lado})` : ''}: ${l[tipo].join(' ')}`
            )
        const pedido = pedirConfirmacao(
          a.confirmar,
          'importar a planilha de produção da conserva',
          {
            contrato: c.contrato.numero,
            lancamentos_para_gravar: registros.length,
            recusados: r.lancamentos.filter((l) => l.erros.length && !l.pular).length,
            fora_da_importacao: r.lancamentos.filter((l) => l.pular).length,
            abas: abas.map((x) => ({
              aba: x.nome,
              layout: x.layout,
              linhas: x.linhas.length,
              fora: x.ignorada
            })),
            totais: r.totais,
            avisos_gerais: r.avisosGerais,
            mapeamento: mapa,
            erros: problemas('erros').slice(0, 200),
            avisos: problemas('avisos').slice(0, 200)
          }
        )
        if (pedido) return pedido
        if (!registros.length)
          throw new Error('Nenhum lançamento válido para gravar: confira a prévia.')
        const importacao_id = randomUUID()
        let inseridos = 0
        try {
          for (let i = 0; i < registros.length; i += 500) {
            const x = await rpc<{ ids: string[] }>('producao_salvar', {
              _registros: registros.slice(i, i + 500),
              _origem: 'importacao',
              _importacao_id: importacao_id
            })
            inseridos += x.ids.length
          }
        } catch (e) {
          // tudo ou nada: o que entrou nos lotes anteriores sai
          if (inseridos)
            await gravar('acompanhamento_producao', 'delete', null, [
              eq('importacao_id', importacao_id)
            ])
          throw e
        }
        return { inseridos, importacao_id, totais: r.totais }
      }

      // ── memória de quantidades e mapa da rodovia ──
      case 'memoria': {
        const linhas = await ler<{
          trecho_id: string
          item_orcamentario_id: string | null
          lado: string | null
          area_m2: number
          posicao_inicio_m: number
          posicao_fim_m: number
        }>('obra_trecho_memoria', {
          colunas:
            'id, trecho_id, item_orcamentario_id, lado, posicao_inicio_m, posicao_fim_m, area_m2, largura_m, rotulo, origem',
          filtros: [...daObra, ...(a.trecho_id ? [eq('trecho_id', a.trecho_id)] : [])],
          ordem: [{ coluna: 'trecho_id' }, { coluna: 'lado' }, { coluna: 'posicao_inicio_m' }]
        })
        const resumo = new Map<
          string,
          Record<string, unknown> & { area_m2: number; faixas: number }
        >()
        for (const l of linhas) {
          const k = `${l.trecho_id}|${l.item_orcamentario_id ?? ''}|${l.lado ?? ''}`
          const r = resumo.get(k) ?? {
            trecho_id: l.trecho_id,
            item_orcamentario_id: l.item_orcamentario_id,
            lado: l.lado,
            faixas: 0,
            area_m2: 0
          }
          r.faixas++
          r.area_m2 = Math.round((r.area_m2 + Number(l.area_m2)) * 1000) / 1000
          resumo.set(k, r)
        }
        return { resumo: [...resumo.values()], linhas }
      }
      case 'memoria_salvar': {
        const trecho = exigir(a.trecho_id, 'trecho_id', a.acao)
        const linhas = exigir(a.linhas, 'linhas', a.acao)
        const substituir = a.substituir ?? true
        if (substituir) {
          const gravadas = await contar('obra_trecho_memoria', [eq('trecho_id', trecho)])
          if (gravadas) {
            const pedido = pedirConfirmacao(
              a.confirmar,
              'substituir a memória de quantidades do local',
              {
                faixas_gravadas_no_local: gravadas,
                linhas_novas: linhas.length,
                aviso: linhas.length
                  ? 'As faixas do local nos serviços das linhas (a memória geral, se vier linha sem serviço) são trocadas pelas novas.'
                  : 'Lista vazia apaga a memória inteira do local.'
              }
            )
            if (pedido) return pedido
          }
        }
        const gravadas = await rpc<number>('trecho_memoria_salvar', {
          _trecho_id: trecho,
          _linhas: linhas,
          _substituir: substituir
        })
        return { trecho_id: trecho, gravadas }
      }
      case 'mapa': {
        const trecho = exigir(a.trecho_id, 'trecho_id', a.acao)
        const filtro = a.filtro ?? {}
        const m = await rpc<{ faixas: FaixaMapa[]; [k: string]: unknown }>('conserva_mapa', {
          _obra_id: a.obra_id,
          _trecho_id: trecho,
          _filtro: filtro
        })
        const modo = a.faixas ?? 'com_lancamento'
        let faixas = m.faixas
        if (modo === 'nenhuma') faixas = []
        else if (modo === 'com_lancamento')
          faixas = faixas
            .map((f) => ({ ...f, lados: f.lados.filter((l) => l.lancamentos > 0) }))
            .filter((f) => f.lados.length > 0)
        if (a.ordem_faixas === 'lancamentos')
          faixas = [...faixas].sort(
            (x, y) =>
              y.lados.reduce((s, l) => s + l.lancamentos, 0) -
                x.lados.reduce((s, l) => s + l.lancamentos, 0) || x.km_inicial - y.km_inicial
          )
        const limite = a.limite_faixas ?? 300
        return {
          ...m,
          faixas: faixas.slice(0, limite),
          faixas_no_mapa: m.faixas.length,
          faixas_devolvidas: Math.min(faixas.length, limite),
          faixas_modo: modo
        }
      }

      // ── preços e medição do contrato ──
      case 'precos': {
        const filtros = [...daObra]
        if (a.contrato_id || a.numero) filtros.push(eq('contrato_id', await contratoDe()))
        return ler('obra_contrato_item', {
          colunas:
            'id, contrato_id, item_orcamentario_id, preco_unitario, vigencia_inicio, ativo, contrato:contrato_id(numero), servico:item_orcamentario_id(codigo, descricao, unidade_referencia)',
          filtros,
          ordem: [
            { coluna: 'contrato_id' },
            { coluna: 'item_orcamentario_id' },
            { coluna: 'vigencia_inicio' }
          ]
        })
      }
      case 'precos_salvar': {
        const contrato = await contratoDe()
        const itens = exigir(a.itens, 'itens', a.acao)
        const remover = itens.filter((i) => i.remover).length
        if (remover) {
          const pedido = pedirConfirmacao(a.confirmar, 'remover preços do contrato', {
            precos_a_remover: remover,
            precos_a_gravar: itens.length - remover
          })
          if (pedido) return pedido
        }
        const precos = await rpc('contrato_precos_salvar', {
          _contrato_id: contrato,
          _itens: itens
        })
        return { contrato_id: contrato, precos }
      }
      case 'medicao': {
        const contrato = await contratoDe()
        const de = exigir(a.de, 'de', a.acao)
        const ate = exigir(a.ate, 'ate', a.acao)
        return rpc('conserva_medicao', {
          _obra_id: a.obra_id,
          _contrato_id: contrato,
          _de: de,
          _ate: ate
        })
      }
      case 'medicoes': {
        if (a.medicao_id) {
          const [m] = await ler('vw_obra_medicao', { filtros: [...daObra, eq('id', a.medicao_id)] })
          if (!m) throw new Error('Medição não encontrada nesta obra.')
          return m
        }
        const filtros = [...daObra]
        if (a.contrato_id || a.numero) filtros.push(eq('contrato_id', await contratoDe()))
        return ler('vw_obra_medicao', {
          colunas: COLUNAS_MEDICAO,
          filtros,
          ordem: [{ coluna: 'contrato_numero' }, { coluna: 'periodo_inicio' }]
        })
      }
      case 'medicao_salvar': {
        const dados: Record<string, unknown> = { ...exigir(a.medicao, 'medicao', a.acao) }
        if (!dados.id && !dados.contrato_id) dados.contrato_id = await contratoDe()
        const medicaoId = await rpc<string>('medicao_salvar', {
          _obra_id: a.obra_id,
          _dados: dados
        })
        return medicaoDa(medicaoId)
      }
      case 'medicao_fechar': {
        const medicaoId = exigir(a.medicao_id, 'medicao_id', a.acao)
        const m = await medicaoDa(medicaoId)
        if (m.situacao === 'aberta') {
          const previa = await rpc<{
            totais: unknown
            avisos: string[]
            itens: Record<string, unknown>[]
          }>('conserva_medicao', {
            _obra_id: a.obra_id,
            _contrato_id: m.contrato_id,
            _de: m.periodo_inicio,
            _ate: m.periodo_fim
          })
          const pedido = pedirConfirmacao(a.confirmar, 'fechar a medição', {
            medicao: `nº ${m.numero} do contrato ${m.contrato_numero}`,
            periodo: { de: m.periodo_inicio, ate: m.periodo_fim },
            totais: previa.totais,
            avisos: previa.avisos,
            itens: previa.itens.map((i) => ({
              descricao: i.descricao,
              unidade: i.unidade,
              quantidade_periodo: i.quantidade_periodo,
              valor_periodo: i.valor_periodo,
              valor_acumulado: i.valor_acumulado,
              aviso: i.aviso
            })),
            aviso:
              'Fechada, a medição grava o retrato dos valores e trava os lançamentos do contrato com data no período (incluir, alterar e excluir) e os preços que ela usou, até ser reaberta.'
          })
          if (pedido) return pedido
        }
        return rpc('medicao_fechar', { _medicao_id: medicaoId })
      }
      case 'medicao_reabrir':
        return rpc('medicao_reabrir', { _medicao_id: exigir(a.medicao_id, 'medicao_id', a.acao) })
      case 'medicao_excluir': {
        const medicaoId = exigir(a.medicao_id, 'medicao_id', a.acao)
        const m = await medicaoDa(medicaoId)
        const pedido = pedirConfirmacao(a.confirmar, 'excluir a medição', {
          medicao: `nº ${m.numero} do contrato ${m.contrato_numero}`,
          periodo: { de: m.periodo_inicio, ate: m.periodo_fim },
          situacao: m.situacao,
          aviso:
            m.situacao === 'fechada'
              ? 'A medição está fechada: reabra-a antes de excluir (o banco recusa).'
              : undefined
        })
        if (pedido) return pedido
        await gravar('obra_medicao', 'delete', null, [eq('id', medicaoId), ...daObra])
        return { excluida: medicaoId }
      }
      case 'medicao_xlsx': {
        const medicaoId = exigir(a.medicao_id, 'medicao_id', a.acao)
        const [m] = await ler<Record<string, unknown>>('vw_obra_medicao', {
          filtros: [...daObra, eq('id', medicaoId)]
        })
        if (!m) throw new Error('Medição não encontrada nesta obra.')
        // contrato por disponibilidade: o boletim no desenho do cliente (Planilha, Memoria com a presença, extras…)
        if ((m as { forma_medicao?: string }).forma_medicao === 'disponibilidade') {
          const md = m as unknown as {
            contrato_id: string
            numero: number
            situacao: 'aberta' | 'fechada'
            periodo_inicio: string
            periodo_fim: string
            itens: MedicaoDisponibilidade['itens'] | null
            resumo: Omit<MedicaoDisponibilidade, 'itens'> | null
          }
          const disp: MedicaoDisponibilidade =
            md.situacao === 'fechada' && md.resumo
              ? { ...md.resumo, itens: md.itens ?? [] }
              : await rpc<MedicaoDisponibilidade>('conserva_medicao', {
                  _obra_id: a.obra_id,
                  _contrato_id: md.contrato_id,
                  _de: md.periodo_inicio,
                  _ate: md.periodo_fim
                })
          const [obra] = await ler<{ codigo: string | null; nome: string }>('obras', {
            colunas: 'id, codigo, nome',
            filtros: [eq('id', a.obra_id)]
          })
          const [presenca, rateio] = await Promise.all([
            ler<{ item_id: string; dia: string; quantidade: number; peso: number | null }>('contrato_presenca', {
              colunas: 'item_id, dia, quantidade, peso',
              filtros: [
                eq('contrato_id', md.contrato_id),
                { coluna: 'dia', op: 'gte', valor: md.periodo_inicio },
                { coluna: 'dia', op: 'lte', valor: md.periodo_fim }
              ],
              ordem: [{ coluna: 'item_id' }, { coluna: 'dia' }],
              limite: 100_000
            }),
            disp.contrato.rateio_municipio === 'producao'
              ? ler<{
                  municipio: string
                  rodovia: string | null
                  centro_custo: string | null
                  percentual: number | null
                  trecho_id: string | null
                  km_inicial: number | null
                  km_final: number | null
                }>('obra_contrato_rateio', {
                  filtros: [eq('contrato_id', md.contrato_id)],
                  ordem: [{ coluna: 'ordem' }]
                })
              : Promise.resolve(null)
          ])
          const num = (v: unknown): number | null => (v == null ? null : Number(v))
          const buf = await gerarBmBuffer(
            disp,
            {
              obra: { codigo: obra?.codigo ?? null, nome: obra?.nome ?? 'Obra' },
              numero: md.numero,
              situacao: md.situacao
            },
            {
              presenca: presenca.length
                ? presenca.map((x) => ({ ...x, quantidade: Number(x.quantidade), peso: num(x.peso) }))
                : null,
              rateio: rateio
                ? rateio.map((l) => ({
                    ...l,
                    percentual: num(l.percentual),
                    km_inicial: num(l.km_inicial),
                    km_final: num(l.km_final)
                  }))
                : null
            }
          )
          return {
            arquivo: nomeArquivoBm(disp, md.numero),
            situacao: md.situacao,
            total_periodo: disp.totais.valor_periodo,
            extra_periodo: disp.totais.extra_periodo,
            dias_com_presenca: new Set(presenca.map((x) => x.dia)).size,
            base64: Buffer.from(buf).toString('base64')
          }
        }
        const med = m as unknown as {
          contrato_id: string
          contrato_numero: string | null
          contrato_nome: string | null
          numero: number
          situacao: 'aberta' | 'fechada'
          periodo_inicio: string
          periodo_fim: string
          fechada_em: string | null
          fechada_por_nome: string | null
          alterada_em: string | null
          itens: BoletimMedicao['itens'] | null
          resumo: {
            contrato?: { numero: string; nome: string | null; cliente: string | null }
            totais: BoletimMedicao['totais']
            avisos?: string[]
            calculado_em?: string
            fechada_por_nome?: string | null
          } | null
        }
        // a fechada sai do retrato; a aberta, da conta da hora
        const calc =
          med.situacao === 'fechada' && med.itens && med.resumo
            ? null
            : await rpc<{
                contrato: { numero: string; nome: string | null; cliente: string | null }
                itens: BoletimMedicao['itens']
                totais: BoletimMedicao['totais']
                avisos: string[]
                calculado_em: string
              }>('conserva_medicao', {
                _obra_id: a.obra_id,
                _contrato_id: med.contrato_id,
                _de: med.periodo_inicio,
                _ate: med.periodo_fim
              })
        const [obra] = await ler<{ codigo: string | null; nome: string }>('obras', {
          colunas: 'id, codigo, nome',
          filtros: [eq('id', a.obra_id)]
        })
        const [contrato] = await ler<{
          numero: string
          nome: string | null
          cliente: string | null
          vigencia_inicio: string | null
          vigencia_fim: string | null
        }>('obra_contrato', {
          colunas: 'id, numero, nome, cliente, vigencia_inicio, vigencia_fim',
          filtros: [eq('id', med.contrato_id)]
        })
        const itens = calc ? calc.itens : med.itens!
        // a memória: os lançamentos do contrato no período (a regra do contrato do lançamento precisa das frentes)
        const [frentes, fs, trechos] = await Promise.all([
          ler<{ id: string; contrato_id: string | null }>('obra_frente', {
            colunas: 'id, contrato_id',
            filtros: daObra
          }),
          ler<{ frente_id: string; item_orcamentario_id: string }>('obra_frente_servico', {
            colunas: 'frente_id, item_orcamentario_id',
            filtros: daObra
          }),
          ler<TrechoBanco>('obra_trecho', {
            colunas:
              'id, nome, tipo, comprimento_m, unidade_espaco_padrao, unidade_custom_divisor_m, marcador_valor_inicial, geometry_sentido, lado_rotulos',
            filtros: daObra
          })
        ])
        const comLanc = itens.filter((i) => i.lancamentos_periodo > 0).map((i) => i.item_orcamentario_id)
        const linhas = comLanc.length
          ? await ler<Record<string, unknown>>('vw_acompanhamento_producao_enriquecida', {
              colunas: COLUNAS_MEMORIA_BOLETIM,
              filtros: [
                ...daObra,
                { coluna: 'item_orcamentario_id', op: 'in', valor: comLanc },
                { coluna: 'data', op: 'gte', valor: med.periodo_inicio },
                { coluna: 'data', op: 'lte', valor: med.periodo_fim }
              ],
              ordem: [{ coluna: 'data' }],
              limite: 100_000
            })
          : []
        const lancamentos = frentes.length
          ? lancamentosDoBoletim(linhas, {
              contratoId: med.contrato_id,
              vigencia: {
                inicio: contrato?.vigencia_inicio ?? null,
                fim: contrato?.vigencia_fim ?? null
              },
              frentes: frentes.map((f) => ({
                ...f,
                servicos: fs.filter((x) => x.frente_id === f.id)
              })),
              locais: trechos.map(localDoTrecho)
            })
          : null
        const c = calc?.contrato ?? med.resumo?.contrato
        const b: BoletimMedicao = {
          obra: { codigo: obra?.codigo ?? null, nome: obra?.nome ?? 'Obra' },
          contrato: {
            numero: c?.numero ?? med.contrato_numero ?? contrato?.numero ?? '',
            nome: c?.nome ?? med.contrato_nome ?? contrato?.nome ?? null,
            cliente: c?.cliente ?? contrato?.cliente ?? null
          },
          numero: med.numero,
          situacao: calc ? 'aberta' : 'fechada',
          periodo_inicio: med.periodo_inicio,
          periodo_fim: med.periodo_fim,
          fechada_em: calc ? null : med.fechada_em,
          fechada_por_nome: calc ? null : (med.fechada_por_nome ?? med.resumo?.fechada_por_nome ?? null),
          calculado_em: calc ? calc.calculado_em : (med.resumo?.calculado_em ?? med.fechada_em),
          alterada_em: calc ? null : med.alterada_em,
          itens,
          totais: calc ? calc.totais : med.resumo!.totais,
          avisos: calc ? calc.avisos : (med.resumo?.avisos ?? []),
          lancamentos
        }
        const arquivo = nomeArquivoBoletim(b.obra.codigo, b.contrato.numero, b.numero)
        return {
          arquivo,
          situacao: b.situacao,
          total_periodo: b.totais.valor_periodo,
          abas_de_memoria: lancamentos
            ? itens.filter((i) => (lancamentos[i.item_orcamentario_id] ?? []).length || i.lancamentos_periodo > 0).length
            : 0,
          base64: await blobBase64(gerarBoletimXlsx(b))
        }
      }
      // ── medição por disponibilidade ──
      case 'itens_medicao': {
        const contrato = await contratoDe()
        const [grupos, itens] = await Promise.all([
          ler<{ id: string }>('contrato_medicao_grupo', {
            filtros: [eq('contrato_id', contrato)],
            ordem: [{ coluna: 'extra' }, { coluna: 'ordem' }, { coluna: 'nome' }]
          }),
          ler<{ grupo_id: string }>('contrato_medicao_item', {
            filtros: [eq('contrato_id', contrato)],
            ordem: [{ coluna: 'ordem' }, { coluna: 'id' }],
            limite: 100_000
          })
        ])
        return {
          contrato_id: contrato,
          grupos: grupos.map((g) => ({ ...g, itens: itens.filter((i) => i.grupo_id === g.id) }))
        }
      }
      case 'itens_medicao_salvar': {
        const contrato = await contratoDe()
        const grupos = exigir(a.grupos_medicao, 'grupos_medicao', a.acao)
        const remover =
          grupos.filter((g) => g.remover).length +
          grupos.reduce((s, g) => s + (g.itens ?? []).filter((i) => i.remover).length, 0)
        if (remover) {
          const pedido = pedirConfirmacao(a.confirmar, 'remover grupos ou itens da medição', {
            grupos_a_remover: grupos.filter((g) => g.remover).map((g) => g.nome ?? g.id),
            itens_a_remover: grupos.flatMap((g) =>
              (g.itens ?? []).filter((i) => i.remover).map((i) => i.codigo ?? i.descricao ?? i.id)
            ),
            aviso: 'Sai com a presença dos itens; medição fechada guarda o retrato e não muda.'
          })
          if (pedido) return pedido
        }
        return rpc('contrato_medicao_itens_salvar', { _contrato_id: contrato, _dados: { grupos } })
      }
      case 'presenca': {
        const contrato = await contratoDe()
        return ler('contrato_presenca', {
          colunas: 'item_id, dia, quantidade, peso',
          filtros: [
            eq('contrato_id', contrato),
            { coluna: 'dia', op: 'gte', valor: exigir(a.de, 'de', a.acao) },
            { coluna: 'dia', op: 'lte', valor: exigir(a.ate, 'ate', a.acao) }
          ],
          ordem: [{ coluna: 'item_id' }, { coluna: 'dia' }],
          limite: 100_000
        })
      }
      case 'presenca_salvar': {
        const contrato = await contratoDe()
        return rpc('contrato_presenca_salvar', {
          _contrato_id: contrato,
          _linhas: exigir(a.presenca, 'presenca', a.acao)
        })
      }
      case 'presenca_preencher': {
        const contrato = await contratoDe()
        if (a.sobrescrever) {
          const pedido = pedirConfirmacao(a.confirmar, 'preencher a presença por cima da lançada', {
            de: a.de,
            ate: a.ate,
            aviso: 'Os dias úteis do período ficam com a equipe completa, inclusive os que já tinham presença lançada.'
          })
          if (pedido) return pedido
        }
        return rpc('contrato_presenca_preencher', {
          _contrato_id: contrato,
          _de: exigir(a.de, 'de', a.acao),
          _ate: exigir(a.ate, 'ate', a.acao),
          _itens: a.itens_presenca ?? null,
          _sobrescrever: a.sobrescrever ?? false
        })
      }
      case 'materiais': {
        const contrato = await contratoDe()
        const filtros = [eq('contrato_id', contrato)]
        if (a.de) filtros.push({ coluna: 'data', op: 'gte', valor: a.de })
        if (a.ate) filtros.push({ coluna: 'data', op: 'lte', valor: a.ate })
        return ler('contrato_material', { filtros, ordem: [{ coluna: 'data' }, { coluna: 'id' }] })
      }
      case 'materiais_salvar': {
        const contrato = await contratoDe()
        const itens = exigir(a.materiais, 'materiais', a.acao)
        const remover = itens.filter((i) => i.remover).length
        if (remover) {
          const pedido = pedirConfirmacao(a.confirmar, 'remover materiais', {
            materiais_a_remover: remover,
            materiais_a_gravar: itens.length - remover
          })
          if (pedido) return pedido
        }
        return rpc('contrato_material_salvar', { _contrato_id: contrato, _itens: itens })
      }
      case 'rateio': {
        const contrato = await contratoDe()
        return ler('obra_contrato_rateio', {
          filtros: [eq('contrato_id', contrato)],
          ordem: [{ coluna: 'ordem' }]
        })
      }
      case 'rateio_salvar': {
        const contrato = await contratoDe()
        const r = exigir(a.rateio, 'rateio', a.acao)
        if (r.linhas) {
          const pedido = pedirConfirmacao(a.confirmar, 'trocar o rateio por município', {
            linhas_atuais: await contar('obra_contrato_rateio', [eq('contrato_id', contrato)]),
            linhas_novas: r.linhas.length,
            soma_percentual: r.linhas.reduce((s, l) => s + (l.percentual ?? 0), 0)
          })
          if (pedido) return pedido
        }
        return rpc('contrato_rateio_salvar', { _contrato_id: contrato, _dados: r })
      }
      case 'bm_importar': {
        const contrato = await contratoDe()
        let buf: Uint8Array
        if (a.arquivo_base64) buf = Buffer.from(a.arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64')
        else if (a.url) {
          const resp = await fetch(a.url)
          if (!resp.ok) throw new Error(`Não consegui baixar a planilha (${resp.status}).`)
          buf = new Uint8Array(await resp.arrayBuffer())
        } else throw new Error('Mande arquivo_base64 ou url.')
        const b = await lerBoletimBm(buf)
        const doContrato = b.grupos.filter((g) => !g.extra)
        const extras = b.grupos.filter((g) => g.extra)
        const pedido = pedirConfirmacao(a.confirmar, 'importar o boletim do cliente', {
          contrato_do_arquivo: b.contrato,
          periodo: b.periodo,
          grupos: doContrato.length,
          itens: doContrato.reduce((s, g) => s + g.itens.length, 0),
          equipes_extras: extras.length,
          itens_extras: extras.reduce((s, g) => s + g.itens.length, 0),
          materiais: b.materiais.length,
          totais_lidos: b.totais,
          totais_do_arquivo: b.totais_boletim,
          rateio_por_municipio: b.rateio ? { modo: b.rateio.modo, linhas: b.rateio.linhas.length } : null,
          avisos: b.avisos,
          aviso:
            'Grava os grupos e itens (e, com orcamento, a etapa e as receitas do contrato no orçamento), a presença e ' +
            'os materiais do período e cria a medição dele (aberta). acumulado_inicial: true grava o acumulado anterior ' +
            'como saldo inicial (só no primeiro boletim lançado). O rateio por município não muda: use rateio_salvar.'
        })
        if (pedido) return pedido
        return rpc('contrato_bm_importar', {
          _contrato_id: contrato,
          _dados: payloadImportacao(b, {
            acumuladoInicial: a.acumulado_inicial ?? false,
            orcamento: a.orcamento ?? true
          })
        })
      }
      case 'painel':
        return rpc('conserva_painel', { _obra_id: a.obra_id, _ate: a.ate ?? null })
    }
  }
})

const COLUNAS_VIEW =
  'id, data, item_orcamentario_id, servico_nome, servico_grupo_descricao, qtd, trecho_id, posicao_inicio_m, ' +
  'posicao_fim_m, estaca_inicial, estaca_final, frente_id, lado, faixa, comprimento_m, largura_m, espessura_m, ' +
  'chuva, obs, equipe_id, equipe_display_nome, equipamento_apelido'

/** O contrato (pelo id ou pelo número), as frentes dele com os serviços, os serviços da obra e os locais. */
async function dadosDoContrato(
  obraId: string,
  contratoId: string | undefined,
  numero: string | undefined
): Promise<{
  obraCodigo: string
  contrato: { id: string; numero: string; nome: string | null }
  frentes: FrenteBanco[]
  servicos: ServicoBanco[]
  trechos: TrechoBanco[]
}> {
  const daObra = [eq('obra_id', obraId)]
  const [contratos, obra, frentes, fs, itens, pars, trechos] = await Promise.all([
    ler<{ id: string; numero: string; nome: string | null }>('obra_contrato', {
      colunas: 'id, numero, nome',
      filtros: daObra
    }),
    ler<{ codigo: string }>('obras', { colunas: 'id, codigo', filtros: [eq('id', obraId)] }),
    ler<FrenteBanco & { contrato_id: string | null }>('obra_frente', {
      filtros: daObra,
      ordem: [{ coluna: 'ordem' }, { coluna: 'nome' }]
    }),
    ler<{ frente_id: string; item_orcamentario_id: string; rotulo: string | null }>(
      'obra_frente_servico',
      {
        colunas: 'frente_id, item_orcamentario_id, rotulo, ordem',
        filtros: daObra,
        ordem: [{ coluna: 'ordem' }, { coluna: 'item_orcamentario_id' }]
      }
    ),
    ler<{
      id: string
      descricao: string
      unidade_referencia: string | null
      servico: { unidade: string | null } | null
    }>('item_orcamentario', {
      colunas: 'id, descricao, unidade_referencia, servico:servico_id(unidade)',
      filtros: [
        ...daObra,
        eq('tipo', 'servico_grupo'),
        { coluna: 'servico_id', op: 'not_is', valor: null }
      ]
    }),
    ler<{
      item_orcamentario_id: string
      modo_medicao: ServicoBanco['modo_medicao']
      medida_fator: number
      controla_material: boolean
      material_recurso_id: string | null
      material_unidade: string | null
    }>('servico_parametro', {
      colunas:
        'item_orcamentario_id, modo_medicao, medida_fator, controla_material, material_recurso_id, material_unidade',
      filtros: daObra
    }),
    ler<TrechoBanco>('obra_trecho', { filtros: daObra })
  ])
  const contrato = contratos.find((x) =>
    contratoId ? x.id === contratoId : numero ? x.numero === numero.trim() : false
  )
  if (!contrato)
    throw new Error(
      `Informe o contrato (id ou numero). Contratos da obra: ${contratos.map((x) => x.numero).join(', ') || 'nenhum'}.`
    )
  const par = new Map(pars.map((p) => [p.item_orcamentario_id, p]))
  return {
    obraCodigo: obra[0]?.codigo ?? 'obra',
    contrato,
    frentes: frentes
      .filter((f) => f.contrato_id === contrato.id)
      .map((f) => ({
        ...f,
        servicos: fs
          .filter((x) => x.frente_id === f.id)
          .map(({ item_orcamentario_id, rotulo }) => ({ item_orcamentario_id, rotulo }))
      })),
    servicos: itens.map((i) => {
      const p = par.get(i.id)
      return {
        id: i.id,
        descricao: i.descricao,
        unidade: i.servico?.unidade ?? i.unidade_referencia,
        modo_medicao: p?.modo_medicao ?? 'quantidade',
        medida_fator: Number(p?.medida_fator ?? 1),
        controla_material: !!p?.controla_material,
        material_recurso_id: p?.material_recurso_id ?? null,
        material_unidade: p?.material_unidade ?? null
      }
    }),
    trechos
  }
}

/** Toneladas do material de cada lançamento (o "Toneladas real" da correção de patologias). */
async function toneladasDosLancamentos(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (let i = 0; i < ids.length; i += 100) {
    const ms = await ler<{
      producao_id: string
      quantidade: number | null
      unidade: string | null
    }>('acompanhamento_producao_material', {
      colunas: 'id, producao_id, quantidade, unidade',
      filtros: [{ coluna: 'producao_id', op: 'in', valor: ids.slice(i, i + 100) }]
    })
    for (const m of ms)
      if (m.quantidade != null && /^(t|ton|tonelada)s?$/i.test((m.unidade ?? '').trim()))
        out.set(m.producao_id, (out.get(m.producao_id) ?? 0) + Number(m.quantidade))
  }
  return out
}
