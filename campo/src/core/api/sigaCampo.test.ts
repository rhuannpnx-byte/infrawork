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
import type { FichaCarreteiroSigaDto } from '@/features/carreteiroSiga/tipos'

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

describe('função siga-campo', () => {
  it('toda chamada é um POST com a ação, a obra do InfraWork e a sessão do usuário', async () => {
    fetchFalso.mockResolvedValue(
      resposta(200, { ok: true, chefe: { id: 2, nome: 'Chefe' }, bloqueios: [], avisos: [] }),
    )
    const r = await sigaCampoEndpoints.carreteiroPrecheck('obra-uuid', 77, 501, '2026-11-29')
    expect(r).toMatchObject({ ok: true, chefe: { id: 2, nome: 'Chefe' }, bloqueios: [] })
    const [url, init] = fetchFalso.mock.calls[0]!
    expect(url).toBe('https://projeto.supabase.co/functions/v1/siga-campo')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      apikey: 'chave-anonima',
      Authorization: 'Bearer token-da-sessao',
    })
    expect(JSON.parse(init.body)).toEqual({
      acao: 'carreteiro_precheck',
      obra_id: 'obra-uuid',
      obra_siga_id: 77,
      mve_id: 501,
      dt: '2026-11-29',
    })
  })

  it('cada ação do Carreteiro manda os campos que o servidor espera', async () => {
    fetchFalso.mockResolvedValue(resposta(200, { ok: true }))
    await sigaCampoEndpoints.carreteiroPacote('o')
    await sigaCampoEndpoints.carreteiroPacote('o', '2026-11-29')
    await sigaCampoEndpoints.carreteiroPrecheck('o', 77, 501, '2026-11-29')
    const ficha = { id: 'f', viagens: [] } as unknown as FichaCarreteiroSigaDto
    await sigaCampoEndpoints.carreteiroEnviar('o', ficha)
    expect(fetchFalso.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { acao: 'carreteiro_pacote', obra_id: 'o' },
      { acao: 'carreteiro_pacote', obra_id: 'o', dt: '2026-11-29' },
      {
        acao: 'carreteiro_precheck',
        obra_id: 'o',
        obra_siga_id: 77,
        mve_id: 501,
        dt: '2026-11-29',
      },
      { acao: 'carreteiro_enviar', obra_id: 'o', ficha: { id: 'f', viagens: [] } },
    ])
  })

  it('pacote e conferência: lista que não veio entra vazia, e o pacote diz quanto pesa', async () => {
    const corpo = { ok: true, projeto_id: 12, modo: 'simulacao', dt: '2026-11-29' }
    fetchFalso.mockResolvedValue(resposta(200, corpo))
    const { pacote, bytes } = await sigaCampoEndpoints.carreteiroPacote('o')
    expect(bytes).toBe(JSON.stringify(corpo).length)
    expect(pacote.base).toMatchObject({
      projeto_id: 12,
      modo: 'simulacao',
      dt: '2026-11-29',
      semAcesso: null,
      obras: [],
      locais_carga: [],
      destinos_rodoviario: [],
      destinos_urbana: [],
      porObra: {},
    })
    expect([pacote.caminhoes, pacote.equipamentos]).toEqual([[], []])
    fetchFalso.mockResolvedValue(
      resposta(200, { ok: false, bloqueios: [{ code: 'MEDICAO_GERADA', message: 'm' }] }),
    )
    expect(await sigaCampoEndpoints.carreteiroPrecheck('o', 77, 501, '2026-11-29')).toEqual({
      ok: false,
      proprio: false,
      chefe: null,
      transferenciaId: null,
      bloqueios: [{ code: 'MEDICAO_GERADA', message: 'm' }],
      avisos: [],
    })
  })

  it('frota própria: a ficha aceita e guardada volta como veio, e a consulta das guardadas manda os ids do aparelho', async () => {
    const ficha = { id: 'f', viagens: [] } as unknown as FichaCarreteiroSigaDto
    const guardada = {
      ok: true,
      proprio: true,
      aguardandoParteDiaria: true,
      motivo: 'A parte diária deste caminhão em 29/11/2026 ainda não foi lançada.',
      viagensInseridas: 0,
    }
    fetchFalso.mockResolvedValue(resposta(200, guardada))
    expect(await sigaCampoEndpoints.carreteiroEnviar('o', ficha)).toEqual(guardada)

    fetchFalso.mockResolvedValue(
      resposta(200, {
        ok: true,
        modo: 'ligada',
        pendentes: [{ id: 'a', motivo: 'm' }],
        gravadas: [{ id: 'b', resposta: { ok: true, numeroFicha: '00003' } }],
        reprocessadas: { anexadas: 1, aguardando: 1, recusadas: 0, erros: 0 },
      }),
    )
    // lista que não veio entra vazia
    expect(await sigaCampoEndpoints.carreteiroPendentes('o', ['a', 'b'])).toEqual({
      pendentes: [{ id: 'a', motivo: 'm' }],
      recusadas: [],
      gravadas: [{ id: 'b', resposta: { ok: true, numeroFicha: '00003' } }],
    })
    expect(JSON.parse(fetchFalso.mock.calls[1]![1].body)).toEqual({
      acao: 'carreteiro_pendentes',
      obra_id: 'o',
      ids: ['a', 'b'],
    })
  })

  it('recusa do servidor vira ApiError com o status, o código e a viagem apontada', async () => {
    fetchFalso.mockResolvedValue(
      resposta(403, {
        error: { code: 'USUARIO_SEM_VINCULO', message: 'O seu usuário precisa estar ligado ao usuário do SIGA.' },
      }),
    )
    const semVinculo = await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))
    expect(semVinculo).toBeInstanceOf(ApiError)
    expect([semVinculo.status, semVinculo.code]).toEqual([403, 'USUARIO_SEM_VINCULO'])
    expect(semVinculo.message).toContain('ligado ao usuário do SIGA')

    fetchFalso.mockResolvedValue(
      resposta(422, {
        error: { code: 'VIAGEM_INVALIDA', message: 'Viagem 1: x', viagemId: 'v1', campo: 'volume' },
      }),
    )
    const ficha = { id: 'f', viagens: [] } as unknown as FichaCarreteiroSigaDto
    const invalida = await erroDe(sigaCampoEndpoints.carreteiroEnviar('o', ficha))
    expect(invalida.details).toMatchObject({ viagemId: 'v1', campo: 'volume' })
  })

  it('sem resposta (rede caiu) é offline, nunca recusa', async () => {
    fetchFalso.mockRejectedValue(new TypeError('Failed to fetch'))
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(0)
    fetchFalso.mockRejectedValue(new Error('erro estranho do navegador'))
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(0)
  })

  it('sem sessão: 401 (pede login) e nem chama o servidor; sessão sem rede para renovar: offline', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(401)
    getSession.mockResolvedValue({
      data: { session: null },
      error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
    })
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(0)
    // refresh token recusado pelo Auth (400): é sessão vencida, não recusa da ficha
    getSession.mockResolvedValue({
      data: { session: null },
      error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' },
    })
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(401)
    expect(fetchFalso).not.toHaveBeenCalled()
  })

  it('2xx sem a resposta da função (sem `ok`) não vale: vira erro de servidor, que é tentado de novo', async () => {
    const ficha = { id: 'f', viagens: [] } as unknown as FichaCarreteiroSigaDto
    // corpo que não é JSON (uma página de erro de um proxy, por exemplo)
    fetchFalso.mockResolvedValue(resposta(200, undefined))
    expect((await erroDe(sigaCampoEndpoints.carreteiroEnviar('o', ficha))).status).toBe(502)
    expect((await erroDe(sigaCampoEndpoints.carreteiroPacote('o'))).status).toBe(502)
    fetchFalso.mockResolvedValue(resposta(200, { qualquer: 'coisa' }))
    expect((await erroDe(sigaCampoEndpoints.carreteiroEnviar('o', ficha))).status).toBe(502)
  })

  it('a ficha só vale como gravada com ok: true', async () => {
    const ficha = { id: 'f', viagens: [] } as unknown as FichaCarreteiroSigaDto
    fetchFalso.mockResolvedValue(resposta(200, { ok: false }))
    expect((await erroDe(sigaCampoEndpoints.carreteiroEnviar('o', ficha))).status).toBe(502)
    fetchFalso.mockResolvedValue(resposta(200, { ok: true, numeroFicha: '00007', simulado: true }))
    expect(await sigaCampoEndpoints.carreteiroEnviar('o', ficha)).toMatchObject({
      numeroFicha: '00007',
      simulado: true,
    })
  })
})
