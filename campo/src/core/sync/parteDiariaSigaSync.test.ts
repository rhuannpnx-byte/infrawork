import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { parteDiariaEnviarMve, parteDiariaEnviarEpp, sessao } = vi.hoisted(() => ({
  parteDiariaEnviarMve: vi.fn(),
  parteDiariaEnviarEpp: vi.fn(),
  sessao: { current: vi.fn(() => ({ userNome: 'Apontador' })), markTokenExpired: vi.fn() },
}))
vi.mock('@/core/api/endpoints', () => ({
  sigaCampoEndpoints: { parteDiariaEnviarMve, parteDiariaEnviarEpp },
}))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: sessao }))
vi.mock('@/core/sync/foregroundSync', () => ({ triggerForegroundSync: vi.fn() }))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import { lerErroSigaCampo } from '@/features/carreteiroSiga/recusa'
import {
  DIA,
  lancamentoEpp,
  lancamentoMve,
  linha,
  pequenoPorte,
} from '@/features/parteDiariaSiga/amostrasDeTeste'
import {
  bootstrapAutoSaveParteDiariaSiga,
  carregarRascunho,
  gravarRascunho,
} from '@/features/parteDiariaSiga/draftParteDiariaSigaRepo'
import { lerParte } from '@/core/offline/pacotes'
import {
  PARTE_BASE,
  PARTE_RESUMO,
  parteDoDetalhe,
  type DetalheDoEquipamento,
} from '@/features/parteDiariaSiga/pacoteParteDiaria'
import {
  carregarApoioOffline,
  registrarGravacao,
} from '@/features/parteDiariaSiga/parteDiariaOffline'
import {
  descartarParteRecusada,
  reabrirParteRecusada,
  reenviarParteRecusada,
  salvarParteDiariaSiga,
} from '@/features/parteDiariaSiga/parteDiariaSigaRepo'
import {
  useParteDiariaSigaStore,
  type ParteDiariaSigaState,
} from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import { pushParteDiariaSigaOutbox } from './parteDiariaSigaSync'

/** Erro como a camada de API lança: status, mensagem, código e o corpo lido em `details`. */
function recusa(status: number, corpo: unknown): ApiError {
  const lido = lerErroSigaCampo(status, corpo)
  return new ApiError(status, lido.message, lido.code, lido)
}

const SEM_REDE = () => new ApiError(0, 'Sem conexão com o servidor')

/** Salva na fila com o envio falhando por rede (fica PENDING) e deixa os mocks limpos para o teste. */
async function salvarSemEnviar(s: ParteDiariaSigaState): Promise<void> {
  const envio = s.modulo === 'EPP' ? parteDiariaEnviarEpp : parteDiariaEnviarMve
  envio.mockRejectedValueOnce(SEM_REDE())
  await salvarParteDiariaSiga(s)
  envio.mockReset()
  // a ordem de envio é a de gravação: garante instantes diferentes
  await new Promise((ok) => setTimeout(ok, 2))
}

beforeEach(async () => {
  await db.out_parte_diaria_siga.clear()
  await db.draft_parte_diaria_siga.clear()
  await db.pacote_siga.clear()
  await db.pacote_estado.clear()
  parteDiariaEnviarMve.mockReset()
  parteDiariaEnviarEpp.mockReset()
  sessao.markTokenExpired.mockReset()
})

describe('salvar e enviar a parte diária', () => {
  it('máquina aceita: fica enviada, com o que o SIGA devolveu, e o rascunho sai', async () => {
    const s = lancamentoMve()
    await gravarRascunho(s)
    expect(await db.draft_parte_diaria_siga.get(s.id)).toMatchObject({
      obraId: 'obra-1',
      modulo: 'MVE',
      mveId: 501,
      linhasCount: 1,
    })
    parteDiariaEnviarMve.mockResolvedValue({
      ok: true,
      sigaMveIds: [9001],
      horimetroInicial: 1200,
      chefeEquipeNome: 'Chefe',
    })
    const { pushResult } = await salvarParteDiariaSiga(s)
    expect(pushResult).toMatchObject({ attempted: 1, accepted: 1, simulated: 0, rejected: 0 })
    // a chamada leva a obra do InfraWork e o lançamento com a obra do SIGA em cada linha
    expect(parteDiariaEnviarMve).toHaveBeenCalledWith(
      'obra-1',
      expect.objectContaining({
        id: s.id,
        mveId: 501,
        dtMovimentacao: DIA,
        modo: 'DIA_NOVO',
        horimetroInicialEsperado: 1200,
        linhas: [
          expect.objectContaining({ obraId: 77, medicaoInicio: 1200, medicaoTermino: 1208 }),
        ],
      }),
    )
    expect(parteDiariaEnviarEpp).not.toHaveBeenCalled()
    const row = (await db.out_parte_diaria_siga.get(s.id))!
    expect(row).toMatchObject({
      syncStatus: 'SYNCED',
      modulo: 'MVE',
      mvePrefixo: 'EH-501',
      cadastradorNome: 'Apontador',
      epp: null,
      resposta: { sigaMveIds: [9001], chefeEquipeNome: 'Chefe' },
    })
    expect(await db.draft_parte_diaria_siga.get(s.id)).toBeUndefined()
  })

  it('pequeno porte aceito: vai pela ação do período, com o valor que o SIGA calculou', async () => {
    const s = lancamentoEpp()
    parteDiariaEnviarEpp.mockResolvedValue({ ok: true, sigaEppId: 44, valor: 1000 })
    const { pushResult } = await salvarParteDiariaSiga(s)
    expect(pushResult).toMatchObject({ attempted: 1, accepted: 1 })
    expect(parteDiariaEnviarEpp).toHaveBeenCalledWith('obra-1', {
      id: s.id,
      mveId: pequenoPorte.id,
      obraId: 77,
      servicoExecutadoId: 901,
      dtInicial: '2026-11-01',
      dtFinal: '2026-11-10',
      observacao: null,
      capturedAt: expect.any(String),
    })
    expect(parteDiariaEnviarMve).not.toHaveBeenCalled()
    expect(await db.out_parte_diaria_siga.get(s.id)).toMatchObject({
      syncStatus: 'SYNCED',
      mve: null,
      resposta: { sigaEppId: 44, valor: 1000 },
    })
  })

  it('obra em simulação: aceita e marcada como simulada', async () => {
    const s = lancamentoMve()
    parteDiariaEnviarMve.mockResolvedValue({ ok: true, simulado: true })
    const { pushResult } = await salvarParteDiariaSiga(s)
    expect(pushResult).toMatchObject({ accepted: 1, simulated: 1 })
    expect((await db.out_parte_diaria_siga.get(s.id))?.resposta?.simulado).toBe(true)
  })

  it('lançamento inválido não entra na fila', async () => {
    const s = lancamentoMve({ linhas: [linha({ hFim: '06:00' })] })
    await expect(salvarParteDiariaSiga(s)).rejects.toThrow(
      'Linha 1: A hora inicio não pode ser maior ou igual a hora final no dia 29',
    )
    const periodo = lancamentoEpp()
    periodo.epp.dtFinal = null
    await expect(salvarParteDiariaSiga(periodo)).rejects.toThrow('Informe a data final')
    expect(await db.out_parte_diaria_siga.count()).toBe(0)
    expect(parteDiariaEnviarMve).not.toHaveBeenCalled()
  })

  it('sem rede: fica na fila e não tenta os próximos; quando a rede volta, saem na ordem em que foram gravados', async () => {
    const a = lancamentoMve()
    const b = lancamentoEpp()
    parteDiariaEnviarMve.mockRejectedValue(SEM_REDE())
    await salvarParteDiariaSiga(a)
    await new Promise((ok) => setTimeout(ok, 2))
    await salvarParteDiariaSiga(b)
    expect(parteDiariaEnviarMve).toHaveBeenCalledTimes(2)
    expect(parteDiariaEnviarEpp).not.toHaveBeenCalled()
    const fila = await db.out_parte_diaria_siga.toArray()
    expect(fila.map((r) => r.syncStatus)).toEqual(['PENDING', 'PENDING'])
    expect(fila.find((r) => r.id === a.id)?.failureReason).toBe('Sem conexão com o servidor')

    const ordem: string[] = []
    parteDiariaEnviarMve.mockReset()
    parteDiariaEnviarMve.mockImplementation(async (_o: string, l: { id: string }) => {
      ordem.push(l.id)
      return { ok: true }
    })
    parteDiariaEnviarEpp.mockImplementation(async (_o: string, l: { id: string }) => {
      ordem.push(l.id)
      return { ok: true }
    })
    expect(await pushParteDiariaSigaOutbox()).toMatchObject({ attempted: 2, accepted: 2 })
    expect(ordem).toEqual([a.id, b.id])
  })

  it('erro do servidor (5xx): volta para a fila sem recusar; os seguintes do mesmo equipamento esperam, os outros seguem', async () => {
    const primeiro = lancamentoMve()
    const fracaoDoMesmo = lancamentoMve()
    const outro = lancamentoMve({ mveId: 777, mvePrefixo: 'RC-777' })
    await salvarSemEnviar(primeiro)
    await salvarSemEnviar(fracaoDoMesmo)
    await salvarSemEnviar(outro)
    parteDiariaEnviarMve
      .mockRejectedValueOnce(
        recusa(500, { error: { code: 'PARTE_DIARIA_INSERT_FAILED', message: 'SIGA fora do ar' } }),
      )
      .mockResolvedValueOnce({ ok: true })
    const r = await pushParteDiariaSigaOutbox()
    // o segundo do mesmo equipamento nem foi tentado: partiria de um lançamento que ainda não entrou
    expect(r).toMatchObject({ attempted: 2, accepted: 1, failed: 1, rejected: 0 })
    expect(parteDiariaEnviarMve.mock.calls.map((c) => c[1].id)).toEqual([primeiro.id, outro.id])
    const linhaDoPrimeiro = (await db.out_parte_diaria_siga.get(primeiro.id))!
    expect([
      linhaDoPrimeiro.syncStatus,
      linhaDoPrimeiro.failureReason,
      linhaDoPrimeiro.rejeicao,
    ]).toEqual(['PENDING', '500: SIGA fora do ar', null])
    expect((await db.out_parte_diaria_siga.get(fracaoDoMesmo.id))?.syncStatus).toBe('PENDING')
    expect((await db.out_parte_diaria_siga.get(outro.id))?.syncStatus).toBe('SYNCED')
  })

  it('sessão recusada (401): fica na fila e o app pede novo login', async () => {
    const s = lancamentoMve()
    parteDiariaEnviarMve.mockRejectedValue(recusa(401, { error: 'JWT inválido' }))
    const { pushResult } = await salvarParteDiariaSiga(s)
    expect(pushResult).toMatchObject({ failed: 1, rejected: 0 })
    expect((await db.out_parte_diaria_siga.get(s.id))?.syncStatus).toBe('PENDING')
    expect(sessao.markTokenExpired).toHaveBeenCalled()
  })

  it('recusa corrigível: sai da fila de envio e reabre como rascunho com a linha e o campo marcados', async () => {
    const s = lancamentoMve()
    const linhaId = s.linhas[0]!.id
    parteDiariaEnviarMve.mockRejectedValue(
      recusa(422, {
        error: {
          code: 'EQUIPE_NAO_PERMITIDA',
          message: 'Linha 1: a equipe não pertence ao projeto da obra.',
          linhaId,
          campo: 'equipe',
          details: { linhaId, campo: 'equipe' },
        },
      }),
    )
    const { pushResult } = await salvarParteDiariaSiga(s)
    expect(pushResult).toMatchObject({ rejected: 1, failed: 0 })
    const row = (await db.out_parte_diaria_siga.get(s.id))!
    expect(row.syncStatus).toBe('REJEITADA')
    expect(row.rejeicao).toEqual({
      code: 'EQUIPE_NAO_PERMITIDA',
      message: 'Linha 1: a equipe não pertence ao projeto da obra.',
      linhaId,
      campo: 'equipe',
      corrigivel: true,
    })
    // recusada não é reenviada
    parteDiariaEnviarMve.mockClear()
    expect((await pushParteDiariaSigaOutbox()).attempted).toBe(0)
    expect(parteDiariaEnviarMve).not.toHaveBeenCalled()

    const reaberta = (await reabrirParteRecusada(s.id))!
    expect(reaberta.rejeicao).toMatchObject({ linhaId, campo: 'equipe' })
    expect(reaberta.linhas.map((l) => l.id)).toEqual([linhaId])
    expect(await db.out_parte_diaria_siga.get(s.id)).toBeUndefined()
    expect((await carregarRascunho(s.id))?.rejeicao?.linhaId).toBe(linhaId)

    // corrigida e salva de novo: o mesmo id volta para a fila e é aceito
    parteDiariaEnviarMve.mockResolvedValue({ ok: true, sigaMveIds: [1] })
    reaberta.linhas[0]!.equipeId = 32
    await salvarParteDiariaSiga(reaberta)
    const depois = (await db.out_parte_diaria_siga.get(s.id))!
    expect([depois.syncStatus, depois.rejeicao]).toEqual(['SYNCED', null])
    expect(depois.mve?.linhas[0]?.equipeId).toBe(32)
    expect(await db.draft_parte_diaria_siga.get(s.id)).toBeUndefined()
  })

  it('o dia já foi lançado no SIGA (409): recusa corrigível, para o operador lançar como fração', async () => {
    const s = lancamentoMve()
    parteDiariaEnviarMve.mockRejectedValue(
      recusa(409, {
        error: {
          code: 'DIA_JA_LANCADO',
          message: 'O dia 29/11/2026 já possui lançamento no SIGA.',
        },
      }),
    )
    await salvarParteDiariaSiga(s)
    expect((await db.out_parte_diaria_siga.get(s.id))?.rejeicao).toMatchObject({
      code: 'DIA_JA_LANCADO',
      corrigivel: true,
      linhaId: null,
    })
  })

  it('recusa sem correção (medição gerada): não reabre; só dá para descartar', async () => {
    const s = lancamentoEpp()
    parteDiariaEnviarEpp.mockRejectedValue(
      recusa(422, {
        error: { code: 'MEDICAO_GERADA', message: 'A medição do mês já foi gerada.' },
      }),
    )
    await salvarParteDiariaSiga(s)
    const row = (await db.out_parte_diaria_siga.get(s.id))!
    expect([row.syncStatus, row.rejeicao?.corrigivel]).toEqual(['REJEITADA', false])
    await descartarParteRecusada(s.id)
    expect(await db.out_parte_diaria_siga.get(s.id)).toBeUndefined()
  })

  it('recusa que o administrador resolve (módulo desligado): o mesmo lançamento vai de novo', async () => {
    const s = lancamentoMve()
    parteDiariaEnviarMve.mockRejectedValueOnce(
      recusa(403, {
        error: { code: 'MODULO_DESLIGADO', message: 'A Parte Diária não está ligada.' },
      }),
    )
    await salvarParteDiariaSiga(s)
    expect((await db.out_parte_diaria_siga.get(s.id))?.rejeicao).toMatchObject({
      code: 'MODULO_DESLIGADO',
      corrigivel: false,
    })
    const enviado = parteDiariaEnviarMve.mock.calls[0]![1]
    expect(await reenviarParteRecusada(s.id)).toBe(true)
    expect(await db.out_parte_diaria_siga.get(s.id)).toMatchObject({
      syncStatus: 'PENDING',
      rejeicao: null,
      failureReason: null,
    })
    parteDiariaEnviarMve.mockResolvedValue({ ok: true })
    expect(await pushParteDiariaSigaOutbox()).toMatchObject({ attempted: 1, accepted: 1 })
    // foi exatamente o mesmo lançamento
    expect(parteDiariaEnviarMve.mock.calls[1]![1]).toEqual(enviado)
    // o que não está recusado não volta para a fila por aqui
    expect(await reenviarParteRecusada(s.id)).toBe(false)
  })

  it('descartar não tira da fila o que ainda vai ser enviado', async () => {
    const s = lancamentoMve()
    await salvarSemEnviar(s)
    await descartarParteRecusada(s.id)
    expect((await db.out_parte_diaria_siga.get(s.id))?.syncStatus).toBe('PENDING')
    expect(await reabrirParteRecusada(s.id)).toBeNull()
  })

  it('lançamento preso em "enviando" (o app fechou no meio) volta para a fila', async () => {
    const s = lancamentoMve()
    await salvarSemEnviar(s)
    await db.out_parte_diaria_siga.update(s.id, { syncStatus: 'SYNCING' })
    parteDiariaEnviarMve.mockResolvedValue({ ok: true })
    expect(await pushParteDiariaSigaOutbox()).toMatchObject({ attempted: 1, accepted: 1 })
  })

  it('fila sem o lançamento montado vira recusa corrigível, não um envio vazio', async () => {
    const s = lancamentoMve()
    await salvarSemEnviar(s)
    await db.out_parte_diaria_siga.update(s.id, { mve: null })
    expect(await pushParteDiariaSigaOutbox()).toMatchObject({ attempted: 1, rejected: 1 })
    expect(parteDiariaEnviarMve).not.toHaveBeenCalled()
    expect((await db.out_parte_diaria_siga.get(s.id))?.rejeicao?.corrigivel).toBe(true)
  })

  it('o que ficou na fila empurra o próximo lançamento do mesmo equipamento', async () => {
    const s = lancamentoMve()
    await salvarSemEnviar(s)
    expect(await carregarApoioOffline('obra-1', 501, DIA)).toMatchObject({
      pendentesHoje: 1,
      ultimoTerminoPendente: 1208,
    })
  })
})

describe('o que o aparelho guarda depois de um envio aceito', () => {
  const doDia = (
    horimetroSugerido: number | null,
    linhasHoje: number,
    formularioMedicao = 'MVE',
  ) => ({
    horimetroSugerido,
    formularioMedicao,
    linhasHoje,
  })
  const detalheVazio = (extra: Record<string, unknown> = {}) => ({
    contratos: [],
    avisos: [],
    transferencia: null,
    hodometroBase: null,
    transferenciasRecentes: [],
    linhas: [],
    ultimoDtChefe: null,
    periodos: [],
    ...extra,
  })
  /** O pacote guardado da obra: a base (o chefe da sessão é o 9), o resumo do dia e o detalhe de cada equipamento. */
  async function guardar(porMve: Record<string, unknown>, ontem: unknown = null) {
    await db.pacote_siga.bulkPut([
      {
        obraId: 'obra-1',
        modulo: 'parte_diaria',
        parte: PARTE_BASE,
        valor: { dt: DIA, sessoes: { MVE: { chefeSessaoId: 9 }, EPP: { chefeSessaoId: 9 } } },
      },
      {
        obraId: 'obra-1',
        modulo: 'parte_diaria',
        parte: PARTE_RESUMO,
        valor: { dt: DIA, porMve, ontem },
      },
      { obraId: 'obra-1', modulo: 'parte_diaria', parte: parteDoDetalhe(501), valor: detalheVazio() },
      { obraId: 'obra-1', modulo: 'parte_diaria', parte: parteDoDetalhe(502), valor: detalheVazio() },
      {
        obraId: 'obra-1',
        modulo: 'parte_diaria',
        parte: parteDoDetalhe(601),
        valor: detalheVazio({ contratos: [{ contratoItemId: 1106, pup: 3000 }] }),
      },
    ])
  }
  const detalheDe = (mveId: number) =>
    lerParte<DetalheDoEquipamento>('obra-1', 'parte_diaria', parteDoDetalhe(mveId))

  it('gravado no SIGA: o detalhe do equipamento ganha as linhas que entraram e o resumo passa a ter o que entrou', async () => {
    await guardar({ '501': doDia(1200, 0), '502': doDia(80, 0) })
    const s = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204 }),
        linha({ medicaoTermino: 1209, hInicio: '15:00', hFim: '17:00' }),
      ],
    })
    parteDiariaEnviarMve.mockResolvedValue({
      ok: true,
      sigaMveIds: [41, 42],
      chefeEquipeId: 9,
      transferenciaId: 20,
      linhas: [
        { id: s.linhas[0]!.id, sigaMveId: 41, medicaoInicio: 1200, medicaoTermino: 1204 },
        { id: s.linhas[1]!.id, sigaMveId: 42, medicaoInicio: 1204, medicaoTermino: 1209 },
      ],
    })
    await salvarParteDiariaSiga(s)
    // o próximo lançamento sem sinal já sabe: o dia tem duas linhas (é fração) e o último término é 1209
    const d = await detalheDe(501)
    expect(d?.linhas).toMatchObject([
      { sigaMveId: 41, dt: DIA, inicio: 1200, termino: 1204, chefeEquipeId: 9, transferenciaId: 20 },
      { sigaMveId: 42, dt: DIA, inicio: 1204, termino: 1209, hInicio: '15:00', hFim: '17:00' },
    ])
    expect(d?.linhas[0]).toMatchObject({ servicoId: 901, servicoNome: 'Escavação de vala', obraId: 77 })
    // o chefe da linha é o da sessão: o último dia lançado por ele passa a ser este
    expect(d?.ultimoDtChefe).toBe(DIA)
    // o detalhe do outro equipamento fica como estava
    expect((await detalheDe(502))?.linhas).toEqual([])
    expect(await carregarApoioOffline('obra-1', 501, DIA)).toMatchObject({
      horimetroSugerido: 1209,
      linhasHoje: 2,
      pendentesHoje: 0,
      ultimoTerminoPendente: null,
    })
    expect(await carregarApoioOffline('obra-1', 502, DIA)).toMatchObject({
      horimetroSugerido: 80,
      linhasHoje: 0,
    })
    // reenviar o mesmo lançamento (resposta repetida) não duplica as linhas
    await registrarGravacao((await db.out_parte_diaria_siga.get(s.id))!, {
      ok: true,
      sigaMveIds: [41, 42],
    })
    expect((await detalheDe(501))?.linhas).toHaveLength(2)
  })

  it('só simulado: nada mudou no SIGA, então o guardado fica como está', async () => {
    await guardar({ '501': doDia(1200, 0) })
    parteDiariaEnviarMve.mockResolvedValue({ ok: true, simulado: true })
    await salvarParteDiariaSiga(lancamentoMve())
    expect((await detalheDe(501))?.linhas).toEqual([])
    expect(await carregarApoioOffline('obra-1', 501, DIA)).toMatchObject({
      horimetroSugerido: 1200,
      linhasHoje: 0,
    })
  })

  it('lançamento de ontem: entra nas linhas de ontem e vira o início de hoje', async () => {
    const ontem = '2026-11-28'
    await guardar({ '501': doDia(1200, 0) }, { dt: ontem, porMve: { '501': doDia(1200, 0) } })
    parteDiariaEnviarMve.mockResolvedValue({ ok: true })
    await salvarParteDiariaSiga(lancamentoMve({ dt: ontem }))
    expect((await detalheDe(501))?.linhas).toMatchObject([{ dt: ontem, termino: 1208 }])
    expect(await carregarApoioOffline('obra-1', 501, ontem)).toMatchObject({
      horimetroSugerido: 1208,
      linhasHoje: 1,
    })
    expect(await carregarApoioOffline('obra-1', 501, DIA)).toMatchObject({
      horimetroSugerido: 1208,
      linhasHoje: 0,
    })
  })

  it('contrato por produção não ganha início; equipamento fora do pacote não mexe nele; período de EPP entra no detalhe', async () => {
    await guardar({ '501': doDia(null, 0, 'P') })
    parteDiariaEnviarMve.mockResolvedValue({ ok: true })
    await salvarParteDiariaSiga(lancamentoMve({ contexto: null }))
    await salvarParteDiariaSiga(lancamentoMve({ contexto: null, mveId: 777 }))
    expect(await lerParte('obra-1', 'parte_diaria', PARTE_RESUMO)).toEqual({
      dt: DIA,
      porMve: { '501': doDia(null, 1, 'P') },
      ontem: null,
    })
    expect(await detalheDe(777)).toBeUndefined()
    // período gravado: os períodos do mês guardados passam a ter o novo, com o valor que o SIGA calculou
    const epp = lancamentoEpp()
    parteDiariaEnviarEpp.mockResolvedValue({ ok: true, sigaEppId: 9, valor: 1500, contratoItemId: 1106 })
    await salvarParteDiariaSiga(epp)
    expect((await detalheDe(601))?.periodos).toMatchObject([
      {
        sigaEppId: 9,
        dtInicial: epp.epp.dtInicial,
        dtFinal: epp.epp.dtFinal,
        valor: 1500,
        pup: 3000,
      },
    ])
  })

  it('sem pacote guardado (nunca baixou): gravar não quebra nada', async () => {
    parteDiariaEnviarMve.mockResolvedValue({ ok: true, sigaMveIds: [1] })
    const s = lancamentoMve()
    await salvarParteDiariaSiga(s)
    expect((await db.out_parte_diaria_siga.get(s.id))?.syncStatus).toBe('SYNCED')
    expect(await db.pacote_siga.count()).toBe(0)
  })
})

describe('rascunho da parte diária', () => {
  it('sem equipamento não vira rascunho; com equipamento, vira', async () => {
    await gravarRascunho(lancamentoMve({ mveId: null, linhas: [] }))
    expect(await db.draft_parte_diaria_siga.count()).toBe(0)
    const s = lancamentoMve({ linhas: [] })
    await gravarRascunho(s)
    expect(await db.draft_parte_diaria_siga.get(s.id)).toMatchObject({
      obraId: 'obra-1',
      mveId: 501,
      mvePrefixo: 'EH-501',
      mveDescricao: 'Cat · 320',
      dt: DIA,
      linhasCount: 0,
    })
    expect((await carregarRascunho(s.id))?.mvePrefixo).toBe('EH-501')
    // período de EPP: conta 1 quando já tem data
    const e = lancamentoEpp()
    await gravarRascunho(e)
    expect((await db.draft_parte_diaria_siga.get(e.id))?.linhasCount).toBe(1)
  })

  it('a gravação automática não recria o rascunho de um lançamento que já está na fila', async () => {
    const s = lancamentoMve()
    await salvarSemEnviar(s)
    await gravarRascunho(s)
    expect(await db.draft_parte_diaria_siga.get(s.id)).toBeUndefined()
  })

  it('gravação automática: grava o que o operador muda; abrir o lançamento e a chegada do contexto não', async () => {
    // a gravação espera meio segundo depois da última mudança
    const passarOIntervalo = () => new Promise((ok) => setTimeout(ok, 650))
    const store = useParteDiariaSigaStore
    bootstrapAutoSaveParteDiariaSiga(store)
    const s = lancamentoMve({ linhas: [] })
    // abrir não grava
    store.getState().loadFromState(s)
    // o contexto do SIGA renovado e o apoio do aparelho não são edição
    store.getState().setContexto({ ...s.contexto! }, 'live')
    store.getState().setApoio(null)
    await passarOIntervalo()
    expect(await db.draft_parte_diaria_siga.get(s.id)).toBeUndefined()
    // a linha que o operador lançou é
    store.getState().addOrUpdateLinha(linha())
    await passarOIntervalo()
    expect((await db.draft_parte_diaria_siga.get(s.id))?.linhasCount).toBe(1)
    // fechar o lançamento cancela a gravação pendente
    store.getState().addOrUpdateLinha(linha({ medicaoTermino: 1210 }))
    store.getState().reset()
    await passarOIntervalo()
    expect((await db.draft_parte_diaria_siga.get(s.id))?.linhasCount).toBe(1)
  })
})
