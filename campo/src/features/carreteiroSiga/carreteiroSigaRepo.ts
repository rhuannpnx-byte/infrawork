import { db } from '@/core/db/dexie'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutCarreteiroSiga } from '@/core/db/entities'
import { pushCarreteiroSigaOutbox, type PushSummary } from '@/core/sync/carreteiroSigaSync'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import {
  dadosDaFicha,
  normalizarEstado,
  type CarreteiroSigaFichaState,
} from './carreteiroSigaStore'
import { gravarRascunhoNaTransacao } from './draftCarreteiroSigaRepo'
import { montarFichaDto } from './fichaDto'
import { acertosDoServidor, fichasEsperando } from './frotaPropria'
import type { FichasPropriasNoServidor } from './tipos'

/**
 * Grava a ficha na fila de envio e tenta enviar na hora.
 *
 * Antes de gravar, todas as viagens passam pelas regras do SIGA e são normalizadas (`montarFichaDto`): ficha
 * inválida não entra na fila. O estado completo vai junto, para a ficha voltar a ser rascunho se o servidor
 * recusar. O rascunho sai na mesma transação.
 */
export async function salvarFichaCarreteiroSiga(
  state: CarreteiroSigaFichaState,
): Promise<{ pushResult: PushSummary | null }> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  if (!state.obraId) throw new Error('Ficha sem obra')
  const capturedAt = new Date().toISOString()
  const ficha = montarFichaDto(state, capturedAt)

  const out: OutCarreteiroSiga = {
    id: state.id,
    obraId: state.obraId,
    obraSigaId: ficha.obraId,
    obraSigaNome: state.obraSigaNome,
    tipo: state.tipo,
    mveId: ficha.mveId,
    mvePrefixo: state.mvePrefixo,
    mvePlaca: state.mvePlaca,
    proprio: state.mveProprio,
    dt: state.dt,
    ficha,
    draftState: JSON.stringify(dadosDaFicha({ ...state, rejeicao: null })),
    capturedAt,
    cadastradorNome: user.userNome,
    syncStatus: 'PENDING',
    lastSyncAttempt: null,
    failureReason: null,
    retryCount: 0,
    rejeicao: null,
    resposta: null,
  }

  await db.transaction('rw', db.out_carreteiro_siga, db.draft_carreteiro_siga, async () => {
    // mesmo id: salvar de novo uma ficha reaberta troca a que estava na fila, não duplica
    await db.out_carreteiro_siga.put(out)
    await db.draft_carreteiro_siga.delete(state.id)
  })

  let pushResult: PushSummary | null = null
  try {
    pushResult = await pushCarreteiroSigaOutbox()
  } catch (e) {
    console.warn('[carreteiroSigaRepo] envio falhou; a ficha fica na fila:', e)
  }
  // ciclo geral: atualiza o indicador e envia o que mais estiver na fila
  void triggerForegroundSync('post-save-carreteiro-siga', { ignoreCooldown: true })
  return { pushResult }
}

/**
 * Ficha recusada pelo servidor volta a ser rascunho, com a recusa junto (para destacar o campo), e sai da fila:
 * salvar de novo recria o envio. null se a ficha não está mais na fila ou se o estado guardado não abre.
 */
export async function reabrirFichaRecusada(id: string): Promise<CarreteiroSigaFichaState | null> {
  const row = await db.out_carreteiro_siga.get(id)
  if (!row?.draftState || row.syncStatus !== 'REJEITADA') return null
  let state: CarreteiroSigaFichaState
  try {
    state = { ...normalizarEstado(JSON.parse(row.draftState)), rejeicao: row.rejeicao ?? null }
  } catch {
    return null
  }
  await db.transaction('rw', db.out_carreteiro_siga, db.draft_carreteiro_siga, async () => {
    await db.out_carreteiro_siga.delete(id)
    await gravarRascunhoNaTransacao(state)
  })
  return state
}

/**
 * Ficha recusada por algo que o administrador resolve (módulo desligado, usuário sem vínculo…) volta para a fila
 * como está e é enviada de novo. O servidor reconhece o mesmo id, então reenviar não duplica.
 */
export async function reenviarFichaRecusada(id: string): Promise<boolean> {
  const voltou = await db.transaction('rw', db.out_carreteiro_siga, async () => {
    const row = await db.out_carreteiro_siga.get(id)
    if (row?.syncStatus !== 'REJEITADA') return false
    await db.out_carreteiro_siga.update(id, {
      syncStatus: 'PENDING',
      rejeicao: null,
      failureReason: null,
    })
    return true
  })
  if (voltou) void triggerForegroundSync('reenviar-carreteiro-siga', { ignoreCooldown: true })
  return voltou
}

/**
 * Pergunta ao servidor como estão as fichas de frota própria do usuário (as que esperam a parte diária e as que ele
 * não conseguiu gravar) e acerta, no aparelho, a situação das que este aparelho tem como "aguardando": a que já
 * entrou no SIGA ganha o número e o valor da ficha, a que foi encerrada guarda o motivo. null quando não deu para
 * perguntar (sem rede, sessão vencida, servidor fora): a tela fica com o que o aparelho sabe.
 */
export async function consultarFichasProprias(
  obraId: string,
): Promise<FichasPropriasNoServidor | null> {
  const daObra = await db.out_carreteiro_siga.where('obraId').equals(obraId).toArray()
  let servidor: FichasPropriasNoServidor
  try {
    servidor = await sigaCampoEndpoints.carreteiroPendentes(
      obraId,
      fichasEsperando(daObra).map((f) => f.id),
    )
  } catch (e) {
    if (!(e instanceof ApiError && e.isOffline)) {
      console.warn('[carreteiroSigaRepo] consulta das fichas de frota própria falhou:', e)
    }
    return null
  }
  const acertos = acertosDoServidor(daObra, servidor)
  if (acertos.length > 0) {
    await db.transaction('rw', db.out_carreteiro_siga, async () => {
      for (const a of acertos) {
        // só a ficha que continua enviada: se foi reaberta ou descartada nesse meio-tempo, fica como está
        const row = await db.out_carreteiro_siga.get(a.id)
        if (row?.syncStatus === 'SYNCED') {
          await db.out_carreteiro_siga.update(a.id, { resposta: a.resposta })
        }
      }
    })
  }
  return servidor
}

/** Tira de vez da fila uma ficha recusada (as viagens são perdidas). Ficha enviada ou aguardando envio não sai. */
export async function descartarFichaRecusada(id: string): Promise<void> {
  await db.transaction('rw', db.out_carreteiro_siga, async () => {
    const row = await db.out_carreteiro_siga.get(id)
    if (row?.syncStatus === 'REJEITADA') await db.out_carreteiro_siga.delete(id)
  })
}
