import { createContext, useContext } from 'react'
import type { AppRouter } from './router'

/**
 * A aba em que o componente está (id e router), para quem precisa agir sobre a própria aba: o aviso de
 * alteração não salva bloqueia a navegação dela e é perguntado ao fechá-la. Fora do sistema de abas (diálogos
 * globais do shell), vale `null`.
 */
export interface AbaAtual {
  id: string
  router: AppRouter
}

export const TabContext = createContext<AbaAtual | null>(null)

export function useAbaAtual(): AbaAtual | null {
  return useContext(TabContext)
}
