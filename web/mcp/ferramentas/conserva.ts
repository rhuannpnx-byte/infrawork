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
  comparar,
  faltas as faltasDaEquipe,
  lerJornadas,
  resumoDoDia,
  situacao as situacaoDaEquipe
} from '@/features/conserva/jornada/calculo'
import {
  duracao,
  efetivoS,
  lerExecucoes,
  paradoS,
  porEquipeEServico,
  produtividade,
  resumoDoPeriodo,
  situacao as situacaoDaExecucao
} from '@/features/conserva/execucao/calculo'
import { addDiasISO } from '@/lib/format/local-date'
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

const META_LADO = z.number().positive().optional()
const META_DIARIA = z
  .object({ LD: META_LADO, CC: META_LADO, LE: META_LADO, total: META_LADO })
  .strict()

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
    material_obrigatorio: z.boolean().optional(),
    material_pela_quantidade: z
      .boolean()
      .optional()
      .describe(
        'o material é lançado com a mesma quantidade do serviço (serviço medido na unidade do material, como a massa asfáltica em toneladas): ninguém digita, o banco grava'
      ),
    meta_diaria: z
      .union([META_DIARIA, z.number().positive()])
      .nullable()
      .optional()
      .describe(
        'meta por dia de trabalho, por lado ou total, na unidade da forma de medir (m² na área, m na extensão); um número vira o total; null apaga'
      )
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
  titulo: 'Obra de conserva: contratos, frentes, serviços, equipamentos e diagrama da rodovia',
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
    'Diagrama da rodovia: memoria (trecho_id opcional: as faixas de área por km e lado, com o resumo) | memoria_salvar ' +
    '(trecho_id + linhas: um km por linha com a área de cada lado; substituir, padrão true, troca a memória do ' +
    'local nos serviços que vieram — pede confirmação) | mapa (trecho_id + filtro: o local em faixas × lados com o ' +
    'executado pela união das faixas lançadas, a área da memória coberta, o % coberto, a última execução, os ' +
    'lançamentos e a quantidade por unidade — reincidência dos remendos; faixas: com_lancamento (padrão), todas ou ' +
    'nenhuma; ordem km ou lancamentos; limite_faixas). servico_salvar aceita ' +
    'meta_diaria por lado ({"LD":960,"CC":5694,"LE":1248}, na unidade da forma de medir) e ' +
    'material_pela_quantidade (o material controlado é lançado com a quantidade do serviço, sem digitar). ' +
    'frente_salvar aceita jornada_modo (empresa com a abertura de jornada): padrao (o efetivo vem com a composição ' +
    'do tipo e a equipe ajusta), zero (a equipe informa tudo a partir do zero) ou automatica (composição fixa: a ' +
    'equipe só tira a selfie). ' +
    'Abertura de jornada (empresa com a capacidade jornada_equipes): jornadas (dia, padrão hoje: cada equipe ativa ' +
    'com a situação — completa, com_faltas, trabalhou_sem_abrir, nao_abriu —, a hora, quem abriu, o local, o ' +
    'efetivo padrão × lançado e as faltas, a origem — app ou escritório — e a última edição, com o resumo do dia). ' +
    'A equipe abre a jornada no app, com a selfie; o escritório (quem gere o acompanhamento) lança a de quem não ' +
    'abriu e edita qualquer uma: jornada_salvar (equipe_id, dia — padrão hoje —, hora HH:MM obrigatória ao lançar, ' +
    'efetivo: [{categoria mao_de_obra|equipamento, descricao, quantidade inteira, padrao?}] — mande o efetivo todo, ' +
    'que substitui o anterior —, local_texto opcional, remover_foto; a foto só pela tela) | jornada_excluir (id da ' +
    'jornada; pede confirmação). Vale para qualquer dia passado e fica no histórico (equipe_jornada_historico, por ' +
    'consultar). O efetivo da jornada é o que o diário usa. ' +
    'Tempo de execução (empresa com a capacidade execucao_tarefas): a equipe inicia a tarefa no app (demanda, ' +
    'trecho programado ou serviço sem tarefa), pausa, retoma e finaliza; tempos (de/ate, padrão os últimos 7 dias, ' +
    'até 93: cada tarefa com a equipe, o serviço, a situação — andamento, pausada, finalizada —, o início e o fim, ' +
    'o tempo efetivo e o parado em segundos e por extenso, as pausas, a produção lançada e a produtividade por ' +
    'hora efetiva, com o resumo do período e por equipe e serviço) | tempo_ajustar (id da tarefa, iniciada_em, ' +
    'finalizada_em — null reabre —, pausas: [{de, ate}] em ISO com fuso; quem gere o acompanhamento; depois do ' +
    'ajuste o app não muda mais os horários) | tempo_excluir (id; pede confirmação; a produção e as fotos ficam).',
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
      'jornadas',
      'jornada_salvar',
      'jornada_excluir',
      'tempos',
      'tempo_ajustar',
      'tempo_excluir'
    ]),
    obra_id: OBRA,
    id: z
      .string()
      .uuid()
      .optional()
      .describe(
        'contrato, frente ou equipamento, conforme a ação (sem id, salvar cria); nas ações planilha_*, o contrato; em jornada_excluir, a jornada'
      ),
    numero: z
      .string()
      .optional()
      .describe(
        'contrato: número, único na obra (nas ações planilha_*, serve no lugar do id do contrato)'
      ),
    nome: z.string().nullable().optional().describe('contrato ou frente'),
    cliente: z.string().nullable().optional(),
    vigencia_inicio: DATA.nullable().optional(),
    vigencia_fim: DATA.nullable().optional(),
    ativo: z.boolean().optional().describe('contrato ou equipamento'),
    ordem: z.number().int().optional(),
    contrato_id: z.string().uuid().nullable().optional().describe('frente: o contrato dela'),
    jornada_modo: z
      .enum(['padrao', 'zero', 'automatica'])
      .optional()
      .describe(
        'frente (tipo de equipe): como a equipe abre a jornada no app — padrao (vem com a composição), zero (informa tudo) ou automatica (só a selfie)'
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
    equipe_id: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .describe('equipamento: a equipe dele; jornada_salvar: a equipe da jornada'),
    de: DATA.optional().describe(
      'planilha_exportar: primeiro dia (sem ele, desde o começo); tempos: primeiro dia (padrão: 6 dias antes do último)'
    ),
    ate: DATA.optional().describe(
      'planilha_exportar: último dia; tempos: último dia (padrão hoje)'
    ),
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
    dia: DATA.optional().describe(
      'jornadas e jornada_salvar: o dia (padrão hoje, no fuso de Brasília)'
    ),
    hora: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional()
      .describe('jornada_salvar: a hora da abertura (HH:MM); obrigatória ao lançar'),
    efetivo: z
      .array(
        z.object({
          categoria: z.enum(['mao_de_obra', 'equipamento']),
          descricao: z.string().min(1),
          quantidade: z.number().int().min(0).max(999),
          padrao: z.number().nullable().optional()
        })
      )
      .optional()
      .describe('jornada_salvar: o efetivo todo do dia (substitui o anterior)'),
    local_texto: z
      .string()
      .max(200)
      .nullable()
      .optional()
      .describe('jornada_salvar: onde a equipe estava (vazio apaga; sem o campo, fica o que está)'),
    remover_foto: z.boolean().optional().describe('jornada_salvar: tira a selfie da jornada'),
    iniciada_em: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        'tempo_ajustar: quando a tarefa começou (ISO com fuso, ex.: 2026-12-18T07:30:00-03:00)'
      ),
    finalizada_em: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .optional()
      .describe('tempo_ajustar: quando terminou (null = a tarefa volta a ficar em andamento)'),
    pausas: z
      .array(
        z.object({
          de: z.string().datetime({ offset: true }),
          ate: z.string().datetime({ offset: true }).nullable()
        })
      )
      .optional()
      .describe('tempo_ajustar: todas as pausas da tarefa (substituem as anteriores)'),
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
      'obra_trecho_memoria'
    ],
    rpcs: [
      'conserva_frente_servicos_salvar',
      'conserva_servico_salvar',
      'producao_salvar',
      'trecho_memoria_salvar',
      'conserva_mapa',
      'jornadas_do_dia',
      'jornada_salvar',
      'jornada_excluir',
      'execucoes_do_periodo',
      'execucao_ajustar',
      'execucao_excluir'
    ]
  },
  async executar(a) {
    const id = () => exigir(a.id, 'id', a.acao)
    const daObra = [eq('obra_id', a.obra_id)]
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
          'ordem'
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
          'jornada_modo'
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

      // ── memória de quantidades e diagrama da rodovia ──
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

      // ── abertura de jornada ──
      case 'jornadas': {
        const dia =
          a.dia ??
          new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
        const j = lerJornadas(
          await rpc<unknown>('jornadas_do_dia', { _obra_id: a.obra_id, _data: dia })
        )
        return {
          dia,
          resumo: resumoDoDia(j.equipes),
          equipes: j.equipes.map((e) => ({
            equipe_id: e.equipe_id,
            nome: e.nome,
            tipo: e.tipo,
            encarregado: e.encarregado,
            situacao: situacaoDaEquipe(e),
            lancamentos: e.lancamentos,
            demandas_atendidas: e.demandas,
            jornada: e.jornada
              ? {
                  id: e.jornada.id,
                  hora: e.jornada.hora,
                  aberta_por: e.jornada.aberta_por,
                  local: e.jornada.local_texto,
                  corrigida_em: e.jornada.corrigida_em,
                  corrigida_por: e.jornada.corrigida_por,
                  origem: e.jornada.origem,
                  editada_em: e.jornada.editada_em,
                  editada_por: e.jornada.editada_por,
                  tem_selfie: !!e.jornada.foto
                }
              : null,
            efetivo: comparar(e),
            faltas: faltasDaEquipe(e)
          }))
        }
      }
      case 'jornada_salvar': {
        const dia =
          a.dia ??
          new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
        return rpc<unknown>('jornada_salvar', {
          _obra_id: a.obra_id,
          _jornada: {
            equipe_id: exigir(a.equipe_id, 'equipe_id', a.acao),
            data: dia,
            ...(a.hora ? { hora: a.hora } : {}),
            efetivo: exigir(a.efetivo, 'efetivo', a.acao),
            ...(a.local_texto !== undefined ? { local_texto: a.local_texto ?? '' } : {}),
            ...(a.remover_foto ? { remover_foto: true } : {})
          }
        })
      }
      case 'jornada_excluir': {
        const [j] = await ler<{ equipe_id: string; data: string }>('equipe_jornada', {
          colunas: 'equipe_id, data',
          filtros: [eq('id', id()), ...daObra]
        })
        if (!j) throw new Error('Jornada não encontrada nesta obra')
        const pedido = pedirConfirmacao(a.confirmar, 'excluir a abertura de jornada', {
          id: id(),
          equipe_id: j.equipe_id,
          dia: j.data
        })
        if (pedido) return pedido
        return rpc<unknown>('jornada_excluir', { _jornada_id: id() })
      }

      // ── tempo de execução das tarefas ──
      case 'tempos': {
        const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
          new Date()
        )
        const ate = a.ate ?? hoje
        const de = a.de ?? addDiasISO(ate, -6)
        const r = lerExecucoes(
          await rpc<unknown>('execucoes_do_periodo', { _obra_id: a.obra_id, _de: de, _ate: ate })
        )
        const resumo = resumoDoPeriodo(r.execucoes)
        return {
          de,
          ate,
          fim_expediente: r.fim_expediente,
          pode_ajustar: r.pode_ajustar,
          resumo: {
            ...resumo,
            tempo_efetivo: duracao(resumo.efetivoS),
            tempo_parado: duracao(resumo.paradoS)
          },
          por_equipe_e_servico: porEquipeEServico(r.execucoes).map((l) => ({
            equipe: l.equipe,
            tipo: l.tipo,
            servico: l.servico,
            unidade: l.unidade,
            tarefas: l.tarefas,
            tempo_efetivo_s: l.efetivoS,
            tempo_efetivo: duracao(l.efetivoS),
            tempo_parado_s: l.paradoS,
            pausas: l.pausas,
            quantidade: l.quantidade,
            produtividade_por_hora: l.produtividade
          })),
          tarefas: r.execucoes.map((e) => ({
            id: e.id,
            dia: e.data,
            equipe_id: e.equipe_id,
            equipe: e.equipe_nome,
            tipo: e.tipo_nome,
            equipamento: e.equipamento_nome,
            tarefa: e.tarefa,
            servico: e.servico_nome,
            unidade: e.servico_unidade,
            local: e.local_texto,
            situacao: situacaoDaExecucao(e),
            iniciada_em: e.iniciada_em,
            finalizada_em: e.finalizada_em,
            tempo_efetivo_s: efetivoS(e),
            tempo_efetivo: duracao(efetivoS(e)),
            tempo_parado_s: paradoS(e),
            pausas: e.pausas,
            quantidade: e.quantidade,
            lancamentos: e.lancamentos,
            produtividade_por_hora: produtividade(e.quantidade, efetivoS(e)),
            iniciada_por: e.iniciada_por_nome,
            ajustada_em: e.ajustada_em,
            ajustada_por: e.ajustada_por_nome
          }))
        }
      }
      case 'tempo_ajustar': {
        if (a.iniciada_em === undefined && a.finalizada_em === undefined && a.pausas === undefined)
          throw new Error('tempo_ajustar: informe iniciada_em, finalizada_em ou pausas')
        return rpc<unknown>('execucao_ajustar', {
          _id: id(),
          _dados: {
            ...(a.iniciada_em !== undefined ? { iniciada_em: a.iniciada_em } : {}),
            ...(a.finalizada_em !== undefined ? { finalizada_em: a.finalizada_em ?? '' } : {}),
            ...(a.pausas !== undefined ? { pausas: a.pausas } : {})
          }
        })
      }
      case 'tempo_excluir': {
        const [t] = await ler<{ equipe_id: string; iniciada_em: string }>('tarefa_execucao', {
          colunas: 'equipe_id, iniciada_em',
          filtros: [eq('id', id()), ...daObra]
        })
        if (!t) throw new Error('Tarefa não encontrada nesta obra')
        const pedido = pedirConfirmacao(a.confirmar, 'excluir o tempo de execução da tarefa', {
          id: id(),
          equipe_id: t.equipe_id,
          iniciada_em: t.iniciada_em
        })
        if (pedido) return pedido
        return rpc<unknown>('execucao_excluir', { _id: id() })
      }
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
