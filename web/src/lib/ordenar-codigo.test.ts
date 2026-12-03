import { describe, expect, it } from 'vitest'
import { compararCodigo } from './ordenar-codigo'

describe('compararCodigo', () => {
  it('ordena os números pelo valor, não letra a letra', () => {
    const codigos = ['1', '10', '12', '2', '3', '11', '1.10', '1.2', '1.1']
    expect([...codigos].sort(compararCodigo)).toEqual([
      '1',
      '1.1',
      '1.2',
      '1.10',
      '2',
      '3',
      '10',
      '11',
      '12'
    ])
  })

  it('vale para os serviços (S01 … S99, S100) e para níveis fundos', () => {
    expect(['S100', 'S10', 'S02', 'S99'].sort(compararCodigo)).toEqual([
      'S02',
      'S10',
      'S99',
      'S100'
    ])
    expect(['01.02.10', '01.02.09', '01.10.01', '01.09.99'].sort(compararCodigo)).toEqual([
      '01.02.09',
      '01.02.10',
      '01.09.99',
      '01.10.01'
    ])
  })

  it('aceita código vazio (vai para o começo)', () => {
    expect(['2', null, '1'].sort(compararCodigo)).toEqual([null, '1', '2'])
    expect(compararCodigo(undefined, '1')).toBeLessThan(0)
  })
})
