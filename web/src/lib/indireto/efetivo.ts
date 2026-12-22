/**
 * Linhas do indireto calculadas pelo efetivo do mês (migração 0131).
 *
 * Efetivo do mês = média de pessoas no mês (pessoas-dia ÷ dias úteis), como as planilhas de planejamento contam:
 * os diretos (a mão de obra das equipes no plano, gravada com o cálculo do plano) mais os indiretos (as linhas de
 * pessoas das composições mês a mês; em horas, ÷ 220 h por mês). "Comem" é o efetivo sem quem foi marcado como
 * "não come na obra".
 *
 * Regras da linha (a quantidade do mês é calculada; a mesma conta está no banco em `fn_indireto_regra_qtd`, que é
 * quem grava — aqui é a prévia da tela e o teste):
 *   refeicao     pessoas que comem × dias por mês × percentual        (almoço 100%, jantar 80%, café 100%; 26 dias)
 *   por_unidade  ↑(pessoas × percentual ÷ pessoas por unidade), nunca abaixo do mínimo nos meses com gente
 *                (alojamento "1 a cada 10", ônibus, EPI, uniforme, exames)
 * As quantidades ficam com 6 casas, para a soma do grupo fechar no centavo.
 */
import Decimal from 'decimal.js'

export type RegraIndireto = 'refeicao' | 'por_unidade'

export interface ParamRefeicao {
  dias_mes: number
  percentual: number
}

export interface ParamPorUnidade {
  pessoas_por_unidade: number
  percentual: number
  minimo: number
}

export type ParamRegra = Partial<ParamRefeicao & ParamPorUnidade>

/** Efetivo de um mês: todas as pessoas e as que comem na obra. */
export interface EfetivoDoMes {
  todos: number
  comem: number
}

/** Efetivo do mês detalhado, como `indireto_efetivo_json` devolve. */
export interface EfetivoMesDetalhe extends EfetivoDoMes {
  diretos: number
  indiretos: number
}

/** Horas de um mês de trabalho, para a linha de pessoas em horas virar pessoas. */
export const HORAS_MES_EFETIVO = 220

export const PARAM_PADRAO: { refeicao: ParamRefeicao; por_unidade: ParamPorUnidade } = {
  refeicao: { dias_mes: 26, percentual: 100 },
  por_unidade: { pessoas_por_unidade: 10, percentual: 100, minimo: 0 }
}

export const ROTULO_REGRA: Record<RegraIndireto, string> = {
  refeicao: 'Refeição',
  por_unidade: 'Por unidade'
}

/** Os parâmetros completos com os padrões (o banco faz o mesmo ao gravar). */
export function paramCompleto(regra: 'refeicao', p?: ParamRegra | null): ParamRefeicao
export function paramCompleto(regra: 'por_unidade', p?: ParamRegra | null): ParamPorUnidade
export function paramCompleto(
  regra: RegraIndireto,
  p?: ParamRegra | null
): ParamRefeicao | ParamPorUnidade
export function paramCompleto(
  regra: RegraIndireto,
  p?: ParamRegra | null
): ParamRefeicao | ParamPorUnidade {
  const num = (v: unknown, padrao: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : padrao
  if (regra === 'refeicao')
    return {
      dias_mes: num(p?.dias_mes, PARAM_PADRAO.refeicao.dias_mes),
      percentual: num(p?.percentual, PARAM_PADRAO.refeicao.percentual)
    }
  return {
    pessoas_por_unidade: num(p?.pessoas_por_unidade, PARAM_PADRAO.por_unidade.pessoas_por_unidade),
    percentual: num(p?.percentual, PARAM_PADRAO.por_unidade.percentual),
    minimo: num(p?.minimo, PARAM_PADRAO.por_unidade.minimo)
  }
}

/** O que está errado nos parâmetros (as mesmas regras do banco); `null` = válidos. */
export function erroDoParam(regra: RegraIndireto, p: ParamRegra): string | null {
  const c = paramCompleto(regra, p)
  if (!(c.percentual >= 0 && c.percentual <= 1000))
    return 'O percentual do efetivo fica entre 0 e 1000.'
  if (regra === 'refeicao') {
    const dias = (c as ParamRefeicao).dias_mes
    if (!(dias > 0 && dias <= 31)) return 'Os dias por mês ficam entre 1 e 31.'
    return null
  }
  const u = c as ParamPorUnidade
  if (!(u.pessoas_por_unidade > 0 && u.pessoas_por_unidade <= 100000))
    return 'Informe quantas pessoas cabem em uma unidade (maior que zero).'
  if (!(u.minimo >= 0 && u.minimo <= 100000 && Number.isInteger(u.minimo)))
    return 'O mínimo de unidades é um número inteiro, zero ou mais.'
  return null
}

const seis = (v: Decimal): Decimal => v.toDecimalPlaces(6, Decimal.ROUND_HALF_UP)

/** Quantidade de um mês pela regra (a conta de `fn_indireto_regra_qtd`). */
export function quantidadeDaRegra(
  regra: RegraIndireto,
  param: ParamRegra | null | undefined,
  mes: EfetivoDoMes | null | undefined
): number {
  const todos = new Decimal(mes?.todos ?? 0)
  const comem = Decimal.max(new Decimal(mes?.comem ?? 0), 0)
  if (regra === 'refeicao') {
    const p = paramCompleto('refeicao', param)
    return seis(comem.times(p.dias_mes).times(p.percentual).div(100)).toNumber()
  }
  const p = paramCompleto('por_unidade', param)
  if (todos.lte(0)) return 0
  const unidades = seis(todos.times(p.percentual).div(100).div(p.pessoas_por_unidade)).ceil()
  return Decimal.max(unidades, p.minimo).toNumber()
}

/** Quantidades de todos os meses da grade ({"mês": quantidade}, só os meses com quantidade). */
export function quantidadesDaRegra(
  regra: RegraIndireto,
  param: ParamRegra | null | undefined,
  efetivo: Record<string, EfetivoDoMes | undefined>,
  meses: number
): Record<string, number> {
  const out: Record<string, number> = {}
  for (let k = 1; k <= meses; k++) {
    const q = quantidadeDaRegra(regra, param, efetivo[String(k)])
    if (q > 0) out[String(k)] = q
  }
  return out
}

/** Pessoas que uma linha de pessoas soma no mês (em horas, ÷ 220). */
export function pessoasDaLinha(unidade: string | null | undefined, quantidade: number): number {
  const u = (unidade ?? '').trim().toLowerCase()
  return ['h', 'hr', 'hrs', 'hora', 'horas'].includes(u)
    ? seis(new Decimal(quantidade).div(HORAS_MES_EFETIVO)).toNumber()
    : quantidade
}

/** A linha entra no efetivo: a marca da linha ou, sem marca, a linha do cadastro de mão de obra. */
export function linhaContaNoEfetivo(l: {
  conta_efetivo?: boolean | null
  grupo?: string | null
  regra?: RegraIndireto | null
}): boolean {
  if (l.regra) return false
  return l.conta_efetivo ?? l.grupo === 'MO'
}

const fmt = (v: number): string => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })

/** A regra em uma frase, para a dica da célula e o assistente. */
export function descreverRegra(regra: RegraIndireto, param?: ParamRegra | null): string {
  if (regra === 'refeicao') {
    const p = paramCompleto('refeicao', param)
    return `Pessoas que comem na obra × ${fmt(p.dias_mes)} dias por mês${p.percentual === 100 ? '' : ` × ${fmt(p.percentual)}%`}`
  }
  const p = paramCompleto('por_unidade', param)
  const partes = [
    `1 a cada ${fmt(p.pessoas_por_unidade)} ${p.pessoas_por_unidade === 1 ? 'pessoa' : 'pessoas'}`
  ]
  if (p.percentual !== 100) partes.push(`${fmt(p.percentual)}% do efetivo`)
  if (p.minimo > 0) partes.push(`mínimo de ${fmt(p.minimo)}`)
  return partes.join(', ') + ', arredondado para cima'
}

/** O efetivo de agora é outro que o usado pelas linhas com regra (mês a mês, todos e os que comem). */
export function efetivoMudou(
  atual: Record<string, EfetivoDoMes | undefined>,
  usado: Record<string, EfetivoDoMes | undefined> | null | undefined
): boolean {
  if (!usado) return false
  const chaves = new Set([...Object.keys(atual), ...Object.keys(usado)])
  for (const k of chaves) {
    const a = atual[k],
      b = usado[k]
    if (Math.abs((a?.todos ?? 0) - (b?.todos ?? 0)) > 5e-7) return true
    if (Math.abs((a?.comem ?? 0) - (b?.comem ?? 0)) > 5e-7) return true
  }
  return false
}

/** Linhas de refeição que os grupos sugeridos trazem no grupo Alimentação (preço em branco). */
export const REFEICOES_SUGERIDAS: readonly {
  descricao: string
  unidade: string
  regra: 'refeicao'
  regra_param: ParamRefeicao
}[] = [
  {
    descricao: 'Café da manhã',
    unidade: 'refeição',
    regra: 'refeicao',
    regra_param: { dias_mes: 26, percentual: 100 }
  },
  {
    descricao: 'Almoço',
    unidade: 'refeição',
    regra: 'refeicao',
    regra_param: { dias_mes: 26, percentual: 100 }
  },
  {
    descricao: 'Jantar',
    unidade: 'refeição',
    regra: 'refeicao',
    regra_param: { dias_mes: 26, percentual: 80 }
  }
]
