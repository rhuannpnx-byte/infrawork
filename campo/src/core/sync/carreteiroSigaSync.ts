import { db } from '@/core/db/dexie'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutCarreteiroSiga } from '@/core/db/entities'
import { aguardaParteDiaria } from '@/features/carreteiroSiga/frotaPropria'
import { classificarFalhaEnvio } from '@/features/carreteiroSiga/recusa'

/**
 * Envio das fichas do Carreteiro do SIGA (função `siga-campo`, ação `carreteiro_enviar`): uma ficha por chamada,
 * com as viagens dentro; o servidor grava tudo ou nada. Reenviar o mesmo id não duplica (o servidor devolve o que
 * respondeu da primeira vez).
 *
 * Resultado de cada envio:
 *  - 2xx: SYNCED, com o número e o valor da ficha (em obra em simulação, conferida e não gravada no SIGA). Ficha de
 *    caminhão da frota própria sem a parte diária do dia: o servidor ACEITA e guarda (`aguardandoParteDiaria`), e
 *    grava sozinho quando a parte diária existir. Para o aparelho o envio terminou: nada de reenviar;
 *  - sem rede, 401, 408, 429 e 5xx: volta para PENDING e sai no próximo ciclo;
 *  - os outros 4xx: REJEITADA. É recusa do servidor (medição gerada, contrato, viagem inválida…): reenviar não
 *    resolve, então a ficha sai da fila e aparece em "Recusadas pelo servidor" na lista do módulo.
 */
let runningPromise: Promise<PushSummary> | null = null

// ficha já aceita pelo servidor fica um tempo no aparelho (a tela de "ficha gravada" lê dela) e depois sai
const GUARDAR_ENVIADAS_MS = 30 * 86_400_000

export interface PushSummary {
  attempted: number
  accepted: number
  /** das aceitas, as de obra em simulação (conferidas, não gravadas no SIGA) */
  simulated: number
  /** das aceitas, as de frota própria que o servidor guardou à espera da parte diária do dia (só o Carreteiro) */
  aguardandoParteDiaria?: number
  /** falhas que serão reenviadas (rede, sessão, servidor) */
  failed: number
  /** recusas do servidor: não são reenviadas */
  rejected: number
  errors: string[]
}

export async function pushCarreteiroSigaOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function doPush(): Promise<PushSummary> {
  const summary: PushSummary = {
    attempted: 0,
    accepted: 0,
    simulated: 0,
    failed: 0,
    rejected: 0,
    errors: [],
  }
  const antigas = new Date(Date.now() - GUARDAR_ENVIADAS_MS).toISOString()
  await db.out_carreteiro_siga
    .where('syncStatus')
    .equals('SYNCED')
    .filter((f) => f.capturedAt < antigas)
    .delete()
  // ficha presa em SYNCING (o app fechou no meio do envio) volta para a fila
  await db.out_carreteiro_siga
    .where('syncStatus')
    .equals('SYNCING')
    .modify({ syncStatus: 'PENDING' })
  const pendentes = await db.out_carreteiro_siga
    .where('syncStatus')
    .anyOf('PENDING', 'FAILED')
    .sortBy('capturedAt')

  // uma por vez: o servidor abre uma conexão com o SIGA e faz uma transação por ficha
  for (const f of pendentes) {
    summary.attempted += 1
    await db.out_carreteiro_siga.update(f.id, { syncStatus: 'SYNCING' })
    try {
      const resposta = await sigaCampoEndpoints.carreteiroEnviar(f.obraId, f.ficha)
      await db.out_carreteiro_siga.update(f.id, {
        syncStatus: 'SYNCED',
        lastSyncAttempt: Date.now(),
        failureReason: null,
        rejeicao: null,
        resposta,
      })
      summary.accepted += 1
      if (resposta.simulado === true) summary.simulated += 1
      if (aguardaParteDiaria(resposta)) {
        summary.aguardandoParteDiaria = (summary.aguardandoParteDiaria ?? 0) + 1
      }
    } catch (err) {
      const parar = await tratarFalha(f, err, summary)
      if (parar) break
    }
  }
  return summary
}

/** Guarda o resultado da falha na ficha. Devolve true quando não adianta tentar as próximas agora. */
async function tratarFalha(
  f: OutCarreteiroSiga,
  err: unknown,
  summary: PushSummary,
): Promise<boolean> {
  const api = err instanceof ApiError ? err : null
  const destino = classificarFalhaEnvio(
    api
      ? { status: api.status, message: api.message, code: api.code, details: api.details }
      : // erro que não veio do servidor (falha local): não recusa a ficha, tenta de novo depois
        { status: 0, message: err instanceof Error ? err.message : String(err) },
    f.ficha.viagens,
    !!f.draftState,
  )
  if (destino.acao === 'REJEITADA') {
    await db.out_carreteiro_siga.update(f.id, {
      syncStatus: 'REJEITADA',
      lastSyncAttempt: Date.now(),
      failureReason: destino.rejeicao.message,
      rejeicao: destino.rejeicao,
      retryCount: (f.retryCount ?? 0) + 1,
    })
    summary.rejected += 1
    summary.errors.push(destino.rejeicao.message)
    return false
  }
  if (api?.isUnauthorized) sessionStore.markTokenExpired()
  await db.out_carreteiro_siga.update(f.id, {
    syncStatus: 'PENDING',
    lastSyncAttempt: Date.now(),
    failureReason: destino.motivo,
    retryCount: (f.retryCount ?? 0) + 1,
  })
  summary.failed += 1
  summary.errors.push(destino.motivo)
  // sem rede ou sem sessão as próximas falhariam igual; erro do servidor pode ser só desta ficha
  return !api || api.isOffline || api.isUnauthorized
}
