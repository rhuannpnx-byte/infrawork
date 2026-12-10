/**
 * Meta por dia do serviço da conserva (`servico_parametro.meta_diaria`, 0102): a produção esperada por dia de trabalho,
 * por lado ou total, na unidade da forma de medir. Vazio = sem meta.
 */
import type { ModoMedicao } from '@/lib/medida/calculo'
import { formatNumber } from '@/lib/format'
import { LADOS, type Lado, type LadoRotulos } from '@/types/conserva'
import type { MetaDiaria } from '@/types/conserva-mapa'

export type ChaveMeta = Lado | 'total'

/** A unidade da meta: a da medida (m², m, m³) ou, quando a quantidade é digitada, a do serviço. */
export function unidadeMeta(modo: ModoMedicao, unidadeServico: string | null): string {
  if (modo === 'extensao_largura') return 'm²'
  if (modo === 'extensao') return 'm'
  if (modo === 'dimensoes') return 'm³'
  return unidadeServico?.trim() || 'un'
}

/**
 * Os campos da meta: por lado quando o lançamento pede o lado (os lados que algum local tem, e o total quando algum
 * local não tem lados); só o total quando não pede. As chaves que a meta já tem ficam, para não sumirem ao salvar.
 */
export function chavesMeta(
  pedeLado: boolean,
  lados: (LadoRotulos | null | undefined)[],
  atual: MetaDiaria | null | undefined
): ChaveMeta[] {
  const tem = new Set<ChaveMeta>(Object.keys(atual ?? {}) as ChaveMeta[])
  if (pedeLado) {
    for (const k of LADOS) if (lados.some((r) => r?.[k])) tem.add(k)
    if (!lados.length || lados.some((r) => !r || !LADOS.some((k) => r[k]))) tem.add('total')
  } else tem.add('total')
  return [...LADOS, 'total' as const].filter((k) => tem.has(k))
}

/** Os nomes de cada lado nos locais (Sul, Norte…), para o rótulo do campo. */
export function nomesDosLados(lados: (LadoRotulos | null | undefined)[]): Map<Lado, string[]> {
  const m = new Map<Lado, string[]>()
  for (const r of lados)
    for (const k of LADOS) if (r?.[k]) m.set(k, [...new Set([...(m.get(k) ?? []), r[k]!])])
  return m
}

/** "LD 960 · CC 5.694 · LE 1.248 m²/dia", ou "Sem meta". */
export function textoMeta(meta: MetaDiaria | null | undefined, unidade: string): string {
  const itens = [...LADOS, 'total' as const].filter((k) => meta?.[k] != null)
  if (!itens.length) return 'Sem meta'
  return (
    itens
      .map((k) => `${k === 'total' ? 'Total' : k} ${formatNumber(Number(meta![k]), 0)}`)
      .join(' · ') + ` ${unidade}/dia`
  )
}
