import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  analisarServico,
  ponte,
  prepararDaObra,
  rendimentoPorDono,
  sinaisDaObra
} from './analise-servico'
import { casos, sorteio } from './analise-servico/casos'

function ler(obj: unknown, caminho: string): unknown {
  return caminho
    .split('.')
    .reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), obj)
}

// Os mesmos casos do app de campo (src/features/painel/analise.test.ts), que também confere a curva e a leitura.
describe('análise do serviço: casos de referência', () => {
  for (const c of casos()) {
    it(c.nome, () => {
      const a = analisarServico(c.series, c.servico, c.periodo)
      expect(a).not.toBeNull()
      const p = prepararDaObra(c.series, c.servico)
      const rendimento =
        p && c.linhas ? rendimentoPorDono(p, c.periodo, c.linhas, c.por ?? 'equipe') : null
      const tudo = { ...a, rendimento }
      for (const [caminho, esperado] of Object.entries(c.espera)) {
        const obtido = ler(tudo, caminho)
        if (typeof esperado === 'number') expect(obtido, caminho).toBeCloseTo(esperado, 2)
        else expect(obtido, caminho).toBe(esperado)
      }
    })
  }
})

describe('a ponte e o rendimento por equipe sempre fecham', () => {
  it('em 400 séries sorteadas', () => {
    for (let i = 1; i <= 400; i++) {
      const s = sorteio(i * 7919)
      const p = prepararDaObra(s.series, 's1')
      expect(p).not.toBeNull()
      if (!p) continue
      const pt = ponte(p, s.periodo)
      expect(Math.abs(pt.residuo), `semente ${i}`).toBeLessThan(
        Math.max(1, pt.valores.plano, pt.valores.real) * 1e-9
      )
      for (const por of ['equipe', 'encarregado'] as const) {
        expect(rendimentoPorDono(p, s.periodo, s.linhas, por).fecha, `semente ${i} ${por}`).toBe(
          true
        )
      }
      expect(sinaisDaObra(s.series, s.periodo)).toHaveLength(1)
    }
  })
})

// A análise existe aqui e no app de campo (src/features/painel/analise), iguais byte a byte: o app calcula no
// aparelho, sem internet, a mesma conta que o web e o MCP mostram.
describe('cópia idêntica no app de campo', () => {
  it('os arquivos da análise são iguais nos dois projetos', () => {
    const web = new URL('./analise-servico/', import.meta.url)
    const app = new URL('../../../../../campo/src/features/painel/analise/', import.meta.url)
    const lista = (u: URL): string[] => readdirSync(fileURLToPath(u)).sort()
    const conteudo = (u: URL, f: string): string =>
      readFileSync(fileURLToPath(new URL(f, u)), 'utf8').replace(/\r\n/g, '\n')
    expect(lista(web)).toEqual(lista(app))
    for (const f of lista(web)) expect(conteudo(web, f), f).toBe(conteudo(app, f))
  })
})
