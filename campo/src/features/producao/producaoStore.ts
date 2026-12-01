import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { GpsLancamento } from '@/core/db/entities'
import type { LadoChave, ServicoDto } from '@/types/dtos'
import { uuidv7 } from '@/lib/uuidv7'
import { hojeLocal } from '@/lib/datas'

/**
 * Sessão de produção em construção (Setup → Session): dia, frente e equipamento (obra com frentes), encarregado,
 * equipe e os apontamentos (um por serviço, ou um por lado). O rascunho fica gravado no aparelho a cada mudança (o
 * Android pode fechar o app no meio do lançamento ou uma atualização pode recarregar a página); ao finalizar, os
 * apontamentos vão para o outbox (`out_producao`).
 */
export const CHAVE_RASCUNHO_PRODUCAO = 'infrawork-campo:sessao-producao'
export interface ApontamentoDraft {
  id: string // uuid — vira o app_uuid no servidor
  servico: ServicoDto
  qtd: number | null
  localId: string | null
  localNome: string | null
  estacaInicial: string
  estacaFinal: string
  posicaoInicioM: number | null
  posicaoFimM: number | null
  materialQtd: number | null
  obs: string | null
  // ── medida (serviço com forma de medir; ausentes no rascunho antigo) ──
  lado?: LadoChave | null
  /** o nome do lado no local ("Sul") */
  ladoNome?: string | null
  faixa?: string | null
  comprimentoM?: number | null
  larguraM?: number | null
  espessuraM?: number | null
  chuva?: boolean
  gps?: GpsLancamento | null
  /** situação na fila quando a sessão foi reaberta (sem valor = novo ou editado nesta sessão) */
  syncStatus?: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  failureReason?: string | null
}

export interface ProducaoSessionState {
  obraId: string | null
  obraCodigo: string
  dt: string
  /** frente de serviço (obra com frentes); null na obra comum */
  frenteId: string | null
  frenteNome: string | null
  /** equipamento da obra (frente que lança por equipamento): a equipe vem dele */
  equipamentoId: string | null
  equipamentoApelido: string | null
  equipeId: string | null
  equipeNome: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  itens: ApontamentoDraft[]
}

interface ProducaoStore extends ProducaoSessionState {
  setObra: (id: string, codigo: string) => void
  setFrente: (id: string | null, nome: string | null) => void
  setEquipamento: (id: string | null, apelido: string | null) => void
  setEncarregado: (id: string | null, nome: string | null) => void
  setEquipe: (id: string | null, nome: string | null) => void
  setDt: (dt: string) => void
  setItens: (itens: ApontamentoDraft[]) => void
  addOrUpdateItem: (item: ApontamentoDraft) => void
  removeItem: (id: string) => void
  reset: () => void
}

const initial = (): ProducaoSessionState => ({
  obraId: null,
  obraCodigo: '',
  dt: hojeLocal(),
  frenteId: null,
  frenteNome: null,
  equipamentoId: null,
  equipamentoApelido: null,
  equipeId: null,
  equipeNome: null,
  encarregadoId: null,
  encarregadoNome: null,
  itens: [],
})

/** O rascunho gravado pela versão 1 (antes das frentes) ganha frente e equipamento vazios; os itens ficam. */
export function migrarRascunho(persistido: unknown, versao: number): Partial<ProducaoSessionState> {
  const s = (persistido ?? {}) as Partial<ProducaoSessionState>
  if (versao < 2)
    return {
      ...s,
      frenteId: s.frenteId ?? null,
      frenteNome: s.frenteNome ?? null,
      equipamentoId: s.equipamentoId ?? null,
      equipamentoApelido: s.equipamentoApelido ?? null,
      itens: Array.isArray(s.itens) ? s.itens : [],
    }
  return s
}

export const useProducaoStore = create<ProducaoStore>()(
  persist(
    (set) => ({
      ...initial(),
      setObra: (id, codigo) =>
        set((s) =>
          s.obraId === id
            ? { obraCodigo: codigo }
            : {
                obraId: id,
                obraCodigo: codigo,
                frenteId: null,
                frenteNome: null,
                equipamentoId: null,
                equipamentoApelido: null,
                equipeId: null,
                equipeNome: null,
                encarregadoId: null,
                encarregadoNome: null,
              },
        ),
      setFrente: (id, nome) =>
        set((s) =>
          s.frenteId === id
            ? { frenteNome: nome }
            : { frenteId: id, frenteNome: nome, equipamentoId: null, equipamentoApelido: null },
        ),
      setEquipamento: (id, apelido) => set({ equipamentoId: id, equipamentoApelido: apelido }),
      setEncarregado: (id, nome) => set({ encarregadoId: id, encarregadoNome: nome }),
      setEquipe: (id, nome) => set({ equipeId: id, equipeNome: nome }),
      setDt: (dt) => set({ dt }),
      setItens: (itens) => set({ itens }),
      addOrUpdateItem: (item) =>
        set((s) => {
          const i = s.itens.findIndex((x) => x.id === item.id)
          if (i < 0) return { itens: [...s.itens, item] }
          const next = s.itens.slice()
          next[i] = item
          return { itens: next }
        }),
      removeItem: (id) => set((s) => ({ itens: s.itens.filter((i) => i.id !== id) })),
      reset: () => set(initial()),
    }),
    {
      name: CHAVE_RASCUNHO_PRODUCAO,
      storage: createJSONStorage(() => localStorage),
      version: 2,
      migrate: (persistido, versao) => migrarRascunho(persistido, versao) as ProducaoStore,
      partialize: (s) => ({
        obraId: s.obraId,
        obraCodigo: s.obraCodigo,
        dt: s.dt,
        frenteId: s.frenteId,
        frenteNome: s.frenteNome,
        equipamentoId: s.equipamentoId,
        equipamentoApelido: s.equipamentoApelido,
        equipeId: s.equipeId,
        equipeNome: s.equipeNome,
        encarregadoId: s.encarregadoId,
        encarregadoNome: s.encarregadoNome,
        itens: s.itens,
      }),
    },
  ),
)

export function novoApontamento(servico: ServicoDto): ApontamentoDraft {
  return {
    id: uuidv7(),
    servico,
    qtd: null,
    localId: null,
    localNome: null,
    estacaInicial: '',
    estacaFinal: '',
    posicaoInicioM: null,
    posicaoFimM: null,
    materialQtd: null,
    obs: null,
  }
}
