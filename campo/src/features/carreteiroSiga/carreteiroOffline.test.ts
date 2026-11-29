import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { carreteiroCaminhoes, carreteiroServicos } = vi.hoisted(() => ({
  carreteiroCaminhoes: vi.fn(),
  carreteiroServicos: vi.fn(),
}))
vi.mock('@/core/api/endpoints', () => ({
  sigaCampoEndpoints: { carreteiroCaminhoes, carreteiroServicos },
}))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import {
  chaveCaminhoes,
  chaveCatalogo,
  chaveServicos,
  gravarCache,
  lerCache,
  lerCacheMaisRecente,
  limparCacheAntigo,
  prefixoCaminhoes,
} from './carreteiroCache'
import { aquecerCarreteiroSiga, chavePreCarga } from './carreteiroOffline'
import { hojeSP } from './carreteiroRegras'
import type { CatalogoCarreteiro } from './tipos'
import { servicosNaData } from './useServicosCarreteiro'

const hoje = hojeSP()
const catalogo = (modo: CatalogoCarreteiro['modo'] = 'ligada'): CatalogoCarreteiro => ({
  projeto_id: 12,
  modo,
  hoje,
  obras: [
    { id: 1, codigo: 'A', nome: 'Rodoviária', tipo: 'R', tipoNome: 'Pav. Rod.' },
    { id: 2, codigo: 'B', nome: 'Urbana', tipo: 'U', tipoNome: 'Pav. Urb.' },
    { id: 3, codigo: 'C', nome: 'Drenagem', tipo: null, tipoNome: 'Drenagem' },
  ],
  locais_carga: [],
  destinos_rodoviario: [],
  destinos_urbana: [],
})
const caminhao = (id: number) => ({
  id,
  prefixo: `CB-${id}`,
  placa: null,
  marca: null,
  modelo: null,
  proprio: false,
})

beforeEach(async () => {
  await db.cache_siga.clear()
  carreteiroCaminhoes.mockReset()
  carreteiroServicos.mockReset()
})

describe('cache das listas do SIGA', () => {
  it('as chaves têm o formato combinado', () => {
    expect(chaveCatalogo('obra-uuid')).toBe('catalogo:obra-uuid')
    expect(chaveCaminhoes('obra-uuid', 77, '2026-11-29')).toBe('caminhoes:obra-uuid:77:2026-11-29')
    expect(chaveServicos(501, '2026-11-29')).toBe('servicos:501:2026-11-29')
  })

  it('sem a lista do dia, vale a guardada mais recente da mesma obra', async () => {
    await db.cache_siga.bulkPut([
      { key: chaveCaminhoes('o', 77, '2026-11-27'), value: 'anteontem', fetchedAt: 1000 },
      { key: chaveCaminhoes('o', 77, '2026-11-28'), value: 'ontem', fetchedAt: 2000 },
      { key: chaveCaminhoes('o', 770, '2026-11-29'), value: 'outra obra', fetchedAt: 3000 },
    ])
    expect(await lerCache(chaveCaminhoes('o', 77, '2026-11-29'))).toBeNull()
    expect(await lerCacheMaisRecente(prefixoCaminhoes('o', 77))).toMatchObject({
      key: 'caminhoes:o:77:2026-11-28',
      value: 'ontem',
    })
    expect(await lerCacheMaisRecente(prefixoCaminhoes('o', 5))).toBeNull()
  })

  it('a limpeza tira as listas por dia antigas e deixa o catálogo', async () => {
    const velho = Date.now() - 20 * 86_400_000
    await db.cache_siga.bulkPut([
      { key: chaveCatalogo('o'), value: 1, fetchedAt: velho },
      { key: chaveCaminhoes('o', 77, '2026-11-01'), value: 1, fetchedAt: velho },
      { key: chaveServicos(501, '2026-11-01'), value: 1, fetchedAt: velho },
      { key: chaveServicos(501, hoje), value: 1, fetchedAt: Date.now() },
    ])
    await limparCacheAntigo()
    expect((await db.cache_siga.toArray()).map((r) => r.key).sort()).toEqual(
      [chaveCatalogo('o'), chaveServicos(501, hoje)].sort(),
    )
  })

  it('serviços guardados: só os ativos com contrato vigente na data', () => {
    const base = {
      inativo: false,
      unidade: null,
      material: null,
      contratoItemId: 1,
      contratoGarantia: null,
      contratoPreco: null,
      contratoItensVigentes: 1,
    }
    const lista = [
      {
        ...base,
        id: 1,
        nome: 'Vigente',
        contratoDtInicio: '2026-01-01',
        contratoDtFinal: '2026-12-31',
      },
      {
        ...base,
        id: 2,
        nome: 'Vencido',
        contratoDtInicio: '2026-01-01',
        contratoDtFinal: '2026-10-31',
      },
      {
        ...base,
        id: 3,
        nome: 'Futuro',
        contratoDtInicio: '2026-12-01',
        contratoDtFinal: '2027-01-31',
      },
      {
        ...base,
        id: 4,
        nome: 'Inativo',
        inativo: true,
        contratoDtInicio: null,
        contratoDtFinal: null,
      },
      { ...base, id: 5, nome: 'Aberto', contratoDtInicio: null, contratoDtFinal: null },
    ]
    expect(servicosNaData(lista, '2026-11-29').map((s) => s.nome)).toEqual(['Aberto', 'Vigente'])
  })
})

describe('pré-carga para uso sem sinal', () => {
  it('guarda os caminhões de cada obra que recebe ficha e os serviços de cada caminhão, nas chaves das telas', async () => {
    carreteiroCaminhoes.mockImplementation(async (_obra: string, obraSiga: number, dt: string) => ({
      dt,
      chefe: { id: 9, nome: 'Chefe' },
      // o caminhão 501 aparece nas duas obras: os serviços dele são buscados uma vez
      caminhoes: obraSiga === 1 ? [caminhao(501), caminhao(502)] : [caminhao(501)],
    }))
    carreteiroServicos.mockResolvedValue([])
    const r = await aquecerCarreteiroSiga('o', catalogo())
    expect(r).toMatchObject({ dt: hoje, status: 'ok', obras: 2, caminhoes: 2 })
    // a obra sem tipo não recebe ficha: não é consultada
    expect(carreteiroCaminhoes.mock.calls.map((c) => c[1]).sort()).toEqual([1, 2])
    expect(carreteiroServicos.mock.calls.map((c) => c[1]).sort()).toEqual([501, 502])
    expect(await lerCache(chaveCaminhoes('o', 1, hoje))).not.toBeNull()
    expect(await lerCache(chaveCaminhoes('o', 2, hoje))).not.toBeNull()
    expect(await lerCache(chaveServicos(502, hoje))).not.toBeNull()

    // feita hoje: não consulta o SIGA de novo
    carreteiroCaminhoes.mockClear()
    expect(await aquecerCarreteiroSiga('o', catalogo())).toBeNull()
    expect(carreteiroCaminhoes).not.toHaveBeenCalled()
  })

  it('obra sem chefe na data é pulada; a rede caindo para tudo e fica marcada como parcial', async () => {
    carreteiroCaminhoes.mockRejectedValue(new ApiError(422, 'sem chefe', 'OBRA_SEM_CHEFE'))
    expect(await aquecerCarreteiroSiga('a', catalogo())).toMatchObject({ status: 'ok', obras: 0 })

    carreteiroCaminhoes.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    expect(await aquecerCarreteiroSiga('b', catalogo())).toMatchObject({ status: 'parcial' })
    expect((await lerCache(chavePreCarga('b')))?.value).toMatchObject({ status: 'parcial' })
  })

  it('módulo desligado ou sem catálogo: não consulta nada', async () => {
    expect(await aquecerCarreteiroSiga('o', catalogo('desligada'))).toBeNull()
    expect(await aquecerCarreteiroSiga('sem-catalogo', null)).toBeNull()
    expect(carreteiroCaminhoes).not.toHaveBeenCalled()
    // sem o catálogo em mãos, usa o guardado
    await gravarCache(chaveCatalogo('guardado'), catalogo('simulacao'))
    carreteiroCaminhoes.mockResolvedValue({ dt: hoje, chefe: { id: 9, nome: 'C' }, caminhoes: [] })
    expect(await aquecerCarreteiroSiga('guardado', null)).toMatchObject({ status: 'ok', obras: 2 })
  })
})
