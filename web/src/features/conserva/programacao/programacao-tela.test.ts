/**
 * Regras da tela da programação semanal: a semana (segunda a domingo, a que a tela abre, "hoje"), o executado do
 * item pelos lançamentos (a regra da view), o formulário do item (conferência e o que vai ao banco), a demanda que
 * preenche o item, as demandas da semana, as sugestões e a reordenação.
 */
import { describe, expect, it } from 'vitest'
import type { DemandaItemVista } from '@/types/demandas'
import type { ProgramacaoSugestao } from '@/types/programacao'
import {
  execucaoDoItem,
  km,
  lancamentoNoItem,
  lancamentosDoItem,
  type ItemParaExecucao
} from './execucao'
import {
  demandasDaSemana,
  entradaDaDemanda,
  entradaDaSugestao,
  entradaDoItem,
  errosDoItem,
  explicarMotivo,
  formComDemanda,
  formComEquipe,
  formVazio,
  marcadasDeInicio,
  opcoesInterdicao,
  reordenar,
  type Cadastro
} from './itens'
import {
  diaDaSemana,
  momentoDaSemana,
  programadoHoje,
  rotuloSemana,
  segundaDe,
  semanaPadrao,
  semanaPassada
} from './semana'

describe('semana', () => {
  it('segunda a domingo e o dia da semana ISO', () => {
    expect(diaDaSemana('2026-11-30')).toBe(1)
    expect(diaDaSemana('2026-12-06')).toBe(7)
    expect(segundaDe('2026-12-06')).toBe('2026-11-30')
    expect(segundaDe('2026-12-02')).toBe('2026-11-30')
    expect(segundaDe('2027-01-01')).toBe('2026-12-28')
    expect(rotuloSemana('2026-11-30')).toBe('30/11 a 06/12/2026')
    expect(rotuloSemana('2026-12-28')).toBe('28/12/2026 a 03/01/2027')
  })

  it('abre na semana atual de segunda a quarta e na próxima de quinta a domingo', () => {
    expect(semanaPadrao('2026-11-30')).toBe('2026-11-30') // segunda
    expect(semanaPadrao('2026-12-02')).toBe('2026-11-30') // quarta
    expect(semanaPadrao('2026-12-03')).toBe('2026-12-07') // quinta: a programação da seguinte vai ao cliente
    expect(semanaPadrao('2026-12-04')).toBe('2026-12-07') // sexta
    expect(semanaPadrao('2026-12-06')).toBe('2026-12-07') // domingo
    expect(semanaPassada('2026-12-02')).toBe('2026-11-23')
    expect(momentoDaSemana('2026-11-23', '2026-12-02')).toBe('passada')
    expect(momentoDaSemana('2026-11-30', '2026-12-02')).toBe('atual')
    expect(momentoDaSemana('2026-12-07', '2026-12-02')).toBe('futura')
  })

  it('selo "hoje": só na semana de hoje e no dia do item (vazio = a semana toda)', () => {
    expect(programadoHoje({ dias: [] }, '2026-11-30', '2026-12-02')).toBe(true)
    expect(programadoHoje({ dias: [3] }, '2026-11-30', '2026-12-02')).toBe(true)
    expect(programadoHoje({ dias: [1, 2] }, '2026-11-30', '2026-12-02')).toBe(false)
    expect(programadoHoje({ dias: [] }, '2026-12-07', '2026-12-02')).toBe(false)
  })
})

// ── Executado ──
const ITEM: ItemParaExecucao = {
  frente_id: 'f1',
  trecho_id: 't1',
  trecho_tipo: 'eixo',
  equipamento_id: 'eq1',
  equipe_id: 'q1',
  lados: ['LD', 'LE'],
  posicao_inicio_m: 2000,
  posicao_fim_m: 1000,
  medida: 'extensao',
  semana_inicio: '2026-11-30',
  semana_fim: '2026-12-06'
}
const lanc = (
  x: Partial<Parameters<typeof lancamentoNoItem>[1]> = {}
): Parameters<typeof lancamentoNoItem>[1] => ({
  id: 'p',
  data: '2026-12-01',
  frente_id: 'f1',
  trecho_id: 't1',
  equipamento_id: 'eq1',
  equipe_id: 'q1',
  lado: 'LD',
  posicao_inicio_m: 1200,
  posicao_fim_m: 1500,
  ...x
})

describe('executado do item (regra da view)', () => {
  it('mesma frente, local, semana, executor, lado e faixa dentro da do item', () => {
    expect(lancamentoNoItem(ITEM, lanc())).toBe(true)
    expect(lancamentoNoItem(ITEM, lanc({ frente_id: 'f2' }))).toBe(false)
    expect(lancamentoNoItem(ITEM, lanc({ trecho_id: 't2' }))).toBe(false)
    expect(lancamentoNoItem(ITEM, lanc({ data: '2026-11-29' }))).toBe(false)
    expect(lancamentoNoItem(ITEM, lanc({ data: '2026-12-06' }))).toBe(true) // domingo conta
    expect(lancamentoNoItem(ITEM, lanc({ equipamento_id: 'eq2' }))).toBe(false)
    expect(lancamentoNoItem(ITEM, lanc({ lado: 'CC' }))).toBe(false)
    expect(lancamentoNoItem(ITEM, lanc({ lado: null }))).toBe(true) // sem lado vale para todos
    // encostar na ponta não conta na extensão
    expect(lancamentoNoItem(ITEM, lanc({ posicao_inicio_m: 2000, posicao_fim_m: 2300 }))).toBe(
      false
    )
    expect(lancamentoNoItem(ITEM, lanc({ posicao_inicio_m: 1990, posicao_fim_m: 2300 }))).toBe(true)
    expect(lancamentoNoItem(ITEM, lanc({ posicao_inicio_m: null }))).toBe(false)
  })

  it('sem equipamento, a equipe; sem executor, a frente toda; ponto: tocar basta; área: qualquer posição', () => {
    const porEquipe = { ...ITEM, equipamento_id: null }
    expect(lancamentoNoItem(porEquipe, lanc({ equipamento_id: 'eq9' }))).toBe(true)
    expect(lancamentoNoItem(porEquipe, lanc({ equipe_id: 'q2' }))).toBe(false)
    const frenteToda = { ...ITEM, equipamento_id: null, equipe_id: null }
    expect(lancamentoNoItem(frenteToda, lanc({ equipamento_id: 'x', equipe_id: 'y' }))).toBe(true)
    const ponto = { ...ITEM, posicao_fim_m: null, medida: 'contagem' as const }
    expect(lancamentoNoItem(ponto, lanc({ posicao_inicio_m: 2000, posicao_fim_m: 2100 }))).toBe(
      true
    )
    expect(lancamentoNoItem(ponto, lanc({ posicao_inicio_m: 1500, posicao_fim_m: 1999 }))).toBe(
      false
    )
    const area = {
      ...ITEM,
      trecho_tipo: 'area' as const,
      posicao_inicio_m: null,
      posicao_fim_m: null,
      lados: []
    }
    expect(lancamentoNoItem(area, lanc({ posicao_inicio_m: null, lado: 'CC' }))).toBe(true)
  })

  it('a lista na ordem da data e o texto da coluna', () => {
    const l = lancamentosDoItem(ITEM, [
      lanc({ id: 'b', data: '2026-12-02' }),
      lanc({ id: 'a', data: '2026-12-01' }),
      lanc({ id: 'c', frente_id: 'f9' })
    ])
    expect(l.map((x) => x.id)).toEqual(['a', 'b'])
    expect(km(700)).toBe('0,7')
    expect(km(12_345)).toBe('12,3')
    expect(
      execucaoDoItem({
        medida: 'extensao',
        extensao_programada_m: 1400,
        extensao_executada_m: 700,
        percentual_executado: 50,
        lancamentos: 1
      })
    ).toEqual({ fracao: 0.5, texto: '0,7 de 1,4 km', percentual: '50%', tom: 'accent' })
    expect(
      execucaoDoItem({
        medida: 'contagem',
        extensao_programada_m: null,
        extensao_executada_m: null,
        percentual_executado: null,
        lancamentos: 3
      }).texto
    ).toBe('3 lançamentos')
  })
})

// ── Formulário ──
const CAD: Cadastro = {
  frentes: [
    { id: 'fm', nome: 'Roçada mecanizada', executor: 'equipamento', ativa: true },
    { id: 'fq', nome: 'Roçada manual', executor: 'equipe', ativa: true }
  ],
  equipamentos: [{ id: 'tp1', apelido: 'TP 01', equipe_id: 'mec1', ativo: true }],
  equipes: [
    { id: 'mec1', nome: 'Mec 01' },
    { id: 'man1', nome: 'Manual 01' }
  ],
  locais: [
    {
      id: 'br060',
      nome: 'BR-060',
      tipo: 'eixo',
      comprimento_m: 230_000,
      unidade_espaco_padrao: 'km',
      marcador_valor_inicial: 164,
      geometry_sentido: 'natural',
      lado_rotulos: { LD: 'Sul', CC: 'Canteiro C.', LE: 'Norte' }
    },
    {
      id: 'patio',
      nome: 'Pátio',
      tipo: 'area',
      comprimento_m: null,
      unidade_espaco_padrao: 'km',
      lado_rotulos: null
    }
  ]
}

describe('formulário do item', () => {
  it('confere frente, executor coerente, local, lados e km dentro do local', () => {
    expect(Object.keys(errosDoItem(formVazio(), CAD)).sort()).toEqual(['frente_id', 'trecho_id'])
    const base = formVazio({ frente_id: 'fm', trecho_id: 'br060', km_ini: '393,6', km_fim: '385' })
    expect(errosDoItem(base, CAD).lados).toBe('Escolha ao menos um lado (Sul, Canteiro C., Norte).')
    const ok = { ...base, lados: ['LD' as const] }
    expect(errosDoItem(ok, CAD)).toEqual({})
    expect(errosDoItem({ ...ok, executor_id: 'man1' }, CAD).executor_id).toMatch(/equipamento/)
    expect(errosDoItem({ ...ok, km_ini: '' }, CAD).km_ini).toBe('Informe o km inicial.')
    expect(errosDoItem({ ...ok, km_fim: '400' }, CAD).km_fim).toBe(
      'Fora do local BR-060 (km 164 a 394).'
    )
    // área: sem km e sem lados
    expect(errosDoItem(formVazio({ frente_id: 'fq', trecho_id: 'patio' }), CAD)).toEqual({})
    expect(
      errosDoItem(formVazio({ frente_id: 'fq', trecho_id: 'patio', lados: ['LD'] }), CAD).lados
    ).toMatch(/não tem o lado/)
  })

  it('item novo: tudo; equipamento sem a equipe (o banco põe a dele); km na ordem do trabalho', () => {
    const f = formVazio({
      frente_id: 'fm',
      executor_id: 'tp1',
      trecho_id: 'br060',
      lados: ['LE', 'LD'],
      km_ini: '393,6',
      km_fim: '385',
      dias: [3, 1, 2],
      interdicao: ' Acostamento ',
      obs: 'TP. ROC. ARTICULADA'
    })
    expect(entradaDoItem(f, CAD)).toEqual({
      frente_id: 'fm',
      trecho_id: 'br060',
      equipamento_id: 'tp1',
      km_inicial: 393.6,
      km_final: 385,
      lados: ['LD', 'LE'],
      dias: [1, 2, 3],
      area: 'Conservação',
      interdicao: 'Acostamento',
      obs: 'TP. ROC. ARTICULADA',
      demanda_item_id: null
    })
    // frente por equipe; a frente toda numa frente por equipamento
    expect(entradaDoItem({ ...f, frente_id: 'fq', executor_id: 'man1' }, CAD)).toMatchObject({
      equipamento_id: null,
      equipe_id: 'man1'
    })
    expect(entradaDoItem({ ...f, executor_id: '' }, CAD)).toMatchObject({
      equipamento_id: null,
      equipe_id: null
    })
    // local em área: sem posição
    expect(entradaDoItem(formVazio({ frente_id: 'fq', trecho_id: 'patio' }), CAD)).toMatchObject({
      posicao_inicio_m: null,
      posicao_fim_m: null,
      lados: []
    })
  })

  it('alteração: executor e posição só quando mudam', () => {
    const orig = formVazio({
      id: 'i1',
      frente_id: 'fm',
      executor_id: 'tp1',
      trecho_id: 'br060',
      lados: ['LD'],
      km_ini: '200,000',
      km_fim: '210,000'
    })
    const e = entradaDoItem({ ...orig, obs: 'nova' }, CAD, orig)
    expect(e.id).toBe('i1')
    expect('equipamento_id' in e || 'equipe_id' in e).toBe(false)
    expect('km_inicial' in e || 'posicao_inicio_m' in e).toBe(false)
    expect(e.obs).toBe('nova')
    const e2 = entradaDoItem({ ...orig, km_fim: '205' }, CAD, orig)
    expect(e2).toMatchObject({ km_inicial: 200, km_final: 205 })
    const e3 = entradaDoItem({ ...orig, executor_id: '' }, CAD, orig)
    expect(e3).toMatchObject({ equipamento_id: null, equipe_id: null })
  })
})

// ── Demandas ──
const dem = (x: Partial<DemandaItemVista> = {}): DemandaItemVista =>
  ({
    id: 'd1',
    demanda_id: 'dd',
    obra_id: 'o',
    ordem: 2,
    grupo: null,
    equipe_id: 'man1',
    frente_id: 'fq',
    trecho_id: 'br060',
    lado: 'LE',
    posicao_inicio_m: 23_800,
    posicao_fim_m: 23_900,
    local_texto: null,
    lado_texto: null,
    km_texto: '187,9 a 187,8',
    elemento: 'PLACA',
    acao: 'SUBSTITUIR',
    situacao: 'aberto',
    tipo_nome: 'TRO',
    numero: '23112026',
    prazo_efetivo: '2026-12-04T02:59:59+00:00',
    ...x
  }) as DemandaItemVista

describe('demandas na programação', () => {
  it('o item de demanda preenche local, km (na ordem do pedido), lado, frente e equipe', () => {
    const f = formComDemanda(formVazio(), dem(), CAD)
    expect(f).toMatchObject({
      demanda_item_id: 'd1',
      trecho_id: 'br060',
      km_ini: '187,9',
      km_fim: '187,8',
      lados: ['LE'],
      frente_id: 'fq',
      executor_id: 'man1'
    })
    // a frente já escolhida fica
    expect(formComDemanda(formVazio({ frente_id: 'fm' }), dem(), CAD).frente_id).toBe('fm')
  })

  it('pendentes com prazo até o fim da semana (vencidos também), sem os já programados', () => {
    const agora = Date.parse('2026-12-02T12:00:00Z')
    const lista = demandasDaSemana(
      [
        dem({ id: 'a', prazo_efetivo: '2026-12-07T02:59:59+00:00' }), // domingo 06/12 às 23:59 de Brasília
        dem({ id: 'b', prazo_efetivo: '2026-12-07T03:00:01+00:00' }), // segunda seguinte
        dem({ id: 'c', prazo_efetivo: '2026-11-20T12:00:00+00:00' }), // vencido
        dem({ id: 'd', situacao: 'atendido' }),
        dem({ id: 'e', prazo_efetivo: null }),
        dem({ id: 'f' }),
        dem({ id: 'g', trecho_id: null }),
        dem({ id: 'h', posicao_inicio_m: null })
      ],
      '2026-12-06',
      new Set(['f']),
      CAD.locais,
      agora
    )
    expect(lista.map((x) => x.item.id)).toEqual(['c', 'g', 'h', 'a'])
    expect(lista.find((x) => x.item.id === 'c')!.vencido).toBe(true)
    expect(lista.find((x) => x.item.id === 'g')!.bloqueio).toMatch(/Sem local/)
    expect(lista.find((x) => x.item.id === 'h')!.bloqueio).toMatch(/Sem km/)
    expect(lista.find((x) => x.item.id === 'a')!.bloqueio).toBeNull()
    expect(entradaDaDemanda(dem(), 'fq', CAD.locais)).toEqual({
      demanda_item_id: 'd1',
      frente_id: 'fq'
    })
    expect(entradaDaDemanda(dem({ lado: null }), 'fq', CAD.locais).lados).toEqual([
      'LD',
      'CC',
      'LE'
    ])
  })
})

// ── Sugestões, ordem e interdição ──
const sug = (x: Partial<ProgramacaoSugestao> = {}): ProgramacaoSugestao => ({
  frente_id: 'fm',
  frente_nome: 'Roçada mecanizada',
  frente_layout: 'area_lado',
  executor: 'equipamento',
  equipamento_id: 'tp1',
  equipamento_apelido: 'TP 01',
  equipe_id: 'mec1',
  equipe_nome: 'Mec 01',
  trecho_id: 'br060',
  trecho_nome: 'BR-060',
  lados: ['CC'],
  lados_texto: 'Canteiro C.',
  onde_parou: { data: '2026-11-25', posicao_m: 10_000, km: 174 },
  sentido: 'decrescente',
  sentido_origem: 'historico',
  dias_trabalhados: 5,
  media_diaria_m: 2740,
  proposta: {
    frente_id: 'fm',
    equipamento_id: 'tp1',
    equipe_id: 'mec1',
    trecho_id: 'br060',
    lados: ['CC'],
    posicao_inicio_m: 10_000,
    posicao_fim_m: 0,
    km_inicial: 174,
    km_final: 164,
    dias: [1, 2, 3, 4, 5],
    extensao_m: 10_000,
    limitado_pelo_fim: true
  },
  motivo: null,
  ja_programado: false,
  ...x
})

describe('sugestões, ordem e interdição', () => {
  it('a proposta vira item (a equipe vem do equipamento) e as já programadas não começam marcadas', () => {
    expect(entradaDaSugestao(sug())).toEqual({
      frente_id: 'fm',
      equipamento_id: 'tp1',
      trecho_id: 'br060',
      lados: ['CC'],
      posicao_inicio_m: 10_000,
      posicao_fim_m: 0,
      dias: [1, 2, 3, 4, 5]
    })
    expect(entradaDaSugestao(sug({ proposta: null, motivo: 'fim_do_local' }))).toBeNull()
    expect([
      ...marcadasDeInicio([sug(), sug({ ja_programado: true }), sug({ proposta: null })])
    ]).toEqual([0])
    const janela = { de: '2026-11-18', ate: '2026-12-01' }
    expect(explicarMotivo(sug({ motivo: 'sem_producao_recente' }), janela)).toMatch(
      /Sem produção de 18\/11 a 01\/12/
    )
    expect(explicarMotivo(sug({ motivo: 'fim_do_local', sentido: 'decrescente' }), janela)).toMatch(
      /início do local/
    )
  })

  it('reordena dentro da frente e devolve só as ordens que mudam', () => {
    const g = [
      { id: 'a', ordem: 1 },
      { id: 'b', ordem: 2 },
      { id: 'c', ordem: 3 }
    ]
    expect(reordenar(g, 2, 1)).toEqual([
      { id: 'c', ordem: 2 },
      { id: 'b', ordem: 3 }
    ])
    expect(reordenar(g, 0, -1)).toEqual([])
    // ordens repetidas (cópia) viram 1, 2, 3
    expect(
      reordenar(
        [
          { id: 'a', ordem: 5 },
          { id: 'b', ordem: 5 }
        ],
        1,
        0
      )
    ).toEqual([
      { id: 'b', ordem: 1 },
      { id: 'a', ordem: 2 }
    ])
    expect(opcoesInterdicao(['acostamento', 'Faixa da direita', null])).toEqual([
      'Sem interdição',
      'Acostamento',
      'Faixa',
      'Pista',
      'Faixa da direita'
    ])
  })
})

describe('organograma: o item pela equipe', () => {
  const ORG: Cadastro = {
    ...CAD,
    equipamentos: [
      { id: 'tp1', apelido: 'TP 01', equipe_id: 'mec1', ativo: true },
      { id: 'tp2', apelido: 'TP 02', equipe_id: 'mec2', ativo: true }
    ],
    equipes: [
      { id: 'mec1', nome: 'Roçada mecanizada 01', frente_id: 'fm' },
      { id: 'mec2', nome: 'Roçada mecanizada 02', frente_id: 'fm' },
      { id: 'man1', nome: 'Manual 01', frente_id: 'fq' }
    ]
  }
  const base = formVazio({ trecho_id: 'br060', lados: ['LD'], km_ini: '170', km_fim: '171' })

  it('a equipe traz o tipo; no tipo por equipamento, vazio é a equipe toda e vai a equipe', () => {
    const f = formComEquipe(base, 'mec1', ORG)
    expect(f).toMatchObject({ equipe_id: 'mec1', frente_id: 'fm', executor_id: '' })
    expect(errosDoItem(f, ORG)).toEqual({})
    expect(entradaDoItem(f, ORG)).toMatchObject({
      frente_id: 'fm',
      equipamento_id: null,
      equipe_id: 'mec1'
    })
  })

  it('o equipamento escolhido vai e fica só se for da equipe nova', () => {
    const f = { ...formComEquipe(base, 'mec1', ORG), executor_id: 'tp1' }
    expect(entradaDoItem(f, ORG)).toMatchObject({ equipamento_id: 'tp1' })
    expect(formComEquipe(f, 'mec2', ORG).executor_id).toBe('')
  })

  it('no tipo por equipe a equipe é o executor; sem equipe, o erro é pedir a equipe', () => {
    const f = formComEquipe(base, 'man1', ORG)
    expect(f).toMatchObject({ frente_id: 'fq', executor_id: 'man1' })
    expect(entradaDoItem(f, ORG)).toMatchObject({ equipe_id: 'man1', equipamento_id: null })
    expect(errosDoItem(base, ORG)).toMatchObject({ equipe_id: 'Escolha a equipe.' })
  })

  it('a demanda com equipe preenche a equipe e o tipo', () => {
    const d = dem({ equipe_id: 'man1', frente_id: 'fq' })
    expect(formComDemanda(formVazio(), d, ORG)).toMatchObject({
      equipe_id: 'man1',
      frente_id: 'fq',
      executor_id: 'man1'
    })
  })
})
