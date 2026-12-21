// Tarefa em andamento (migração 0128 do web): o início, as pausas e a finalização que o app registra.

export type OrigemDaExecucao = 'demanda' | 'programacao' | 'avulsa'

/** Uma pausa: `ate` ausente = pausada agora; `motivo: 'fim_expediente'` = pausa automática do fim do dia. */
export interface Pausa {
  de: string
  ate?: string | null
  motivo?: string | null
}

/** A execução como o servidor devolve (`campo_execucoes`, e a aceita em `campo_sync_execucao`). */
export interface ExecucaoDto {
  id: string
  obra_id: string
  equipe_id: string
  equipe_nome: string | null
  equipamento_id: string | null
  origem: OrigemDaExecucao
  demanda_item_id: string | null
  programacao_item_id: string | null
  item_orcamentario_id: string | null
  servico_nome: string | null
  trecho_id: string | null
  posicao_inicio_m: number | null
  local_texto: string | null
  lat: number | null
  lng: number | null
  iniciada_em: string
  pausas: Pausa[]
  finalizada_em: string | null
  cancelada_em: string | null
  atualizada_em: string
}

export interface CampoExecucoesDto {
  /** a obra registra o tempo de execução e esta conta inicia tarefas (a da equipe ou a do encarregado) */
  ligado: boolean
  /** "18:00" */
  fim_expediente?: string
  abertas: ExecucaoDto[]
}

/** O que o app envia. */
export interface ExecucaoRegistroDto {
  id: string
  obra_id: string
  equipe_id: string
  equipamento_id: string | null
  origem: OrigemDaExecucao
  demanda_item_id: string | null
  programacao_item_id: string | null
  item_orcamentario_id: string | null
  trecho_id: string | null
  posicao_inicio_m: number | null
  local_texto: string | null
  lat: number | null
  lng: number | null
  iniciada_em: string
  pausas: Pausa[]
  finalizada_em: string | null
  cancelada_em: string | null
  atualizada_em: string
  /** os lançamentos e as fotos da tarefa, pelo app_uuid */
  producoes: string[]
  fotos: string[]
}

export interface ExecucaoBatchResponse {
  aceitos: ExecucaoDto[]
  rejeitados: { app_uuid: string; motivo: string }[]
}
