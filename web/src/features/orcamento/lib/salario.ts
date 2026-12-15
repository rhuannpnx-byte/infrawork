// Preço da mão de obra calculado pelo salário (demanda das horas extras). A memória fica guardada junto do preço
// (`recurso_preco.memoria`) para reabrir e ajustar; o preço gravado é o resultado, como qualquer outro preço.
//   hora normal  = salário ÷ horas normais do mês
//   custo mensal = (salário + HE 50% × hora × 1,5 + HE 100% × hora × 2) × (1 + encargos)
//   valor/hora   = custo mensal ÷ (horas normais + horas extras)
// Recurso por hora recebe o valor/hora; recurso por mês, o custo mensal. A mesma conta está no MCP.

export interface MemoriaSalario {
  tipo: 'salario'
  /** Salário mensal (R$). */
  salario: number
  /** Horas normais por mês (ex.: 220). */
  horas_normais: number
  /** Horas extras a 50% por mês. */
  he50: number
  /** Horas extras a 100% por mês. */
  he100: number
  /** Encargos sobre a remuneração, em % (ex.: 85 = 85%). */
  encargos_perc: number
}

export interface ResultadoSalario {
  horaNormal: number
  /** Remuneração do mês antes dos encargos (salário + horas extras). */
  remuneracao: number
  custoMensal: number
  horasPagas: number
  valorHora: number
}

export type UnidadeSalario = 'hora' | 'mes'

const arred = (v: number, casas: number): number => {
  const f = 10 ** casas
  return Math.round((v + Number.EPSILON) * f) / f
}

/** Erro de preenchimento por campo; vazio quando a memória pode ser calculada. */
export function errosDaMemoria(
  m: Partial<Record<keyof Omit<MemoriaSalario, 'tipo'>, number>>
): Partial<Record<keyof Omit<MemoriaSalario, 'tipo'>, string>> {
  const e: Partial<Record<keyof Omit<MemoriaSalario, 'tipo'>, string>> = {}
  if (!(m.salario !== undefined && m.salario > 0)) e.salario = 'Informe o salário mensal.'
  if (!(m.horas_normais !== undefined && m.horas_normais > 0 && m.horas_normais <= 744))
    e.horas_normais = 'Informe as horas normais do mês (até 744).'
  if (m.he50 !== undefined && m.he50 < 0) e.he50 = 'Não pode ser negativo.'
  if (m.he100 !== undefined && m.he100 < 0) e.he100 = 'Não pode ser negativo.'
  if (!(m.encargos_perc !== undefined && m.encargos_perc >= 0 && m.encargos_perc <= 500))
    e.encargos_perc = 'Informe os encargos em %, de 0 a 500.'
  return e
}

export function calcularSalario(m: MemoriaSalario): ResultadoSalario {
  const horaNormal = m.salario / m.horas_normais
  const remuneracao = m.salario + m.he50 * horaNormal * 1.5 + m.he100 * horaNormal * 2
  const custoMensal = remuneracao * (1 + m.encargos_perc / 100)
  const horasPagas = m.horas_normais + m.he50 + m.he100
  return {
    horaNormal: arred(horaNormal, 4),
    remuneracao: arred(remuneracao, 2),
    custoMensal: arred(custoMensal, 2),
    horasPagas,
    valorHora: arred(custoMensal / horasPagas, 4)
  }
}

/** Como a unidade do recurso recebe o preço: por hora, por mês ou não se aplica (null). */
export function unidadeDoSalario(unidade: string | null | undefined): UnidadeSalario | null {
  const u = (unidade ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s.]/g, '')
  if (['h', 'hr', 'hora', 'horas'].includes(u)) return 'hora'
  if (['mes', 'meses', 'mensal'].includes(u)) return 'mes'
  return null
}

/** Preço a gravar para a unidade do recurso (null quando a unidade não é hora nem mês). */
export function precoPeloSalario(
  m: MemoriaSalario,
  unidade: string | null | undefined
): number | null {
  const tipo = unidadeDoSalario(unidade)
  if (!tipo) return null
  const r = calcularSalario(m)
  return tipo === 'hora' ? r.valorHora : r.custoMensal
}

/** Lê a memória gravada no preço (jsonb); null quando o preço foi digitado. */
export function memoriaDoPreco(memoria: unknown): MemoriaSalario | null {
  if (!memoria || typeof memoria !== 'object') return null
  const m = memoria as Record<string, unknown>
  if (m.tipo !== 'salario') return null
  const n = (k: string): number => (typeof m[k] === 'number' ? (m[k] as number) : Number(m[k] ?? 0))
  return {
    tipo: 'salario',
    salario: n('salario'),
    horas_normais: n('horas_normais'),
    he50: n('he50'),
    he100: n('he100'),
    encargos_perc: n('encargos_perc')
  }
}
