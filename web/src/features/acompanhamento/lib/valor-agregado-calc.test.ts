import { describe, expect, it } from 'vitest'
import {
  criarValorizacao,
  fracaoMedida,
  montarMedicao,
  type CurvaSDiaRow,
  type EapGrupo
} from './valor-agregado-calc'

// serviço de 1.000 m³ com uma receita de 1.000 m³ a R$ 10,00
const grupo = (medicao_perc?: number): EapGrupo => ({
  id: 'g1',
  codigo: 'S01',
  descricao: 'Escavação',
  quantidade_referencia: 1000,
  unidade_referencia: 'm³',
  custo_unitario: 6,
  medicao_perc,
  filhos: [
    {
      id: 'r1',
      codigo: '1.1',
      descricao: 'Escavação',
      unidade: 'm³',
      quantidade: 1000,
      venda_unitaria: 10
    }
  ]
})

const producao: CurvaSDiaRow[] = [
  { item_orcamentario_id: 'g1', data: '2027-03-10', planejado_dia: 100, realizado_dia: 200 }
]

describe('% a medir do serviço', () => {
  it('sem o parâmetro, o serviço inteiro é medido', () => {
    expect(fracaoMedida(grupo())).toBe(1)
    expect(fracaoMedida(undefined)).toBe(1)
    expect(fracaoMedida(grupo(80))).toBeCloseTo(0.8)
    expect(fracaoMedida(grupo(130))).toBe(1)
    expect(fracaoMedida(grupo(-5))).toBe(0)
  })

  it('a valorização do executado sai × o % (o fator do reajuste não muda)', () => {
    const cheio = criarValorizacao([grupo()], new Map(), null)
    const parcial = criarValorizacao([grupo(80)], new Map(), null)
    expect(cheio.unitExec('g1', '2027-03-10')).toBeCloseTo(10)
    expect(parcial.unitExec('g1', '2027-03-10')).toBeCloseTo(8)
    expect(parcial.fatorPlan('g1', '2027-03-10')).toBe(1)
  })

  it('a medição do período abate a quantidade medida e o valor, e mostra o %', () => {
    const base = {
      tarefas: [],
      curvaSRows: producao,
      de: '2027-03-01',
      ate: '2027-03-31',
      hist: new Map()
    }
    const [cheio] = montarMedicao({ ...base, grupos: [grupo()] })
    const [parcial] = montarMedicao({ ...base, grupos: [grupo(80)] })
    expect(cheio.medicao_perc).toBe(100)
    expect(cheio.medicao_qtd).toBeCloseTo(200)
    expect(cheio.medicao_valor).toBeCloseTo(2000)
    expect(parcial.medicao_perc).toBeCloseTo(80)
    expect(parcial.pct_avanco).toBeCloseTo(0.2)
    expect(parcial.medicao_qtd).toBeCloseTo(160)
    expect(parcial.medicao_valor).toBeCloseTo(1600)
    expect(parcial.venda_unitaria).toBeCloseTo(10)
  })
})
