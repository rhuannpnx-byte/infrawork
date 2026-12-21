import { describe, expect, it } from 'vitest'
import {
  TEXTO_DO_ENVIO,
  avancoDoTrecho,
  enviadosQuePodemSair,
  envioDaTarefa,
  inicioDoDia,
  ladosQueFaltam,
  lancamentoRepetido,
  linhasDaProducao,
  oQueFaltaParaConcluir,
  passoAtual,
  producaoQuePodeSair,
  lancamentosSemTarefa,
  resumoDosConcluidos,
  resumoDosLancamentos,
  textoDosConcluidos,
  totalLancado,
  trechosPorFazer,
  type LancamentoComparavel,
  type ProducaoDoAparelho,
  type ProducaoDoServidor,
} from './regras'

describe('oQueFaltaParaConcluir', () => {
  it('pede a produção e a foto quando não há nenhuma', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 0, lancaProducao: true })).toBe(
      'Falta lançar a produção e tirar a foto',
    )
  })
  it('pede só o que falta', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 2, lancaProducao: true })).toBe(
      'Falta lançar a produção',
    )
    expect(oQueFaltaParaConcluir({ producoes: 1, fotos: 0, lancaProducao: true })).toBe(
      'Falta tirar a foto',
    )
  })
  it('libera com uma produção e uma foto', () => {
    expect(oQueFaltaParaConcluir({ producoes: 1, fotos: 1, lancaProducao: true })).toBeNull()
    expect(oQueFaltaParaConcluir({ producoes: 3, fotos: 4, lancaProducao: true })).toBeNull()
  })
  it('não pede a produção na obra em que ela é lançada em outro sistema', () => {
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 1, lancaProducao: false })).toBeNull()
    expect(oQueFaltaParaConcluir({ producoes: 0, fotos: 0, lancaProducao: false })).toBe(
      'Falta tirar a foto',
    )
  })
})

describe('envioDaTarefa', () => {
  it('diz enviado quando nada espera, enviando com rede e guardado sem rede', () => {
    expect(envioDaTarefa(0, false)).toBe('enviado')
    expect(envioDaTarefa(2, true)).toBe('enviando')
    expect(envioDaTarefa(1, false)).toBe('guardado')
    expect(TEXTO_DO_ENVIO.guardado).toMatch(/quando tiver internet/)
  })
})

describe('passoAtual', () => {
  it('segue a ordem: produção, fotos, concluir', () => {
    expect(passoAtual({ producoes: 0, fotos: 0, lancaProducao: true })).toBe('producao')
    expect(passoAtual({ producoes: 0, fotos: 3, lancaProducao: true })).toBe('producao')
    expect(passoAtual({ producoes: 1, fotos: 0, lancaProducao: true })).toBe('fotos')
    expect(passoAtual({ producoes: 1, fotos: 1, lancaProducao: true })).toBe('concluir')
  })
  it('pula a produção na obra em que ela é lançada em outro sistema', () => {
    expect(passoAtual({ producoes: 0, fotos: 0, lancaProducao: false })).toBe('fotos')
    expect(passoAtual({ producoes: 0, fotos: 1, lancaProducao: false })).toBe('concluir')
  })
})

const servidor = (p: Partial<ProducaoDoServidor>): ProducaoDoServidor => ({
  id: 's1',
  app_uuid: null,
  data: '2026-12-10',
  quantidade: 1,
  unidade: 'ha',
  ...p,
})
const aparelho = (p: Partial<ProducaoDoAparelho>): ProducaoDoAparelho => ({
  id: 'a1',
  dt: '2026-12-12',
  quantidade: 0.25,
  unidade: 'ha',
  capturedAt: '2026-12-12T10:00:00.000Z',
  syncStatus: 'PENDING',
  ...p,
})

describe('linhasDaProducao', () => {
  it('junta o servidor e o aparelho sem repetir o lançamento que já chegou', () => {
    const linhas = linhasDaProducao(
      [servidor({ id: 's1', app_uuid: 'a1', lado: 'LD', quantidade: 0.25 })],
      [
        aparelho({ id: 'a1', syncStatus: 'SYNCED', lado: 'LD', equipamentoApelido: 'TP 02' }),
        aparelho({ id: 'a2', lado: 'LE', capturedAt: '2026-12-12T11:00:00.000Z' }),
      ],
    )
    expect(linhas.map((l) => [l.id, l.lado, l.envio, l.editavel])).toEqual([
      ['a1', 'LD', 'enviado', false],
      ['a2', 'LE', 'aguardando', true],
    ])
    expect(linhas[0]!.equipamento).toBe('TP 02')
  })
  it('o lançamento de outro aparelho entra como enviado, com o id do servidor', () => {
    const [l] = linhasDaProducao([servidor({ id: 's9', app_uuid: null, lado: 'CC' })], [])
    expect(l).toMatchObject({ id: 's9', lado: 'CC', envio: 'enviado', editavel: false, dia: '2026-12-10' })
  })
  it('o lançamento de outro aparelho mostra o trator que o servidor manda (no grupo, qual TP lançou)', () => {
    const [l] = linhasDaProducao(
      [servidor({ id: 's9', app_uuid: 'b1', lado: 'LD', equipamento: 'TP 01' })],
      [],
    )
    expect(l).toMatchObject({ id: 'b1', equipamento: 'TP 01', envio: 'enviado' })
  })
  it('o recusado mostra o motivo e continua editável; o excluído e o que está indo não', () => {
    const linhas = linhasDaProducao(
      [],
      [
        aparelho({ id: 'r', syncStatus: 'REJEITADA', failureReason: 'km fora do local' }),
        aparelho({ id: 'x', excluir: true }),
        aparelho({ id: 'i', syncStatus: 'SYNCING', capturedAt: '2026-12-12T12:00:00.000Z' }),
      ],
    )
    expect(linhas.map((l) => [l.id, l.envio, l.editavel, l.motivo])).toEqual([
      ['r', 'recusado', true, 'km fora do local'],
      ['i', 'aguardando', false, null],
    ])
  })
  it('fica na ordem em que foi lançado: o servidor primeiro, pelo dia', () => {
    const linhas = linhasDaProducao(
      [servidor({ id: 's2', data: '2026-12-11' }), servidor({ id: 's1', data: '2026-12-09' })],
      [aparelho({ id: 'a1' })],
    )
    expect(linhas.map((l) => l.id)).toEqual(['s1', 's2', 'a1'])
  })
})

describe('ladosQueFaltam', () => {
  const l = (lado: 'LD' | 'CC' | 'LE' | null, envio: 'enviado' | 'aguardando' | 'recusado' = 'enviado') => ({
    lado,
    envio,
  })
  it('lista os lados da tarefa sem lançamento', () => {
    expect(ladosQueFaltam(['LD', 'LE'], [])).toEqual(['LD', 'LE'])
    expect(ladosQueFaltam(['LD', 'LE'], [l('LD')])).toEqual(['LE'])
    expect(ladosQueFaltam(['LD', 'CC', 'LE'], [l('LE', 'aguardando'), l('LD')])).toEqual(['CC'])
    expect(ladosQueFaltam(['LD', 'LE'], [l('LD'), l('LE')])).toEqual([])
  })
  it('o lançamento recusado não conta como feito', () => {
    expect(ladosQueFaltam(['LD', 'LE'], [l('LD', 'recusado')])).toEqual(['LD', 'LE'])
  })
  it('tarefa de um lado só (ou sem lado) não cobra lado', () => {
    expect(ladosQueFaltam(['LD'], [])).toEqual([])
    expect(ladosQueFaltam(null, [])).toEqual([])
    expect(ladosQueFaltam([], [l(null)])).toEqual([])
  })
})

describe('totalLancado', () => {
  it('soma o que vale e ignora o recusado', () => {
    expect(
      totalLancado([
        { quantidade: 0.25, envio: 'enviado' },
        { quantidade: 0.5, envio: 'aguardando' },
        { quantidade: 9, envio: 'recusado' },
      ]),
    ).toBeCloseTo(0.75)
    expect(totalLancado([{ quantidade: null, envio: 'enviado' }])).toBeNull()
    expect(totalLancado([])).toBeNull()
  })
})

describe('resumoDosConcluidos', () => {
  const hoje = '2026-12-12T03:00:00.000Z'
  const r = (itemId: string, syncStatus: 'PENDING' | 'SYNCED' | 'REJEITADA', capturedAt: string, situacao = 'atendido') => ({
    itemId,
    situacao,
    capturedAt,
    syncStatus,
  })
  it('conta tarefas enviadas hoje e as que esperam a internet', () => {
    const resumo = resumoDosConcluidos(
      [
        r('a', 'SYNCED', '2026-12-12T10:00:00.000Z'),
        r('a', 'SYNCED', '2026-12-12T10:00:01.000Z'),
        r('b', 'SYNCED', '2026-12-11T10:00:00.000Z'),
        r('c', 'PENDING', '2026-12-12T11:00:00.000Z'),
        r('d', 'REJEITADA', '2026-12-12T11:00:00.000Z'),
        r('e', 'SYNCED', '2026-12-12T12:00:00.000Z', 'em_atendimento'),
      ],
      hoje,
    )
    expect(resumo).toEqual({ enviadosHoje: 1, aguardando: 1 })
    expect(textoDosConcluidos(resumo)).toBe('Enviados hoje: 1 · 1 aguardando envio')
  })
  it('a tarefa com um envio ainda na fila conta só como aguardando', () => {
    expect(
      resumoDosConcluidos(
        [r('a', 'SYNCED', '2026-12-12T10:00:00.000Z'), r('a', 'PENDING', '2026-12-12T10:05:00.000Z')],
        hoje,
      ),
    ).toEqual({ enviadosHoje: 0, aguardando: 1 })
  })
  it('sem nada, não há texto', () => {
    expect(textoDosConcluidos({ enviadosHoje: 0, aguardando: 0 })).toBeNull()
    expect(textoDosConcluidos({ enviadosHoje: 3, aguardando: 0 })).toBe('Enviados hoje: 3')
    expect(textoDosConcluidos({ enviadosHoje: 0, aguardando: 2 })).toBe('2 aguardando envio')
  })
})

describe('enviadosQuePodemSair', () => {
  const hoje = '2026-12-12T03:00:00.000Z'
  const l = (id: string, syncStatus: 'PENDING' | 'SYNCED' | 'REJEITADA' | 'FAILED', capturedAt: string, lastSyncAttempt: number | null) => ({
    id,
    syncStatus,
    capturedAt,
    lastSyncAttempt,
  })
  it('só o enviado, de antes de hoje, que a lista guardada já viu', () => {
    const saem = enviadosQuePodemSair(
      [
        l('ontem-visto', 'SYNCED', '2026-12-11T15:00:00.000Z', 100),
        l('ontem-nao-visto', 'SYNCED', '2026-12-11T15:00:00.000Z', 900),
        l('hoje', 'SYNCED', '2026-12-12T10:00:00.000Z', 100),
        l('na-fila', 'PENDING', '2026-12-01T10:00:00.000Z', 100),
        l('recusado', 'REJEITADA', '2026-12-01T10:00:00.000Z', 100),
        l('falhou', 'FAILED', '2026-12-01T10:00:00.000Z', 100),
        l('sem-hora', 'SYNCED', '2026-12-01T10:00:00.000Z', null),
      ],
      hoje,
      500,
    )
    expect(saem.map((x) => x.id)).toEqual(['ontem-visto'])
  })
})

describe('inicioDoDia', () => {
  it('é a meia-noite de hoje no fuso do aparelho', () => {
    const agora = new Date(2026, 11, 12, 15, 30, 10)
    expect(new Date(inicioDoDia(agora)).getTime()).toBe(new Date(2026, 11, 12).getTime())
  })
})

describe('produção sem tarefa', () => {
  const base: LancamentoComparavel = {
    id: 'novo',
    dt: '2026-12-12',
    servicoId: 's1',
    equipeId: 'e1',
    equipamentoId: null,
    localId: 't1',
    lado: 'LD',
    posicaoInicioM: 100200,
    posicaoFimM: 100900,
    capturedAt: '2026-12-12T10:00:00.000Z',
  }
  const feito = (m: Partial<LancamentoComparavel>): LancamentoComparavel => ({
    ...base,
    id: 'a',
    capturedAt: '2026-12-12T07:35:00.000Z',
    syncStatus: 'SYNCED',
    ...m,
  })

  it('o mesmo dia, serviço, equipe, lado e trecho é repetido, mesmo com outra quantidade', () => {
    expect(lancamentoRepetido(base, [feito({})])?.id).toBe('a')
    // ao metro: 100200,4 é o mesmo km
    expect(lancamentoRepetido(base, [feito({ posicaoInicioM: 100200.4 })])?.id).toBe('a')
  })

  it('outro lado, outro trecho, outro dia, outra equipe ou outro trator não é repetido', () => {
    expect(lancamentoRepetido(base, [feito({ lado: 'LE' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ posicaoFimM: 101500 })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ dt: '2026-12-11' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ equipeId: 'e2' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ equipamentoId: 'tp1' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ servicoId: 's2' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ localId: 't2' })])).toBeNull()
  })

  it('o próprio lançamento reaberto, o recusado e o excluído não contam', () => {
    expect(lancamentoRepetido(base, [feito({ id: 'novo' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ syncStatus: 'REJEITADA' })])).toBeNull()
    expect(lancamentoRepetido(base, [feito({ excluir: true })])).toBeNull()
  })

  it('sem local nem km (serviço por quantidade), o mesmo serviço no dia é repetido; devolve o mais recente', () => {
    const semLugar = { ...base, localId: null, lado: null, posicaoInicioM: null, posicaoFimM: null }
    const r = lancamentoRepetido(semLugar, [
      feito({ id: 'cedo', localId: null, lado: null, posicaoInicioM: null, posicaoFimM: null }),
      feito({
        id: 'tarde',
        localId: null,
        lado: null,
        posicaoInicioM: null,
        posicaoFimM: null,
        capturedAt: '2026-12-12T09:10:00.000Z',
      }),
    ])
    expect(r?.id).toBe('tarde')
    // com km de um lado e sem km do outro não é o mesmo
    expect(lancamentoRepetido(semLugar, [feito({ localId: null, lado: null })])).toBeNull()
  })

  it('o lançamento da demanda e o do trecho programado não são produção sem tarefa', () => {
    const fila = [
      { id: 'solto' },
      { id: 'da-demanda' },
      { id: 'do-trecho', programacaoItemId: 'trecho-1' },
      { id: 'outro-solto', programacaoItemId: null },
    ]
    expect(lancamentosSemTarefa(fila, new Set(['da-demanda'])).map((p) => p.id)).toEqual(['solto', 'outro-solto'])
  })

  it('o lançamento de uma tarefa em andamento iniciada pela equipe aparece na tela dela, não na produção sem tarefa', () => {
    const fila = [{ id: 'solto' }, { id: 'da-tarefa', execucaoId: 'x1' }, { id: 'outro', execucaoId: null }]
    expect(lancamentosSemTarefa(fila, new Set()).map((p) => p.id)).toEqual(['solto', 'outro'])
  })

  it('contador: enviados hoje e aguardando; o recusado e o excluído ficam de fora', () => {
    const hoje = '2026-12-12T03:00:00.000Z'
    expect(
      resumoDosLancamentos(
        [
          { capturedAt: '2026-12-12T08:00:00.000Z', syncStatus: 'SYNCED' },
          { capturedAt: '2026-12-11T08:00:00.000Z', syncStatus: 'SYNCED' },
          { capturedAt: '2026-12-12T09:00:00.000Z', syncStatus: 'PENDING' },
          { capturedAt: '2026-12-11T09:00:00.000Z', syncStatus: 'FAILED' },
          { capturedAt: '2026-12-12T09:30:00.000Z', syncStatus: 'REJEITADA' },
          { capturedAt: '2026-12-12T09:40:00.000Z', syncStatus: 'PENDING', excluir: true },
        ],
        hoje,
      ),
    ).toEqual({ enviadosHoje: 1, aguardando: 2 })
  })

  it('limpeza: sai o enviado antigo sem nada que dependa dele', () => {
    const linha = (id: string, dt: string, m: Record<string, unknown> = {}) => ({
      id,
      dt,
      capturedAt: `${dt}T12:00:00.000Z`,
      syncStatus: 'SYNCED' as const,
      ...m,
    })
    const saem = producaoQuePodeSair(
      [
        linha('velho', '2026-11-20'),
        linha('recente', '2026-12-05'),
        linha('velho-na-fila', '2026-11-20', { syncStatus: 'FAILED' }),
        linha('velho-com-foto', '2026-11-20'),
        // dia antigo lançado há pouco ("ontem" não: um acerto de semanas atrás gravado agora)
        linha('dia-velho-gravado-agora', '2026-11-20', { capturedAt: '2026-12-11T12:00:00.000Z' }),
        linha('velho-excluindo', '2026-11-20', { excluir: true }),
      ],
      '2026-11-28',
      '2026-11-28T03:00:00.000Z',
      new Set(['velho-com-foto']),
    )
    expect(saem.map((l) => l.id)).toEqual(['velho'])
  })
})

describe('o trecho programado', () => {
  const trecho = {
    quantidade_prevista: 3.4,
    quantidade_executada: 0.9,
    servico: { unidade: 'ha' },
    producoes: [{ id: 'srv-1', app_uuid: 'a1' }],
  }

  it('o avanço é o que o servidor conta mais o que o aparelho lançou e o servidor ainda não devolveu', () => {
    const a = avancoDoTrecho(trecho, [
      // já está na conta do servidor
      { id: 'a1', quantidade: 0.9, envio: 'enviado' },
      // na fila do aparelho
      { id: 'a2', quantidade: 0.6, envio: 'aguardando' },
    ])
    expect(a).toMatchObject({ previsto: 3.4, executado: 1.5, unidade: 'ha' })
    expect(Math.round(a.percentual!)).toBe(44)
  })

  it('o lançamento que subiu depois da última leitura da programação ainda conta pelo aparelho', () => {
    const a = avancoDoTrecho(trecho, [
      { id: 'a1', quantidade: 0.9, envio: 'enviado' },
      { id: 'a3', quantidade: 0.5, envio: 'enviado' },
    ])
    expect(a.executado).toBe(1.4)
  })

  it('o recusado não conta, e o avanço não passa de 100%', () => {
    expect(avancoDoTrecho(trecho, [{ id: 'x', quantidade: 2, envio: 'recusado' }]).executado).toBe(
      0.9,
    )
    expect(
      avancoDoTrecho(trecho, [{ id: 'x', quantidade: 9, envio: 'aguardando' }]).percentual,
    ).toBe(100)
  })

  it('sem quantidade prevista não há percentual: só o que foi lançado', () => {
    const a = avancoDoTrecho(
      { quantidade_prevista: null, quantidade_executada: 2, servico: { unidade: 'un' } },
      [{ id: 'x', quantidade: 3, envio: 'aguardando' }],
    )
    expect(a).toEqual({ previsto: null, executado: 5, unidade: 'un', percentual: null })
    // a programação guardada antes da 0114 não traz nada disso
    expect(avancoDoTrecho({}, [])).toEqual({
      previsto: null,
      executado: 0,
      unidade: null,
      percentual: null,
    })
  })

  it('por fazer: fora o que o servidor deu como concluído e o que a equipe concluiu neste aparelho', () => {
    const itens = [{ id: 't1' }, { id: 't2', concluido: true }, { id: 't3' }, { id: 't4' }]
    const feitos = [
      { itemId: 't3', syncStatus: 'PENDING' as const },
      // a conclusão recusada devolve o trecho para a lista
      { itemId: 't4', syncStatus: 'REJEITADA' as const },
    ]
    expect(trechosPorFazer(itens, feitos).map((i) => i.id)).toEqual(['t1', 't4'])
    expect(trechosPorFazer(itens, []).map((i) => i.id)).toEqual(['t1', 't3', 't4'])
  })
})
