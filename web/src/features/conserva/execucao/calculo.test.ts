import { describe, expect, it } from 'vitest'
import {
  FILTRO_VAZIO,
  SEM_SERVICO,
  doCampo,
  duracao,
  efetivoS,
  filtrar,
  formDoAjuste,
  lerExecucoes,
  novaPausa,
  opcoesDosFiltros,
  paraCampo,
  paraEnvio,
  porEquipeEServico,
  produtividade,
  resumoDoPeriodo,
  situacao,
  validarAjuste,
  type ExecucaoDoPeriodo,
  produtividadeTexto
} from './calculo'

const exec = (p: Partial<ExecucaoDoPeriodo> = {}): ExecucaoDoPeriodo => ({
  id: 'x1',
  equipe_id: 'e1',
  equipe_nome: 'Roçada mecanizada TP 01',
  tipo_id: 't1',
  tipo_nome: 'Roçada mecanizada',
  encarregado_nome: 'José',
  equipamento_nome: 'TP 01',
  origem: 'avulsa',
  tarefa: 'Sem tarefa',
  item_orcamentario_id: 's1',
  servico_nome: 'Roçada mecanizada',
  servico_unidade: 'ha',
  local_texto: 'BR-452 km 196,4',
  data: '2026-12-18',
  iniciada_em: '2026-12-18T10:00:00.000Z',
  finalizada_em: '2026-12-18T14:00:00.000Z',
  pausas: [{ de: '2026-12-18T12:00:00.000Z', ate: '2026-12-18T13:00:00.000Z' }],
  tempo_efetivo_s: 3 * 3600,
  tempo_parado_s: 3600,
  n_pausas: 1,
  corrido: null,
  quantidade: 6,
  lancamentos: 2,
  iniciada_por_nome: 'TP 01',
  ajustada_em: null,
  ajustada_por_nome: null,
  ...p
})

describe('ler as execuções do período', () => {
  it('lê os campos e deixa de fora o que não tem id, equipe ou início', () => {
    const r = lerExecucoes({
      agora: '2026-12-18T15:00:00Z',
      fim_expediente: '18:00',
      pode_ajustar: true,
      execucoes: [
        { ...exec(), quantidade: '6.5', tempo_efetivo_s: '10800' },
        { id: 'sem-equipe', iniciada_em: 'x' },
        {
          id: 'x2',
          equipe_id: 'e1',
          iniciada_em: '2026-12-18T10:00:00Z',
          origem: 'demanda',
          pausas: 'x'
        }
      ]
    })
    expect(r.pode_ajustar).toBe(true)
    expect(r.execucoes.map((e) => e.id)).toEqual(['x1', 'x2'])
    expect(r.execucoes[0]!.quantidade).toBe(6.5)
    expect(r.execucoes[0]!.tempo_efetivo_s).toBe(10800)
    expect(r.execucoes[1]).toMatchObject({
      origem: 'demanda',
      pausas: [],
      quantidade: null,
      tarefa: 'Sem tarefa'
    })
  })
  it('resposta vazia ou estranha vira lista vazia, sem permissão de ajustar', () => {
    expect(lerExecucoes(null)).toMatchObject({
      pode_ajustar: false,
      execucoes: [],
      fim_expediente: '18:00'
    })
  })
})

describe('situação e tempos', () => {
  it('finalizada, pausada (a última pausa sem fim) ou em andamento', () => {
    expect(situacao(exec())).toBe('finalizada')
    expect(situacao(exec({ finalizada_em: null }))).toBe('andamento')
    expect(situacao(exec({ finalizada_em: null, pausas: [{ de: 'x', ate: null }] }))).toBe(
      'pausada'
    )
  })
  it('a tarefa aberta usa o tempo corrido até a consulta; a finalizada, o gravado', () => {
    expect(efetivoS(exec())).toBe(10800)
    expect(
      efetivoS(
        exec({ finalizada_em: null, tempo_efetivo_s: 0, corrido: { efetivo_s: 5400, parado_s: 0 } })
      )
    ).toBe(5400)
  })
  it('duração por extenso', () => {
    expect(duracao(0)).toBe('0 min')
    expect(duracao(45 * 60)).toBe('45 min')
    expect(duracao(2 * 3600)).toBe('2 h')
    expect(duracao(2 * 3600 + 5 * 60)).toBe('2 h 05 min')
  })
  it('produtividade: a produção por hora efetiva; sem produção ou sem tempo, nada', () => {
    expect(produtividade(6, 3 * 3600)).toBe(2)
    expect(produtividade(null, 3600)).toBeNull()
    expect(produtividade(0, 3600)).toBeNull()
    expect(produtividade(5, 30)).toBeNull()
  })
})

describe('produtividadeTexto', () => {
  it('usa as casas que o tamanho do número pede e a unidade por hora', () => {
    expect(produtividadeTexto(12.44, 'm²')).toBe('12,4 m²/h')
    expect(produtividadeTexto(1.234, 'ha')).toBe('1,23 ha/h')
    expect(produtividadeTexto(0.6128, 'km')).toBe('0,61 km/h')
    expect(produtividadeTexto(0.0931, 'ha')).toBe('0,093 ha/h')
    expect(produtividadeTexto(2, null)).toBe('2 por hora')
  })
})

describe('filtros e resumos', () => {
  const lista = [
    exec(),
    exec({
      id: 'x2',
      finalizada_em: null,
      corrido: { efetivo_s: 1800, parado_s: 600 },
      n_pausas: 2,
      quantidade: null
    }),
    exec({
      id: 'x3',
      equipe_id: 'e2',
      equipe_nome: 'Multifuncional 02',
      tipo_id: 't2',
      tipo_nome: 'Multifuncional',
      item_orcamentario_id: null,
      servico_nome: null,
      servico_unidade: null,
      quantidade: null,
      ajustada_em: '2026-12-18T16:00:00Z'
    })
  ]
  it('as opções vêm do que há no período, em ordem alfabética', () => {
    const o = opcoesDosFiltros(lista)
    expect(o.tipos.map((x) => x.rotulo)).toEqual(['Multifuncional', 'Roçada mecanizada'])
    expect(o.equipes.map((x) => x.rotulo)).toEqual(['Multifuncional 02', 'Roçada mecanizada TP 01'])
    expect(o.servicos).toEqual([
      { valor: 's1', rotulo: 'Roçada mecanizada' },
      { valor: SEM_SERVICO, rotulo: 'Sem serviço definido' }
    ])
  })
  it('filtra por tipo, equipe, serviço e situação', () => {
    expect(filtrar(lista, FILTRO_VAZIO)).toHaveLength(3)
    expect(filtrar(lista, { ...FILTRO_VAZIO, tipo: 't2' }).map((e) => e.id)).toEqual(['x3'])
    expect(filtrar(lista, { ...FILTRO_VAZIO, equipe: 'e1' }).map((e) => e.id)).toEqual(['x1', 'x2'])
    expect(filtrar(lista, { ...FILTRO_VAZIO, servico: SEM_SERVICO }).map((e) => e.id)).toEqual([
      'x3'
    ])
    expect(filtrar(lista, { ...FILTRO_VAZIO, situacao: 'andamento' }).map((e) => e.id)).toEqual([
      'x2'
    ])
  })
  it('resumo do período: tarefas, em andamento, tempos e pausas', () => {
    expect(resumoDoPeriodo(lista)).toEqual({
      tarefas: 3,
      emAndamento: 1,
      pausadas: 0,
      efetivoS: 10800 + 1800 + 10800,
      paradoS: 3600 + 600 + 3600,
      pausas: 4,
      ajustadas: 1
    })
  })
  it('por equipe e serviço: soma os tempos e a produção do mesmo serviço e calcula a produtividade', () => {
    const linhas = porEquipeEServico(lista)
    expect(linhas.map((l) => `${l.equipe} · ${l.servico}`)).toEqual([
      'Multifuncional 02 · Sem serviço definido',
      'Roçada mecanizada TP 01 · Roçada mecanizada'
    ])
    const rocada = linhas[1]!
    expect(rocada).toMatchObject({
      tarefas: 2,
      efetivoS: 12600,
      paradoS: 4200,
      pausas: 3,
      quantidade: 6,
      unidade: 'ha'
    })
    expect(rocada.produtividade).toBeCloseTo(6 / 3.5, 6)
    expect(linhas[0]).toMatchObject({ quantidade: null, produtividade: null })
  })
})

describe('ajuste pelo escritório', () => {
  const agora = new Date(2026, 11, 18, 17, 0)
  const campo = (h: number, m = 0, dia = 18): string =>
    paraCampo(new Date(2026, 11, dia, h, m).toISOString())

  it('o campo de data e hora vai e volta na hora local', () => {
    const iso = new Date(2026, 11, 18, 7, 30).toISOString()
    expect(paraCampo(iso)).toBe('2026-12-18T07:30')
    expect(doCampo('2026-12-18T07:30')).toBe(iso)
    expect(doCampo('')).toBeNull()
    expect(paraCampo(null)).toBe('')
  })
  it('o formulário nasce dos horários da tarefa', () => {
    const f = formDoAjuste(exec())
    expect(f.inicio).toBe(paraCampo('2026-12-18T10:00:00.000Z'))
    expect(f.pausas).toHaveLength(1)
    expect(f.pausas[0]!.ate).toBe(paraCampo('2026-12-18T13:00:00.000Z'))
  })
  it('horários certos passam', () => {
    expect(
      validarAjuste(
        { inicio: campo(7), fim: campo(16), pausas: [novaPausa(campo(11), campo(12))] },
        agora
      )
    ).toEqual({})
    // em andamento: sem fim, e a pausa pode estar aberta
    expect(
      validarAjuste({ inicio: campo(7), fim: '', pausas: [novaPausa(campo(11), '')] }, agora)
    ).toEqual({})
  })
  it('acusa início vazio, futuro, fim antes do início e pausa fora da tarefa', () => {
    expect(validarAjuste({ inicio: '', fim: '', pausas: [] }, agora).inicio).toMatch(/Informe/)
    expect(validarAjuste({ inicio: campo(18), fim: '', pausas: [] }, agora).inicio).toMatch(
      /futuro/
    )
    expect(validarAjuste({ inicio: campo(9), fim: campo(8), pausas: [] }, agora).fim).toMatch(
      /antes do início/
    )
    const p = novaPausa(campo(6), campo(8))
    expect(
      validarAjuste({ inicio: campo(7), fim: campo(16), pausas: [p] }, agora)[`pausa:${p.chave}`]
    ).toMatch(/antes do início/)
    const q = novaPausa(campo(15), campo(16, 30))
    expect(
      validarAjuste({ inicio: campo(7), fim: campo(16), pausas: [q] }, agora)[`pausa:${q.chave}`]
    ).toMatch(/fim da tarefa/)
  })
  it('acusa pausa aberta em tarefa finalizada, pausa invertida e pausas sobrepostas', () => {
    const aberta = novaPausa(campo(11), '')
    expect(
      validarAjuste({ inicio: campo(7), fim: campo(16), pausas: [aberta] }, agora)[
        `pausa:${aberta.chave}`
      ]
    ).toMatch(/terminou/)
    const invertida = novaPausa(campo(12), campo(11))
    expect(
      validarAjuste({ inicio: campo(7), fim: campo(16), pausas: [invertida] }, agora)[
        `pausa:${invertida.chave}`
      ]
    ).toMatch(/antes de começar/)
    const a = novaPausa(campo(10), campo(12))
    const b = novaPausa(campo(11), campo(13))
    expect(
      validarAjuste({ inicio: campo(7), fim: campo(16), pausas: [a, b] }, agora)[`pausa:${b.chave}`]
    ).toMatch(/sobrepor/)
  })
  it('o envio leva os instantes e as pausas em ordem', () => {
    const r = paraEnvio({
      inicio: campo(7),
      fim: '',
      pausas: [novaPausa(campo(13), campo(14)), novaPausa(campo(9), campo(10))]
    })
    expect(r.finalizada_em).toBeNull()
    expect(r.iniciada_em).toBe(new Date(2026, 11, 18, 7).toISOString())
    expect(r.pausas.map((p) => p.de)).toEqual([
      new Date(2026, 11, 18, 9).toISOString(),
      new Date(2026, 11, 18, 13).toISOString()
    ])
  })
})
