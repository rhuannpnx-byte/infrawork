/**
 * Conta do "Dividir em partes": o usuário diz quanto vai para cada parte nova e a tarefa fica com o que sobra, então a
 * soma sempre fecha com o que a tarefa tinha. Os atalhos preenchem as partes (iguais ou uma por mês); a quantidade de
 * cada parte vai com 4 casas, arredondada para baixo, e o resto do arredondamento fica na tarefa.
 */

export interface ParteNova {
  quantidade: number
  /** "AAAA-MM-DD" ou null (sem início: depois da anterior ou junto com a tarefa) */
  inicio: string | null
}

const CASAS = 4
const f = 10 ** CASAS
const truncar = (v: number): number => Math.floor(v * f + 1e-6) / f

/** N partes iguais contando a própria tarefa: devolve as N − 1 partes novas. */
export function partesIguais(total: number, n: number): ParteNova[] {
  if (!(total > 0) || !Number.isInteger(n) || n < 2) return []
  const q = truncar(total / n)
  if (!(q > 0)) return []
  return Array.from({ length: n - 1 }, () => ({ quantidade: q, inicio: null }))
}

/** Meses "AAAA-MM" de `de` a `ate`, inclusive (vazio se a ordem estiver trocada ou o formato for outro). */
export function mesesEntre(de: string, ate: string): string[] {
  const re = /^(\d{4})-(\d{2})$/
  const a = re.exec(de)
  const b = re.exec(ate)
  if (!a || !b) return []
  let ano = Number(a[1])
  let mes = Number(a[2])
  const fim = Number(b[1]) * 12 + Number(b[2])
  const out: string[] = []
  while (ano * 12 + mes <= fim && out.length <= 240) {
    out.push(`${ano}-${String(mes).padStart(2, '0')}`)
    mes += 1
    if (mes > 12) {
      mes = 1
      ano += 1
    }
  }
  return out
}

/**
 * Uma parte por mês: a tarefa fica com o primeiro mês e cada mês seguinte vira uma parte nova que começa no dia 1
 * (o cálculo leva para o primeiro dia útil). `inicioTarefa` = início da tarefa ("AAAA-MM-01").
 */
export function partesPorMes(
  total: number,
  de: string,
  ate: string
): { inicioTarefa: string; partes: ParteNova[] } | null {
  const meses = mesesEntre(de, ate)
  if (meses.length < 2 || !(total > 0)) return null
  const q = truncar(total / meses.length)
  if (!(q > 0)) return null
  return {
    inicioTarefa: `${meses[0]}-01`,
    partes: meses.slice(1).map((m) => ({ quantidade: q, inicio: `${m}-01` }))
  }
}

export interface ResumoPartes {
  nasNovas: number
  fica: number
  /** motivo para não dividir (null = pode dividir) */
  motivo: string | null
}

/** O que vai para as partes novas e o que fica na tarefa, com o motivo quando não dá para dividir. */
export function resumoPartes(total: number, quantidades: (number | null)[]): ResumoPartes {
  const nasNovas = quantidades.reduce<number>((s, q) => s + (q !== null && q > 0 ? q : 0), 0)
  const fica = Math.round((total - nasNovas) * f) / f
  let motivo: string | null = null
  if (!quantidades.length) motivo = 'Acrescente ao menos uma parte nova.'
  else if (quantidades.some((q) => q === null || !(q > 0)))
    motivo = 'Cada parte nova precisa de uma quantidade maior que zero.'
  else if (!(fica > 0)) motivo = 'A tarefa precisa ficar com alguma quantidade.'
  return { nasNovas, fica, motivo }
}
