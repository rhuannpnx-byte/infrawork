import { describe, expect, it } from 'vitest'
import type { PlanejamentoTarefaCompleta } from '@/types/planejamento'
import {
  criarValorizacao,
  diasDaSemanaNoPeriodo,
  fracaoMedida,
  montarMedicao,
  montarResultadoPeriodo,
  precoInicialReceita,
  type CurvaSDiaRow,
  type EapGrupo,
  type HistoricoPrecos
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

describe('PI e PR na medição', () => {
  // reajustes aplicados em 01/02 (8 → 9) e 05/03 (9 → 10): o preço inicial é 8
  const hist: HistoricoPrecos = new Map([
    [
      'r1',
      [
        { data: '2027-02-01', preco_antes: 8 },
        { data: '2027-03-05', preco_antes: 9 }
      ]
    ]
  ])

  it('o preço inicial é o de antes do primeiro reajuste; sem reajuste, o atual', () => {
    expect(precoInicialReceita('r1', 10, hist)).toBe(8)
    expect(precoInicialReceita('r2', 10, hist)).toBe(10)
    expect(precoInicialReceita('r1', 10, new Map())).toBe(10)
  })

  it('cada linha separa o valor a preços iniciais e a parcela do reajuste, ao preço de cada dia', () => {
    const rows: CurvaSDiaRow[] = [
      { item_orcamentario_id: 'g1', data: '2027-03-01', planejado_dia: 0, realizado_dia: 100 },
      { item_orcamentario_id: 'g1', data: '2027-03-10', planejado_dia: 0, realizado_dia: 200 }
    ]
    const [linha] = montarMedicao({
      grupos: [grupo()],
      tarefas: [],
      curvaSRows: rows,
      de: '2027-03-01',
      ate: '2027-03-31',
      hist
    })
    // 100 a R$ 9 (antes de 05/03) + 200 a R$ 10 = 2.900; a PI: 300 × 8 = 2.400; PR = 500
    expect(linha.medicao_valor).toBeCloseTo(2900)
    expect(linha.valor_pi).toBeCloseTo(2400)
    expect(linha.valor_pr).toBeCloseTo(500)
  })

  it('sem reajuste, tudo é PI', () => {
    const [linha] = montarMedicao({
      grupos: [grupo(80)],
      tarefas: [],
      curvaSRows: producao,
      de: '2027-03-01',
      ate: '2027-03-31',
      hist: new Map()
    })
    expect(linha.valor_pi).toBeCloseTo(1600)
    expect(linha.valor_pr).toBeCloseTo(0)
  })
})

describe('resultado do período (lucratividade por período)', () => {
  it('conta os dias da semana que caem no período', () => {
    expect(diasDaSemanaNoPeriodo('2027-03-08', '2027-03-10', '2027-03-31')).toBe(5)
    expect(diasDaSemanaNoPeriodo('2027-03-08', '2027-03-01', '2027-03-31')).toBe(7)
    expect(diasDaSemanaNoPeriodo('2027-03-29', '2027-03-01', '2027-03-31')).toBe(3)
    expect(diasDaSemanaNoPeriodo('2027-03-08', '2027-03-20', '2027-03-10')).toBe(0)
  })

  const direta = {
    id: 't1',
    item_orcamentario_id: 'g1',
    is_indireto: false,
    venda_unitaria_item: 10,
    custo_unit_snapshot: 6,
    servico_grupo_codigo: 'S01',
    servico_grupo_descricao: 'Escavação'
  } as unknown as PlanejamentoTarefaCompleta
  const indireto = (receita_modo: string): PlanejamentoTarefaCompleta =>
    ({
      id: 't2',
      item_orcamentario_id: 'g9',
      is_indireto: true,
      data_inicio: '2027-03-08',
      data_fim: '2027-03-28',
      receita_total_calc: 2800,
      custo_total_calc: 1400,
      indireto_config: { receita_modo },
      indireto_semanas: [
        { semana_segunda: '2027-03-08', custo: 700, receita: 1400 },
        { semana_segunda: '2027-03-22', custo: 700, receita: 1400 }
      ]
    }) as unknown as PlanejamentoTarefaCompleta
  const curva: CurvaSDiaRow[] = [
    { item_orcamentario_id: 'g1', data: '2027-03-10', planejado_dia: 100, realizado_dia: 200 },
    { item_orcamentario_id: 'g1', data: '2027-03-25', planejado_dia: 100, realizado_dia: 0 }
  ]
  const base = {
    curvaSRows: curva,
    valorizacao: criarValorizacao([grupo()], new Map(), null),
    de: '2027-03-01',
    ate: '2027-03-31',
    hoje: '2027-03-20',
    aliquotas: { venda: 0.1, custo: 0.05 }
  }

  it('previsto pela linha de base e executado até hoje, com o indireto pelo tempo', () => {
    const r = montarResultadoPeriodo({ ...base, tarefas: [direta, indireto('mesma_logica_custo')] })
    expect(r.executado_ate).toBe('2027-03-20')
    // previsto: venda 2.000 + 2.800 do indireto; custo 1.200 + 1.400; taxas 480 + 130
    expect(r.previsto.venda).toBeCloseTo(4800)
    expect(r.previsto.custo_direto).toBeCloseTo(1200)
    expect(r.previsto.custo_indireto).toBeCloseTo(1400)
    expect(r.previsto.taxas).toBeCloseTo(610)
    expect(r.previsto.lucro).toBeCloseTo(1590)
    expect(r.previsto.margem).toBeCloseTo(1590 / 4800)
    // executado: venda 2.000 + 1.400 (só a semana até hoje); custo 1.200 + 700; taxas 340 + 95
    expect(r.executado.venda).toBeCloseTo(3400)
    expect(r.executado.custo_indireto).toBeCloseTo(700)
    expect(r.executado.taxas).toBeCloseTo(435)
    expect(r.executado.lucro).toBeCloseTo(1065)
  })

  it('indireto com a receita no ritmo das diretas segue a venda direta do período', () => {
    const r = montarResultadoPeriodo({
      ...base,
      tarefas: [direta, indireto('percentual_dos_servicos')]
    })
    // venda direta prevista total 2.000 (toda no período): o indireto recebe 2.800 × 2.000/2.000 no previsto e
    // 2.800 × 2.000/2.000 no executado (a produção executada vale 2.000)
    expect(r.previsto.venda).toBeCloseTo(4800)
    expect(r.executado.venda).toBeCloseTo(4800)
  })

  it('período no futuro não tem executado', () => {
    const r = montarResultadoPeriodo({
      ...base,
      de: '2027-03-22',
      ate: '2027-03-31',
      tarefas: [direta, indireto('mesma_logica_custo')]
    })
    expect(r.executado.venda).toBe(0)
    expect(r.executado.margem).toBeNull()
    expect(r.previsto.venda).toBeCloseTo(1000 + 1400)
  })
})
