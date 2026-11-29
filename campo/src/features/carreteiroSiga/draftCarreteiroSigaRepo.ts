import type { StoreApi, UseBoundStore } from 'zustand'
import { db } from '@/core/db/dexie'
import type { DraftCarreteiroSiga } from '@/core/db/entities'
import {
  dadosDaFicha,
  normalizarEstado,
  type CarreteiroSigaFichaState,
} from './carreteiroSigaStore'

/**
 * Rascunhos das fichas do Carreteiro do SIGA (`draft_carreteiro_siga`).
 *
 * O operador pode ter várias fichas em andamento (caminhões diferentes, materiais diferentes) e alternar entre
 * elas. Cada mudança da ficha aberta é gravada sozinha; o rascunho sobrevive a recarregar o app e funciona sem
 * sinal. Quando a ficha vai para a fila de envio, o rascunho sai.
 */

/** Ficha em que nada foi escolhido ainda: não vira rascunho. */
export function fichaVazia(s: CarreteiroSigaFichaState): boolean {
  return s.obraSigaId == null && s.mveId == null && s.viagens.length === 0
}

function paraRascunho(state: CarreteiroSigaFichaState): DraftCarreteiroSiga | null {
  if (!state.obraId || fichaVazia(state)) return null
  return {
    id: state.id,
    obraId: state.obraId,
    obraSigaId: state.obraSigaId,
    obraSigaNome: state.obraSigaNome,
    mveId: state.mveId,
    mvePrefixo: state.mvePrefixo,
    mvePlaca: state.mvePlaca,
    mveProprio: state.mveProprio,
    dt: state.dt,
    tipo: state.tipo,
    viagensCount: state.viagens.length,
    lastUpdatedAt: Date.now(),
    state: JSON.stringify(dadosDaFicha(state)),
  }
}

/**
 * Grava (ou atualiza) o rascunho da ficha. Se a ficha já está na fila de envio, não grava: a gravação automática
 * pode disparar logo depois de "Salvar ficha" e recriaria um rascunho de uma ficha que já foi.
 */
export async function gravarRascunho(state: CarreteiroSigaFichaState): Promise<void> {
  const rascunho = paraRascunho(state)
  if (!rascunho) return
  await db.transaction('rw', db.draft_carreteiro_siga, db.out_carreteiro_siga, async () => {
    if (await db.out_carreteiro_siga.get(rascunho.id)) return
    await db.draft_carreteiro_siga.put(rascunho)
  })
}

/** Como `gravarRascunho`, para usar dentro de uma transação que já tirou a ficha da fila (ficha recusada reaberta). */
export async function gravarRascunhoNaTransacao(state: CarreteiroSigaFichaState): Promise<void> {
  const rascunho = paraRascunho(state)
  if (rascunho) await db.draft_carreteiro_siga.put(rascunho)
}

/** Estado completo de um rascunho. null se não existe ou se o JSON não abre. */
export async function carregarRascunho(id: string): Promise<CarreteiroSigaFichaState | null> {
  const row = await db.draft_carreteiro_siga.get(id)
  if (!row) return null
  try {
    return normalizarEstado(JSON.parse(row.state))
  } catch (e) {
    console.warn('[draftCarreteiroSiga] rascunho ilegível', id, e)
    return null
  }
}

export async function excluirRascunho(id: string): Promise<void> {
  await db.draft_carreteiro_siga.delete(id)
}

/**
 * Gravação automática: acompanha o store e grava a ficha aberta a cada mudança, com um intervalo curto (rápido para
 * pegar as pausas de quem digita, sem gravar a cada tecla). Chamado uma vez, ao abrir o app.
 *
 * Abrir uma ficha (nova, rascunho ou recusada) não é mudança: só o que o operador alterar depois é gravado. Trocar
 * de ficha ou fechá-la cancela a gravação pendente da anterior.
 */
let ligado = false

export function bootstrapAutoSaveCarreteiroSiga(
  store: UseBoundStore<StoreApi<CarreteiroSigaFichaState>>,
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
    const id = s.id
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      const atual = store.getState()
      if (atual.id !== id) return
      void gravarRascunho(atual).catch((e) =>
        console.warn('[draftCarreteiroSiga] gravação automática falhou:', e),
      )
    }, 500)
  })
}
