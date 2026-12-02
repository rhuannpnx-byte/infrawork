/**
 * O local do item no mapa: o traçado do eixo, as marcações de km e o ponto (ou o trecho, do km inicial ao final)
 * posto sobre a linha pela posição (metros internos do local) com `posicionarMarcadores`.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { loadLeaflet } from '@/lib/leaflet/carregar'
import { addBaseMapEsri } from '@/lib/leaflet/tiles'
import {
  COR_TRACADO_FUNDO,
  corDoStatus,
  desenharMarcacao,
  htmlAlfinete,
  prepararPainelMarcacoes
} from '@/lib/leaflet/marcador-estoque'
import {
  filtrarPorZoom,
  marcadoresDoTrecho,
  posicionarMarcadores
} from '@/features/planejamento/lib/marcadores-mapa'
import { linhaDoTrecho } from '@/features/planejamento/lib/trecho'
import type { ObraTrecho } from '@/types/gerencial'

/** Pontos ao longo da linha, de `ini` a `fim` (metros), para desenhar o trecho do item. */
function pontosDoTrecho(coords: number[][], ini: number, fim: number): [number, number][] {
  const passos = Math.max(2, Math.min(200, Math.ceil((fim - ini) / 25)))
  const marcas = Array.from({ length: passos + 1 }, (_, i) => ({
    posicaoM: ini + ((fim - ini) * i) / passos
  }))
  return posicionarMarcadores(coords, marcas).map((p) => [p.lat, p.lng])
}

export function MapaItemDemanda({
  trecho,
  inicioM,
  fimM,
  rotulo
}: {
  trecho: ObraTrecho
  inicioM: number
  fimM: number | null
  rotulo: string
}): ReactNode {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const linha = linhaDoTrecho(trecho)
    if (!linha || !ref.current) return
    let cancelado = false
    let mapa: import('leaflet').Map | null = null
    let observador: ResizeObserver | null = null
    void (async () => {
      const L = await loadLeaflet()
      if (cancelado || !ref.current) return
      mapa = L.map(ref.current, { zoomControl: false, attributionControl: false, maxZoom: 18 })
      L.control.zoom({ zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(mapa)
      addBaseMapEsri(mapa, L)
      prepararPainelMarcacoes(mapa)
      const coords = linha.coordinates as number[][]
      L.polyline(
        coords.map((c) => [c[1]!, c[0]!] as [number, number]),
        { color: COR_TRACADO_FUNDO, weight: 3, opacity: 0.85, interactive: false }
      ).addTo(mapa)
      const [a, b] =
        fimM != null ? [Math.min(inicioM, fimM), Math.max(inicioM, fimM)] : [inicioM, inicioM]
      const pontos = b > a ? pontosDoTrecho(coords, a, b) : []
      if (pontos.length > 1)
        L.polyline(pontos, { color: corDoStatus('baixo'), weight: 7, opacity: 0.9 })
          .bindTooltip(rotulo, { sticky: true })
          .addTo(mapa)
      const [p0] = posicionarMarcadores(coords, [{ posicaoM: inicioM }])
      if (p0)
        L.marker([p0.lat, p0.lng], {
          icon: L.divIcon({ className: '', iconSize: [0, 0], html: htmlAlfinete() }),
          title: rotulo,
          alt: rotulo,
          keyboard: false
        }).addTo(mapa)
      // marcações de km por perto (desbastadas pelo zoom)
      const marcas = posicionarMarcadores(coords, marcadoresDoTrecho(trecho))
      const camada = L.layerGroup().addTo(mapa)
      const desenhar = (): void => {
        if (!mapa) return
        camada.clearLayers()
        const naTela = mapa.getBounds().pad(0.1)
        for (const m of filtrarPorZoom(marcas, mapa.getZoom(), mapa.getCenter().lat))
          if (naTela.contains([m.lat, m.lng])) desenharMarcacao(L, camada, m)
      }
      if (pontos.length > 1)
        mapa.fitBounds(L.latLngBounds(pontos), { padding: [30, 30], maxZoom: 17 })
      else if (p0) mapa.setView([p0.lat, p0.lng], 16)
      desenhar()
      mapa.on('moveend zoomend', desenhar)
      observador = new ResizeObserver(() => mapa?.invalidateSize())
      observador.observe(ref.current)
    })()
    return () => {
      cancelado = true
      observador?.disconnect()
      mapa?.remove()
    }
  }, [trecho, inicioM, fimM, rotulo])
  return (
    <div
      ref={ref}
      role="application"
      aria-label={`Mapa do item: ${rotulo}`}
      className="h-56 w-full overflow-hidden rounded border border-border bg-bg-elevated"
    />
  )
}
