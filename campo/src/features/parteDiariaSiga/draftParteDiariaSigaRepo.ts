import type { StoreApi, UseBoundStore } from 'zustand'
import { db } from '@/core/db/dexie'
import type { DraftParteDiariaSiga } from '@/core/db/entities'
import {
  dadosDoLancamento,
  normalizarEstado,
  type ParteDiariaSigaState,
} from './parteDiariaSigaStore'

/**
 * Rascunhos das partes diárias do SIGA (`draft_parte_diaria_siga`).
 *
 * O operador pode ter vários lançamentos em andamento (um por equipamento) e alternar entre eles. Cada mudança do
 * lançamento aberto é gravada sozinha; o rascunho sobrevive a recarregar o app e funciona sem sinal. Quando o
 * lançamento vai para a fila de envio, o rascunho sai.
 */

/** Lançamento sem equipamento escolhido: não vira rascunho. */
export function lancamentoVazio(s: ParteDiariaSigaState): boolean {
  return s.mveId == null
}

function paraRascunho(state: ParteDiariaSigaState): DraftParteDiariaSiga | null {
  if (!state.obraId || lancamentoVazio(state)) return null
  return {
    id: state.id,
    obraId: state.obraId,
    modulo: state.modulo,
    mveId: state.mveId,
    mvePrefixo: state.mvePrefixo,
    mveDescricao: state.mveDescricao,
    dt: state.dt,
    linhasCount: state.modulo === 'EPP' ? (state.epp.dtInicial ? 1 : 0) : state.linhas.length,
    lastUpdatedAt: Date.now(),
    state: JSON.stringify(dadosDoLancamento(state)),
  }
}

/**
 * Grava (ou atualiza) o rascunho. Se o lançamento já está na fila de envio, não grava: a gravação automática pode
 * disparar logo depois de "Salvar" e recriaria um rascunho de um lançamento que já foi.
 */
export async function gravarRascunho(state: ParteDiariaSigaState): Promise<void> {
  const rascunho = paraRascunho(state)
  if (!rascunho) return
  await db.transaction('rw', db.draft_parte_diaria_siga, db.out_parte_diaria_siga, async () => {
    if (await db.out_parte_diaria_siga.get(rascunho.id)) return
    await db.draft_parte_diaria_siga.put(rascunho)
  })
}

/** Como `gravarRascunho`, para usar dentro de uma transação que já tirou o lançamento da fila (recusado reaberto). */
export async function gravarRascunhoNaTransacao(state: ParteDiariaSigaState): Promise<void> {
  const rascunho = paraRascunho(state)
  if (rascunho) await db.draft_parte_diaria_siga.put(rascunho)
}

/** Estado completo de um rascunho. null se não existe ou se o JSON não abre. */
export async function carregarRascunho(id: string): Promise<ParteDiariaSigaState | null> {
  const row = await db.draft_parte_diaria_siga.get(id)
  if (!row) return null
  try {
    return normalizarEstado(JSON.parse(row.state))
  } catch (e) {
    console.warn('[draftParteDiariaSiga] rascunho ilegível', id, e)
    return null
  }
}

export async function excluirRascunho(id: string): Promise<void> {
  await db.draft_parte_diaria_siga.delete(id)
}

/** O que o operador preenche. Contexto e apoio vêm do servidor e do aparelho: renová-los não é edição. */
function mudouOQueOOperadorPreenche(a: ParteDiariaSigaState, b: ParteDiariaSigaState): boolean {
  return (
    a.obraId !== b.obraId ||
    a.dt !== b.dt ||
    a.mveId !== b.mveId ||
    a.linhas !== b.linhas ||
    a.epp !== b.epp ||
    a.rejeicao !== b.rejeicao
  )
}

/**
 * Gravação automática: acompanha o store e grava o lançamento aberto a cada mudança, com um intervalo curto (rápido
 * para pegar as pausas de quem digita, sem gravar a cada tecla). Chamado uma vez, ao abrir o app.
 *
 * Abrir um lançamento (novo, rascunho ou recusado) não é mudança, nem a chegada do contexto do SIGA: só o que o
 * operador alterar depois é gravado. Trocar de lançamento ou fechá-lo cancela a gravação pendente do anterior.
 */
let ligado = false

export function bootstrapAutoSaveParteDiariaSiga(
  store: UseBoundStore<StoreApi<ParteDiariaSigaState>>,
): void {
  if (ligado) return
  ligado = true
  let timer: ReturnType<typeof setTimeout> | null = null
  store.subscribe((s, anterior) => {
    if (s.id !== anterior.id) {
      if (timer) clearTimeout(timer)
      timer = null
      return
    }
    if (!mudouOQueOOperadorPreenche(s, anterior)) return
    const id = s.id
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      const atual = store.getState()
      if (atual.id !== id) return
      void gravarRascunho(atual).catch((e) =>
        console.warn('[draftParteDiariaSiga] gravação automática falhou:', e),
      )
    }, 500)
  })
}
