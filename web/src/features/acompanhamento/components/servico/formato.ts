import { AJUDA, type Conceito, type Tom } from '@/features/acompanhamento/lib/analise-servico'
import type { TomPar } from '@/components/ui/linha-par'

const fixo = new Map<number, Intl.NumberFormat>()
/** Número com casas fixas, no formato brasileiro ("38,0", "1.000"). */
export function num(v: number, casas = 0): string {
  let f = fixo.get(casas)
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: casas,
      maximumFractionDigits: casas
    })
    fixo.set(casas, f)
  }
  return f.format(Math.abs(v) < 0.5 * 10 ** -casas ? 0 : v).replace('-', '−')
}

export interface Escala {
  fator: number
  /** "mil", "mi" ou vazio */
  sufixo: string
}

/** A escala de um grupo de quantidades, pela maior delas: todos os números do grupo usam a mesma. */
export function escalaDe(...valores: number[]): Escala {
  const max = Math.max(0, ...valores.map((v) => Math.abs(v)))
  if (max >= 1e6) return { fator: 1e6, sufixo: 'mi' }
  if (max >= 1e4) return { fator: 1e3, sufixo: 'mil' }
  return { fator: 1, sufixo: '' }
}

/** Quantidade na escala do grupo: uma casa quando escalada ou pequena. */
export function qtd(v: number, e: Escala): string {
  const x = v / e.fator
  return num(x, e.fator > 1 || Math.abs(x) < 100 ? 1 : 0)
}

/** "mil m³", "m³". */
export function unidadeNaEscala(e: Escala, unidade: string | null): string {
  return [e.sufixo, unidade ?? ''].filter(Boolean).join(' ')
}

export const pct = (v: number): string => `${num(v * 100, 0)}%`

/** "07/12". */
export const ddmm = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/** "07/12/2026". */
export const dataBr = (iso: string): string => iso.split('-').reverse().join('/')

export const TOM_TINTA: Record<Tom, string> = {
  ok: 'text-success',
  warn: 'text-warn',
  bad: 'text-danger',
  muted: 'text-text-muted'
}

export const TOM_PAR: Record<Tom, TomPar> = {
  ok: 'success',
  warn: 'warn',
  bad: 'danger',
  muted: 'muted'
}

/** Texto do (i) de um conceito do painel. */
export const ajudaDe = (c: Conceito): string => AJUDA[c].texto
