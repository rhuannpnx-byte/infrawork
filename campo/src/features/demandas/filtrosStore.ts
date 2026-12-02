import { create } from 'zustand'
import type { Filtros } from './regras'

/**
 * Os filtros da lista de demandas (grupo/equipe e tipo), por obra, enquanto o app está aberto: abrir um item e voltar
 * mantém o que o operador escolheu.
 */
interface FiltrosStore {
  porObra: Record<string, Filtros>
  definir: (obraId: string, f: Partial<Filtros>) => void
}

export const SEM_FILTRO: Filtros = { grupo: null, tipo: null }

export const useFiltrosDemandas = create<FiltrosStore>()((set) => ({
  porObra: {},
  definir: (obraId, f) =>
    set((s) => ({
      porObra: { ...s.porObra, [obraId]: { ...(s.porObra[obraId] ?? SEM_FILTRO), ...f } },
    })),
}))
