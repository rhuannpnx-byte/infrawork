/**
 * Escala do diagrama da rodovia: a classe de cada célula (faixa × lado) conforme o "Ver por", a legenda e o texto que
 * descreve a célula (título e leitor de tela). A cor nunca é a única pista: cada classe tem rótulo, a célula sem
 * execução leva um padrão hachurado e o valor vai no texto da célula.
 *
 *   ciclo        dias desde a última execução, em frações do ciclo (até 1/3, 2/3, o ciclo, 1,5 ciclo, mais)
 *   cobertura    % coberto (a área da memória dentro do executado; sem memória, a extensão)
 *   lancamentos  número de lançamentos que tocam a faixa (a reincidência)
 *   quantidade   a quantidade na unidade escolhida, em cinco classes pelos quintis das faixas com quantidade
 */
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import type { ConservaMapaCelula, ConservaMapaFaixa } from '@/types/conserva-mapa'

export type VerPor = 'ciclo' | 'cobertura' | 'lancamentos' | 'quantidade'

export const ROTULO_VER_POR: Record<VerPor, string> = {
  ciclo: 'Dias desde a última',
  cobertura: '% coberto',
  lancamentos: 'Lançamentos',
  quantidade: 'Quantidade'
}

export interface ClasseEscala {
  chave: string
  rotulo: string
  /** classe de fundo (token do tema) */
  fundo: string
  /** sem execução: fundo hachurado */
  hachurado?: boolean
}

export interface ContextoEscala {
  /** o ciclo em dias (ver por ciclo) */
  ciclo: number
  /** a unidade da quantidade (ver por quantidade) */
  unidade?: string | null
  /** os 4 cortes dos quintis da quantidade (ver por quantidade) */
  cortes?: number[]
}

export const SEM_EXECUCAO: ClasseEscala = {
  chave: 'sem',
  rotulo: 'Sem execução',
  fundo: 'bg-bg-panel',
  hachurado: true
}

/** O hachurado da célula sem execução (as duas cores existem nos dois temas). */
export const ESTILO_HACHURADO = {
  backgroundImage:
    'repeating-linear-gradient(135deg, var(--border-strong) 0 1px, transparent 1px 5px)'
} as const

const fmt = (v: number, casas = 0): string => formatNumber(v, casas)

/** Os cortes do ciclo em dias: 1/3, 2/3, o ciclo e 1,5 ciclo (inteiros, crescentes). */
export function cortesDoCiclo(ciclo: number): [number, number, number, number] {
  const c = Math.max(1, Math.round(ciclo))
  const a = Math.max(1, Math.round(c / 3))
  const b = Math.max(a + 1, Math.round((2 * c) / 3))
  const d = Math.max(c + 1, Math.round(c * 1.5))
  return [a, Math.min(b, c), c, d]
}

/** As classes da escala, na ordem da legenda (a última é "sem execução"). */
export function classesDaEscala(ver: VerPor, ctx: ContextoEscala): ClasseEscala[] {
  if (ver === 'ciclo') {
    const [a, b, c, d] = cortesDoCiclo(ctx.ciclo)
    return [
      { chave: 'c1', rotulo: `Até ${a} dias`, fundo: 'bg-success' },
      { chave: 'c2', rotulo: `${a + 1} a ${b} dias`, fundo: 'bg-success/60' },
      { chave: 'c3', rotulo: `${b + 1} a ${c} dias`, fundo: 'bg-success/30' },
      { chave: 'c4', rotulo: `${c + 1} a ${d} dias`, fundo: 'bg-warn/60' },
      { chave: 'c5', rotulo: `Mais de ${d} dias`, fundo: 'bg-danger/70' },
      SEM_EXECUCAO
    ]
  }
  if (ver === 'cobertura')
    return [
      { chave: 'p1', rotulo: 'Até 25%', fundo: 'bg-success/20' },
      { chave: 'p2', rotulo: '25% a 50%', fundo: 'bg-success/35' },
      { chave: 'p3', rotulo: '50% a 75%', fundo: 'bg-success/55' },
      { chave: 'p4', rotulo: '75% a 95%', fundo: 'bg-success/80' },
      { chave: 'p5', rotulo: '95% ou mais', fundo: 'bg-success' },
      SEM_EXECUCAO
    ]
  if (ver === 'lancamentos')
    return [
      { chave: 'n1', rotulo: '1 lançamento', fundo: 'bg-danger/25' },
      { chave: 'n2', rotulo: '2 lançamentos', fundo: 'bg-danger/45' },
      { chave: 'n3', rotulo: '3 a 4', fundo: 'bg-danger/65' },
      { chave: 'n4', rotulo: '5 a 9', fundo: 'bg-danger/85' },
      { chave: 'n5', rotulo: '10 ou mais', fundo: 'bg-danger' },
      SEM_EXECUCAO
    ]
  const u = ctx.unidade ? ` ${ctx.unidade}` : ''
  const k = ctx.cortes ?? []
  const casas = (v: number): number => (v >= 100 ? 0 : v >= 1 ? 1 : 3)
  const f = (v: number): string => fmt(v, casas(v))
  const rot = [
    k.length ? `Até ${f(k[0]!)}${u}` : 'Menor',
    k.length > 1 ? `${f(k[0]!)} a ${f(k[1]!)}${u}` : '',
    k.length > 2 ? `${f(k[1]!)} a ${f(k[2]!)}${u}` : '',
    k.length > 3 ? `${f(k[2]!)} a ${f(k[3]!)}${u}` : '',
    k.length > 3 ? `Mais de ${f(k[3]!)}${u}` : 'Maior'
  ]
  return [
    { chave: 'q1', rotulo: rot[0]!, fundo: 'bg-danger/25' },
    { chave: 'q2', rotulo: rot[1]!, fundo: 'bg-danger/45' },
    { chave: 'q3', rotulo: rot[2]!, fundo: 'bg-danger/65' },
    { chave: 'q4', rotulo: rot[3]!, fundo: 'bg-danger/85' },
    { chave: 'q5', rotulo: rot[4]!, fundo: 'bg-danger' },
    SEM_EXECUCAO
  ].filter((c) => c.rotulo)
}

/** A quantidade da célula na unidade (0 sem quantidade nela). */
export function quantidadeNaUnidade(
  cel: Pick<ConservaMapaCelula, 'quantidades'>,
  unidade: string | null | undefined
): number {
  return cel.quantidades
    .filter((q) => (q.unidade ?? '') === (unidade ?? ''))
    .reduce((s, q) => s + Number(q.quantidade ?? 0), 0)
}

/** Os quatro cortes dos quintis dos valores positivos (vazio sem valores). */
export function cortesQuintis(valores: readonly number[]): number[] {
  const v = valores.filter((x) => x > 0).sort((a, b) => a - b)
  if (!v.length) return []
  const q = (p: number): number => {
    const i = (v.length - 1) * p
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    return v[lo]! + (v[hi]! - v[lo]!) * (i - lo)
  }
  const out = [q(0.2), q(0.4), q(0.6), q(0.8)].map((x) => Math.round(x * 1000) / 1000)
  // cortes iguais (poucos valores) viram crescentes para a legenda não repetir faixa
  for (let i = 1; i < out.length; i++) if (out[i]! <= out[i - 1]!) out[i] = out[i - 1]!
  return out
}

/** A célula tem execução para a escala? (lançamento no ciclo, cobertura ou, no ciclo, uma execução no período) */
function semExecucao(cel: ConservaMapaCelula, ver: VerPor, ctx: ContextoEscala): boolean {
  if (ver === 'ciclo') return !cel.ultima_execucao
  if (ver === 'cobertura')
    return !(Number(cel.percentual_coberto) > 0) && !(Number(cel.extensao_executada_m) > 0)
  if (ver === 'lancamentos') return !(cel.lancamentos > 0)
  return !(quantidadeNaUnidade(cel, ctx.unidade) > 0)
}

/** A classe da célula na escala. */
export function classeDaCelula(
  cel: ConservaMapaCelula,
  ver: VerPor,
  ctx: ContextoEscala
): ClasseEscala {
  if (semExecucao(cel, ver, ctx)) return SEM_EXECUCAO
  const cls = classesDaEscala(ver, ctx)
  if (ver === 'ciclo') {
    const d = Number(cel.dias_desde_ultima ?? 0)
    const [a, b, c, e] = cortesDoCiclo(ctx.ciclo)
    return cls[d <= a ? 0 : d <= b ? 1 : d <= c ? 2 : d <= e ? 3 : 4]!
  }
  if (ver === 'cobertura') {
    const p = Number(cel.percentual_coberto)
    return cls[p < 25 ? 0 : p < 50 ? 1 : p < 75 ? 2 : p < 95 ? 3 : 4]!
  }
  if (ver === 'lancamentos') {
    const n = cel.lancamentos
    return cls[n <= 1 ? 0 : n === 2 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4]!
  }
  const q = quantidadeNaUnidade(cel, ctx.unidade)
  const k = ctx.cortes ?? []
  const i = k.findIndex((x) => q <= x)
  return cls[Math.min(i < 0 ? 4 : i, cls.length - 2)]!
}

const km = (v: number): string => formatNumber(v, 3)

/** "km 190 a 191" (na numeração do local). */
export const textoFaixa = (f: Pick<ConservaMapaFaixa, 'km_inicial' | 'km_final'>): string =>
  `km ${km(Math.min(f.km_inicial, f.km_final))} a ${km(Math.max(f.km_inicial, f.km_final))}`

/** As quantidades da célula, uma por unidade ("12,5 t; 3 un"), sem somar unidades diferentes. */
export const textoQuantidades = (cel: Pick<ConservaMapaCelula, 'quantidades'>): string =>
  cel.quantidades
    .filter((q) => Number(q.quantidade) > 0)
    .map((q) => `${fmt(Number(q.quantidade), 2)} ${q.unidade ?? ''}`.trim())
    .join('; ')

/** O texto da célula (título e nome acessível): onde, o valor da escala e o apoio. */
export function descreverCelula(
  faixa: Pick<ConservaMapaFaixa, 'km_inicial' | 'km_final'>,
  cel: ConservaMapaCelula,
  ver: VerPor,
  ctx: ContextoEscala
): string {
  const onde = `${textoFaixa(faixa)}, ${cel.rotulo ?? 'sem lado'}`
  const ultima = cel.ultima_execucao
    ? `última execução em ${dataBR(cel.ultima_execucao)} (${contar(Number(cel.dias_desde_ultima ?? 0), 'dia', 'dias')})`
    : 'sem execução no período'
  const cob =
    cel.area_memoria_m2 != null && Number(cel.area_memoria_m2) > 0
      ? `${fmt(Number(cel.percentual_coberto), 1)}% coberto (${fmt(Number(cel.area_coberta_m2 ?? 0))} de ${fmt(Number(cel.area_memoria_m2))} m²)`
      : `${fmt(Number(cel.percentual_coberto), 1)}% da extensão executada`
  const n = contar(cel.lancamentos, 'lançamento', 'lançamentos')
  const q = textoQuantidades(cel)
  const naUnidade =
    ver === 'quantidade' && ctx.unidade != null
      ? `${fmt(quantidadeNaUnidade(cel, ctx.unidade), 2)} ${ctx.unidade}`.trim()
      : null
  const partes =
    ver === 'ciclo'
      ? [ultima, cob, n]
      : ver === 'cobertura'
        ? [cob, ultima, n]
        : ver === 'quantidade'
          ? [naUnidade, n, ultima]
          : [n, q || 'sem quantidade', ultima]
  return `${onde}: ${partes.filter(Boolean).join('; ')}`
}
