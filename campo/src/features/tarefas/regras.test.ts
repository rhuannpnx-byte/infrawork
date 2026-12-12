import { describe, expect, it } from 'vitest'
import {
  TEXTO_DO_ENVIO,
  enviadosQuePodemSair,
  envioDaTarefa,
  inicioDoDia,
  ladosQueFaltam,
  linhasDaProducao,
  oQueFaltaParaConcluir,
  passoAtual,
  resumoDosConcluidos,
  textoDosConcluidos,
  totalLancado,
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
