import type { Perda } from '../analise'

/** Formatação dos números do painel do serviço (as mesmas regras do web). */

const fixo = new Map<number, Intl.NumberFormat>()

/** Número com casas fixas, no formato brasileiro ("38,0", "1.000"), com o menos tipográfico. */
export function num(v: number, casas = 0): string {
  let f = fixo.get(casas)
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: casas,
      maximumFractionDigits: casas,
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
export function qtdEm(v: number, e: Escala): string {
  const x = v / e.fator
  return num(x, e.fator > 1 || Math.abs(x) < 100 ? 1 : 0)
}

/** "mil m³", "m³". */
export function unidadeNaEscala(e: Escala, unidade: string | null): string {
  return [e.sufixo, unidade ?? ''].filter(Boolean).join(' ')
}

/** Uma casa abaixo de 100 ("12,5"), inteiro acima ("1.250"). */
export const numCurto = (v: number): string => num(v, Math.abs(v) < 100 ? 1 : 0)

/** Fração → "34%". */
export const pctInteiro = (v: number): string => `${num(v * 100, 0)}%`

/** "07/12". */
export const ddmm = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/** O nome da maior perda do período ("dia parado", "equipe a menos", "rendimento"). */
export const NOME_PERDA: Record<NonNullable<Perda['principal']>, string> = {
  dia_parado: 'dia parado',
  equipe: 'equipe a menos',
  rendimento: 'rendimento',
}
