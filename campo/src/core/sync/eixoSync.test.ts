import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogoDto, EixoDto } from '@/types/dtos'

const eixosDoServidor = vi.fn<(obraId: string) => Promise<EixoDto[]>>()
vi.mock('@/core/api/endpoints', () => ({ catalogEndpoints: { eixos: (o: string) => eixosDoServidor(o) } }))

import { db } from '@/core/db/dexie'
import { planoDosEixos, sincronizarEixos } from './eixoSync'

const catalogo = (locais: { id: string; eixo_versao: string | null }[], modalidade = 'conserva') =>
  ({
    obra: { id: 'o1', modalidade },
    servicos: [],
    servicos_medida: [],
    frentes: [],
    locais: locais.map((l) => ({ ...l, tipo: 'eixo' })),
  }) as unknown as CatalogoDto

const eixo = (trecho_id: string, versao: string): EixoDto => ({
  trecho_id,
  versao,
  passo_m: 50,
  pontos: [
    [-16.7, -49.3, 0],
    [-16.7, -49.3005, 53.2],
  ],
  comprimento_m: 53.2,
  geometry_comprimento_m: 53.2,
  geometry_sentido: 'natural',
  marcos: [{ km: 190, dist_m: 0, posicao_m: 0 }],
})

beforeEach(async () => {
  await db.cat_eixo.clear()
  eixosDoServidor.mockReset()
})

describe('eixos no aparelho', () => {
  it('plano: baixa quando falta ou a versão mudou; apaga o local que perdeu o traçado; obra comum não guarda', () => {
    const c = catalogo([
      { id: 'a', eixo_versao: 'v1' },
      { id: 'b', eixo_versao: 'v2' },
    ])
    expect(planoDosEixos(c, [{ trechoId: 'a', versao: 'v1' }, { trechoId: 'b', versao: 'v2' }])).toEqual({ baixar: false, apagar: [] })
    expect(planoDosEixos(c, [{ trechoId: 'a', versao: 'v1' }])).toEqual({ baixar: true, apagar: [] })
    expect(planoDosEixos(c, [{ trechoId: 'a', versao: 'v0' }, { trechoId: 'b', versao: 'v2' }]).baixar).toBe(true)
    expect(planoDosEixos(catalogo([{ id: 'a', eixo_versao: 'v1' }, { id: 'b', eixo_versao: null }]), [
      { trechoId: 'a', versao: 'v1' },
      { trechoId: 'b', versao: 'v2' },
    ])).toEqual({ baixar: false, apagar: ['b'] })
    expect(planoDosEixos(catalogo([{ id: 'a', eixo_versao: 'v1' }], 'obra'), [{ trechoId: 'a', versao: 'v1' }])).toEqual({
      baixar: false,
      apagar: ['a'],
    })
  })

  it('baixa uma vez, guarda sem prazo e só busca de novo quando a versão do catálogo muda', async () => {
    eixosDoServidor.mockResolvedValue([eixo('a', 'v1'), eixo('b', 'v2')])
    const c = catalogo([
      { id: 'a', eixo_versao: 'v1' },
      { id: 'b', eixo_versao: 'v2' },
    ])
    expect(await sincronizarEixos('o1', c)).toBe(true)
    expect(await sincronizarEixos('o1', c)).toBe(false)
    expect(eixosDoServidor).toHaveBeenCalledTimes(1)
    const guardados = await db.cat_eixo.where('obraId').equals('o1').toArray()
    expect(guardados.map((g) => [g.trechoId, g.versao, g.marcos.length])).toEqual([
      ['a', 'v1', 1],
      ['b', 'v2', 1],
    ])
    // os marcos do local "b" mudaram no web
    eixosDoServidor.mockResolvedValue([eixo('a', 'v1'), eixo('b', 'v3')])
    expect(await sincronizarEixos('o1', catalogo([{ id: 'a', eixo_versao: 'v1' }, { id: 'b', eixo_versao: 'v3' }]))).toBe(true)
    expect((await db.cat_eixo.get(['o1', 'b']))?.versao).toBe('v3')
  })

  it('sem rede, o eixo guardado fica (a falha não apaga nada)', async () => {
    eixosDoServidor.mockResolvedValueOnce([eixo('a', 'v1')])
    await sincronizarEixos('o1', catalogo([{ id: 'a', eixo_versao: 'v1' }]))
    eixosDoServidor.mockRejectedValueOnce(new Error('Sem conexão com o servidor'))
    await expect(sincronizarEixos('o1', catalogo([{ id: 'a', eixo_versao: 'v9' }]))).rejects.toThrow()
    expect((await db.cat_eixo.get(['o1', 'a']))?.versao).toBe('v1')
  })
})
