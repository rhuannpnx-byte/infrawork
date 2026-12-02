import { describe, expect, it } from 'vitest'
import type { ConservaMapaCelula, ConservaMapaFaixa } from '@/types/conserva-medicao'
import { agruparDemandas, faixaDaPosicao, pontosMaisRepetidos, type PontoDemanda } from './agrupar'
import {
  SEM_EXECUCAO,
  classeDaCelula,
  classesDaEscala,
  cortesDoCiclo,
  cortesQuintis,
  descreverCelula,
  quantidadeNaUnidade,
  textoQuantidades
} from './escala'

const cel = (c: Partial<ConservaMapaCelula> = {}): ConservaMapaCelula => ({
  lado: 'LD',
  rotulo: 'Sul',
  extensao_executada_m: 0,
  percentual_extensao: 0,
  area_memoria_m2: null,
  area_coberta_m2: null,
  percentual_coberto: 0,
  lancamentos: 0,
  ultima_execucao: null,
  dias_desde_ultima: null,
  quantidades: [],
  ...c
})
const faixa = (ordem: number, lados: ConservaMapaCelula[]): ConservaMapaFaixa => ({
  ordem,
  posicao_inicio_m: (ordem - 1) * 1000,
  posicao_fim_m: ordem * 1000,
  extensao_m: 1000,
  km_inicial: 163 + ordem,
  km_final: 164 + ordem,
  lados
})

describe('escala do mapa', () => {
  it('ciclo: cortes em 1/3, 2/3, o ciclo e 1,5 ciclo', () => {
    expect(cortesDoCiclo(60)).toEqual([20, 40, 60, 90])
    expect(cortesDoCiclo(45)).toEqual([15, 30, 45, 68])
    const ctx = { ciclo: 60 }
    const k = (dias: number): string =>
      classeDaCelula(cel({ ultima_execucao: '2026-11-01', dias_desde_ultima: dias }), 'ciclo', ctx)
        .chave
    expect([0, 20, 21, 40, 41, 60, 61, 90, 91, 400].map(k)).toEqual([
      'c1',
      'c1',
      'c2',
      'c2',
      'c3',
      'c3',
      'c4',
      'c4',
      'c5',
      'c5'
    ])
    expect(classeDaCelula(cel(), 'ciclo', ctx)).toBe(SEM_EXECUCAO)
    expect(classesDaEscala('ciclo', ctx).map((c) => c.rotulo)).toEqual([
      'Até 20 dias',
      '21 a 40 dias',
      '41 a 60 dias',
      '61 a 90 dias',
      'Mais de 90 dias',
      'Sem execução'
    ])
  })

  it('% coberto: cinco classes e o hachurado sem execução', () => {
    const k = (p: number): string =>
      classeDaCelula(
        cel({ percentual_coberto: p, extensao_executada_m: p ? 100 : 0 }),
        'cobertura',
        { ciclo: 60 }
      ).chave
    expect([10, 25, 49.9, 50, 74, 75, 94.9, 95, 100].map(k)).toEqual([
      'p1',
      'p2',
      'p2',
      'p3',
      'p3',
      'p4',
      'p4',
      'p5',
      'p5'
    ])
    expect(classeDaCelula(cel(), 'cobertura', { ciclo: 60 }).hachurado).toBe(true)
  })

  it('reincidência: lançamentos e quantidade numa unidade (nunca somando unidades)', () => {
    const k = (n: number): string =>
      classeDaCelula(cel({ lancamentos: n }), 'lancamentos', { ciclo: 60 }).chave
    expect([1, 2, 3, 4, 5, 9, 10, 58].map(k)).toEqual([
      'n1',
      'n2',
      'n3',
      'n3',
      'n4',
      'n4',
      'n5',
      'n5'
    ])
    const c = cel({
      lancamentos: 3,
      quantidades: [
        { unidade: 't', quantidade: 12.5 },
        { unidade: 'un', quantidade: 3 }
      ]
    })
    expect(quantidadeNaUnidade(c, 't')).toBe(12.5)
    expect(quantidadeNaUnidade(c, 'm³')).toBe(0)
    expect(textoQuantidades(c)).toBe('12,50 t; 3,00 un')
    const cortes = cortesQuintis([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0])
    expect(cortes).toEqual([2.8, 4.6, 6.4, 8.2])
    const ctx = { ciclo: 60, unidade: 't', cortes }
    const kq = (q: number): string =>
      classeDaCelula(
        cel({ lancamentos: 1, quantidades: [{ unidade: 't', quantidade: q }] }),
        'quantidade',
        ctx
      ).chave
    expect([1, 2.8, 3, 5, 7, 8.2, 9, 10].map(kq)).toEqual([
      'q1',
      'q1',
      'q2',
      'q3',
      'q4',
      'q4',
      'q5',
      'q5'
    ])
    expect(
      classeDaCelula(
        cel({ lancamentos: 2, quantidades: [{ unidade: 'un', quantidade: 3 }] }),
        'quantidade',
        ctx
      )
    ).toBe(SEM_EXECUCAO)
    expect(classesDaEscala('quantidade', ctx)[0]!.rotulo).toBe('Até 2,8 t')
  })

  it('a descrição da célula diz onde, o valor e o apoio (a cor não é a única pista)', () => {
    const f = faixa(27, [])
    const c = cel({
      ultima_execucao: '2026-11-20',
      dias_desde_ultima: 12,
      percentual_coberto: 87.5,
      extensao_executada_m: 875,
      area_memoria_m2: 4000,
      area_coberta_m2: 3500,
      lancamentos: 2
    })
    expect(descreverCelula(f, c, 'ciclo', { ciclo: 60 })).toBe(
      'km 190 a 191, Sul: última execução em 20/11/2026 (12 dias); 87,5% coberto (3.500 de 4.000 m²); 2 lançamentos'
    )
    expect(descreverCelula(f, cel(), 'lancamentos', { ciclo: 60 })).toBe(
      'km 190 a 191, Sul: 0 lançamentos; sem quantidade; sem execução no período'
    )
  })
})

describe('listas do mapa', () => {
  it('pontos com mais repetição: por lançamentos e por quantidade na unidade', () => {
    const mapa = {
      faixas: [
        faixa(1, [
          cel({ lancamentos: 2, quantidades: [{ unidade: 't', quantidade: 9 }] }),
          cel({ lado: 'LE', rotulo: 'Norte' })
        ]),
        faixa(2, [cel({ lancamentos: 5, quantidades: [{ unidade: 't', quantidade: 3 }] })]),
        faixa(3, [cel({ lancamentos: 2, quantidades: [{ unidade: 't', quantidade: 12 }] })])
      ]
    }
    expect(
      pontosMaisRepetidos(mapa, 'lancamentos', 't').map((p) => [p.faixa.ordem, p.lancamentos])
    ).toEqual([
      [2, 5],
      [3, 2],
      [1, 2]
    ])
    expect(
      pontosMaisRepetidos(mapa, 'quantidade', 't', 2).map((p) => [p.faixa.ordem, p.quantidade])
    ).toEqual([
      [3, 12],
      [1, 9]
    ])
  })

  it('demandas agrupadas pela distância ao longo da rodovia', () => {
    const p = (
      id: string,
      ini: number,
      fim: number | null = null,
      extra: Partial<PontoDemanda> = {}
    ): PontoDemanda => ({
      id,
      posicao_inicio_m: ini,
      posicao_fim_m: fim,
      lado: 'LD',
      elemento: 'Descida d’água',
      acao: 'Recuperar',
      tipo_nome: 'TRO',
      numero: '1',
      prazo_efetivo: null,
      vencido: false,
      ...extra
    })
    const itens = [
      p('a', 1000),
      p('b', 2500, null, { lado: 'CC', prazo_efetivo: '2026-12-03T10:00:00Z', vencido: true }),
      p('c', 2600, 3100),
      p('d', 5000),
      p('e', 30000, null, { elemento: 'Meio-fio', numero: '2' }),
      p('f', 31900, null, { elemento: 'Meio-fio', numero: '2' })
    ]
    const g = agruparDemandas(itens, 2000)
    expect(g.map((x) => [x.inicio_m, x.fim_m, x.itens.map((i) => i.id).join('')])).toEqual([
      [1000, 5000, 'abcd'],
      [30000, 31900, 'ef']
    ])
    expect(g[0]!.lados.sort()).toEqual(['CC', 'LD'])
    expect(g[0]!.vencidos).toBe(1)
    expect(g[0]!.prazo).toBe('2026-12-03T10:00:00Z')
    expect(g[1]!.oQue).toEqual([['Meio-fio', 2]])
    expect(g[1]!.demandas).toEqual(['TRO 2'])
    // limite menor separa
    expect(agruparDemandas(itens, 500).map((x) => x.itens.length)).toEqual([2, 1, 1, 1, 1])
  })

  it('a faixa de uma posição (a última fecha no fim)', () => {
    const fx = [faixa(1, []), faixa(2, [])]
    expect(faixaDaPosicao(fx, 0)!.ordem).toBe(1)
    expect(faixaDaPosicao(fx, 1000)!.ordem).toBe(2)
    expect(faixaDaPosicao(fx, 2000)!.ordem).toBe(2)
    expect(faixaDaPosicao(fx, 2001)).toBeNull()
  })
})
