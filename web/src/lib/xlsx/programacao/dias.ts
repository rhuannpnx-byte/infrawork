/** Os dias do item da programação em texto curto (1 = segunda … 7 = domingo), com faixas, e o caminho de volta. */
import type { DiaSemana } from '@/types/programacao'

const CURTO: Record<number, string> = {
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sáb',
  7: 'Dom'
}

/**
 * [1,2,3] → "Seg a Qua"; [1,3,5] → "Seg, Qua, Sex"; [1,2,3,5] → "Seg a Qua, Sex"; vazio ou os sete → "Semana
 * toda". `caixa` alta para a planilha.
 */
export function textoDosDias(dias: readonly number[], caixa: 'normal' | 'alta' = 'normal'): string {
  const ds = [...new Set(dias)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b)
  const t = (s: string): string => (caixa === 'alta' ? s.toUpperCase() : s)
  if (ds.length === 0 || ds.length === 7) return t('Semana toda')
  const faixas: string[] = []
  for (let i = 0; i < ds.length;) {
    let j = i
    while (j + 1 < ds.length && ds[j + 1] === ds[j]! + 1) j++
    const a = CURTO[ds[i]!]!
    const b = CURTO[ds[j]!]!
    if (j - i >= 2) faixas.push(`${a} a ${b}`)
    else if (j > i) faixas.push(a, b)
    else faixas.push(a)
    i = j + 1
  }
  return t(faixas.join(', '))
}

/** O inverso de `textoDosDias` (aceita caixa alta, "e" e sem acento); null quando o texto não é uma lista de dias. */
export function diasDoTexto(texto: string): DiaSemana[] | null {
  const limpo = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  if (!limpo) return null
  if (limpo === 'semana toda') return []
  const NUM: Record<string, DiaSemana> = {
    seg: 1,
    ter: 2,
    qua: 3,
    qui: 4,
    sex: 5,
    sab: 6,
    dom: 7
  }
  const out = new Set<DiaSemana>()
  for (const parte of limpo.split(/\s*,\s*|\s+e\s+/)) {
    const faixa = /^([a-z]{3})\s+a\s+([a-z]{3})$/.exec(parte)
    if (faixa) {
      const a = NUM[faixa[1]!]
      const b = NUM[faixa[2]!]
      if (!a || !b || b < a) return null
      for (let d = a; d <= b; d++) out.add(d as DiaSemana)
      continue
    }
    const d = NUM[parte]
    if (!d) return null
    out.add(d)
  }
  return [...out].sort((a, b) => a - b)
}
