import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'

/**
 * A equipe escolhida na entrada do app (a conta do encarregado vê as tarefas de todas as equipes dele e pode ficar
 * numa só), lembrada no aparelho por usuário e obra. Padrão: todas.
 */
export const CHAVE_EQUIPE_DA_ENTRADA = 'infrawork-campo:equipe-da-entrada'

export interface EquipeEscolhida {
  id: string
  nome: string
}

export interface EquipeDaEntradaStore {
  porChave: Record<string, EquipeEscolhida | null>
  definir: (chave: string, equipe: EquipeEscolhida | null) => void
}

/** O store com o armazenamento dado (o do navegador no app; um de memória nos testes). */
export function criarEquipeDaEntrada(armazenamento: () => StateStorage) {
  return create<EquipeDaEntradaStore>()(
    persist(
      (set) => ({
        porChave: {},
        definir: (chave, equipe) => set((s) => ({ porChave: { ...s.porChave, [chave]: equipe } })),
      }),
      {
        name: CHAVE_EQUIPE_DA_ENTRADA,
        storage: createJSONStorage(armazenamento),
        version: 1,
        partialize: (s) => ({ porChave: s.porChave }),
      },
    ),
  )
}

export const useEquipeDaEntrada = criarEquipeDaEntrada(() => localStorage)
