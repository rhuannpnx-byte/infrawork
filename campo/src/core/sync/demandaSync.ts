import { db } from '@/core/db/dexie'
import { syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutDemanda, SyncStatus } from '@/core/db/entities'
import type { DemandaRegistroDto } from '@/types/demandas'

/**
 * Envio dos atendimentos de demanda (`out_demanda`) para `campo_sync_demanda` (lote ≤ 200, idempotente pelo
 * app_uuid). Roda no ciclo DEPOIS da produção e das fotos (`foregroundSync.enviarFilas`): o atendimento liga o
 * lançamento pelo app_uuid dele, e a foto da correção é o que o cliente cobra.
 *
 * Espera (sem gastar tentativa), por item:
 *  - o registro que liga um lançamento espera o lançamento chegar ao servidor (senão o banco recusa "o lançamento
 *    ligado ainda não chegou");
 *  - o "atendido" espera as fotos da correção do item ainda na fila;
 * no máximo um dia: depois vai assim mesmo (o banco diz o que falta). Quando um registro do item espera, os que vêm
 * depois dele no mesmo item esperam junto, para o servidor recebê-los na ordem em que foram feitos (um "atendido" não
 * pode chegar antes do "em atendimento" que veio antes dele).
 *
 * Resposta granular: aceitos → SYNCED; recusados → REJEITADA com o motivo do banco (item cancelado pelo escritório,
 * atendido por outro…); erro de rede → voltam a PENDING.
 */
const MAX_BATCH = 200
/** quanto um atendimento espera o lançamento ligado ou as fotos da correção antes de ir assim mesmo */
export const ESPERA_MAXIMA_MS = 24 * 3_600_000
let runningPromise: Promise<PushSummary> | null = null

export interface PushSummary {
  attempted: number
  accepted: number
  rejected: number
  reasons: string[]
  /** obras com atendimento aceito (a lista delas é renovada em seguida) */
  obras: string[]
  networkError?: string
}

export interface ContextoDoEnvio {
  /** app_uuid das produções já no servidor */
  producoesEnviadas: Set<string>
  /** situação de cada foto da correção na fila, por item */
  fotosPorItem: Map<string, SyncStatus[]>
  agora: number
}

export interface Retido {
  id: string
  motivo: 'producao' | 'fotos' | 'anterior'
}

/** O que vai neste envio e o que espera (ver o topo do arquivo). `pendentes` na ordem em que foram gravados. */
export function selecionarParaEnvio(
  pendentes: OutDemanda[],
  ctx: ContextoDoEnvio,
): { enviar: OutDemanda[]; retidos: Retido[] } {
  const ordem = [...pendentes].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  const travado = new Set<string>()
  const enviar: OutDemanda[] = []
  const retidos: Retido[] = []
  for (const r of ordem) {
    if (travado.has(r.itemId)) {
      retidos.push({ id: r.id, motivo: 'anterior' })
      continue
    }
    const idade = ctx.agora - new Date(r.capturedAt).getTime()
    const dentroDoPrazo = idade < ESPERA_MAXIMA_MS
    const esperaProducao =
      !!r.producaoAppUuid && !ctx.producoesEnviadas.has(r.producaoAppUuid) && dentroDoPrazo
    const fotosNaFila = (ctx.fotosPorItem.get(r.itemId) ?? []).some((s) => s !== 'SYNCED')
    const esperaFotos = r.situacao === 'atendido' && fotosNaFila && dentroDoPrazo
    if (esperaProducao || esperaFotos) {
      travado.add(r.itemId)
      retidos.push({ id: r.id, motivo: esperaProducao ? 'producao' : 'fotos' })
      continue
    }
    enviar.push(r)
  }
  return { enviar, retidos }
}

/** O registro que vai ao servidor: a observação e o lançamento só quando existem (sem a chave, o banco não mexe). */
export function paraDto(r: OutDemanda): DemandaRegistroDto {
  return {
    app_uuid: r.id,
    item_id: r.itemId,
    obra_id: r.obraId,
    situacao: r.situacao,
    ...(r.situacao === 'atendido' && r.atendidoEm ? { atendido_em: r.atendidoEm } : {}),
    ...(r.obs?.trim() ? { obs: r.obs.trim() } : {}),
    ...(r.producaoAppUuid ? { producao_app_uuid: r.producaoAppUuid } : {}),
  }
}

export async function pushDemandaOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = { attempted: 0, accepted: 0, rejected: 0, reasons: [], obras: [] }
  // registros presos em SYNCING (aba fechada no meio do envio) voltam para PENDING
  await db.out_demanda.where('syncStatus').equals('SYNCING').modify({ syncStatus: 'PENDING' })
  const pendentes = await db.out_demanda.where('syncStatus').anyOf('PENDING', 'FAILED').toArray()
  if (pendentes.length === 0) return summary
  const itens = [...new Set(pendentes.map((p) => p.itemId))]
  const ligadas = [...new Set(pendentes.map((p) => p.producaoAppUuid).filter((x): x is string => !!x))]
  const [producoes, fotos] = await Promise.all([
    ligadas.length ? db.out_producao.bulkGet(ligadas) : Promise.resolve([]),
    db.out_foto.where('demandaItemId').anyOf(itens).toArray(),
  ])
  const fotosPorItem = new Map<string, SyncStatus[]>()
  for (const f of fotos) {
    if (!f.demandaItemId) continue
    fotosPorItem.set(f.demandaItemId, [...(fotosPorItem.get(f.demandaItemId) ?? []), f.syncStatus])
  }
  const { enviar } = selecionarParaEnvio(pendentes, {
    // lançamento que não está mais no aparelho (apagado) não segura o atendimento: o servidor diz se ele chegou
    producoesEnviadas: new Set(
      ligadas.filter((_id, i) => {
        const p = producoes[i]
        return !p || p.syncStatus === 'SYNCED'
      }),
    ),
    fotosPorItem,
    agora: Date.now(),
  })
  const lote = enviar.slice(0, MAX_BATCH)
  if (lote.length === 0) return summary
  summary.attempted = lote.length
  await db.out_demanda.bulkUpdate(
    lote.map((p) => ({ key: p.id, changes: { syncStatus: 'SYNCING' as const } })),
  )
  try {
    const res = await syncEndpoints.demandas(lote.map(paraDto))
    const now = Date.now()
    const aceitos = new Set(res.aceitos)
    const recusados = new Map(res.rejeitados.map((r) => [r.app_uuid, r.motivo]))
    await db.out_demanda.bulkUpdate(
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
    if (enviar.length > MAX_BATCH) setTimeout(() => void pushDemandaOutbox(), 0)
    return summary
  } catch (err) {
    const now = Date.now()
    if (err instanceof ApiError && err.isUnauthorized) sessionStore.markTokenExpired()
    await db.out_demanda.bulkUpdate(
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
