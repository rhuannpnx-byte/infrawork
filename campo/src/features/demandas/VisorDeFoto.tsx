import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus, X } from 'lucide-react'
import { useFolha } from '@/features/common/useFolha'

const MIN = 1
const MAX = 5
const prender = (v: number) => Math.min(MAX, Math.max(MIN, v))

/**
 * A foto em tela cheia, com zoom: pinça com dois dedos, toque duplo (1× ↔ 2,5×) e os botões + e − (para quem usa
 * leitor de tela ou luva). Com zoom, um dedo arrasta a foto (a rolagem da própria caixa). Esc ou "Fechar" sai.
 * Fundo preto, como a câmera: a foto é o assunto. Desenhado direto no `body` (portal): dentro de uma lista com
 * espaçamento, a margem dela empurrava a tela cheia para baixo.
 */
export function VisorDeFoto({
  url,
  titulo,
  onFechar,
  acao,
}: {
  url: string
  titulo: string
  onFechar: () => void
  /** um botão embaixo da foto (excluir a que ainda não foi enviada) */
  acao?: { rotulo: string; onClick: () => void } | null
}) {
  const ref = useFolha<HTMLDivElement>(true, onFechar)
  const caixa = useRef<HTMLDivElement>(null)
  const tituloId = useId()
  const [escala, setEscala] = useState(1)
  const escalaRef = useRef(1)
  escalaRef.current = escala

  // pinça: dois dedos mudam a escala (o navegador não dá o zoom da página: touch-action deixa só arrastar)
  useEffect(() => {
    const el = caixa.current
    if (!el) return
    let inicio: { dist: number; escala: number } | null = null
    const dist = (t: TouchList) =>
      Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY)
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) inicio = { dist: dist(e.touches), escala: escalaRef.current }
    }
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !inicio) return
      e.preventDefault()
      setEscala(prender((inicio.escala * dist(e.touches)) / inicio.dist))
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) inicio = null
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
    }
  }, [])

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={tituloId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-black outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
      data-testid="visor-de-foto"
    >
      <div className="flex items-center gap-2 bg-black pb-2 pt-safe-plus-2 px-safe-4">
        <h2 id={tituloId} className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
          {titulo}
        </h2>
        <button
          type="button"
          onClick={() => setEscala((e) => prender(e / 1.5))}
          disabled={escala <= MIN}
          aria-label="Diminuir o zoom"
          className="flex h-11 w-11 items-center justify-center rounded-md text-white hover:bg-white/10 disabled:opacity-40"
        >
          <Minus className="h-5 w-5" aria-hidden />
        </button>
        <span className="tabular w-12 text-center text-xs text-white" aria-live="polite">
          {escala.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×
        </span>
        <button
          type="button"
          onClick={() => setEscala((e) => prender(e * 1.5))}
          disabled={escala >= MAX}
          aria-label="Aumentar o zoom"
          className="flex h-11 w-11 items-center justify-center rounded-md text-white hover:bg-white/10 disabled:opacity-40"
        >
          <Plus className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar a foto"
          className="flex h-11 w-11 items-center justify-center rounded-md text-white hover:bg-white/10"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      {/* a caixa rola com o teclado também (setas), quando a foto está ampliada */}
      <div
        ref={caixa}
        className="flex-1 overflow-auto focus-visible:ring-inset"
        style={{ touchAction: 'pan-x pan-y' }}
        tabIndex={0}
        role="region"
        aria-label="Foto ampliada: arraste para ver o resto"
        onDoubleClick={() => setEscala((e) => (e > 1 ? 1 : 2.5))}
      >
        <div
          className="flex min-h-full items-center justify-center"
          style={{ width: `${escala * 100}%`, minWidth: '100%' }}
        >
          <img
            src={url}
            alt={titulo}
            className="block h-auto w-full select-none"
            style={{ maxWidth: 'none' }}
            draggable={false}
          />
        </div>
      </div>
      {acao && (
        <div className="bg-black pt-2 pb-safe-plus-3 px-safe-4">
          <button
            type="button"
            onClick={acao.onClick}
            className="flex min-h-touch w-full items-center justify-center rounded-md border border-white/40 px-4 text-sm font-semibold text-white hover:bg-white/10"
          >
            {acao.rotulo}
          </button>
        </div>
      )}
    </div>,
    document.body,
  )
}
