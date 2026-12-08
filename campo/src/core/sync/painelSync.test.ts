import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { sessao, painel, series } = vi.hoisted(() => ({
  sessao: { current: vi.fn() },
  painel: vi.fn(),
  series: vi.fn(),
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: sessao }))
vi.mock('@/core/api/endpoints', () => ({ catalogEndpoints: { painel, series } }))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import { refreshPainel, refreshPainelDaObraAtual } from './painelSync'
import type { PainelDto } from '@/types/dtos'
import type { SeriesObra } from '@/features/painel/analise'

const retrato = (versao: string, hoje = '2026-12-08') =>
  ({ versao, gerado_em: 'x', hoje, obra: { id: 'o1' } }) as unknown as PainelDto
const serie = (hoje = '2026-12-08'): SeriesObra => ({
  v: 1,
  hoje,
  referencia: null,
  calendario: null,
  servicos: {},
})

beforeEach(async () => {
  await db.cat_painel.clear()
  await db.cat_painel_series.clear()
  painel.mockReset()
  series.mockReset()
  series.mockResolvedValue(serie())
  sessao.current.mockReset()
})

describe('refreshPainel', () => {
  it('guarda o retrato e só regrava quando a versão muda', async () => {
    painel.mockResolvedValue(retrato('v1'))
    expect(await refreshPainel('o1')).toBe(true)
    const antes = (await db.cat_painel.get('o1'))!
    expect(antes.versao).toBe('v1')
    expect(await refreshPainel('o1')).toBe(false)
    painel.mockResolvedValue(retrato('v2'))
    expect(await refreshPainel('o1')).toBe(true)
    expect((await db.cat_painel.get('o1'))!.versao).toBe('v2')
  })

  it('sem rede mantém o retrato guardado', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    painel.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    await expect(refreshPainel('o1')).rejects.toThrow()
    expect((await db.cat_painel.get('o1'))?.versao).toBe('v1')
  })

  it('perdeu o acesso: apaga o retrato e as séries daquela obra', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    expect(await db.cat_painel_series.get('o1')).toBeDefined()
    painel.mockRejectedValue(new ApiError(400, 'Sem acesso à visão estratégica desta obra'))
    await expect(refreshPainel('o1')).rejects.toThrow()
    expect(await db.cat_painel.get('o1')).toBeUndefined()
    expect(await db.cat_painel_series.get('o1')).toBeUndefined()
  })

  it('retrato recente não é buscado de novo no ciclo comum', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    await refreshPainel('o1', { seMaisAntigoQueMs: 5 * 60_000 })
    expect(painel).toHaveBeenCalledTimes(1)
  })
})

describe('séries dos serviços', () => {
  it('vêm junto com o primeiro retrato e só de novo quando ele muda', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    expect(series).toHaveBeenCalledTimes(1)
    expect((await db.cat_painel_series.get('o1'))?.versaoPainel).toBe('v1')
    await refreshPainel('o1')
    expect(series).toHaveBeenCalledTimes(1)
    painel.mockResolvedValue(retrato('v2'))
    await refreshPainel('o1')
    expect(series).toHaveBeenCalledTimes(2)
    expect((await db.cat_painel_series.get('o1'))?.versaoPainel).toBe('v2')
  })

  it('o Atualizar busca as séries mesmo sem o retrato mudar', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    await refreshPainel('o1', { seMaisAntigoQueMs: 0, renovarSeries: true })
    expect(series).toHaveBeenCalledTimes(2)
  })

  it('virou o dia: as séries são buscadas de novo', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    painel.mockResolvedValue(retrato('v1', '2026-12-09'))
    series.mockResolvedValue(serie('2026-12-09'))
    await refreshPainel('o1')
    expect(series).toHaveBeenCalledTimes(2)
    expect((await db.cat_painel_series.get('o1'))?.hoje).toBe('2026-12-09')
  })

  it('sem cópia das séries, o retrato recente não impede de buscá-las', async () => {
    painel.mockResolvedValue(retrato('v1'))
    series.mockRejectedValueOnce(new ApiError(0, 'Sem conexão com o servidor'))
    await refreshPainel('o1')
    expect(await db.cat_painel_series.get('o1')).toBeUndefined()
    await refreshPainel('o1', { seMaisAntigoQueMs: 5 * 60_000 })
    expect(painel).toHaveBeenCalledTimes(1)
    expect(await db.cat_painel_series.get('o1')).toBeDefined()
  })

  it('falha nas séries não derruba o retrato e mantém a cópia anterior', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    painel.mockResolvedValue(retrato('v2'))
    series.mockRejectedValue(new ApiError(500, 'tempo esgotado'))
    expect(await refreshPainel('o1')).toBe(true)
    expect((await db.cat_painel.get('o1'))?.versao).toBe('v2')
    expect((await db.cat_painel_series.get('o1'))?.versaoPainel).toBe('v1')
  })

  it('recusa nas séries apaga só a cópia delas', async () => {
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainel('o1')
    painel.mockResolvedValue(retrato('v2'))
    series.mockRejectedValue(new ApiError(400, 'Sem acesso às séries dos serviços desta obra'))
    await refreshPainel('o1')
    expect(await db.cat_painel_series.get('o1')).toBeUndefined()
    expect((await db.cat_painel.get('o1'))?.versao).toBe('v2')
  })
})

describe('refreshPainelDaObraAtual', () => {
  it('apontador nunca chama o servidor', async () => {
    sessao.current.mockReturnValue({ role: 'apontador', obraAtualId: 'o1' })
    await refreshPainelDaObraAtual(true)
    expect(painel).not.toHaveBeenCalled()
  })
  it('engenheiro busca a obra atual', async () => {
    sessao.current.mockReturnValue({ role: 'engenheiro', obraAtualId: 'o1' })
    painel.mockResolvedValue(retrato('v1'))
    await refreshPainelDaObraAtual(true)
    expect(painel).toHaveBeenCalledWith('o1')
  })
})
