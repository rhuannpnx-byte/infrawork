import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CampoDemandasDto, DemandaItemDto } from '@/types/demandas'

const srv = vi.hoisted(() => ({
  resposta: null as unknown,
  erro: null as unknown,
  pedidos: [] as { obraId: string; versao: string | null }[],
  baixadas: [] as string[],
  tamanhos: new Map<string, number>(),
}))

vi.mock('@/core/api/endpoints', () => ({
  catalogEndpoints: {
    demandas: vi.fn(async (obraId: string, versao: string | null) => {
      srv.pedidos.push({ obraId, versao })
      if (srv.erro) throw srv.erro
      return srv.resposta
    }),
  },
  syncEndpoints: {
    baixarFoto: vi.fn(async (key: string) => {
      srv.baixadas.push(key)
      return new Blob([new Uint8Array(srv.tamanhos.get(key) ?? 10)], { type: 'image/jpeg' })
    }),
  },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: { current: () => ({ obraAtualId: 'o1' }) } }))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import {
  LIMITE_EVIDENCIAS,
  apagarDemandasDasObras,
  baixarEvidencias,
  planoDasEvidencias,
  sincronizarDemandas,
} from './demandaListaSync'

const it_ = (id: string, p: Partial<DemandaItemDto> = {}): DemandaItemDto =>
  ({
    id,
    situacao: 'aberto',
    prazo_em: '2026-12-02T10:00:00.000Z',
    evidencias: [{ id: `ev-${id}`, storage_key: `e/o1/demanda/${id}.jpg`, mime: 'image/jpeg', width: null, height: null }],
    correcoes: [],
    producoes: [],
    ...p,
  }) as DemandaItemDto

const lista = (itens: DemandaItemDto[], versao = 'v1'): CampoDemandasDto => ({
  versao,
  sem_mudanca: false,
  gerado_em: '2026-12-01T12:00:00.000Z',
  tipos: [{ id: 't', nome: 'TRO', descricao: null, prazo_horas: 24 }],
  itens,
})

beforeEach(async () => {
  // a rodada de fotos que a lista dispara em segundo plano termina antes do próximo teste
  await baixarEvidencias().catch(() => undefined)
  await Promise.all([db.cat_demandas.clear(), db.cat_demanda_foto.clear(), db.out_demanda.clear()])
  srv.resposta = null
  srv.erro = null
  srv.pedidos.length = 0
  srv.baixadas.length = 0
  srv.tamanhos.clear()
})

describe('a lista de demandas no aparelho', () => {
  it('guarda a lista; depois pede com a versão e, sem mudança, só anota a conferência', async () => {
    srv.resposta = lista([it_('a')])
    expect(await sincronizarDemandas('o1')).toBe(true)
    const g1 = await db.cat_demandas.get('o1')
    expect(g1).toMatchObject({ versao: 'v1', itens: [{ id: 'a' }], tipos: [{ nome: 'TRO' }] })
    srv.resposta = { versao: 'v1', sem_mudanca: true }
    expect(await sincronizarDemandas('o1')).toBe(false)
    expect(srv.pedidos).toEqual([
      { obraId: 'o1', versao: null },
      { obraId: 'o1', versao: 'v1' },
    ])
    const g2 = await db.cat_demandas.get('o1')
    expect(g2?.itens).toHaveLength(1)
    expect(g2!.pedidoEm).toBeGreaterThanOrEqual(g1!.pedidoEm)
  })

  it('servidor sem as demandas (função inexistente): a obra fica marcada, sem itens', async () => {
    srv.erro = new ApiError(404, 'Could not find the function public.campo_demandas', 'PGRST202')
    expect(await sincronizarDemandas('o1')).toBe(false)
    expect(await db.cat_demandas.get('o1')).toMatchObject({ semSuporte: true, itens: [], tipos: [] })
  })

  it('erro de rede não apaga o que está guardado', async () => {
    srv.resposta = lista([it_('a')])
    await sincronizarDemandas('o1')
    srv.erro = new ApiError(0, 'Sem conexão com o servidor')
    await expect(sincronizarDemandas('o1')).rejects.toThrow()
    expect((await db.cat_demandas.get('o1'))?.itens).toHaveLength(1)
  })

  it('a obra que sai do aparelho leva a lista e as fotos, mas não a fila de atendimentos', async () => {
    await db.cat_demandas.put({ obraId: 'o2', versao: 'v', tipos: [], itens: [], geradoEm: null, pedidoEm: 1, fetchedAt: 1 })
    await db.cat_demanda_foto.put({ id: 'f', obraId: 'o2', itemId: 'i', storageKey: 'k', mime: 'image/jpeg', bytes: 1, fileData: new ArrayBuffer(1), fetchedAt: 1 })
    await db.out_demanda.put({ id: 'r', obraId: 'o2', itemId: 'i', situacao: 'atendido', atendidoEm: null, obs: null, producaoAppUuid: null, rotulo: 'x', resumo: null, capturedAt: 'x', cadastradorNome: 'a', syncStatus: 'PENDING' })
    await apagarDemandasDasObras(['o2'])
    expect(await db.cat_demandas.count()).toBe(0)
    expect(await db.cat_demanda_foto.count()).toBe(0)
    expect(await db.out_demanda.count()).toBe(1)
  })
})

describe('as fotos de evidência no aparelho', () => {
  it('plano: só as dos pendentes, a obra atual primeiro e pelo prazo; as que saíram, apagadas', () => {
    const plano = planoDasEvidencias(
      [
        { obraId: 'o2', itens: [it_('x')] },
        {
          obraId: 'o1',
          itens: [
            it_('tarde', { prazo_em: '2026-12-05T00:00:00.000Z' }),
            it_('vencido', { prazo_em: '2026-11-30T00:00:00.000Z' }),
            it_('atendido', { situacao: 'atendido' }),
            it_('sem-foto', { evidencias: [] }),
          ],
        },
      ],
      'o1',
      [
        { id: 'ev-tarde', bytes: 100 },
        { id: 'ev-atendido', bytes: 50 },
      ],
    )
    expect(plano.baixar.map((f) => f.id)).toEqual(['ev-vencido', 'ev-x'])
    expect(plano.apagar).toEqual(['ev-atendido'])
    expect(plano.bytesQueFicam).toBe(100)
    expect(plano.desejadas).toBe(3)
  })

  it('baixa as que faltam até o limite de espaço e apaga as dos itens que deixaram de estar pendentes', async () => {
    const itens = [it_('a', { prazo_em: '2026-12-01T00:00:00.000Z' }), it_('b'), it_('c', { prazo_em: '2026-12-09T00:00:00.000Z' })]
    srv.tamanhos.set('e/o1/demanda/a.jpg', 1000)
    srv.tamanhos.set('e/o1/demanda/b.jpg', LIMITE_EVIDENCIAS - 500)
    srv.tamanhos.set('e/o1/demanda/c.jpg', 1000)
    await db.cat_demandas.put({ obraId: 'o1', versao: 'v', tipos: [], itens, geradoEm: null, pedidoEm: 1, fetchedAt: 1 })
    await baixarEvidencias()
    // a cabe; b não cabe no espaço que sobra e fica de fora; c ainda cabe
    const guardadas = (await db.cat_demanda_foto.toArray()).map((f) => f.id).sort()
    expect(guardadas).toEqual(['ev-a', 'ev-c'])
    expect(new Uint8Array((await db.cat_demanda_foto.get('ev-a'))!.fileData).length).toBe(1000)
    // o item a foi atendido: a foto dele sai do aparelho
    await db.cat_demandas.update('o1', { itens: [{ ...itens[0]!, situacao: 'atendido' }, itens[1]!, itens[2]!] })
    srv.baixadas.length = 0
    await baixarEvidencias()
    expect((await db.cat_demanda_foto.toArray()).map((f) => f.id)).toEqual(['ev-c'])
  })
})
