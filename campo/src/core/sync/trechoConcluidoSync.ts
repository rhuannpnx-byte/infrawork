import { db } from '@/core/db/dexie'
import { syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutProgramacao, SyncStatus } from '@/core/db/entities'
import type { ProgramacaoRegistroDto } from '@/types/programacao'

/**
 * Envio do "concluir" dos trechos programados (`out_programacao`) para `campo_sync_programacao` (lote ≤ 200,
 * idempotente pelo app_uuid). Roda no ciclo DEPOIS da produção e das fotos (`foregroundSync.enviarFilas`): o trecho
 * concluído sai da lista da equipe, e o que ela lançou e fotografou nele tem de chegar antes.
 *
 * Espera (sem gastar tentativa) enquanto o trecho tem lançamento ou foto ainda na fila do aparelho, no máximo um dia:
 * depois vai assim mesmo. O lançamento que o servidor recusou não segura a conclusão (ele não vai chegar).
 *
 * Resposta granular: aceitos → SYNCED; recusados → REJEITADA com o motivo do banco (o trecho é de outra equipe…);
 * erro de rede → voltam a PENDING.
 */
const MAX_BATCH = 200
/** quanto a conclusão espera os lançamentos e as fotos do trecho antes de ir assim mesmo */
export const ESPERA_MAXIMA_MS = 24 * 3_600_000
let runningPromise: Promise<PushSummary> | null = null

export interface PushSummary {
  attempted: number
  accepted: number
  rejected: number
  reasons: string[]
  /** obras com trecho concluído aceito (a programação delas é renovada em seguida) */
  obras: string[]
  networkError?: string
}

/** O que o aparelho ainda tem na fila de cada trecho. */
export interface FilaDoTrecho {
  producoes: SyncStatus[]
  fotos: SyncStatus[]
}

const naFila = (s: SyncStatus): boolean => s === 'PENDING' || s === 'SYNCING' || s === 'FAILED'

/** As conclusões que vão neste envio (ver o topo do arquivo). */
export function selecionarParaEnvio(
  pendentes: OutProgramacao[],
  filas: Map<string, FilaDoTrecho>,
  agora: number,
): OutProgramacao[] {
  return pendentes.filter((r) => {
    if (agora - new Date(r.capturedAt).getTime() >= ESPERA_MAXIMA_MS) return true
    const fila = filas.get(r.itemId)
    if (!fila) return true
    return !fila.producoes.some(naFila) && !fila.fotos.some((s) => s !== 'SYNCED')
  })
}

export function paraDto(r: OutProgramacao): ProgramacaoRegistroDto {
  return {
    app_uuid: r.id,
    item_id: r.itemId,
    obra_id: r.obraId,
    tipo: 'concluir',
    em: r.concluidoEm,
  }
}

export async function pushTrechoConcluidoOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = { attempted: 0, accepted: 0, rejected: 0, reasons: [], obras: [] }
  // registros presos em SYNCING (aba fechada no meio do envio) voltam para PENDING
  await db.out_programacao.where('syncStatus').equals('SYNCING').modify({ syncStatus: 'PENDING' })
  const pendentes = await db.out_programacao
    .where('syncStatus')
    .anyOf('PENDING', 'FAILED')
    .sortBy('capturedAt')
  if (pendentes.length === 0) return summary
  const itens = [...new Set(pendentes.map((p) => p.itemId))]
  const [producoes, fotos] = await Promise.all([
    db.out_producao.where('programacaoItemId').anyOf(itens).toArray(),
    db.out_foto.where('programacaoItemId').anyOf(itens).toArray(),
  ])
  const filas = new Map<string, FilaDoTrecho>()
  const filaDe = (itemId: string): FilaDoTrecho => {
    let f = filas.get(itemId)
    if (!f) filas.set(itemId, (f = { producoes: [], fotos: [] }))
    return f
  }
  for (const p of producoes)
    if (p.programacaoItemId && !p.excluir) filaDe(p.programacaoItemId).producoes.push(p.syncStatus)
  for (const f of fotos)
    if (f.programacaoItemId) filaDe(f.programacaoItemId).fotos.push(f.syncStatus)
  const enviar = selecionarParaEnvio(pendentes, filas, Date.now())
  const lote = enviar.slice(0, MAX_BATCH)
  if (lote.length === 0) return summary
  summary.attempted = lote.length
  await db.out_programacao.bulkUpdate(
    lote.map((p) => ({ key: p.id, changes: { syncStatus: 'SYNCING' as const } })),
  )
  try {
    const res = await syncEndpoints.trechosConcluidos(lote.map(paraDto))
    const now = Date.now()
    const aceitos = new Set(res.aceitos)
    const recusados = new Map(res.rejeitados.map((r) => [r.app_uuid, r.motivo]))
    await db.out_programacao.bulkUpdate(
      lote.map((p) =>
        aceitos.has(p.id)
          ? {
              key: p.id,
              changes: { syncStatus: 'SYNCED' as const, lastSyncAttempt: now, failureReason: null },
            }
          : {
              key: p.id,
              changes: {
                syncStatus: 'REJEITADA' as const,
                lastSyncAttempt: now,
                failureReason: recusados.get(p.id) ?? 'Recusado pelo servidor',
                retryCount: (p.retryCount ?? 0) + 1,
              },
            },
      ),
    )
    summary.accepted = res.aceitos.length
    summary.rejected = lote.length - lote.filter((p) => aceitos.has(p.id)).length
    summary.reasons = [...new Set(res.rejeitados.map((r) => r.motivo))]
    summary.obras = [...new Set(lote.filter((p) => aceitos.has(p.id)).map((p) => p.obraId))]
    // mais que um lote: o resto sobe logo em seguida
    if (enviar.length > MAX_BATCH) setTimeout(() => void pushTrechoConcluidoOutbox(), 0)
    return summary
  } catch (err) {
    const now = Date.now()
    if (err instanceof ApiError && err.isUnauthorized) sessionStore.markTokenExpired()
    await db.out_programacao.bulkUpdate(
      lote.map((p) => ({
        key: p.id,
        changes: {
          syncStatus: 'PENDING' as const,
          lastSyncAttempt: now,
          failureReason: err instanceof Error ? err.message : 'erro desconhecido',
        },
      })),
    )
    summary.networkError = err instanceof Error ? err.message : String(err)
    return summary
  }
}
