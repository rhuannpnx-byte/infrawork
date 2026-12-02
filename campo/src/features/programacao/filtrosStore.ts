import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { SEM_FILTRO, type FiltroDaProgramacao } from './regras'

/**
 * O filtro da programação (frente e executor), lembrado no aparelho por usuário e obra: o apontador escolhe o trator
 * ou a equipe dele uma vez e o app abre a semana (e o cartão da tela inicial) já com ele, mesmo depois de fechar o app.
 * Padrão: todos.
 */
export const CHAVE_FILTROS_PROGRAMACAO = 'infrawork-campo:filtros-programacao'

export interface FiltrosProgramacaoStore {
  porChave: Record<string, FiltroDaProgramacao>
  definir: (chave: string, f: Partial<FiltroDaProgramacao>) => void
}

/** A chave do filtro: o usuário e a obra (dois apontadores no mesmo aparelho não herdam o filtro um do outro). */
export const chaveDoFiltro = (userId: string | null | undefined, obraId: string | null | undefined): string =>
  `${userId ?? ''}:${obraId ?? ''}`

/** O filtro guardado de uma chave (sem nada guardado: todos). */
export const filtroDe = (s: Pick<FiltrosProgramacaoStore, 'porChave'>, chave: string): FiltroDaProgramacao =>
  s.porChave[chave] ?? SEM_FILTRO

/** O store com o armazenamento dado (o do navegador no app; um de memória nos testes). */
export function criarFiltrosProgramacao(armazenamento: () => StateStorage) {
  return create<FiltrosProgramacaoStore>()(
    persist(
      (set) => ({
        porChave: {},
        definir: (chave, f) =>
          set((s) => ({ porChave: { ...s.porChave, [chave]: { ...filtroDe(s, chave), ...f } } })),
      }),
      {
        name: CHAVE_FILTROS_PROGRAMACAO,
        storage: createJSONStorage(armazenamento),
        version: 1,
        partialize: (s) => ({ porChave: s.porChave }),
      },
    ),
  )
}

export const useFiltrosProgramacao = criarFiltrosProgramacao(() => localStorage)
