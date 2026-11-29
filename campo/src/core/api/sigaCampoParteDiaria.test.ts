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

const resposta = (status: number, corpo: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (corpo === undefined) throw new Error('sem JSON')
      return corpo
    },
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
    await sigaCampoEndpoints.parteDiariaMves('o', '2026-11-29')
    await sigaCampoEndpoints.parteDiariaMves('o')
    await sigaCampoEndpoints.parteDiariaContexto('o', 501, '2026-11-28')
    await sigaCampoEndpoints.parteDiariaObras('o')
    await sigaCampoEndpoints.parteDiariaObras('o', 501)
    await sigaCampoEndpoints.parteDiariaServicos('o', 501, 77)
    await sigaCampoEndpoints.parteDiariaEquipes('o', 77)
    await sigaCampoEndpoints.parteDiariaPacote('o', '2026-11-29')
    await sigaCampoEndpoints.parteDiariaEnviarMve('o', lancamentoMve)
    await sigaCampoEndpoints.parteDiariaEnviarEpp('o', lancamentoEpp)
    expect(fetchFalso.mock.calls.map((c) => JSON.parse(c[1].body))).toEqual([
      { acao: 'parte_diaria_mves', obra_id: 'o', dt: '2026-11-29' },
      { acao: 'parte_diaria_mves', obra_id: 'o' },
      { acao: 'parte_diaria_contexto', obra_id: 'o', mve_id: 501, dt: '2026-11-28' },
      { acao: 'parte_diaria_obras', obra_id: 'o' },
      { acao: 'parte_diaria_obras', obra_id: 'o', mve_id: 501 },
      { acao: 'parte_diaria_servicos', obra_id: 'o', mve_id: 501, obra_siga_id: 77 },
      { acao: 'parte_diaria_equipes', obra_id: 'o', obra_siga_id: 77 },
      { acao: 'parte_diaria_pacote', obra_id: 'o', dt: '2026-11-29' },
      { acao: 'parte_diaria_enviar_mve', obra_id: 'o', lancamento: { id: 'l', linhas: [] } },
      { acao: 'parte_diaria_enviar_epp', obra_id: 'o', lancamento: { id: 'p' } },
    ])
    // tudo pela mesma função, com a sessão do usuário
    const [url, init] = fetchFalso.mock.calls[0]!
    expect(url).toBe('https://projeto.supabase.co/functions/v1/siga-campo')
    expect(init.headers.Authorization).toBe('Bearer token-da-sessao')
  })

  it('equipamentos do mês: o modo do módulo, a sessão e os itens; lista que não veio entra vazia', async () => {
    fetchFalso.mockResolvedValue(
      resposta(200, {
        ok: true,
        modo: 'simulacao',
        hoje: '2026-11-29',
        dt: '2026-11-29',
        mes: '2026-11',
        sessao: { usuarioId: 9, perfil: 'CE', admin: false, chefeSessaoId: 9, permissoes: {} },
        items: [mveBruta, { ...mveBruta, id: 601, tipo: 'E', mveTp: 'E' }, { prefixo: 'sem id' }],
      }),
    )
    expect(await sigaCampoEndpoints.parteDiariaMves('o')).toEqual({
      modo: 'simulacao',
      hoje: '2026-11-29',
      dt: '2026-11-29',
      mes: '2026-11',
      sessao: { usuarioId: 9, perfil: 'CE', admin: false, chefeSessaoId: 9 },
      items: [
        {
          id: 501,
          prefixo: 'EH-501',
          marca: 'Cat',
          modelo: '320',
          subgrupo: 'Escavadeira',
          tipo: 'M',
          mveTp: 'M',
          medicaoGerada: false,
          qtdMovimentacao: 3,
        },
        expect.objectContaining({ id: 601, tipo: 'E' }),
      ],
    })
    fetchFalso.mockResolvedValue(resposta(200, { ok: true }))
    expect(await sigaCampoEndpoints.parteDiariaMves('o')).toMatchObject({
      modo: 'desligada',
      items: [],
    })
  })

  it('listas de obras, serviços e equipes vêm em { items }', async () => {
    fetchFalso.mockResolvedValue(
      resposta(200, {
        ok: true,
        items: [{ id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: true }],
      }),
    )
    expect(await sigaCampoEndpoints.parteDiariaObras('o')).toEqual([
      { id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: true },
    ])
    fetchFalso.mockResolvedValue(
      resposta(200, {
        ok: true,
        items: [
          {
            id: 901,
            nome: 'Escavação',
            isento: false,
            grupoId: 1,
            grupoNome: 'Produção',
            inativo: false,
            coringa: false,
            tp: null,
          },
        ],
      }),
    )
    expect(await sigaCampoEndpoints.parteDiariaServicos('o', 501, 77)).toEqual([
      {
        id: 901,
        nome: 'Escavação',
        isento: false,
        grupoId: 1,
        grupoNome: 'Produção',
        inativo: false,
      },
    ])
    fetchFalso.mockResolvedValue(
      resposta(200, { ok: true, items: [{ id: 31, nome: 'Terraplenagem', encarregadoId: 4 }] }),
    )
    expect(await sigaCampoEndpoints.parteDiariaEquipes('o', 77)).toEqual([
      { id: 31, nome: 'Terraplenagem', encarregadoId: 4, encarregadoNome: null },
    ])
    fetchFalso.mockResolvedValue(resposta(200, { ok: true }))
    expect(await sigaCampoEndpoints.parteDiariaEquipes('o', 77)).toEqual([])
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
    const semVinculo = await erroDe(sigaCampoEndpoints.parteDiariaMves('o'))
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
