import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { posicoes, sessao } = vi.hoisted(() => ({
  posicoes: vi.fn(),
  sessao: {
    atual: { userId: 'u1' } as { userId: string } | null,
    recusada: false,
    expirou: vi.fn(),
  },
}))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: { posicoes } }))
vi.mock('@/core/auth/SessionStore', () => ({
  sessionStore: {
    current: () => sessao.atual,
    isAuthenticated: () => sessao.atual != null,
    serverRejectedToken: () => sessao.recusada,
    markTokenExpired: sessao.expirou,
  },
}))

import { ApiError } from '@/core/api/fetchClient'
import { db } from '@/core/db/dexie'
import type { OutPosicao } from '@/core/db/entities'
import type { PosicaoRegistroDto } from '@/types/dtos'
import { LOTE, guardarPosicao, paraDto, podarFila, pushPosicoesOutbox } from './posicaoSync'

const T0 = Date.UTC(2026, 11, 12, 12, 0, 0)

const posicao = (n: number, p: Partial<OutPosicao> = {}): OutPosicao => ({
  id: `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  userId: 'u1',
  obraId: 'o1',
  aparelhoId: 'a1',
  em: T0 + n * 60_000,
  lat: -16.5,
  lng: -49.3,
  precisaoM: 8,
  velocidadeMs: null,
  rumo: null,
  ...p,
})

/** o servidor aceita tudo o que recebe */
const aceitarTudo = (): void => {
  posicoes.mockImplementation(async (r: PosicaoRegistroDto[]) => ({
    aceitos: r.map((x) => x.app_uuid),
    rejeitados: [],
  }))
}

beforeEach(async () => {
  await db.out_posicao.clear()
  posicoes.mockReset()
  sessao.atual = { userId: 'u1' }
  sessao.recusada = false
  sessao.expirou.mockReset()
  vi.stubGlobal('navigator', { onLine: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a posição que vai para o servidor', () => {
  it('leva a conta do aparelho, a obra e a hora da leitura; o que o GPS não deu fica de fora', () => {
    expect(paraDto(posicao(1))).toEqual({
      app_uuid: '00000000-0000-7000-8000-000000000001',
      obra_id: 'o1',
      aparelho_id: 'a1',
      em: T0 + 60_000,
      lat: -16.5,
      lng: -49.3,
      precisao_m: 8,
    })
    expect(paraDto(posicao(1, { precisaoM: null, velocidadeMs: 12.5, rumo: 270 }))).toMatchObject({
      velocidade_ms: 12.5,
      rumo: 270,
    })
    expect(paraDto(posicao(1, { precisaoM: null }))).not.toHaveProperty('precisao_m')
  })
})

describe('o envio da fila de posições', () => {
  it('com rede, sobe e sai da fila, da mais antiga para a mais nova', async () => {
    aceitarTudo()
    await guardarPosicao(posicao(3))
    await guardarPosicao(posicao(1))
    await guardarPosicao(posicao(2))
    const r = await pushPosicoesOutbox()
    expect(r).toMatchObject({ enviadas: 3, aceitas: 3, recusadas: 0, obrasRecusadas: [] })
    expect(posicoes).toHaveBeenCalledTimes(1)
    expect((posicoes.mock.calls[0]![0] as PosicaoRegistroDto[]).map((x) => x.em)).toEqual([
      T0 + 60_000,
      T0 + 120_000,
      T0 + 180_000,
    ])
    expect(await db.out_posicao.count()).toBe(0)
  })

  it('sem rede, fica tudo na fila e nada é chamado; quando a rede volta, sobe', async () => {
    aceitarTudo()
    vi.stubGlobal('navigator', { onLine: false })
    await guardarPosicao(posicao(1))
    await guardarPosicao(posicao(2))
    expect(await pushPosicoesOutbox()).toMatchObject({ enviadas: 0 })
    expect(posicoes).not.toHaveBeenCalled()
    expect(await db.out_posicao.count()).toBe(2)
    vi.stubGlobal('navigator', { onLine: true })
    expect(await pushPosicoesOutbox()).toMatchObject({ enviadas: 2, aceitas: 2 })
    expect(await db.out_posicao.count()).toBe(0)
  })

  it('o envio que não chega não tira nada da fila', async () => {
    posicoes.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    await guardarPosicao(posicao(1))
    const r = await pushPosicoesOutbox()
    expect(r.erro).toBe('Sem conexão com o servidor')
    expect(r.enviadas).toBe(0)
    expect(await db.out_posicao.count()).toBe(1)
    expect(sessao.expirou).not.toHaveBeenCalled()
  })

  it('a sessão recusada marca o token como vencido e a fila espera', async () => {
    posicoes.mockRejectedValue(new ApiError(401, 'JWT expired'))
    await guardarPosicao(posicao(1))
    await pushPosicoesOutbox()
    expect(sessao.expirou).toHaveBeenCalledTimes(1)
    expect(await db.out_posicao.count()).toBe(1)
    // com a sessão recusada o envio nem tenta
    posicoes.mockClear()
    sessao.recusada = true
    await pushPosicoesOutbox()
    expect(posicoes).not.toHaveBeenCalled()
  })

  it('a posição recusada também sai da fila, e a obra dela é avisada', async () => {
    posicoes.mockImplementation(async (r: PosicaoRegistroDto[]) => ({
      aceitos: r.filter((x) => x.obra_id === 'o1').map((x) => x.app_uuid),
      rejeitados: r
        .filter((x) => x.obra_id !== 'o1')
        .map((x) => ({ app_uuid: x.app_uuid, motivo: 'A obra não registra a posição dos aparelhos' })),
    }))
    await guardarPosicao(posicao(1))
    await guardarPosicao(posicao(2, { obraId: 'o2' }))
    const r = await pushPosicoesOutbox()
    expect(r).toMatchObject({ enviadas: 2, aceitas: 1, recusadas: 1, obrasRecusadas: ['o2'] })
    expect(await db.out_posicao.count()).toBe(0)
  })

  it('só sobem as posições da conta que está no aparelho', async () => {
    aceitarTudo()
    await guardarPosicao(posicao(1))
    await guardarPosicao(posicao(2, { userId: 'u2' }))
    await pushPosicoesOutbox()
    expect((posicoes.mock.calls[0]![0] as PosicaoRegistroDto[]).length).toBe(1)
    expect((await db.out_posicao.toArray()).map((p) => p.userId)).toEqual(['u2'])
    // sem conta no aparelho, nada sobe
    posicoes.mockClear()
    sessao.atual = null
    await pushPosicoesOutbox()
    expect(posicoes).not.toHaveBeenCalled()
  })

  it('a fila de muito tempo sem rede sobe em lotes de 500', async () => {
    aceitarTudo()
    await db.out_posicao.bulkPut(Array.from({ length: LOTE + 20 }, (_, i) => posicao(i + 1)))
    const r = await pushPosicoesOutbox()
    expect(r).toMatchObject({ enviadas: LOTE + 20, aceitas: LOTE + 20 })
    expect(posicoes.mock.calls.map((c) => (c[0] as unknown[]).length)).toEqual([LOTE, 20])
    expect(await db.out_posicao.count()).toBe(0)
  })

  it('o servidor que não responde por nenhuma posição não prende o envio num laço', async () => {
    posicoes.mockResolvedValue({ aceitos: [], rejeitados: [] })
    await db.out_posicao.bulkPut(Array.from({ length: LOTE + 5 }, (_, i) => posicao(i + 1)))
    await pushPosicoesOutbox()
    expect(posicoes).toHaveBeenCalledTimes(1)
    expect(await db.out_posicao.count()).toBe(LOTE + 5)
  })

  it('dois pedidos de envio ao mesmo tempo viram um só', async () => {
    aceitarTudo()
    await guardarPosicao(posicao(1))
    await Promise.all([pushPosicoesOutbox(), pushPosicoesOutbox()])
    expect(posicoes).toHaveBeenCalledTimes(1)
  })
})

describe('o tamanho da fila', () => {
  it('acima do máximo saem as mais antigas', async () => {
    await db.out_posicao.bulkPut(Array.from({ length: 12 }, (_, i) => posicao(i + 1)))
    await podarFila('u1', T0 + 3_600_000, 10)
    const restam = await db.out_posicao.orderBy('em').toArray()
    expect(restam.length).toBe(10)
    expect(restam[0]!.em).toBe(T0 + 3 * 60_000)
  })

  it('o que outra conta deixou há mais de três dias sai; o desta conta fica', async () => {
    const haQuatroDias = T0 - 4 * 86_400_000
    await db.out_posicao.bulkPut([
      posicao(1, { userId: 'u2', em: haQuatroDias }),
      posicao(2, { userId: 'u2', em: T0 - 3_600_000 }),
      posicao(3, { em: haQuatroDias }),
    ])
    await podarFila('u1', T0)
    expect((await db.out_posicao.toArray()).map((p) => p.id.slice(-1)).sort()).toEqual(['2', '3'])
  })
})
