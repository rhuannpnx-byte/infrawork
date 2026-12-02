/**
 * Programação semanal no app de campo (migração 0083): o que `campo_programacao(_obra_id, _versao)` devolve. Toda
 * semana o escritório programa onde cada executor (equipamento ou equipe) de cada frente vai trabalhar: o local, os
 * lados, o km de/até (na ordem do trabalho, que diz o sentido), os dias, a interdição e a observação. O app recebe a
 * semana atual e a próxima, com o que já foi executado em cada item pelos lançamentos de produção da semana.
 *
 * Posições em metros internos do local (`posicao_*_m`); `km_inicial`/`km_final` já vêm na numeração do local
 * (`trecho_unidade`). Dias: 1 = segunda … 7 = domingo; vazio = a semana toda. Com `_versao` igual à atual, só
 * `{ versao, sem_mudanca: true }`.
 */
import type { FrenteDto, LadoChave } from './dtos'

export type SituacaoDaSemana = 'rascunho' | 'enviada'

/** Como o item é medido contra os lançamentos: extensão (m de faixa × lados) ou contagem de lançamentos. */
export type MedidaDoItem = 'extensao' | 'contagem'

export interface ExecutadoDoItemDto {
  medida: MedidaDoItem
  /** extensão do item × nº de lados (só na medida extensão) */
  extensao_programada_m: number | null
  /** soma, por lado, da união das faixas lançadas dentro da do item */
  extensao_executada_m: number | null
  /** executado ÷ programado, em % (só na medida extensão) */
  percentual: number | null
  /** lançamentos da semana na faixa (frente, executor, local e lados do item) */
  lancamentos: number
  /** o dia do último lançamento (AAAA-MM-DD) */
  ultimo_lancamento: string | null
}

export interface DemandaDoItemDto {
  item_id: string
  /** o nome curto do tipo ("TRO") */
  tipo: string | null
  numero: string | null
  situacao: string | null
}

export interface ItemProgramadoDto {
  id: string
  ordem: number
  frente_id: string
  frente_nome: string
  frente_layout: FrenteDto['layout']
  /** quem executa: o equipamento (a equipe vem dele), a equipe ou, null, a frente toda */
  executor: 'equipamento' | 'equipe' | null
  equipamento_id: string | null
  equipamento_apelido: string | null
  equipe_id: string | null
  equipe_nome: string | null
  trecho_id: string
  trecho_nome: string
  /** unidade da numeração do local: km, estaca, m ou custom */
  trecho_unidade: string | null
  /** os lados com o nome no local ("Sul"), na ordem LD, CC, LE; vazio no local sem lados */
  lados: { lado: LadoChave; rotulo: string }[]
  /** "Sul / Norte" */
  lados_texto: string | null
  /** metros internos do local, na ordem do trabalho; sem a final = um ponto; área = null */
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  /** na numeração do local */
  km_inicial: number | null
  km_final: number | null
  /** 1 = segunda … 7 = domingo; vazio = a semana toda */
  dias: number[]
  area: string
  interdicao: string | null
  obs: string | null
  /** o item de demanda do cliente que este item vai atender */
  demanda: DemandaDoItemDto | null
  executado: ExecutadoDoItemDto
}

export interface SemanaProgramadaDto {
  id: string
  /** a segunda-feira (AAAA-MM-DD) */
  inicio: string
  /** o domingo */
  fim: string
  /** a semana de hoje quando o servidor montou a resposta (o app confere pela data: a resposta pode ser antiga) */
  atual: boolean
  situacao: SituacaoDaSemana
  /** o último envio ao centro de operação do cliente */
  enviada_em: string | null
  obs: string | null
  itens: ItemProgramadoDto[]
}

export interface CampoProgramacaoDto {
  versao: string
  sem_mudanca: boolean
  gerado_em?: string
  semanas?: SemanaProgramadaDto[]
}
