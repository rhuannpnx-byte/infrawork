import { formatDateTimeShort } from '@/lib/format/date'
import type { MesAMesDados } from '@/lib/orcamento/mes-a-mes'

/** Classes e textos que as tabelas da Lucratividade dividem. */
export const TH =
  'px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim whitespace-nowrap'
export const TD_NUM = 'px-3 py-2 text-right whitespace-nowrap'

/** "Plano em edição “Plano executivo”, calculado em 20/12/2026 10:00" (cabeçalho das planilhas). */
export function origemDoPlano(d: MesAMesDados): string {
  const p = d.plano
  if (!p) return 'Obra sem plano: tudo fora do plano'
  const qual = `${p.linhaDeBase ? 'Linha de base' : 'Plano em edição'} “${p.nome}”`
  if (!p.calculadoEm) return `${qual}, ainda sem cálculo`
  return `${qual}, calculado em ${formatDateTimeShort(p.calculadoEm)}${p.desatualizado ? ' (o plano mudou depois)' : ''}`
}
