import { db } from '@/core/db/dexie'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutParteDiariaSiga } from '@/core/db/entities'
import { registrarGravacao } from '@/features/parteDiariaSiga/parteDiariaOffline'
import { classificarFalhaEnvioPD } from '@/features/parteDiariaSiga/recusa'
import type { EnvioParteDiariaResposta } from '@/features/parteDiariaSiga/tipos'
import type { PushSummary } from './carreteiroSigaSync'

/**
 * Envio das partes diárias do SIGA (função `siga-campo`, ações `parte_diaria_enviar_mve` e
 * `parte_diaria_enviar_epp`): um lançamento por chamada (o dia de uma máquina, com as linhas dentro, ou um período
 * de EPP); o servidor grava tudo ou nada. Reenviar não duplica: o servidor reconhece o lançamento que já entrou.
 *
 * Resultado de cada envio:
 *  - 2xx: SYNCED (em obra em simulação, conferido e não gravado no SIGA);
 *  - sem rede, 401, 408, 429 e 5xx: volta para PENDING e sai no próximo ciclo;
 *  - os outros 4xx: REJEITADA. É recusa do servidor (dia bloqueado, horímetro que mudou, linha inválida…): reenviar
 *    não resolve, então sai da fila e aparece em "Recusadas pelo servidor" na lista do módulo.
 *
 * A ordem importa: as linhas de um equipamento partem do término do lançamento anterior dele. Por isso a fila sai da
 * mais antiga para a mais nova, e, se um lançamento de um equipamento não foi (rede, servidor), os seguintes do mesmo
 * equipamento esperam o próximo ciclo em vez de serem recusados por causa do que ficou para trás.
 */
let runningPromise: Promise<PushSummary> | null = null

// lançamento já aceito pelo servidor fica um tempo no aparelho (a tela final lê dele) e depois sai
const GUARDAR_ENVIADAS_MS = 30 * 86_400_000

export async function pushParteDiariaSigaOutbox(): Promise<PushSummary> {
  if (runningPromise) return runningPromise
  runningPromise = doPush().finally(() => {
    runningPromise = null
  })
  return runningPromise
}

async function enviar(item: OutParteDiariaSiga): Promise<EnvioParteDiariaResposta> {
  if (item.modulo === 'MVE' && item.mve) {
    return sigaCampoEndpoints.parteDiariaEnviarMve(item.obraId, item.mve)
  }
  if (item.modulo === 'EPP' && item.epp) {
    return sigaCampoEndpoints.parteDiariaEnviarEpp(item.obraId, item.epp)
  }
  // fila sem o lançamento montado (não deveria acontecer): recusa local, para o operador reabrir e salvar de novo
  throw new ApiError(422, 'O lançamento guardado está incompleto. Abra, confira e salve de novo.')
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
  await db.out_parte_diaria_siga
    .where('syncStatus')
    .equals('SYNCED')
    .filter((f) => f.capturedAt < antigas)
    .delete()
  // lançamento preso em SYNCING (o app fechou no meio do envio) volta para a fila
  await db.out_parte_diaria_siga
    .where('syncStatus')
    .equals('SYNCING')
    .modify({ syncStatus: 'PENDING' })
  const pendentes = await db.out_parte_diaria_siga
    .where('syncStatus')
    .anyOf('PENDING', 'FAILED')
    .sortBy('capturedAt')

  // um por vez: o servidor abre uma conexão com o SIGA e faz uma transação por lançamento
  const equipamentosParados = new Set<number>()
  for (const item of pendentes) {
    if (equipamentosParados.has(item.mveId)) continue
    summary.attempted += 1
    await db.out_parte_diaria_siga.update(item.id, { syncStatus: 'SYNCING' })
    try {
      const resposta = await enviar(item)
      await db.out_parte_diaria_siga.update(item.id, {
        syncStatus: 'SYNCED',
        lastSyncAttempt: Date.now(),
        failureReason: null,
        rejeicao: null,
        resposta,
      })
      summary.accepted += 1
      if (resposta.simulado === true) summary.simulated += 1
      // gravou no SIGA: o que o aparelho guardava do equipamento naquele dia ficou velho (não lança erro)
      else await registrarGravacao(item, resposta)
    } catch (err) {
      const destino = await tratarFalha(item, err, summary)
      if (destino === 'PARAR') break
      if (destino === 'ESPERAR') equipamentosParados.add(item.mveId)
    }
  }
  return summary
}

/**
 * Guarda o resultado da falha no lançamento. PARAR = não adianta tentar os próximos agora; ESPERAR = este ficou na
 * fila, e os seguintes do mesmo equipamento esperam por ele; SEGUIR = recusado, os outros seguem.
 */
async function tratarFalha(
  item: OutParteDiariaSiga,
  err: unknown,
  summary: PushSummary,
): Promise<'PARAR' | 'ESPERAR' | 'SEGUIR'> {
  const api = err instanceof ApiError ? err : null
  const destino = classificarFalhaEnvioPD(
    api
      ? { status: api.status, message: api.message, code: api.code, details: api.details }
      : // erro que não veio do servidor (falha local): não recusa o lançamento, tenta de novo depois
        { status: 0, message: err instanceof Error ? err.message : String(err) },
    item.mve?.linhas ?? [],
    !!item.draftState,
  )
  if (destino.acao === 'REJEITADA') {
    await db.out_parte_diaria_siga.update(item.id, {
      syncStatus: 'REJEITADA',
      lastSyncAttempt: Date.now(),
      failureReason: destino.rejeicao.message,
      rejeicao: destino.rejeicao,
      retryCount: (item.retryCount ?? 0) + 1,
    })
    summary.rejected += 1
    summary.errors.push(destino.rejeicao.message)
    return 'SEGUIR'
  }
  if (api?.isUnauthorized) sessionStore.markTokenExpired()
  await db.out_parte_diaria_siga.update(item.id, {
    syncStatus: 'PENDING',
    lastSyncAttempt: Date.now(),
    failureReason: destino.motivo,
    retryCount: (item.retryCount ?? 0) + 1,
  })
  summary.failed += 1
  summary.errors.push(destino.motivo)
  // sem rede ou sem sessão os próximos falhariam igual; erro do servidor pode ser só deste lançamento
  return !api || api.isOffline || api.isUnauthorized ? 'PARAR' : 'ESPERAR'
}
