import { db } from '@/core/db/dexie'
import { catalogEndpoints, syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutExecucao } from '@/core/db/entities'
import { FIM_DO_EXPEDIENTE, execucaoAberta } from '@/features/execucao/regras'
import type { ExecucaoRegistroDto } from '@/types/execucao'

/**
 * A tarefa em andamento (migração 0128 do web) no aparelho.
 *
 * Leitura (`cat_execucao`): `campo_execucoes` diz se a obra registra o tempo de execução para esta conta e quais
 * tarefas das equipes dela estão abertas no servidor (a iniciada em outro aparelho aparece aqui em "Em andamento").
 * Conferida ao escolher a obra, no ciclo de envio (a obra atual a cada poucos minutos) e depois de um envio aceito.
 * Servidor sem a função (anterior à 0128): a obra fica sem suporte e o app segue como era.
 *
 * Envio (`out_execucao`): o registro é o estado da tarefa; cada mudança o devolve à fila. Lote de até 50 para
 * `campo_sync_execucao`, com os lançamentos e as fotos da tarefa (pelo app_uuid). Aceita → SYNCED; recusada →
 * REJEITADA com o motivo do banco; erro de rede → volta a PENDING. A tarefa encerrada e enviada sai em alguns dias.
 */
const MAX_BATCH = 50
/** a tarefa encerrada e enviada fica no aparelho este tempo (o "Enviados hoje" e o compartilhar a leem) */
export const GUARDAR_EXECUCAO_MS = 3 * 86_400_000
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

/** Os lançamentos e as fotos da tarefa neste aparelho, pelo app_uuid (o servidor só soma). */
export async function vinculosDaExecucao(e: OutExecucao): Promise<{ producoes: string[]; fotos: string[] }> {
  if (e.origem === 'demanda' && e.demandaItemId) {
    const [registros, fotos] = await Promise.all([
      db.out_demanda.where('itemId').equals(e.demandaItemId).toArray(),
      db.out_foto.where('demandaItemId').equals(e.demandaItemId).primaryKeys(),
    ])
    return {
      producoes: [...new Set(registros.map((r) => r.producaoAppUuid).filter((x): x is string => !!x))],
      fotos: fotos as string[],
    }
  }
  if (e.origem === 'programacao' && e.programacaoItemId) {
    const [producoes, fotos] = await Promise.all([
      db.out_producao.where('programacaoItemId').equals(e.programacaoItemId).primaryKeys(),
      db.out_foto.where('programacaoItemId').equals(e.programacaoItemId).primaryKeys(),
    ])
    return { producoes: producoes as string[], fotos: fotos as string[] }
  }
  const [producoes, fotos] = await Promise.all([
    db.out_producao.where('execucaoId').equals(e.id).primaryKeys(),
    db.out_foto.where('execucaoId').equals(e.id).primaryKeys(),
  ])
  return { producoes: producoes as string[], fotos: fotos as string[] }
}

export function paraDto(e: OutExecucao, v: { producoes: string[]; fotos: string[] }): ExecucaoRegistroDto {
  return {
    id: e.id,
    obra_id: e.obraId,
    equipe_id: e.equipeId,
    equipamento_id: e.equipamentoId,
    origem: e.origem,
    demanda_item_id: e.demandaItemId,
    programacao_item_id: e.programacaoItemId,
    item_orcamentario_id: e.servicoId,
    trecho_id: e.trechoId,
    posicao_inicio_m: e.trechoId ? e.posicaoInicioM : null,
    local_texto: e.localTexto,
    lat: e.lat,
    lng: e.lng,
    iniciada_em: e.iniciadaEm,
    pausas: e.pausas,
    finalizada_em: e.finalizadaEm,
    cancelada_em: e.canceladaEm,
    atualizada_em: e.atualizadaEm,
    producoes: v.producoes,
    fotos: v.fotos,
  }
}

/** Confere as tarefas em andamento da obra no servidor. Erro de rede não apaga nada: fica o que está guardado. */
export function sincronizarExecucoes(obraId: string): Promise<void> {
  const atual = lendo.get(obraId)
  if (atual) return atual
  const p = conferir(obraId).finally(() => lendo.delete(obraId))
  lendo.set(obraId, p)
  return p
}

async function conferir(obraId: string): Promise<void> {
  const pedidoEm = Date.now()
  try {
    const r = await catalogEndpoints.execucoes(obraId)
    await db.cat_execucao.put({
      obraId,
      ligado: !!r.ligado,
      fimExpediente: r.fim_expediente ?? FIM_DO_EXPEDIENTE,
      abertas: r.abertas ?? [],
      fetchedAt: pedidoEm,
    })
    // a tarefa enviada que o servidor não tem mais aberta foi encerrada em outro aparelho (ou pelo escritório)
    const abertasLa = new Set((r.abertas ?? []).map((a) => a.id))
    const locais = await db.out_execucao.where('obraId').equals(obraId).toArray()
    const fechadasFora = locais.filter(
      (l) =>
        l.syncStatus === 'SYNCED' &&
        execucaoAberta(l) &&
        !abertasLa.has(l.id) &&
        (l.lastSyncAttempt ?? 0) < pedidoEm,
    )
    if (r.ligado && fechadasFora.length) await db.out_execucao.bulkDelete(fechadasFora.map((l) => l.id))
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'PGRST202' || e.status === 404)) {
      await db.cat_execucao.put({
        obraId,
        ligado: false,
        fimExpediente: FIM_DO_EXPEDIENTE,
        abertas: [],
        fetchedAt: Date.now(),
        semSuporte: true,
      })
      return
    }
    throw e
  }
}

let ultimaDaObraAtual = 0

/** As tarefas em andamento da obra atual, no ciclo de envio: no máximo a cada `seMaisAntigoQueMs` (0 = agora). */
export async function sincronizarExecucoesDaObraAtual(seMaisAntigoQueMs: number): Promise<void> {
  const obraId = sessionStore.current()?.obraAtualId
  if (!obraId) return
  if (seMaisAntigoQueMs > 0 && Date.now() - ultimaDaObraAtual < seMaisAntigoQueMs) return
  ultimaDaObraAtual = Date.now()
  await sincronizarExecucoes(obraId)
}

/** Tira as tarefas em andamento das obras que saíram do aparelho. */
export async function apagarExecucoesDasObras(obraIds: string[]): Promise<void> {
  if (!obraIds.length) return
  await db.cat_execucao.where('obraId').anyOf(obraIds).delete()
}

export async function pushExecucaoOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = { attempted: 0, accepted: 0, rejected: 0, reasons: [], obras: [] }
  await db.out_execucao.where('syncStatus').equals('SYNCING').modify({ syncStatus: 'PENDING' })
  // a encerrada e enviada de dias atrás já não aparece em lugar nenhum
  const agora = Date.now()
  const antigas = await db.out_execucao
    .where('syncStatus')
    .equals('SYNCED')
    .filter(
      (e) =>
        !execucaoAberta(e) &&
        agora - new Date(e.finalizadaEm ?? e.canceladaEm ?? e.capturedAt).getTime() > GUARDAR_EXECUCAO_MS,
    )
    .primaryKeys()
  if (antigas.length) {
    await db.out_foto
      .where('execucaoId')
      .anyOf(antigas as string[])
      .filter((f) => f.syncStatus === 'SYNCED')
      .delete()
    await db.out_execucao.bulkDelete(antigas as string[])
  }
  // a tarefa aberta que ganhou um lançamento ou uma foto desde o último envio vai de novo (o servidor só soma)
  const enviadas = (await db.out_execucao.where('syncStatus').equals('SYNCED').toArray()).filter(execucaoAberta)
  for (const e of enviadas) {
    const v = await vinculosDaExecucao(e)
    if (v.producoes.length + v.fotos.length !== (e.vinculosEnviados ?? 0))
      await db.out_execucao.update(e.id, { syncStatus: 'PENDING' })
  }
  const pendentes = await db.out_execucao.where('syncStatus').anyOf('PENDING', 'FAILED').sortBy('capturedAt')
  const lote = pendentes.slice(0, MAX_BATCH)
  if (lote.length === 0) return summary
  summary.attempted = lote.length
  await db.out_execucao.bulkUpdate(lote.map((e) => ({ key: e.id, changes: { syncStatus: 'SYNCING' as const } })))
  try {
    const vinculos = await Promise.all(lote.map((e) => vinculosDaExecucao(e)))
    const dtos = lote.map((e, i) => paraDto(e, vinculos[i]!))
    const res = await syncEndpoints.execucoes(dtos)
    const now = Date.now()
    const aceitas = new Set(res.aceitos.map((a) => a.id))
    const recusadas = new Map(res.rejeitados.map((r) => [r.app_uuid, r.motivo]))
    // a tarefa que mudou no aparelho durante o envio (pausou enquanto subia) continua na fila
    const atuais = await db.out_execucao.bulkGet(lote.map((e) => e.id))
    const mudancas: { key: string; changes: Partial<OutExecucao> }[] = []
    lote.forEach((e, i) => {
      const atual = atuais[i]
      if (!atual) return
      if (atual.atualizadaEm !== e.atualizadaEm)
        mudancas.push({ key: e.id, changes: { syncStatus: 'PENDING', lastSyncAttempt: now } })
      else if (aceitas.has(e.id))
        mudancas.push({
          key: e.id,
          changes: {
            syncStatus: 'SYNCED',
            lastSyncAttempt: now,
            failureReason: null,
            vinculosEnviados: vinculos[i]!.producoes.length + vinculos[i]!.fotos.length,
          },
        })
      else
        mudancas.push({
          key: e.id,
          changes: {
            syncStatus: 'REJEITADA',
            lastSyncAttempt: now,
            failureReason: recusadas.get(e.id) ?? 'Recusada pelo servidor',
            retryCount: (e.retryCount ?? 0) + 1,
          },
        })
    })
    await db.out_execucao.bulkUpdate(mudancas)
    // iniciada sem sinal em dois aparelhos: fica a que chegou primeiro ao servidor (a leitura a traz para cá)
    const repetidas = lote.filter((e) => /iniciada em outro aparelho/.test(recusadas.get(e.id) ?? '')).map((e) => e.id)
    if (repetidas.length) await db.out_execucao.bulkDelete(repetidas)
    summary.accepted = lote.filter((e) => aceitas.has(e.id)).length
    summary.rejected = lote.length - summary.accepted - repetidas.length
    summary.reasons = [...new Set(res.rejeitados.map((r) => r.motivo))]
    summary.obras = [...new Set([...res.aceitos.map((a) => a.obra_id), ...lote.filter((e) => repetidas.includes(e.id)).map((e) => e.obraId)])]
    if (pendentes.length > MAX_BATCH) setTimeout(() => void pushExecucaoOutbox(), 0)
    return summary
  } catch (err) {
    const now = Date.now()
    if (err instanceof ApiError && err.isUnauthorized) sessionStore.markTokenExpired()
    await db.out_execucao.bulkUpdate(
      lote.map((e) => ({
        key: e.id,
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
