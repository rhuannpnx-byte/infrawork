/**
 * A conta das taxas do orçamento, num ponto só (a mesma do banco: `public.taxas_valor`).
 *
 * Cada taxa (tabela `encargos_sociais_regime`) tem componentes livres, cada um com o percentual e a base:
 *   - sobre a venda (ISS, PIS, COFINS…): percentual × venda;
 *   - sobre o custo (administração central, por exemplo): percentual × custo.
 * taxas = venda × total sobre a venda + custo × total sobre o custo, e o lucro = venda − custo − taxas.
 * O custo é o que entra no lucro: o dos serviços da planilha, com o indireto ligado a eles.
 *
 * Os percentuais são guardados como fração (0,05 = 5%), como no banco.
 */

export type BaseTaxa = 'venda' | 'custo'

export interface ComponenteTaxa {
  nome: string
  /** Fração: 0,05 = 5%. */
  perc: number
  base: BaseTaxa
}

/** Totais de uma taxa, em fração. */
export interface AliquotasTaxa {
  venda: number
  custo: number
}

export const SEM_TAXAS: AliquotasTaxa = { venda: 0, custo: 0 }

/** Campos de uma taxa que a conta usa (o que vem do banco; as colunas fixas são da versão antiga). */
export interface TaxaParaConta {
  componentes?: unknown
  total_perc_calc?: number | string | null
  total_custo_perc_calc?: number | string | null
  iss_perc?: number | string | null
  pis_perc?: number | string | null
  cofins_perc?: number | string | null
  csll_perc?: number | string | null
  irpj_perc?: number | string | null
  cprb_perc?: number | string | null
  outros_perc?: number | string | null
}

/** As colunas fixas da versão antiga, na ordem em que viram componentes (todas sobre a venda). */
export const COMPONENTES_LEGADOS = [
  ['iss_perc', 'ISS'],
  ['pis_perc', 'PIS'],
  ['cofins_perc', 'COFINS'],
  ['csll_perc', 'CSLL'],
  ['irpj_perc', 'IRPJ'],
  ['cprb_perc', 'CPRB'],
  ['outros_perc', 'Outros']
] as const

const num = (v: unknown): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/** Lê a lista de componentes gravada (jsonb), ignorando o que não tiver a forma certa. */
export function lerComponentes(v: unknown): ComponenteTaxa[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => ({
      nome: String(c.nome ?? '').trim(),
      perc: num(c.perc),
      base: (c.base === 'custo' ? 'custo' : 'venda') as BaseTaxa
    }))
    .filter((c) => c.nome !== '')
}

/** Componentes da taxa: a lista gravada ou, numa taxa antiga, as colunas fixas que têm valor. */
export function componentesDaTaxa(t: TaxaParaConta | null | undefined): ComponenteTaxa[] {
  if (!t) return []
  const lista = lerComponentes(t.componentes)
  if (lista.length > 0) return lista
  return COMPONENTES_LEGADOS.filter(([col]) => num(t[col]) > 0).map(([col, nome]) => ({
    nome,
    perc: num(t[col]),
    base: 'venda' as BaseTaxa
  }))
}

/** Soma dos componentes por base. */
export function somarComponentes(lista: readonly ComponenteTaxa[]): AliquotasTaxa {
  return lista.reduce(
    (s, c) =>
      c.base === 'custo' ? { ...s, custo: s.custo + c.perc } : { ...s, venda: s.venda + c.perc },
    { venda: 0, custo: 0 }
  )
}

/** Totais da taxa (os calculados pelo banco; sem eles, a soma dos componentes). Sem taxa, zero. */
export function aliquotasDaTaxa(t: TaxaParaConta | null | undefined): AliquotasTaxa {
  if (!t) return SEM_TAXAS
  if (t.total_perc_calc != null || t.total_custo_perc_calc != null)
    return { venda: num(t.total_perc_calc), custo: num(t.total_custo_perc_calc) }
  return somarComponentes(componentesDaTaxa(t))
}

/** Valor das taxas: venda × total sobre a venda + custo × total sobre o custo. */
export function valorDasTaxas(venda: number, custo: number, a: AliquotasTaxa): number {
  return venda * a.venda + custo * a.custo
}

/** Lucro: venda − custo − taxas. */
export function lucroComTaxas(venda: number, custo: number, a: AliquotasTaxa): number {
  return venda - custo - valorDasTaxas(venda, custo, a)
}

/** Margem (fração) sobre a venda; sem venda, null. */
export function margemComTaxas(venda: number, custo: number, a: AliquotasTaxa): number | null {
  return venda > 0 ? lucroComTaxas(venda, custo, a) / venda : null
}

interface ComVigencia {
  ativo: boolean
  vigencia_inicio: string | null
  vigencia_fim: string | null
  created_at?: string | null
}

/**
 * A taxa que vale na data (padrão: hoje): ativa, com a vigência incluindo a data; entre várias, a de início mais
 * recente (sem início fica por último) e, no empate, a criada por último. A mesma regra do banco
 * (`public.taxa_vigente`).
 */
export function taxaVigente<T extends ComVigencia>(taxas: readonly T[], data?: string): T | null {
  const dia = data ?? new Date().toISOString().slice(0, 10)
  const valem = taxas.filter(
    (t) =>
      t.ativo &&
      (t.vigencia_inicio == null || t.vigencia_inicio <= dia) &&
      (t.vigencia_fim == null || t.vigencia_fim >= dia)
  )
  const criada = (t: T): string => t.created_at ?? ''
  valem.sort((a, b) => {
    if (a.vigencia_inicio !== b.vigencia_inicio) {
      if (a.vigencia_inicio == null) return 1
      if (b.vigencia_inicio == null) return -1
      return a.vigencia_inicio < b.vigencia_inicio ? 1 : -1
    }
    return criada(a) === criada(b) ? 0 : criada(a) < criada(b) ? 1 : -1
  })
  return valem[0] ?? null
}

const pct = (f: number): string =>
  (f * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "8,65% da venda + 4,00% do custo" (só as partes que existem; sem taxa, "sem taxas"). */
export function descreverAliquotas(a: AliquotasTaxa): string {
  const partes = [
    a.venda > 0 ? `${pct(a.venda)}% da venda` : null,
    a.custo > 0 ? `${pct(a.custo)}% do custo` : null
  ].filter(Boolean)
  return partes.length ? partes.join(' + ') : 'sem taxas'
}

/** Erro da lista de componentes (para o formulário), ou null. */
export function erroDosComponentes(lista: readonly ComponenteTaxa[]): string | null {
  if (lista.length > 30) return 'No máximo 30 componentes.'
  const nomes = new Set<string>()
  for (const c of lista) {
    const nome = c.nome.trim()
    if (!nome) return 'Todo componente precisa de nome.'
    if (nome.length > 60) return `O nome "${nome.slice(0, 20)}…" passa de 60 caracteres.`
    const chave = `${nome.toLocaleLowerCase('pt-BR')}|${c.base}`
    if (nomes.has(chave)) return `"${nome}" aparece duas vezes sobre a mesma base.`
    nomes.add(chave)
    if (!Number.isFinite(c.perc) || c.perc < 0 || c.perc > 1)
      return `O percentual de "${nome}" precisa estar entre 0% e 100%.`
  }
  return null
}
