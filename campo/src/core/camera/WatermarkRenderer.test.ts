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

  it('foto avulsa: as mesmas linhas de antes', () => {
    expect(buildLines({ blob, data: '30/11/2026 14:32', servico: 'Base', lat: -16.7, lng: -49.3 })).toEqual([
      '30/11/2026 14:32',
      'Base',
      '-16.70000, -49.30000',
    ])
  })
})
