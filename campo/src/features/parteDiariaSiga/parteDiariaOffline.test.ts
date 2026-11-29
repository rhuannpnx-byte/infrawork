import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { parteDiariaPacote, parteDiariaContexto } = vi.hoisted(() => ({
  parteDiariaPacote: vi.fn(),
  parteDiariaContexto: vi.fn(),
}))
vi.mock('@/core/api/endpoints', () => ({
  sigaCampoEndpoints: { parteDiariaPacote, parteDiariaContexto },
}))

import { db } from '@/core/db/dexie'
import { ApiError } from '@/core/api/fetchClient'
import type { OutParteDiariaSiga } from '@/core/db/entities'
import {
  contextoMve,
  maquina,
  obraSiga,
  pequenoPorte,
  servico,
  servicoParada,
} from './amostrasDeTeste'
import {
  chaveContexto,
  chaveEquipes,
  chaveModo,
  chaveMves,
  chaveObras,
  chavePacoteResumo,
  chavePacoteServicos,
  chavePreCarga,
  chaveServicos,
  gravarCache,
  lerCache,
  limparContextosAntigos,
} from './parteDiariaCache'
import {
  aquecerParteDiariaSiga,
  carregarApoioOffline,
  preCargaVale,
  servicosDoPacote,
} from './parteDiariaOffline'
import { hojeSP, somarDias } from './parteDiariaRegras'
import type { MveParte, PacoteParteDiaria } from './tipos'

const hoje = hojeSP()
const ontem = somarDias(hoje, -1)

const semUso: MveParte = { ...maquina, id: 502, prefixo: 'EH-502', qtdMovimentacao: 0 }
const gerada: MveParte = { ...maquina, id: 503, prefixo: 'EH-503', medicaoGerada: true }

function pacote(p: Partial<PacoteParteDiaria> = {}): PacoteParteDiaria {
  return {
    modo: 'ligada',
    hoje,
    dt: hoje,
    mes: hoje.slice(0, 7),
    mves: [maquina, semUso, gerada, pequenoPorte],
    obras: [
      obraSiga,
      { id: 78, codigo: '6508-U', nome: 'Travessia', projetoId: 12, projetoCmve: false },
    ],
    servicos: [servico, servicoParada, { ...servico, id: 902, nome: 'Aterro' }],
    universais: [950],
    servicosPorSubgrupo: { '5': [901, 902], '6': [902] },
    servicosPorObra: { '77': [901, 902], '78': [902] },
    subgrupoPorMve: { '501': 5, '502': 6, '503': null },
    equipesPorProjeto: {
      '12': [{ id: 31, nome: 'Terraplenagem', encarregadoId: 4, encarregadoNome: 'João' }],
    },
    resumoDia: {
      '501': { horimetroSugerido: 1200, formularioMedicao: 'MVE', linhasHoje: 0 },
      '502': { horimetroSugerido: 80, formularioMedicao: 'MVE', linhasHoje: 2 },
    },
    resumoOntem: {
      dt: ontem,
      porMve: { '501': { horimetroSugerido: 1192, formularioMedicao: 'MVE', linhasHoje: 1 } },
    },
    ...p,
  }
}

/** Lançamento de máquina na fila, só com o que o apoio lê. */
function naFila(p: Partial<OutParteDiariaSiga> & { terminos: number[] }): OutParteDiariaSiga {
  const { terminos, ...resto } = p
  return {
    id: `pd-${Math.random()}`,
    obraId: 'o',
    modulo: 'MVE',
    mveId: 501,
    mvePrefixo: 'EH-501',
    mveDescricao: null,
    dt: hoje,
    mve: {
      id: 'x',
      mveId: 501,
      dtMovimentacao: hoje,
      capturedAt: '',
      modo: 'DIA_NOVO',
      horimetroInicialEsperado: null,
      linhas: terminos.map((t, i) => ({
        id: `l${i}`,
        obraId: 77,
        servicoExecutadoId: 901,
        equipeId: null,
        ficha: null,
        medicaoInicio: null,
        medicaoTermino: t,
        chapa: '000000',
        hInicio: '07:00',
        hFim: '08:00',
        observacao: null,
      })),
    },
    epp: null,
    draftState: '{}',
    capturedAt: `${hoje}T12:00:00.000Z`,
    cadastradorNome: 'A',
    syncStatus: 'PENDING',
    ...resto,
  }
}

beforeEach(async () => {
  await db.cache_siga.clear()
  await db.out_parte_diaria_siga.clear()
  await db.draft_parte_diaria_siga.clear()
  parteDiariaPacote.mockReset()
  parteDiariaContexto.mockReset()
})

describe('cache da Parte Diária', () => {
  it('as chaves têm o formato combinado, sempre com a obra do InfraWork', () => {
    expect(chaveModo('obra')).toBe('pd:modo:obra')
    expect(chaveMves('obra', '2026-11-29')).toBe('pd:mves:obra:2026-11')
    expect(chaveContexto('obra', 501, '2026-11-29')).toBe('pd:contexto:obra:501:2026-11-29')
    expect(chaveObras('obra')).toBe('pd:obras:obra')
    expect(chaveObras('obra', 501)).toBe('pd:obras:obra:m501')
    expect(chaveServicos('obra', 501, 77)).toBe('pd:servicos:obra:501:77')
    expect(chaveEquipes('obra', 77)).toBe('pd:equipes:obra:77')
  })

  it('a limpeza tira os contextos de dias que o app não lança mais, só os da obra', async () => {
    await db.cache_siga.bulkPut([
      { key: chaveContexto('o', 501, hoje), value: 1, fetchedAt: 1 },
      { key: chaveContexto('o', 501, ontem), value: 1, fetchedAt: 1 },
      { key: chaveContexto('o', 501, somarDias(hoje, -2)), value: 1, fetchedAt: 1 },
      { key: chaveContexto('outra', 501, somarDias(hoje, -2)), value: 1, fetchedAt: 1 },
      { key: 'caminhoes:o:77:2026-01-01', value: 1, fetchedAt: 1 },
    ])
    await limparContextosAntigos('o', [hoje, ontem])
    expect((await db.cache_siga.toArray()).map((r) => r.key).sort()).toEqual(
      [
        chaveContexto('o', 501, hoje),
        chaveContexto('o', 501, ontem),
        chaveContexto('outra', 501, somarDias(hoje, -2)),
        'caminhoes:o:77:2026-01-01',
      ].sort(),
    )
  })
})

describe('pré-carga para uso sem sinal', () => {
  it('guarda o pacote nas chaves das telas e o contexto de hoje dos equipamentos em uso', async () => {
    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockImplementation(async (_o: string, mveId: number) =>
      contextoMve({ mve: { ...maquina, id: mveId } }),
    )
    const r = await aquecerParteDiariaSiga('o')
    expect(r).toMatchObject({
      situacao: 'feita',
      resumo: { dt: hoje, status: 'ok', mves: 4, obras: 2, contextos: 2 },
    })
    expect(parteDiariaPacote).toHaveBeenCalledWith('o', hoje)
    // só os que têm lançamento no mês e medição ainda não gerada: a máquina e o pequeno porte
    expect(parteDiariaContexto.mock.calls.map((c) => c[1]).sort()).toEqual([501, 601])
    expect(parteDiariaContexto.mock.calls.every((c) => c[0] === 'o' && c[2] === hoje)).toBe(true)

    expect((await lerCache(chaveModo('o')))?.value).toBe('ligada')
    expect((await lerCache<MveParte[]>(chaveMves('o', hoje)))?.value).toHaveLength(4)
    expect((await lerCache<unknown[]>(chaveObras('o')))?.value).toHaveLength(2)
    expect((await lerCache<unknown[]>(chaveEquipes('o', 77)))?.value).toEqual([
      { id: 31, nome: 'Terraplenagem', encarregadoId: 4, encarregadoNome: 'João' },
    ])
    expect(await lerCache(chaveEquipes('o', 78))).not.toBeNull()
    expect(await lerCache(chaveContexto('o', 501, hoje))).not.toBeNull()
    expect(await lerCache(chavePacoteServicos('o'))).not.toBeNull()
    expect(await lerCache(chavePacoteResumo('o'))).not.toBeNull()
    expect((await lerCache(chavePreCarga('o')))?.value).toMatchObject({ status: 'ok' })

    // feita há pouco: não consulta o SIGA de novo; forçando, consulta (e reaproveita os contextos de menos de 1 h)
    parteDiariaPacote.mockClear()
    parteDiariaContexto.mockClear()
    expect(await aquecerParteDiariaSiga('o')).toMatchObject({ situacao: 'em_dia' })
    expect(parteDiariaPacote).not.toHaveBeenCalled()
    expect(await aquecerParteDiariaSiga('o', { forcar: true })).toMatchObject({
      situacao: 'feita',
      resumo: { contextos: 2 },
    })
    expect(parteDiariaPacote).toHaveBeenCalledTimes(1)
    expect(parteDiariaContexto).not.toHaveBeenCalled()
  })

  it('equipamento com rascunho entra na frente, mesmo sem lançamento no mês', async () => {
    await db.draft_parte_diaria_siga.put({
      id: 'r1',
      obraId: 'o',
      modulo: 'MVE',
      mveId: 502,
      mvePrefixo: 'EH-502',
      mveDescricao: null,
      dt: hoje,
      linhasCount: 0,
      lastUpdatedAt: 1,
      state: '{}',
    })
    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockResolvedValue(contextoMve())
    await aquecerParteDiariaSiga('o')
    expect(parteDiariaContexto.mock.calls.map((c) => c[1]).sort()).toEqual([501, 502, 601])
  })

  it('a rede caindo no meio dos contextos para tudo e fica parcial; recusa de um equipamento só pula', async () => {
    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    expect(await aquecerParteDiariaSiga('a')).toMatchObject({
      situacao: 'feita',
      resumo: { status: 'parcial', contextos: 0 },
    })
    // parcial há pouco: espera antes de tentar de novo
    parteDiariaPacote.mockClear()
    expect(await aquecerParteDiariaSiga('a')).toMatchObject({ situacao: 'em_dia' })
    expect(parteDiariaPacote).not.toHaveBeenCalled()

    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockReset()
    parteDiariaContexto
      .mockRejectedValueOnce(new ApiError(422, 'fora da lista', 'MVE_FORA_DA_LISTA'))
      .mockResolvedValue(contextoMve())
    expect(await aquecerParteDiariaSiga('b')).toMatchObject({
      situacao: 'feita',
      resumo: { status: 'ok', contextos: 1 },
    })
  })

  it('sem rede, recusa do servidor e módulo desligado', async () => {
    parteDiariaPacote.mockRejectedValue(new ApiError(0, 'Sem conexão com o servidor'))
    expect(await aquecerParteDiariaSiga('o')).toEqual({ situacao: 'sem_rede' })
    expect(await lerCache(chavePreCarga('o'))).toBeNull()

    parteDiariaPacote.mockRejectedValue(
      new ApiError(403, 'O seu usuário precisa estar ligado ao SIGA.', 'USUARIO_SEM_VINCULO'),
    )
    expect(await aquecerParteDiariaSiga('o')).toEqual({
      situacao: 'recusada',
      mensagem: 'O seu usuário precisa estar ligado ao SIGA.',
    })

    parteDiariaPacote.mockResolvedValue(pacote({ modo: 'desligada' }))
    expect(await aquecerParteDiariaSiga('o')).toEqual({ situacao: 'desligada' })
    // só o modo fica guardado, para as telas dizerem por quê
    expect((await lerCache(chaveModo('o')))?.value).toBe('desligada')
    expect(await lerCache(chaveMves('o', hoje))).toBeNull()
    expect(parteDiariaContexto).not.toHaveBeenCalled()
  })
})

describe('validade da pré-carga', () => {
  const feita = (status: 'ok' | 'parcial', haMinutos: number) => ({
    dt: hoje,
    status,
    mves: 1,
    obras: 1,
    contextos: 0,
    at: Date.now() - haMinutos * 60_000,
  })

  it('a de hoje que terminou vale por meia hora; a que parou no meio, por cinco minutos', () => {
    expect(preCargaVale(feita('ok', 29))).toBe(true)
    expect(preCargaVale(feita('ok', 31))).toBe(false)
    expect(preCargaVale(feita('parcial', 4))).toBe(true)
    expect(preCargaVale(feita('parcial', 6))).toBe(false)
  })

  it('a de outro dia e a que nunca foi feita não valem', () => {
    expect(preCargaVale({ ...feita('ok', 1), dt: ontem })).toBe(false)
    expect(preCargaVale(null)).toBe(false)
  })
})

describe('serviços montados do pacote', () => {
  beforeEach(async () => {
    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockResolvedValue(contextoMve())
    await aquecerParteDiariaSiga('o')
  })

  it('(subgrupo do equipamento ∩ obra) ∪ universais, em ordem de nome', async () => {
    // 501 é do subgrupo 5 (901, 902); a obra 77 tem 901 e 902; 950 é universal
    expect((await servicosDoPacote('o', 501, 77))?.map((s) => s.nome)).toEqual([
      'Aterro',
      'Escavação de vala',
      'Manutenção mecânica',
    ])
    // a obra 78 só tem o 902
    expect((await servicosDoPacote('o', 501, 78))?.map((s) => s.id)).toEqual([902, 950])
    // equipamento sem subgrupo: só os universais
    expect((await servicosDoPacote('o', 503, 77))?.map((s) => s.id)).toEqual([950])
  })

  it('equipamento que não estava no pacote, ou obra sem pacote: não afirma nada', async () => {
    expect(await servicosDoPacote('o', 999, 77)).toBeNull()
    expect(await servicosDoPacote('outra-obra', 501, 77)).toBeNull()
  })
})

describe('o que o aparelho sabe do dia sem falar com o servidor', () => {
  beforeEach(async () => {
    parteDiariaPacote.mockResolvedValue(pacote())
    parteDiariaContexto.mockResolvedValue(contextoMve())
    await aquecerParteDiariaSiga('o')
  })

  it('resumo do dia pedido; para ontem, o resumo de ontem', async () => {
    expect(await carregarApoioOffline('o', 502, hoje)).toEqual({
      horimetroSugerido: 80,
      formularioMedicao: 'MVE',
      linhasHoje: 2,
      referencia: hoje,
      pendentesHoje: 0,
      ultimoTerminoPendente: null,
    })
    expect(await carregarApoioOffline('o', 501, ontem)).toMatchObject({
      horimetroSugerido: 1192,
      linhasHoje: 1,
      referencia: ontem,
    })
    // equipamento sem resumo e sem nada na fila
    expect(await carregarApoioOffline('o', 601, hoje)).toBeNull()
  })

  it('resumo de dia anterior ainda dá o início, mas as linhas dele não são as de hoje', async () => {
    const amanha = somarDias(hoje, 1)
    expect(await carregarApoioOffline('o', 502, amanha)).toMatchObject({
      horimetroSugerido: 80,
      linhasHoje: 0,
      referencia: hoje,
    })
    // resumo de dia POSTERIOR ao pedido não serve
    expect(await carregarApoioOffline('o', 502, somarDias(hoje, -3))).toBeNull()
  })

  it('lançamento do equipamento na fila: conta as linhas do dia e empurra o início', async () => {
    await db.out_parte_diaria_siga.bulkPut([
      naFila({ terminos: [1204, 1209] }),
      // de ontem, ainda não enviado: empurra o início, mas não é linha de hoje
      naFila({ dt: ontem, terminos: [1199] }),
      // enviado, recusado, de outro equipamento e de outra obra não contam
      naFila({ terminos: [5000], syncStatus: 'SYNCED' }),
      naFila({ terminos: [6000], syncStatus: 'REJEITADA' }),
      naFila({ terminos: [7000], mveId: 502 }),
      naFila({ terminos: [8000], obraId: 'outra' }),
    ])
    expect(await carregarApoioOffline('o', 501, hoje)).toMatchObject({
      horimetroSugerido: 1200,
      pendentesHoje: 2,
      ultimoTerminoPendente: 1209,
    })
    // lançando ontem: o de hoje, que é posterior, fica de fora
    expect(await carregarApoioOffline('o', 501, ontem)).toMatchObject({
      pendentesHoje: 1,
      ultimoTerminoPendente: 1199,
    })
  })

  it('sem resumo, mas com lançamento na fila: o apoio vem só da fila', async () => {
    await gravarCache(chavePacoteResumo('o'), null)
    await db.out_parte_diaria_siga.put(naFila({ terminos: [300] }))
    expect(await carregarApoioOffline('o', 501, hoje)).toEqual({
      horimetroSugerido: null,
      formularioMedicao: null,
      linhasHoje: 0,
      referencia: null,
      pendentesHoje: 1,
      ultimoTerminoPendente: 300,
    })
  })
})
