// Regras do Carreteiro de frota própria portadas do Monito Mobile (backend/src/carreteiro/proprio.ts). O Monito não
// tem teste de unidade para esse arquivo; estes cobrem a lógica pura do porte: o número da ficha digitado, a escolha
// da linha do dia que recebe a ficha e a validade da espera. O que toca o SIGA é provado contra a cópia local
// (scripts/siga-local/frota-propria-teste.mjs).
import { describe, expect, it } from 'vitest'
import {
  VALIDADE_DIAS,
  escolherLinha,
  esperaExpirada,
  numeroFichaValido
} from '../../../supabase/functions/_shared/monito/carreteiro-proprio'
import type { LinhaDoDiaParaFicha } from '../../../supabase/functions/_shared/monito/siga-db'

const DIA = '2026-11-29'
const fichaR = { obraId: 1, tipo: 'R' as const, dtMovimentacao: DIA }

/** Linha do dia de um caminhão próprio, na obra rodoviária 1 do projeto 174, com serviço produtivo e sem viagens. */
function linha(p: Partial<LinhaDoDiaParaFicha> = {}): LinhaDoDiaParaFicha {
  return {
    sigaMveId: 10,
    obraId: 1,
    obraCodigo: '6.508',
    projetoId: 174,
    obraTpProjetoId: 2,
    servicoGrupoId: 1,
    ficha: null,
    fichaConcreto: null,
    medicaoGerada: false,
    qtdViagens: 0,
    ...p
  }
}
const motivoDe = (r: ReturnType<typeof escolherLinha>): string | null =>
  'motivo' in r ? r.motivo : null
const linhaDe = (r: ReturnType<typeof escolherLinha>): number | null =>
  'linha' in r ? r.linha.sigaMveId : null

describe('número da ficha digitado (mve_ficha)', () => {
  it('só dígitos, de 1 a 10, sem os espaços das pontas', () => {
    expect(numeroFichaValido('00077')).toBe('00077')
    expect(numeroFichaValido('  123 ')).toBe('123')
    expect(numeroFichaValido('1234567890')).toBe('1234567890')
  })

  it('vazio, com letra ou comprido demais não vale: o servidor numera ao anexar', () => {
    for (const ruim of [null, undefined, '', '   ', 'A12', '12-3', '12345678901'])
      expect(numeroFichaValido(ruim)).toBeNull()
  })
})

describe('linha do dia que recebe a ficha', () => {
  it('sem parte diária no dia: espera, e o motivo diz o dia', () => {
    expect(motivoDe(escolherLinha([], fichaR, null))).toBe(
      'A parte diária deste caminhão em 29/11/2026 ainda não foi lançada.'
    )
  })

  it('linha produtiva, livre e da obra da ficha: é ela', () => {
    expect(linhaDe(escolherLinha([linha()], fichaR, null))).toBe(10)
  })

  it('parte diária lançada em outra obra: espera uma linha na obra da ficha, e o motivo cita onde foi lançada', () => {
    const r = escolherLinha(
      [linha({ obraId: 2, obraCodigo: '6.508-U', obraTpProjetoId: 1 })],
      fichaR,
      null
    )
    expect(motivoDe(r)).toBe(
      'A parte diária do dia foi lançada em outra obra (6.508-U). As viagens entram quando houver linha na obra desta ficha.'
    )
    // obra sem código aparece pelo número
    const semCodigo = escolherLinha([linha({ obraId: 7, obraCodigo: null })], fichaR, null)
    expect(motivoDe(semCodigo)).toContain('(obra 7)')
  })

  it('o tipo da obra da linha tem de ser o da ficha (1 = urbana; outro = rodoviária; sem tipo não recebe viagem)', () => {
    const urbana = { obraId: 1, tipo: 'U' as const, dtMovimentacao: DIA }
    expect(linhaDe(escolherLinha([linha({ obraTpProjetoId: 1 })], urbana, null))).toBe(10)
    expect(linhaDe(escolherLinha([linha({ obraTpProjetoId: 3 })], fichaR, null))).toBe(10)
    expect(motivoDe(escolherLinha([linha({ obraTpProjetoId: 1 })], fichaR, null))).toContain(
      'lançada em outra obra'
    )
    expect(motivoDe(escolherLinha([linha({ obraTpProjetoId: null })], fichaR, null))).toContain(
      'lançada em outra obra'
    )
  })

  it('dia parado (improdutividade ou manutenção) não recebe viagem: espera uma fração produtiva', () => {
    for (const grupo of [3, 4])
      expect(motivoDe(escolherLinha([linha({ servicoGrupoId: grupo })], fichaR, null))).toBe(
        'A linha do dia está como improdutividade/manutenção, que não aceita viagens. Falta uma linha (fração) produtiva.'
      )
    // serviço sem grupo conta como produtivo; a fração produtiva do dia parado recebe a ficha
    expect(linhaDe(escolherLinha([linha({ servicoGrupoId: null })], fichaR, null))).toBe(10)
    expect(
      linhaDe(
        escolherLinha(
          [linha({ servicoGrupoId: 3 }), linha({ sigaMveId: 11, servicoGrupoId: 1 })],
          fichaR,
          null
        )
      )
    ).toBe(11)
  })

  it('linha que já tem viagens não recebe outra ficha: espera uma fração', () => {
    expect(motivoDe(escolherLinha([linha({ qtdViagens: 2 })], fichaR, null))).toBe(
      'As linhas do dia já têm outra ficha de viagens. Falta uma fração para esta ficha.'
    )
    expect(
      linhaDe(escolherLinha([linha({ qtdViagens: 2 }), linha({ sigaMveId: 11 })], fichaR, null))
    ).toBe(11)
  })

  it('várias linhas livres: entra na primeira (a mais antiga do dia)', () => {
    expect(
      linhaDe(
        escolherLinha([linha(), linha({ sigaMveId: 11 }), linha({ sigaMveId: 12 })], fichaR, null)
      )
    ).toBe(10)
  })

  it('sem número digitado, a linha que já traz um número (posto no SIGA web) serve', () => {
    expect(linhaDe(escolherLinha([linha({ ficha: '00900' })], fichaR, null))).toBe(10)
  })

  it('com número digitado (app antigo), só serve a linha sem número ou com o mesmo número', () => {
    expect(linhaDe(escolherLinha([linha({ ficha: null })], fichaR, '00077'))).toBe(10)
    expect(linhaDe(escolherLinha([linha({ ficha: '  ' })], fichaR, '00077'))).toBe(10)
    expect(linhaDe(escolherLinha([linha({ ficha: ' 00077 ' })], fichaR, '00077'))).toBe(10)
    expect(motivoDe(escolherLinha([linha({ ficha: '00078' })], fichaR, '00077'))).toContain(
      'já têm outra ficha'
    )
  })

  it('medição do mês gerada na única linha livre: não espera, é recusa', () => {
    expect(escolherLinha([linha({ medicaoGerada: true })], fichaR, null)).toEqual({ gerada: true })
    // havendo uma linha livre e aberta, é ela
    expect(
      linhaDe(
        escolherLinha([linha({ medicaoGerada: true }), linha({ sigaMveId: 11 })], fichaR, null)
      )
    ).toBe(11)
  })
})

describe('validade da espera', () => {
  const recebida = '2026-09-01T12:00:00.000Z'
  const dias = (n: number): number => Date.parse(recebida) + n * 86_400_000

  it(`a ficha guardada vale ${VALIDADE_DIAS} dias; passou disso, expira`, () => {
    expect(VALIDADE_DIAS).toBe(60)
    expect(esperaExpirada(recebida, dias(0))).toBe(false)
    expect(esperaExpirada(recebida, dias(60))).toBe(false)
    expect(esperaExpirada(recebida, dias(60) + 1)).toBe(true)
    expect(esperaExpirada(recebida, dias(61))).toBe(true)
  })
})
