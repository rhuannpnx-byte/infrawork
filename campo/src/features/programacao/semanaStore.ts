import { create } from 'zustand'
import type { QualSemana } from './regras'

/**
 * A semana escolhida na lista de trechos por fazer, por obra, enquanto o app está aberto: abrir um trecho e voltar
 * mantém a semana. A entrada do app usa o mesmo lugar para abrir a lista já na semana que vem. Sem escolha, a lista
 * abre na semana padrão (a atual quando tem trechos).
 */
interface SemanaStore {
  porObra: Record<string, QualSemana | null>
  definir: (obraId: string, qual: QualSemana | null) => void
}

export const useSemanaDaProgramacao = create<SemanaStore>()((set) => ({
  porObra: {},
  definir: (obraId, qual) => set((s) => ({ porObra: { ...s.porObra, [obraId]: qual } })),
}))
