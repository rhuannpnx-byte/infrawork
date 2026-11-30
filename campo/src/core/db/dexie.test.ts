import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** O banco como cada versão anterior do app deixou no aparelho. */
function bancoAntigo(ate: 2 | 3 | 4): Dexie {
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
  if (ate >= 4) {
    antigo.version(4).stores({
      draft_parte_diaria_siga: '&id, obraId, lastUpdatedAt',
      out_parte_diaria_siga: '&id, syncStatus, obraId, mveId, dt, capturedAt',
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

const TABELAS_DOS_PACOTES = ['pacote_siga', 'pacote_estado']

describe('banco local: migrações', () => {
  it('quem tinha a versão 2 mantém as filas e ganha as tabelas do Carreteiro, da Parte Diária e dos pacotes', async () => {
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
    expect(db.verno).toBe(5)
    expect(await db.out_ficha.get('ficha-pendente')).toMatchObject({
      syncStatus: 'PENDING',
      viagens: [{ id: 'v1' }],
    })
    expect((await db.out_producao.get('producao-pendente'))?.syncStatus).toBe('PENDING')
    expect(await db.draft_ficha.get('rascunho')).toBeDefined()
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas.sort()).toEqual(
      [
        ...tabelasAntigas,
        'draft_carreteiro_siga',
        'out_carreteiro_siga',
        'draft_parte_diaria_siga',
        'out_parte_diaria_siga',
        ...TABELAS_DOS_PACOTES,
      ].sort(),
    )
    expect(await db.out_carreteiro_siga.count()).toBe(0)
  })

  it('quem tinha a versão 4 mantém TODAS as filas e os rascunhos; o cache antigo por dia sai e entram os pacotes', async () => {
    const antigo = bancoAntigo(4)
    await antigo.open()
    expect(antigo.verno).toBe(4)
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
    await antigo.table('draft_ficha').put({ id: 'rascunho', obraId: 'o1', dt: '2026-11-28', lastUpdatedAt: 1 })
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
    await antigo.table('out_parte_diaria_siga').put({
      id: 'pd-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      mveId: 9,
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
      mve: { linhas: [{ id: 'l1', medicaoTermino: 1300 }] },
    })
    await antigo.table('draft_parte_diaria_siga').put({
      id: 'pd-rascunho',
      obraId: 'o1',
      lastUpdatedAt: 9,
      state: '{}',
    })
    // o cache antigo: listas por dia e por mês
    await antigo.table('cache_siga').bulkPut([
      { key: 'catalogo:o1', value: { modo: 'ligada' }, fetchedAt: 5 },
      { key: 'servicos:501:2026-11-28', value: [], fetchedAt: 5 },
      { key: 'pd:mves:o1:2026-11', value: [], fetchedAt: 5 },
    ])
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(5)
    // nada do que estava nas filas e nos rascunhos se perde
    expect((await db.out_producao.get('producao-pendente'))?.syncStatus).toBe('PENDING')
    expect((await db.out_ficha.get('ficha-recusada'))?.syncStatus).toBe('REJEITADA')
    expect((await db.out_foto.get('foto-pendente'))?.syncStatus).toBe('PENDING')
    expect(await db.draft_ficha.get('rascunho')).toBeDefined()
    expect(await db.out_carreteiro_siga.get('carreteiro-pendente')).toMatchObject({
      syncStatus: 'PENDING',
      ficha: { viagens: [{ id: 'v1' }, { id: 'v2' }] },
    })
    expect((await db.draft_carreteiro_siga.get('carreteiro-rascunho'))?.lastUpdatedAt).toBe(7)
    expect(await db.out_parte_diaria_siga.get('pd-pendente')).toMatchObject({
      syncStatus: 'PENDING',
      mveId: 9,
      mve: { linhas: [{ id: 'l1', medicaoTermino: 1300 }] },
    })
    expect((await db.draft_parte_diaria_siga.get('pd-rascunho'))?.lastUpdatedAt).toBe(9)
    // a fila continua consultável pelos índices que o envio usa
    expect(await db.out_parte_diaria_siga.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect(await db.out_parte_diaria_siga.where('mveId').equals(9).count()).toBe(1)

    // o cache por dia sai; entram as duas tabelas dos pacotes
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas.sort()).toEqual(
      [...tabelasAntigas.filter((t) => t !== 'cache_siga'), ...TABELAS_DOS_PACOTES].sort(),
    )
    // nascem vazias e aceitam gravação pela chave composta (obra, módulo, parte)
    expect(await db.pacote_siga.count()).toBe(0)
    await db.pacote_siga.bulkPut([
      { obraId: 'o1', modulo: 'carreteiro', parte: 'base', valor: { dt: '2026-11-30' } },
      { obraId: 'o1', modulo: 'parte_diaria', parte: 'base', valor: { dt: '2026-11-30' } },
      { obraId: 'o1', modulo: 'parte_diaria', parte: 'd:701', valor: { linhas: [] } },
    ])
    expect((await db.pacote_siga.get(['o1', 'parte_diaria', 'd:701']))?.valor).toEqual({ linhas: [] })
    expect(await db.pacote_siga.where('[obraId+modulo]').equals(['o1', 'parte_diaria']).count()).toBe(2)
    await db.pacote_estado.put({
      obraId: 'o1',
      modulo: 'carreteiro',
      usuarioId: 'u1',
      baixadoEm: 1,
      dataRef: '2026-11-30',
      bytes: 10,
      modo: 'ligada',
      itens: { caminhoes: 3 },
      tentativaEm: 1,
      falhas: 0,
      erro: null,
    })
    expect((await db.pacote_estado.get(['o1', 'carreteiro']))?.dataRef).toBe('2026-11-30')
    expect(await db.pacote_estado.where('obraId').equals('o1').count()).toBe(1)
  })

  it('quem tinha a versão 3 chega à 5 com as filas do Carreteiro e sem o cache antigo', async () => {
    const antigo = bancoAntigo(3)
    await antigo.open()
    await antigo.table('out_carreteiro_siga').put({
      id: 'carreteiro-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-11-28',
      capturedAt: '2026-11-28T12:00:00.000Z',
      ficha: { id: 'carreteiro-pendente', viagens: [{ id: 'v1' }] },
    })
    await antigo.table('cache_siga').put({ key: 'catalogo:o1', value: {}, fetchedAt: 5 })
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(5)
    expect((await db.out_carreteiro_siga.get('carreteiro-pendente'))?.syncStatus).toBe('PENDING')
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas).not.toContain('cache_siga')
    expect(tabelas).toEqual(expect.arrayContaining(['out_parte_diaria_siga', ...TABELAS_DOS_PACOTES]))
  })
})
