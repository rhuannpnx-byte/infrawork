/**
 * Programação semanal (migração 0083): o que cada frente de serviço vai fazer na semana, por executor, local, lados e
 * km, com a área e a interdição que o centro de operação do cliente pede. A semana começa na segunda-feira; rascunho
 * ou enviada (travada até reabrir). O executado vem dos lançamentos de produção (vw_programacao_item_execucao).
 *
 * Posições em metros internos do local, na ordem do trabalho (início → fim: o sentido, como no cronograma do centro de
 * operação, km 393,6 → 385); sem a final = um ponto. km_inicial/km_final das views e funções já estão na numeração do
 * local. Dias: 1 = segunda … 7 = domingo; vazio = a semana toda.
 */
import type { FrenteExecutor, FrenteLayout, Lado } from '@/types/conserva'

/** Situação da semana (`programacao_semana.situacao`). */
export type ProgramacaoSituacao = 'rascunho' | 'enviada'

/** Dia da semana do item: 1 = segunda … 7 = domingo. */
export type DiaSemana = 1 | 2 | 3 | 4 | 5 | 6 | 7
export const DIAS_SEMANA: readonly DiaSemana[] = [1, 2, 3, 4, 5, 6, 7]

/** Como o item é medido contra os lançamentos: extensão (m de faixa × lados) ou contagem de lançamentos. */
export type ProgramacaoMedida = 'extensao' | 'contagem'

/** Layouts de frente medidos por extensão (os demais contam lançamentos). */
export const LAYOUTS_EXTENSAO: readonly FrenteLayout[] = [
  'area_lado',
  'area_tres_lados',
  'extensao',
  'extensao_lados'
]

/** Valores sugeridos para a interdição (o campo é texto livre). */
export const INTERDICOES_SUGERIDAS: readonly string[] = [
  'Sem interdição',
  'Acostamento',
  'Faixa',
  'Pista'
]
/** Área padrão do item. */
export const AREA_PADRAO = 'Conservação'

export interface ProgramacaoSemana {
  id: string
  obra_id: string
  /** a segunda-feira (AAAA-MM-DD) */
  inicio: string
  situacao: ProgramacaoSituacao
  /** último envio (o banco grava); em rascunho com enviada_em = reaberta depois de enviada */
  enviada_em: string | null
  enviada_por: string | null
  obs: string | null
  created_at: string
  updated_at: string
}

export interface ProgramacaoItem {
  id: string
  semana_id: string
  obra_id: string
  frente_id: string
  /** executor: equipamento (frente por equipamento; a equipe vem dele) ou equipe; sem os dois = a frente toda */
  equipe_id: string | null
  equipamento_id: string | null
  trecho_id: string
  /** ao menos um quando o local tem lados; vazio no local sem lados */
  lados: Lado[]
  /** metros internos do local, na ordem do trabalho; sem a final = um ponto; área = null */
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  /** 1 = segunda … 7 = domingo; vazio = a semana toda */
  dias: DiaSemana[]
  /** padrão "Conservação" */
  area: string
  interdicao: string | null
  obs: string | null
  ordem: number
  /** o item de demanda do cliente que este item vai atender */
  demanda_item_id: string | null
  /** o item da semana anterior que não foi executado e veio para esta ("Trazer o que faltou") */
  absorvido_de?: string | null
  /** o serviço que a equipe lança no trecho (migração 0114); null = item antigo, sem serviço */
  item_orcamentario_id: string | null
  /** na unidade do serviço: calculada pelo banco (extensão × lados, ou a área cadastrada) ou digitada */
  quantidade_prevista: number | null
  /** a prevista foi digitada pelo planejador (o banco não recalcula) */
  quantidade_manual: boolean
  /** a equipe concluiu o trecho pelo app */
  concluido_em: string | null
  concluido_por: string | null
  created_at: string
  updated_at: string
}

/** `vw_programacao_item_execucao`: o item com os nomes, o km do local e o executado na semana. */
export interface ProgramacaoItemExecucao extends ProgramacaoItem {
  semana_inicio: string
  semana_fim: string
  semana_situacao: ProgramacaoSituacao
  frente_nome: string
  frente_layout: FrenteLayout
  frente_executor: FrenteExecutor
  frente_ordem: number
  equipamento_apelido: string | null
  equipe_nome: string | null
  /** o apelido do equipamento ou o nome da equipe */
  executor_nome: string | null
  trecho_nome: string
  trecho_tipo: 'eixo' | 'area'
  trecho_unidade: string | null
  /** os lados com o nome no local ("Sul"), na ordem LD, CC, LE */
  lados_rotulos: { lado: Lado; rotulo: string }[]
  /** "Sul / Norte" */
  lados_texto: string | null
  /** km na numeração do local */
  km_inicial: number | null
  km_final: number | null
  demanda_tipo: string | null
  demanda_numero: string | null
  demanda_situacao: string | null
  medida: ProgramacaoMedida
  /** extensão do item × nº de lados (só na medida extensão) */
  extensao_programada_m: number | null
  /** soma, por lado, da união das faixas lançadas dentro da do item */
  extensao_executada_m: number | null
  percentual_executado: number | null
  /** lançamentos da semana na faixa (frente, executor, local e lados do item) */
  lancamentos: number
  ultimo_lancamento: string | null
  /** o nome do serviço no pacote do tipo (ou a descrição dele) */
  servico_nome: string | null
  servico_unidade: string | null
  /** quantidade lançada do serviço: o que a equipe ligou ao trecho, mais o lançamento solto dentro dele na semana */
  quantidade_executada: number | null
  /**
   * 0 a 100, numa regra só: concluído pela equipe = 100; a quantidade lançada sobre a prevista; sem quantidade, o
   * trecho coberto; sem trecho, ter lançamento.
   */
  avanco_percentual: number
  /** avanço a 100% (a regra única de "cumprido") */
  concluido: boolean
  /** fotos que a equipe tirou no trecho */
  fotos: number
}

/** Totais de uma frente na semana (`vw_programacao_semana_resumo.frentes`). */
export interface ProgramacaoFrenteResumo {
  frente_id: string
  frente_nome: string
  itens: number
  itens_com_execucao: number
  extensao_programada_m: number | null
  extensao_executada_m: number | null
  percentual_executado: number | null
  lancamentos: number
  /** média do avanço dos itens da frente (0 a 100) */
  avanco_percentual: number | null
  itens_concluidos: number
}

/** `vw_programacao_semana_resumo`: a semana com os totais. */
export interface ProgramacaoSemanaResumo extends ProgramacaoSemana {
  fim: string
  enviada_por_nome: string | null
  /** a semana de hoje (fuso de São Paulo) */
  semana_atual: boolean
  itens: number
  itens_com_execucao: number
  /** itens com o avanço a 100% (`vw_programacao_item_execucao.concluido`) */
  itens_concluidos: number
  /** média do avanço dos itens (0 a 100): serviços de unidades diferentes não se somam */
  avanco_percentual: number | null
  extensao_programada_m: number | null
  extensao_executada_m: number | null
  percentual_executado: number | null
  /** soma dos lançamentos de cada item (um lançamento em dois itens conta nos dois) */
  lancamentos: number
  frentes: ProgramacaoFrenteResumo[]
}

// ── Entrada das funções ──────────────────────────────────────────────────────────────────────────────────────

/** Item em `programacao_salvar` (com id altera só o que vem; a chave nula limpa; remover exclui). */
export interface ProgramacaoItemEntrada {
  id?: string
  remover?: boolean
  frente_id?: string
  equipamento_id?: string | null
  equipe_id?: string | null
  trecho_id?: string
  /** códigos (LD, CC, LE) ou o nome do lado no local ("Sul"); também aceita "Sul / Norte" */
  lados?: (Lado | string)[] | string
  posicao_inicio_m?: number | null
  posicao_fim_m?: number | null
  /** km na unidade do local, no lugar da posição: o banco converte pela numeração */
  km_inicial?: number | null
  km_final?: number | null
  dias?: DiaSemana[]
  area?: string | null
  interdicao?: string | null
  obs?: string | null
  ordem?: number
  /** item novo com a demanda e sem local: o banco copia dela o local, o km, o lado, a frente e a equipe */
  demanda_item_id?: string | null
  /** o serviço do item (do pacote do tipo da equipe); no item novo com demanda, vem dela */
  item_orcamentario_id?: string | null
  /** digitada: fica manual; null (ou `quantidade_manual: false`) = o banco calcula */
  quantidade_prevista?: number | null
  quantidade_manual?: boolean
}

/** `programacao_salvar(_obra_id, _dados)` → uuid da semana. Sem id, a semana com o mesmo início é usada (ou criada). */
export interface ProgramacaoEntrada {
  id?: string
  /** a segunda-feira: 'AAAA-MM-DD' ou 'DD/MM/AAAA' */
  inicio?: string
  obs?: string | null
  itens?: ProgramacaoItemEntrada[]
}

// ── Sugestão ─────────────────────────────────────────────────────────────────────────────────────────────────

export type SugestaoSentido = 'crescente' | 'decrescente'
/** De onde veio o sentido: o dia anterior trabalhado perto, o GPS do último lançamento ou o padrão (km crescente). */
export type SugestaoSentidoOrigem = 'historico' | 'gps' | 'padrao'
/** Por que não há proposta. */
export type SugestaoMotivo =
  'sem_producao_recente' | 'frente_por_ponto' | 'semana_sem_dia_util' | 'fim_do_local'

/** A proposta pronta para entrar em `ProgramacaoEntrada.itens`. */
export interface SugestaoProposta {
  frente_id: string
  equipamento_id: string | null
  equipe_id: string | null
  trecho_id: string
  lados: Lado[]
  posicao_inicio_m: number
  posicao_fim_m: number
  km_inicial: number
  km_final: number
  dias: DiaSemana[]
  extensao_m: number
  /** a média × os dias passaria do fim do local */
  limitado_pelo_fim: boolean
  /** o serviço que o executor vinha lançando (ou o primeiro do pacote do tipo) */
  item_orcamentario_id?: string | null
}

export interface ProgramacaoSugestao {
  frente_id: string
  frente_nome: string
  frente_layout: FrenteLayout
  executor: FrenteExecutor
  equipamento_id: string | null
  equipamento_apelido: string | null
  equipe_id: string | null
  equipe_nome: string | null
  trecho_id: string
  trecho_nome: string
  lados: Lado[]
  lados_texto: string | null
  onde_parou: { data: string; posicao_m: number; km: number }
  /** no km do local */
  sentido: SugestaoSentido
  sentido_origem: SugestaoSentidoOrigem
  /** dias com produção nas 2 semanas antes */
  dias_trabalhados: number
  /** média diária (m de faixa por dia trabalhado); null sem produção nas 2 semanas */
  media_diaria_m: number | null
  proposta: SugestaoProposta | null
  motivo: SugestaoMotivo | null
  /** a semana já tem item da mesma frente, executor e local */
  ja_programado: boolean
}

/** `programacao_sugerir(_obra_id, _inicio)`: não grava. */
export interface ProgramacaoSugestoes {
  inicio: string
  fim: string
  /** as 2 semanas antes da semana, até hoje */
  janela: { de: string; ate: string }
  /** dias de trabalho da semana no calendário padrão da obra */
  dias_uteis: DiaSemana[]
  sugestoes: ProgramacaoSugestao[]
}

// ── App de campo ─────────────────────────────────────────────────────────────────────────────────────────────

/** Item em `campo_programacao(_obra_id, _versao?)`. */
export interface CampoProgramacaoItem {
  id: string
  ordem: number
  frente_id: string
  frente_nome: string
  frente_layout: FrenteLayout
  executor: FrenteExecutor | null
  equipamento_id: string | null
  equipamento_apelido: string | null
  equipe_id: string | null
  equipe_nome: string | null
  trecho_id: string
  trecho_nome: string
  trecho_unidade: string | null
  lados: { lado: Lado; rotulo: string }[]
  lados_texto: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  km_inicial: number | null
  km_final: number | null
  dias: DiaSemana[]
  area: string
  interdicao: string | null
  obs: string | null
  demanda: {
    item_id: string
    tipo: string | null
    numero: string | null
    situacao: string | null
  } | null
  executado: {
    medida: ProgramacaoMedida
    extensao_programada_m: number | null
    extensao_executada_m: number | null
    percentual: number | null
    lancamentos: number
    ultimo_lancamento: string | null
  }
  /** o serviço do trecho (migração 0114) */
  servico?: { id: string; nome: string | null; unidade: string | null } | null
  quantidade_prevista?: number | null
  quantidade_executada?: number | null
  avanco_percentual?: number
  concluido?: boolean
  fotos?: number
}

export interface CampoProgramacaoSemana {
  id: string
  inicio: string
  fim: string
  /** a semana de hoje (a outra é a próxima) */
  atual: boolean
  situacao: ProgramacaoSituacao
  enviada_em: string | null
  obs: string | null
  itens: CampoProgramacaoItem[]
}

export type CampoProgramacao =
  | { versao: string; sem_mudanca: false; gerado_em: string; semanas: CampoProgramacaoSemana[] }
  | { versao: string; sem_mudanca: true }
