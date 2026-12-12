import { useEffect, type RefObject } from 'react'

/**
 * A tela com rodapé preso informa a altura dele em `--rodape-da-tela`: os avisos do app ("Enviado: 1 lançamento")
 * sobem para cima do rodapé e não cobrem o botão que está nele (ver `Toast`).
 */
export function useRodapeDaTela(ref: RefObject<HTMLElement>, ativo = true): void {
  useEffect(() => {
    const el = ref.current
    if (!ativo || !el) return
    const raiz = document.documentElement
    const medir = () => raiz.style.setProperty('--rodape-da-tela', `${el.offsetHeight}px`)
    medir()
    const obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    obs?.observe(el)
    return () => {
      obs?.disconnect()
      raiz.style.removeProperty('--rodape-da-tela')
    }
  }, [ref, ativo])
}
