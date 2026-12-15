import { describe, expect, it } from 'vitest'
import { casaBusca, filtrarPorBusca, normalizar, termosDaBusca } from './busca'

describe('busca sem acento', () => {
  it('normaliza acento, maiúsculas e espaços', () => {
    expect(normalizar('  Escavação   CARGA ')).toBe('escavacao carga')
    expect(normalizar(null)).toBe('')
  })

  it('separa as palavras da busca', () => {
    expect(termosDaBusca(' 4011  Escav ')).toEqual(['4011', 'escav'])
    expect(termosDaBusca('')).toEqual([])
  })

  it('casa código e nome com várias palavras, em qualquer ordem', () => {
    expect(casaBusca('4011 escav', '4011276', 'Escavação, carga e transporte')).toBe(true)
    expect(casaBusca('transporte 4011', '4011276', 'Escavação, carga e transporte')).toBe(true)
    expect(casaBusca('ESCAVACAO', 'Escavação')).toBe(true)
    expect(casaBusca('escav aterro', '4011276', 'Escavação')).toBe(false)
  })

  it('busca vazia casa com tudo e campos vazios não quebram', () => {
    expect(casaBusca('', 'qualquer')).toBe(true)
    expect(casaBusca('m3', null, undefined, 'm3')).toBe(true)
    expect(casaBusca('12', 12)).toBe(true)
  })

  it('filtra lista pelos campos do item', () => {
    const itens = [
      { codigo: 'S01', nome: 'Pintura de faixa' },
      { codigo: 'S02', nome: 'Remendo profundo' }
    ]
    expect(filtrarPorBusca(itens, 'remendo', (i) => [i.codigo, i.nome])).toEqual([itens[1]])
    expect(filtrarPorBusca(itens, '', (i) => [i.codigo, i.nome])).toHaveLength(2)
  })
})
