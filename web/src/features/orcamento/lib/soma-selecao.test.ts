import { describe, expect, it } from 'vitest'
import { chaveUnidade, somarSelecao, type LinhaSomavel } from './soma-selecao'

const receita = (q: number, u: string, venda: number, custo: number): LinhaSomavel => ({
  tipo: 'receita',
  unidade: u,
  quantidade: q,
  venda_total_calc: venda,
  custo_total_calc: custo
})

describe('soma dos itens marcados', () => {
  it('soma venda, custo e quantidade das receitas da mesma unidade', () => {
    const s = somarSelecao([receita(100, 'm³', 1000, 700), receita(50, 'm3', 600, 450)])
    expect(s).toEqual({
      receitas: 2,
      venda: 1600,
      custo: 1150,
      quantidade: 150,
      unidade: 'm³',
      unidadesDiferentes: false
    })
  })

  it('não soma quantidade de unidades diferentes, mas soma os valores', () => {
    const s = somarSelecao([receita(100, 'm³', 1000, 700), receita(20, 'm', 300, 100)])
    expect(s.quantidade).toBeNull()
    expect(s.unidadesDiferentes).toBe(true)
    expect(s.venda).toBe(1300)
    expect(s.custo).toBe(800)
  })

  it('a etapa marcada não soma de novo o que está dentro dela', () => {
    const etapa: LinhaSomavel = {
      tipo: 'etapa',
      unidade: null,
      quantidade: null,
      venda_total_calc: 1000,
      custo_total_calc: 700
    }
    const s = somarSelecao([etapa, receita(100, 'm²', 1000, 700)])
    expect(s.receitas).toBe(1)
    expect(s.venda).toBe(1000)
  })

  it('sem receita marcada não mostra quantidade', () => {
    expect(somarSelecao([]).quantidade).toBeNull()
  })

  it('compara unidade sem acento e com expoente escrito como número', () => {
    expect(chaveUnidade(' M² ')).toBe(chaveUnidade('m2'))
    expect(chaveUnidade('Unidade')).not.toBe(chaveUnidade('un'))
  })
})
