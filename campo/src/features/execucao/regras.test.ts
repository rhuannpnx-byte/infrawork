import { describe, expect, it } from 'vitest'
import type { OutExecucao } from '@/core/db/entities'
import type { ExecucaoDto } from '@/types/execucao'
import {
  comPausaAutomatica,
  daTarefa,
  duracaoPorExtenso,
  execucoesAbertas,
  limiteDoTrecho,
  pausar,
  pausasDaEquipe,
  relogio,
  retomar,
  situacaoDaExecucao,
  telaDaExecucao,
  tempoEfetivoMs,
} from './regras'

// horários locais do aparelho (a regra do fim do expediente é pelo relógio de quem está na obra)
const em = (dia: number, h: number, min = 0) => new Date(2026, 11, dia, h, min, 0, 0)
const iso = (dia: number, h: number, min = 0) => em(dia, h, min).toISOString()
const H = 3_600_000

const exec = (p: Partial<OutExecucao> = {}): OutExecucao => ({
  id: 'e1',
  obraId: 'o1',
  equipeId: 'q1',
  equipeNome: 'Roçada 01',
  equipamentoId: null,
  origem: 'avulsa',
  demandaItemId: null,
  programacaoItemId: null,
  servicoId: 's1',
  servicoNome: 'Roçada mecanizada',
  rotulo: 'Roçada mecanizada',
  trechoId: null,
  posicaoInicioM: null,
  localTexto: null,
  lat: null,
  lng: null,
  iniciadaEm: iso(18, 8),
  pausas: [],
  finalizadaEm: null,
  canceladaEm: null,
  atualizadaEm: iso(18, 8),
  capturedAt: iso(18, 8),
  cadastradorNome: 'Equipe',
  syncStatus: 'PENDING',
  ...p,
})

describe('tempo efetivo da tarefa', () => {
  it('desconta as pausas e para na finalização', () => {
    const e = exec({ pausas: [{ de: iso(18, 10), ate: iso(18, 10, 30) }], finalizadaEm: iso(18, 12) })
    expect(tempoEfetivoMs(e, em(18, 15).getTime())).toBe(3.5 * H)
    expect(situacaoDaExecucao(e)).toBe('finalizada')
  })

  it('em andamento conta até agora; pausada, até a pausa', () => {
    expect(tempoEfetivoMs(exec(), em(18, 9, 15).getTime())).toBe(1.25 * H)
    const pausada = exec({ pausas: [{ de: iso(18, 9) }] })
    expect(tempoEfetivoMs(pausada, em(18, 11).getTime())).toBe(1 * H)
    expect(situacaoDaExecucao(pausada)).toBe('pausada')
  })

  it('quem esqueceu de pausar não soma além do fim do expediente', () => {
    const e = exec({ iniciadaEm: iso(18, 16), finalizadaEm: iso(19, 9) })
    expect(tempoEfetivoMs(e, em(19, 10).getTime())).toBe(2 * H)
  })

  it('a pausa automática do fim do expediente e a retomada no dia seguinte', () => {
    const e = exec({
      iniciadaEm: iso(18, 16),
      pausas: [{ de: iso(18, 18), ate: iso(19, 7), motivo: 'fim_expediente' }],
      finalizadaEm: iso(19, 9),
    })
    expect(tempoEfetivoMs(e, em(19, 10).getTime())).toBe(4 * H)
    expect(pausasDaEquipe(e.pausas)).toBe(0)
  })

  it('o serviço que começa depois do expediente conta até a meia-noite', () => {
    expect(limiteDoTrecho(em(18, 20).getTime())).toBe(em(19, 0).getTime())
    const e = exec({ iniciadaEm: iso(18, 20), finalizadaEm: iso(18, 23) })
    expect(tempoEfetivoMs(e, em(19, 1).getTime())).toBe(3 * H)
  })
})

describe('pausar, retomar e a pausa automática', () => {
  it('pausar abre uma pausa e retomar a fecha; repetir não duplica', () => {
    const p1 = pausar([], em(18, 10).getTime())
    expect(p1).toEqual([{ de: iso(18, 10) }])
    expect(pausar(p1, em(18, 10, 5).getTime())).toBe(p1)
    const p2 = retomar(p1, em(18, 10, 20).getTime())
    expect(p2).toEqual([{ de: iso(18, 10), ate: iso(18, 10, 20) }])
    expect(retomar(p2, em(18, 11).getTime())).toBe(p2)
  })

  it('a tarefa que passou do fim do expediente ganha a pausa automática, aberta', () => {
    const e = exec({ iniciadaEm: iso(18, 15) })
    expect(comPausaAutomatica(e, em(18, 17, 59).getTime())).toBe(e.pausas)
    expect(comPausaAutomatica(e, em(19, 7).getTime())).toEqual([{ de: iso(18, 18), motivo: 'fim_expediente' }])
    // já pausada, finalizada: nada a fazer
    const pausada = exec({ iniciadaEm: iso(18, 15), pausas: [{ de: iso(18, 17) }] })
    expect(comPausaAutomatica(pausada, em(19, 7).getTime())).toBe(pausada.pausas)
    const finalizada = exec({ iniciadaEm: iso(18, 15), finalizadaEm: iso(18, 17) })
    expect(comPausaAutomatica(finalizada, em(19, 7).getTime())).toBe(finalizada.pausas)
  })
})

describe('textos do tempo', () => {
  it('cronômetro e por extenso', () => {
    expect(relogio(1 * H + 23 * 60_000 + 45_000)).toBe('01:23:45')
    expect(relogio(-5)).toBe('00:00:00')
    expect(duracaoPorExtenso(20_000)).toBe('menos de 1 min')
    expect(duracaoPorExtenso(45 * 60_000)).toBe('45 min')
    expect(duracaoPorExtenso(2 * H)).toBe('2 h')
    expect(duracaoPorExtenso(1 * H + 23 * 60_000)).toBe('1 h 23 min')
  })
})

describe('tarefas em andamento do aparelho e do servidor', () => {
  const dto = (p: Partial<ExecucaoDto> = {}): ExecucaoDto => ({
    id: 'e2',
    obra_id: 'o1',
    equipe_id: 'q1',
    equipe_nome: 'Roçada 01',
    equipamento_id: null,
    origem: 'avulsa',
    demanda_item_id: null,
    programacao_item_id: null,
    item_orcamentario_id: 's1',
    servico_nome: 'Roçada mecanizada',
    trecho_id: null,
    posicao_inicio_m: null,
    local_texto: null,
    lat: null,
    lng: null,
    iniciada_em: iso(18, 7),
    pausas: [],
    finalizada_em: null,
    cancelada_em: null,
    atualizada_em: iso(18, 7),
    ...p,
  })

  it('junta as do aparelho com as iniciadas em outro aparelho, da mais antiga para a mais nova', () => {
    const r = execucoesAbertas([exec(), exec({ id: 'e3', finalizadaEm: iso(18, 9) })], [dto()])
    expect(r.map((x) => x.id)).toEqual(['e2', 'e1'])
    expect(r[0]!.syncStatus).toBe('SYNCED')
    expect(r[0]!.rotulo).toBe('Roçada mecanizada')
  })

  it('a do aparelho vale sobre a do servidor, a não ser que já tenha subido e a do servidor seja mais nova', () => {
    const pausadaLa = dto({ id: 'e1', pausas: [{ de: iso(18, 9) }], atualizada_em: iso(18, 9) })
    expect(execucoesAbertas([exec()], [pausadaLa])[0]!.pausas).toEqual([])
    const enviada = exec({ syncStatus: 'SYNCED' })
    expect(execucoesAbertas([enviada], [pausadaLa])[0]!.pausas).toEqual([{ de: iso(18, 9) }])
  })

  it('a execução pertence a uma tarefa e leva à tela dela', () => {
    const daDemanda = exec({ origem: 'demanda', demandaItemId: 'i1' })
    expect(daTarefa(daDemanda, { origem: 'demanda', id: 'i1' })).toBe(true)
    expect(daTarefa(daDemanda, { origem: 'demanda', id: 'i2' })).toBe(false)
    const doTrecho = exec({ origem: 'programacao', programacaoItemId: 't1', equipeId: 'q1' })
    expect(daTarefa(doTrecho, { origem: 'programacao', id: 't1', equipeId: 'q2' })).toBe(false)
    expect(daTarefa(doTrecho, { origem: 'programacao', id: 't1', equipeId: 'q1' })).toBe(true)
    expect(telaDaExecucao(daDemanda)).toBe('/demandas/i1')
    expect(telaDaExecucao(doTrecho)).toBe('/programacao/t1')
    expect(telaDaExecucao(exec())).toBe('/execucao/e1')
  })
})
