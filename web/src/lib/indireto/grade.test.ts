import { describe, expect, it } from 'vitest'
import { custoDoInsumo, custoPorMes, totalDaGrade, type InsumoIndireto } from './grade'

const insumo = (preco: number | null, qtd: Record<string, number>): InsumoIndireto => ({
  insumo_id: 'i',
  recurso_id: 'r',
  codigo: null,
  nome: 'Insumo',
  grupo: 'ADM',
  unidade: 'mês',
  preco,
  ordem: 0,
  observacao: null,
  qtd
})

describe('custo da grade do indireto analítico', () => {
  // o mesmo caso do e2e do banco (scripts/e2e-local.mjs, seção 10b): os dois lados têm de dar 68.150,03
  const grade = {
    meses: 6,
    insumos: [
      insumo(18500.005, { 1: 1, 2: 1, 3: 1 }),
      insumo(6400.005, { 1: 1 }),
      insumo(2500, { 1: 2, 6: 0.5 })
    ]
  }

  it('arredonda o custo de cada mês em centavos, meio para cima', () => {
    expect(custoPorMes(grade)).toEqual([29900.01, 18500.01, 18500.01, 0, 0, 1250])
  })

  it('o total é a soma dos meses, não o arredondamento da soma nem o das células', () => {
    // só o total: 68.150,02 · célula a célula: 68.150,04
    expect(totalDaGrade(grade)).toBe(68150.03)
  })

  it('insumo sem preço conta zero e mês fora da grade é ignorado', () => {
    const g = { meses: 2, insumos: [insumo(null, { 1: 5 }), insumo(10, { 1: 1, 2: 2, 3: 99 })] }
    expect(custoPorMes(g)).toEqual([10, 20])
    expect(totalDaGrade(g)).toBe(30)
  })

  it('grade vazia custa zero', () => {
    expect(custoPorMes({ meses: 3, insumos: [] })).toEqual([0, 0, 0])
    expect(totalDaGrade({ meses: 0, insumos: [] })).toBe(0)
  })

  it('custo do insumo: quantidade total × preço, só nos meses da grade', () => {
    expect(custoDoInsumo(insumo(18500.005, { 1: 1, 2: 1, 3: 1 }), 6)).toBe(55500.02)
    expect(custoDoInsumo(insumo(6.333, { 2: 100.5, 9: 1 }), 6)).toBe(636.47)
    expect(custoDoInsumo(insumo(null, { 1: 1 }), 6)).toBe(0)
  })
})
