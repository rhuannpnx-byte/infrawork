import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { carreteiroPacote, parteDiariaPacote, sessao } = vi.hoisted(() => ({
  carreteiroPacote: vi.fn(),
  parteDiariaPacote: vi.fn(),
  sessao: {
    current: vi.fn((): { userId: string; obraAtualId: string | null } | null => ({
      userId: 'u1',
      obraAtualId: 'obra-1',
    })),
    serverRejectedToken: vi.fn(() => false),
    markTokenExpired: vi.fn(),
  },
}))
vi.mock('@/core/api/endpoints', () => ({
  sigaCampoEndpoints: { carreteiroPacote, parteDiariaPacote },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: sessao }))
vi.mock('@/core/platform/persistStorage', () => ({
  requestPersistentStorage: vi.fn(async () => true),
}))

import { ApiError } from '@/core/api/fetchClient'
import { db } from '@/core/db/dexie'
import type { CatCatalogo, PacoteEstado } from '@/core/db/entities'
import { lerPacoteCarreteiro } from '@/features/carreteiroSiga/pacoteCarreteiro'
import { lerPacotePd } from '@/features/parteDiariaSiga/pacoteParteDiaria'
import { hojeSP } from '@/features/parteDiariaSiga/parteDiariaRegras'
import { guardarPacote, lerEstado, lerParte } from './pacotes'
import {
  INTERVALO,
  PACOTE_GRANDE_BYTES,
  esperaDepoisDeFalha,
  moduloLigado,
  precisaBaixar,
  sincronizarPacotes,
  usePacotesAndamento,
} from './pacotesSync'

const MIN = 60_000
const HOJE = hojeSP()

const catalogo = (
  obraId: string,
  obra: Partial<CatCatalogo['obra']> = {},
): CatCatalogo =>
  ({
    obraId,
    fetchedAt: 1,
    versao: 'v',
    obra: {
      id: obraId,
      codigo: obraId,
      nome: obraId,
      empresa_id: 'e',
      producao_externa: 'siga',
      carreteiro_externo: 'ligada',
      parte_diaria_externa: 'simulacao',
      ...obra,
    },
  }) as unknown as CatCatalogo

async function semear(catalogos: CatCatalogo[]) {
  await db.cat_obra.bulkPut(
    catalogos.map((c) => ({ id: c.obraId, codigo: c.obraId, nome: c.obraId, empresa_id: 'e' })),
  )
  await db.cat_catalogo.bulkPut(catalogos)
}

const respostaCarreteiro = (modo = 'ligada') => ({
  pacote: lerPacoteCarreteiro({
    ok: true,
    modo,
    dt: HOJE,
    hoje: HOJE,
    obras: [{ id: 1, codigo: '1', nome: 'Obra', tipo: 'R', tipoNome: null }],
    caminhoes: [{ id: 501, prefixo: 'CT-01', itens: [] }],
    equipamentos_carga: [{ id: 701, prefixo: 'ES-12' }],
  }),
  bytes: 4650,
})
const respostaParteDiaria = (modo = 'simulacao') => ({
  pacote: lerPacotePd({
    ok: true,
    versao: 2,
    modo,
    dt: HOJE,
    hoje: HOJE,
    mves: [{ id: 701, prefixo: 'ES-12', tipo: 'M' }],
    obras: [{ id: 1, codigo: '1' }],
    resumoDia: {},
    detalhes: { '701': { contratos: [] } },
  }),
  bytes: 16_094,
})

const estado = (p: Partial<PacoteEstado> = {}): PacoteEstado => ({
  obraId: 'obra-1',
  modulo: 'parte_diaria',
  usuarioId: 'u1',
  baixadoEm: 0,
  dataRef: HOJE,
  bytes: 10_000,
  modo: 'ligada',
  itens: null,
  tentativaEm: 0,
  falhas: 0,
  erro: null,
  ...p,
})

beforeEach(async () => {
  await Promise.all([
    db.cat_obra.clear(),
    db.cat_catalogo.clear(),
    db.pacote_siga.clear(),
    db.pacote_estado.clear(),
  ])
  carreteiroPacote.mockReset()
  parteDiariaPacote.mockReset()
  carreteiroPacote.mockImplementation(async () => respostaCarreteiro())
  parteDiariaPacote.mockImplementation(async () => respostaParteDiaria())
  sessao.current.mockReset()
  sessao.current.mockReturnValue({ userId: 'u1', obraAtualId: 'obra-1' })
  sessao.serverRejectedToken.mockReturnValue(false)
  sessao.markTokenExpired.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('quando um pacote precisa ser baixado', () => {
  const agora = 100 * 60 * MIN
  const c = (p: Partial<Parameters<typeof precisaBaixar>[1]> = {}) => ({
    modulo: 'parte_diaria' as const,
    obraAtual: true,
    agora,
    hoje: HOJE,
    ...p,
  })
  const baixadoHa = (ms: number, p: Partial<PacoteEstado> = {}) =>
    estado({ baixadoEm: agora - ms, tentativaEm: agora - ms, ...p })

  it('nunca baixado: baixa', () => {
    expect(precisaBaixar(undefined, c())).toBe(true)
  })

  it('Parte Diária da obra atual: a cada 30 minutos; pacote grande, a cada 2 horas', () => {
    expect(precisaBaixar(baixadoHa(29 * MIN), c())).toBe(false)
    expect(precisaBaixar(baixadoHa(30 * MIN), c())).toBe(true)
    const grande = { bytes: PACOTE_GRANDE_BYTES + 1 }
    expect(precisaBaixar(baixadoHa(119 * MIN, grande), c())).toBe(false)
    expect(precisaBaixar(baixadoHa(120 * MIN, grande), c())).toBe(true)
  })

  it('Carreteiro da obra atual: a cada 4 horas; as outras obras, a cada 12', () => {
    expect(precisaBaixar(baixadoHa(239 * MIN), c({ modulo: 'carreteiro' }))).toBe(false)
    expect(precisaBaixar(baixadoHa(240 * MIN), c({ modulo: 'carreteiro' }))).toBe(true)
    for (const modulo of ['carreteiro', 'parte_diaria'] as const) {
      expect(precisaBaixar(baixadoHa(11 * 60 * MIN), c({ modulo, obraAtual: false }))).toBe(false)
      expect(precisaBaixar(baixadoHa(12 * 60 * MIN), c({ modulo, obraAtual: false }))).toBe(true)
    }
  })

  it('virou o dia: renova na primeira oportunidade, mas não a cada ciclo (relógio do aparelho em outro dia)', () => {
    const ontem = { dataRef: '2000-01-01' }
    expect(precisaBaixar(baixadoHa(20 * MIN, ontem), c({ modulo: 'carreteiro' }))).toBe(true)
    expect(precisaBaixar(baixadoHa(14 * MIN, ontem), c({ modulo: 'carreteiro' }))).toBe(false)
    expect(INTERVALO.minimoNoOutroDia).toBe(15 * MIN)
  })

  it('abrir o módulo renova o que tem mais de 15 minutos; "Atualizar agora" renova sempre', () => {
    const aoAbrir = c({ modulo: 'carreteiro', idadeMaximaMs: INTERVALO.aoAbrirOModulo })
    expect(precisaBaixar(baixadoHa(14 * MIN), aoAbrir)).toBe(false)
    expect(precisaBaixar(baixadoHa(16 * MIN), aoAbrir)).toBe(true)
    expect(precisaBaixar(baixadoHa(1 * MIN), c({ forcar: true }))).toBe(true)
  })

  it('depois de falhar por rede: espera 1, 5, 15, 30 e 60 minutos (e fica em 60)', () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => esperaDepoisDeFalha(n, 'rede') / MIN)).toEqual([
      1, 5, 15, 30, 60, 60,
    ])
    const falhou = (ha: number, falhas: number) =>
      estado({
        baixadoEm: null,
        tentativaEm: agora - ha,
        falhas,
        erro: { tipo: 'rede', mensagem: 'x' },
      })
    expect(precisaBaixar(falhou(30_000, 1), c())).toBe(false)
    expect(precisaBaixar(falhou(61_000, 1), c())).toBe(true)
    expect(precisaBaixar(falhou(10 * MIN, 3), c())).toBe(false)
    expect(precisaBaixar(falhou(16 * MIN, 3), c())).toBe(true)
    // com um pacote velho guardado e a última tentativa falhando, a espera é a da falha (não tenta a cada ciclo)
    const velho = estado({
      baixadoEm: agora - 24 * 60 * MIN,
      tentativaEm: agora - 2 * MIN,
      falhas: 2,
      erro: { tipo: 'rede', mensagem: 'x' },
    })
    expect(precisaBaixar(velho, c())).toBe(false)
  })

  it('recusa do servidor: tenta de novo a cada 30 minutos; módulo que o servidor disse desligado, também', () => {
    expect(esperaDepoisDeFalha(7, 'recusa')).toBe(30 * MIN)
    const recusado = (ha: number) =>
      estado({ baixadoEm: null, tentativaEm: agora - ha, falhas: 1, erro: { tipo: 'recusa', mensagem: 'x' } })
    expect(precisaBaixar(recusado(29 * MIN), c())).toBe(false)
    expect(precisaBaixar(recusado(31 * MIN), c())).toBe(true)
    const desligado = (ha: number) => estado({ baixadoEm: null, tentativaEm: agora - ha, modo: 'desligada' })
    expect(precisaBaixar(desligado(29 * MIN), c())).toBe(false)
    expect(precisaBaixar(desligado(31 * MIN), c())).toBe(true)
  })

  it('relógio do aparelho voltou no tempo: baixa de novo', () => {
    expect(precisaBaixar(baixadoHa(-5 * MIN), c())).toBe(true)
  })

  it('módulo ligado: só em obra do SIGA, com o módulo em simulação ou ligado', () => {
    expect(moduloLigado(catalogo('o'), 'carreteiro')).toBe(true)
    expect(moduloLigado(catalogo('o'), 'parte_diaria')).toBe(true)
    expect(moduloLigado(catalogo('o', { carreteiro_externo: 'desligada' }), 'carreteiro')).toBe(false)
    expect(moduloLigado(catalogo('o', { producao_externa: null }), 'parte_diaria')).toBe(false)
    expect(moduloLigado(null, 'carreteiro')).toBe(false)
  })
})

describe('rodada de download', () => {
  it('ao entrar, sem abrir tela: baixa um pacote por módulo ligado de cada obra, a obra atual primeiro', async () => {
    await semear([
      catalogo('obra-2'),
      catalogo('obra-1'),
      catalogo('obra-3', { parte_diaria_externa: 'desligada' }),
      catalogo('obra-sem-siga', { producao_externa: null }),
    ])
    await sincronizarPacotes({ motivo: 'entrada' })
    // uma chamada por pacote: 2 + 2 + 1, e nenhuma para a obra que não é do SIGA
    expect(carreteiroPacote.mock.calls.map((c) => c[0])).toEqual(['obra-1', 'obra-2', 'obra-3'])
    expect(parteDiariaPacote.mock.calls.map((c) => c[0])).toEqual(['obra-1', 'obra-2'])
    expect(await lerEstado('obra-1', 'carreteiro')).toMatchObject({
      usuarioId: 'u1',
      dataRef: HOJE,
      bytes: 4650,
      modo: 'ligada',
      itens: { obras: 1, caminhoes: 1, equipamentosDeCarga: 1 },
      falhas: 0,
      erro: null,
    })
    expect(await lerParte('obra-1', 'carreteiro', 'caminhoes')).toMatchObject([{ id: 501 }])
    expect(await lerParte('obra-2', 'parte_diaria', 'd:701')).toMatchObject({ contratos: [] })
    expect(await lerEstado('obra-3', 'parte_diaria')).toBeUndefined()
    expect(usePacotesAndamento.getState().rodando).toBe(false)
  })

  it('o ciclo seguinte não consulta o SIGA de novo: o que está em dia fica', async () => {
    await semear([catalogo('obra-1')])
    await sincronizarPacotes()
    await sincronizarPacotes()
    await sincronizarPacotes()
    expect(carreteiroPacote).toHaveBeenCalledTimes(1)
    expect(parteDiariaPacote).toHaveBeenCalledTimes(1)
    // "Atualizar agora" baixa os dois de novo
    await sincronizarPacotes({ forcar: true })
    expect(carreteiroPacote).toHaveBeenCalledTimes(2)
    expect(parteDiariaPacote).toHaveBeenCalledTimes(2)
  })

  it('sem rede: não tenta, e o que está guardado fica', async () => {
    await semear([catalogo('obra-1')])
    await sincronizarPacotes()
    vi.stubGlobal('navigator', { onLine: false })
    await sincronizarPacotes({ forcar: true })
    expect(carreteiroPacote).toHaveBeenCalledTimes(1)
    expect((await lerEstado('obra-1', 'carreteiro'))?.erro).toBeNull()
  })

  it('a rede cai no meio: o pacote que falhou guarda o motivo, os seguintes nem são tentados, e nada guardado se perde', async () => {
    await semear([catalogo('obra-1'), catalogo('obra-2')])
    await sincronizarPacotes()
    const antes = await lerParte('obra-1', 'parte_diaria', 'base')
    carreteiroPacote.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    await sincronizarPacotes({ forcar: true })
    // parou no primeiro: as outras três chamadas não saíram
    expect(carreteiroPacote).toHaveBeenCalledTimes(3)
    expect(parteDiariaPacote).toHaveBeenCalledTimes(2)
    const e = await lerEstado('obra-1', 'carreteiro')
    expect(e).toMatchObject({ falhas: 1, erro: { tipo: 'rede' }, dataRef: HOJE })
    expect(e?.baixadoEm).not.toBeNull()
    expect(await lerParte('obra-1', 'carreteiro', 'caminhoes')).toMatchObject([{ id: 501 }])
    expect(await lerParte('obra-1', 'parte_diaria', 'base')).toEqual(antes)
    // e o ciclo seguinte espera (a nova tentativa é espaçada)
    await sincronizarPacotes()
    expect(carreteiroPacote).toHaveBeenCalledTimes(3)
  })

  it('recusa do servidor (usuário sem vínculo com o SIGA): guarda o motivo e segue para os outros pacotes', async () => {
    await semear([catalogo('obra-1')])
    carreteiroPacote.mockRejectedValue(
      new ApiError(403, 'O seu usuário precisa estar ligado ao usuário do SIGA.', 'USUARIO_SEM_VINCULO'),
    )
    await sincronizarPacotes()
    expect(await lerEstado('obra-1', 'carreteiro')).toMatchObject({
      baixadoEm: null,
      erro: { tipo: 'recusa', code: 'USUARIO_SEM_VINCULO' },
    })
    expect(parteDiariaPacote).toHaveBeenCalledTimes(1)
    expect((await lerEstado('obra-1', 'parte_diaria'))?.baixadoEm).not.toBeNull()
    expect(sessao.markTokenExpired).not.toHaveBeenCalled()
  })

  it('sessão vencida (401): marca para entrar de novo e para a rodada', async () => {
    await semear([catalogo('obra-1')])
    carreteiroPacote.mockRejectedValue(new ApiError(401, 'Sessão expirada. Entre de novo.'))
    await sincronizarPacotes()
    expect(sessao.markTokenExpired).toHaveBeenCalledTimes(1)
    expect(parteDiariaPacote).not.toHaveBeenCalled()
    // com a sessão recusada pelo servidor, nem tenta
    sessao.serverRejectedToken.mockReturnValue(true)
    await sincronizarPacotes({ forcar: true })
    expect(carreteiroPacote).toHaveBeenCalledTimes(1)
  })

  it('módulo desligado na obra e obra que saiu da lista do usuário: o pacote guardado sai', async () => {
    await semear([catalogo('obra-1'), catalogo('obra-2')])
    await sincronizarPacotes()
    expect(await db.pacote_estado.count()).toBe(4)
    // o administrador desligou o Carreteiro da obra 1, e a obra 2 deixou de ser do usuário
    await db.cat_catalogo.put(catalogo('obra-1', { carreteiro_externo: 'desligada' }))
    await db.cat_obra.delete('obra-2')
    await db.cat_catalogo.delete('obra-2')
    await sincronizarPacotes()
    expect((await db.pacote_estado.toArray()).map((e) => `${e.obraId}/${e.modulo}`)).toEqual([
      'obra-1/parte_diaria',
    ])
    expect(await lerParte('obra-1', 'carreteiro', 'base')).toBeUndefined()
    expect(await lerParte('obra-2', 'parte_diaria', 'base')).toBeUndefined()
    expect(await lerParte('obra-1', 'parte_diaria', 'base')).toBeDefined()
  })

  it('o servidor diz que o módulo está desligado (o catálogo ainda dizia ligado): não guarda pacote', async () => {
    await semear([catalogo('obra-1')])
    carreteiroPacote.mockImplementation(async () => respostaCarreteiro('desligada'))
    await sincronizarPacotes()
    expect(await lerEstado('obra-1', 'carreteiro')).toMatchObject({ baixadoEm: null, modo: 'desligada' })
    expect(await lerParte('obra-1', 'carreteiro', 'base')).toBeUndefined()
  })

  it('pacote de outro usuário não é aproveitado: sai e é baixado de novo', async () => {
    await semear([catalogo('obra-1', { parte_diaria_externa: 'desligada' })])
    await guardarPacote({
      obraId: 'obra-1',
      modulo: 'carreteiro',
      usuarioId: 'outro',
      dataRef: HOJE,
      bytes: 1,
      modo: 'ligada',
      itens: {},
      partes: [{ parte: 'base', valor: { deOutro: true } }],
      agora: Date.now(),
    })
    await sincronizarPacotes()
    expect(carreteiroPacote).toHaveBeenCalledTimes(1)
    expect((await lerEstado('obra-1', 'carreteiro'))?.usuarioId).toBe('u1')
    expect(await lerParte('obra-1', 'carreteiro', 'base')).not.toMatchObject({ deOutro: true })
  })

  it('sem o catálogo da obra não se sabe os módulos dela: espera o catálogo; sem sessão, não faz nada', async () => {
    await db.cat_obra.put({ id: 'obra-1', codigo: '1', nome: '1', empresa_id: 'e' })
    await sincronizarPacotes()
    expect(carreteiroPacote).not.toHaveBeenCalled()
    await semear([catalogo('obra-1')])
    sessao.current.mockReturnValue(null)
    await sincronizarPacotes({ forcar: true })
    expect(carreteiroPacote).not.toHaveBeenCalled()
  })

  it('pedido de uma obra e de um módulo só (abrir o módulo): baixa só aquele', async () => {
    await semear([catalogo('obra-1'), catalogo('obra-2')])
    await sincronizarPacotes({ obraId: 'obra-2', modulos: ['parte_diaria'], idadeMaximaMs: 1 })
    expect(carreteiroPacote).not.toHaveBeenCalled()
    expect(parteDiariaPacote.mock.calls.map((c) => c[0])).toEqual(['obra-2'])
  })

  it('pedidos que chegam juntos (entrada, tela inicial, ciclo de envio): uma rodada de cada vez, sem baixar em dobro', async () => {
    await semear([catalogo('obra-1')])
    await Promise.all([
      sincronizarPacotes({ motivo: 'entrada' }),
      sincronizarPacotes({ motivo: 'tela inicial' }),
      sincronizarPacotes({ motivo: 'ciclo' }),
      sincronizarPacotes({ obraId: 'obra-1', motivo: 'obra escolhida' }),
    ])
    expect(carreteiroPacote).toHaveBeenCalledTimes(1)
    expect(parteDiariaPacote).toHaveBeenCalledTimes(1)
  })
})
