import { describe, expect, it } from 'vitest'
import type { PainelProducaoDto } from '@/types/dtos'
import { analisarServico, curva, prepararDaObra, type SeriesObra } from '../analise'
import { blocosPorDia, colunasDoRitmo, linhasDoServico, planoPorDia, pontosDaCurva } from './dados'

const dias = (de: number, ate: number, q: number, eq = 1): [string, number, number][] =>
  Array.from({ length: ate - de + 1 }, (_, i) => [
    `2026-12-${String(de + i).padStart(2, '0')}`,
    q,
    eq,
  ])

// 100 m³ a 10 por dia, de 01 a 10/12, uma equipe; produziu 8 (duas equipes) e 10 (uma)
const series: SeriesObra = {
  v: 1,
  hoje: '2026-12-03',
  referencia: { id: 'lb', nome: 'LB', vigente: true },
  calendario: null,
  servicos: {
    s1: {
      codigo: 'S01',
      descricao: 'Escavação',
      unidade: 'm³',
      total: 100,
      meta: 10,
      inicio: '2026-12-01',
      fim: '2026-12-10',
      plano: dias(1, 10, 10),
      real: [
        ['2026-12-01', 8, 2],
        ['2026-12-02', 10, 1],
      ],
    },
  },
}

const prod = {
  desde: '2026-11-01',
  dias: [
    { d: '2026-12-01', s: 's1', e: 'a', n: 'joao', q: 5 },
    { d: '2026-12-01', s: 's1', e: 'b', n: 'joao', q: 3 },
    { d: '2026-12-02', s: 's1', e: null, n: 'maria', q: 10 },
    { d: '2026-12-02', s: 's2', e: 'a', n: 'joao', q: 99 },
  ],
  servicos: {},
  equipes: {},
  encarregados: {},
} as PainelProducaoDto

describe('dados do painel do serviço', () => {
  it('a produção de um serviço no formato da análise', () => {
    const l = linhasDoServico(prod, 's1')
    expect(l).toHaveLength(3)
    expect(l[2]).toEqual({ d: '2026-12-02', e: null, n: 'maria', q: 10 })
    expect(linhasDoServico(null, 's1')).toEqual([])
  })

  it('blocos por equipe ou encarregado; sem equipe é a chave vazia; por semana junta na segunda', () => {
    const l = linhasDoServico(prod, 's1')
    expect(blocosPorDia(l, false, 'e').get('2026-12-01')).toEqual([
      { id: 'a', q: 5 },
      { id: 'b', q: 3 },
    ])
    expect(blocosPorDia(l, false, 'e').get('2026-12-02')).toEqual([{ id: '', q: 10 }])
    expect(blocosPorDia(l, false, 'n').get('2026-12-01')).toEqual([{ id: 'joao', q: 8 }])
    // 01/12/2026 é terça: a semana começa em 30/11
    expect(blocosPorDia(l, true, 'n').get('2026-11-30')).toEqual([
      { id: 'maria', q: 10 },
      { id: 'joao', q: 8 },
    ])
  })

  it('a curva em fração do total, com o real só até hoje', () => {
    const p = prepararDaObra(series, 's1')!
    const pts = pontosDaCurva(curva(p), series.hoje, 100)
    expect(pts[0]!.d).toBe('2026-11-30')
    const hoje = pts.find((x) => x.d === '2026-12-03')!
    expect(hoje.r).toBeCloseTo(0.18)
    expect(hoje.p).toBeCloseTo(0.3)
    expect(pts.find((x) => x.d === '2026-12-10')!.p).toBeCloseTo(1)
    expect(pts.filter((x) => x.d > '2026-12-03').every((x) => x.r == null)).toBe(true)
    expect(pontosDaCurva(curva(p), series.hoje, 0)).toEqual([])
  })

  it('as colunas do ritmo levam os blocos quando a soma bate com o realizado', () => {
    const an = analisarServico(series, 's1', { de: '2026-12-01', ate: '2026-12-03' })!
    const col = colunasDoRitmo(an, linhasDoServico(prod, 's1'), 'e')
    expect(col.map((c) => c.d)).toEqual(['2026-12-01', '2026-12-02'])
    expect(col[0]!.blocos).toEqual([
      { id: 'a', q: 5 },
      { id: 'b', q: 3 },
    ])
    expect(col[0]!.alvo).toBe(20)
    // o retrato e as séries discordam: a coluna fica com um bloco só
    const outra = colunasDoRitmo(an, [{ d: '2026-12-01', e: 'a', n: null, q: 7 }], 'e')
    expect(outra[0]!.blocos).toBeUndefined()
    expect(planoPorDia(an)).toBe(10)
  })
})
