import { db } from '@/core/db/dexie'
import { catalogEndpoints, syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { CatJornada, OutJornada } from '@/core/db/entities'
import type { JornadaDto, JornadaRegistroDto } from '@/types/jornada'

/**
 * A abertura de jornada das equipes (migração 0122 do web) no aparelho.
 *
 * Leitura (`cat_jornada`): `campo_jornada` diz se a obra pede a jornada a esta conta, as equipes dela (a da equipe ou
 * as do encarregado), o padrão de cada uma e a jornada de hoje no servidor. Conferida ao entrar e ao escolher a obra
 * (com o catálogo), no ciclo de envio (a obra atual a cada poucos minutos) e logo depois de uma jornada aceita.
 * Servidor sem a função (anterior à 0122): a obra fica sem suporte, sem cartão.
 *
 * Envio (`out_jornada`): lote de até 50 para `campo_sync_jornada`. A jornada é uma por equipe e dia no banco, então
 * reenviar só confirma. Resposta granular: aceita → SYNCED e a lista guardada passa a ter a jornada do servidor;
 * recusada → REJEITADA com o motivo do banco; erro de rede → volta a PENDING. A selfie vai pela fila de fotos (papel
 * `jornada`); a jornada aponta a foto pelo app_uuid, então a ordem de chegada não importa.
 */
const MAX_BATCH = 50
/** a jornada enviada fica no aparelho este tempo (a tela inicial e o compartilhar a leem) */
export const GUARDAR_JORNADA_MS = 3 * 86_400_000
let runningPromise: Promise<PushSummary> | null = null
const lendo = new Map<string, Promise<void>>()

export interface PushSummary {
  attempted: number
  accepted: number
  rejected: number
  reasons: string[]
  obras: string[]
  networkError?: string
}

export function paraDto(j: OutJornada): JornadaRegistroDto {
  return {
    id: j.id,
    obra_id: j.obraId,
    equipe_id: j.equipeId,
    data: j.data,
    aberta_em: j.abertaEm,
    efetivo: j.efetivo,
    foto_app_uuid: j.fotoId,
    lat: j.lat,
    lng: j.lng,
    trecho_id: j.trechoId,
    posicao_m: j.trechoId ? j.posicaoM : null,
    local_texto: j.localTexto,
  }
}

/** A lista guardada com a jornada que o servidor aceitou (a tela inicial passa a mostrar a do servidor). */
export function comJornadaAceita(cat: CatJornada, aceitas: JornadaDto[]): CatJornada {
  const porEquipe = new Map(aceitas.map((a) => [a.equipe_id, a]))
  return {
    ...cat,
    equipes: cat.equipes.map((e) => {
      const a = porEquipe.get(e.equipe_id)
      return a && a.data === cat.hoje ? { ...e, jornada: a } : e
    }),
  }
}

/** Confere a jornada da obra no servidor. Erro de rede não apaga nada: o cartão segue com o que está guardado. */
export function sincronizarJornada(obraId: string): Promise<void> {
  const atual = lendo.get(obraId)
  if (atual) return atual
  const p = conferir(obraId).finally(() => lendo.delete(obraId))
  lendo.set(obraId, p)
  return p
}

async function conferir(obraId: string): Promise<void> {
  // a hora do pedido (não a da resposta): a jornada enviada antes dela já está na resposta (ver jornadasDoDia)
  const pedidoEm = Date.now()
  try {
    const r = await catalogEndpoints.jornada(obraId)
    await db.cat_jornada.put({
      obraId,
      ligado: r.ligado,
      hoje: r.hoje,
      equipes: r.equipes ?? [],
      fetchedAt: pedidoEm,
    })
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'PGRST202' || e.status === 404)) {
      await db.cat_jornada.put({
        obraId,
        ligado: false,
        hoje: '',
        equipes: [],
        fetchedAt: Date.now(),
        semSuporte: true,
      })
      return
    }
    throw e
  }
}

let ultimaDaObraAtual = 0

/** A jornada da obra atual, no ciclo de envio: no máximo a cada `seMaisAntigoQueMs` (0 = agora). */
export async function sincronizarJornadaDaObraAtual(seMaisAntigoQueMs: number): Promise<void> {
  const obraId = sessionStore.current()?.obraAtualId
  if (!obraId) return
  if (seMaisAntigoQueMs > 0 && Date.now() - ultimaDaObraAtual < seMaisAntigoQueMs) return
  ultimaDaObraAtual = Date.now()
  await sincronizarJornada(obraId)
}

/** Tira a jornada das obras que saíram do aparelho. */
export async function apagarJornadaDasObras(obraIds: string[]): Promise<void> {
  if (!obraIds.length) return
  await db.cat_jornada.where('obraId').anyOf(obraIds).delete()
}

export async function pushJornadaOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = { attempted: 0, accepted: 0, rejected: 0, reasons: [], obras: [] }
  await db.out_jornada.where('syncStatus').equals('SYNCING').modify({ syncStatus: 'PENDING' })
  // a enviada de dias atrás já não aparece em lugar nenhum
  const agora = Date.now()
  await db.out_jornada
    .where('syncStatus')
    .equals('SYNCED')
    .filter((j) => agora - new Date(j.capturedAt).getTime() > GUARDAR_JORNADA_MS)
    .delete()
  const pendentes = await db.out_jornada.where('syncStatus').anyOf('PENDING', 'FAILED').sortBy('capturedAt')
  const lote = pendentes.slice(0, MAX_BATCH)
  if (lote.length === 0) return summary
  summary.attempted = lote.length
  await db.out_jornada.bulkUpdate(lote.map((j) => ({ key: j.id, changes: { syncStatus: 'SYNCING' as const } })))
  try {
    const res = await syncEndpoints.jornadas(lote.map(paraDto))
    const now = Date.now()
    // o servidor guarda uma por equipe e dia: a aceita pode voltar com o id da primeira (aberta em outro aparelho)
    const aceitas = new Map(res.aceitos.map((a) => [`${a.equipe_id}|${a.data}`, a]))
    const recusadas = new Map(res.rejeitados.map((r) => [r.app_uuid, r.motivo]))
    await db.out_jornada.bulkUpdate(
      lote.map((j) =>
        aceitas.has(`${j.equipeId}|${j.data}`)
          ? { key: j.id, changes: { syncStatus: 'SYNCED' as const, lastSyncAttempt: now, failureReason: null } }
          : {
              key: j.id,
              changes: {
                syncStatus: 'REJEITADA' as const,
                lastSyncAttempt: now,
                failureReason: recusadas.get(j.id) ?? 'Recusada pelo servidor',
                retryCount: (j.retryCount ?? 0) + 1,
              },
            },
      ),
    )
    summary.accepted = lote.filter((j) => aceitas.has(`${j.equipeId}|${j.data}`)).length
    summary.rejected = lote.length - summary.accepted
    summary.reasons = [...new Set(res.rejeitados.map((r) => r.motivo))]
    summary.obras = [...new Set(res.aceitos.map((a) => a.obra_id))]
    for (const obraId of summary.obras) {
      const cat = await db.cat_jornada.get(obraId)
      if (cat) await db.cat_jornada.put(comJornadaAceita(cat, res.aceitos))
    }
    if (pendentes.length > MAX_BATCH) setTimeout(() => void pushJornadaOutbox(), 0)
    return summary
  } catch (err) {
    const now = Date.now()
    if (err instanceof ApiError && err.isUnauthorized) sessionStore.markTokenExpired()
    await db.out_jornada.bulkUpdate(
      lote.map((j) => ({
        key: j.id,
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
