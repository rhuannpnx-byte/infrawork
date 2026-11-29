import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { carreteiroEnviar, carreteiroPendentes, sessao } = vi.hoisted(() => ({
  carreteiroEnviar: vi.fn(),
  carreteiroPendentes: vi.fn(),
  sessao: { current: vi.fn(() => ({ userNome: 'Apontador' })), markTokenExpired: vi.fn() },
}))
vi.mock('@/core/api/endpoints', () => ({
  sigaCampoEndpoints: { carreteiroEnviar, carreteiroPendentes },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: sessao }))
vi.mock('@/core/sync/foregroundSync', () => ({ triggerForegroundSync: vi.fn() }))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import {
  consultarFichasProprias,
  descartarFichaRecusada,
  reabrirFichaRecusada,
  salvarFichaCarreteiroSiga,
} from '@/features/carreteiroSiga/carreteiroSigaRepo'
import {
  normalizarEstado,
  type CarreteiroSigaFichaState,
} from '@/features/carreteiroSiga/carreteiroSigaStore'
import { carregarRascunho, gravarRascunho } from '@/features/carreteiroSiga/draftCarreteiroSigaRepo'
import { lerErroSigaCampo } from '@/features/carreteiroSiga/recusa'
import { pushCarreteiroSigaOutbox } from './carreteiroSigaSync'

const servico = {
  id: 901,
  nome: 'Transporte de material de jazida',
  inativo: false,
  unidade: 'm³xkm',
  material: null,
  contratoItemId: 1001,
  contratoGarantia: 5,
  contratoPreco: 2.5,
  contratoDtInicio: '2026-01-01',
  contratoDtFinal: '2026-12-31',
  contratoItensVigentes: 1,
}

let seq = 0
function ficha(p: Partial<CarreteiroSigaFichaState> = {}): CarreteiroSigaFichaState {
  seq += 1
  const n = String(seq).padStart(3, '0')
  return normalizarEstado({
    id: `ficha-${n}`,
    obraId: 'obra-1',
    obraCodigo: '6.508',
    obraSigaId: 77,
    obraSigaNome: 'Lote 1',
    tipo: 'R',
    mveId: 501,
    mvePrefixo: 'CB-01',
    dt: '2026-11-29',
    viagens: [
      {
        id: `viagem-${n}`,
        servico,
        localCargaId: 301,
        localCargaNome: 'Jazida',
        localCargaOrigem: 'J',
        cargaHora: '07:10',
        cargaDtFixo: 2,
        localDescargaId: 402,
        localDescargaNome: 'Bota-fora',
        localDescargaDeposito: 'BF',
        descargaHora: '07:40',
        volume: 10,
      },
    ],
    ...p,
  })
}

/** Erro como a camada de API lança: status, mensagem, código e o corpo lido em `details`. */
function recusa(status: number, corpo: unknown): ApiError {
  const lido = lerErroSigaCampo(status, corpo)
  return new ApiError(status, lido.message, lido.code, lido)
}

beforeEach(async () => {
  await db.out_carreteiro_siga.clear()
  await db.draft_carreteiro_siga.clear()
  carreteiroEnviar.mockReset()
  carreteiroPendentes.mockReset()
  sessao.markTokenExpired.mockReset()
})

describe('salvar e enviar a ficha do Carreteiro', () => {
  it('aceita: a ficha fica enviada, com o número e o valor que o SIGA devolveu, e o rascunho sai', async () => {
    const f = ficha()
    await gravarRascunho(f)
    carreteiroEnviar.mockResolvedValue({
      ok: true,
      numeroFicha: '00012',
      valorFicha: 125,
      carreteiroId: 9,
      viagensInseridas: 1,
    })
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({ attempted: 1, accepted: 1, simulated: 0, rejected: 0 })
    // a chamada leva a obra do InfraWork e a ficha com a obra do SIGA
    expect(carreteiroEnviar).toHaveBeenCalledWith(
      'obra-1',
      expect.objectContaining({ id: f.id, obraId: 77, mveId: 501, dtMovimentacao: '2026-11-29' }),
    )
    const row = (await db.out_carreteiro_siga.get(f.id))!
    expect(row.syncStatus).toBe('SYNCED')
    expect(row.resposta).toMatchObject({ numeroFicha: '00012', valorFicha: 125 })
    expect(row.cadastradorNome).toBe('Apontador')
    expect(await db.draft_carreteiro_siga.get(f.id)).toBeUndefined()
  })

  it('obra em simulação: aceita e marcada como simulada', async () => {
    const f = ficha()
    carreteiroEnviar.mockResolvedValue({ ok: true, simulado: true, carreteiroId: null })
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({ accepted: 1, simulated: 1 })
    expect((await db.out_carreteiro_siga.get(f.id))?.resposta?.simulado).toBe(true)
  })

  it('ficha com viagem inválida não entra na fila', async () => {
    const f = ficha()
    f.viagens[0]!.volume = 0
    await expect(salvarFichaCarreteiroSiga(f)).rejects.toThrow('Viagem 1: Preencha o volume!')
    expect(await db.out_carreteiro_siga.count()).toBe(0)
    expect(carreteiroEnviar).not.toHaveBeenCalled()
  })

  it('sem rede: fica na fila e não tenta as próximas; quando a rede volta, sai', async () => {
    const a = ficha()
    const b = ficha()
    carreteiroEnviar.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    await salvarFichaCarreteiroSiga(a)
    expect(carreteiroEnviar).toHaveBeenCalledTimes(1)
    await salvarFichaCarreteiroSiga(b)
    const fila = await db.out_carreteiro_siga.toArray()
    expect(fila.map((r) => r.syncStatus)).toEqual(['PENDING', 'PENDING'])
    expect(fila.find((r) => r.id === a.id)?.failureReason).toBe('Sem conexão com o servidor')

    carreteiroEnviar.mockReset()
    carreteiroEnviar.mockResolvedValue({ ok: true, numeroFicha: '00001' })
    const r = await pushCarreteiroSigaOutbox()
    expect(r).toMatchObject({ attempted: 2, accepted: 2 })
    expect((await db.out_carreteiro_siga.toArray()).every((x) => x.syncStatus === 'SYNCED')).toBe(
      true,
    )
  })

  it('erro do servidor (5xx): volta para a fila, sem recusar, e segue para a próxima', async () => {
    const a = ficha()
    const b = ficha()
    await salvarFichaCarreteiroSigaSemEnviar(a)
    await salvarFichaCarreteiroSigaSemEnviar(b)
    carreteiroEnviar
      .mockRejectedValueOnce(
        recusa(502, { error: { code: 'CARRETEIRO_INSERT_FAILED', message: 'SIGA fora do ar' } }),
      )
      .mockResolvedValueOnce({ ok: true })
    const r = await pushCarreteiroSigaOutbox()
    expect(r).toMatchObject({ attempted: 2, accepted: 1, failed: 1, rejected: 0 })
    const ra = (await db.out_carreteiro_siga.get(a.id))!
    expect([ra.syncStatus, ra.failureReason, ra.rejeicao]).toEqual([
      'PENDING',
      '502: SIGA fora do ar',
      null,
    ])
    expect((await db.out_carreteiro_siga.get(b.id))?.syncStatus).toBe('SYNCED')
  })

  it('sessão recusada (401): a ficha fica na fila e o app pede novo login', async () => {
    const f = ficha()
    carreteiroEnviar.mockRejectedValue(recusa(401, { error: 'JWT inválido' }))
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({ failed: 1, rejected: 0 })
    expect((await db.out_carreteiro_siga.get(f.id))?.syncStatus).toBe('PENDING')
    expect(sessao.markTokenExpired).toHaveBeenCalled()
  })

  it('recusa corrigível: sai da fila de envio e reabre como rascunho com o campo marcado', async () => {
    const f = ficha()
    const viagemId = f.viagens[0]!.id
    carreteiroEnviar.mockRejectedValue(
      recusa(422, {
        error: {
          code: 'VIAGEM_INVALIDA',
          message: 'Viagem 1: Preencha a estaca origem!',
          viagemId,
          campo: 'estacaOrigem',
        },
      }),
    )
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({ rejected: 1, failed: 0 })
    const row = (await db.out_carreteiro_siga.get(f.id))!
    expect(row.syncStatus).toBe('REJEITADA')
    expect(row.rejeicao).toEqual({
      code: 'VIAGEM_INVALIDA',
      message: 'Viagem 1: Preencha a estaca origem!',
      viagemId,
      campo: 'estacaOrigem',
      corrigivel: true,
    })
    // recusada não é reenviada
    carreteiroEnviar.mockClear()
    expect((await pushCarreteiroSigaOutbox()).attempted).toBe(0)
    expect(carreteiroEnviar).not.toHaveBeenCalled()

    const reaberta = (await reabrirFichaRecusada(f.id))!
    expect(reaberta.rejeicao?.campo).toBe('estacaOrigem')
    expect(reaberta.viagens.map((v) => v.id)).toEqual([viagemId])
    expect(await db.out_carreteiro_siga.get(f.id)).toBeUndefined()
    expect((await carregarRascunho(f.id))?.rejeicao?.viagemId).toBe(viagemId)

    // corrigida e salva de novo: o mesmo id volta para a fila e é aceito
    carreteiroEnviar.mockResolvedValue({ ok: true, numeroFicha: '00002' })
    reaberta.viagens[0]!.cargaEstacaOrigem = '100'
    reaberta.viagens[0]!.descargaEstacaDescarga = '150'
    await salvarFichaCarreteiroSiga(reaberta)
    const depois = (await db.out_carreteiro_siga.get(f.id))!
    expect([depois.syncStatus, depois.rejeicao]).toEqual(['SYNCED', null])
    expect(depois.ficha.viagens[0]).toMatchObject({
      cargaEstacaOrigem: '100',
      descargaEstacaDescarga: '150',
    })
    expect(await db.draft_carreteiro_siga.get(f.id)).toBeUndefined()
  })

  it('recusa sem correção (módulo desligado): não reabre; só dá para descartar', async () => {
    const f = ficha()
    carreteiroEnviar.mockRejectedValue(
      recusa(403, {
        error: { code: 'MODULO_DESLIGADO', message: 'O Carreteiro não está ligado.' },
      }),
    )
    await salvarFichaCarreteiroSiga(f)
    const row = (await db.out_carreteiro_siga.get(f.id))!
    expect([row.syncStatus, row.rejeicao?.corrigivel]).toEqual(['REJEITADA', false])
    await descartarFichaRecusada(f.id)
    expect(await db.out_carreteiro_siga.get(f.id)).toBeUndefined()
  })

  it('descartar não tira da fila uma ficha que ainda vai ser enviada', async () => {
    const f = ficha()
    await salvarFichaCarreteiroSigaSemEnviar(f)
    await descartarFichaRecusada(f.id)
    expect((await db.out_carreteiro_siga.get(f.id))?.syncStatus).toBe('PENDING')
    expect(await reabrirFichaRecusada(f.id)).toBeNull()
  })

  it('ficha presa em "enviando" (o app fechou no meio) volta para a fila', async () => {
    const f = ficha()
    await salvarFichaCarreteiroSigaSemEnviar(f)
    await db.out_carreteiro_siga.update(f.id, { syncStatus: 'SYNCING' })
    carreteiroEnviar.mockResolvedValue({ ok: true })
    expect(await pushCarreteiroSigaOutbox()).toMatchObject({ attempted: 1, accepted: 1 })
  })
})

describe('caminhão da frota própria', () => {
  const SEM_LINHA = 'A parte diária deste caminhão em 29/11/2026 ainda não foi lançada.'
  const propria = (): CarreteiroSigaFichaState =>
    ficha({ mveId: 601, mvePrefixo: 'CB-10', mvePlaca: 'PRO1P10', mveProprio: true })
  const aceitaEGuardada = {
    ok: true,
    proprio: true,
    aguardandoParteDiaria: true,
    motivo: SEM_LINHA,
    viagensInseridas: 0,
  }

  it('sem a parte diária do dia: o servidor aceita e guarda; a ficha fica enviada, marcada, e não volta para a fila', async () => {
    const f = propria()
    await gravarRascunho(f)
    carreteiroEnviar.mockResolvedValue(aceitaEGuardada)
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({
      attempted: 1,
      accepted: 1,
      aguardandoParteDiaria: 1,
      simulated: 0,
      failed: 0,
      rejected: 0,
    })
    // a ficha vai sem quilometragem e sem dizer que é própria: quem decide é o SIGA
    const enviada = carreteiroEnviar.mock.calls[0]![1]
    expect([enviada.mveId, enviada.kmInicial, enviada.kmFinal]).toEqual([601, null, null])
    expect(enviada).not.toHaveProperty('proprio')
    const row = (await db.out_carreteiro_siga.get(f.id))!
    expect([row.syncStatus, row.proprio, row.rejeicao, row.failureReason]).toEqual([
      'SYNCED',
      true,
      null,
      null,
    ])
    expect(row.resposta).toMatchObject({ aguardandoParteDiaria: true, motivo: SEM_LINHA })
    expect(await db.draft_carreteiro_siga.get(f.id)).toBeUndefined()
    // aceita não é reenviada
    carreteiroEnviar.mockClear()
    expect((await pushCarreteiroSigaOutbox()).attempted).toBe(0)
    expect(carreteiroEnviar).not.toHaveBeenCalled()
  })

  it('com a parte diária já lançada: entra na hora, com a linha do dia e o número da ficha', async () => {
    const f = propria()
    carreteiroEnviar.mockResolvedValue({
      ok: true,
      proprio: true,
      sigaMveId: 48,
      numeroFicha: '00077',
      valorFicha: 72,
      viagensInseridas: 1,
    })
    const { pushResult } = await salvarFichaCarreteiroSiga(f)
    expect(pushResult).toMatchObject({ accepted: 1 })
    expect(pushResult?.aguardandoParteDiaria).toBeUndefined()
    expect((await db.out_carreteiro_siga.get(f.id))?.resposta).toMatchObject({
      sigaMveId: 48,
      numeroFicha: '00077',
    })
  })

  it('perguntar ao servidor: a ficha que entrou ganha o número, a encerrada guarda o motivo, e a que espera acompanha o que falta', async () => {
    const [entrou, expirou, espera, terceiro] = [propria(), propria(), propria(), ficha()]
    carreteiroEnviar
      .mockResolvedValueOnce(aceitaEGuardada)
      .mockResolvedValueOnce(aceitaEGuardada)
      .mockResolvedValueOnce(aceitaEGuardada)
      .mockResolvedValueOnce({ ok: true, carreteiroId: 9, numeroFicha: '00001' })
    for (const f of [entrou, expirou, espera, terceiro]) await salvarFichaCarreteiroSiga(f)

    const outraFracao =
      'As linhas do dia já têm outra ficha de viagens. Falta uma fração para esta ficha.'
    const doServidor = {
      pendentes: [{ id: espera.id, motivo: outraFracao }],
      recusadas: [{ id: expirou.id, resultado: 'Expirou: 60 dias sem a parte diária do dia.' }],
      gravadas: [
        {
          id: entrou.id,
          resposta: {
            ok: true,
            proprio: true,
            sigaMveId: 47,
            numeroFicha: '00003',
            valorFicha: 162,
          },
        },
      ],
    }
    carreteiroPendentes.mockResolvedValue(doServidor)
    expect(await consultarFichasProprias('obra-1')).toBe(doServidor)
    // o app pergunta pelas fichas que ele tem como esperando (a de terceiro não entra)
    const [obra, ids] = carreteiroPendentes.mock.calls[0]!
    expect(obra).toBe('obra-1')
    expect([...ids].sort()).toEqual([entrou.id, expirou.id, espera.id].sort())

    const de = async (f: CarreteiroSigaFichaState) => (await db.out_carreteiro_siga.get(f.id))!
    expect(await de(entrou)).toMatchObject({
      syncStatus: 'SYNCED',
      resposta: { aguardandoParteDiaria: false, sigaMveId: 47, numeroFicha: '00003' },
    })
    expect(await de(expirou)).toMatchObject({
      syncStatus: 'SYNCED',
      resposta: {
        aguardandoParteDiaria: false,
        naoGravada: 'Expirou: 60 dias sem a parte diária do dia.',
      },
    })
    expect((await de(espera)).resposta).toMatchObject({
      aguardandoParteDiaria: true,
      motivo: outraFracao,
    })
    expect((await de(terceiro)).resposta).toEqual({
      ok: true,
      carreteiroId: 9,
      numeroFicha: '00001',
    })
  })

  it('sem rede (ou com o servidor fora) a consulta não muda nada no aparelho', async () => {
    const f = propria()
    carreteiroEnviar.mockResolvedValue(aceitaEGuardada)
    await salvarFichaCarreteiroSiga(f)
    carreteiroPendentes.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    expect(await consultarFichasProprias('obra-1')).toBeNull()
    // falha que não é falta de rede fica registrada no console (aqui, calado)
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    carreteiroPendentes.mockRejectedValue(
      recusa(502, { error: { code: 'SIGA_INDISPONIVEL', message: 'SIGA fora do ar' } }),
    )
    expect(await consultarFichasProprias('obra-1')).toBeNull()
    expect(aviso).toHaveBeenCalledTimes(1)
    aviso.mockRestore()
    expect((await db.out_carreteiro_siga.get(f.id))?.resposta).toMatchObject({
      aguardandoParteDiaria: true,
    })
  })
})

describe('rascunho da ficha', () => {
  it('ficha sem nada escolhido não vira rascunho; com obra do SIGA, vira', async () => {
    await gravarRascunho(ficha({ obraSigaId: null, mveId: null, viagens: [] }))
    expect(await db.draft_carreteiro_siga.count()).toBe(0)
    const f = ficha({ mveId: null, viagens: [] })
    await gravarRascunho(f)
    const row = (await db.draft_carreteiro_siga.get(f.id))!
    expect(row).toMatchObject({
      obraId: 'obra-1',
      obraSigaId: 77,
      viagensCount: 0,
      tipo: 'R',
      mveProprio: false,
    })
    expect((await carregarRascunho(f.id))?.obraSigaNome).toBe('Lote 1')
  })

  it('a gravação automática não recria o rascunho de uma ficha que já está na fila', async () => {
    const f = ficha()
    await salvarFichaCarreteiroSigaSemEnviar(f)
    await gravarRascunho(f)
    expect(await db.draft_carreteiro_siga.get(f.id)).toBeUndefined()
  })
})

/** Salva na fila com o envio falhando por rede (a ficha fica PENDING) e deixa o mock limpo para o teste. */
async function salvarFichaCarreteiroSigaSemEnviar(f: CarreteiroSigaFichaState): Promise<void> {
  carreteiroEnviar.mockRejectedValueOnce(new ApiError(0, 'Sem conexão com o servidor'))
  await salvarFichaCarreteiroSiga(f)
  carreteiroEnviar.mockReset()
}
