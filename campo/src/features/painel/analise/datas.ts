// Datas como número de dias desde 1970-01-01 (UTC), para andar dia a dia sem fuso e sem criar Date a cada passo.
// Cópia idêntica no web e no app (veja tipos.ts).
import type { Dia } from './tipos'

const DIA_MS = 86_400_000

export function numDia(d: Dia): number {
  return Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DIA_MS)
}

export function diaNum(n: number): Dia {
  return new Date(n * DIA_MS).toISOString().slice(0, 10)
}

export function somarDias(d: Dia, n: number): Dia {
  return diaNum(numDia(d) + n)
}

/** b − a, em dias corridos. */
export function diasEntre(a: Dia, b: Dia): number {
  return numDia(b) - numDia(a)
}

/** 0 = domingo … 6 = sábado (1970-01-01 foi quinta-feira). */
export function diaDaSemana(n: number): number {
  return (((n + 4) % 7) + 7) % 7
}

/** A segunda-feira da semana do dia. */
export function segundaDaSemana(n: number): number {
  return n - ((diaDaSemana(n) + 6) % 7)
}

/** Dia útil pelo calendário padrão da obra; fora do trecho entregue (ou sem calendário), segunda a sexta. */
export function fazUtil(cal: { de: Dia; bits: string } | null): (n: number) => boolean {
  const semana = (n: number): boolean => {
    const w = diaDaSemana(n)
    return w >= 1 && w <= 5
  }
  if (!cal || !cal.bits) return semana
  const base = numDia(cal.de)
  return (n: number): boolean => {
    const i = n - base
    return i >= 0 && i < cal.bits.length ? cal.bits.charCodeAt(i) === 49 : semana(n)
  }
}
