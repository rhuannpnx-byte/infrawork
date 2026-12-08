import type { PainelProducaoDto } from '@/types/dtos'
import { ritmoPorSemana, type AnaliseServico, type Curva, type LinhaDetalhe } from '../analise'
import type { BlocoRitmo, ColunaRitmo, PontoCurvaServico } from './pecas'

/** Preparação dos dados das peças do painel do serviço (funções puras, testadas em dados.test.ts). */

/** Quem produziu: por equipe (`e`) ou por encarregado (`n`), como no retrato. */
export type Por = 'e' | 'n'

/** A produção de um serviço por dia, equipe e encarregado, no formato do módulo de análise. */
export function linhasDoServico(prod: PainelProducaoDto | null, servico: string): LinhaDetalhe[] {
  if (!prod) return []
  return prod.dias
    .filter((l) => l.s === servico)
    .map((l) => ({ d: l.d, e: l.e, n: l.n, q: Number(l.q) || 0 }))
}

const MAX_PONTOS = 160

/** O acumulado da série até o dia (nulo antes do primeiro ponto). */
function ate(serie: { d: string; acumulado: number }[], d: string): number | null {
  let v: number | null = null
  for (const p of serie) {
    if (p.d > d) break
    v = p.acumulado
  }
  return v
}

/**
 * Pontos da curva S do serviço em fração do total: um por dia (ou a cada poucos dias, se o eixo for longo), do
 * primeiro dia das séries até o fim da projeção ou do plano, com o dia de hoje e o fim da projeção sempre presentes.
 */
export function pontosDaCurva(c: Curva, hoje: string, total: number): PontoCurvaServico[] {
  if (!(total > 0)) return []
  const datas = [...c.plano, ...c.real, ...c.projecao].map((p) => p.d).sort()
  if (!datas.length) return []
  const ini = datas[0]!
  const fim = datas[datas.length - 1]! > hoje ? datas[datas.length - 1]! : hoje
  const t0 = Date.parse(`${ini}T00:00:00Z`)
  const n = Math.round((Date.parse(`${fim}T00:00:00Z`) - t0) / 864e5)
  const passo = Math.max(1, Math.ceil(n / MAX_PONTOS))
  const dias = new Set<string>()
  for (let i = 0; i <= n; i += passo) dias.add(new Date(t0 + i * 864e5).toISOString().slice(0, 10))
  dias.add(fim)
  if (hoje >= ini) dias.add(hoje)
  const iniProj = c.projecao[0]?.d ?? null
  const fimProj = c.projecao[c.projecao.length - 1]?.d ?? null
  if (fimProj) dias.add(fimProj)
  if (iniProj) dias.add(iniProj)
  return [...dias].sort().map((d) => {
    const p = c.plano.length ? (ate(c.plano, d) ?? 0) : null
    const r = d <= hoje ? (ate(c.real, d) ?? 0) : null
    const j = iniProj && fimProj && d >= iniProj && d <= fimProj ? ate(c.projecao, d) : null
    return {
      d,
      p: p == null ? null : p / total,
      r: r == null ? null : r / total,
      j: j == null ? null : j / total,
    }
  })
}

/** Segunda-feira da semana do dia (as colunas semanais do ritmo começam nela). */
function segunda(d: string): string {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
  return t.toISOString().slice(0, 10)
}

/** O produzido por equipe (ou encarregado) em cada dia (ou semana), para os blocos do gráfico de ritmo. */
export function blocosPorDia(
  linhas: LinhaDetalhe[],
  porSemana: boolean,
  por: Por,
): Map<string, BlocoRitmo[]> {
  const m = new Map<string, Map<string, number>>()
  for (const l of linhas) {
    if (!(l.q > 0)) continue
    const k = porSemana ? segunda(l.d) : l.d
    const dono = l[por] ?? ''
    const doDia = m.get(k) ?? new Map<string, number>()
    doDia.set(dono, (doDia.get(dono) ?? 0) + l.q)
    m.set(k, doDia)
  }
  return new Map(
    [...m].map(([k, v]) => [k, [...v].map(([id, q]) => ({ id, q })).sort((a, b) => b.q - a.q)]),
  )
}

/** Mais de 60 dias de trabalho no período: o ritmo vai por semana. */
export const ritmoPorSemanaNoPeriodo = (an: AnaliseServico): boolean => an.ritmo.length > 60

/**
 * As colunas do gráfico de ritmo: os dias de trabalho do período (ou as semanas), com os blocos de quem produziu
 * quando a soma deles bate com o realizado da série (as duas leituras vêm de consultas diferentes).
 */
export function colunasDoRitmo(
  an: AnaliseServico,
  linhas: LinhaDetalhe[],
  por: Por,
): ColunaRitmo[] {
  const porSemana = ritmoPorSemanaNoPeriodo(an)
  const blocos = blocosPorDia(
    linhas.filter((l) => l.d >= an.periodo.de && l.d <= an.periodo.ate),
    porSemana,
    por,
  )
  const base = porSemana ? ritmoPorSemana(an.ritmo) : an.ritmo
  return base.map((c) => {
    const b = blocos.get(c.d)
    const soma = b?.reduce((s, x) => s + x.q, 0) ?? 0
    return {
      d: c.d,
      plano: c.plano,
      real: c.real,
      alvo: c.alvo,
      media: porSemana && c.media != null ? c.media * ('dias' in c ? c.dias : 1) : c.media,
      blocos: b && Math.abs(soma - c.real) <= Math.max(1e-6, c.real * 1e-6) ? b : undefined,
    }
  })
}

/** O plano por dia de trabalho no período (média dos dias em que o plano pede algo). */
export function planoPorDia(an: AnaliseServico): number | null {
  const dias = an.ritmo.filter((d) => d.plano > 0)
  return dias.length ? dias.reduce((s, d) => s + d.plano, 0) / dias.length : null
}
