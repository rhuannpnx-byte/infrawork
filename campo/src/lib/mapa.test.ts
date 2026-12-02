import { describe, expect, it } from 'vitest'
import { linkDoMapa } from './mapa'

const ponto = { lat: -18.3838563, lng: -49.34387268 }

describe('link do app de mapas', () => {
  it('Android: geo: com o rótulo; iPhone: Mapas da Apple; o resto: Google Maps na web', () => {
    expect(linkDoMapa(ponto, 'TRO 1 · item 1', 'Mozilla/5.0 (Linux; Android 14; SM-A546E)')).toBe(
      'geo:-18.383856,-49.343873?q=-18.383856,-49.343873(TRO%201%20%C2%B7%20item%201)',
    )
    expect(linkDoMapa(ponto, 'TRO 1', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(
      'https://maps.apple.com/?ll=-18.383856,-49.343873&q=TRO%201',
    )
    expect(linkDoMapa(ponto, 'TRO 1', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(
      'https://www.google.com/maps/search/?api=1&query=-18.383856,-49.343873',
    )
  })
})
