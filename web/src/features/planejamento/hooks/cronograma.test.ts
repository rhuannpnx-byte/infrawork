import { describe, expect, it } from 'vitest'
import type { PlanejamentoTarefaCompleta } from '@/types/planejamento'
import { montarMedicao, type EapGrupo } from '@/features/acompanhamento/lib/valor-agregado-calc'
import { calcularCurvaSemanal, perfilIndireto } from './cronograma'

const direta = (semanas: [string, number][]): PlanejamentoTarefaCompleta =>
  ({
    id: 'd',
    is_indireto: false,
    custo_unit_snapshot: 0,
    venda_unitaria_item: 10,
    perfil_semanas: semanas.map(([semana_segunda, quantidade_planejada]) => ({
      semana_segunda,
      quantidade_planejada
    }))
  }) as unknown as PlanejamentoTarefaCompleta

const indireta = (modo: string): PlanejamentoTarefaCompleta =>
  ({
    id: 'i',
    is_indireto: true,
    data_inicio: '2026-11-02',
    data_fim: '2026-11-20',
    custo_total_calc: 300,
    custo_taxas_calc: 0,
    receita_total_calc: 1200,
    indireto_config: { receita_modo: modo }
  }) as unknown as PlanejamentoTarefaCompleta

describe('curva S com indireto', () => {
  // diretas: 100 + 300 de faturamento em duas das três semanas
  const d = direta([
    ['2026-11-02', 10],
    ['2026-11-16', 30]
  ])

  it('receita no ritmo dos serviços diretos', () => {
    const c = calcularCurvaSemanal([d, indireta('percentual_dos_servicos')])
    expect(c.map((b) => b.receita_periodo)).toEqual([100 + 300, 0, 300 + 900])
    expect(c.map((b) => b.custo_periodo)).toEqual([100, 100, 100])
  })

  it('receita por tempo, igual em cada semana', () => {
    const c = calcularCurvaSemanal([d, indireta('mesma_logica_custo')])
    expect(c.map((b) => b.receita_periodo)).toEqual([100 + 400, 400, 300 + 400])
  })

  it('indireto mês a mês: custo e receita pelo perfil gravado; as taxas por igual na barra', () => {
    const mesAMes = {
      ...indireta('mesma_logica_custo'),
      custo_taxas_calc: 30,
      indireto_semanas: [
        { semana_segunda: '2026-11-02', custo: 50, receita: 200 },
        { semana_segunda: '2026-11-09', custo: 50, receita: 200 },
        { semana_segunda: '2026-11-16', custo: 200, receita: 800 }
      ]
    } as unknown as PlanejamentoTarefaCompleta
    const c = calcularCurvaSemanal([d, mesAMes])
    expect(c.map((b) => b.custo_periodo)).toEqual([50 + 10, 50 + 10, 200 + 10])
    expect(c.map((b) => b.receita_periodo)).toEqual([100 + 200, 200, 300 + 800])
    expect(perfilIndireto(mesAMes).map((s) => s.custo)).toEqual([50, 50, 200])
  })

  it('sem perfil gravado, o indireto segue repartido por igual (como antes)', () => {
    expect(perfilIndireto(indireta('mesma_logica_custo'))).toEqual([
      { semana: '2026-11-02', custo: 100, receita: 400 },
      { semana: '2026-11-09', custo: 100, receita: 400 },
      { semana: '2026-11-16', custo: 100, receita: 400 }
    ])
  })
})

describe('medição do indireto mês a mês', () => {
  const grupo: EapGrupo = {
    id: 'g',
    codigo: 'S01',
    descricao: 'Administração local',
    quantidade_referencia: 1,
    unidade_referencia: 'vb',
    custo_unitario: 0,
    filhos: [
      {
        id: 'r',
        codigo: '01.01',
        descricao: 'Administração local',
        unidade: 'vb',
        quantidade: 1,
        venda_unitaria: 1200
      }
    ]
  }
  const tarefa = {
    id: 'i',
    is_indireto: true,
    item_orcamentario_id: 'g',
    servico_grupo_codigo: 'S01',
    servico_grupo_descricao: 'Administração local',
    data_inicio: '2026-11-02',
    data_fim: '2026-11-20',
    custo_total_calc: 300,
    receita_total_calc: 1200,
    indireto_config: { receita_modo: 'mesma_logica_custo' },
    indireto_semanas: [
      { semana_segunda: '2026-11-02', custo: 50, receita: 200 },
      { semana_segunda: '2026-11-09', custo: 50, receita: 200 },
      { semana_segunda: '2026-11-16', custo: 200, receita: 800 }
    ]
  } as unknown as PlanejamentoTarefaCompleta

  it('avanço do período = receita planejada das semanas do período ÷ receita total', () => {
    const linhas = montarMedicao({
      grupos: [grupo],
      tarefas: [tarefa],
      curvaSRows: [],
      de: '2026-11-16',
      ate: '2026-11-22',
      hist: new Map()
    })
    expect(linhas).toHaveLength(1)
    expect(linhas[0]!.pct_avanco).toBeCloseTo(800 / 1200, 9)
    expect(linhas[0]!.medicao_valor).toBeCloseTo(800, 6)
  })

  it('sem perfil, segue a fração das semanas (como antes)', () => {
    const linhas = montarMedicao({
      grupos: [grupo],
      tarefas: [{ ...tarefa, indireto_semanas: [] } as PlanejamentoTarefaCompleta],
      curvaSRows: [],
      de: '2026-11-16',
      ate: '2026-11-22',
      hist: new Map()
    })
    expect(linhas[0]!.pct_avanco).toBeCloseTo(1 / 3, 9)
  })
})
