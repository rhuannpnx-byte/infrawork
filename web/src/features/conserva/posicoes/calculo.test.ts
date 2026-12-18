import { describe, expect, it } from 'vitest'
import {
  atalhosPosicoes,
  avancarLinhaDoTempo,
  avancoDoTrecho,
  dataHoraDoInstante,
  diasDoPeriodo,
  estadoDaDemanda,
  filtrarPosicoes,
  filtroPosicoesVazio,
  haQuanto,
  horaDoRegistro,
  indiceAte,
  inicioDaLinhaDoTempo,
  instantesDosEventos,
  kmTexto,
  opcoesDoFiltro,
  posicaoEm,
  proximoMovimento,
  resumoDoInstante,
  rotuloCurto,
  semanaDoTrecho,
  trechoVigenteEm,
  trilhaAte,
  unirIntervalos,
  type Aparelho,
  type DemandaMapa,
  type MapaPosicoes,
  type Ponto,
  type TrechoMapa
} from './calculo'

const pontos: Ponto[] = [
  [1000, -16, -49],
  [1060, -16.001, -49.001],
  [1120, -16.002, -49.002],
  // uma hora sem posição (app fechado)
  [4720, -16.01, -49.01]
]

const aparelho = (o: Partial<Aparelho> = {}): Aparelho => ({
  id: 'u1:a1',
  tipo: 'equipe',
  equipe_id: 'e1',
  encarregado_id: 'enc1',
  nome: 'ROÇADA MANUAL 01',
  ultima: [4720, -16.01, -49.01, 8],
  pontos,
  ...o
})

const demanda = (o: Partial<DemandaMapa> = {}): DemandaMapa => ({
  id: 'd1',
  numero: '2532',
  tipo: 'TRO',
  ordem: 1,
  titulo: 'ÁRVORE — PODAR',
  servico: 'Poda de árvores',
  unidade: 'un',
  equipe_id: 'e1',
  equipe: 'ROÇADA MANUAL 01',
  encarregado_id: 'enc1',
  trecho_id: 't1',
  trecho: 'BR-060',
  pi: 1000,
  pf: null,
  km_ini: 249.7,
  km_fim: null,
  lados: 'Sul',
  recebida: 1000,
  prazo: 3000,
  atendido: 5000,
  lancamentos: [[4000, 2]],
  ...o
})

const SEG = '2026-12-07'
const [SEG_INI] = semanaDoTrecho({ semana: SEG })

const trecho = (o: Partial<TrechoMapa> = {}): TrechoMapa => ({
  id: 'p1',
  semana: SEG,
  servico: 'Roçada manual',
  unidade: 'ha',
  equipe_id: 'e1',
  executor: 'ROÇADA MANUAL 01',
  encarregado_id: 'enc1',
  trecho_id: 't1',
  trecho: 'BR-060',
  pi: 1000,
  pf: 3000,
  km_ini: 1,
  km_fim: 3,
  lados: 'Sul / Norte',
  n_lados: 2,
  medida: 'extensao',
  previsto: 4,
  concluido: null,
  demanda_item_id: null,
  lancamentos: [
    [SEG_INI + 100, 1, 1000, 1500, 'LD'],
    [SEG_INI + 200, 1, 1400, 2000, 'LD'],
    [SEG_INI + 300, 2, 2500, 3200, 'LE']
  ],
  ...o
})

const mapa = (o: Partial<MapaPosicoes> = {}): MapaPosicoes => ({
  de: 0,
  ate: 10_000,
  agora: 10_000,
  passo_s: 0,
  aparelhos: [aparelho()],
  demandas: [demanda()],
  programacao: [],
  ...o
})

describe('posição do aparelho no instante', () => {
  it('acha o último ponto até o instante', () => {
    expect(indiceAte(pontos, 999)).toBe(-1)
    expect(indiceAte(pontos, 1000)).toBe(0)
    expect(indiceAte(pontos, 1119)).toBe(1)
    expect(indiceAte(pontos, 99_999)).toBe(3)
    expect(indiceAte([], 5)).toBe(-1)
  })

  it('antes do primeiro ponto o aparelho ainda não apareceu', () => {
    expect(posicaoEm(pontos, 500)).toBeNull()
  })

  it('entre dois pontos próximos a posição é interpolada', () => {
    const p = posicaoEm(pontos, 1030)!
    expect(p.lat).toBeCloseTo(-16.0005, 6)
    expect(p.lng).toBeCloseTo(-49.0005, 6)
    expect(p.em).toBe(1000)
    expect(p.idade).toBe(30)
  })

  it('num buraco maior que 5 minutos o aparelho fica onde estava, e a idade cresce', () => {
    const p = posicaoEm(pontos, 3000)!
    expect([p.lat, p.lng]).toEqual([-16.002, -49.002])
    expect(p.idade).toBe(1880)
  })

  it('a trilha vai do começo até onde o aparelho estava', () => {
    expect(trilhaAte(pontos, 500)).toEqual([])
    const t = trilhaAte(pontos, 1090)
    expect(t).toHaveLength(3)
    expect(t[0]).toEqual([-16, -49])
    expect(t[2]![0]).toBeCloseTo(-16.0015, 6)
    // só o trecho recente
    expect(trilhaAte(pontos, 1120, 1050)).toEqual([
      [-16.001, -49.001],
      [-16.002, -49.002]
    ])
  })
})

describe('estado da demanda no instante', () => {
  it('passa por recebida, vencida, em atendimento e atendida', () => {
    const d = demanda()
    expect(estadoDaDemanda(d, 999)).toBe('futura')
    expect(estadoDaDemanda(d, 1000)).toBe('aberta')
    expect(estadoDaDemanda(d, 3500)).toBe('vencida')
    expect(estadoDaDemanda(d, 4000)).toBe('em_atendimento')
    expect(estadoDaDemanda(d, 5000)).toBe('atendida')
  })

  it('sem prazo e sem atendimento continua aberta', () => {
    expect(estadoDaDemanda(demanda({ prazo: null, atendido: null, lancamentos: [] }), 9e9)).toBe(
      'aberta'
    )
  })
})

describe('avanço do trecho programado no instante', () => {
  it('une os intervalos que se sobrepõem', () => {
    expect(
      unirIntervalos([
        [5, 8],
        [0, 2],
        [1, 3],
        [8, 9],
        [4, 4]
      ])
    ).toEqual([
      [0, 3],
      [5, 9]
    ])
  })

  it('a semana vai da segunda 00:00 ao domingo 24:00, no horário de Brasília', () => {
    const [a, b] = semanaDoTrecho({ semana: SEG })
    expect(new Date(a * 1000).toISOString()).toBe('2026-12-07T03:00:00.000Z')
    expect(b - a).toBe(7 * 86_400)
    expect(trechoVigenteEm({ semana: SEG }, a)).toBe(true)
    expect(trechoVigenteEm({ semana: SEG }, b)).toBe(false)
    expect(trechoVigenteEm({ semana: SEG }, a - 1)).toBe(false)
  })

  it('soma a quantidade lançada até o instante sobre a prevista e pinta o que foi feito', () => {
    const p = trecho()
    expect(avancoDoTrecho(p, SEG_INI).percentual).toBe(0)
    const meio = avancoDoTrecho(p, SEG_INI + 250)
    expect(meio.executado).toBe(2)
    expect(meio.percentual).toBe(50)
    expect(meio.segmentos).toEqual([[1000, 2000]])
    expect(meio.concluido).toBe(false)
    const fim = avancoDoTrecho(p, SEG_INI + 300)
    expect(fim.percentual).toBe(100)
    expect(fim.concluido).toBe(true)
    // o que passa do trecho é cortado
    expect(fim.segmentos).toEqual([
      [1000, 2000],
      [2500, 3000]
    ])
    expect(fim.lancamentos).toBe(3)
  })

  it('concluído pela equipe vale 100% a partir da hora em que concluiu', () => {
    const p = trecho({ concluido: SEG_INI + 150 })
    expect(avancoDoTrecho(p, SEG_INI + 120).percentual).toBe(25)
    expect(avancoDoTrecho(p, SEG_INI + 150).percentual).toBe(100)
  })

  it('sem quantidade prevista, vale a extensão coberta; sem extensão, "teve lançamento"', () => {
    const ext = trecho({ previsto: null })
    expect(avancoDoTrecho(ext, SEG_INI + 250).percentual).toBe(50)
    const ponto = trecho({
      previsto: null,
      medida: 'contagem',
      pf: null,
      lancamentos: [[SEG_INI + 10, 3, null, null, null]]
    })
    expect(avancoDoTrecho(ponto, SEG_INI).percentual).toBe(0)
    expect(avancoDoTrecho(ponto, SEG_INI + 10).percentual).toBe(100)
  })
})

describe('filtro', () => {
  const d = mapa({
    aparelhos: [
      aparelho(),
      aparelho({
        id: 'u2:a1',
        tipo: 'encarregado',
        equipe_id: null,
        encarregado_id: 'enc2',
        nome: 'José Lima'
      })
    ],
    demandas: [
      demanda(),
      demanda({
        id: 'd2',
        equipe_id: 'e2',
        equipe: 'CIVIL 01',
        encarregado_id: 'enc2',
        servico: 'Meio-fio',
        tipo: 'CCO',
        trecho_id: 't2',
        trecho: 'GO-020'
      })
    ],
    programacao: [
      trecho(),
      trecho({
        id: 'p2',
        equipe_id: 'e2',
        executor: 'CIVIL 01',
        encarregado_id: 'enc2',
        servico: 'Meio-fio'
      })
    ]
  })

  it('sem filtro sobra tudo', () => {
    const r = filtrarPosicoes(d, filtroPosicoesVazio())
    expect([r.aparelhos.length, r.demandas.length, r.programacao.length]).toEqual([2, 2, 2])
  })

  it('por equipe: o aparelho do encarregado sai, e sobram a demanda e o trecho da equipe', () => {
    const r = filtrarPosicoes(d, { ...filtroPosicoesVazio(), equipes: ['e1'] })
    expect(r.aparelhos.map((a) => a.id)).toEqual(['u1:a1'])
    expect(r.demandas.map((x) => x.id)).toEqual(['d1'])
    expect(r.programacao.map((x) => x.id)).toEqual(['p1'])
  })

  it('por encarregado: as equipes dele e o aparelho dele', () => {
    const r = filtrarPosicoes(d, { ...filtroPosicoesVazio(), encarregados: ['enc2'] })
    expect(r.aparelhos.map((a) => a.id)).toEqual(['u2:a1'])
    expect(r.demandas.map((x) => x.id)).toEqual(['d2'])
  })

  it('serviço e rodovia não escondem aparelho; tipo de demanda esconde a programação', () => {
    const r = filtrarPosicoes(d, {
      ...filtroPosicoesVazio(),
      servicos: ['Meio-fio'],
      tiposDemanda: ['CCO'],
      locais: ['t2']
    })
    expect(r.aparelhos).toHaveLength(2)
    expect(r.demandas.map((x) => x.id)).toEqual(['d2'])
    expect(r.programacao).toEqual([])
  })

  it('as opções saem dos dados do período, em ordem', () => {
    const o = opcoesDoFiltro(d)
    expect(o.equipes.map((x) => x.rotulo)).toEqual(['CIVIL 01', 'ROÇADA MANUAL 01'])
    expect(o.servicos.map((x) => x.valor)).toEqual(['Meio-fio', 'Poda de árvores', 'Roçada manual'])
    expect(o.tiposDemanda.map((x) => x.valor)).toEqual(['CCO', 'TRO'])
    expect(o.locais.map((x) => x.rotulo)).toEqual(['BR-060', 'GO-020'])
  })
})

describe('linha do tempo', () => {
  const d = mapa()
  const eventos = instantesDosEventos(d)

  it('os eventos são a chegada, os lançamentos e o atendimento, dentro do período', () => {
    expect(eventos).toEqual([1000, 4000, 5000])
    expect(instantesDosEventos(mapa({ de: 2000, ate: 4500 }))).toEqual([4000])
  })

  it('o próximo movimento é o primeiro ponto ou evento depois do instante', () => {
    expect(proximoMovimento(d, eventos, 0)).toBe(1000)
    expect(proximoMovimento(d, eventos, 1000)).toBe(1060)
    expect(proximoMovimento(d, eventos, 1120)).toBe(4000)
    expect(proximoMovimento(d, eventos, 5000)).toBeNull()
  })

  it('anda o passo enquanto há movimento por perto', () => {
    expect(avancarLinhaDoTempo(d, eventos, 1000, 30)).toBe(1030)
  })

  it('pula o tempo parado para um minuto antes do próximo movimento', () => {
    expect(avancarLinhaDoTempo(d, eventos, 1120, 30)).toBe(3940)
  })

  it('para no fim do período', () => {
    expect(avancarLinhaDoTempo(d, eventos, 9990, 30)).toBe(10_000)
    expect(avancarLinhaDoTempo(d, eventos, 10_000, 30)).toBe(10_000)
  })
})

describe('resumo do instante', () => {
  it('conta aparelhos com sinal, demandas por estado e o avanço dos trechos da semana', () => {
    const d = mapa({
      de: SEG_INI,
      ate: SEG_INI + 86_400,
      aparelhos: [
        aparelho({ pontos: [[SEG_INI + 10, -16, -49]] }),
        aparelho({ id: 'u3:a1', pontos: [] })
      ],
      demandas: [
        demanda({ recebida: SEG_INI, prazo: null, atendido: null, lancamentos: [] }),
        demanda({
          id: 'd2',
          recebida: SEG_INI,
          prazo: SEG_INI + 50,
          atendido: null,
          lancamentos: []
        }),
        demanda({ id: 'd3', recebida: SEG_INI + 9000, atendido: null, lancamentos: [] })
      ],
      programacao: [trecho(), trecho({ id: 'p2', semana: '2026-11-30' })]
    })
    const r = resumoDoInstante(d, SEG_INI + 250)
    expect(r.aparelhos).toBe(1)
    expect(r.comSinal).toBe(1)
    expect(r.demandas).toEqual({ aberta: 1, vencida: 1, em_atendimento: 0, atendida: 0 })
    expect(r.trechos).toBe(1)
    expect(r.trechosConcluidos).toBe(0)
    expect(r.avancoMedio).toBe(50)
    // dez minutos depois o aparelho está sem sinal
    expect(resumoDoInstante(d, SEG_INI + 700).comSinal).toBe(0)
    expect(resumoDoInstante(mapa({ programacao: [] }), 5000).avancoMedio).toBeNull()
  })
})

describe('textos', () => {
  it('há quanto tempo', () => {
    expect(haQuanto(20)).toBe('agora')
    expect(haQuanto(180)).toBe('há 3 min')
    expect(haQuanto(7200)).toBe('há 2 h')
    expect(haQuanto(86_400)).toBe('há 1 dia')
    expect(haQuanto(4 * 86_400)).toBe('há 4 dias')
  })

  it('hora do registro no marcador', () => {
    // 18/12/2026 14:35 no horário da obra (UTC-3)
    const t = Date.UTC(2026, 11, 18, 17, 35) / 1000
    expect(horaDoRegistro(t, t + 600)).toBe('14:35')
    // no dia seguinte, o marcador diz de que dia é a posição
    expect(horaDoRegistro(t, t + 20 * 3600)).toBe('18/12 14:35')
    // um mês depois, no mesmo dia do mês: também com a data
    expect(horaDoRegistro(t, t + 31 * 86_400)).toBe('18/12 14:35')
  })

  it('rótulo curto do marcador', () => {
    expect(rotuloCurto('ROÇADA MANUAL 01')).toBe('RM 01')
    expect(rotuloCurto('CAPINA QUIMICA 02')).toBe('CQ 02')
    expect(rotuloCurto('José de Lima')).toBe('JL')
    expect(rotuloCurto('Civil')).toBe('C')
  })

  it('km do item', () => {
    expect(kmTexto(249.7, null)).toBe('km 249,7')
    expect(kmTexto(393.6, 385)).toBe('km 393,6 → 385')
    expect(kmTexto(null, null)).toBe('')
  })

  it('o instante no horário da obra', () => {
    // 09/12/2026 17:35 UTC = 14:35 em Brasília, uma quarta-feira
    expect(dataHoraDoInstante(Date.UTC(2026, 11, 9, 17, 35) / 1000)).toBe('qua 09/12 · 14:35')
    // meia-noite e meia em Brasília ainda é o dia certo
    expect(dataHoraDoInstante(Date.UTC(2026, 11, 10, 3, 30) / 1000)).toBe('qui 10/12 · 00:30')
  })
})

describe('período', () => {
  it('dias do período, contando as pontas', () => {
    expect(diasDoPeriodo('2026-12-09', '2026-12-09')).toBe(1)
    expect(diasDoPeriodo('2026-12-01', '2026-12-31')).toBe(31)
    expect(diasDoPeriodo('2026-11-30', '2027-01-01')).toBe(33)
  })

  it('atalhos: hoje, ontem, a semana desde segunda e os últimos 7 dias', () => {
    // 09/12/2026 é quarta-feira
    expect(atalhosPosicoes('2026-12-09')).toEqual([
      { rotulo: 'Hoje', de: '2026-12-09', ate: '2026-12-09' },
      { rotulo: 'Ontem', de: '2026-12-08', ate: '2026-12-08' },
      { rotulo: 'Esta semana', de: '2026-12-07', ate: '2026-12-09' },
      { rotulo: 'Últimos 7 dias', de: '2026-12-03', ate: '2026-12-09' }
    ])
    // no domingo a semana começou seis dias antes; na segunda, no próprio dia
    expect(atalhosPosicoes('2026-12-13')[2]).toEqual({
      rotulo: 'Esta semana',
      de: '2026-12-07',
      ate: '2026-12-13'
    })
    expect(atalhosPosicoes('2026-12-07')[2]).toEqual({
      rotulo: 'Esta semana',
      de: '2026-12-07',
      ate: '2026-12-07'
    })
  })

  it('a reprodução começa um minuto antes do primeiro movimento', () => {
    const d = mapa({ de: 0, ate: 10_000, aparelhos: [aparelho()], demandas: [], programacao: [] })
    expect(inicioDaLinhaDoTempo(d, [])).toBe(940)
    // o evento vem antes do primeiro ponto
    expect(inicioDaLinhaDoTempo(d, [500])).toBe(440)
    // movimento logo no começo não volta antes do período
    expect(
      inicioDaLinhaDoTempo(
        mapa({ de: 990, ate: 10_000, aparelhos: [aparelho()], demandas: [], programacao: [] }),
        []
      )
    ).toBe(990)
    // sem movimento, o começo do período
    expect(
      inicioDaLinhaDoTempo(
        mapa({ de: 0, ate: 10_000, aparelhos: [], demandas: [], programacao: [] }),
        []
      )
    ).toBe(0)
  })
})
