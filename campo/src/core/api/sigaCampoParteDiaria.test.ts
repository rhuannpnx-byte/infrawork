import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('@/core/supabase', () => ({
  SUPABASE_URL: 'https://projeto.supabase.co',
  SUPABASE_ANON_KEY: 'chave-anonima',
  BUCKET_FOTOS: 'fotos',
  supabase: { auth: { getSession } },
}))

import { sigaCampoEndpoints } from './endpoints'
import { ApiError } from './fetchClient'
import type { LancamentoEppDto, LancamentoMveDto } from '@/features/parteDiariaSiga/tipos'

// `undefined` = corpo que não é JSON (uma página de erro de um proxy, por exemplo)
const resposta = (status: number, corpo: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (corpo === undefined ? '<html>erro</html>' : JSON.stringify(corpo)),
  }) as unknown as Response

const fetchFalso = vi.fn()

async function erroDe(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error('era para falhar')
}

const mveBruta = {
  id: 501,
  prefixo: 'EH-501',
  marca: 'Cat',
  modelo: '320',
  subgrupo: 'Escavadeira',
  tipo: 'M',
  apresentarFicha: false,
  mveTp: 'M',
  primeiroHorimetro: 0,
  medicaoGerada: false,
  qtdMovimentacao: 3,
  estado: 'COM_LANCAMENTO',
}

const lancamentoMve = { id: 'l', linhas: [] } as unknown as LancamentoMveDto
const lancamentoEpp = { id: 'p' } as unknown as LancamentoEppDto

beforeEach(() => {
  fetchFalso.mockReset()
  getSession.mockReset()
  getSession.mockResolvedValue({
    data: { session: { access_token: 'token-da-sessao' } },
    error: null,
  })
  vi.stubGlobal('fetch', fetchFalso)
})
afterEach(() => vi.unstubAllGlobals())

describe('função siga-campo: Parte Diária', () => {
  it('cada ação manda a obra do InfraWork e os campos que o servidor espera', async () => {
    fetchFalso.mockImplementation(async (_url: string, init: { body: string }) => {
      const acao = JSON.parse(init.body).acao as string
      // o contexto precisa dizer o tipo do equipamento para valer
      return resposta(
        200,
        acao === 'parte_diaria_contexto'
          ? { ok: true, modo: 'ligada', tipo: 'MVE', dt: '2026-11-29', mve: mveBruta }
          : { ok: true },
      )
    })
    await sigaCampoEndpoints.parteDiariaContexto('o', 501, '2026-11-28')
    await sigaCampoEndpoints.parteDiariaPacote('o', '2026-11-29')
    await sigaCampoEndpoints.parteDiariaPacote('o')
    await sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve)
    await sigaCampoEndpoints.parteDiariaEnviarEpp('o', lancamentoEpp)
    expect(fetchFalso.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { acao: 'parte_diaria_contexto', obra_id: 'o', mve_id: 501, dt: '2026-11-28' },
      { acao: 'parte_diaria_pacote', obra_id: 'o', dt: '2026-11-29', versao: 2 },
      { acao: 'parte_diaria_pacote', obra_id: 'o', versao: 2 },
      { acao: 'parte_diaria_enviar_mve', obra_id: 'o', lancamento: { id: 'l', linhas: [] } },
      { acao: 'parte_diaria_enviar_epp', obra_id: 'o', lancamento: { id: 'p' } },
    ])
    // tudo pela mesma função, com a sessão do usuário
    const [url, init] = fetchFalso.mock.calls[0]!
    expect(url).toBe('https://projeto.supabase.co/functions/v1/siga-campo')
    expect(init.headers.Authorization).toBe('Bearer token-da-sessao')
  })

  it('pacote: o modo, a sessão de cada módulo, as listas e o detalhe por equipamento; o que não veio entra vazio', async () => {
    const corpo = {
      ok: true,
      versao: 2,
      modo: 'simulacao',
      hoje: '2026-11-29',
      dt: '2026-11-29',
      sessao: { usuarioId: 9, perfil: 'CE', admin: false, chefeSessaoId: 9, permissoes: {} },
      sessoes: {
        MVE: {
          usuarioId: 9,
          perfil: 'CE',
          admin: false,
          chefeSessaoId: 9,
          permissoes: { inserirMve: true, inserirEpp: false, inibirRetroativo: false },
        },
        EPP: { recusa: { code: 'PERFIL_NAO_SUPORTADO', message: 'Sem acesso ao pequeno porte.' } },
      },
      configs: { difKm: 1600, difHora: 22, horaInicioFim: 24, diasRetroativo: 270 },
      mves: [mveBruta, { ...mveBruta, id: 601, tipo: 'E', mveTp: 'E' }, { prefixo: 'sem id' }],
      obras: [{ id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: true }],
      servicos: [
        { id: 901, nome: 'Escavação', isento: false, grupoId: 1, grupoNome: 'Produção', inativo: false, coringa: false, tp: null },
      ],
      universais: [901],
      servicosPorSubgrupo: { '4': [901] },
      servicosPorObra: { '77': [901] },
      subgrupoPorMve: { '501': 4 },
      equipesPorProjeto: { '12': [{ id: 31, nome: 'Terraplenagem', encarregadoId: 4 }] },
      resumoDia: { '501': { horimetroSugerido: 1250, formularioMedicao: 'MVE', linhasHoje: 0 } },
      resumoOntem: { dt: '2026-11-28', porMve: {} },
      chefesDoProjeto: [9],
      detalhesCortados: 0,
      detalhes: {
        '501': {
          contratos: [
            { contratoItemId: 1102, pup: 210, formularioMedicao: 'MVE', dtInicio: '2026-01-01', dtFinal: '2027-12-31', projetoId: 12, projetoCmve: false, servicoId: null },
            { contratoItemId: 1101, pup: 180, formularioMedicao: 'MVE', dtInicio: '2026-01-01', dtFinal: '2027-12-31', projetoId: 12, projetoCmve: false, servicoId: null },
          ],
          transferencia: { id: 20, dt: '2026-01-01', destinoId: 9 },
          hodometroBase: { id: 20, hodometro: 1250 },
          linhas: [
            { sigaMveId: 8, dt: '2026-11-28', termino: 1290, chefeEquipeId: 9, transferenciaId: 20, medicaoGerada: 'N' },
          ],
          ultimoDtChefe: '2026-11-28',
        },
      },
    }
    fetchFalso.mockResolvedValue(resposta(200, corpo))
    const { pacote, bytes } = await sigaCampoEndpoints.parteDiariaPacote('o')
    expect(bytes).toBeGreaterThan(1000)
    expect(pacote.base).toMatchObject({
      versao: 2,
      modo: 'simulacao',
      dt: '2026-11-29',
      sessoes: {
        MVE: { usuarioId: 9, chefeSessaoId: 9, permissoes: { inserirMve: true, inserirEpp: false } },
        EPP: null,
      },
      recusas: { MVE: null, EPP: 'Sem acesso ao pequeno porte.' },
      configs: { difKm: 1600, diasRetroativo: 270 },
      obras: [{ id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: true }],
      equipesPorProjeto: { '12': [{ id: 31, nome: 'Terraplenagem', encarregadoId: 4, encarregadoNome: null }] },
      chefesDoProjeto: [9],
    })
    // equipamento sem o mínimo (o id) fica de fora
    expect(pacote.mves.map((m) => [m.id, m.tipo, m.primeiroHorimetro])).toEqual([
      [501, 'M', 0],
      [601, 'E', 0],
    ])
    expect(pacote.resumo).toMatchObject({ dt: '2026-11-29', ontem: { dt: '2026-11-28' } })
    // o detalhe: contratos do menor número para o maior, e o que não veio entra vazio
    const d = pacote.detalhes['501']!
    expect(d.contratos.map((c) => c.contratoItemId)).toEqual([1101, 1102])
    expect(d.transferencia).toMatchObject({ id: 20, destinoId: 9, origemId: null })
    expect(d.linhas[0]).toMatchObject({ sigaMveId: 8, termino: 1290, medicaoGerada: false })
    expect([d.transferenciasRecentes, d.periodos, d.avisos]).toEqual([[], [], []])

    // servidor que ainda não manda os detalhes (pacote antigo): só as listas, com a sessão única nos dois módulos
    fetchFalso.mockResolvedValue(
      resposta(200, { ok: true, modo: 'ligada', dt: '2026-11-29', sessao: corpo.sessao, mves: [mveBruta] }),
    )
    const antigo = (await sigaCampoEndpoints.parteDiariaPacote('o')).pacote
    expect(antigo.base.versao).toBe(1)
    expect(antigo.base.sessoes.MVE).toMatchObject({ usuarioId: 9, permissoes: { inserirMve: false } })
    expect(antigo.detalhes).toEqual({})
    fetchFalso.mockResolvedValue(resposta(200, { ok: true }))
    expect((await sigaCampoEndpoints.parteDiariaPacote('o')).pacote).toMatchObject({
      base: { modo: 'desligada', obras: [] },
      mves: [],
      resumo: null,
    })
  })

  it('contexto sem o tipo do equipamento não vale: erro de servidor, que as telas tratam como falha passageira', async () => {
    fetchFalso.mockResolvedValue(resposta(200, { ok: true, modo: 'ligada', dt: '2026-11-29' }))
    expect((await erroDe(sigaCampoEndpoints.parteDiariaContexto('o', 501))).status).toBe(502)
  })

  it('recusa do servidor vira ApiError com o status, o código, a linha e o campo', async () => {
    fetchFalso.mockResolvedValue(
      resposta(403, {
        error: { code: 'USUARIO_SEM_VINCULO', message: 'Ligue o usuário ao SIGA.', details: {} },
      }),
    )
    const semVinculo = await erroDe(sigaCampoEndpoints.parteDiariaPacote('o'))
    expect(semVinculo).toBeInstanceOf(ApiError)
    expect([semVinculo.status, semVinculo.code, semVinculo.message]).toEqual([
      403,
      'USUARIO_SEM_VINCULO',
      'Ligue o usuário ao SIGA.',
    ])

    fetchFalso.mockResolvedValue(
      resposta(422, {
        error: {
          code: 'HORA_INVALIDA',
          message: 'Linha 2: Hora final inválida no dia 29',
          linhaId: 'l2',
          campo: 'hFim',
          details: { linhaId: 'l2', campo: 'hFim' },
        },
      }),
    )
    const invalida = await erroDe(sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve))
    expect([invalida.status, invalida.code]).toEqual([422, 'HORA_INVALIDA'])
    expect(invalida.details).toMatchObject({ linhaId: 'l2', campo: 'hFim' })
  })

  it('o lançamento só vale como gravado com ok: true; em simulação a resposta diz', async () => {
    fetchFalso.mockResolvedValue(resposta(200, { ok: false }))
    expect((await erroDe(sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve))).status).toBe(
      502,
    )
    expect((await erroDe(sigaCampoEndpoints.parteDiariaEnviarEpp('o', lancamentoEpp))).status).toBe(
      502,
    )
    fetchFalso.mockResolvedValue(resposta(200, { qualquer: 'coisa' }))
    expect((await erroDe(sigaCampoEndpoints.parteDiariaEnviarEpp('o', lancamentoEpp))).status).toBe(
      502,
    )
    fetchFalso.mockResolvedValue(resposta(200, { ok: true, simulado: true, sigaMveIds: [] }))
    expect(await sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve)).toMatchObject({
      simulado: true,
    })
    fetchFalso.mockResolvedValue(resposta(200, { ok: true, sigaEppId: 44, valor: 1000 }))
    expect(await sigaCampoEndpoints.parteDiariaEnviarEpp('o', lancamentoEpp)).toMatchObject({
      sigaEppId: 44,
      valor: 1000,
    })
  })

  it('sem resposta (rede caiu) é offline, nunca recusa', async () => {
    fetchFalso.mockRejectedValue(new TypeError('Failed to fetch'))
    expect((await erroDe(sigaCampoEndpoints.parteDiariaPacote('o'))).status).toBe(0)
    expect((await erroDe(sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve))).status).toBe(
      0,
    )
  })
})
