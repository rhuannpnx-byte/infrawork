import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** O banco como cada versão anterior do app deixou no aparelho. */
function bancoAntigo(ate: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14): Dexie {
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
  if (ate >= 5) {
    antigo.version(5).stores({
      pacote_siga: '&[obraId+modulo+parte], [obraId+modulo]',
      pacote_estado: '&[obraId+modulo], obraId',
      cache_siga: null,
    })
  }
  if (ate >= 6) antigo.version(6).stores({ cat_eixo: '&[obraId+trechoId], obraId' })
  if (ate >= 7)
    antigo.version(7).stores({
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId',
      cat_demandas: '&obraId',
      cat_demanda_foto: '&id, obraId, itemId',
      out_demanda: '&id, syncStatus, obraId, itemId, capturedAt',
    })
  if (ate >= 8) antigo.version(8).stores({ cat_programacao: '&obraId' })
  if (ate >= 9) antigo.version(9).stores({ cat_estoque: '&obraId' })
  // a versão do painel do serviço, retirada: as séries dos serviços por obra
  if (ate >= 10) antigo.version(10).stores({ cat_painel_series: '&obraId' })
  if (ate >= 11) antigo.version(11).stores({ cat_painel_series: null })
  if (ate >= 12)
    antigo.version(12).stores({
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt], programacaoItemId',
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId, programacaoItemId',
      out_programacao: '&id, syncStatus, obraId, itemId, capturedAt',
    })
  if (ate >= 13) antigo.version(13).stores({ out_posicao: '&id, [userId+em], em' })
  if (ate >= 14)
    antigo.version(14).stores({
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId, programacaoItemId, jornadaId',
      cat_jornada: '&obraId',
      out_jornada: '&id, syncStatus, obraId, [equipeId+data]',
    })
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
const TABELAS_DAS_DEMANDAS = ['cat_demandas', 'cat_demanda_foto', 'out_demanda']
const TABELAS_DA_PROGRAMACAO = ['cat_programacao']
const TABELAS_DO_ESTOQUE = ['cat_estoque']
/** a fila do "concluir" do trecho programado (v12) */
const TABELAS_DA_TAREFA = ['out_programacao']
/** a fila das posições do aparelho (v13) */
const TABELAS_DA_POSICAO = ['out_posicao']
/** a abertura de jornada das equipes (v14) */
const TABELAS_DA_JORNADA = ['cat_jornada', 'out_jornada']
/** a tarefa em andamento (v15) */
const TABELAS_DA_EXECUCAO = ['cat_execucao', 'out_execucao']
const VERSAO_ATUAL = 15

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
    expect(db.verno).toBe(VERSAO_ATUAL)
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
        'cat_eixo',
        ...TABELAS_DAS_DEMANDAS,
        ...TABELAS_DA_PROGRAMACAO,
        ...TABELAS_DO_ESTOQUE,
        ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO,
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
    expect(db.verno).toBe(VERSAO_ATUAL)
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
      [
        ...tabelasAntigas.filter((t) => t !== 'cache_siga'),
        ...TABELAS_DOS_PACOTES,
        'cat_eixo',
        ...TABELAS_DAS_DEMANDAS,
        ...TABELAS_DA_PROGRAMACAO,
        ...TABELAS_DO_ESTOQUE,
        ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO,
      ].sort(),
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

  it('quem tinha a versão 3 chega à atual com as filas do Carreteiro e sem o cache antigo', async () => {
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
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect((await db.out_carreteiro_siga.get('carreteiro-pendente'))?.syncStatus).toBe('PENDING')
    const tabelas = db.tables.map((t) => t.name)
    expect(tabelas).not.toContain('cache_siga')
    expect(tabelas).toEqual(expect.arrayContaining(['out_parte_diaria_siga', ...TABELAS_DOS_PACOTES]))
  })

  it('quem tinha a versão 5 sobe para a atual sem perder nenhuma fila, rascunho, pacote nem catálogo, e ganha o eixo', async () => {
    const antigo = bancoAntigo(5)
    await antigo.open()
    expect(antigo.verno).toBe(5)
    await antigo.table('out_producao').bulkPut([
      { id: 'p-pendente', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-11-30', capturedAt: '2026-11-30T12:00:00.000Z', quantidade: 12.5 },
      { id: 'p-recusada', syncStatus: 'REJEITADA', obraId: 'o1', dt: '2026-11-30', capturedAt: '2026-11-30T12:00:00.000Z', failureReason: 'Informe o local' },
      { id: 'p-enviada', syncStatus: 'SYNCED', obraId: 'o1', dt: '2026-11-29', capturedAt: '2026-11-29T12:00:00.000Z' },
    ])
    await antigo.table('out_foto').put({ id: 'f1', syncStatus: 'PENDING', obraId: 'o1', capturedAt: 'x', producaoId: 'p-pendente' })
    await antigo.table('out_ficha').put({ id: 'fi1', syncStatus: 'FAILED', obraId: 'o1', dt: '2026-11-30', capturedAt: 'x', viagens: [] })
    await antigo.table('out_carreteiro_siga').put({ id: 'c1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-11-30', capturedAt: 'x', ficha: { viagens: [{ id: 'v' }] } })
    await antigo.table('out_parte_diaria_siga').put({ id: 'pd1', syncStatus: 'PENDING', obraId: 'o1', mveId: 7, dt: '2026-11-30', capturedAt: 'x' })
    await antigo.table('draft_carreteiro_siga').put({ id: 'dc1', obraId: 'o1', lastUpdatedAt: 3, state: '{}' })
    await antigo.table('draft_parte_diaria_siga').put({ id: 'dp1', obraId: 'o1', lastUpdatedAt: 4, state: '{}' })
    await antigo.table('cat_catalogo').put({ obraId: 'o1', versao: 'v1', fetchedAt: 9 })
    await antigo.table('pacote_siga').put({ obraId: 'o1', modulo: 'carreteiro', parte: 'base', valor: { ok: 1 } })
    await antigo.table('pacote_estado').put({ obraId: 'o1', modulo: 'carreteiro', baixadoEm: 5 })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [
        ...tabelasAntigas,
        'cat_eixo',
        ...TABELAS_DAS_DEMANDAS,
        ...TABELAS_DA_PROGRAMACAO,
        ...TABELAS_DO_ESTOQUE,
        ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO,
      ].sort(),
    )
    // a fila de produção inteira, com a situação de cada lançamento, e consultável pelos índices do envio
    expect((await db.out_producao.get('p-pendente'))?.quantidade).toBe(12.5)
    expect((await db.out_producao.get('p-recusada'))?.failureReason).toBe('Informe o local')
    expect(await db.out_producao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(await db.out_producao.where('[obraId+dt]').equals(['o1', '2026-11-30']).count()).toBe(2)
    expect((await db.out_foto.get('f1'))?.producaoId).toBe('p-pendente')
    expect((await db.out_ficha.get('fi1'))?.syncStatus).toBe('FAILED')
    expect(await db.out_carreteiro_siga.get('c1')).toMatchObject({ ficha: { viagens: [{ id: 'v' }] } })
    expect((await db.out_parte_diaria_siga.get('pd1'))?.mveId).toBe(7)
    expect((await db.draft_carreteiro_siga.get('dc1'))?.lastUpdatedAt).toBe(3)
    expect((await db.draft_parte_diaria_siga.get('dp1'))?.lastUpdatedAt).toBe(4)
    expect((await db.cat_catalogo.get('o1'))?.versao).toBe('v1')
    expect((await db.pacote_siga.get(['o1', 'carreteiro', 'base']))?.valor).toEqual({ ok: 1 })
    // o eixo nasce vazio e é guardado por obra e local
    expect(await db.cat_eixo.count()).toBe(0)
    const eixo = {
      obraId: 'o1', trechoId: 't1', fetchedAt: 1, trecho_id: 't1', versao: 'abc', passo_m: 50,
      pontos: [[-16.7, -49.3, 0], [-16.7, -49.3005, 53.2]] as [number, number, number][],
      comprimento_m: 53.2, geometry_comprimento_m: 53.2, geometry_sentido: 'natural' as const, marcos: [],
    }
    await db.cat_eixo.bulkPut([eixo, { ...eixo, trechoId: 't2', trecho_id: 't2' }, { ...eixo, obraId: 'o2' }])
    expect((await db.cat_eixo.get(['o1', 't1']))?.versao).toBe('abc')
    expect(await db.cat_eixo.where('obraId').equals('o1').count()).toBe(2)
  })

  it('quem tinha a versão 6 sobe para a atual sem perder nenhuma fila (fotos com o arquivo inclusive) e ganha as demandas', async () => {
    const antigo = bancoAntigo(6)
    await antigo.open()
    expect(antigo.verno).toBe(6)
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).buffer
    await antigo.table('out_producao').bulkPut([
      { id: 'p-pendente', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-01', capturedAt: '2026-12-01T10:00:00.000Z', quantidade: 0.52 },
      { id: 'p-recusada', syncStatus: 'REJEITADA', obraId: 'o1', dt: '2026-12-01', capturedAt: '2026-12-01T10:00:00.000Z', failureReason: 'Informe o lado' },
    ])
    await antigo.table('out_foto').bulkPut([
      { id: 'f-pendente', syncStatus: 'PENDING', obraId: 'o1', capturedAt: '2026-12-01T10:01:00.000Z', producaoId: 'p-pendente', fileData: jpeg, mime: 'image/jpeg' },
      { id: 'f-falhou', syncStatus: 'FAILED', obraId: 'o1', capturedAt: '2026-12-01T10:02:00.000Z', producaoId: null, retryCount: 2 },
    ])
    await antigo.table('out_ficha').put({ id: 'fi1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', viagens: [{ id: 'v1' }] })
    await antigo.table('out_carreteiro_siga').put({ id: 'c1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', ficha: { viagens: [] } })
    await antigo.table('out_parte_diaria_siga').put({ id: 'pd1', syncStatus: 'FAILED', obraId: 'o1', mveId: 3, dt: '2026-12-01', capturedAt: 'x' })
    await antigo.table('draft_ficha').put({ id: 'df1', obraId: 'o1', dt: '2026-12-01', lastUpdatedAt: 1 })
    await antigo.table('cat_eixo').put({ obraId: 'o1', trechoId: 't1', fetchedAt: 1, versao: 'e1', pontos: [] })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [
        ...tabelasAntigas,
        ...TABELAS_DAS_DEMANDAS,
        ...TABELAS_DA_PROGRAMACAO,
        ...TABELAS_DO_ESTOQUE,
        ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO,
      ].sort(),
    )
    // as filas inteiras, consultáveis pelos índices do envio
    expect(await db.out_producao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect((await db.out_producao.get('p-recusada'))?.failureReason).toBe('Informe o lado')
    const foto = await db.out_foto.get('f-pendente')
    expect(foto?.producaoId).toBe('p-pendente')
    expect(new Uint8Array(foto!.fileData!)).toEqual(new Uint8Array(jpeg))
    expect(await db.out_foto.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(2)
    expect(await db.out_foto.where('producaoId').equals('p-pendente').count()).toBe(1)
    expect((await db.out_ficha.get('fi1'))?.viagens).toHaveLength(1)
    expect((await db.out_carreteiro_siga.get('c1'))?.syncStatus).toBe('PENDING')
    expect((await db.out_parte_diaria_siga.get('pd1'))?.syncStatus).toBe('FAILED')
    expect(await db.draft_ficha.get('df1')).toBeDefined()
    expect((await db.cat_eixo.get(['o1', 't1']))?.versao).toBe('e1')
    // a foto antiga não tem item de demanda; a nova da correção é achada pelo índice do item
    expect(await db.out_foto.where('demandaItemId').equals('item-1').count()).toBe(0)
    await db.out_foto.put({ ...foto!, id: 'f-correcao', producaoId: null, demandaItemId: 'item-1', demandaRotulo: 'TRO 1 · item 1' })
    expect((await db.out_foto.where('demandaItemId').equals('item-1').first())?.id).toBe('f-correcao')
    // o índice do item só tem as fotos da correção (a tela lê por ele sem carregar as fotos da produção)
    expect(await db.out_foto.orderBy('demandaItemId').primaryKeys()).toEqual(['f-correcao'])
    // as tabelas das demandas nascem vazias e respondem pelos índices
    expect(await db.cat_demandas.count()).toBe(0)
    await db.cat_demandas.put({ obraId: 'o1', versao: 'v1', tipos: [], itens: [], geradoEm: null, pedidoEm: 1, fetchedAt: 2 })
    expect((await db.cat_demandas.get('o1'))?.versao).toBe('v1')
    await db.cat_demanda_foto.put({ id: 'ev1', obraId: 'o1', itemId: 'item-1', storageKey: 'e/o1/demanda/x.jpg', mime: 'image/jpeg', bytes: 7, fileData: jpeg, fetchedAt: 1 })
    expect(await db.cat_demanda_foto.where('itemId').equals('item-1').count()).toBe(1)
    await db.out_demanda.put({
      id: 'a1', obraId: 'o1', itemId: 'item-1', situacao: 'atendido', atendidoEm: '2026-12-01T10:05:00.000Z', obs: null,
      producaoAppUuid: null, rotulo: 'TRO 1 · item 1', resumo: null, capturedAt: '2026-12-01T10:05:00.000Z',
      cadastradorNome: 'Apontador', syncStatus: 'PENDING',
    })
    expect(await db.out_demanda.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect(await db.out_demanda.where('itemId').equals('item-1').count()).toBe(1)
  })
  it('quem tinha a versão 7 sobe para a atual sem perder nenhuma fila, rascunho nem lista de demandas, e ganha a programação', async () => {
    const antigo = bancoAntigo(7)
    await antigo.open()
    expect(antigo.verno).toBe(7)
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]).buffer
    await antigo.table('out_producao').bulkPut([
      { id: 'p-pendente', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-01', capturedAt: '2026-12-01T10:00:00.000Z', quantidade: 0.4, frenteId: 'f1', equipamentoId: 'tp03', lado: 'LD' },
      { id: 'p-falhou', syncStatus: 'FAILED', obraId: 'o1', dt: '2026-12-01', capturedAt: '2026-12-01T10:05:00.000Z', retryCount: 3 },
      { id: 'p-recusada', syncStatus: 'REJEITADA', obraId: 'o1', dt: '2026-11-30', capturedAt: '2026-11-30T10:00:00.000Z', failureReason: 'Informe o lado' },
      { id: 'p-enviada', syncStatus: 'SYNCED', obraId: 'o1', dt: '2026-11-30', capturedAt: '2026-11-30T09:00:00.000Z' },
    ])
    await antigo.table('out_foto').bulkPut([
      { id: 'f-producao', syncStatus: 'PENDING', obraId: 'o1', capturedAt: 'x', producaoId: 'p-pendente', fileData: jpeg, mime: 'image/jpeg' },
      { id: 'f-correcao', syncStatus: 'PENDING', obraId: 'o1', capturedAt: 'x', producaoId: null, demandaItemId: 'item-1', fileData: jpeg },
    ])
    await antigo.table('out_demanda').put({ id: 'a1', syncStatus: 'PENDING', obraId: 'o1', itemId: 'item-1', capturedAt: 'x', situacao: 'atendido' })
    await antigo.table('cat_demandas').put({ obraId: 'o1', versao: 'v-dem', tipos: [], itens: [{ id: 'item-1' }], geradoEm: null, pedidoEm: 1, fetchedAt: 2 })
    await antigo.table('cat_demanda_foto').put({ id: 'ev1', obraId: 'o1', itemId: 'item-1', storageKey: 'k', mime: 'image/jpeg', bytes: 7, fileData: jpeg, fetchedAt: 1 })
    await antigo.table('out_ficha').put({ id: 'fi1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', viagens: [{ id: 'v1' }] })
    await antigo.table('out_carreteiro_siga').put({ id: 'c1', syncStatus: 'FAILED', obraId: 'o1', dt: '2026-12-01', capturedAt: 'x', ficha: { viagens: [] } })
    await antigo.table('out_parte_diaria_siga').put({ id: 'pd1', syncStatus: 'PENDING', obraId: 'o1', mveId: 4, dt: '2026-12-01', capturedAt: 'x' })
    await antigo.table('draft_ficha').put({ id: 'df1', obraId: 'o1', dt: '2026-12-01', lastUpdatedAt: 1 })
    await antigo.table('draft_carreteiro_siga').put({ id: 'dc1', obraId: 'o1', lastUpdatedAt: 5, state: '{}' })
    await antigo.table('draft_parte_diaria_siga').put({ id: 'dp1', obraId: 'o1', lastUpdatedAt: 6, state: '{}' })
    await antigo.table('cat_eixo').put({ obraId: 'o1', trechoId: 't1', fetchedAt: 1, versao: 'e1', pontos: [] })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [
        ...tabelasAntigas,
        ...TABELAS_DA_PROGRAMACAO,
        ...TABELAS_DO_ESTOQUE,
        ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO,
      ].sort(),
    )
    // a fila de produção inteira, com a situação de cada lançamento, e consultável pelos índices do envio e da semana
    expect(await db.out_producao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(2)
    expect((await db.out_producao.get('p-recusada'))?.failureReason).toBe('Informe o lado')
    expect(await db.out_producao.get('p-pendente')).toMatchObject({ frenteId: 'f1', equipamentoId: 'tp03', lado: 'LD' })
    expect(
      await db.out_producao.where('[obraId+dt]').between(['o1', '2026-11-30'], ['o1', '2026-12-06'], true, true).count(),
    ).toBe(4)
    // as fotos com o arquivo, a da correção pelo índice do item
    expect(new Uint8Array((await db.out_foto.get('f-producao'))!.fileData!)).toEqual(new Uint8Array(jpeg))
    expect(await db.out_foto.where('demandaItemId').equals('item-1').count()).toBe(1)
    expect(await db.out_foto.where('syncStatus').equals('PENDING').count()).toBe(2)
    // as demandas (lista, fotos de evidência e a fila de atendimentos) ficam
    expect((await db.cat_demandas.get('o1'))?.versao).toBe('v-dem')
    expect(await db.cat_demanda_foto.where('itemId').equals('item-1').count()).toBe(1)
    expect(await db.out_demanda.where('syncStatus').equals('PENDING').count()).toBe(1)
    // as outras filas e os rascunhos
    expect((await db.out_ficha.get('fi1'))?.viagens).toHaveLength(1)
    expect((await db.out_carreteiro_siga.get('c1'))?.syncStatus).toBe('FAILED')
    expect((await db.out_parte_diaria_siga.get('pd1'))?.mveId).toBe(4)
    expect(await db.draft_ficha.get('df1')).toBeDefined()
    expect((await db.draft_carreteiro_siga.get('dc1'))?.lastUpdatedAt).toBe(5)
    expect((await db.draft_parte_diaria_siga.get('dp1'))?.lastUpdatedAt).toBe(6)
    expect((await db.cat_eixo.get(['o1', 't1']))?.versao).toBe('e1')
    // a programação nasce vazia e é guardada por obra
    expect(await db.cat_programacao.count()).toBe(0)
    await db.cat_programacao.put({ obraId: 'o1', versao: 'v-prog', semanas: [], geradoEm: null, fetchedAt: 3 })
    await db.cat_programacao.put({ obraId: 'o2', versao: null, semanas: [], geradoEm: null, fetchedAt: 4, semSuporte: true })
    expect((await db.cat_programacao.get('o1'))?.versao).toBe('v-prog')
    expect(await db.cat_programacao.where('obraId').anyOf(['o1', 'o2']).count()).toBe(2)
  })
  it('quem tinha a versão 8 sobe para a atual sem perder nenhuma fila nem a programação, e ganha o estoque', async () => {
    const antigo = bancoAntigo(8)
    await antigo.open()
    expect(antigo.verno).toBe(8)
    await antigo.table('out_producao').put({ id: 'p1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-07', capturedAt: 'x' })
    await antigo.table('out_foto').put({ id: 'f1', syncStatus: 'PENDING', obraId: 'o1', capturedAt: 'x', producaoId: 'p1' })
    await antigo.table('out_demanda').put({ id: 'a1', syncStatus: 'PENDING', obraId: 'o1', itemId: 'i1', capturedAt: 'x' })
    await antigo.table('cat_programacao').put({ obraId: 'o1', versao: 'v-prog', semanas: [], geradoEm: null, fetchedAt: 3 })
    await antigo.table('cat_painel').put({ obraId: 'o1', versao: 'v-painel', fetchedAt: 1 })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...tabelasAntigas, ...TABELAS_DO_ESTOQUE, ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO].sort(),
    )
    expect(await db.out_producao.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect(await db.out_foto.where('producaoId').equals('p1').count()).toBe(1)
    expect(await db.out_demanda.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect((await db.cat_programacao.get('o1'))?.versao).toBe('v-prog')
    expect((await db.cat_painel.get('o1'))?.versao).toBe('v-painel')
    // o estoque nasce vazio e é guardado por obra
    expect(await db.cat_estoque.count()).toBe(0)
    await db.cat_estoque.put({ obraId: 'o1', ativos: [], consumo: null, fetchedAt: 5 })
    expect((await db.cat_estoque.get('o1'))?.fetchedAt).toBe(5)
  })
  it('quem abriu a versão do painel do serviço (10) perde a tabela das séries e mantém as filas e os catálogos', async () => {
    const antigo = bancoAntigo(10)
    await antigo.open()
    expect(antigo.verno).toBe(10)
    await antigo.table('out_producao').put({ id: 'p1', syncStatus: 'PENDING', obraId: 'o1', dt: '2026-12-08', capturedAt: 'x' })
    await antigo.table('cat_painel').put({ obraId: 'o1', versao: 'v-painel', fetchedAt: 1 })
    await antigo.table('cat_estoque').put({ obraId: 'o1', ativos: [], consumo: null, fetchedAt: 5 })
    await antigo.table('cat_painel_series').put({ obraId: 'o1', versaoPainel: 'v-painel', fetchedAt: 2 })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...tabelasAntigas.filter((n) => n !== 'cat_painel_series'), ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO].sort(),
    )
    expect(db.backendDB().objectStoreNames.contains('cat_painel_series')).toBe(false)
    expect(await db.out_producao.where('syncStatus').equals('PENDING').count()).toBe(1)
    expect((await db.cat_painel.get('o1'))?.versao).toBe('v-painel')
    expect((await db.cat_estoque.get('o1'))?.fetchedAt).toBe(5)
  })
  it('quem tinha a versão 11 sobe para a atual sem perder nenhuma fila e ganha o trecho programado no lançamento e na foto', async () => {
    const antigo = bancoAntigo(11)
    await antigo.open()
    expect(antigo.verno).toBe(11)
    await antigo.table('out_producao').bulkPut([
      {
        id: 'p-pendente',
        syncStatus: 'PENDING',
        obraId: 'o1',
        dt: '2026-12-10',
        capturedAt: 'x',
        quantidade: 0.6,
      },
      {
        id: 'p-enviada',
        syncStatus: 'SYNCED',
        obraId: 'o1',
        dt: '2026-12-09',
        capturedAt: 'w',
        quantidade: 0.9,
      },
    ])
    await antigo.table('out_foto').bulkPut([
      {
        id: 'f-demanda',
        syncStatus: 'PENDING',
        obraId: 'o1',
        capturedAt: 'x',
        producaoId: null,
        demandaItemId: 'i1',
        fileData: new Uint8Array([1, 2, 3]).buffer,
      },
      {
        id: 'f-producao',
        syncStatus: 'FAILED',
        obraId: 'o1',
        capturedAt: 'y',
        producaoId: 'p-pendente',
      },
    ])
    await antigo
      .table('out_demanda')
      .put({ id: 'a1', syncStatus: 'PENDING', obraId: 'o1', itemId: 'i1', capturedAt: 'x' })
    await antigo
      .table('cat_programacao')
      .put({ obraId: 'o1', versao: 'v-prog', semanas: [], geradoEm: null, fetchedAt: 3 })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...tabelasAntigas, ...TABELAS_DA_TAREFA, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO].sort(),
    )
    // as filas inteiras, pelos índices de antes
    expect(await db.out_producao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(
      await db.out_producao
        .where('[obraId+dt]')
        .between(['o1', '2026-12-07'], ['o1', '2026-12-13'], true, true)
        .count(),
    ).toBe(2)
    expect((await db.out_producao.get('p-pendente'))?.quantidade).toBe(0.6)
    expect(await db.out_foto.where('demandaItemId').equals('i1').count()).toBe(1)
    expect((await db.out_foto.get('f-demanda'))?.fileData?.byteLength).toBe(3)
    expect(await db.out_foto.where('producaoId').equals('p-pendente').count()).toBe(1)
    expect(await db.out_demanda.where('itemId').equals('i1').count()).toBe(1)
    expect((await db.cat_programacao.get('o1'))?.versao).toBe('v-prog')
    // o que já estava na fila não é de trecho nenhum; o lançamento e a foto novos são achados pelo trecho
    expect(await db.out_producao.where('programacaoItemId').equals('t1').count()).toBe(0)
    await db.out_producao.update('p-pendente', { programacaoItemId: 't1' })
    expect(
      (await db.out_producao.where('programacaoItemId').equals('t1').primaryKeys()) as string[],
    ).toEqual(['p-pendente'])
    await db.out_foto.update('f-producao', { programacaoItemId: 't1' })
    expect(await db.out_foto.where('programacaoItemId').equals('t1').count()).toBe(1)
    // a fila do "concluir" nasce vazia e é lida pela situação, pela obra e pelo trecho
    expect(await db.out_programacao.count()).toBe(0)
    await db.out_programacao.put({
      id: 'c1',
      obraId: 'o1',
      itemId: 't1',
      concluidoEm: '2026-12-10T15:00:00.000Z',
      rotulo: 'Roçada manual',
      texto: null,
      capturedAt: '2026-12-10T15:00:00.000Z',
      cadastradorNome: 'Equipe',
      syncStatus: 'PENDING',
    })
    expect(await db.out_programacao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(await db.out_programacao.where('itemId').equals('t1').count()).toBe(1)
    expect(await db.out_programacao.where('obraId').equals('o1').count()).toBe(1)
  })

  it('quem tinha a versão 12 sobe para a atual sem perder nenhuma fila e ganha a fila das posições', async () => {
    const antigo = bancoAntigo(12)
    await antigo.open()
    expect(antigo.verno).toBe(12)
    await antigo.table('out_producao').put({
      id: 'p-trecho',
      syncStatus: 'PENDING',
      obraId: 'o1',
      dt: '2026-12-11',
      capturedAt: 'x',
      programacaoItemId: 't1',
    })
    await antigo.table('out_foto').put({
      id: 'f-trecho',
      syncStatus: 'PENDING',
      obraId: 'o1',
      capturedAt: 'x',
      producaoId: null,
      programacaoItemId: 't1',
      fileData: new Uint8Array([4, 5]).buffer,
    })
    await antigo
      .table('out_programacao')
      .put({ id: 'c1', syncStatus: 'PENDING', obraId: 'o1', itemId: 't1', capturedAt: 'x' })
    await antigo
      .table('out_demanda')
      .put({ id: 'a1', syncStatus: 'FAILED', obraId: 'o1', itemId: 'i1', capturedAt: 'x' })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual(
      [...tabelasAntigas, ...TABELAS_DA_POSICAO, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO].sort(),
    )
    // as filas inteiras, pelos índices de antes
    expect(
      (await db.out_producao.where('programacaoItemId').equals('t1').primaryKeys()) as string[],
    ).toEqual(['p-trecho'])
    expect((await db.out_foto.get('f-trecho'))?.fileData?.byteLength).toBe(2)
    expect(await db.out_programacao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(await db.out_demanda.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    // a fila das posições nasce vazia e é lida pela conta, da mais antiga para a mais nova
    expect(await db.out_posicao.count()).toBe(0)
    const posicao = (id: string, userId: string, em: number) => ({
      id,
      userId,
      obraId: 'o1',
      aparelhoId: 'a1',
      em,
      lat: -16.5,
      lng: -49.3,
      precisaoM: 8,
      velocidadeMs: null,
      rumo: null,
    })
    await db.out_posicao.bulkPut([
      posicao('x2', 'u1', 200),
      posicao('x1', 'u1', 100),
      posicao('y1', 'u2', 50),
    ])
    expect(
      (
        await db.out_posicao
          .where('[userId+em]')
          .between(['u1', 0], ['u1', Infinity], true, true)
          .toArray()
      ).map((p) => p.id),
    ).toEqual(['x1', 'x2'])
    expect((await db.out_posicao.orderBy('em').first())?.id).toBe('y1')
  })

  it('quem tinha a versão 13 sobe para a atual sem perder nenhuma fila e ganha a abertura de jornada', async () => {
    const antigo = bancoAntigo(13)
    await antigo.open()
    expect(antigo.verno).toBe(13)
    await antigo.table('out_foto').put({
      id: 'f-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      capturedAt: 'x',
      producaoId: null,
      fileData: new Uint8Array([1, 2, 3]).buffer,
    })
    await antigo.table('out_posicao').put({ id: 'x1', userId: 'u1', obraId: 'o1', em: 1 })
    await antigo
      .table('out_programacao')
      .put({ id: 'c1', syncStatus: 'PENDING', obraId: 'o1', itemId: 't1', capturedAt: 'x' })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual([...tabelasAntigas, ...TABELAS_DA_JORNADA, ...TABELAS_DA_EXECUCAO].sort())
    expect((await db.out_foto.get('f-pendente'))?.fileData?.byteLength).toBe(3)
    expect(await db.out_posicao.count()).toBe(1)
    expect(await db.out_programacao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    // a selfie é achada pela jornada; a fila das jornadas, pela situação, pela obra e pela equipe no dia
    await db.out_foto.update('f-pendente', { jornadaId: 'j1' })
    expect(await db.out_foto.where('jornadaId').equals('j1').count()).toBe(1)
    await db.out_jornada.put({
      id: 'j1',
      obraId: 'o1',
      equipeId: 'e1',
      equipeNome: 'Roçada 01',
      encarregadoNome: null,
      data: '2026-12-15',
      abertaEm: 'x',
      efetivo: [],
      fotoId: 'f-pendente',
      lat: null,
      lng: null,
      trechoId: null,
      posicaoM: null,
      localTexto: null,
      capturedAt: 'x',
      cadastradorNome: 'Equipe',
      syncStatus: 'PENDING',
    })
    expect(await db.out_jornada.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(await db.out_jornada.where('obraId').equals('o1').count()).toBe(1)
    expect(await db.out_jornada.where('[equipeId+data]').equals(['e1', '2026-12-15']).count()).toBe(1)
    expect(await db.cat_jornada.count()).toBe(0)
  })

  it('quem tinha a versão 14 sobe para a atual sem perder nenhuma fila e ganha a tarefa em andamento', async () => {
    const antigo = bancoAntigo(14)
    await antigo.open()
    expect(antigo.verno).toBe(14)
    await antigo.table('out_producao').put({
      id: 'p-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      capturedAt: 'x',
      dt: '2026-12-18',
    })
    await antigo.table('out_foto').put({
      id: 'f-pendente',
      syncStatus: 'PENDING',
      obraId: 'o1',
      capturedAt: 'x',
      producaoId: null,
      jornadaId: 'j1',
      fileData: new Uint8Array([1, 2, 3]).buffer,
    })
    await antigo.table('out_jornada').put({
      id: 'j1',
      syncStatus: 'PENDING',
      obraId: 'o1',
      equipeId: 'e1',
      data: '2026-12-18',
    })
    const tabelasAntigas = antigo.tables.map((t) => t.name)
    antigo.close()

    const { db } = await import('./dexie')
    await db.open()
    expect(db.verno).toBe(VERSAO_ATUAL)
    expect(db.tables.map((t) => t.name).sort()).toEqual([...tabelasAntigas, ...TABELAS_DA_EXECUCAO].sort())
    expect(await db.out_producao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect((await db.out_foto.get('f-pendente'))?.fileData?.byteLength).toBe(3)
    expect(await db.out_foto.where('jornadaId').equals('j1').count()).toBe(1)
    expect(await db.out_jornada.count()).toBe(1)
    // o lançamento e a foto da tarefa iniciada pela equipe são achados por ela
    await db.out_producao.update('p-pendente', { execucaoId: 'x1' })
    await db.out_foto.update('f-pendente', { execucaoId: 'x1' })
    expect(await db.out_producao.where('execucaoId').equals('x1').count()).toBe(1)
    expect(await db.out_foto.where('execucaoId').equals('x1').count()).toBe(1)
    await db.out_execucao.put({
      id: 'x1',
      obraId: 'o1',
      equipeId: 'e1',
      equipeNome: 'Roçada mecanizada TP 01',
      equipamentoId: null,
      origem: 'demanda',
      demandaItemId: 'd1',
      programacaoItemId: null,
      servicoId: null,
      servicoNome: null,
      rotulo: 'TRO 1 · item 1',
      trechoId: null,
      posicaoInicioM: null,
      localTexto: null,
      lat: null,
      lng: null,
      iniciadaEm: 'x',
      pausas: [],
      finalizadaEm: null,
      canceladaEm: null,
      atualizadaEm: 'x',
      capturedAt: 'x',
      cadastradorNome: 'Equipe',
      syncStatus: 'PENDING',
    })
    expect(await db.out_execucao.where('syncStatus').anyOf('PENDING', 'FAILED').count()).toBe(1)
    expect(await db.out_execucao.where('obraId').equals('o1').count()).toBe(1)
    expect(await db.out_execucao.where('demandaItemId').equals('d1').count()).toBe(1)
    expect(await db.cat_execucao.count()).toBe(0)
  })
})
