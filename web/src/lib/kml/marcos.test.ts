import { describe, expect, it } from 'vitest'
import { kmDoNome, marcosDoEixo, projetarNoEixo } from './marcos'
import { pontosDaColecao } from './parse'

describe('kmDoNome', () => {
  it('lê os formatos de nome de marco', () => {
    expect(kmDoNome('KM=164+000')).toBe(164)
    expect(kmDoNome('KM=164+100')).toBeCloseTo(164.1, 9)
    expect(kmDoNome('km 164')).toBe(164)
    expect(kmDoNome('164')).toBe(164)
    expect(kmDoNome('KM 164+000')).toBe(164)
    expect(kmDoNome('Km 164,5')).toBe(164.5)
    expect(kmDoNome('Ponte do rio Verde')).toBeNull()
    expect(kmDoNome('OAE 12')).toBeNull()
  })
})

// um eixo reto de ~3 km para leste, no paralelo 17° S
const eixo: GeoJSON.LineString = {
  type: 'LineString',
  coordinates: [
    [-50.0, -17.0],
    [-49.98, -17.0],
    [-49.97, -17.0]
  ]
}
const M_POR_GRAU_LNG = 111195.0797 * Math.cos((17 * Math.PI) / 180)
const pontoNoKm = (km: number, afast = 0): [number, number] => [
  -17.0 - afast / 111195.0797,
  -50.0 + ((km - 100) * 1000) / M_POR_GRAU_LNG
]

describe('marcosDoEixo', () => {
  it('projeta no traçado', () => {
    const [lat, lng] = pontoNoKm(101, 30)
    const p = projetarNoEixo(eixo.coordinates, lat, lng)!
    expect(p.dist_m).toBeCloseTo(1000, -1)
    expect(p.afast_m).toBeCloseTo(30, 0)
  })

  it('fica com os pontos de km perto do eixo, inteiros, um por km, em ordem; diz o que descartou', () => {
    const fc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        ['KM=100+000', 100, 5],
        ['KM=100+500', 100.5, 5],
        ['KM=101+000', 101, 10],
        ['km 101', 101, 60],
        ['KM=102+000', 102, 400],
        ['KM=102+000', 102, 20],
        ['KM=103+000', 101.5, 10],
        ['Placa', 101, 0],
        ['KM=250+000', 102.5, 10]
      ].map(([nome, km, af]) => {
        const [lat, lng] = pontoNoKm(km as number, af as number)
        return {
          type: 'Feature',
          properties: { name: nome },
          geometry: { type: 'Point', coordinates: [lng, lat, 0] }
        }
      })
    }
    const pontos = pontosDaColecao(fc)
    expect(pontos).toHaveLength(9)
    const r = marcosDoEixo(pontos, eixo, {
      unidade_espaco_padrao: 'km',
      marcador_valor_inicial: 100,
      geometry_sentido: 'natural',
      comprimento_m: 3100
    })
    expect(r.aceitos.map((m) => m.km)).toEqual([100, 101, 102])
    expect(r.aceitos.find((m) => m.km === 101)!.afast_m).toBeLessThan(20)
    expect(r.porMotivo).toMatchObject({
      sem_km: 1,
      fracao: 1,
      longe: 1,
      repetido: 1,
      fora: 1,
      ordem: 1
    })
    const todos = marcosDoEixo(
      pontos,
      eixo,
      { unidade_espaco_padrao: 'km', marcador_valor_inicial: 100, comprimento_m: 3100 },
      { soInteiros: false }
    )
    expect(todos.aceitos.map((m) => m.km)).toEqual([100, 100.5, 101, 102])
  })
})
