import { describe, expect, it } from 'vitest'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'
import {
  agruparPorFrente,
  aguardandoEnvioNoItem,
  chaveDoExecutor,
  diaDaSemana,
  diasTexto,
  executadoNaTela,
  executoresDasSemanas,
  filtrarItens,
  kmTexto,
  lancamentoNoItem,
  pontoDePartida,
  prazoDoTrecho,
  programadoHoje,
  resumoDaSemana,
  resumoTexto,
  segundaDaSemana,
  semanaPadrao,
  semanasDoAparelho,
  type LancamentoDoAparelho,
} from './regras'

/** Um item de roçada mecanizada do TP 03 na BR-060, do km 393,6 ao 385 (decrescente), nos dois lados. */
const item = (p: Partial<ItemProgramadoDto> = {}): ItemProgramadoDto => ({
  id: 'i1',
  ordem: 1,
  frente_id: 'rocada',
  frente_nome: 'Roçada mecanizada',
  frente_layout: 'area_lado',
  executor: 'equipamento',
  equipamento_id: 'tp03',
  equipamento_apelido: 'TP 03',
  equipe_id: 'eq1',
  equipe_nome: 'Roçada 1',
  trecho_id: 'br060',
  trecho_nome: 'BR-060',
  trecho_unidade: 'km',
  lados: [
    { lado: 'LD', rotulo: 'Sul' },
    { lado: 'LE', rotulo: 'Norte' },
  ],
  lados_texto: 'Sul / Norte',
  // metros internos: o km 393,6 fica em 8.600 m e o 385 em 0 (numeração a partir do 385)
  posicao_inicio_m: 8600,
  posicao_fim_m: 0,
  km_inicial: 393.6,
  km_final: 385,
  dias: [1, 2, 3, 4, 5],
  area: 'Conservação',
  interdicao: 'Acostamento',
  obs: null,
  demanda: null,
  executado: {
    medida: 'extensao',
    extensao_programada_m: 17200,
    extensao_executada_m: 0,
    percentual: 0,
    lancamentos: 0,
    ultimo_lancamento: null,
  },
  ...p,
})

const SEMANA = { inicio: '2026-11-30', fim: '2026-12-06' }
const semana = (inicio: string, itens: ItemProgramadoDto[], p: Partial<SemanaProgramadaDto> = {}): SemanaProgramadaDto => ({
  id: `s-${inicio}`,
  inicio,
  fim: inicio === '2026-11-30' ? '2026-12-06' : '2026-12-13',
  atual: false,
  situacao: 'enviada',
  enviada_em: '2026-11-27T19:00:00.000Z',
  obs: null,
  itens,
  ...p,
})

const lanc = (p: Partial<LancamentoDoAparelho> = {}): LancamentoDoAparelho => ({
  id: 'l1',
  dt: '2026-12-01',
  frenteId: 'rocada',
  equipamentoId: 'tp03',
  equipeId: 'eq1',
  localId: 'br060',
  lado: 'LD',
  posicaoInicioM: 8600,
  posicaoFimM: 7400,
  syncStatus: 'PENDING',
  ...p,
})

describe('as semanas pela data do aparelho', () => {
  it('a segunda-feira e o dia da semana (1 = segunda … 7 = domingo)', () => {
    expect(segundaDaSemana('2026-12-01')).toBe('2026-11-30')
    expect(segundaDaSemana('2026-11-30')).toBe('2026-11-30')
    expect(segundaDaSemana('2026-12-06')).toBe('2026-11-30')
    expect(diaDaSemana('2026-12-06')).toBe(7)
    expect(diaDaSemana('2026-12-01')).toBe(2)
  })

  it('a "próxima" guardada na sexta vira a atual na segunda (não vale o "atual" da resposta antiga)', () => {
    const guardadas = [semana('2026-11-30', [item()], { atual: true }), semana('2026-12-07', [item({ id: 'i2' })])]
    expect(semanasDoAparelho(guardadas, '2026-12-03')).toMatchObject({ atual: { inicio: '2026-11-30' }, proxima: { inicio: '2026-12-07' } })
    expect(semanasDoAparelho(guardadas, '2026-12-08')).toMatchObject({ atual: { inicio: '2026-12-07' }, proxima: null })
  })

  it('a tela abre na atual com itens; sem itens nela, na próxima', () => {
    expect(semanaPadrao({ atual: semana('2026-11-30', [item()]), proxima: null })).toBe('atual')
    expect(semanaPadrao({ atual: semana('2026-11-30', []), proxima: semana('2026-12-07', [item()]) })).toBe('proxima')
    expect(semanaPadrao({ atual: null, proxima: null })).toBe('atual')
  })
})

describe('os textos do item', () => {
  it('os dias: a semana toda, sequências com "a" e o resto por vírgula', () => {
    expect(diasTexto([])).toBe('a semana toda')
    expect(diasTexto([1, 2, 3, 4, 5, 6, 7])).toBe('a semana toda')
    expect(diasTexto([1, 2, 3, 4, 5])).toBe('seg a sex')
    expect(diasTexto([4, 2])).toBe('ter, qui')
    expect(diasTexto([1, 2, 3, 5])).toBe('seg a qua, sex')
    expect(diasTexto([6, 7])).toBe('sáb, dom')
    expect(diasTexto([3])).toBe('qua')
    expect(diasTexto([1, 2, 4, 5, 6])).toBe('seg, ter, qui a sáb')
  })

  it('programado para hoje: só na semana atual e num dia do item (vazio = todos)', () => {
    const s = { inicio: '2026-11-30' }
    expect(programadoHoje(item({ dias: [2, 4] }), s, '2026-12-01')).toBe(true)
    expect(programadoHoje(item({ dias: [2, 4] }), s, '2026-12-02')).toBe(false)
    expect(programadoHoje(item({ dias: [] }), s, '2026-12-06')).toBe(true)
    expect(programadoHoje(item({ dias: [] }), { inicio: '2026-12-07' }, '2026-12-01')).toBe(false)
  })

  it('até quando o trecho está programado: o último dia do item na semana', () => {
    const s = { inicio: '2026-11-30' }
    // seg a sex, visto na terça: até sexta
    expect(prazoDoTrecho(item({ dias: [1, 2, 3, 4, 5] }), s, '2026-12-01')).toEqual({
      texto: 'até sexta',
      tom: 'normal',
    })
    // no último dia
    expect(prazoDoTrecho(item({ dias: [1, 2, 3, 4, 5] }), s, '2026-12-04')).toEqual({
      texto: 'até hoje',
      tom: 'hoje',
    })
    // depois dele
    expect(prazoDoTrecho(item({ dias: [2, 4] }), s, '2026-12-05')).toEqual({
      texto: 'era até quinta',
      tom: 'passou',
    })
    // sem dias = a semana toda
    expect(prazoDoTrecho(item({ dias: [] }), s, '2026-12-01')).toEqual({
      texto: 'até domingo',
      tom: 'normal',
    })
    // a semana que ainda não começou vai com a data
    expect(prazoDoTrecho(item({ dias: [3] }), { inicio: '2026-12-07' }, '2026-12-01')).toEqual({
      texto: 'até quarta, 09/12',
      tom: 'normal',
    })
  })

  it('o km de → até na ordem do trabalho, o ponto e a área', () => {
    expect(kmTexto(item())).toBe('km 393,6 → 385')
    expect(kmTexto(item({ km_inicial: 60, km_final: null }))).toBe('km 60')
    expect(kmTexto(item({ km_inicial: null, km_final: null }))).toBeNull()
    expect(kmTexto(item({ trecho_unidade: 'estaca', km_inicial: 120.5, km_final: 140 }))).toBe('est. 120+10 → est. 140')
  })

  it('o executado: % e "x de y km" na extensão; "n lançamentos" na contagem', () => {
    expect(
      executadoNaTela(item({ executado: { medida: 'extensao', extensao_programada_m: 17200, extensao_executada_m: 7224, percentual: 42, lancamentos: 3, ultimo_lancamento: '2026-12-01' } })),
    ).toEqual({ percentual: 42, texto: '42% · 7,2 de 17,2 km' })
    expect(
      executadoNaTela(item({ executado: { medida: 'extensao', extensao_programada_m: 800, extensao_executada_m: 350, percentual: 43.8, lancamentos: 1, ultimo_lancamento: null } })),
    ).toEqual({ percentual: 43.8, texto: '44% · 350 de 800 m' })
    expect(
      executadoNaTela(item({ executado: { medida: 'contagem', extensao_programada_m: null, extensao_executada_m: null, percentual: null, lancamentos: 2, ultimo_lancamento: null } })),
    ).toEqual({ percentual: null, texto: '2 lançamentos' })
    expect(executadoNaTela(item({ executado: { medida: 'contagem', extensao_programada_m: null, extensao_executada_m: null, percentual: null, lancamentos: 0, ultimo_lancamento: null } })).texto).toBe('Nenhum lançamento')
  })

  it('o resumo da semana: trechos e o % executado da extensão (a contagem à parte)', () => {
    const r = resumoDaSemana([
      item({ executado: { medida: 'extensao', extensao_programada_m: 10000, extensao_executada_m: 2000, percentual: 20, lancamentos: 1, ultimo_lancamento: null } }),
      item({ id: 'i2', executado: { medida: 'extensao', extensao_programada_m: 6000, extensao_executada_m: 6500, percentual: 100, lancamentos: 1, ultimo_lancamento: null } }),
      item({ id: 'i3', executado: { medida: 'contagem', extensao_programada_m: null, extensao_executada_m: null, percentual: null, lancamentos: 2, ultimo_lancamento: null } }),
    ])
    expect(r).toEqual({ trechos: 3, programadaM: 16000, executadaM: 8000, percentual: 50, lancamentos: 2 })
    expect(resumoTexto(r)).toBe('3 trechos · 50% executado')
    expect(resumoTexto(resumoDaSemana([item({ executado: { medida: 'contagem', extensao_programada_m: null, extensao_executada_m: null, percentual: null, lancamentos: 1, ultimo_lancamento: null } })]))).toBe('1 trecho · 1 lançamento')
  })
})

describe('o filtro por frente e por quem executa', () => {
  const tp03 = item({ id: 'a' })
  const tp01 = item({ id: 'b', equipamento_id: 'tp01', equipamento_apelido: 'TP 01' })
  const frenteToda = item({ id: 'c', executor: null, equipamento_id: null, equipamento_apelido: null, equipe_id: null, equipe_nome: null })
  const drenagem = item({ id: 'd', frente_id: 'dren', frente_nome: 'Limpeza de drenagem', executor: 'equipe', equipamento_id: null, equipamento_apelido: null, equipe_id: 'eq-d', equipe_nome: 'Drenagem 1' })
  const drenagemToda = item({ id: 'e', frente_id: 'dren', frente_nome: 'Limpeza de drenagem', executor: null, equipamento_id: null, equipamento_apelido: null, equipe_id: null, equipe_nome: null })
  const itens = [tp03, tp01, frenteToda, drenagem, drenagemToda]

  it('o executor pelo equipamento (a equipe dele não conta) ou pela equipe; sem os dois, a frente toda', () => {
    expect(chaveDoExecutor(tp03)).toBe('eqp:tp03')
    expect(chaveDoExecutor(drenagem)).toBe('eq:eq-d')
    expect(chaveDoExecutor(frenteToda)).toBeNull()
  })

  it('as opções: equipamentos primeiro, depois as equipes, com as frentes de cada um', () => {
    expect(executoresDasSemanas([semana('2026-11-30', itens), null]).map((e) => [e.nome, e.frentes.join()])).toEqual([
      ['TP 01', 'Roçada mecanizada'],
      ['TP 03', 'Roçada mecanizada'],
      ['Drenagem 1', 'Limpeza de drenagem'],
    ])
  })

  it('o TP 03 vê os itens dele e os da frente toda nas frentes em que trabalha (não os da drenagem)', () => {
    expect(filtrarItens(itens, { frente: null, executor: 'eqp:tp03' }).map((i) => i.id)).toEqual(['a', 'c'])
    expect(filtrarItens(itens, { frente: 'dren', executor: null }).map((i) => i.id)).toEqual(['d', 'e'])
    expect(filtrarItens(itens, { frente: 'dren', executor: 'eqp:tp03' })).toEqual([])
    expect(filtrarItens(itens, { frente: null, executor: null })).toHaveLength(5)
  })

  it('agrupa por frente na ordem do servidor', () => {
    expect(agruparPorFrente(itens).map((g) => [g.frenteNome, g.itens.length])).toEqual([
      ['Roçada mecanizada', 3],
      ['Limpeza de drenagem', 2],
    ])
  })
})

describe('os lançamentos do aparelho no item (a regra do executado do banco)', () => {
  it('a semana, a frente, o executor, o local, o lado e a faixa', () => {
    const i = item()
    expect(lancamentoNoItem(i, SEMANA, lanc())).toBe(true)
    expect(lancamentoNoItem(i, SEMANA, lanc({ dt: '2026-12-07' }))).toBe(false)
    expect(lancamentoNoItem(i, SEMANA, lanc({ frenteId: 'outra' }))).toBe(false)
    expect(lancamentoNoItem(i, SEMANA, lanc({ equipamentoId: 'tp01' }))).toBe(false)
    expect(lancamentoNoItem(i, SEMANA, lanc({ localId: 'br452' }))).toBe(false)
    expect(lancamentoNoItem(i, SEMANA, lanc({ lado: 'CC' }))).toBe(false)
    // sem lado vale para os lados do item
    expect(lancamentoNoItem(i, SEMANA, lanc({ lado: null }))).toBe(true)
    // na extensão, encostar na ponta não conta
    expect(lancamentoNoItem(i, SEMANA, lanc({ posicaoInicioM: 8600, posicaoFimM: 9000 }))).toBe(false)
    expect(lancamentoNoItem(i, SEMANA, lanc({ posicaoInicioM: 8500, posicaoFimM: 9000 }))).toBe(true)
    // item por equipe: confere a equipe
    const porEquipe = item({ executor: 'equipe', equipamento_id: null, equipe_id: 'eq-d' })
    expect(lancamentoNoItem(porEquipe, SEMANA, lanc({ equipamentoId: null, equipeId: 'eq-d' }))).toBe(true)
    expect(lancamentoNoItem(porEquipe, SEMANA, lanc({ equipamentoId: null, equipeId: 'eq1' }))).toBe(false)
  })

  it('no trecho de um grupo, o lançamento ligado ao item vale pela equipe do trator', () => {
    const doGrupo = item({ executor: 'equipe', equipamento_id: null, equipe_id: 'rm01' })
    const doTp = { equipeId: 'eq-tp01', equipamentoId: 'tp01' }
    expect(lancamentoNoItem(doGrupo, SEMANA, lanc(doTp))).toBe(false)
    expect(lancamentoNoItem(doGrupo, SEMANA, lanc({ ...doTp, programacaoItemId: 'i1' }))).toBe(true)
    // ligado a outro item, ou fora do local do item: não vale
    const outroItem = lanc({ ...doTp, programacaoItemId: 'outro' })
    const outroLocal = lanc({ ...doTp, programacaoItemId: 'i1', localId: 'br452' })
    expect(lancamentoNoItem(doGrupo, SEMANA, outroItem)).toBe(false)
    expect(lancamentoNoItem(doGrupo, SEMANA, outroLocal)).toBe(false)
  })

  it('"aguardando envio" conta só os que ainda não subiram', () => {
    const ls = [lanc({ id: 'a' }), lanc({ id: 'b', syncStatus: 'SYNCED' }), lanc({ id: 'c', syncStatus: 'FAILED' }), lanc({ id: 'd', localId: 'x' })]
    expect(aguardandoEnvioNoItem(item(), SEMANA, ls)).toBe(2)
  })
})

describe('"Lançar aqui": o km onde a execução parou', () => {
  it('sem nada executado: o início do item (o km 393,6, no sentido decrescente)', () => {
    expect(pontoDePartida(item(), SEMANA, [], 'LD')).toBe(8600)
  })

  it('pelos lançamentos do aparelho no lado: a ponta mais avançada no sentido do item', () => {
    const ls = [lanc({ posicaoInicioM: 8600, posicaoFimM: 7400 }), lanc({ id: 'l2', posicaoInicioM: 7400, posicaoFimM: 6100 })]
    expect(pontoDePartida(item(), SEMANA, ls, 'LD')).toBe(6100)
    // o outro lado ainda não começou
    expect(pontoDePartida(item(), SEMANA, ls, 'LE')).toBe(8600)
    // lançado ao contrário (do 6.100 ao 7.400): a ponta no sentido do item é a mesma
    expect(pontoDePartida(item(), SEMANA, [lanc({ posicaoInicioM: 6100, posicaoFimM: 8600 })], 'LD')).toBe(6100)
  })

  it('pelo executado do servidor que o aparelho não conhece: a partir do início, os lados na ordem do item', () => {
    const exec = (m: number) => ({ medida: 'extensao' as const, extensao_programada_m: 17200, extensao_executada_m: m, percentual: null, lancamentos: 1, ultimo_lancamento: '2026-12-01' })
    // 4 km feitos por outro aparelho: o primeiro lado (Sul) parou no 4.600; o Norte não começou
    expect(pontoDePartida(item({ executado: exec(4000) }), SEMANA, [], 'LD')).toBe(4600)
    expect(pontoDePartida(item({ executado: exec(4000) }), SEMANA, [], 'LE')).toBe(8600)
    // 10 km: o Sul concluído (volta ao início, nova passada) e o Norte com 1,4 km
    expect(pontoDePartida(item({ executado: exec(10000) }), SEMANA, [], 'LD')).toBe(8600)
    expect(pontoDePartida(item({ executado: exec(10000) }), SEMANA, [], 'LE')).toBe(7200)
    // o aparelho foi mais longe: vale o aparelho
    expect(pontoDePartida(item({ executado: exec(4000) }), SEMANA, [lanc({ posicaoInicioM: 8600, posicaoFimM: 3000 })], 'LD')).toBe(3000)
  })

  it('o que este aparelho já enviou não conta duas vezes: o Norte lançado aqui não empurra o Sul', () => {
    const i = item({ executado: { medida: 'extensao', extensao_programada_m: 17200, extensao_executada_m: 2000, percentual: 11.6, lancamentos: 1, ultimo_lancamento: '2026-12-01' } })
    const norte = [lanc({ lado: 'LE', syncStatus: 'SYNCED', posicaoInicioM: 8600, posicaoFimM: 6600 })]
    expect(pontoDePartida(i, SEMANA, norte, 'LE')).toBe(6600)
    expect(pontoDePartida(i, SEMANA, norte, 'LD')).toBe(8600)
    // ainda não enviado: o servidor não o conta, e o Norte segue do aparelho
    expect(pontoDePartida(item(), SEMANA, [{ ...norte[0]!, syncStatus: 'PENDING' }], 'LE')).toBe(6600)
  })

  it('sentido crescente, lançamentos fora do item ou da semana não contam, e não sai da faixa', () => {
    const cresce = item({ posicao_inicio_m: 1000, posicao_fim_m: 5000 })
    const ls = [
      lanc({ posicaoInicioM: 1000, posicaoFimM: 2500 }),
      lanc({ id: 'fora', dt: '2026-11-29', posicaoInicioM: 1000, posicaoFimM: 4000 }),
      lanc({ id: 'outro', equipamentoId: 'tp01', posicaoInicioM: 1000, posicaoFimM: 4500 }),
    ]
    expect(pontoDePartida(cresce, SEMANA, ls, 'LD')).toBe(2500)
  })

  it('concluído no lado: volta ao início (uma nova passada); ponto: o ponto; área: nada', () => {
    expect(pontoDePartida(item(), SEMANA, [lanc({ posicaoInicioM: 8600, posicaoFimM: 0 })], 'LD')).toBe(8600)
    expect(pontoDePartida(item({ posicao_fim_m: null, km_final: null }), SEMANA, [], 'LD')).toBe(8600)
    expect(pontoDePartida(item({ posicao_inicio_m: null, posicao_fim_m: null }), SEMANA, [], null)).toBeNull()
  })
})
