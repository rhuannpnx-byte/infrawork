import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** O banco como cada versão anterior do app deixou no aparelho. */
function bancoAntigo(ate: 2 | 3): Dexie {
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
  if (ate >= 3) {
    antigo.version(3).stores({
      draft_carreteiro_siga: '&id, obraId, lastUpdatedAt',
      out_carreteiro_siga: '&id, syncStatus, obraId, dt, capturedAt',
      cache_siga: '&key',
    })
  }
  return antigo
}

// cada teste parte de um aparelho diferente: fecha o banco, apaga e carrega o módulo de novo
afterEach(async () => {
  const { db } = await import('./dexie')
  db.close()
  await Dexie.delete('infrawork_campo')
  vi.resetModules()
})

describe('banco local: migrações', () => {
  it('quem tinha a versão 2 mantém as filas e ganha as tabelas do Carreteiro e da Parte Diária', async () => {
    const antigo = bancoAntigo(2)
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
    expect(db.verno).toBe(4)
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
        'draft_parte_diaria_siga',
        'out_parte_diaria_siga',
      ]),
    )
    expect(tabelas).toHaveLength(tabelasAntigas.length + 5)
    // as novas nascem vazias e já aceitam gravação
    await db.cache_siga.put({ key: 'catalogo:o1', value: { modo: 'ligada' }, fetchedAt: 1 })
    expect(await db.out_carreteiro_siga.count()).toBe(0)
    expect((await db.cache_siga.get('catalogo:o1'))?.fetchedAt).toBe(1)
  })

  it('quem tinha a versão 3 mantém as filas, os rascunhos e as listas do SIGA e ganha as tabelas da Parte Diária', async () => {
    const antigo = bancoAntigo(3)
    await antigo.open()
    expect(antigo.verno).toBe(3)
    await antigo.table('out_producao').put({
      id: 'producao-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
    })
    await antigo.table('out_ficha').put({
      id: 'ficha-recusada',
      syncStatus: 'REJEITADA',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
      viagens: [{ id: 'v1' }],
    })
    await antigo.table('out_foto').put({
      id: 'foto-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      capturedAt: '2026-11-28T12:00:00.000Z',
      producaoId: null,
    })
    await antigo.table('out_carreteiro_siga').put({
      id: 'carreteiro-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
      ficha: { id: 'carreteiro-pendente', viagens: [{ id: 'v1' }, { id: 'v2' }] },
    })
    await antigo.table('draft_carreteiro_siga').put({
      id: 'carreteiro-rascunho',
      obraId: 'o1',
      lastUpdatedAt: 7,
      state: '{}',
    })
    await antigo.table('cache_siga').put({
      key: 'catalogo:o1',
      value: { modo: 'ligada' },
      fetchedAt: 5,
    })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(4)
    // nada do que estava nas filas se perde
    expect((await db.out_producao.get('producao-pendente'))?.syncStatus).toBe('PENDING')
    expect((await db.out_ficha.get('ficha-recusada'))?.syncStatus).toBe('REJEITADA')
    expect((await db.out_foto.get('foto-pendente'))?.syncStatus).toBe('PENDING')
    expect(await db.out_carreteiro_siga.get('carreteiro-pendente')).toMatchObject({
      syncStatus: 'PENDING',
      ficha: { viagens: [{ id: 'v1' }, { id: 'v2' }] },
    })
    expect((await db.draft_carreteiro_siga.get('carreteiro-rascunho'))?.lastUpdatedAt).toBe(7)
    expect((await db.cache_siga.get('catalogo:o1'))?.value).toEqual({ modo: 'ligada' })
    // só entram tabelas: as duas da Parte Diária
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas.sort()).toEqual(
      [...tabelasAntigas, 'draft_parte_diaria_siga', 'out_parte_diaria_siga'].sort(),
    )
    // nascem vazias, já aceitam gravação e a fila se consulta pelos índices que o envio usa
    expect(await db.out_parte_diaria_siga.count()).toBe(0)
    expect(await db.draft_parte_diaria_siga.count()).toBe(0)
    await db.out_parte_diaria_siga.put({
      id: 'pd-1',
      obraId: 'o1',
      modulo: 'EPP',
      mveId: 9,
      mvePrefixo: 'EP-9',
      mveDescricao: null,
      dt: '2026-11-29',
      mve: null,
      epp: null,
      draftState: '{}',
      capturedAt: '2026-11-29T12:00:00.000Z',
      cadastradorNome: 'Apontador',
      syncStatus: 'PENDING',
    })
    expect(await db.out_parte_diaria_siga.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect(await db.out_parte_diaria_siga.where('mveId').equals(9).count()).toBe(1)
    expect(await db.out_parte_diaria_siga.where('obraId').equals('o1').count()).toBe(1)
  })
})
