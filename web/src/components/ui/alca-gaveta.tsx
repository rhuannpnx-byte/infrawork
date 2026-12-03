import {
  useEffect,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { LARGURA_MINIMA_GAVETA, larguraArrastada, limitarLargura } from '@/lib/gavetas/largura'

const PASSO_TECLADO = 16

interface Props {
  /** A gaveta cuja largura muda (precisa de `position: relative` ou ser `absolute`/`fixed`). */
  alvo: RefObject<HTMLElement | null>
  /** Lado da tela em que a gaveta está presa: a alça fica na borda oposta. */
  lado: 'direita' | 'esquerda'
  /** Nome da gaveta, para o leitor de tela ("Largura de …"). */
  rotulo: string
  /** Largura escolhida (null = a padrão da gaveta). */
  largura: number | null
  /** Grava a largura no fim do arraste ou a cada tecla; `null` volta à padrão. */
  aoDefinir: (largura: number | null) => void
  minimo?: number
  /** Maior largura, lida na hora (a tela pode ter mudado). Padrão: a tela menos 48 px. */
  maximo?: () => number
}

/**
 * Alça na borda interna de uma gaveta: arrastar aumenta ou diminui a largura, as setas fazem o mesmo com ela em
 * foco e o duplo clique volta à largura padrão. Durante o arraste a largura muda direto no elemento (sem refazer o
 * conteúdo da gaveta a cada movimento); no fim, vai para `aoDefinir`. Vai no fim da gaveta, para o foco inicial
 * de uma camada modal continuar no conteúdo.
 */
export function AlcaGaveta({
  alvo,
  lado,
  rotulo,
  largura,
  aoDefinir,
  minimo = LARGURA_MINIMA_GAVETA,
  maximo = () => window.innerWidth - 48
}: Props): ReactNode {
  const [arrastando, setArrastando] = useState(false)
  const [medida, setMedida] = useState<number | null>(null)

  // largura de agora, para o leitor de tela (também a padrão, que vem do CSS, e durante o arraste)
  useEffect(() => {
    const el = alvo.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setMedida(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [alvo])

  const atual = (): number => alvo.current?.getBoundingClientRect().width ?? largura ?? minimo
  const limitar = (l: number): number => limitarLargura(l, minimo, maximo())

  const aoApertar = (e: PointerEvent<HTMLSpanElement>): void => {
    if (e.button !== 0 || !alvo.current) return
    e.preventDefault()
    e.stopPropagation()
    const alca = e.currentTarget
    const el = alvo.current
    const x0 = e.clientX
    const l0 = atual()
    const inlineAntes = el.style.width
    let ultima = l0
    alca.setPointerCapture(e.pointerId)
    setArrastando(true)
    const selecaoAntes = document.body.style.userSelect
    const cursorAntes = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    const mover = (ev: globalThis.PointerEvent): void => {
      ultima = limitar(larguraArrastada(l0, ev.clientX - x0, lado))
      el.style.width = `${ultima}px`
    }
    const soltar = (): void => {
      alca.removeEventListener('pointermove', mover)
      alca.removeEventListener('pointerup', soltar)
      alca.removeEventListener('pointercancel', soltar)
      document.body.style.userSelect = selecaoAntes
      document.body.style.cursor = cursorAntes
      setArrastando(false)
      // clique sem arrastar não fixa a largura padrão como escolhida
      if (Math.abs(ultima - l0) >= 1) aoDefinir(ultima)
      else el.style.width = inlineAntes
    }
    alca.addEventListener('pointermove', mover)
    alca.addEventListener('pointerup', soltar)
    alca.addEventListener('pointercancel', soltar)
  }

  const aoTeclar = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    e.stopPropagation()
    const passo = (e.shiftKey ? 4 : 1) * PASSO_TECLADO
    const paraDireita = e.key === 'ArrowRight' ? passo : -passo
    aoDefinir(limitar(larguraArrastada(atual(), paraDireita, lado)))
  }

  return (
    <span
      className="alca-gaveta"
      data-lado={lado}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Largura de ${rotulo}`}
      aria-valuemin={minimo}
      aria-valuemax={4000}
      aria-valuenow={Math.round(medida ?? largura ?? minimo)}
      tabIndex={0}
      title="Arraste para mudar a largura. Duplo clique volta à largura padrão."
      data-arrastando={arrastando ? '' : undefined}
      onPointerDown={aoApertar}
      onKeyDown={aoTeclar}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        aoDefinir(null)
      }}
    />
  )
}
