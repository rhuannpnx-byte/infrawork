import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

describe('banco local: versão 3 (Carreteiro do SIGA)', () => {
  it('quem tinha a versão 2 mantém as filas e ganha as tabelas novas', async () => {
    // o banco como a versão anterior do app deixou no aparelho
    const antigo = new Dexie('infrawork_campo')
    antigo.version(1).stores({
      cat_obra: '&id, codigo',
      cat_catalogo: '&obraId',
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt]',
      out_ficha: '&id, syncStatus, obraId, dt, capturedAt',
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId',
      draft_ficha: '&id, obraId, dt, lastUpdatedAt',
    })
    antigo.version(2).stores({ cat_painel: '&obraId' })
    await antigo.open()
    await antigo.table('out_ficha').put({
      id: 'ficha-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
      viagens: [{ id: 'v1' }],
    })
    await antigo.table('out_producao').put({
      id: 'producao-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
    })
    await antigo.table('draft_ficha').put({
      id: 'rascunho',
      obraId: 'o1',
      dt: '2026-11-28',
      lastUpdatedAt: 1,
    })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(3)
    expect(await db.out_ficha.get('ficha-pendente')).toMatchObject({
      syncStatus: 'PENDING',
      viagens: [{ id: 'v1' }],
    })
    expect((await db.out_producao.get('producao-pendente'))?.syncStatus).toBe('PENDING')
    expect(await db.draft_ficha.get('rascunho')).toBeDefined()
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas).toEqual(
      expect.arrayContaining([
        ...tabelasAntigas,
        'draft_carreteiro_siga',
        'out_carreteiro_siga',
        'cache_siga',
      ]),
    )
    expect(tabelas).toHaveLength(tabelasAntigas.length + 3)
    // as novas nascem vazias e já aceitam gravação
    await db.cache_siga.put({ key: 'catalogo:o1', value: { modo: 'ligada' }, fetchedAt: 1 })
    expect(await db.out_carreteiro_siga.count()).toBe(0)
    expect((await db.cache_siga.get('catalogo:o1'))?.fetchedAt).toBe(1)
  })
})
