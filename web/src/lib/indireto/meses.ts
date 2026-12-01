/**
 * Meses da obra no indireto analítico (composição mês a mês): a grade tem as colunas "Mês 1, 2, 3… da obra", e o
 * Mês 1 é o mês do calendário em que começa o plano (`planejamento.data_referencia_inicio`).
 *
 * O plano que dá o Mês 1 é o plano em edição (o mais recente); sem ele, a linha de base de referência (a vigente;
 * sem vigente, a última que foi vigente). É a mesma escolha do banco (`fn_indireto_meses_padrao`, que usa
 * `planejamento_referencia`). Sem plano, os meses ficam sem o rótulo do calendário ("Mês 3").
 *
 * Tudo aqui é a regra única: a grade do orçamento, a planilha e o cronograma usam estas funções.
 */

/** O que o cálculo precisa de cada plano da obra. */
export interface PlanoDosMeses {
  id: string
  is_baseline: boolean
  vigente: boolean
  vigente_em: string | null
  created_at: string
  /** data do início do plano (aaaa-mm-dd) */
  data_referencia_inicio: string | null
}

/** Mês do calendário que é o Mês 1 da obra. `mes` vai de 1 a 12. */
export interface AncoraMeses {
  ano: number
  mes: number
}

export const MAX_MESES = 120

const ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/**
 * O plano que dá o Mês 1: o plano em edição mais recente; sem ele, a linha de base de referência (a vigente; sem
 * vigente, a que foi vigente por último). Linha de base que nunca foi vigente não conta.
 */
export function planoDosMeses<P extends PlanoDosMeses>(planos: readonly P[]): P | null {
  const porData = (a: string | null, b: string | null): number => (b ?? '').localeCompare(a ?? '')
  const emEdicao = planos
    .filter((p) => !p.is_baseline)
    .sort((a, b) => porData(a.created_at, b.created_at))[0]
  if (emEdicao) return emEdicao
  const referencia = planos
    .filter((p) => p.is_baseline && p.vigente_em)
    .sort((a, b) =>
      a.vigente !== b.vigente ? (a.vigente ? -1 : 1) : porData(a.vigente_em, b.vigente_em)
    )[0]
  return referencia ?? null
}

/** "aaaa-mm-dd" (ou "aaaa-mm") → ano e mês, sem passar por fuso horário. */
function lerData(iso: string | null | undefined): AncoraMeses | null {
  const m = /^(\d{4})-(\d{2})/.exec(iso ?? '')
  if (!m) return null
  const mes = Number(m[2])
  return mes >= 1 && mes <= 12 ? { ano: Number(m[1]), mes } : null
}

/** O mês do calendário do Mês 1: o mês do início do plano. */
export function ancoraDoPlano(
  plano: Pick<PlanoDosMeses, 'data_referencia_inicio'> | null | undefined
): AncoraMeses | null {
  return lerData(plano?.data_referencia_inicio)
}

/** Mês do calendário do mês `k` da obra (k = 1 é a âncora). */
export function mesDoCalendario(k: number, ancora: AncoraMeses): AncoraMeses {
  const i = ancora.mes - 1 + (k - 1)
  return { ano: ancora.ano + Math.floor(i / 12), mes: (((i % 12) + 12) % 12) + 1 }
}

/** "nov/26": o mês do calendário do mês `k` da obra; `null` sem âncora. */
export function calendarioDoMes(k: number, ancora: AncoraMeses | null): string | null {
  if (!ancora) return null
  const c = mesDoCalendario(k, ancora)
  return `${ABREV[c.mes - 1]}/${String(c.ano % 100).padStart(2, '0')}`
}

/** "Mês 1 · nov/26" na tela; sem âncora, "Mês 1". */
export function rotuloMes(k: number, ancora: AncoraMeses | null): string {
  const cal = calendarioDoMes(k, ancora)
  return cal ? `Mês ${k} · ${cal}` : `Mês ${k}`
}

/**
 * "Mês 1 (nov/26)" no cabeçalho da planilha. A leitura descarta o que está entre parênteses, então o arquivo
 * continua valendo se o plano mudar de data.
 */
export function rotuloMesPlanilha(k: number, ancora: AncoraMeses | null): string {
  const cal = calendarioDoMes(k, ancora)
  return cal ? `Mês ${k} (${cal})` : `Mês ${k}`
}

/**
 * Quantos meses do calendário vão do mês de `inicio` ao mês de `fim`, contando os dois (mesma conta do banco),
 * entre 1 e 120. `null` sem as duas datas ou com o fim antes do início.
 */
export function mesesEntre(
  inicio: string | null | undefined,
  fim: string | null | undefined
): number | null {
  const a = lerData(inicio)
  const b = lerData(fim)
  if (!a || !b || (fim ?? '') < (inicio ?? '')) return null
  const n = (b.ano - a.ano) * 12 + (b.mes - a.mes) + 1
  return Math.min(MAX_MESES, Math.max(1, n))
}

/** O mês da obra (1, 2, …) em que cai a data; 0 ou negativo antes do Mês 1. `null` sem âncora ou data. */
export function mesDaObra(
  data: string | null | undefined,
  ancora: AncoraMeses | null
): number | null {
  const d = lerData(data)
  if (!d || !ancora) return null
  return (d.ano - ancora.ano) * 12 + (d.mes - ancora.mes) + 1
}
