import { describe, expect, it } from 'vitest'
import { buildLines, quebrarLinhas } from './WatermarkRenderer'

const blob = new Blob([])

describe("marca d'água", () => {
  it('foto com local: o nome do local numa linha e o km e o lado na de baixo, logo depois da data', () => {
    expect(
      buildLines({
        blob,
        data: '30/11/2026 14:32',
        local: 'BR-060',
        posicao: 'km 388,200 · Sul',
        servico: 'Roçada mecanizada',
        encarregado: 'José',
        equipe: 'Roçada 1',
        lat: -17.824594,
        lng: -50.956719,
        accuracy: 5,
      }),
    ).toEqual([
      '30/11/2026 14:32',
      'BR-060',
      'km 388,200 · Sul',
      'Roçada mecanizada',
      'José · Roçada 1',
      '-17.82459, -50.95672  ±5m',
    ])
  })

  it('foto da correção de uma demanda: a linha do item depois da data, antes do local', () => {
    expect(
      buildLines({
        blob,
        data: '01/12/2026 09:10',
        demanda: 'TRO 22712026 · item 1',
        local: 'BR-452',
        posicao: 'km 196,120 · Leste',
        equipe: 'Equipe Roçada',
        lat: -18.38,
        lng: -49.34,
        accuracy: 4,
      }),
    ).toEqual([
      '01/12/2026 09:10',
      'TRO 22712026 · item 1',
      'BR-452',
      'km 196,120 · Leste',
      'Equipe Roçada',
      '-18.38000, -49.34000  ±4m',
    ])
  })

  it('área, ou eixo ainda sem km: só o nome do local', () => {
    expect(buildLines({ blob, data: '08/12/2026 10:00', local: 'Pátio de máquinas', posicao: null })).toEqual([
      '08/12/2026 10:00',
      'Pátio de máquinas',
    ])
  })

  it('linha longa quebra: primeiro no " · ", depois entre as palavras; a que cabe fica igual', () => {
    const medir = (s: string) => s.length // 1 por letra
    expect(
      quebrarLinhas(
        [
          '08/12/2026 10:00',
          'Rodovia GO-020 trecho entroncamento BR-153 até divisa',
          'José da Silva Santos · Equipe de Roçada 1',
          '-16.72161, -49.37326  ±8m',
        ],
        26,
        medir,
      ),
    ).toEqual([
      '08/12/2026 10:00',
      'Rodovia GO-020 trecho',
      'entroncamento BR-153 até',
      'divisa',
      'José da Silva Santos',
      'Equipe de Roçada 1',
      '-16.72161, -49.37326  ±8m',
    ])
    // palavra maior que a largura fica inteira
    expect(quebrarLinhas(['Pavimentação-restauração-funcional'], 10, medir)).toEqual([
      'Pavimentação-restauração-funcional',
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
