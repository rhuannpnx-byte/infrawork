/** Prazo na tela (contagem, estado, indicadores) e a resposta do item (texto para colar e km na ordem do pedido). */
import { describe, expect, it } from 'vitest'
import {
  atendidoNoPeriodo,
  contagemRegressiva,
  dataHoraBR,
  duracao,
  estadoPrazo,
  indicadores,
  paraCampoDataHora,
  prazoBR
} from './prazo'
import { itemParaResposta, kmDoItem, textoResposta, type ItemParaResposta } from './resposta'

const AGORA = Date.parse('2026-11-10T15:00:00Z') // 10/11/2026 12:00 em Brasília

type ItemTeste = ItemParaResposta & { fotos_correcao: number }

const item = (x: Partial<ItemTeste> = {}): ItemTeste => ({
  tipo_nome: 'TRO',
  numero: '22712026',
  ordem: 2,
  grupo: 'Equipe Roçada',
  equipe_nome: null,
  frente_nome: null,
  trecho_id: 'l-452',
  trecho_nome: 'BR-452',
  local_texto: 'BR 452',
  lado: 'LE' as const,
  lado_rotulo: 'Oeste',
  lado_texto: 'OESTE',
  posicao_inicio_m: 187800,
  posicao_fim_m: 187900,
  km_texto: '187,9 a 187,8',
  elemento: 'VEGETAÇÃO ALTA',
  acao: 'ROÇAR',
  detalhe: null,
  extras: null,
  prazo_efetivo: '2026-11-12T02:59:59+00:00',
  situacao: 'aberto' as const,
  atendido_em: null,
  fotos_correcao: 0,
  ...x
})

const LOCAIS = [
  {
    id: 'l-452',
    unidade_espaco_padrao: 'km' as const,
    marcador_valor_inicial: 0,
    geometry_sentido: 'natural' as const
  }
]

describe('prazo na tela', () => {
  it('atendido no período: o dia vale no horário de Brasília e as pontas vazias não limitam', () => {
    // 15/12 01:30 UTC = 14/12 22:30 em Brasília
    expect(atendidoNoPeriodo('2026-12-15T01:30:00Z', '2026-12-14', '2026-12-14')).toBe(true)
    expect(atendidoNoPeriodo('2026-12-15T03:30:00Z', '2026-12-14', '2026-12-14')).toBe(false)
    expect(atendidoNoPeriodo('2026-12-14T03:00:00Z', '2026-12-14', '2026-12-14')).toBe(true)
    expect(atendidoNoPeriodo('2026-12-14T02:59:00Z', '2026-12-14', '2026-12-14')).toBe(false)
    expect(atendidoNoPeriodo('2026-12-20T12:00:00Z', '2026-12-14', null)).toBe(true)
    expect(atendidoNoPeriodo('2026-12-10T12:00:00Z', null, '2026-12-14')).toBe(true)
    expect(atendidoNoPeriodo('2026-12-10T12:00:00Z', '2026-12-14', null)).toBe(false)
    expect(atendidoNoPeriodo(null, '2026-12-14', '2026-12-14')).toBe(false)
  })

  it('estado do prazo: vencido, vencendo em 6 h, no prazo, sem prazo, atendido no prazo e fora', () => {
    expect(estadoPrazo(item({ prazo_efetivo: '2026-11-10T14:00:00Z' }), AGORA)).toBe('vencido')
    expect(estadoPrazo(item({ prazo_efetivo: '2026-11-10T20:00:00Z' }), AGORA)).toBe('vencendo')
    expect(estadoPrazo(item({ prazo_efetivo: '2026-11-10T21:00:01Z' }), AGORA)).toBe('no_prazo')
    expect(estadoPrazo(item({ prazo_efetivo: null }), AGORA)).toBe('sem_prazo')
    expect(
      estadoPrazo(item({ situacao: 'atendido', atendido_em: '2026-11-11T10:00:00Z' }), AGORA)
    ).toBe('atendido_no_prazo')
    expect(
      estadoPrazo(item({ situacao: 'atendido', atendido_em: '2026-11-13T10:00:00Z' }), AGORA)
    ).toBe('atendido_fora')
    expect(estadoPrazo(item({ situacao: 'cancelado' }), AGORA)).toBe('cancelado')
  })

  it('contagem regressiva e durações', () => {
    expect(duracao(5 * 3600_000 + 20 * 60_000)).toBe('5 h 20 min')
    expect(duracao(2 * 86400_000)).toBe('2 d')
    expect(duracao(12 * 60_000)).toBe('12 min')
    expect(contagemRegressiva('2026-11-10T20:20:00Z', AGORA)).toBe('vence em 5 h 20 min')
    expect(contagemRegressiva('2026-11-08T15:00:00Z', AGORA)).toBe('vencido há 2 d')
    expect(contagemRegressiva(null, AGORA)).toBeNull()
  })

  it('indicadores: pendentes, vencidos, vencendo, atendidos no prazo, fora e sem foto', () => {
    const r = indicadores(
      [
        item({ prazo_efetivo: '2026-11-10T14:00:00Z' }),
        item({ situacao: 'em_atendimento', prazo_efetivo: '2026-11-10T16:00:00Z' }),
        item({ prazo_efetivo: '2026-11-20T16:00:00Z' }),
        item({ situacao: 'atendido', atendido_em: '2026-11-11T10:00:00Z', fotos_correcao: 1 }),
        item({ situacao: 'atendido', atendido_em: '2026-11-13T10:00:00Z', fotos_correcao: 0 }),
        item({ situacao: 'cancelado' })
      ],
      AGORA
    )
    expect(r).toEqual({
      pendentes: 3,
      vencidos: 1,
      vencendo: 1,
      atendidosNoPrazo: 1,
      atendidosForaDoPrazo: 1,
      atendidosSemFoto: 1
    })
  })

  it('datas no horário de Brasília; prazo do dia todo sem a hora', () => {
    expect(dataHoraBR('2026-11-12T02:59:59+00:00')).toBe('11/11/2026 23:59')
    expect(prazoBR('2026-11-12T02:59:59+00:00')).toBe('11/11/2026')
    expect(prazoBR('2026-11-10T13:00:00Z')).toBe('10/11/2026 10:00')
    expect(paraCampoDataHora('2026-10-27T11:00:00Z')).toBe('2026-10-27T08:00')
  })
})

describe('resposta do item', () => {
  it('km pela posição, na ordem em que o pedido veio (do maior para o menor)', () => {
    expect(kmDoItem(item(), LOCAIS)).toEqual({
      ini: 187.9,
      fim: 187.8,
      texto: '187,9 a 187,8',
      invertido: true
    })
    expect(kmDoItem(item({ km_texto: '187,8 a 187,9' }), LOCAIS)).toEqual({
      ini: 187.8,
      fim: 187.9,
      texto: '187,8 a 187,9'
    })
    expect(
      kmDoItem(item({ trecho_id: null, posicao_inicio_m: null, km_texto: '82' }), LOCAIS)
    ).toEqual({
      ini: null,
      fim: null,
      texto: '82'
    })
  })

  it('texto para colar: tipo, número, item, local, km, lado, o quê e o atendimento', () => {
    expect(
      textoResposta(item({ situacao: 'atendido', atendido_em: '2026-10-29T13:30:00Z' }), LOCAIS)
    ).toBe(
      'TRO 22712026 · item 2 · BR-452 km 187,9 a 187,8 Oeste · VEGETAÇÃO ALTA — ROÇAR · atendido em 29/10/2026 10:30'
    )
    expect(
      textoResposta(
        item({
          trecho_id: null,
          trecho_nome: null,
          lado: null,
          lado_texto: 'NÃO CONSTA',
          km_texto: '82',
          acao: null
        }),
        LOCAIS
      )
    ).toBe('TRO 22712026 · item 2 · BR 452 km 82 NÃO CONSTA · VEGETAÇÃO ALTA · aberto')
  })

  it('item no formato da planilha: o grupo como veio, o sentido como veio, o km do pedido', () => {
    const r = itemParaResposta(item(), LOCAIS, { evidencias: [], correcoes: [] })
    expect(r).toMatchObject({
      grupo: 'Equipe Roçada',
      rodovia: 'BR 452',
      sentido: 'OESTE',
      km_inicial: 187.9,
      km_final: 187.8,
      numero: '22712026'
    })
    expect(
      itemParaResposta(item({ grupo: null, equipe_nome: 'Roçada 1', lado_texto: null }), LOCAIS, {
        evidencias: [],
        correcoes: []
      })
    ).toMatchObject({
      grupo: 'Roçada 1',
      sentido: 'OESTE'
    })
  })
})
