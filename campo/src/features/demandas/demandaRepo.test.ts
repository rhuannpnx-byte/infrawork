import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: { current: () => ({ userNome: 'Apontador' }) } }))
vi.mock('@/core/sync/foregroundSync', () => ({ triggerForegroundSync: vi.fn() }))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {} }))

import { db } from '@/core/db/dexie'
import type { OutProducao } from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import { ligarProducoesAoItem, registrarAtendimento } from './demandaRepo'

const item = { id: 'i1', tipo: 'TRO', numero: '1', ordem: 1, elemento: 'VEGETAÇÃO', acao: 'ROÇAR', detalhe: null, situacao: 'aberto', app_uuid: null, correcoes: [], producoes: [] } as unknown as DemandaItemDto
const producao = (id: string, p: Partial<OutProducao> = {}) =>
  ({ id, obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', syncStatus: 'PENDING', ...p }) as OutProducao

beforeEach(async () => {
  await Promise.all([db.out_demanda.clear(), db.out_producao.clear(), db.out_foto.clear(), db.cat_demandas.clear()])
  await db.cat_demandas.put({ obraId: 'o1', versao: 'v', tipos: [], itens: [item], geradoEm: null, pedidoEm: 0, fetchedAt: 0 })
})

describe('"Lançar a produção" liga os lançamentos ao item', () => {
  it('um registro por lançamento (a roçada em três lados vira três), na ordem; o excluído fica de fora', async () => {
    await db.out_producao.bulkAdd([producao('p1'), producao('p2'), producao('p3', { excluir: true })])
    expect(await ligarProducoesAoItem('o1', 'i1', ['p1', 'p2', 'p3'])).toBe(2)
    const regs = await db.out_demanda.orderBy('capturedAt').toArray()
    expect(regs.map((r) => [r.producaoAppUuid, r.situacao])).toEqual([
      ['p1', 'em_atendimento'],
      ['p2', 'em_atendimento'],
    ])
    expect(regs[0]!.rotulo).toBe('TRO 1 · item 1')
    // ligar de novo o mesmo lançamento não duplica
    expect(await ligarProducoesAoItem('o1', 'i1', ['p1', 'p2'])).toBe(0)
  })

  it('item já atendido no aparelho: o registro repete o atendido com a mesma hora (nunca volta para "em atendimento")', async () => {
    const atendido = await registrarAtendimento('o1', item, { situacao: 'atendido', obs: 'Feito' })
    await db.out_producao.add(producao('p9'))
    await ligarProducoesAoItem('o1', 'i1', ['p9'])
    const ligado = (await db.out_demanda.toArray()).find((r) => r.producaoAppUuid === 'p9')
    expect(ligado).toMatchObject({ situacao: 'atendido', atendidoEm: atendido.atendidoEm, obs: null })
  })
})
