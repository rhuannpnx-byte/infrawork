/**
 * Conta do "Dividir em partes": o usuário diz quanto fica na tarefa (e em cada parte nova, quando são várias) e a
 * última parte recebe o que sobra, então a soma sempre fecha com o que a tarefa tinha. Os atalhos preenchem as
 * partes (iguais ou uma por mês); cada quantidade vai com 4 casas, arredondada para baixo, e o resto do
 * arredondamento vai para a última parte.
 */

export interface ParteNova {
  quantidade: number
  /** "AAAA-MM-DD" ou null (sem início: depois da anterior ou junto com a tarefa) */
  inicio: string | null
}

/** O que fica na tarefa e as partes novas (a última já com o que sobra). */
export interface Divisao {
  fica: number
  partes: ParteNova[]
}

const CASAS = 4
const f = 10 ** CASAS
export const truncar = (v: number): number => Math.floor(v * f + 1e-6) / f
const arred = (v: number): number => Math.round(v * f) / f

/** N partes iguais contando a própria tarefa: a tarefa fica com uma e as N − 1 partes novas levam o resto. */
export function partesIguais(total: number, n: number): Divisao | null {
  if (!(total > 0) || !Number.isInteger(n) || n < 2) return null
  const q = truncar(total / n)
  if (!(q > 0)) return null
  const partes = Array.from({ length: n - 1 }, () => ({ quantidade: q, inicio: null }))
  partes[n - 2] = { quantidade: arred(total - q * (n - 1)), inicio: null }
  return { fica: q, partes }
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
 * (o cálculo leva para o primeiro dia útil); a do último mês recebe o resto. `inicioTarefa` = início da tarefa.
 */
export function partesPorMes(
  total: number,
  de: string,
  ate: string
): (Divisao & { inicioTarefa: string }) | null {
  const meses = mesesEntre(de, ate)
  if (meses.length < 2 || !(total > 0)) return null
  const q = truncar(total / meses.length)
  if (!(q > 0)) return null
  const partes = meses.slice(1).map((m) => ({ quantidade: q, inicio: `${m}-01` }))
  partes[partes.length - 1]!.quantidade = arred(total - q * (meses.length - 1))
  return { inicioTarefa: `${meses[0]}-01`, fica: q, partes }
}

export interface ResumoPartes {
  /** o que fica na tarefa (0 se não foi digitado) */
  fica: number
  /** o que vai para as partes novas (total − fica) */
  nasNovas: number
  /** o que sobra para a última parte nova */
  ultima: number
  /** motivo para não dividir (null = pode dividir) */
  motivo: string | null
}

/**
 * O que fica, o que vai para as partes novas e o que sobra para a última, com o motivo quando não dá para dividir.
 * `novas` são as quantidades digitadas das partes novas, na ordem; a da última é ignorada (ela recebe o resto).
 */
export function resumoPartes(
  total: number,
  fica: number | null,
  novas: (number | null)[]
): ResumoPartes {
  const f0 = fica !== null && fica > 0 ? fica : 0
  const digitadas = novas.slice(0, -1)
  const nasDigitadas = digitadas.reduce<number>((s, q) => s + (q !== null && q > 0 ? q : 0), 0)
  const ultima = arred(total - f0 - nasDigitadas)
  const nasNovas = arred(total - f0)
  let motivo: string | null = null
  if (!novas.length) motivo = 'Acrescente ao menos uma parte nova.'
  else if (!(fica !== null && fica > 0)) motivo = 'A tarefa precisa ficar com alguma quantidade.'
  else if (digitadas.some((q) => q === null || !(q > 0)))
    motivo = 'Cada parte nova precisa de uma quantidade maior que zero.'
  else if (!(ultima > 0))
    motivo = 'Não sobra nada para a última parte: diminua o que fica ou as outras partes.'
  return { fica: f0, nasNovas, ultima, motivo }
}
