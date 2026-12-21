import { describe, expect, it, vi } from 'vitest'

vi.mock('@/core/db/dexie', () => ({ db: {} }))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {}, catalogEndpoints: {} }))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: {} }))

import type { OutExecucao } from '@/core/db/entities'
import { paraDto } from './execucaoSync'
import { fotoDeTarefaEmAndamento, guardaDepoisDeEnviar } from './fotoSync'

const execucao = (p: Partial<OutExecucao> = {}): OutExecucao => ({
  id: 'x1',
  obraId: 'o1',
  equipeId: 'e1',
  equipeNome: 'Roçada mecanizada TP 01',
  equipamentoId: 'q1',
  origem: 'avulsa',
  demandaItemId: null,
  programacaoItemId: null,
  servicoId: 's1',
  servicoNome: 'Roçada mecanizada',
  rotulo: 'Roçada mecanizada',
  trechoId: 't1',
  posicaoInicioM: 196400,
  localTexto: 'BR-452 km 196,4',
  lat: -16.7,
  lng: -49.3,
  iniciadaEm: '2026-12-18T10:00:00.000Z',
  pausas: [{ de: '2026-12-18T12:00:00.000Z', ate: '2026-12-18T13:00:00.000Z' }],
  finalizadaEm: null,
  canceladaEm: null,
  atualizadaEm: '2026-12-18T13:00:00.000Z',
  capturedAt: '2026-12-18T10:00:00.000Z',
  cadastradorNome: 'TP 01',
  syncStatus: 'PENDING',
  ...p,
})

describe('envio da tarefa em andamento', () => {
  it('vai com a equipe, o equipamento, o início, as pausas e os lançamentos e fotos pelo app_uuid', () => {
    expect(paraDto(execucao(), { producoes: ['p1', 'p2'], fotos: ['f1'] })).toEqual({
      id: 'x1',
      obra_id: 'o1',
      equipe_id: 'e1',
      equipamento_id: 'q1',
      origem: 'avulsa',
      demanda_item_id: null,
      programacao_item_id: null,
      item_orcamentario_id: 's1',
      trecho_id: 't1',
      posicao_inicio_m: 196400,
      local_texto: 'BR-452 km 196,4',
      lat: -16.7,
      lng: -49.3,
      iniciada_em: '2026-12-18T10:00:00.000Z',
      pausas: [{ de: '2026-12-18T12:00:00.000Z', ate: '2026-12-18T13:00:00.000Z' }],
      finalizada_em: null,
      cancelada_em: null,
      atualizada_em: '2026-12-18T13:00:00.000Z',
      producoes: ['p1', 'p2'],
      fotos: ['f1'],
    })
  })

  it('sem o local, o km inicial não vai', () => {
    const dto = paraDto(execucao({ trechoId: null, posicaoInicioM: 196400 }), { producoes: [], fotos: [] })
    expect(dto.trecho_id).toBeNull()
    expect(dto.posicao_inicio_m).toBeNull()
  })
})

describe('a foto da tarefa em andamento fica no aparelho para compartilhar', () => {
  const abertas = {
    demandas: new Set(['d1']),
    trechos: new Set(['t1']),
    execucoes: new Set(['x1']),
  }
  it('fica enquanto a tarefa está aberta, seja de demanda, de trecho ou iniciada pela equipe', () => {
    expect(fotoDeTarefaEmAndamento({ demandaItemId: 'd1', programacaoItemId: null, execucaoId: null }, abertas)).toBe(true)
    expect(fotoDeTarefaEmAndamento({ demandaItemId: null, programacaoItemId: 't1', execucaoId: null }, abertas)).toBe(true)
    expect(fotoDeTarefaEmAndamento({ demandaItemId: null, programacaoItemId: null, execucaoId: 'x1' }, abertas)).toBe(true)
  })
  it('a foto de outra tarefa, ou sem tarefa, não fica por isso', () => {
    expect(fotoDeTarefaEmAndamento({ demandaItemId: 'd9', programacaoItemId: null, execucaoId: null }, abertas)).toBe(false)
    expect(fotoDeTarefaEmAndamento({ demandaItemId: null, programacaoItemId: null, execucaoId: null }, abertas)).toBe(false)
  })
  it('depois de finalizada, a foto ainda fica alguns dias', () => {
    const agora = new Date('2026-12-18T12:00:00.000Z').getTime()
    const foto = { demandaItemId: null, programacaoItemId: null, jornadaId: null, execucaoId: 'x1' }
    expect(guardaDepoisDeEnviar({ ...foto, capturedAt: '2026-12-17T12:00:00.000Z' }, agora)).toBe(true)
    expect(guardaDepoisDeEnviar({ ...foto, capturedAt: '2026-12-10T12:00:00.000Z' }, agora)).toBe(false)
  })
})
