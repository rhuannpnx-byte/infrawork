import { db } from '@/core/db/dexie'
import { syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutPosicao } from '@/core/db/entities'
import type { PosicaoRegistroDto } from '@/types/dtos'

/**
 * A fila das posições do aparelho (`out_posicao`) e o envio para `campo_sync_posicoes` (lote ≤ 500, idempotente pelo
 * app_uuid). Com rede, a posição sobe logo depois de registrada; sem rede, fica na fila e sobe quando a rede volta.
 *
 * A posição sai da fila assim que o servidor responde, aceita ou recusada: ninguém corrige uma posição, e a recusa
 * (a obra deixou de registrar, a posição venceu) não muda com o tempo. Erro de rede não tira nada da fila. O envio é
 * silencioso: não entra no ciclo das outras filas, não conta como pendência e não avisa na tela.
 */
export const LOTE = 500
/** quantos lotes um envio manda em sequência (a fila de dias sem rede sobe em poucos envios) */
const LOTES_POR_ENVIO = 10
/** o que a fila guarda no máximo (cerca de duas semanas de coleta contínua); acima disso saem as mais antigas */
export const MAX_NA_FILA = 20_000
/** posição de outra conta que ficou no aparelho sai depois de três dias */
const OUTRA_CONTA_MS = 3 * 86_400_000

let runningPromise: Promise<PushPosicoes> | null = null
let gravadasDesdeAPoda = 0

export interface PushPosicoes {
  enviadas: number
  aceitas: number
  recusadas: number
  /** obras com posição recusada (a configuração delas é conferida de novo) */
  obrasRecusadas: string[]
  erro?: string
}

export function paraDto(p: OutPosicao): PosicaoRegistroDto {
  return {
    app_uuid: p.id,
    obra_id: p.obraId,
    aparelho_id: p.aparelhoId,
    em: p.em,
    lat: p.lat,
    lng: p.lng,
    ...(p.precisaoM != null && Number.isFinite(p.precisaoM) ? { precisao_m: p.precisaoM } : {}),
    ...(p.velocidadeMs != null && Number.isFinite(p.velocidadeMs)
      ? { velocidade_ms: p.velocidadeMs }
      : {}),
    ...(p.rumo != null && Number.isFinite(p.rumo) ? { rumo: p.rumo } : {}),
  }
}

/** Guarda a posição na fila. De tempos em tempos confere o tamanho dela. */
export async function guardarPosicao(p: OutPosicao): Promise<void> {
  await db.out_posicao.put(p)
  if (++gravadasDesdeAPoda >= 100) {
    gravadasDesdeAPoda = 0
    await podarFila(p.userId)
  }
}

/** Mantém a fila no tamanho máximo (saem as mais antigas) e tira o que outra conta deixou há dias. */
export async function podarFila(
  userId: string,
  agora = Date.now(),
  maximo = MAX_NA_FILA,
): Promise<void> {
  await db.out_posicao
    .where('em')
    .below(agora - OUTRA_CONTA_MS)
    .filter((p) => p.userId !== userId)
    .delete()
  const sobra = (await db.out_posicao.count()) - maximo
  if (sobra > 0) {
    const antigas = await db.out_posicao.orderBy('em').limit(sobra).primaryKeys()
    await db.out_posicao.bulkDelete(antigas)
  }
}

export async function pushPosicoesOutbox(): Promise<PushPosicoes> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushPosicoes> {
  const resumo: PushPosicoes = { enviadas: 0, aceitas: 0, recusadas: 0, obrasRecusadas: [] }
  const sessao = sessionStore.current()
  if (!sessao || !sessionStore.isAuthenticated() || sessionStore.serverRejectedToken()) return resumo
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return resumo
  const obrasRecusadas = new Set<string>()
  for (let i = 0; i < LOTES_POR_ENVIO; i++) {
    // só as posições desta conta, da mais antiga para a mais nova
    const lote = await db.out_posicao
      .where('[userId+em]')
      .between([sessao.userId, 0], [sessao.userId, Infinity], true, true)
      .limit(LOTE)
      .toArray()
    if (lote.length === 0) break
    try {
      const res = await syncEndpoints.posicoes(lote.map(paraDto))
      const aceitas = new Set(res.aceitos)
      const recusadas = new Set(res.rejeitados.map((r) => r.app_uuid))
      const respondidas = lote.filter((p) => aceitas.has(p.id) || recusadas.has(p.id))
      await db.out_posicao.bulkDelete(respondidas.map((p) => p.id))
      resumo.enviadas += lote.length
      resumo.aceitas += respondidas.filter((p) => aceitas.has(p.id)).length
      resumo.recusadas += respondidas.filter((p) => recusadas.has(p.id)).length
      for (const p of respondidas) if (recusadas.has(p.id)) obrasRecusadas.add(p.obraId)
      // o servidor não respondeu por nenhuma: não insiste no mesmo lote agora
      if (respondidas.length === 0 || lote.length < LOTE) break
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) sessionStore.markTokenExpired()
      resumo.erro = err instanceof Error ? err.message : String(err)
      break
    }
  }
  resumo.obrasRecusadas = [...obrasRecusadas]
  return resumo
}
