import type { ToastKind } from './Toast'

export interface OpcoesDoToast {
  /** quanto tempo fica na tela (sem isto, o padrão do tipo) */
  ms?: number
  /** aparece logo acima deste elemento (o botão de salvar), em vez de embaixo da tela */
  acimaDe?: Element | null
}

/** Dispara um toast pelo barramento de eventos (o ToastHost escuta `monitor:toast`). */
export function showToast(kind: ToastKind, message: string, opcoes: OpcoesDoToast = {}): void {
  if (typeof window === 'undefined') return
  const caixa = opcoes.acimaDe?.getBoundingClientRect()
  // a distância do pé da tela até o topo do botão, com uma folga
  const bottom =
    caixa && caixa.height > 0
      ? Math.max(0, Math.round(window.innerHeight - caixa.top + 8))
      : undefined
  window.dispatchEvent(
    new CustomEvent('monitor:toast', { detail: { kind, message, ms: opcoes.ms, bottom } }),
  )
}
