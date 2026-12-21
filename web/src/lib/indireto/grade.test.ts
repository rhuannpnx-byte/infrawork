import { describe, expect, it } from 'vitest'
import {
  custoDoInsumo,
  custoPorMes,
  estruturaDaGrade,
  subtotalDoGrupo,
  totalDaGrade,
  type GradeIndireto,
  type InsumoIndireto
} from './grade'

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

describe('grupos da composição', () => {
  const linha = (
    id: string,
    grupo_id: string | null,
    preco: number | null,
    qtd: Record<string, number>,
    ordem = 0
  ): InsumoIndireto => ({ ...insumo(preco, qtd), insumo_id: id, grupo_id, ordem, nome: id })
  const grade: GradeIndireto = {
    meses: 3,
    grupos: [
      { id: 'mo', parent_id: null, nome: 'Mão de obra indireta', ordem: 1 },
      { id: 'adm', parent_id: 'mo', nome: 'ADM / Apoio', ordem: 0 },
      { id: 'lab', parent_id: 'mo', nome: 'Laboratório', ordem: 1 },
      { id: 'alu', parent_id: null, nome: 'Aluguéis', ordem: 0 }
    ],
    insumos: [
      linha('eng', 'adm', 21224, { 1: 1, 2: 1, 3: 1 }),
      linha('lab1', 'lab', 3000.005, { 1: 1 }),
      linha('mot', 'mo', 2500, { 2: 1 }),
      linha('canteiro', 'alu', 6500, { 1: 1, 2: 1, 3: 1 }, 1),
      linha('aloj', 'alu', 12000, { 1: 1, 2: 1, 3: 1 }, 0),
      linha('solta', null, 10, { 1: 1 })
    ]
  }

  it('numera como a planilha: linhas sem grupo, grupo, linhas diretas, subgrupos', () => {
    expect(
      estruturaDaGrade(grade).map(
        (l) => `${l.numero} ${l.tipo === 'grupo' ? l.grupo.nome : l.insumo.insumo_id}`
      )
    ).toEqual([
      '1 solta',
      '1 Aluguéis',
      '1.1 aloj',
      '1.2 canteiro',
      '2 Mão de obra indireta',
      '2.1 mot',
      '2.2 ADM / Apoio',
      '2.2.1 eng',
      '2.3 Laboratório',
      '2.3.1 lab1'
    ])
  })

  it('subtotal do grupo inclui os subgrupos e só arredonda no fim', () => {
    expect(subtotalDoGrupo(grade, 'mo')).toEqual({
      porMes: [24224.01, 23724, 21224],
      total: 69172.01
    })
    expect(subtotalDoGrupo(grade, 'lab').total).toBe(3000.01)
    expect(subtotalDoGrupo(grade, 'alu')).toEqual({ porMes: [18500, 18500, 18500], total: 55500 })
  })

  it('subtotal soma sem arredondar no meio: fecha a alimentação da planilha no centavo', () => {
    // 458,066667 pessoas-mês × 26 dias × (R$ 22 + 80% × R$ 22 + R$ 8) + R$ 24.000 = R$ 590.903,31
    const meses = 12
    const pm = [36.8, 38.2, 38.2, 38.2, 38.2, 38.2, 38.2, 38.2, 38.2, 38.2, 38.2, 39.266667]
    const qtd = (f: number): Record<string, number> =>
      Object.fromEntries(pm.map((p, i) => [String(i + 1), Math.round(p * 26 * f * 1e6) / 1e6]))
    const um = Object.fromEntries(pm.map((_, i) => [String(i + 1), 1]))
    const g: GradeIndireto = {
      meses,
      grupos: [{ id: 'ali', parent_id: null, nome: 'Alimentação', ordem: 0 }],
      insumos: [
        linha('almoco', 'ali', 22, qtd(1)),
        linha('jantar', 'ali', 22, qtd(0.8)),
        linha('cafe', 'ali', 8, qtd(1)),
        linha('super', 'ali', 1000, um),
        linha('integracao', 'ali', 1000, um)
      ]
    }
    expect(subtotalDoGrupo(g, 'ali').total).toBe(590903.31)
  })

  it('linha num grupo que não existe aparece como sem grupo', () => {
    const g: GradeIndireto = { meses: 1, grupos: [], insumos: [linha('x', 'sumiu', 1, { 1: 1 })] }
    expect(estruturaDaGrade(g)).toEqual([
      { tipo: 'insumo', numero: '1', nivel: 0, insumo: g.insumos[0] }
    ])
  })
})
