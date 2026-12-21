/**
 * Demandas do cliente no app de campo (migração 0082): o que `campo_demandas` devolve e o que `campo_sync_demanda`
 * recebe. Nada por cliente: cada obra cadastra os seus tipos de demanda ("TRO", 24 h) no web.
 *
 * `campo_demandas(_obra_id, _versao)` traz os itens abertos e em atendimento da obra e os encerrados (atendidos ou
 * cancelados) nos últimos 7 dias, na ordem do prazo, com as fotos de evidência (a foto que o cliente mandou) e de
 * correção e os lançamentos ligados. `prazo_em` já é o prazo efetivo (o do item, o da demanda ou a chegada + o prazo
 * do tipo). Com `_versao` igual à atual, só `{ versao, sem_mudanca: true }`.
 */
import type { LadoChave } from './dtos'

export type SituacaoItemDemanda = 'aberto' | 'em_atendimento' | 'atendido' | 'cancelado'

/** O que o app grava no atendimento (abrir de novo e cancelar ficam com o escritório). */
export type SituacaoAtendimento = 'em_atendimento' | 'atendido'

export interface TipoDemandaDto {
  id: string
  /** nome curto ("TRO") */
  nome: string
  descricao: string | null
  /** prazo padrão em horas, contado da chegada da demanda */
  prazo_horas: number | null
}

export interface FotoEvidenciaDto {
  id: string
  storage_key: string
  mime: string | null
  width: number | null
  height: number | null
}

export interface FotoCorrecaoDto {
  id: string
  storage_key: string
  /** a foto que veio do app (o id dela no aparelho) */
  app_uuid: string | null
  captured_at: string | null
  enviado_por: string | null
}

export interface ProducaoLigadaDto {
  id: string
  app_uuid: string | null
  data: string
  servico_nome: string | null
  quantidade: number | null
  unidade: string | null
  /** o lado do lançamento (servidor a partir da 0113): o item com vários lados mostra o que falta */
  lado?: LadoChave | null
  /** o trator do lançamento (servidor a partir da 0129): no grupo, mostra qual TP lançou */
  equipamento?: string | null
}

export interface DemandaItemDto {
  id: string
  demanda_id: string
  tipo_id: string
  /** nome curto do tipo ("TRO") */
  tipo: string
  numero: string
  demanda_descricao: string | null
  /** quem mandou (o fiscal, o centro de operação…) */
  origem: string | null
  recebida_em: string
  /** o prazo efetivo do item; null = sem prazo */
  prazo_em: string | null
  /** a posição na fila da equipe dada pelo escritório (Fila das equipes, 0116); null/ausente = pelo prazo */
  prioridade?: number | null
  ordem: number
  /** a quem foi endereçado, como veio ("Equipe Roçada") */
  grupo: string | null
  equipe_id: string | null
  equipe_nome: string | null
  frente_id: string | null
  frente_nome: string | null
  trecho_id: string | null
  trecho_nome: string | null
  /** o lado, quando o item pede um só (com vários, null: ver `lados`) */
  lado: LadoChave | null
  /** todos os lados do item (podar dos dois lados da pista é um item só) */
  lados?: LadoChave[] | null
  /** o nome dos lados no local ("Leste", "Sul e Norte") */
  lado_rotulo: string | null
  /** o serviço que o item pede (o que a equipe lança) */
  item_orcamentario_id?: string | null
  servico_nome?: string | null
  /** metros internos do local; sem a final = um ponto */
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  /** como veio no pedido: a rodovia, o sentido e o km */
  local_texto: string | null
  lado_texto: string | null
  km_texto: string | null
  elemento: string | null
  acao: string | null
  /** o resto do pedido em texto ("Tipo: PARE · Dimensão: 0,60 m") */
  detalhe: string | null
  extras: Record<string, unknown> | null
  situacao: SituacaoItemDemanda
  atendido_em: string | null
  atendido_por: string | null
  atendido_por_nome: string | null
  obs_atendimento: string | null
  /** o último registro do app aplicado ao item */
  app_uuid: string | null
  evidencias: FotoEvidenciaDto[]
  correcoes: FotoCorrecaoDto[]
  producoes: ProducaoLigadaDto[]
}

export interface CampoDemandasDto {
  versao: string
  sem_mudanca: boolean
  gerado_em?: string
  tipos?: TipoDemandaDto[]
  itens?: DemandaItemDto[]
}

/** Um registro de `campo_sync_demanda` (idempotente pelo app_uuid). */
export interface DemandaRegistroDto {
  app_uuid: string
  item_id: string
  obra_id: string
  situacao: SituacaoAtendimento
  /** quando foi atendido no aparelho (o envio pode chegar depois) */
  atendido_em?: string
  obs?: string
  /** o lançamento do app feito para atender o item (a produção vai antes) */
  producao_app_uuid?: string
}
