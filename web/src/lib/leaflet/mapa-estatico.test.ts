/** A conta do mapa em imagem: projeção, zoom que cabe, escala e desbaste das marcações. */
import { describe, expect, it } from 'vitest'
import {
  barraDeEscala,
  marcacoesVisiveis,
  metrosPorPixel,
  pixelDoMundo,
  vistaDoMapa,
  zoomQueCabe
} from './mapa-estatico'

describe('mapa estático', () => {
  it('projeção Web Mercator: o centro do mundo e os cantos', () => {
    expect(pixelDoMundo({ lat: 0, lng: 0 }, 0)).toEqual({ x: 128, y: 128 })
    const p = pixelDoMundo({ lat: 85.05112878, lng: 180 }, 1)
    expect(p.x).toBeCloseTo(512, 6)
    expect(p.y).toBeCloseTo(0, 3)
  })

  it('metros por pixel no equador e a 60°', () => {
    expect(metrosPorPixel(0, 0)).toBeCloseTo(156543.03, 1)
    expect(metrosPorPixel(60, 1)).toBeCloseTo(156543.03392 / 4, 1)
  })

  it('zoom que cabe: o maior em que os pontos cabem com a margem', () => {
    const pts = [
      { lat: -16, lng: -49 },
      { lat: -16, lng: -48.99 }
    ]
    const z = zoomQueCabe(pts, 760, 320, 44, 17)
    const largura = (zz: number): number =>
      pixelDoMundo(pts[1]!, zz).x - pixelDoMundo(pts[0]!, zz).x
    expect(largura(z)).toBeLessThanOrEqual(760 - 88)
    expect(largura(z + 1)).toBeGreaterThan(760 - 88)
    // pedido curtinho: para no zoom máximo
    expect(zoomQueCabe([pts[0]!, { lat: -16, lng: -48.9999 }], 760, 320, 44, 17)).toBe(17)
  })

  it('vista: ponto sozinho em zoom de rua; trecho com o centro entre as pontas', () => {
    expect(vistaDoMapa([], { lat: -16, lng: -49 }, 760, 320)).toEqual({
      centro: { lat: -16, lng: -49 },
      zoom: 16
    })
    const v = vistaDoMapa(
      [
        { lat: -16, lng: -49 },
        { lat: -16.01, lng: -49 }
      ],
      { lat: -16, lng: -49 },
      760,
      320
    )!
    expect(v.centro.lat).toBeCloseTo(-16.005, 4)
    expect(v.centro.lng).toBeCloseTo(-49, 6)
    expect(vistaDoMapa([], null, 760, 320)).toBeNull()
  })

  it('barra de escala: o maior comprimento redondo que cabe', () => {
    expect(barraDeEscala(2, 220)).toEqual({ metros: 200, px: 100, texto: '200 m' })
    expect(barraDeEscala(20, 220)).toEqual({ metros: 2000, px: 100, texto: '2 km' })
  })

  it('marcações: desbasta para manter a distância mínima em pixels', () => {
    const km = Array.from({ length: 10 }, (_, i) => ({ posicaoM: i * 1000 }))
    // 1 km = 50 px: com 70 px de mínimo, uma a cada duas
    expect(marcacoesVisiveis(km, 20, 70).map((m) => m.posicaoM)).toEqual([
      0, 2000, 4000, 6000, 8000
    ])
    expect(marcacoesVisiveis(km, 1, 70)).toHaveLength(10)
  })
})
