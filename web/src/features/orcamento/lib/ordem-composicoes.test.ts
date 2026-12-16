import { describe, expect, it } from 'vitest'
import { ordenarComposicoes, type ComposicaoParaOrdenar } from './ordem-composicoes'

const c = (
  servico_id: string,
  codigo: string,
  ordem = 0
): ComposicaoParaOrdenar & { k: string } => ({
  k: codigo,
  servico_id,
  servico: { codigo, ordem }
})

describe('ordenarComposicoes', () => {
  const lista = [
    c('a', 'CP-10', 30),
    c('b', 'CP-2', 10),
    c('d', 'CP-9'),
    c('e', 'CP-1'),
    c('f', 'CP-3', 20)
  ]

  it('sem ordem manual segue a ordem dos serviços e põe as que nenhum serviço usa no fim, pelo código', () => {
    const porComposicao = new Map([
      ['f', 10],
      ['a', 20]
    ])
    expect(ordenarComposicoes(lista, false, porComposicao).map((x) => x.k)).toEqual([
      'CP-3',
      'CP-10',
      'CP-1',
      'CP-2',
      'CP-9'
    ])
  })

  it('com ordem manual segue a posição gravada; a composição nova (sem posição) vai ao fim, pelo código', () => {
    expect(ordenarComposicoes(lista, true, new Map()).map((x) => x.k)).toEqual([
      'CP-2',
      'CP-3',
      'CP-10',
      'CP-1',
      'CP-9'
    ])
  })

  it('não muda a lista recebida', () => {
    const copia = [...lista]
    ordenarComposicoes(lista, true, new Map())
    expect(lista).toEqual(copia)
  })
})
