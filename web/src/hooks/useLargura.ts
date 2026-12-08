import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

/** Largura do elemento, acompanhando o redimensionamento (para gráficos em SVG desenhados em px). */
export function useLargura<T extends HTMLElement>(inicial = 600): [RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [largura, setLargura] = useState(inicial)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const medir = (): void => setLargura(Math.max(0, Math.round(el.getBoundingClientRect().width)))
    medir()
    const obs = new ResizeObserver(medir)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  return [ref, largura]
}
