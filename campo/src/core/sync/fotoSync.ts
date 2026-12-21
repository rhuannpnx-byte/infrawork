import { db } from '@/core/db/dexie'
import { syncEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutFoto } from '@/core/db/entities'
import type { FotoMetaDto } from '@/types/dtos'
import { photoStorage } from '@/core/storage'
import { handleFromFoto } from '@/core/storage/handleFromFoto'

/**
 * Envio das fotos pendentes: upload direto ao bucket do InfraWork Web
 * (`<empresa>/<obra>/<campo|avulsa|demanda|programacao>/<id>.jpg`, a política de storage confere a obra) e registro
 * idempotente (`campo_registrar_foto`, por app_uuid). A foto da correção de um item de demanda vai na pasta
 * `demanda/`, com o item e o papel `correcao` (migração 0082); a de um trecho programado, na pasta `programacao/`,
 * com o trecho (migração 0114).
 * Mais antigas primeiro; com rede boa a fila drena em ciclos seguidos.
 */
const MAX_PER_RUN = 8
/**
 * A foto de uma tarefa (a correção de um item de demanda, o trecho programado) e a selfie da abertura de jornada ficam
 * no aparelho este tempo depois de enviadas: o operador as compartilha (hoje pelo WhatsApp) depois de concluir. As
 * outras saem do aparelho assim que o servidor as registra.
 */
export const GUARDAR_FOTO_DA_CORRECAO_MS = 3 * 86_400_000
export const guardaDepoisDeEnviar = (
  f: Pick<OutFoto, 'demandaItemId' | 'programacaoItemId' | 'jornadaId' | 'execucaoId' | 'capturedAt'>,
  agora: number,
): boolean =>
  (!!f.demandaItemId || !!f.programacaoItemId || !!f.jornadaId || !!f.execucaoId) &&
  agora - new Date(f.capturedAt).getTime() < GUARDAR_FOTO_DA_CORRECAO_MS
/** As tarefas com execução aberta neste aparelho (migração 0128): as fotos delas ficam para compartilhar. */
export interface TarefasEmAndamento {
  demandas: Set<string>
  trechos: Set<string>
  execucoes: Set<string>
}

async function tarefasEmAndamento(): Promise<TarefasEmAndamento> {
  const abertas = (await db.out_execucao.toArray()).filter((e) => !e.finalizadaEm && !e.canceladaEm)
  return {
    demandas: new Set(abertas.map((e) => e.demandaItemId).filter((x): x is string => !!x)),
    trechos: new Set(abertas.map((e) => e.programacaoItemId).filter((x): x is string => !!x)),
    execucoes: new Set(abertas.map((e) => e.id)),
  }
}

export const fotoDeTarefaEmAndamento = (
  f: Pick<OutFoto, 'demandaItemId' | 'programacaoItemId' | 'execucaoId'>,
  abertas: TarefasEmAndamento,
): boolean =>
  (!!f.demandaItemId && abertas.demandas.has(f.demandaItemId)) ||
  (!!f.programacaoItemId && abertas.trechos.has(f.programacaoItemId)) ||
  (!!f.execucaoId && abertas.execucoes.has(f.execucaoId))

/** espera antes de tentar de novo uma foto recusada: 1, 2, 4… min, até 6 h */
export function esperaFalhaMs(tentativas: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, tentativas - 1), 6 * 3_600_000)
}
let runningPromise: Promise<PushSummary> | null = null

export interface PushSummary {
  attempted: number
  accepted: number
  failed: number
  errors: string[]
}

export function storageKeyDaFoto(
  f: Pick<
    OutFoto,
    'id' | 'empresaId' | 'obraId' | 'producaoId' | 'demandaItemId' | 'programacaoItemId' | 'jornadaId'
  >,
): string {
  const pasta = f.demandaItemId
    ? 'demanda'
    : f.jornadaId
      ? 'jornada'
      : f.programacaoItemId
      ? 'programacao'
      : f.producaoId
        ? 'campo'
        : 'avulsa'
  return `${f.empresaId}/${f.obraId}/${pasta}/${f.id}.jpg`
}

export async function pushFotoOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = { attempted: 0, accepted: 0, failed: 0, errors: [] }
  await db.out_foto.where('syncStatus').equals('SYNCING').modify({ syncStatus: 'PENDING' })
  const agora = Date.now()
  // foto já registrada no servidor não precisa ocupar o aparelho (a da correção fica uns dias, para compartilhar; a
  // da tarefa em andamento fica enquanto a tarefa estiver aberta)
  const abertas = await tarefasEmAndamento()
  await db.out_foto
    .where('syncStatus')
    .equals('SYNCED')
    .filter(
      (f) =>
        (f.fileBlob != null || f.fileData != null) &&
        !guardaDepoisDeEnviar(f, agora) &&
        !fotoDeTarefaEmAndamento(f, abertas),
    )
    .modify({ fileBlob: null, fileData: null })
  // a foto de um lançamento só sobe depois que o lançamento chega ao servidor (o registro liga pelo app_uuid);
  // lançamento que nunca foi finalizado ou foi excluído não segura a foto por mais de um dia
  const prodEnviadas = new Set(
    (await db.out_producao.where('syncStatus').equals('SYNCED').primaryKeys()) as string[],
  )
  const espera = (f: { producaoId: string | null; capturedAt: string }): boolean =>
    !!f.producaoId &&
    !prodEnviadas.has(f.producaoId) &&
    agora - new Date(f.capturedAt).getTime() < 24 * 3600_000
  const pending = (
    await db.out_foto.where('syncStatus').anyOf('PENDING', 'FAILED').sortBy('capturedAt')
  )
    .filter((f) => !espera(f))
    // recusada: espera crescente entre as tentativas (antes reenviava a cada ciclo de 60 s)
    .filter(
      (f) =>
        f.syncStatus !== 'FAILED' ||
        agora - (f.lastSyncAttempt ?? 0) >= esperaFalhaMs(f.retryCount ?? 1),
    )
    .slice(0, MAX_PER_RUN)
  if (pending.length === 0) return summary
  summary.attempted = pending.length

  for (const foto of pending) {
    await db.out_foto.update(foto.id, { syncStatus: 'SYNCING' })
    try {
      const handle = handleFromFoto(foto)
      if (!handle) throw new Error('Arquivo da foto não está mais no aparelho')
      const blob = await photoStorage().read(handle)
      await syncEndpoints.foto(meta(foto), blob)
      await db.out_foto.update(foto.id, {
        syncStatus: 'SYNCED',
        failureReason: null,
        lastSyncAttempt: Date.now(),
        ...(guardaDepoisDeEnviar(foto, Date.now()) ? {} : { fileBlob: null, fileData: null }),
      })
      summary.accepted += 1
    } catch (err) {
      const e = err instanceof ApiError ? err : null
      const rede = !!e && (e.isOffline || e.isUnauthorized)
      if (e?.isUnauthorized) sessionStore.markTokenExpired()
      const motivo = err instanceof Error ? err.message : String(err)
      await db.out_foto.update(foto.id, {
        syncStatus: rede ? 'PENDING' : 'FAILED',
        failureReason: motivo,
        lastSyncAttempt: Date.now(),
        retryCount: (foto.retryCount ?? 0) + 1,
      })
      summary.failed += 1
      summary.errors.push(motivo)
      if (rede) break
    }
  }
  // drenagem contínua com rede boa
  if (summary.accepted === MAX_PER_RUN) {
    const resto = await db.out_foto.where('syncStatus').anyOf('PENDING', 'FAILED').count()
    if (resto > 0) setTimeout(() => void pushFotoOutbox(), 0)
  }
  return summary
}

/**
 * O registro da foto. O item de demanda e o papel só vão na foto da correção, e o trecho programado só na foto da
 * tarefa dele (as outras mandam o que sempre mandaram).
 */
export function meta(f: OutFoto): FotoMetaDto {
  return {
    ...(f.demandaItemId ? { demanda_item_id: f.demandaItemId, papel: 'correcao' as const } : {}),
    ...(f.jornadaId && !f.demandaItemId ? { papel: 'jornada' as const } : {}),
    ...(f.programacaoItemId ? { programacao_item_id: f.programacaoItemId } : {}),
    app_uuid: f.id,
    obra_id: f.obraId,
    producao_app_uuid: f.producaoId,
    item_orcamentario_id: f.servicoId,
    encarregado_id: f.encarregadoId,
    lat: f.lat,
    lng: f.lng,
    captured_at: f.capturedAt,
    storage_key: storageKeyDaFoto(f),
    mime: f.mime,
    size_bytes: f.sizeBytes,
    width: f.width,
    height: f.height,
    obs: f.obs,
    trecho_id: f.trechoId ?? null,
    posicao_m: f.trechoId ? (f.posicaoM ?? null) : null,
  }
}
