import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/core/db/dexie'
import type {
  CatCatalogo,
  CatDemandas,
  CatProgramacao,
  OutDemanda,
  OutFoto,
  OutProducao,
  OutProgramacao,
} from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import type { ItemProgramadoDto } from '@/types/programacao'
import {
  limparEnviadosDasTarefas,
  limparEnviadosDosTrechos,
  limparProducaoEnviada,
} from './limpeza'

const AGORA = new Date(2026, 11, 12, 10, 0, 0)
const ONTEM = new Date(2026, 11, 11, 15, 0, 0).toISOString()
const HOJE = new Date(2026, 11, 12, 8, 0, 0).toISOString()
const ENVIADO_EM = new Date(2026, 11, 11, 15, 5, 0).getTime()
const LISTA_PEDIDA_EM = new Date(2026, 11, 12, 9, 0, 0).getTime()

const catalogo = (organograma: boolean) =>
  ({
    obraId: 'o1',
    obra: { modalidade: 'conserva', organograma },
    frentes: [{ id: 'f1' }],
    equipes: [{ id: 'e1', frente_id: organograma ? 'f1' : null }],
  }) as unknown as CatCatalogo

const lista = (itens: Partial<DemandaItemDto>[]): CatDemandas =>
  ({
    obraId: 'o1',
    versao: 'v',
    tipos: [],
    itens: itens as DemandaItemDto[],
    geradoEm: null,
    pedidoEm: LISTA_PEDIDA_EM,
    fetchedAt: LISTA_PEDIDA_EM,
  }) as CatDemandas

const registro = (id: string, itemId: string, p: Partial<OutDemanda> = {}): OutDemanda =>
  ({
    id,
    obraId: 'o1',
    itemId,
    situacao: 'atendido',
    atendidoEm: ONTEM,
    obs: null,
    producaoAppUuid: null,
    rotulo: 'TRO 1 · item 1',
    resumo: null,
    capturedAt: ONTEM,
    cadastradorNome: 'x',
    syncStatus: 'SYNCED',
    lastSyncAttempt: ENVIADO_EM,
    ...p,
  }) as OutDemanda

const foto = (id: string, itemId: string | null, p: Partial<OutFoto> = {}): OutFoto =>
  ({
    id,
    obraId: 'o1',
    obraCodigo: 'X',
    empresaId: 'emp',
    producaoId: null,
    demandaItemId: itemId,
    capturedAt: ONTEM,
    mime: 'image/jpeg',
    sizeBytes: 1,
    syncStatus: 'SYNCED',
    lastSyncAttempt: ENVIADO_EM,
    ...p,
  }) as OutFoto

beforeEach(async () => {
  await Promise.all([
    db.cat_catalogo.clear(),
    db.cat_demandas.clear(),
    db.out_demanda.clear(),
    db.out_foto.clear(),
    db.cat_programacao.clear(),
    db.out_programacao.clear(),
  ])
})

describe('limparEnviadosDasTarefas', () => {
  it('tira do aparelho o atendimento e as fotos enviados da tarefa que saiu da lista', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_demandas.put(lista([{ id: 'aberto', situacao: 'aberto' }]))
    await db.out_demanda.bulkPut([registro('r1', 'feito'), registro('r2', 'feito', { situacao: 'em_atendimento' })])
    await db.out_foto.bulkPut([foto('f1', 'feito'), foto('f2', 'feito')])

    expect(await limparEnviadosDasTarefas('o1', AGORA)).toEqual({ registros: 2, fotos: 2 })
    expect(await db.out_demanda.count()).toBe(0)
    expect(await db.out_foto.count()).toBe(0)
  })

  it('não mexe na tarefa que ainda está por fazer, no que é de hoje nem na foto sem tarefa', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_demandas.put(lista([{ id: 'aberto', situacao: 'aberto' }]))
    await db.out_demanda.bulkPut([
      registro('r1', 'aberto', { situacao: 'em_atendimento' }),
      registro('r2', 'feito-hoje', { capturedAt: HOJE, lastSyncAttempt: LISTA_PEDIDA_EM - 1 }),
    ])
    await db.out_foto.bulkPut([foto('f1', 'aberto'), foto('f2', null)])

    expect(await limparEnviadosDasTarefas('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })
    expect(await db.out_demanda.count()).toBe(2)
    expect(await db.out_foto.count()).toBe(2)
  })

  it('a tarefa com algo esperando a internet, ou recusado, fica inteira', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_demandas.put(lista([]))
    await db.out_demanda.bulkPut([
      registro('r1', 'a'),
      registro('r2', 'a', { syncStatus: 'REJEITADA' }),
      registro('r3', 'b'),
    ])
    await db.out_foto.bulkPut([foto('f1', 'a'), foto('f2', 'b'), foto('f3', 'b', { syncStatus: 'PENDING' })])

    expect(await limparEnviadosDasTarefas('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })
  })

  it('espera a lista ser pedida de novo depois do envio', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_demandas.put(lista([]))
    await db.out_demanda.put(registro('r1', 'a', { lastSyncAttempt: LISTA_PEDIDA_EM + 1 }))

    expect(await limparEnviadosDasTarefas('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })
  })

  it('na obra sem organograma não apaga nada', async () => {
    await db.cat_catalogo.put(catalogo(false))
    await db.cat_demandas.put(lista([]))
    await db.out_demanda.put(registro('r1', 'a'))
    await db.out_foto.put(foto('f1', 'a'))

    expect(await limparEnviadosDasTarefas('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })
    expect(await db.out_demanda.count()).toBe(1)
    expect(await db.out_foto.count()).toBe(1)
  })
})

describe('limpeza da produção enviada', () => {
  const HA_20_DIAS = new Date(2026, 10, 22, 9, 0, 0).toISOString()
  const HA_5_DIAS = new Date(2026, 11, 7, 9, 0, 0).toISOString()

  const producao = (id: string, capturedAt: string, p: Partial<OutProducao> = {}): OutProducao =>
    ({
      id,
      obraId: 'o1',
      obraCodigo: 'X',
      dt: capturedAt.slice(0, 10),
      servicoId: 's1',
      quantidade: 1,
      capturedAt,
      syncStatus: 'SYNCED',
      ...p,
    }) as OutProducao

  beforeEach(async () => {
    await Promise.all([db.out_producao.clear(), db.out_foto.clear(), db.out_demanda.clear(), db.cat_catalogo.clear()])
  })

  it('sai o lançamento enviado há mais de 14 dias, com a foto dele já enviada; o recente e o da fila ficam', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.out_producao.bulkPut([
      producao('velho', HA_20_DIAS),
      producao('recente', HA_5_DIAS),
      producao('velho-na-fila', HA_20_DIAS, { syncStatus: 'FAILED' }),
    ])
    await db.out_foto.bulkPut([
      foto('f-velho', null, { producaoId: 'velho', capturedAt: HA_20_DIAS }),
      foto('f-recente', null, { producaoId: 'recente', capturedAt: HA_5_DIAS }),
    ])
    expect(await limparProducaoEnviada('o1', AGORA)).toEqual({ producoes: 1, fotos: 1 })
    expect((await db.out_producao.toCollection().primaryKeys()).sort()).toEqual(['recente', 'velho-na-fila'])
    expect(await db.out_foto.toCollection().primaryKeys()).toEqual(['f-recente'])
  })

  it('fica o lançamento antigo que ainda segura uma foto por enviar ou a ligação com a demanda', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.out_producao.bulkPut([producao('com-foto', HA_20_DIAS), producao('com-ligacao', HA_20_DIAS)])
    await db.out_foto.put(foto('f1', null, { producaoId: 'com-foto', capturedAt: HA_20_DIAS, syncStatus: 'PENDING' }))
    await db.out_demanda.put(
      registro('r1', 'i1', { producaoAppUuid: 'com-ligacao', situacao: 'em_atendimento', syncStatus: 'FAILED' }),
    )
    expect(await limparProducaoEnviada('o1', AGORA)).toEqual({ producoes: 0, fotos: 0 })
    expect(await db.out_producao.count()).toBe(2)
  })

  it('nas outras obras nada sai', async () => {
    await db.cat_catalogo.put(catalogo(false))
    await db.out_producao.put(producao('velho', HA_20_DIAS))
    expect(await limparProducaoEnviada('o1', AGORA)).toEqual({ producoes: 0, fotos: 0 })
    expect(await db.out_producao.count()).toBe(1)
  })
})

describe('limparEnviadosDosTrechos', () => {
  const programacao = (itens: string[]): CatProgramacao =>
    ({
      obraId: 'o1',
      versao: 'v',
      semanas: [
        {
          id: 's1',
          inicio: '2026-12-07',
          fim: '2026-12-13',
          itens: itens.map((id) => ({ id }) as ItemProgramadoDto),
        },
      ],
      geradoEm: null,
      fetchedAt: LISTA_PEDIDA_EM,
    }) as CatProgramacao

  const conclusao = (
    id: string,
    itemId: string,
    p: Partial<OutProgramacao> = {},
  ): OutProgramacao => ({
    id,
    obraId: 'o1',
    itemId,
    concluidoEm: ONTEM,
    rotulo: 'Roçada manual',
    texto: null,
    capturedAt: ONTEM,
    cadastradorNome: 'x',
    syncStatus: 'SYNCED',
    lastSyncAttempt: ENVIADO_EM,
    ...p,
  })
  const fotoDoTrecho = (id: string, itemId: string, p: Partial<OutFoto> = {}): OutFoto =>
    foto(id, null, { programacaoItemId: itemId, ...p })

  it('o trecho que saiu da lista leva o concluir e as fotos enviados de antes de hoje', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_programacao.put(programacao(['na-lista']))
    await db.out_programacao.bulkPut([conclusao('c1', 'saiu')])
    await db.out_foto.bulkPut([
      fotoDoTrecho('f1', 'saiu'),
      fotoDoTrecho('f2', 'saiu'),
      fotoDoTrecho('f3', 'na-lista'),
    ])

    expect(await limparEnviadosDosTrechos('o1', AGORA)).toEqual({ registros: 1, fotos: 2 })
    expect(await db.out_programacao.count()).toBe(0)
    // a foto do trecho que ainda está por fazer fica: a tela dele mostra
    expect((await db.out_foto.toArray()).map((f) => f.id)).toEqual(['f3'])
  })

  it('fica o de hoje, o que a programação guardada ainda não viu e o trecho com algo por enviar', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_programacao.put(programacao([]))
    await db.out_programacao.bulkPut([
      conclusao('hoje', 't-hoje', { capturedAt: HOJE }),
      conclusao('nao-visto', 't-nao-visto', { lastSyncAttempt: LISTA_PEDIDA_EM + 1 }),
      conclusao('esperando', 't-esperando', { syncStatus: 'PENDING', lastSyncAttempt: null }),
      conclusao('com-foto', 't-com-foto'),
    ])
    await db.out_foto.bulkPut([
      fotoDoTrecho('f-esperando', 't-esperando'),
      fotoDoTrecho('f-pendente', 't-com-foto', { syncStatus: 'PENDING', lastSyncAttempt: null }),
    ])

    expect(await limparEnviadosDosTrechos('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })
    expect(await db.out_programacao.count()).toBe(4)
    expect(await db.out_foto.count()).toBe(2)
  })

  it('a conclusão recusada sai quando o trecho não está mais na lista; com o trecho na lista, fica para refazer', async () => {
    await db.cat_catalogo.put(catalogo(true))
    await db.cat_programacao.put(programacao(['na-lista']))
    await db.out_programacao.bulkPut([
      conclusao('r-saiu', 'saiu', {
        syncStatus: 'REJEITADA',
        failureReason: 'O trecho programado é de outra equipe',
      }),
      conclusao('r-fica', 'na-lista', {
        syncStatus: 'REJEITADA',
        failureReason: 'O trecho programado é de outra equipe',
      }),
    ])

    expect(await limparEnviadosDosTrechos('o1', AGORA)).toEqual({ registros: 1, fotos: 0 })
    expect((await db.out_programacao.toArray()).map((r) => r.id)).toEqual(['r-fica'])
  })

  it('não mexe na obra sem organograma nem nas fotos que não são de trecho', async () => {
    await db.cat_catalogo.put(catalogo(false))
    await db.cat_programacao.put(programacao([]))
    await db.out_programacao.bulkPut([conclusao('c1', 'saiu')])
    await db.out_foto.bulkPut([fotoDoTrecho('f1', 'saiu')])
    expect(await limparEnviadosDosTrechos('o1', AGORA)).toEqual({ registros: 0, fotos: 0 })

    await db.cat_catalogo.put(catalogo(true))
    await db.out_foto.bulkPut([foto('f-demanda', 'item-de-demanda'), foto('f-solta', null)])
    expect(await limparEnviadosDosTrechos('o1', AGORA)).toEqual({ registros: 1, fotos: 1 })
    expect((await db.out_foto.toArray()).map((f) => f.id).sort()).toEqual(['f-demanda', 'f-solta'])
  })
})
