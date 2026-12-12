import { describe, expect, it, vi } from 'vitest'
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {} }))
import type { OutFoto } from '@/core/db/entities'
import {
  esperaFalhaMs,
  GUARDAR_FOTO_DA_CORRECAO_MS,
  guardaDepoisDeEnviar,
  meta,
  storageKeyDaFoto,
} from './fotoSync'

describe('esperaFalhaMs', () => {
  it('cresce 1, 2, 4… min e para em 6 h', () => {
    expect(esperaFalhaMs(1)).toBe(60_000)
    expect(esperaFalhaMs(3)).toBe(240_000)
    expect(esperaFalhaMs(20)).toBe(6 * 3_600_000)
  })
})

const foto = (p: Partial<OutFoto> = {}): OutFoto => ({
  id: 'f1',
  obraId: 'o1',
  obraCodigo: 'CONS',
  empresaId: 'e1',
  producaoId: null,
  servicoId: null,
  servicoNome: null,
  encarregadoId: null,
  encarregadoNome: null,
  equipeId: null,
  equipeNome: null,
  lat: -18.3,
  lng: -49.3,
  accuracy: 5,
  capturedAt: '2026-12-01T12:00:00.000Z',
  mime: 'image/jpeg',
  sizeBytes: 10,
  width: 1920,
  height: 1440,
  obs: null,
  cadastradorNome: 'Apontador',
  syncStatus: 'PENDING',
  ...p,
})

describe('caminho no bucket e registro da foto', () => {
  it('a foto da correção vai para a pasta demanda/; as outras ficam onde sempre estiveram', () => {
    expect(storageKeyDaFoto(foto({ demandaItemId: 'item-1' }))).toBe('e1/o1/demanda/f1.jpg')
    expect(storageKeyDaFoto(foto({ producaoId: 'p1' }))).toBe('e1/o1/campo/f1.jpg')
    expect(storageKeyDaFoto(foto())).toBe('e1/o1/avulsa/f1.jpg')
  })

  it('a foto do trecho programado vai para a pasta programacao/ e leva o trecho no registro', () => {
    const doTrecho = foto({ programacaoItemId: 'trecho-1' })
    expect(storageKeyDaFoto(doTrecho)).toBe('e1/o1/programacao/f1.jpg')
    expect(meta(doTrecho)).toMatchObject({
      programacao_item_id: 'trecho-1',
      storage_key: 'e1/o1/programacao/f1.jpg',
    })
    expect(meta(doTrecho)).not.toHaveProperty('demanda_item_id')
    // as outras não mandam a chave: o banco anterior à 0114 recebe o mesmo de antes
    expect(meta(foto({ producaoId: 'p1' }))).not.toHaveProperty('programacao_item_id')
    expect(meta(foto({ demandaItemId: 'item-1' }))).not.toHaveProperty('programacao_item_id')
  })

  it('a foto de uma tarefa fica três dias no aparelho depois de enviada, para compartilhar; as outras não', () => {
    const agora = new Date('2026-12-02T12:00:00.000Z').getTime()
    expect(guardaDepoisDeEnviar(foto({ demandaItemId: 'item-1' }), agora)).toBe(true)
    expect(guardaDepoisDeEnviar(foto({ programacaoItemId: 'trecho-1' }), agora)).toBe(true)
    expect(guardaDepoisDeEnviar(foto({ producaoId: 'p1' }), agora)).toBe(false)
    expect(
      guardaDepoisDeEnviar(
        foto({ programacaoItemId: 'trecho-1' }),
        agora + GUARDAR_FOTO_DA_CORRECAO_MS,
      ),
    ).toBe(false)
  })

  it('o registro leva o item e o papel só na foto da correção', () => {
    expect(meta(foto({ demandaItemId: 'item-1' }))).toMatchObject({
      app_uuid: 'f1',
      demanda_item_id: 'item-1',
      papel: 'correcao',
      storage_key: 'e1/o1/demanda/f1.jpg',
    })
    const comum = meta(foto({ producaoId: 'p1' }))
    expect(comum).not.toHaveProperty('demanda_item_id')
    expect(comum).not.toHaveProperty('papel')
    expect(comum.producao_app_uuid).toBe('p1')
  })

  it('o registro leva o local e a posição; sem local, os dois vão nulos', () => {
    expect(meta(foto({ trechoId: 't1', posicaoM: 2508.5 }))).toMatchObject({
      trecho_id: 't1',
      posicao_m: 2508.5,
    })
    // posição sem local não vale; foto gravada antes da versão nova (sem os campos) vai sem local
    expect(meta(foto({ posicaoM: 10 }))).toMatchObject({ trecho_id: null, posicao_m: null })
    expect(meta(foto({}))).toMatchObject({ trecho_id: null, posicao_m: null })
  })
})
