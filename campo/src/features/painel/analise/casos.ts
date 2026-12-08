/**
 * Casos de referência da análise de um serviço, os mesmos no web e no app (cópia idêntica; veja tipos.ts). Cada caso
 * diz o que a análise tem de dar; o teste de cada projeto percorre a lista.
 *
 * - "rascunho": o cenário do rascunho aprovado do painel (130 mil m³, meta 1.000 por equipe, segunda equipe a partir
 *   de 30/11, pausa prevista de 22/12 a 02/01). Os números são os que o rascunho mostrava.
 * - "referência": o cenário do e2e do banco (1.000 m³ a 200 por dia, depois 500 m³ com coeficiente 0,5, feriado em
 *   02/11/2026), em várias situações.
 */
import { diaDaSemana, diaNum, numDia } from './datas'
import type { Dia, LinhaDetalhe, Periodo, Ponto, SerieServico, SeriesObra } from './tipos'

export type Valor = number | string | boolean | null

export interface Caso {
  nome: string
  series: SeriesObra
  servico: string
  periodo: Periodo
  /** produção por equipe e encarregado, para o rendimento por dono */
  linhas?: LinhaDetalhe[]
  por?: 'equipe' | 'encarregado'
  /** caminho no resultado → valor esperado (número compara com duas casas) */
  espera: Record<string, Valor>
}

function calendario(de: Dia, ate: Dia, util: (n: number) => boolean): { de: Dia; bits: string } {
  let bits = ''
  for (let k = numDia(de); k <= numDia(ate); k++) bits += util(k) ? '1' : '0'
  return { de, bits }
}

function obra(hoje: Dia, servico: SerieServico, cal: SeriesObra['calendario']): SeriesObra {
  return {
    v: 1,
    hoje,
    referencia: servico.total == null ? null : { id: 'lb', nome: 'Linha de base', vigente: true },
    calendario: cal,
    servicos: { s1: servico },
  }
}

// ── cenário do rascunho ─────────────────────────────────────────────────────────────────────────────────────────

function rascunho(): { series: SeriesObra; linhas: LinhaDetalhe[] } {
  const TOTAL = 130000
  const META = 1000
  const util = (k: number): boolean => diaDaSemana(k) !== 0
  const pausa = (d: Dia): boolean => d >= '2026-12-22' && d <= '2027-01-02'
  const plano: Ponto[] = []
  let acc = 0
  for (let k = numDia('2026-09-09'); acc < TOTAL - 1e-6; k++) {
    const d = diaNum(k)
    if (!util(k) || pausa(d)) continue
    const eq = d >= '2026-11-30' ? 2 : 1
    const q = Math.min(TOTAL - acc, META * eq)
    acc += q
    plano.push([d, q, eq])
  }
  const real: Ponto[] = []
  const linhas: LinhaDetalhe[] = []
  let i = 0
  for (const [d] of plano) {
    if (d > '2026-12-07') break
    if (d < '2026-09-21') continue
    const j = i++
    const parado = j < 25 ? j % 2 === 1 : j < 52 ? j % 4 === 0 : j % 4 === 1 && j < 62
    if (parado) continue
    const qs = [880 + (((j * 37) % 9) - 4) * 25]
    if (d >= '2026-12-03') qs.push(880 + (((j * 53) % 9) - 4) * 25)
    real.push([d, qs.reduce((a, b) => a + b, 0), qs.length])
    linhas.push({ d, e: 'A', n: 'E1', q: qs[0] })
    if (qs.length > 1) linhas.push({ d, e: 'B', n: 'E2', q: qs[1] })
  }
  const serie: SerieServico = {
    codigo: 'S16',
    descricao: 'Reciclagem de base',
    unidade: 'm³',
    total: TOTAL,
    meta: META,
    inicio: plano[0][0],
    fim: plano[plano.length - 1][0],
    plano,
    real,
  }
  return {
    series: obra('2026-12-07', serie, calendario('2026-09-01', '2027-12-31', util)),
    linhas,
  }
}

// ── cenário de referência ───────────────────────────────────────────────────────────────────────────────────────

const CAL_REF = calendario('2026-10-01', '2027-12-31', (k) => {
  const w = diaDaSemana(k)
  return w >= 1 && w <= 5 && diaNum(k) !== '2026-11-02'
})

const PLANO_REF: Ponto[] = [
  ['2026-11-03', 200, 1],
  ['2026-11-04', 200, 1],
  ['2026-11-05', 200, 1],
  ['2026-11-06', 200, 1],
  ['2026-11-09', 200, 1],
  ['2026-11-10', 100, 1],
  ['2026-11-11', 100, 1],
  ['2026-11-12', 100, 1],
  ['2026-11-13', 100, 1],
  ['2026-11-16', 100, 1],
]

function referencia(
  hoje: Dia,
  real: Ponto[],
  mudar: Partial<SerieServico> = {},
  cal: SeriesObra['calendario'] = CAL_REF,
): SeriesObra {
  return obra(
    hoje,
    {
      codigo: 'S01',
      descricao: 'Escavação de referência',
      unidade: 'm³',
      total: 1500,
      meta: 200,
      inicio: '2026-11-03',
      fim: '2026-11-16',
      plano: PLANO_REF,
      real,
      ...mudar,
    },
    cal,
  )
}

const ATE_9: Ponto[] = [
  ['2026-11-03', 200, 1],
  ['2026-11-04', 200, 1],
  ['2026-11-05', 200, 1],
  ['2026-11-06', 200, 1],
  ['2026-11-09', 200, 1],
]

export function casos(): Caso[] {
  const r = rascunho()
  return [
    {
      nome: 'rascunho: atraso, pares, ponte e média batem com o rascunho aprovado',
      series: r.series,
      servico: 's1',
      periodo: { de: '2026-11-01', ate: '2026-12-07' },
      linhas: r.linhas,
      espera: {
        'atraso.situacao': 'projetado',
        'atraso.fimPlano': '2027-01-15',
        'atraso.fimProjetado': '2027-04-07',
        'atraso.atrasoDias': 82,
        'atraso.variacaoDias': -43,
        'atraso.media.valor': 932,
        'atraso.media.dias': 15,
        'atraso.anterior.media.valor': 694,
        'pares.acumulado.real': 43875,
        'pares.acumulado.previsto': 84000,
        'pares.periodo.real': 24390,
        'pares.periodo.previsto': 38000,
        'pares.produtividade.real': 871.07,
        'pares.produtividade.equipesDia': 28,
        'ponte.valores.plano': 38000,
        'ponte.valores.dia_parado': -8000,
        'ponte.valores.equipe': -2000,
        'ponte.valores.plano_x_meta': 0,
        'ponte.valores.meta_das_equipes': 28000,
        'ponte.valores.rendimento': -3610,
        'ponte.valores.real': 24390,
        'ponte.residuo': 0,
        'rendimento.total': -3610,
        'rendimento.fecha': true,
      },
    },
    {
      nome: 'referência: não iniciado com o início vencido (hoje sem lançamento fica de fora)',
      series: referencia('2026-11-06', []),
      servico: 's1',
      periodo: { de: '2026-11-03', ate: '2026-11-06' },
      espera: {
        'periodo.ate': '2026-11-05',
        'atraso.situacao': 'parado',
        'atraso.iniciado': false,
        'atraso.media.dias': 3,
        'atraso.media.valor': 0,
        'pares.periodo.previsto': 600,
        'ponte.valores.plano': 600,
        'ponte.valores.dia_parado': -600,
        'ponte.valores.real': 0,
      },
    },
    {
      nome: 'referência: concluído em 12/11, quatro dias antes do fim previsto',
      series: referencia('2026-11-20', [
        ...ATE_9,
        ['2026-11-10', 200, 1],
        ['2026-11-11', 200, 1],
        ['2026-11-12', 100, 1],
      ]),
      servico: 's1',
      periodo: { de: '2026-11-10', ate: '2026-11-16' },
      espera: {
        'atraso.situacao': 'concluido',
        'atraso.fimProjetado': '2026-11-12',
        'atraso.atrasoDias': -4,
        'atraso.media.dias': 8,
        'atraso.media.soma': 1500,
        'ponte.valores.plano': 500,
        'ponte.valores.ja_concluido': -200,
        'ponte.valores.dia_parado': 0,
        'ponte.valores.plano_x_meta': 300,
        'ponte.valores.meta_das_equipes': 600,
        'ponte.valores.rendimento': -100,
        'ponte.valores.real': 500,
      },
    },
    {
      nome: 'referência: coeficiente 0,5 (o plano pede por equipe metade da meta)',
      series: referencia('2026-11-13', [
        ...ATE_9,
        ['2026-11-10', 100, 1],
        ['2026-11-11', 100, 1],
        ['2026-11-12', 100, 1],
        ['2026-11-13', 100, 1],
      ]),
      servico: 's1',
      periodo: { de: '2026-11-10', ate: '2026-11-13' },
      espera: {
        'ponte.valores.plano': 400,
        'ponte.valores.dia_parado': 0,
        'ponte.valores.equipe': 0,
        'ponte.valores.plano_x_meta': 400,
        'ponte.valores.meta_das_equipes': 800,
        'ponte.valores.rendimento': -400,
        'ponte.valores.real': 400,
        'pares.produtividade.real': 100,
        'pares.produtividade.meta': 200,
      },
    },
    {
      nome: 'referência: equipe a mais',
      series: referencia('2026-11-03', [['2026-11-03', 380, 2]]),
      servico: 's1',
      periodo: { de: '2026-11-03', ate: '2026-11-03' },
      linhas: [
        { d: '2026-11-03', e: 'A', n: 'E1', q: 200 },
        { d: '2026-11-03', e: 'B', n: 'E1', q: 180 },
      ],
      espera: {
        'ponte.valores.plano': 200,
        'ponte.valores.equipe': 200,
        'ponte.valores.meta_das_equipes': 400,
        'ponte.valores.rendimento': -20,
        'ponte.valores.real': 380,
        'rendimento.total': -20,
        'rendimento.donos.0.id': 'B',
        'rendimento.donos.0.rendimento': -20,
        'rendimento.donos.1.rendimento': 0,
      },
    },
    {
      nome: 'referência: por encarregado, a meta da equipe é rateada pelo que cada um lançou',
      series: referencia('2026-11-03', [['2026-11-03', 180, 1]]),
      servico: 's1',
      periodo: { de: '2026-11-03', ate: '2026-11-03' },
      por: 'encarregado',
      linhas: [
        { d: '2026-11-03', e: 'A', n: 'E1', q: 100 },
        { d: '2026-11-03', e: 'A', n: 'E2', q: 80 },
      ],
      espera: {
        'rendimento.total': -20,
        'rendimento.fecha': true,
        'rendimento.donos.0.id': 'E1',
        'rendimento.donos.0.meta': 111.11,
        'rendimento.donos.1.meta': 88.89,
      },
    },
    {
      nome: 'referência: depois do fim previsto, os dias úteis contam zero e a projeção anda por eles',
      series: referencia('2026-11-20', [...ATE_9, ['2026-11-10', 100, 1], ['2026-11-11', 100, 1]]),
      servico: 's1',
      periodo: { de: '2026-11-17', ate: '2026-11-20' },
      espera: {
        'atraso.media.dias': 13,
        'atraso.media.valor': 92.31,
        'atraso.situacao': 'projetado',
        'atraso.fimProjetado': '2026-11-25',
        'atraso.atrasoDias': 9,
        'periodo.ate': '2026-11-19',
        'pares.periodo.previsto': 0,
        'ponte.valores.plano': 0,
      },
    },
    {
      nome: 'referência: produção no sábado (quebra prevista) vira dia a mais',
      series: referencia('2026-11-09', [
        ['2026-11-03', 200, 1],
        ['2026-11-04', 200, 1],
        ['2026-11-05', 200, 1],
        ['2026-11-06', 200, 1],
        ['2026-11-07', 150, 1],
      ]),
      servico: 's1',
      periodo: { de: '2026-11-07', ate: '2026-11-08' },
      espera: {
        'ponte.valores.plano': 0,
        'ponte.valores.dia_a_mais': 200,
        'ponte.valores.rendimento': -50,
        'ponte.valores.real': 150,
        'atraso.media.dias': 5,
        'atraso.media.valor': 190,
        'ritmo.length': 1,
      },
    },
    {
      nome: 'referência: período só com quebra prevista e sem produção',
      series: referencia('2026-11-09', ATE_9.slice(0, 4)),
      servico: 's1',
      periodo: { de: '2026-11-07', ate: '2026-11-08' },
      espera: {
        'ponte.valores.plano': 0,
        'ponte.valores.real': 0,
        'ponte.valores.rendimento': 0,
        'pares.periodo.previsto': 0,
        'ritmo.length': 0,
      },
    },
    {
      nome: 'referência: fora da linha de base',
      series: referencia(
        '2026-11-05',
        [
          ['2026-11-03', 150, 1],
          ['2026-11-04', 250, 1],
        ],
        {
          total: null,
          inicio: null,
          fim: null,
          plano: [],
        },
      ),
      servico: 's1',
      periodo: { de: '2026-11-03', ate: '2026-11-05' },
      espera: {
        'atraso.situacao': 'sem_plano',
        'atraso.atrasoDias': null,
        'pares.periodo.previsto': null,
        'pares.acumulado.previsto': null,
        'ponte.valores.plano': 0,
        'ponte.valores.dia_a_mais': 400,
        'ponte.valores.meta_das_equipes': 400,
        'ponte.valores.rendimento': 0,
        'ponte.valores.real': 400,
      },
    },
    {
      nome: 'referência: sem meta, a régua é o previsto por equipe',
      series: referencia(
        '2026-11-13',
        [
          ...ATE_9,
          ['2026-11-10', 100, 1],
          ['2026-11-11', 100, 1],
          ['2026-11-12', 100, 1],
          ['2026-11-13', 100, 1],
        ],
        { meta: null },
      ),
      servico: 's1',
      periodo: { de: '2026-11-10', ate: '2026-11-13' },
      espera: {
        'ponte.semMeta': true,
        'ponte.valores.plano': 400,
        'ponte.valores.equipe': 0,
        'ponte.valores.rendimento': 0,
        'ponte.valores.real': 400,
        'pares.produtividade.real': 100,
        'pares.produtividade.meta': null,
      },
    },
    {
      nome: 'referência: 15 dias elegíveis sem produção, parado e sem variação',
      series: referencia('2026-12-01', ATE_9.slice(0, 4)),
      servico: 's1',
      periodo: { de: '2026-11-17', ate: '2026-12-01' },
      espera: {
        'atraso.situacao': 'parado',
        'atraso.iniciado': true,
        'atraso.media.valor': 0,
        'atraso.media.dias': 15,
        'atraso.variacaoDias': null,
        'atraso.anterior.situacao': 'projetado',
        'ponte.valores.plano': 0,
      },
    },
    {
      nome: 'referência: começou antes do previsto, a projeção anda pelos dias úteis até o início',
      series: referencia('2026-10-30', [['2026-10-30', 300, 1]]),
      servico: 's1',
      periodo: { de: '2026-10-30', ate: '2026-10-30' },
      espera: {
        'atraso.media.valor': 300,
        'atraso.media.dias': 1,
        'atraso.situacao': 'projetado',
        'atraso.fimProjetado': '2026-11-06',
        'atraso.atrasoDias': -10,
        'ponte.valores.dia_a_mais': 200,
        'ponte.valores.rendimento': 100,
      },
    },
    {
      nome: 'referência: hoje sem lançamento sai do período',
      series: referencia('2026-11-04', [['2026-11-03', 200, 1]]),
      servico: 's1',
      periodo: { de: '2026-11-03', ate: '2026-11-04' },
      espera: {
        'periodo.ate': '2026-11-03',
        'pares.periodo.previsto': 200,
        'pares.periodo.real': 200,
        'pares.acumulado.previsto': 200,
        'ponte.valores.dia_parado': 0,
        'atraso.media.dias': 1,
      },
    },
  ]
}

// ── séries sorteadas (para conferir que a ponte e o rendimento sempre fecham) ───────────────────────────────────

export interface Sorteio {
  series: SeriesObra
  periodo: Periodo
  linhas: LinhaDetalhe[]
}

export function sorteio(semente: number): Sorteio {
  let s = semente
  const sorte = (): number => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
  const inteiro = (max: number): number => Math.floor(sorte() * max)
  const inicio = numDia('2026-08-03') + inteiro(40)
  const meta = sorte() < 0.2 ? null : 100 + inteiro(900)
  const plano: Ponto[] = []
  const real: Ponto[] = []
  const linhas: LinhaDetalhe[] = []
  let total = 0
  const dias = 20 + inteiro(80)
  for (let k = inicio; k < inicio + dias; k++) {
    if (sorte() < 0.25) continue
    const eq = 1 + inteiro(3)
    const q = Math.round((meta ?? 500) * eq * (0.5 + sorte()) * 100) / 100
    plano.push([diaNum(k), q, eq])
    total += q
  }
  const hoje = inicio + inteiro(dias + 30)
  for (let k = inicio - 5; k <= hoje; k++) {
    if (sorte() < 0.35) continue
    const n = 1 + inteiro(3)
    let soma = 0
    for (let e = 0; e < n; e++) {
      const q = Math.round((meta ?? 500) * (0.3 + sorte()) * 100) / 100
      const equipe = e === 0 && sorte() < 0.2 ? null : `T${e}`
      const encarregados = sorte() < 0.3 ? ['E1', 'E2'] : [`E${1 + inteiro(3)}`]
      for (const [i, enc] of encarregados.entries()) {
        const parte =
          encarregados.length === 1
            ? q
            : i === 0
              ? Math.round(q * 0.6 * 100) / 100
              : q - Math.round(q * 0.6 * 100) / 100
        linhas.push({ d: diaNum(k), e: equipe, n: enc, q: parte })
      }
      soma += q
    }
    real.push([diaNum(k), soma, n])
  }
  const serie: SerieServico = {
    codigo: 'X',
    descricao: 'Sorteado',
    unidade: 'm³',
    total: plano.length ? total : null,
    meta,
    inicio: plano.length ? plano[0][0] : null,
    fim: plano.length ? plano[plano.length - 1][0] : null,
    plano,
    real,
  }
  const de = inicio + inteiro(dias)
  return {
    series: obra(diaNum(hoje), serie, null),
    periodo: { de: diaNum(de), ate: diaNum(de + inteiro(60)) },
    linhas,
  }
}
