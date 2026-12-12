/**
 * Regras da tela da programação semanal: a semana (segunda a domingo, a que a tela abre, "hoje"), o executado do
 * item pelos lançamentos (a regra da view), o formulário do item (conferência e o que vai ao banco), a demanda que
 * preenche o item, as demandas da semana, as sugestões e a reordenação.
 */
import { describe, expect, it } from 'vitest'
import type { DemandaItemVista } from '@/types/demandas'
import type { ProgramacaoSugestao } from '@/types/programacao'
import {
  avancoTexto,
  comLigacoes,
  execucaoDoItem,
  executadoTexto,
  km,
  lancamentoNoItem,
  lancamentosDoItem,
  programadoTexto,
  type ItemParaExecucao,
  type ItemParaTexto
} from './execucao'
import {
  demandasDaSemana,
  entradaDaDemanda,
  entradaDaPrevia,
  entradaDaSugestao,
  entradaDoItem,
  errosDoItem,
  explicarMotivo,
  formComDemanda,
  formComEquipe,
  formDoItem,
  formVazio,
  marcadasDeInicio,
  opcoesInterdicao,
  reordenar,
  servicoDaDemandaNaFrente,
  servicoNaFrente,
  servicosDaFrente,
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
  id: 'i1',
  item_orcamentario_id: null,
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
    expect(execucaoDoItem(texto({ extensao_executada_m: 700, avanco_percentual: 50 }))).toEqual({
      fracao: 0.5,
      texto: '0,7 de 1,4 km',
      percentual: '50%',
      tom: 'accent',
      pelaEquipe: false
    })
    expect(
      execucaoDoItem(
        texto({
          medida: 'contagem',
          extensao_programada_m: null,
          extensao_executada_m: null,
          lancamentos: 3,
          avanco_percentual: 100,
          concluido: true
        })
      )
    ).toMatchObject({ texto: '3 lançamentos', fracao: null, tom: 'success' })
  })
})

// ── Serviço e quantidade (0114) ──
const texto = (x: Partial<ItemParaTexto> = {}): ItemParaTexto => ({
  medida: 'extensao',
  extensao_programada_m: 1400,
  extensao_executada_m: 0,
  lancamentos: 0,
  item_orcamentario_id: null,
  servico_unidade: null,
  quantidade_prevista: null,
  quantidade_executada: null,
  avanco_percentual: 0,
  concluido: false,
  concluido_em: null,
  ...x
})

describe('item com serviço: o avanço pela quantidade', () => {
  const comServico: ItemParaExecucao = { ...ITEM, item_orcamentario_id: 's1' }

  it('o lançamento ligado ao trecho pelo app conta só nele, em qualquer dia', () => {
    const ligado = lanc({
      item_orcamentario_id: 's1',
      programacao_item_id: 'i1',
      data: '2026-11-20',
      frente_id: 'f9',
      trecho_id: 't9'
    })
    expect(lancamentoNoItem(comServico, ligado)).toBe(true)
    expect(lancamentoNoItem({ ...comServico, id: 'i2' }, ligado)).toBe(false)
    // ligado ao trecho, mas de outro serviço: não entra na quantidade
    expect(lancamentoNoItem(comServico, { ...ligado, item_orcamentario_id: 's2' })).toBe(false)
  })

  it('o lançamento solto: mesmo serviço, local, executor e lado, na semana, tocando a faixa', () => {
    const solto = lanc({ item_orcamentario_id: 's1' })
    expect(lancamentoNoItem(comServico, solto)).toBe(true)
    // a frente não importa: vale o serviço
    expect(lancamentoNoItem(comServico, { ...solto, frente_id: 'f9' })).toBe(true)
    expect(lancamentoNoItem(comServico, { ...solto, item_orcamentario_id: 's2' })).toBe(false)
    expect(lancamentoNoItem(comServico, { ...solto, data: '2026-11-29' })).toBe(false)
    expect(lancamentoNoItem(comServico, { ...solto, equipamento_id: 'eq2' })).toBe(false)
    expect(lancamentoNoItem(comServico, { ...solto, lado: 'CC' })).toBe(false)
    // encostar na ponta conta (a view rateia pelo que caiu dentro); fora, não
    expect(
      lancamentoNoItem(comServico, { ...solto, posicao_inicio_m: 2000, posicao_fim_m: 2300 })
    ).toBe(true)
    expect(
      lancamentoNoItem(comServico, { ...solto, posicao_inicio_m: 2001, posicao_fim_m: 2300 })
    ).toBe(false)
    // lançamento sem posição do mesmo serviço e local conta inteiro
    expect(lancamentoNoItem(comServico, { ...solto, posicao_inicio_m: null })).toBe(true)
  })

  it('comLigacoes junta o trecho que a equipe escolheu no app', () => {
    const l = comLigacoes([{ id: 'a' }, { id: 'b' }], new Map([['b', 'i1']]))
    expect(l).toEqual([
      { id: 'a', programacao_item_id: null },
      { id: 'b', programacao_item_id: 'i1' }
    ])
    expect(comLigacoes([{ id: 'a' }], undefined)[0]!.programacao_item_id).toBeNull()
  })

  it('a coluna: quantidade lançada sobre a prevista, na unidade do serviço', () => {
    const i = texto({
      item_orcamentario_id: 's1',
      servico_unidade: 'ha',
      quantidade_prevista: 3.4,
      quantidade_executada: 1.5,
      avanco_percentual: 44.1
    })
    expect(execucaoDoItem(i)).toEqual({
      fracao: 0.441,
      texto: '1,5 de 3,4 ha',
      percentual: '44%',
      tom: 'accent',
      pelaEquipe: false
    })
    expect(programadoTexto(i)).toBe('3,4 ha')
    expect(executadoTexto(i)).toBe('1,5 ha')
    expect(avancoTexto(4.26)).toBe('4,3%')
    expect(avancoTexto(null)).toBe('0%')
  })

  it('concluído pela equipe vale 100% mesmo com a quantidade abaixo da prevista', () => {
    const e = execucaoDoItem(
      texto({
        item_orcamentario_id: 's1',
        servico_unidade: 'ha',
        quantidade_prevista: 3.4,
        quantidade_executada: 2.9,
        avanco_percentual: 100,
        concluido: true,
        concluido_em: '2026-12-03T18:10:00Z'
      })
    )
    expect(e).toMatchObject({ percentual: '100%', tom: 'success', pelaEquipe: true })
    expect(e.texto).toBe('2,9 de 3,4 ha')
  })

  it('serviço sem quantidade prevista: o trecho coberto; em ponto, o que foi lançado', () => {
    const semPrevista = texto({
      item_orcamentario_id: 's1',
      servico_unidade: 'un',
      extensao_executada_m: 700,
      avanco_percentual: 50
    })
    expect(execucaoDoItem(semPrevista).texto).toBe('0,7 de 1,4 km')
    const ponto = texto({
      medida: 'contagem',
      extensao_programada_m: null,
      extensao_executada_m: null,
      item_orcamentario_id: 's1',
      servico_unidade: 'un',
      quantidade_executada: 12,
      lancamentos: 2,
      avanco_percentual: 100,
      concluido: true
    })
    expect(execucaoDoItem(ponto)).toMatchObject({
      texto: '12 un lançados',
      fracao: null,
      tom: 'success'
    })
    expect(programadoTexto(ponto)).toBe('Sem quantidade')
    expect(executadoTexto(ponto)).toBe('12 un')
    expect(programadoTexto(texto())).toBe('1,4 km')
    expect(programadoTexto(texto({ medida: 'contagem' }))).toBe('Contagem')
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
      demanda_item_id: null,
      item_orcamentario_id: null,
      quantidade_prevista: null,
      quantidade_manual: false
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
    ],
    // o tipo mecanizado tem um serviço só; o manual, dois (um com o nome do pacote)
    frentes: [
      {
        id: 'fm',
        nome: 'Roçada mecanizada',
        executor: 'equipamento',
        ativa: true,
        servicos: [{ item_orcamentario_id: 'smec', rotulo: null }]
      },
      {
        id: 'fq',
        nome: 'Roçada manual',
        executor: 'equipe',
        ativa: true,
        servicos: [
          { item_orcamentario_id: 'sman', rotulo: 'Roçada com roçadeira costal' },
          { item_orcamentario_id: 'spoda', rotulo: null }
        ]
      }
    ],
    servicos: [
      { id: 'smec', descricao: 'Roçada mecanizada', unidade: 'ha' },
      { id: 'sman', descricao: 'Roçada manual', unidade: 'ha' },
      { id: 'spoda', descricao: 'Poda de árvores', unidade: 'un' },
      { id: 'sfora', descricao: 'Limpeza de drenagem', unidade: 'm' }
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

  it('o serviço é do pacote do tipo: o único já vem; com vários, a tela pede', () => {
    expect(servicosDaFrente('fq', ORG)).toEqual([
      { id: 'sman', rotulo: 'Roçada com roçadeira costal (ha)', unidade: 'ha' },
      { id: 'spoda', rotulo: 'Poda de árvores (un)', unidade: 'un' }
    ])
    expect(servicosDaFrente('', ORG)).toEqual([])
    // tipo de um serviço só: escolher a equipe já escolhe o serviço
    expect(formComEquipe(base, 'mec1', ORG).servico_id).toBe('smec')
    // tipo com dois: fica para o planejador, e sem ele o item não grava
    const man = formComEquipe(base, 'man1', ORG)
    expect(man.servico_id).toBe('')
    expect(errosDoItem(man, ORG)).toEqual({
      servico_id: 'Escolha o serviço que a equipe vai lançar no trecho.'
    })
    expect(errosDoItem({ ...man, servico_id: 'spoda' }, ORG)).toEqual({})
    // trocar de equipe: o serviço fica só se for do tipo novo
    expect(formComEquipe({ ...man, servico_id: 'spoda' }, 'mec1', ORG).servico_id).toBe('smec')
    expect(servicoNaFrente('spoda', 'fq', ORG)).toBe('spoda')
    expect(errosDoItem({ ...man, servico_id: 'sfora' }, ORG).servico_id).toBe(
      'O serviço não é do tipo da equipe: escolha outro.'
    )
  })

  it('frente sem pacote aceita qualquer serviço da obra, e fora do organograma o serviço é opcional', () => {
    const SEM: Cadastro = { ...CAD, servicos: ORG.servicos }
    expect(servicosDaFrente('fq', SEM).map((x) => x.id)).toEqual(['smec', 'sman', 'spoda', 'sfora'])
    const f = formVazio({ frente_id: 'fq', trecho_id: 'patio' })
    expect(errosDoItem(f, SEM)).toEqual({})
    expect(errosDoItem({ ...f, servico_id: 'sfora' }, SEM)).toEqual({})
    expect(servicoNaFrente('', 'fq', SEM)).toBe('')
  })

  it('a quantidade prevista: vazia é a calculada; digitada fica manual', () => {
    const f = { ...formComEquipe(base, 'mec1', ORG) }
    expect(entradaDoItem(f, ORG)).toMatchObject({
      item_orcamentario_id: 'smec',
      quantidade_prevista: null,
      quantidade_manual: false
    })
    const dig = { ...f, qtd_prevista: '3,4', qtd_manual: true }
    expect(errosDoItem(dig, ORG)).toEqual({})
    expect(entradaDoItem(dig, ORG)).toMatchObject({
      quantidade_prevista: 3.4,
      quantidade_manual: true
    })
    // apagou o campo: volta a calculada
    expect(entradaDoItem({ ...dig, qtd_prevista: ' ' }, ORG)).toMatchObject({
      quantidade_prevista: null,
      quantidade_manual: false
    })
    // sem serviço não há quantidade
    expect(errosDoItem({ ...dig, servico_id: '' }, ORG).qtd_prevista).toBe(
      'Escolha o serviço antes de informar a quantidade.'
    )
  })

  it('o item gravado volta ao formulário com o serviço e só a quantidade digitada', () => {
    const gravado = {
      id: 'i1',
      frente_id: 'fm',
      frente_executor: 'equipamento' as const,
      equipamento_id: null,
      equipe_id: 'mec1',
      trecho_id: 'br060',
      lados: ['LD' as const],
      km_inicial: 170,
      km_final: 171,
      dias: [],
      area: 'Conservação',
      interdicao: null,
      obs: null,
      demanda_item_id: null,
      item_orcamentario_id: 'smec',
      quantidade_prevista: 1.25,
      quantidade_manual: false
    }
    expect(formDoItem(gravado)).toMatchObject({
      servico_id: 'smec',
      qtd_prevista: '',
      qtd_manual: false
    })
    expect(formDoItem({ ...gravado, quantidade_manual: true })).toMatchObject({
      qtd_prevista: '1,25',
      qtd_manual: true
    })
  })

  it('a prévia da quantidade pede o serviço, o local em eixo e os dois km (em posição)', () => {
    const f = formComEquipe(base, 'mec1', ORG)
    expect(entradaDaPrevia(f, ORG)).toEqual({
      item_orcamentario_id: 'smec',
      trecho_id: 'br060',
      posicao_inicio_m: 6000,
      posicao_fim_m: 7000,
      lados: ['LD']
    })
    expect(entradaDaPrevia({ ...f, km_fim: '' }, ORG)).toBeNull()
    expect(entradaDaPrevia({ ...f, servico_id: '' }, ORG)).toBeNull()
    expect(entradaDaPrevia({ ...f, trecho_id: 'patio' }, ORG)).toBeNull()
  })

  it('a demanda leva o serviço quando ele é do tipo da equipe; se não, o único do tipo ou a tela pede', () => {
    const d = dem({ equipe_id: 'man1', frente_id: 'fq', item_orcamentario_id: 'spoda' })
    expect(formComDemanda(formVazio(), d, ORG).servico_id).toBe('spoda')
    expect(servicoDaDemandaNaFrente(d, 'fq', ORG)).toBe('spoda')
    // a demanda foi para outra equipe: o serviço dela não é do tipo
    expect(servicoDaDemandaNaFrente(d, 'fm', ORG)).toBe('smec')
    expect(servicoDaDemandaNaFrente({ item_orcamentario_id: 'sfora' }, 'fq', ORG)).toBe('')
    expect(entradaDaDemanda(d, 'fq', ORG.locais, 'man1', 'spoda')).toMatchObject({
      equipe_id: 'man1',
      item_orcamentario_id: 'spoda'
    })
    expect(entradaDaDemanda(d, 'fq', ORG.locais, 'man1')).not.toHaveProperty('item_orcamentario_id')
  })
})
