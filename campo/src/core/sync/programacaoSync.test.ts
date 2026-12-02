import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CampoProgramacaoDto } from '@/types/programacao'

const srv = vi.hoisted(() => ({
  resposta: null as unknown,
  erro: null as unknown,
  pedidos: [] as { obraId: string; versao: string | null }[],
}))

vi.mock('@/core/api/endpoints', () => ({
  catalogEndpoints: {
    programacao: vi.fn(async (obraId: string, versao: string | null) => {
      srv.pedidos.push({ obraId, versao })
      if (srv.erro) throw srv.erro
      return srv.resposta
    }),
  },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: { current: () => ({ obraAtualId: 'o1' }) } }))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import {
  apagarProgramacaoDasObras,
  sincronizarProgramacao,
  sincronizarProgramacaoDaObraAtual,
} from './programacaoSync'

const resposta = (versao: string, itens = 1): CampoProgramacaoDto => ({
  versao,
  sem_mudanca: false,
  gerado_em: '2026-12-01T12:00:00.000Z',
  semanas: [
    {
      id: 's1',
      inicio: '2026-11-30',
      fim: '2026-12-06',
      atual: true,
      situacao: 'enviada',
      enviada_em: null,
      obs: null,
      itens: Array.from({ length: itens }, (_, i) => ({ id: `i${i}` }) as never),
    },
  ],
})

beforeEach(async () => {
  await db.cat_programacao.clear()
  srv.resposta = null
  srv.erro = null
  srv.pedidos.length = 0
})

describe('a programação no aparelho', () => {
  it('guarda; depois pede com a versão e, sem mudança, só anota a conferência; o executado novo troca tudo', async () => {
    srv.resposta = resposta('v1')
    expect(await sincronizarProgramacao('o1')).toBe(true)
    const g1 = await db.cat_programacao.get('o1')
    expect(g1).toMatchObject({ versao: 'v1', semanas: [{ inicio: '2026-11-30', itens: [{ id: 'i0' }] }] })
    srv.resposta = { versao: 'v1', sem_mudanca: true }
    expect(await sincronizarProgramacao('o1')).toBe(false)
    expect((await db.cat_programacao.get('o1'))?.semanas[0]?.itens).toHaveLength(1)
    srv.resposta = resposta('v2', 2)
    expect(await sincronizarProgramacao('o1')).toBe(true)
    expect(srv.pedidos).toEqual([
      { obraId: 'o1', versao: null },
      { obraId: 'o1', versao: 'v1' },
      { obraId: 'o1', versao: 'v1' },
    ])
    expect((await db.cat_programacao.get('o1'))?.semanas[0]?.itens).toHaveLength(2)
  })

  it('servidor sem a programação (função inexistente): a obra fica marcada, sem quebrar; depois pede sem versão', async () => {
    srv.erro = new ApiError(404, 'Could not find the function public.campo_programacao', 'PGRST202')
    expect(await sincronizarProgramacao('o1')).toBe(false)
    expect(await db.cat_programacao.get('o1')).toMatchObject({ semSuporte: true, semanas: [], versao: null })
    // a migração chegou ao servidor
    srv.erro = null
    srv.resposta = resposta('v1')
    expect(await sincronizarProgramacao('o1')).toBe(true)
    expect(srv.pedidos.at(-1)).toEqual({ obraId: 'o1', versao: null })
    expect((await db.cat_programacao.get('o1'))?.semSuporte).toBeUndefined()
  })

  it('erro de rede não apaga o que está guardado', async () => {
    srv.resposta = resposta('v1')
    await sincronizarProgramacao('o1')
    srv.erro = new ApiError(0, 'Sem conexão com o servidor')
    await expect(sincronizarProgramacao('o1')).rejects.toThrow()
    expect((await db.cat_programacao.get('o1'))?.versao).toBe('v1')
  })

  it('a obra atual no ciclo de envio respeita o intervalo; a obra que sai do aparelho leva a programação', async () => {
    srv.resposta = resposta('v1')
    await sincronizarProgramacaoDaObraAtual(0)
    await sincronizarProgramacaoDaObraAtual(60_000)
    expect(srv.pedidos).toHaveLength(1)
    await db.cat_programacao.put({ obraId: 'o2', versao: 'x', semanas: [], geradoEm: null, fetchedAt: 1 })
    await apagarProgramacaoDasObras(['o2'])
    expect((await db.cat_programacao.toArray()).map((p) => p.obraId)).toEqual(['o1'])
  })
})
