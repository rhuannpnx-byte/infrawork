import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DemandaRegistroDto } from '@/types/demandas'

/**
 * Um servidor de mentira com a regra de `campo_sync_demanda` que importa aqui: o item guarda o último app_uuid
 * aplicado; o mesmo app_uuid de novo é aceito sem mudar nada; o item cancelado recusa; o lançamento ligado tem de ter
 * chegado. `falharDepoisDeAplicar` simula a resposta que se perde no caminho (o servidor gravou, o aparelho não soube).
 */
const servidor = vi.hoisted(() => ({
  itens: new Map<string, { situacao: string; app_uuid: string | null; atendido_em: string | null; aplicacoes: number }>(),
  producoes: new Set<string>(),
  chamadas: [] as DemandaRegistroDto[][],
  falharDepoisDeAplicar: false,
  offline: false,
}))

vi.mock('@/core/api/endpoints', () => ({
  syncEndpoints: {
    demandas: vi.fn(async (registros: DemandaRegistroDto[]) => {
      const { ApiError } = await import('@/core/api/fetchClient')
      if (servidor.offline) throw new ApiError(0, 'Sem conexão com o servidor')
      servidor.chamadas.push(registros)
      const aceitos: string[] = []
      const rejeitados: { app_uuid: string; motivo: string }[] = []
      for (const r of registros) {
        const it = servidor.itens.get(r.item_id)
        if (!it) {
          rejeitados.push({ app_uuid: r.app_uuid, motivo: 'Item de demanda não encontrado' })
          continue
        }
        if (it.app_uuid === r.app_uuid) {
          aceitos.push(r.app_uuid)
          continue
        }
        if (it.situacao === 'cancelado') {
          rejeitados.push({ app_uuid: r.app_uuid, motivo: 'O item foi cancelado pelo escritório' })
          continue
        }
        if (r.producao_app_uuid && !servidor.producoes.has(r.producao_app_uuid)) {
          rejeitados.push({ app_uuid: r.app_uuid, motivo: 'O lançamento ligado ainda não chegou: envie a produção antes' })
          continue
        }
        if (r.situacao === 'atendido' && it.situacao !== 'atendido') it.atendido_em = r.atendido_em ?? 'agora'
        it.situacao = r.situacao
        it.app_uuid = r.app_uuid
        it.aplicacoes++
        aceitos.push(r.app_uuid)
      }
      if (servidor.falharDepoisDeAplicar) {
        servidor.falharDepoisDeAplicar = false
        throw new ApiError(0, 'Tempo esgotado')
      }
      return { aceitos, rejeitados }
    }),
  },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: { markTokenExpired: vi.fn() } }))

import { db } from '@/core/db/dexie'
import type { OutDemanda } from '@/core/db/entities'
import { ESPERA_MAXIMA_MS, paraDto, pushDemandaOutbox, selecionarParaEnvio } from './demandaSync'

const AGORA = new Date('2026-12-01T12:00:00.000Z').getTime()
const reg = (p: Partial<OutDemanda> & Pick<OutDemanda, 'id'>): OutDemanda => ({
  obraId: 'o1',
  itemId: 'i1',
  situacao: 'atendido',
  atendidoEm: '2026-12-01T11:00:00.000Z',
  obs: null,
  producaoAppUuid: null,
  rotulo: 'TRO 1 · item 1',
  resumo: null,
  capturedAt: '2026-12-01T11:00:00.000Z',
  cadastradorNome: 'Apontador',
  syncStatus: 'PENDING',
  ...p,
})
const ctx = (p: Partial<Parameters<typeof selecionarParaEnvio>[1]> = {}) => ({
  producoesEnviadas: new Set<string>(),
  fotosPorItem: new Map(),
  agora: AGORA,
  ...p,
})

describe('o que vai e o que espera', () => {
  it('na ordem em que foi gravado; o que liga um lançamento espera o lançamento chegar', () => {
    const r = selecionarParaEnvio(
      [
        reg({ id: 'b', itemId: 'i2', capturedAt: '2026-12-01T11:05:00.000Z' }),
        reg({ id: 'a', itemId: 'i1', situacao: 'em_atendimento', capturedAt: '2026-12-01T11:00:00.000Z', producaoAppUuid: 'p1' }),
        reg({ id: 'c', itemId: 'i1', capturedAt: '2026-12-01T11:10:00.000Z' }),
      ],
      ctx(),
    )
    // o "atendido" do mesmo item espera junto (não pode chegar antes do registro anterior)
    expect(r.enviar.map((x) => x.id)).toEqual(['b'])
    expect(r.retidos).toEqual([
      { id: 'a', motivo: 'producao' },
      { id: 'c', motivo: 'anterior' },
    ])
    const comProducao = selecionarParaEnvio(
      [reg({ id: 'a', situacao: 'em_atendimento', producaoAppUuid: 'p1' }), reg({ id: 'c', capturedAt: '2026-12-01T11:10:00.000Z' })],
      ctx({ producoesEnviadas: new Set(['p1']) }),
    )
    expect(comProducao.enviar.map((x) => x.id)).toEqual(['a', 'c'])
  })

  it('o "atendido" espera as fotos da correção do item na fila; o "em atendimento" não', () => {
    const fotos = new Map([['i1', ['SYNCED', 'PENDING'] as const]])
    const r = selecionarParaEnvio(
      [reg({ id: 'a', situacao: 'em_atendimento', atendidoEm: null }), reg({ id: 'b', capturedAt: '2026-12-01T11:10:00.000Z' })],
      ctx({ fotosPorItem: fotos as never }),
    )
    expect(r.enviar.map((x) => x.id)).toEqual(['a'])
    expect(r.retidos).toEqual([{ id: 'b', motivo: 'fotos' }])
    const todasEnviadas = new Map([['i1', ['SYNCED'] as const]])
    expect(selecionarParaEnvio([reg({ id: 'b' })], ctx({ fotosPorItem: todasEnviadas as never })).enviar).toHaveLength(1)
  })

  it('depois de um dia esperando, vai assim mesmo (o servidor diz o que falta)', () => {
    const velho = reg({ id: 'a', producaoAppUuid: 'p1', capturedAt: new Date(AGORA - ESPERA_MAXIMA_MS - 1).toISOString() })
    expect(selecionarParaEnvio([velho], ctx()).enviar.map((x) => x.id)).toEqual(['a'])
  })

  it('o registro: a observação e o lançamento só quando existem; a hora do atendimento só no atendido', () => {
    expect(paraDto(reg({ id: 'a', situacao: 'em_atendimento', atendidoEm: null }))).toEqual({
      app_uuid: 'a',
      item_id: 'i1',
      obra_id: 'o1',
      situacao: 'em_atendimento',
    })
    expect(paraDto(reg({ id: 'b', obs: '  Roçado  ', producaoAppUuid: 'p1' }))).toEqual({
      app_uuid: 'b',
      item_id: 'i1',
      obra_id: 'o1',
      situacao: 'atendido',
      atendido_em: '2026-12-01T11:00:00.000Z',
      obs: 'Roçado',
      producao_app_uuid: 'p1',
    })
  })
})

describe('envio da fila (idempotente pelo app_uuid)', () => {
  beforeEach(async () => {
    await db.out_demanda.clear()
    await db.out_producao.clear()
    await db.out_foto.clear()
    servidor.itens.clear()
    servidor.producoes.clear()
    servidor.chamadas.length = 0
    servidor.falharDepoisDeAplicar = false
    servidor.offline = false
    servidor.itens.set('i1', { situacao: 'aberto', app_uuid: null, atendido_em: null, aplicacoes: 0 })
    servidor.itens.set('i2', { situacao: 'cancelado', app_uuid: null, atendido_em: null, aplicacoes: 0 })
  })

  it('aceito vira enviado e não vai de novo; recusado guarda o motivo (item cancelado pelo escritório)', async () => {
    await db.out_demanda.bulkAdd([
      reg({ id: 'a', capturedAt: '2026-12-01T11:00:00.000Z' }),
      reg({ id: 'b', itemId: 'i2', capturedAt: '2026-12-01T11:01:00.000Z' }),
    ])
    const r = await pushDemandaOutbox()
    expect(r).toMatchObject({ attempted: 2, accepted: 1, rejected: 1, obras: ['o1'] })
    expect((await db.out_demanda.get('a'))?.syncStatus).toBe('SYNCED')
    expect(await db.out_demanda.get('b')).toMatchObject({
      syncStatus: 'REJEITADA',
      failureReason: 'O item foi cancelado pelo escritório',
    })
    expect(servidor.itens.get('i1')).toMatchObject({ situacao: 'atendido', app_uuid: 'a', atendido_em: '2026-12-01T11:00:00.000Z' })
    // o ciclo seguinte não manda nada
    expect((await pushDemandaOutbox()).attempted).toBe(0)
    expect(servidor.chamadas).toHaveLength(1)
  })

  it('a resposta se perdeu depois de o servidor gravar: o reenvio do mesmo app_uuid é aceito sem gravar de novo', async () => {
    await db.out_demanda.add(reg({ id: 'a' }))
    servidor.falharDepoisDeAplicar = true
    const r1 = await pushDemandaOutbox()
    expect(r1.networkError).toBeTruthy()
    expect((await db.out_demanda.get('a'))?.syncStatus).toBe('PENDING')
    const r2 = await pushDemandaOutbox()
    expect(r2.accepted).toBe(1)
    expect((await db.out_demanda.get('a'))?.syncStatus).toBe('SYNCED')
    // gravou uma vez só, e a hora do atendimento é a do aparelho
    expect(servidor.itens.get('i1')).toMatchObject({ aplicacoes: 1, atendido_em: '2026-12-01T11:00:00.000Z' })
  })

  it('sem rede: tudo volta a esperar, sem gastar tentativa', async () => {
    await db.out_demanda.add(reg({ id: 'a' }))
    servidor.offline = true
    await pushDemandaOutbox()
    expect(await db.out_demanda.get('a')).toMatchObject({ syncStatus: 'PENDING' })
    expect((await db.out_demanda.get('a'))?.retryCount).toBeUndefined()
  })

  it('o atendimento que liga um lançamento só vai depois que a produção chegou', async () => {
    await db.out_producao.add({ id: 'p1', obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', syncStatus: 'PENDING' } as never)
    await db.out_demanda.add(reg({ id: 'a', situacao: 'em_atendimento', atendidoEm: null, producaoAppUuid: 'p1', capturedAt: new Date().toISOString() }))
    expect((await pushDemandaOutbox()).attempted).toBe(0)
    // a produção subiu (o ciclo manda a produção antes)
    await db.out_producao.update('p1', { syncStatus: 'SYNCED' })
    servidor.producoes.add('p1')
    expect((await pushDemandaOutbox()).accepted).toBe(1)
    expect(servidor.itens.get('i1')).toMatchObject({ situacao: 'em_atendimento', app_uuid: 'a' })
  })
})
