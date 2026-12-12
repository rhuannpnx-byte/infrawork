/**
 * As contas do dashboard da conserva: semana medida sozinha (o que falta vai para a seguinte), tempo de atendimento,
 * espalhamento das demandas, deslocamento do dia, rendimento em dias de meta e visitas que poderiam ser juntadas.
 */
import { describe, expect, it } from 'vitest'
import {
  amplitudeKm,
  atendimentoFechado,
  criarFiltroEquipe,
  cumprimentoDoItem,
  diasDeEquipe,
  diasDeMeta,
  distanciaAoVizinho,
  filtroVazio,
  impactoDoDeslocamento,
  programacaoPorEquipe,
  resumoDasEquipes,
  segundaDaData,
  semanasProgramacao,
  servicoDasDemandas,
  tempoDeAtendimento,
  visitasJuntaveis,
  type DemandaPainel,
  type ItemProgPainel,
  type LancPainel
} from './calculo'

const item = (x: Partial<ItemProgPainel> = {}): ItemProgPainel => ({
  id: 'i',
  semana_inicio: '2026-11-30',
  frente_id: 'fm',
  equipe_id: 'e1',
  trecho_id: 'br',
  medida: 'extensao',
  extensao_programada_m: 1000,
  extensao_executada_m: 0,
  percentual_executado: 0,
  lancamentos: 0,
  absorvido_de: null,
  ...x
})

const lanc = (x: Partial<LancPainel> = {}): LancPainel => ({
  id: 'l',
  data: '2026-12-01',
  item_orcamentario_id: 's1',
  servico_nome: 'Roçada',
  unidade: 'm²',
  qtd: 100,
  equipe_id: 'e1',
  encarregado_id: null,
  frente_id: 'fm',
  contrato_id: null,
  trecho_id: 'br',
  posicao_inicio_m: 0,
  posicao_fim_m: 100,
  lado: 'LD',
  demanda_item_id: null,
  ...x
})

const dem = (x: Partial<DemandaPainel> = {}): DemandaPainel => ({
  id: 'd',
  tipo_id: 't',
  tipo_nome: 'TRO',
  numero: '1',
  ordem: 1,
  equipe_id: 'e1',
  frente_id: 'fm',
  trecho_id: 'br',
  posicao_inicio_m: 0,
  posicao_fim_m: null,
  recebida_em: '2026-12-01T10:00:00-03:00',
  prazo_efetivo: null,
  situacao: 'atendido',
  atendido_em: '2026-12-03T10:00:00-03:00',
  atendido_fora_do_prazo: false,
  ...x
})

describe('programação: cada semana medida sozinha', () => {
  it('extensão conta a fração feita (até 100%); contagem conta se teve lançamento', () => {
    expect(cumprimentoDoItem(item({ percentual_executado: 40 }))).toBe(0.4)
    // com o avanço do banco (quantidade lançada sobre a prevista), é ele que vale
    expect(cumprimentoDoItem(item({ percentual_executado: 40, avanco_percentual: 75 }))).toBe(0.75)
    expect(
      cumprimentoDoItem(item({ medida: 'contagem', lancamentos: 0, avanco_percentual: 100 }))
    ).toBe(1)
    expect(cumprimentoDoItem(item({ percentual_executado: 130 }))).toBe(1)
    expect(
      cumprimentoDoItem(item({ medida: 'contagem', extensao_programada_m: null, lancamentos: 2 }))
    ).toBe(1)
    expect(
      cumprimentoDoItem(item({ medida: 'contagem', extensao_programada_m: null, lancamentos: 0 }))
    ).toBe(0)
  })

  it('o que não foi feito numa semana e veio para a seguinte conta só na seguinte (sem saldo acumulado)', () => {
    const itens = [
      item({ id: 'a', semana_inicio: '2026-11-23', percentual_executado: 100 }),
      item({ id: 'b', semana_inicio: '2026-11-23', percentual_executado: 50 }),
      item({ id: 'b2', semana_inicio: '2026-11-30', percentual_executado: 100, absorvido_de: 'b' }),
      item({ id: 'c', semana_inicio: '2026-11-30', percentual_executado: 0 }),
      item({ id: 'd', semana_inicio: '2026-12-07', percentual_executado: 20 })
    ]
    const s = semanasProgramacao(itens, '2026-11-23', '2026-12-13', '2026-12-09')
    expect(
      s.map((x) => [x.inicio, x.momento, x.itens, x.cumpridos, x.atendimento, x.trazidos])
    ).toEqual([
      ['2026-11-23', 'fechada', 2, 1, 0.75, 0],
      ['2026-11-30', 'fechada', 2, 1, 0.5, 1],
      ['2026-12-07', 'em_andamento', 1, 0, 0.2, 0]
    ])
    expect(atendimentoFechado(s)).toEqual({ atendimento: 0.625, itens: 4, cumpridos: 2 })
  })

  it('por equipe, só as semanas fechadas', () => {
    const m = programacaoPorEquipe(
      [
        item({ id: 'a', equipe_id: 'e1', percentual_executado: 100 }),
        item({ id: 'b', equipe_id: 'e1', semana_inicio: '2026-12-07', percentual_executado: 0 }),
        item({ id: 'c', equipe_id: null })
      ],
      '2026-12-09'
    )
    expect([...m.entries()]).toEqual([
      ['e1', { itens: 1, cumpridos: 1, atendimento: 1, trazidos: 0 }]
    ])
  })

  it('a segunda-feira da semana', () => {
    expect(segundaDaData('2026-12-10')).toBe('2026-12-07')
    expect(segundaDaData('2026-12-07')).toBe('2026-12-07')
    expect(segundaDaData('2026-12-13')).toBe('2026-12-07')
  })
})

describe('filtro agrupado', () => {
  const equipes = [
    { id: 'e1', nome: 'Manual 01', frente_id: 'fm', encarregado_id: 'n1', contrato_id: 'c10' },
    { id: 'e2', nome: 'Manual 02', frente_id: 'fm', encarregado_id: 'n2', contrato_id: 'c11' }
  ]
  it('contrato, encarregado e tipo pelo cadastro da equipe; sem equipe, pelo que o registro diz', () => {
    const f = { ...filtroVazio('2026-12-01', '2026-12-31'), contratos: ['c11'] }
    const passa = criarFiltroEquipe(f, equipes)
    expect(passa({ equipe_id: 'e1' })).toBe(false)
    expect(passa({ equipe_id: 'e2' })).toBe(true)
    expect(passa({ equipe_id: null, contrato_id: 'c11' })).toBe(true)
    const g = criarFiltroEquipe({ ...f, contratos: [], encarregados: ['n1'] }, equipes)
    expect(g({ equipe_id: 'e1' })).toBe(true)
    expect(g({ equipe_id: 'e2' })).toBe(false)
  })
})

describe('demandas', () => {
  it('tempo médio e mediana por grupo, do mais lento ao mais rápido, com o que foi no prazo', () => {
    const r = tempoDeAtendimento(
      [
        dem({ id: '1', tipo_nome: 'TRO' }),
        dem({
          id: '2',
          tipo_nome: 'TRO',
          atendido_em: '2026-12-05T10:00:00-03:00',
          atendido_fora_do_prazo: true
        }),
        dem({ id: '3', tipo_id: 'r', tipo_nome: 'RTA', atendido_em: '2026-12-01T22:00:00-03:00' })
      ],
      (d) => ({ chave: d.tipo_id, rotulo: d.tipo_nome })
    )
    expect(r.map((x) => [x.rotulo, x.atendidas, x.media, x.mediana, x.noPrazo])).toEqual([
      ['TRO', 2, 3, 3, 1],
      ['RTA', 1, 0.5, 0.5, 1]
    ])
  })

  it('o serviço da demanda é o do primeiro lançamento que a atendeu', () => {
    const m = servicoDasDemandas([
      lanc({ data: '2026-12-03', demanda_item_id: 'd1', item_orcamentario_id: 's2' }),
      lanc({ data: '2026-12-02', demanda_item_id: 'd1', item_orcamentario_id: 's1' })
    ])
    expect(m.get('d1')).toBe('s1')
  })

  it('a distância até a demanda mais próxima, na mesma rodovia', () => {
    const r = distanciaAoVizinho([
      dem({ id: '1', posicao_inicio_m: 0 }),
      dem({ id: '2', posicao_inicio_m: 2000 }),
      dem({ id: '3', posicao_inicio_m: 10_000 }),
      dem({ id: '4', trecho_id: 'outra', posicao_inicio_m: 0 })
    ])
    // 1→2: 2 km; 2→1: 2 km; 3→2: 8 km; a sozinha na outra rodovia fica de fora
    expect(r).toEqual({ mediaKm: 4, medianaKm: 2, demandas: 3 })
  })
})

describe('deslocamento e rendimento', () => {
  it('a amplitude do dia soma por rodovia, sem depender da ordem', () => {
    expect(
      amplitudeKm([
        { trecho_id: 'br', posicao_inicio_m: 5000, posicao_fim_m: 5200 },
        { trecho_id: 'br', posicao_inicio_m: 1000, posicao_fim_m: 1500 },
        { trecho_id: 'go', posicao_inicio_m: 300, posicao_fim_m: 100 }
      ])
    ).toEqual({ km: 4.4, rodovias: 2 })
  })

  it('o rendimento é a produção em dias de meta: por lado, ou no total', () => {
    expect(diasDeMeta(lanc({ qtd: 480, lado: 'LD' }), { LD: 960, LE: 1248 })).toBe(0.5)
    expect(diasDeMeta(lanc({ qtd: 50, lado: null }), { total: 100 })).toBe(0.5)
    expect(diasDeMeta(lanc({ qtd: 50, lado: 'CC' }), { LD: 960 })).toBeNull()
    expect(diasDeMeta(lanc(), null)).toBeNull()
  })

  it('o dia da equipe junta os lados em dias de meta e os pontos em km; o impacto agrupa pela distância', () => {
    const metas = new Map([['s1', { LD: 1000, LE: 1000 }]])
    const dias = diasDeEquipe(
      [
        lanc({ id: '1', qtd: 500, lado: 'LD', posicao_inicio_m: 0, posicao_fim_m: 500 }),
        lanc({
          id: '2',
          qtd: 500,
          lado: 'LE',
          posicao_inicio_m: 30_000,
          posicao_fim_m: 30_500,
          demanda_item_id: 'd'
        }),
        lanc({
          id: '3',
          data: '2026-12-02',
          qtd: 1000,
          lado: 'LD',
          posicao_inicio_m: 0,
          posicao_fim_m: 1000
        })
      ],
      metas
    )
    expect(dias.map((d) => [d.data, d.km, d.rendimento, d.demandas])).toEqual([
      ['2026-12-01', 30.5, 1, 1],
      ['2026-12-02', 1, 1, 0]
    ])
    const imp = impactoDoDeslocamento(dias)
    expect(imp.map((f) => [f.rotulo, f.dias, f.rendimento])).toEqual([
      ['Até 5 km', 1, 1],
      ['5 a 20 km', 0, null],
      ['20 a 50 km', 1, 1],
      ['Mais de 50 km', 0, null]
    ])
  })
})

describe('visitas que poderiam ser juntadas', () => {
  it('outro serviço no mesmo km em outra data, dentro da janela; o mesmo serviço (o ciclo) não conta', () => {
    const r = visitasJuntaveis(
      [
        lanc({
          id: '1',
          data: '2026-12-01',
          item_orcamentario_id: 's1',
          servico_nome: 'Roçada',
          posicao_inicio_m: 100,
          posicao_fim_m: 300
        }),
        lanc({
          id: '2',
          data: '2026-12-08',
          item_orcamentario_id: 's2',
          servico_nome: 'Capina',
          posicao_inicio_m: 500,
          posicao_fim_m: 600,
          equipe_id: 'e2'
        }),
        lanc({
          id: '3',
          data: '2026-12-09',
          item_orcamentario_id: 's1',
          servico_nome: 'Roçada',
          posicao_inicio_m: 200,
          posicao_fim_m: 300
        }),
        lanc({
          id: '4',
          data: '2026-12-30',
          item_orcamentario_id: 's3',
          servico_nome: 'Limpeza',
          posicao_inicio_m: 200,
          posicao_fim_m: 300
        }),
        lanc({
          id: '5',
          data: '2026-12-01',
          item_orcamentario_id: 's2',
          servico_nome: 'Capina',
          posicao_inicio_m: 5200,
          posicao_fim_m: 5300
        })
      ],
      15
    )
    // faixa 0–1 km: 01/12 (roçada), 08/12 (capina: juntável com 01/12), 09/12 (roçada: juntável com 08/12),
    // 30/12 (limpeza: fora da janela de 15 dias); faixa 5–6 km: uma visita só
    expect(r.visitas).toBe(5)
    expect(r.juntaveis).toBe(2)
    expect(r.locais[0]!.juntaveis.map((j) => [j.data, j.antes.data])).toEqual([
      ['2026-12-08', '2026-12-01'],
      ['2026-12-09', '2026-12-08']
    ])
  })
})

describe('equipes', () => {
  it('o resumo junta produção por serviço, dias, rendimento, km, demandas, programação e onde trabalhou', () => {
    const ls = [
      lanc({ id: '1', qtd: 500, posicao_inicio_m: 0, posicao_fim_m: 500 }),
      lanc({ id: '2', data: '2026-12-02', qtd: 300, posicao_inicio_m: 4000, posicao_fim_m: 4500 })
    ]
    const dias = diasDeEquipe(ls, new Map([['s1', { LD: 1000 }]]))
    const r = resumoDasEquipes(
      ls,
      dias,
      [dem({ id: 'x' })],
      new Map([['e1', { itens: 2, cumpridos: 1, atendimento: 0.75 }]])
    )
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({
      equipe_id: 'e1',
      diasTrabalhados: 2,
      lancamentos: 2,
      producao: [{ servico: 'Roçada', unidade: 'm²', qtd: 800 }],
      rendimento: 0.4,
      kmPorDia: 0.5,
      demandasAtendidas: 1,
      tempoMedioDias: 2,
      noPrazo: 1,
      programacao: { itens: 2, cumpridos: 1, atendimento: 0.75 },
      onde: [{ trecho_id: 'br', de: 0, ate: 4500, lancamentos: 2 }]
    })
  })
})
