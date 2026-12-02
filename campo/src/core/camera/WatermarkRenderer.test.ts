import { describe, expect, it } from 'vitest'
import { buildLines } from './WatermarkRenderer'

const blob = new Blob([])

describe("marca d'água", () => {
  it('foto de lançamento com local: a linha do km logo depois da data', () => {
    expect(
      buildLines({
        blob,
        data: '30/11/2026 14:32',
        local: 'BR-060 km 388,200 Sul',
        servico: 'Roçada mecanizada',
        encarregado: 'José',
        equipe: 'Roçada 1',
        lat: -17.824594,
        lng: -50.956719,
        accuracy: 5,
      }),
    ).toEqual([
      '30/11/2026 14:32',
      'BR-060 km 388,200 Sul',
      'Roçada mecanizada',
      'José · Roçada 1',
      '-17.82459, -50.95672  ±5m',
    ])
  })

  it('foto da correção de uma demanda: a linha do item depois da data, antes da linha do km', () => {
    expect(
      buildLines({
        blob,
        data: '01/12/2026 09:10',
        demanda: 'TRO 22712026 · item 1',
        local: 'BR-452 km 196,120 Leste',
        equipe: 'Equipe Roçada',
        lat: -18.38,
        lng: -49.34,
        accuracy: 4,
      }),
    ).toEqual([
      '01/12/2026 09:10',
      'TRO 22712026 · item 1',
      'BR-452 km 196,120 Leste',
      'Equipe Roçada',
      '-18.38000, -49.34000  ±4m',
    ])
  })

  it('foto avulsa: as mesmas linhas de antes', () => {
    expect(buildLines({ blob, data: '30/11/2026 14:32', servico: 'Base', lat: -16.7, lng: -49.3 })).toEqual([
      '30/11/2026 14:32',
      'Base',
      '-16.70000, -49.30000',
    ])
  })
})
