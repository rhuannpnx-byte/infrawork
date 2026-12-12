import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/core/db/dexie'
import type { OutFoto, OutProducao } from '@/core/db/entities'
import type { ItemProgramadoDto } from '@/types/programacao'

const pedirEnvio = vi.hoisted(() => vi.fn())
vi.mock('@/core/auth/SessionStore', () => ({
  sessionStore: { current: () => ({ userNome: 'Equipe 01' }) },
}))
vi.mock('@/core/sync/foregroundSync', () => ({ triggerForegroundSync: pedirEnvio }))

import {
  arquivosDoTrecho,
  avancoDoTrechoNoAparelho,
  concluirTrecho,
  lugarDoTrecho,
  rotuloDoTrecho,
  servicoDoTrecho,
  textoDoTrechoConcluido,
} from './trecho'

const item = (p: Partial<ItemProgramadoDto> = {}): ItemProgramadoDto =>
  ({
    id: 't1',
    frente_nome: 'ROÇADA MANUAL',
    trecho_nome: 'BR-000',
    trecho_unidade: 'km',
    km_inicial: 393.6,
    km_final: 385,
    lados_texto: 'Sul e Norte',
    servico: { id: 's1', nome: 'Roçada manual', unidade: 'ha' },
    quantidade_prevista: 3.4,
    quantidade_executada: 0.9,
    producoes: [
      {
        id: 'srv-1',
        app_uuid: 'a1',
        data: '2026-12-07',
        servico_nome: null,
        quantidade: 0.9,
        unidade: 'ha',
        lado: 'Sul',
      },
    ],
    ...p,
  }) as unknown as ItemProgramadoDto

const producao = (id: string, p: Partial<OutProducao> = {}): OutProducao =>
  ({
    id,
    obraId: 'o1',
    dt: '2026-12-08',
    servicoId: 's1',
    quantidade: 0.6,
    unidade: 'ha',
    capturedAt: '2026-12-08T12:00:00.000Z',
    syncStatus: 'PENDING',
    programacaoItemId: 't1',
    ...p,
  }) as OutProducao

describe('os textos do trecho', () => {
  it('o trecho se chama pelo serviço; o antigo, sem serviço, pelo tipo da equipe', () => {
    expect(servicoDoTrecho(item())).toBe('Roçada manual')
    expect(servicoDoTrecho(item({ servico: null }))).toBe('ROÇADA MANUAL')
  })

  it('o lugar junta o local e o km', () => {
    expect(lugarDoTrecho(item())).toMatch(/^BR-000 · km 393,6/)
    expect(rotuloDoTrecho(item())).toMatch(/^Roçada manual · BR-000 · km 393,6/)
  })

  it('o texto de compartilhar traz a semana, o serviço, o lugar e o executado', () => {
    const texto = textoDoTrechoConcluido(
      item(),
      { inicio: '2026-12-07', fim: '2026-12-13' },
      { previsto: 3.4, executado: 1.5, unidade: 'ha', percentual: 44 },
      new Date(2026, 11, 9, 16, 5).toISOString(),
    )
    const linhas = texto.split('\n')
    expect(linhas[0]).toMatch(/^Programação /)
    expect(linhas[1]).toBe('Roçada manual')
    expect(linhas[2]).toMatch(/Sul e Norte$/)
    expect(linhas[3]).toBe('executado: 1,5 de 3,4 ha')
    expect(linhas[4]).toMatch(/^concluído em 09\/12/)
  })

  it('sem nada executado o texto não inventa a linha da quantidade', () => {
    const texto = textoDoTrechoConcluido(
      item(),
      { inicio: '2026-12-07', fim: '2026-12-13' },
      { previsto: 3.4, executado: 0, unidade: 'ha', percentual: 0 },
      new Date(2026, 11, 9, 16, 5).toISOString(),
    )
    expect(texto).not.toMatch(/executado/)
  })
})

describe('o avanço do trecho com a fila do aparelho', () => {
  it('soma o que o aparelho lançou e o servidor ainda não contou', () => {
    const a = avancoDoTrechoNoAparelho(item(), [
      producao('a1', { syncStatus: 'SYNCED', quantidade: 0.9 }),
      producao('a2'),
    ])
    expect(a).toMatchObject({ previsto: 3.4, executado: 1.5, unidade: 'ha' })
  })

  it('só o serviço do trecho conta, e o excluído e o recusado ficam de fora', () => {
    const a = avancoDoTrechoNoAparelho(item(), [
      producao('b1', { servicoId: 'outro', quantidade: 5 }),
      producao('b2', { excluir: true, quantidade: 5 } as Partial<OutProducao>),
      producao('b3', { syncStatus: 'REJEITADA', quantidade: 5 }),
    ])
    expect(a.executado).toBe(0.9)
  })

  it('o trecho antigo, sem serviço, conta todo lançamento ligado a ele', () => {
    const a = avancoDoTrechoNoAparelho(
      item({ servico: null, quantidade_prevista: null, quantidade_executada: 0, producoes: [] }),
      [producao('c1', { servicoId: 'qualquer', quantidade: 2 })],
    )
    expect(a).toMatchObject({ previsto: null, executado: 2, percentual: null })
  })
})

describe('concluir o trecho', () => {
  beforeEach(async () => {
    pedirEnvio.mockClear()
    await Promise.all([db.out_programacao.clear(), db.out_foto.clear()])
  })

  it('grava a conclusão no aparelho e pede o envio', async () => {
    const r = await concluirTrecho('o1', 't1', 'Roçada manual · BR-000', 'texto')
    expect(r).toMatchObject({
      obraId: 'o1',
      itemId: 't1',
      syncStatus: 'PENDING',
      cadastradorNome: 'Equipe 01',
    })
    expect(await db.out_programacao.count()).toBe(1)
    expect(pedirEnvio).toHaveBeenCalledTimes(1)
  })

  it('concluir de novo devolve a mesma conclusão: o trecho não vai duas vezes', async () => {
    const a = await concluirTrecho('o1', 't1', 'r', null)
    const b = await concluirTrecho('o1', 't1', 'r', null)
    expect(b.id).toBe(a.id)
    expect(await db.out_programacao.count()).toBe(1)
  })

  it('a conclusão recusada é trocada por uma nova', async () => {
    const a = await concluirTrecho('o1', 't1', 'r', null)
    await db.out_programacao.update(a.id, {
      syncStatus: 'REJEITADA',
      failureReason: 'O trecho programado é de outra equipe',
    })
    const b = await concluirTrecho('o1', 't1', 'r', null)
    expect(b.id).not.toBe(a.id)
    expect(b.syncStatus).toBe('PENDING')
    expect((await db.out_programacao.toArray()).map((x) => x.id)).toEqual([b.id])
  })

  it('as fotos para compartilhar são só as do trecho que ainda estão no aparelho', async () => {
    const foto = (id: string, p: Partial<OutFoto>): OutFoto =>
      ({
        id,
        obraId: 'o1',
        capturedAt: `2026-12-08T12:0${id.slice(-1)}:00.000Z`,
        mime: 'image/jpeg',
        syncStatus: 'PENDING',
        fileData: new Uint8Array([1, 2, 3]).buffer,
        ...p,
      }) as unknown as OutFoto
    await db.out_foto.bulkAdd([
      foto('f1', { programacaoItemId: 't1' }),
      foto('f2', { programacaoItemId: 't1' }),
      // de outro trecho
      foto('f3', { programacaoItemId: 't2' }),
      // já enviada e sem o arquivo no aparelho
      foto('f4', {
        programacaoItemId: 't1',
        syncStatus: 'SYNCED',
        fileData: undefined,
      } as Partial<OutFoto>),
    ])
    const arquivos = await arquivosDoTrecho('t1', 'Roçada manual · BR-000')
    expect(arquivos.map((a) => a.name)).toEqual([
      'Roçada-manual-BR-000-1.jpg',
      'Roçada-manual-BR-000-2.jpg',
    ])
  })
})
