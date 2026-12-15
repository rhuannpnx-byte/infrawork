import { normalizar } from '@/lib/texto/busca'

/**
 * Soma das linhas marcadas na planilha orçamentária: venda, custo e quantidade. Cada receita conta uma vez (marcar
 * uma etapa já marca as receitas de dentro dela) e a etapa em si não soma, para não contar o grupo duas vezes.
 * Quantidade só soma quando todas as receitas têm a mesma unidade (não se somam m², m³ e metros).
 */
export interface LinhaSomavel {
  tipo: string
  unidade: string | null
  quantidade: number | null
  venda_total_calc: number | null
  custo_total_calc: number | null
}

export interface SomaSelecao {
  receitas: number
  venda: number
  custo: number
  /** null quando as unidades são diferentes ou não há receita. */
  quantidade: number | null
  unidade: string | null
  unidadesDiferentes: boolean
}

/** Unidade para comparar: sem acento, minúscula, m³ = m3. */
export function chaveUnidade(u: string | null | undefined): string {
  return normalizar(u).replace(/³/g, '3').replace(/²/g, '2').replace(/\s+/g, '')
}

export function somarSelecao(linhas: readonly LinhaSomavel[]): SomaSelecao {
  const receitas = linhas.filter((l) => l.tipo === 'receita')
  let venda = 0
  let custo = 0
  let quantidade = 0
  let unidade: string | null = null
  const chaves = new Set<string>()
  for (const r of receitas) {
    venda += Number(r.venda_total_calc) || 0
    custo += Number(r.custo_total_calc) || 0
    quantidade += Number(r.quantidade) || 0
    chaves.add(chaveUnidade(r.unidade))
    unidade ??= r.unidade?.trim() || null
  }
  const unidadesDiferentes = chaves.size > 1
  return {
    receitas: receitas.length,
    venda,
    custo,
    quantidade: receitas.length > 0 && !unidadesDiferentes ? quantidade : null,
    unidade: unidadesDiferentes ? null : unidade,
    unidadesDiferentes
  }
}
