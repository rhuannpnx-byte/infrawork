import { describe, expect, it } from 'vitest'
import { Calendar, type CalendarSpec } from '@apex/calendar'
import { totalDaGrade } from '@/lib/indireto/grade'
import { especificacaoCalendario } from './calendario'
import { calcularIndiretos, projetarIndiretos, repartirCentavos } from './indiretos'
import { mesDaObraDe, rotuloMesDaObra } from './mes-da-obra'
import type { ComposicaoAnalitica, IndiretoConfig, PlanoEntrada, TarefaEntrada } from './tipos'

const H = 3600
// segunda a sexta, 07:00–15:00
const segSex: CalendarSpec = {
  version: 12,
  week: {
    flag: 1,
    days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      begin: 7 * H,
      length: d < 5 ? 8 * H : 0
    })) as CalendarSpec['week']['days']
  },
  generators: [],
  order: [],
  spans: []
}
const cal = new Calendar(segSex)
const seg = (iso: string): number => Date.parse(iso + 'Z') / 1000

const BASE: IndiretoConfig = {
  custo_periodicidade: 'mes',
  custo_unitario: null,
  receita_modo: 'mesma_logica_custo',
  receita_unitaria: null,
  receita_percentual: null,
  offset_dias_antes: 0,
  offset_dias_depois: 0,
  receita_extrapola: true,
  aplica_taxas: false,
  taxa_percentual: null
}

const indireta = (id: string, cfg: Partial<IndiretoConfig>): TarefaEntrada =>
  ({
    id,
    tipo_no: 'tarefa',
    is_indireto: true,
    indireto: { ...BASE, ...cfg },
    // mobilização orçada: 1 un × R$ 100.000 de custo, R$ 120.000 de venda
    custo_unitario_item: 100_000,
    quantidade_referencia: 1,
    venda_total_item: 120_000,
    quantidade: 1
  }) as TarefaEntrada

// diretas: segunda 02/11/2026 07:00 até sexta 26/03/2027 15:00 (21 semanas)
const diretas = new Map([
  ['d1', { inicio: seg('2026-11-02T07:00:00'), fim: seg('2027-03-26T15:00:00') }]
])
const plano = (tarefas: TarefaEntrada[]): PlanoEntrada =>
  ({
    tarefas: [{ id: 'd1', tipo_no: 'tarefa', quantidade: 1, venda_unitaria: 1000 }, ...tarefas]
  }) as PlanoEntrada

describe('indireto em parcelas', () => {
  const [mob, desmob] = calcularIndiretos(
    plano([
      indireta('mob', {
        distribuicao: 'parcela',
        parcela_percentual: 0.5,
        parcela_ancora: 'inicio',
        parcela_dias: 10
      }),
      indireta('desmob', {
        distribuicao: 'parcela',
        parcela_percentual: 0.5,
        parcela_ancora: 'fim',
        parcela_dias: 5
      })
    ]),
    diretas,
    cal
  )

  it('a parcela do início ocupa os primeiros N dias úteis das diretas', () => {
    expect(mob.inicio).toBe(seg('2026-11-02T07:00:00'))
    expect(mob.fim).toBe(seg('2026-11-13T15:00:00'))
    expect(mob.dias_uteis).toBe(10)
  })

  it('a parcela do fim ocupa os últimos N dias úteis', () => {
    expect(desmob.fim).toBe(seg('2027-03-26T15:00:00'))
    expect(desmob.inicio).toBe(seg('2027-03-22T07:00:00'))
    expect(desmob.dias_uteis).toBe(5)
  })

  it('taxas da parcela: faturamento × parte da venda + custo da janela × parte do custo', () => {
    const cfg = {
      distribuicao: 'parcela' as const,
      parcela_percentual: 0.5,
      parcela_ancora: 'inicio' as const,
      parcela_dias: 10,
      aplica_taxas: true,
      taxa_percentual: 0.1
    }
    const comCusto = (taxaCusto: number): PlanoEntrada => {
      const p = plano([indireta('m', { ...cfg, taxa_custo_percentual: taxaCusto })])
      p.tarefas[0] = { ...p.tarefas[0], custo_unitario_item: 800 } as TarefaEntrada
      return p
    }
    const [so] = calcularIndiretos(comCusto(0), diretas, cal)
    const [ambas] = calcularIndiretos(comCusto(0.05), diretas, cal)
    // fração do tempo da direta dentro da parcela, tirada do faturamento (1000 de venda na direta)
    const frac = (so.custo_taxas / 0.1 - 60_000) / 1000
    expect(frac).toBeGreaterThan(0)
    expect(ambas.custo_taxas).toBeCloseTo(so.custo_taxas + (800 * frac + 50_000) * 0.05, 1)
  })

  it('custo e receita são o percentual do valor total orçado do item', () => {
    expect([mob.custo_total, mob.receita_total]).toEqual([50_000, 60_000])
    expect([desmob.custo_total, desmob.receita_total]).toEqual([50_000, 60_000])
  })

  it('pontual: uma parcela de 100%; mais dias que a obra = a obra inteira', () => {
    const [canteiro] = calcularIndiretos(
      plano([
        indireta('c', {
          distribuicao: 'parcela',
          parcela_percentual: 1,
          parcela_ancora: 'inicio',
          parcela_dias: 9999
        })
      ]),
      diretas,
      cal
    )
    expect(canteiro.fim).toBe(seg('2027-03-26T15:00:00'))
    expect(canteiro.custo_total).toBe(100_000)
  })

  it('contínuo continua igual: custo unitário × meses na janela', () => {
    const [adm] = calcularIndiretos(plano([indireta('adm', {})]), diretas, cal)
    expect(adm.inicio).toBe(seg('2026-11-02T07:00:00'))
    expect(adm.custo_total).toBeGreaterThan(400_000)
  })
})

describe('obra atrasada: indireto contínuo a mais', () => {
  const fimPlanejado = seg('2027-03-26T15:00:00')
  const tarefas = [
    indireta('adm', {}),
    indireta('adm-dia', { custo_periodicidade: 'dia', offset_dias_depois: 5 }),
    indireta('mob', {
      distribuicao: 'parcela',
      parcela_percentual: 1,
      parcela_ancora: 'inicio',
      parcela_dias: 10
    })
  ]
  const e = plano(tarefas)
  const planejados = calcularIndiretos(e, diretas, cal)

  it('sem atraso não projeta nada', () => {
    expect(projetarIndiretos(e, planejados, fimPlanejado, fimPlanejado, cal)).toEqual([])
    expect(projetarIndiretos(e, planejados, fimPlanejado, fimPlanejado - 86400, cal)).toEqual([])
  })

  it('dois meses de atraso: dois meses a mais de administração; o pontual não muda', () => {
    // término previsto: quarta 26/05/2027 15:00 (dois meses depois)
    const r = projetarIndiretos(e, planejados, fimPlanejado, seg('2027-05-26T15:00:00'), cal)
    expect(r.map((x) => x.tarefa_id)).toEqual(['adm', 'adm-dia'])
    const adm = r[0]
    expect(adm.fim_previsto).toBe(seg('2027-05-26T15:00:00'))
    expect(adm.periodos_extra).toBeCloseTo(2, 5)
    expect(adm.custo_extra).toBeCloseTo(200_000, 0)
  })

  it('por dia útil, com a folga depois: os dias úteis a mais até o novo término', () => {
    // uma semana de atraso (sexta 02/04/2027): 5 dias úteis a mais; a folga de 5 dias anda junto
    const r = projetarIndiretos(e, planejados, fimPlanejado, seg('2027-04-02T15:00:00'), cal)
    const dia = r.find((x) => x.tarefa_id === 'adm-dia')!
    expect(dia.periodos_extra).toBe(5)
    expect(dia.custo_extra).toBe(500_000)
    expect(dia.fim_previsto).toBe(seg('2027-04-09T15:00:00'))
  })
})

describe('indireto mês a mês (analítico)', () => {
  // Mês 1 = novembro/2026 (o plano começa numa quarta, 18/11); Mês 2 = dez, 3 = jan (vazio), 4 = fev/27
  const INICIO = '2026-11-18'
  const grade: ComposicaoAnalitica = {
    meses: 4,
    insumos: [
      {
        recurso_id: 'eng',
        codigo: 'AD-01',
        nome: 'Engenheiro',
        grupo: 'ADM',
        unidade: 'mês',
        preco: 18500.005,
        qtd: [1, 1, 0, 1]
      },
      {
        recurso_id: 'die',
        codigo: 'CB-01',
        nome: 'Diesel',
        grupo: 'COMBUSTIVEL',
        unidade: 'L',
        preco: 6.333,
        qtd: [100.5, 0, 0, 0]
      },
      {
        recurso_id: 'vig',
        codigo: 'SP-01',
        nome: 'Vigia',
        grupo: 'ADM',
        unidade: 'mês',
        preco: null,
        qtd: [2, 0, 0, 0]
      }
    ]
  }
  // custo do mês, arredondado por mês: 19.136,47 · 18.500,01 · 0 · 18.500,01
  const TOTAL = 56136.49
  const analitica = (
    cfg: Partial<IndiretoConfig> = {},
    g: ComposicaoAnalitica | null = grade
  ): TarefaEntrada => indireta('adm', { distribuicao: 'analitico', analitico: g, ...cfg })
  const planoA = (tarefas: TarefaEntrada[], o: Partial<PlanoEntrada['plano']> = {}): PlanoEntrada =>
    ({
      plano: { inicio: INICIO, is_baseline: false, ...o },
      tarefas: [{ id: 'd1', tipo_no: 'tarefa', quantidade: 1, venda_unitaria: 1000 }, ...tarefas]
    }) as PlanoEntrada
  // diretas: quarta 18/11/2026 07:00 até sexta 30/04/2027 15:00 (Mês 6)
  const diretasA = new Map([
    ['d1', { inicio: seg('2026-11-18T07:00:00'), fim: seg('2027-04-30T15:00:00') }]
  ])
  const fracBarra =
    (seg('2027-03-01T00:00:00') - seg('2026-11-18T07:00:00')) /
    (seg('2027-04-30T15:00:00') - seg('2026-11-18T07:00:00'))
  const cent = (x: number): number => Math.round(x * 100)
  const soma = (xs: number[]): number => xs.reduce((a, x) => a + cent(x), 0) / 100

  it('âncora: Mês 1 = mês do calendário do início do plano', () => {
    expect(rotuloMesDaObra(INICIO, 1)).toBe('Mês 1 · nov/26')
    expect(rotuloMesDaObra(INICIO, 3)).toBe('Mês 3 · jan/27')
    expect(mesDaObraDe(INICIO, seg('2027-04-30T15:00:00'))).toBe(6)
  })

  it('custo do mês arredondado em centavos; o total é o valor_total do orçamento ao centavo', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    expect(r.meses!.map((m) => m.custo)).toEqual([19136.47, 18500.01, 0, 18500.01])
    expect(r.custo_total).toBe(TOTAL)
    // a mesma regra do banco (lib/indireto/grade.ts, fn_indireto_recalc)
    expect(
      totalDaGrade({
        meses: 4,
        insumos: grade.insumos.map((x, i) => ({
          ...x,
          insumo_id: String(i),
          ordem: i,
          observacao: null,
          qtd: Object.fromEntries(x.qtd.map((q, j) => [String(j + 1), q]))
        }))
      })
    ).toBe(TOTAL)
    expect(r.meses!.map((m) => m.mes)).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
      '2027-02-01'
    ])
  })

  it('início no meio do mês: a barra começa no início do plano e vai até o fim do último mês com quantidade', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    expect(r.inicio).toBe(seg('2026-11-18T00:00:00'))
    expect(r.fim).toBe(seg('2027-03-01T00:00:00'))
    expect(r.periodos).toBe(4)
    // a primeira semana só tem os dias de 18/11 em diante: 3 dos 9 dias úteis de novembro
    const s16 = r.semanas!.find((s) => s.semana === '2026-11-16')!
    expect(Math.abs(s16.custo - (19136.47 * 3) / 9)).toBeLessThan(0.01)
    expect(r.semanas!.some((s) => s.semana < '2026-11-16')).toBe(false)
  })

  it('mês vazio no meio: conta na barra, sem custo e sem semana própria', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    const janeiro = ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']
    expect(r.semanas!.filter((s) => janeiro.includes(s.semana))).toEqual([])
    expect(r.meses![2]).toMatchObject({ k: 3, custo: 0, receita: 0 })
  })

  it('soma das semanas = total, no custo e na receita (mesma lógica: a venda orçada pelo custo do mês)', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    expect(soma(r.semanas!.map((s) => s.custo))).toBe(TOTAL)
    expect(r.receita_total).toBe(120_000)
    expect(soma(r.semanas!.map((s) => s.receita))).toBe(120_000)
    expect(soma(r.meses!.map((m) => m.receita))).toBe(120_000)
    // a receita do mês acompanha o custo do mês
    expect(r.meses![0].receita).toBeCloseTo((120_000 * 19136.47) / TOTAL, 1)
    expect(r.meses![2].receita).toBe(0)
    expect(r.semanas!.every((s) => s.custo >= 0 && s.receita >= 0)).toBe(true)
  })

  it('mês sem expediente: o custo do mês cai para os dias corridos', () => {
    const calFerias = new Calendar(
      especificacaoCalendario(
        {
          id: 'c',
          nome: 'Obra',
          padrao: true,
          semana: [8, 8, 8, 8, 8, 0, 0].map((h) => ({ inicio: '07:00', horas: h })),
          definicoes: [
            {
              tipo: 'feriado',
              nome: 'Férias coletivas',
              data_inicio: '2026-12-01',
              data_fim: '2026-12-31',
              todo_ano: false,
              dia_semana: null,
              semana: null
            }
          ]
        },
        []
      )
    )
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, calFerias)
    // 07 a 13/12: 7 dos 31 dias de dezembro
    const s = r.semanas!.find((x) => x.semana === '2026-12-07')!
    expect(Math.abs(s.custo - (18500.01 * 7) / 31)).toBeLessThan(0.01)
    expect(soma(r.semanas!.map((x) => x.custo))).toBe(TOTAL)
  })

  it('insumo sem preço conta zero e vira aviso', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    expect(r.avisos!.some((a) => /sem preço/.test(a) && /SP-01 Vigia/.test(a))).toBe(true)
  })

  it('grade mais curta que as diretas: aviso dos meses de serviço sem indireto planejado', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), diretasA, cal)
    expect(r.avisos!.some((a) => /^2 meses de serviço sem indireto planejado/.test(a))).toBe(true)
  })

  it('grade mais longa que as diretas: a barra segue a grade, sem aviso de meses', () => {
    const curtas = new Map([
      ['d1', { inicio: seg('2026-11-18T07:00:00'), fim: seg('2026-12-18T15:00:00') }]
    ])
    const [r] = calcularIndiretos(planoA([analitica()]), curtas, cal)
    expect(r.fim).toBe(seg('2027-03-01T00:00:00'))
    expect(r.custo_total).toBe(TOTAL)
    expect(r.avisos!.some((a) => /sem indireto planejado/.test(a))).toBe(false)
  })

  it('calcula mesmo sem tarefa direta', () => {
    const [r] = calcularIndiretos(planoA([analitica()]), new Map(), cal)
    expect(r.custo_total).toBe(TOTAL)
    expect(r.periodos).toBe(4)
  })

  it('receita no ritmo dos serviços: o total como no contínuo, repartido pelo faturamento direto de cada mês', () => {
    const [r] = calcularIndiretos(
      planoA([analitica({ receita_modo: 'percentual_dos_servicos' })]),
      diretasA,
      cal
    )
    // a barra (18/11 a 01/03) cobre parte das diretas (18/11 a 30/04): a fração do tempo delas
    expect(r.receita_total).toBeCloseTo(120_000 * fracBarra, 1)
    expect(soma(r.meses!.map((m) => m.receita))).toBe(r.receita_total)
    // janeiro sem custo também fatura (as diretas trabalham)
    expect(r.meses![2].receita).toBeGreaterThan(0)
  })

  it('taxas sobre o faturamento das diretas na barra + a receita', () => {
    const [r] = calcularIndiretos(
      planoA([analitica({ aplica_taxas: true, taxa_percentual: 0.1 })]),
      diretasA,
      cal
    )
    expect(r.custo_taxas).toBeCloseTo((1000 * fracBarra + 120_000) * 0.1, 1)
  })

  it('regime com parte sobre o custo: cobra também o custo das diretas na barra + o do indireto', () => {
    const [r] = calcularIndiretos(
      planoA([
        analitica({ aplica_taxas: true, taxa_percentual: 0.1, taxa_custo_percentual: 0.04 })
      ]),
      diretasA,
      cal
    )
    // a direta d1 não tem custo unitário: a parte sobre o custo vem só do custo do próprio indireto
    expect(r.custo_taxas).toBeCloseTo((1000 * fracBarra + 120_000) * 0.1 + r.custo_total * 0.04, 1)
  })

  it('grade vazia: sem barra, custo zero e aviso', () => {
    const [r] = calcularIndiretos(planoA([analitica({}, { meses: 3, insumos: [] })]), diretasA, cal)
    expect([r.custo_total, r.receita_total, r.periodos, r.fim - r.inicio]).toEqual([0, 0, 0, 0])
    expect(r.semanas).toEqual([])
    expect(r.avisos!.some((a) => /vazia/.test(a))).toBe(true)
  })

  it('linha de base sem a composição congelada: custo zero e aviso', () => {
    const [r] = calcularIndiretos(
      planoA([analitica({}, null)], { is_baseline: true }),
      diretasA,
      cal
    )
    expect(r.custo_total).toBe(0)
    expect(r.avisos!.some((a) => /linha de base/.test(a))).toBe(true)
  })

  it('obra atrasada: dois meses de atraso = 2 × o último mês com custo antes do término; sem atraso, nada', () => {
    const e = planoA([analitica()])
    const planejados = calcularIndiretos(e, diretasA, cal)
    const fimPlan = seg('2027-04-30T15:00:00')
    expect(projetarIndiretos(e, planejados, fimPlan, fimPlan, cal)).toEqual([])
    const [x] = projetarIndiretos(e, planejados, fimPlan, seg('2027-06-30T15:00:00'), cal)
    expect(x.periodicidade).toBe('mes')
    expect(x.periodos_extra).toBeCloseTo(2, 6)
    // o término planejado cai no Mês 6 (abril); o último mês com custo antes dele é fevereiro (Mês 4): 18.500,01
    expect(x.mes_repetido).toBe(4)
    expect(x.custo_extra).toBe(37000.02)
    // a barra (até 01/03) se estende pelo atraso da obra
    expect(x.fim_previsto).toBe(planejados[0].fim + (seg('2027-06-30T15:00:00') - fimPlan))
  })

  it('obra atrasada com a grade além do término planejado: o atraso conta do término da obra, não do fim da grade', () => {
    const e = planoA([analitica()])
    const planejados = calcularIndiretos(e, diretasA, cal)
    expect(planejados[0].fim).toBe(seg('2027-03-01T00:00:00'))
    // as diretas, planejadas até 01/02 (fim de janeiro, Mês 3), passam a terminar em 01/03: um mês a mais, mesmo
    // com a grade indo até 01/03 (o que ela tem depois do término é o planejado para depois da obra)
    const fimPlan = seg('2027-02-01T00:00:00')
    const [x] = projetarIndiretos(e, planejados, fimPlan, seg('2027-03-01T00:00:00'), cal)
    expect(x.periodos_extra).toBeCloseTo(1, 6)
    // janeiro (Mês 3) não tem custo: vale dezembro (Mês 2), o último com custo antes do mês do término
    expect(x.mes_repetido).toBe(2)
    expect(x.custo_extra).toBe(18500.01)
  })

  it('OB-222: o atraso de 22 dias custa 22 dias de um mês cheio, não 6 dias do mês de encerramento', () => {
    // grade real da OB-222 (out/26 a abr/27): meio mês de mobilização, meses cheios e o mês de encerramento
    const custos = [287882.1, 488749.84, 493349.84, 474749.84, 474749.84, 474749.84, 333910.73]
    const g: ComposicaoAnalitica = {
      meses: 7,
      insumos: [
        {
          recurso_id: 'adm',
          codigo: 'AD-01',
          nome: 'Administração local',
          grupo: 'ADM',
          unidade: 'vb',
          preco: 1,
          qtd: custos
        }
      ]
    }
    const e = {
      plano: { inicio: '2026-10-15', is_baseline: true },
      tarefas: [
        { id: 'd1', tipo_no: 'tarefa', quantidade: 1, venda_unitaria: 1000 },
        analitica({}, g)
      ]
    } as PlanoEntrada
    const fimPlan = seg('2027-04-14T15:00:00')
    const fimPrev = seg('2027-05-06T15:00:00')
    const planejados = calcularIndiretos(
      e,
      new Map([['d1', { inicio: seg('2026-10-15T07:00:00'), fim: fimPlan }]]),
      cal
    )
    expect(planejados[0].custo_total).toBe(3028142.03)
    expect(planejados[0].fim).toBe(seg('2027-05-01T00:00:00'))
    const [x] = projetarIndiretos(e, planejados, fimPlan, fimPrev, cal)
    // 22 dias (14/04 a 06/05) em meses, como no contínuo: 1 − 8/31
    expect(x.periodos_extra).toBeCloseTo(1 - 8 / 31, 6)
    // o mês de referência é março (Mês 6), o último cheio antes de abril, que é parcial e de encerramento
    expect(x.mes_repetido).toBe(6)
    expect(x.custo_extra).toBe(Math.round(474749.84 * (1 - 8 / 31) * 100) / 100)
    expect(x.fim_previsto).toBe(seg('2027-05-23T00:00:00'))
  })

  it('reparte centavos pelo acumulado: fecha o total, sem parte negativa', () => {
    expect(repartirCentavos(100, [1, 1, 1])).toEqual([33, 34, 33])
    expect(repartirCentavos(5, [0, 0])).toEqual([0, 5])
    expect(repartirCentavos(1, [1, 1000, 1])).toEqual([0, 1, 0])
  })
})
