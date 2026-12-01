/**
 * Composição mês a mês de um indireto analítico, como o banco devolve em `indireto_analitico_json`, e o custo dela.
 *
 * A regra dos centavos é a do banco (`fn_indireto_recalc`): o custo de cada mês é a soma de quantidade × preço dos
 * insumos, arredondada em centavos (meio para cima); o total do item é a soma dos meses. Arredondar só o total, ou
 * célula a célula, dá outro número.
 */
import Decimal from 'decimal.js'

export interface InsumoIndireto {
  insumo_id: string
  recurso_id: string
  codigo: string | null
  nome: string
  /** grupo do recurso: MO, MVE, COMBUSTIVEL, MATERIAL ou ADM */
  grupo: string
  unidade: string
  /** preço vigente do recurso; `null` = recurso sem preço (conta zero) */
  preco: number | null
  ordem: number
  observacao: string | null
  /** quantidade por mês da obra: a chave é o número do mês (1..meses); mês sem chave = zero */
  qtd: Record<string, number>
}

export interface GradeIndireto {
  /** quantos meses a grade tem (Mês 1 = mês do início do plano) */
  meses: number
  insumos: InsumoIndireto[]
}

const centavos = (v: Decimal): number => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()

/** Custo de cada mês em reais (índice 0 = Mês 1), já arredondado em centavos. */
export function custoPorMes(grade: GradeIndireto): number[] {
  const soma = Array.from({ length: Math.max(0, grade.meses) }, () => new Decimal(0))
  for (const ins of grade.insumos) {
    if (ins.preco === null) continue
    for (const [mes, qtd] of Object.entries(ins.qtd)) {
      const i = Number(mes) - 1
      if (!Number.isInteger(i) || i < 0 || i >= soma.length) continue
      soma[i] = soma[i]!.plus(new Decimal(qtd).times(ins.preco))
    }
  }
  return soma.map(centavos)
}

/** Total do item: a soma dos meses (cada um já em centavos). É o `valor_total` que o banco grava. */
export function totalDaGrade(grade: GradeIndireto): number {
  return custoPorMes(grade)
    .reduce((a, v) => a.plus(v), new Decimal(0))
    .toNumber()
}

/**
 * Custo de um insumo em todos os meses (quantidade total × preço), em centavos. Serve para a linha da grade; a soma
 * das linhas pode diferir do total do item em centavos, porque o total é arredondado por mês.
 */
export function custoDoInsumo(insumo: InsumoIndireto, meses: number): number {
  if (insumo.preco === null) return 0
  let qtd = new Decimal(0)
  for (const [mes, q] of Object.entries(insumo.qtd)) {
    const i = Number(mes)
    if (Number.isInteger(i) && i >= 1 && i <= meses) qtd = qtd.plus(q)
  }
  return centavos(qtd.times(insumo.preco))
}
