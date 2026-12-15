import { describe, expect, it } from 'vitest'
import { temReajuste, vendaPiDoItem, type NoVenda } from './pi-pr'

const receita = (id: string, venda: number): NoVenda => ({
  id,
  tipo: 'receita',
  venda_total_calc: venda,
  children: []
})

describe('PI e PR da planilha', () => {
  it('só há reajuste quando o PR passa de meio centavo', () => {
    expect(temReajuste(0)).toBe(false)
    expect(temReajuste(0.004)).toBe(false)
    expect(temReajuste(-12.5)).toBe(true)
  })

  it('a etapa soma o PI das receitas abaixo dela; receita sem preço inicial entra pela venda atual', () => {
    const etapa = {
      id: 'e1',
      tipo: 'etapa',
      venda_total_calc: 3300,
      children: [
        receita('r1', 1100),
        { id: 'e2', tipo: 'etapa', venda_total_calc: 2200, children: [receita('r2', 2200)] }
      ]
    }
    const pi = new Map([['r1', 1000]])
    expect(vendaPiDoItem(etapa, pi)).toBe(1000 + 2200)
    expect(vendaPiDoItem(receita('r1', 1100), pi)).toBe(1000)
  })
})
