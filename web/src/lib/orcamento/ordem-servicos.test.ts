import { describe, expect, it } from 'vitest'
import {
  compararPorMapa,
  compararServicos,
  montarMapaOrdem,
  moverNaLista,
  ordenarServicos
} from './ordem-servicos'

describe('ordem única dos serviços', () => {
  it('segue a ordem gravada e desempata pelo código natural', () => {
    const lista = [
      { codigo: 'S10', ordem: 20 },
      { codigo: 'S2', ordem: 10 },
      { codigo: 'S1', ordem: 20 }
    ]
    expect(ordenarServicos(lista).map((s) => s.codigo)).toEqual(['S2', 'S1', 'S10'])
  })

  it('serviço sem ordem (0 ou nula) vai ao fim, pelo código', () => {
    const lista = [
      { codigo: 'S3', ordem: 0 },
      { codigo: 'S1', ordem: null },
      { codigo: 'S9', ordem: 10 }
    ]
    expect(ordenarServicos(lista).map((s) => s.codigo)).toEqual(['S9', 'S1', 'S3'])
    expect(compararServicos({ codigo: 'S1.2' }, { codigo: 'S1.10' })).toBeLessThan(0)
  })

  it('mapa por item e por composição (menor ordem entre os serviços que usam a composição)', () => {
    const m = montarMapaOrdem([
      { id: 'a', servico_id: 'c1', ordem: 30 },
      { id: 'b', servico_id: 'c1', ordem: 10 },
      { id: 'c', servico_id: 'c2', ordem: 20 },
      { id: 'd', servico_id: null, ordem: 0 }
    ])
    expect(m.porItem.get('b')).toBe(10)
    expect(m.porComposicao.get('c1')).toBe(10)
    expect(m.porComposicao.get('c2')).toBe(20)
    const linhas = [
      { s: 'c', cod: 'S03' },
      { s: 'x', cod: 'S00' },
      { s: 'b', cod: 'S02' }
    ]
    const cmp = compararPorMapa(
      m.porItem,
      (l: { s: string }) => l.s,
      (l: { cod: string }) => l.cod
    )
    expect([...linhas].sort(cmp).map((l) => l.s)).toEqual(['b', 'c', 'x'])
  })
})

describe('mover na lista', () => {
  it('leva o item para a posição pedida, sem perder ninguém', () => {
    expect(moverNaLista(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moverNaLista(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moverNaLista(['a', 'b'], 5, 0)).toEqual(['a', 'b'])
  })
})
