import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutParteDiariaSiga } from '@/core/db/entities'
import type { PushSummary } from '@/core/sync/carreteiroSigaSync'
import { pushParteDiariaSigaOutbox } from '@/core/sync/parteDiariaSigaSync'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import { gravarRascunhoNaTransacao } from './draftParteDiariaSigaRepo'
import { montarLancamentoEpp, montarLancamentoMve } from './lancamentoDto'
import {
  dadosDoLancamento,
  normalizarEstado,
  type ParteDiariaSigaState,
} from './parteDiariaSigaStore'

/**
 * Grava a parte diária na fila de envio e tenta enviar na hora.
 *
 * Antes de gravar, o lançamento passa pelas regras do SIGA (`montarLancamentoMve` / `montarLancamentoEpp`):
 * lançamento inválido não entra na fila. O estado completo vai junto, para voltar a ser rascunho se o servidor
 * recusar. O rascunho sai na mesma transação.
 */
export async function salvarParteDiariaSiga(
  state: ParteDiariaSigaState,
): Promise<{ pushResult: PushSummary | null }> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  if (!state.obraId) throw new Error('Parte diária sem obra')
  if (state.mveId == null || state.modulo == null) {
    throw new Error('Parte diária incompleta: escolha o equipamento.')
  }
  const capturedAt = new Date().toISOString()
  const mve = state.modulo === 'MVE' ? montarLancamentoMve(state, capturedAt) : null
  const epp = state.modulo === 'EPP' ? montarLancamentoEpp(state, capturedAt) : null

  const out: OutParteDiariaSiga = {
    id: state.id,
    obraId: state.obraId,
    modulo: state.modulo,
    mveId: state.mveId,
    mvePrefixo: state.mvePrefixo,
    mveDescricao: state.mveDescricao,
    dt: state.dt,
    mve,
    epp,
    draftState: JSON.stringify(dadosDoLancamento({ ...state, rejeicao: null })),
    capturedAt,
    cadastradorNome: user.userNome,
    syncStatus: 'PENDING',
    lastSyncAttempt: null,
    failureReason: null,
    retryCount: 0,
    rejeicao: null,
    resposta: null,
  }

  await db.transaction('rw', db.out_parte_diaria_siga, db.draft_parte_diaria_siga, async () => {
    // mesmo id: salvar de novo um lançamento reaberto troca o que estava na fila, não duplica
    await db.out_parte_diaria_siga.put(out)
    await db.draft_parte_diaria_siga.delete(state.id)
  })

  let pushResult: PushSummary | null = null
  try {
    pushResult = await pushParteDiariaSigaOutbox()
  } catch (e) {
    console.warn('[parteDiariaSigaRepo] envio falhou; a parte diária fica na fila:', e)
  }
  // ciclo geral: atualiza o indicador e envia o que mais estiver na fila
  void triggerForegroundSync('post-save-parte-diaria-siga', { ignoreCooldown: true })
  return { pushResult }
}

/**
 * Parte diária recusada pelo servidor volta a ser rascunho, com a recusa junto (para destacar o campo), e sai da
 * fila: salvar de novo recria o envio. null se não está mais na fila ou se o estado guardado não abre.
 */
export async function reabrirParteRecusada(id: string): Promise<ParteDiariaSigaState | null> {
  const row = await db.out_parte_diaria_siga.get(id)
  if (!row?.draftState || row.syncStatus !== 'REJEITADA') return null
  let state: ParteDiariaSigaState
  try {
    state = { ...normalizarEstado(JSON.parse(row.draftState)), rejeicao: row.rejeicao ?? null }
  } catch {
    return null
  }
  await db.transaction('rw', db.out_parte_diaria_siga, db.draft_parte_diaria_siga, async () => {
    await db.out_parte_diaria_siga.delete(id)
    await gravarRascunhoNaTransacao(state)
  })
  return state
}

/**
 * Parte diária recusada por algo que o administrador resolve (módulo desligado, usuário sem vínculo…) volta para a
 * fila como está e é enviada de novo, sem redigitar.
 */
export async function reenviarParteRecusada(id: string): Promise<boolean> {
  const voltou = await db.transaction('rw', db.out_parte_diaria_siga, async () => {
    const row = await db.out_parte_diaria_siga.get(id)
    if (row?.syncStatus !== 'REJEITADA') return false
    await db.out_parte_diaria_siga.update(id, {
      syncStatus: 'PENDING',
      rejeicao: null,
      failureReason: null,
    })
    return true
  })
  if (voltou) void triggerForegroundSync('reenviar-parte-diaria-siga', { ignoreCooldown: true })
  return voltou
}

/** Tira de vez da fila uma parte diária recusada (o lançamento é perdido). Enviada ou aguardando envio não sai. */
export async function descartarParteRecusada(id: string): Promise<void> {
  await db.transaction('rw', db.out_parte_diaria_siga, async () => {
    const row = await db.out_parte_diaria_siga.get(id)
    if (row?.syncStatus === 'REJEITADA') await db.out_parte_diaria_siga.delete(id)
  })
}
