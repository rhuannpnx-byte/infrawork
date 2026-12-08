import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  analisarServico,
  curva,
  leituraPrazo,
  ponte,
  prepararDaObra,
  rendimentoPorDono,
  ritmoPorSemana,
  sinaisDaObra,
  tomRazao,
} from './analise'
import { casos, sorteio } from './analise/casos'

function ler(obj: unknown, caminho: string): unknown {
  return caminho
    .split('.')
    .reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), obj)
}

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
      const base = Math.max(1, pt.valores.plano, pt.valores.real)
      expect(Math.abs(pt.residuo), `semente ${i}`).toBeLessThan(base * 1e-9)
      if (!pt.semMeta) {
        const v = pt.valores
        expect(v.meta_das_equipes + v.rendimento, `semente ${i}`).toBeCloseTo(v.real, 6)
      }
      for (const por of ['equipe', 'encarregado'] as const) {
        const r = rendimentoPorDono(p, s.periodo, s.linhas, por)
        expect(r.fecha, `semente ${i} ${por}: ${r.diferenca}`).toBe(true)
      }
      const a = analisarServico(s.series, 's1', s.periodo)
      expect(a?.ritmo.every((d) => d.d >= a.periodo.de && d.d <= a.periodo.ate)).toBe(true)
    }
  })
})

describe('curva, semanas, lista e leitura', () => {
  const r = casos()[0]
  it('a projeção termina no total, no fim projetado', () => {
    const p = prepararDaObra(r.series, 's1')
    expect(p).not.toBeNull()
    if (!p) return
    const c = curva(p)
    const ultimo = c.projecao[c.projecao.length - 1]
    expect(ultimo.d).toBe('2027-04-07')
    expect(ultimo.acumulado).toBeCloseTo(130000, 6)
    expect(c.projecao[0]).toEqual({ d: '2026-12-07', acumulado: 43875 })
    expect(c.real[c.real.length - 1].acumulado).toBe(43875)
    expect(c.plano[c.plano.length - 1].acumulado).toBe(130000)
  })

  it('agrupa o ritmo por semana sem perder quantidade', () => {
    const a = analisarServico(r.series, 's1', r.periodo)
    expect(a).not.toBeNull()
    if (!a) return
    const semanas = ritmoPorSemana(a.ritmo)
    expect(semanas.every((s) => new Date(`${s.d}T00:00:00Z`).getUTCDay() === 1)).toBe(true)
    expect(semanas.reduce((s, x) => s + x.real, 0)).toBe(a.pares.periodo.real)
    expect(semanas.reduce((s, x) => s + x.plano, 0)).toBe(a.pares.periodo.previsto)
  })

  it('a lista põe o parado antes do atrasado e o concluído no fim', () => {
    const base = casos()
    const obra = {
      ...base[0].series,
      hoje: '2026-12-01',
      servicos: {
        concluido: base[2].series.servicos.s1,
        parado: base[11].series.servicos.s1,
        atrasado: base[6].series.servicos.s1,
      },
    }
    const ids = sinaisDaObra(obra, { de: '2026-11-01', ate: '2026-12-01' }).map((s) => s.id)
    expect(ids[0]).toBe('parado')
    expect(ids[ids.length - 1]).toBe('concluido')
  })

  it('a perda principal é a maior das três', () => {
    const lista = sinaisDaObra(r.series, r.periodo)
    expect(lista[0].perda).toMatchObject({ diaParado: 8000, equipe: 2000, principal: 'dia_parado' })
    expect(lista[0].perda.rendimento).toBeCloseTo(3610, 6)
  })

  it('leitura do prazo e tons', () => {
    const a = analisarServico(r.series, 's1', r.periodo)
    expect(a && leituraPrazo(a.atraso)).toEqual({ texto: '+82 d', tom: 'bad' })
    expect(tomRazao(0.96, 'previsto')).toBe('ok')
    expect(tomRazao(0.8, 'previsto')).toBe('warn')
    expect(tomRazao(1.4, 'meta')).toBe('bad')
    expect(tomRazao(null, 'meta')).toBe('muted')
  })
})

// A análise existe no web (src/features/acompanhamento/lib/analise-servico) e aqui, iguais byte a byte. O CI do app
// faz checkout do repositório inteiro, então esta conferência roda nos dois lados.
const PASTA_WEB = new URL(
  '../../../../web/src/features/acompanhamento/lib/analise-servico/',
  import.meta.url,
)
const PASTA_APP = new URL('./analise/', import.meta.url)

describe.skipIf(!existsSync(fileURLToPath(PASTA_WEB)))('cópia idêntica no web', () => {
  it('os arquivos da análise são iguais nos dois projetos', () => {
    const lista = (u: URL): string[] => readdirSync(fileURLToPath(u)).sort()
    const conteudo = (u: URL, f: string): string =>
      readFileSync(fileURLToPath(new URL(f, u)), 'utf8').replace(/\r\n/g, '\n')
    expect(lista(PASTA_APP)).toEqual(lista(PASTA_WEB))
    for (const f of lista(PASTA_APP)) expect(conteudo(PASTA_APP, f), f).toBe(conteudo(PASTA_WEB, f))
  })
})
