import { describe, expect, it, vi } from 'vitest'

/**
 * A ordem do ciclo de envio: a produção primeiro, depois as fotos (e as fichas e os módulos do SIGA, juntos) e os
 * atendimentos de demanda por último. Cada fila é um "servidor" que só termina quando o teste manda: a de demandas
 * não pode começar antes de a de fotos terminar.
 */
const { ordem, fila } = vi.hoisted(() => {
  const ordem = { eventos: [] as string[], soltarFotos: () => {} }
  const fila = (nome: string, resposta: object) =>
    vi.fn(async () => {
      ordem.eventos.push(`${nome}:início`)
      await Promise.resolve()
      ordem.eventos.push(`${nome}:fim`)
      return resposta
    })
  return { ordem, fila }
})

vi.mock('./producaoSync', () => ({ pushProducaoOutbox: fila('produção', { accepted: 1, rejected: 0 }) }))
vi.mock('./fichaSync', () => ({ pushFichaOutbox: fila('fichas', { accepted: 0, rejected: 0 }) }))
vi.mock('./fotoSync', () => ({
  pushFotoOutbox: vi.fn(async () => {
    ordem.eventos.push('fotos:início')
    // a foto demora: o atendimento espera
    await new Promise<void>((ok) => (ordem.soltarFotos = ok))
    ordem.eventos.push('fotos:fim')
    return { accepted: 2, failed: 0 }
  }),
}))
vi.mock('./carreteiroSigaSync', () => ({ pushCarreteiroSigaOutbox: fila('carreteiro', { accepted: 0, rejected: 0 }) }))
vi.mock('./parteDiariaSigaSync', () => ({ pushParteDiariaSigaOutbox: fila('parte diária', { accepted: 0, rejected: 0 }) }))
vi.mock('./demandaSync', () => ({
  pushDemandaOutbox: fila('demandas', { accepted: 2, rejected: 0, obras: ['o1'] }),
}))
vi.mock('./trechoConcluidoSync', () => ({
  pushTrechoConcluidoOutbox: fila('trechos', { accepted: 1, rejected: 0, obras: ['o1'] }),
}))
vi.mock('./jornadaSync', () => ({
  pushJornadaOutbox: fila('jornadas', { accepted: 1, rejected: 0, obras: ['o1'] }),
  sincronizarJornada: vi.fn(),
  sincronizarJornadaDaObraAtual: vi.fn(),
}))
vi.mock('./execucaoSync', () => ({
  pushExecucaoOutbox: fila('tarefas em andamento', { accepted: 1, rejected: 0, obras: ['o1'] }),
  sincronizarExecucoes: vi.fn(),
  sincronizarExecucoesDaObraAtual: vi.fn(),
}))
vi.mock('./demandaListaSync', () => ({
  sincronizarDemandas: vi.fn(),
  sincronizarDemandasDaObraAtual: vi.fn(),
}))
vi.mock('./programacaoSync', () => ({
  sincronizarProgramacao: vi.fn(),
  sincronizarProgramacaoDaObraAtual: vi.fn(),
}))
vi.mock('./catalogSync', () => ({ refreshAllCatalogs: vi.fn() }))
vi.mock('./painelSync', () => ({ refreshPainelDaObraAtual: vi.fn() }))
vi.mock('@/core/offline/pacotesSync', () => ({ sincronizarPacotes: vi.fn() }))
vi.mock('@/core/network/onlineProbe', () => ({ isBackendReachable: vi.fn() }))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: {} }))

import { enviarFilas } from './foregroundSync'

describe('ciclo de envio', () => {
  it('produção → fotos (com fichas e SIGA) → demandas, trechos concluídos e aberturas de jornada', async () => {
    const ciclo = enviarFilas()
    // deixa a produção terminar e as outras começarem
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(ordem.eventos).not.toContain('demandas:início')
    expect(ordem.eventos).not.toContain('trechos:início')
    expect(ordem.eventos.indexOf('produção:fim')).toBeLessThan(
      ordem.eventos.indexOf('fotos:início'),
    )
    ordem.soltarFotos()
    const r = await ciclo
    const e = ordem.eventos
    expect(e.indexOf('fotos:fim')).toBeLessThan(e.indexOf('demandas:início'))
    expect(e.indexOf('fichas:fim')).toBeLessThan(e.indexOf('demandas:início'))
    expect(e.indexOf('fotos:fim')).toBeLessThan(e.indexOf('trechos:início'))
    expect(e.indexOf('produção:fim')).toBeLessThan(e.indexOf('trechos:início'))
    // a jornada vai com as últimas: a selfie dela sobe antes, com as fotos
    expect(e.indexOf('fotos:fim')).toBeLessThan(e.indexOf('jornadas:início'))
    // o tempo das tarefas vai por último: o lançamento e a foto que ele cita já subiram
    expect(e.slice(-5, -2).sort()).toEqual(['demandas:fim', 'jornadas:fim', 'trechos:fim'])
    expect(e.slice(-2)).toEqual(['tarefas em andamento:início', 'tarefas em andamento:fim'])
    expect(r.execucoes).toMatchObject({ accepted: 1, obras: ['o1'] })
    expect(r.demandas).toMatchObject({ accepted: 2, obras: ['o1'] })
    expect(r.trechos).toMatchObject({ accepted: 1, obras: ['o1'] })
    expect(r.jornadas).toMatchObject({ accepted: 1, obras: ['o1'] })
  })
})
