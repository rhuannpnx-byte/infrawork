/**
 * PI e PR da planilha orçamentária (migração 0121): PI = venda a preços iniciais (o preço de antes do primeiro
 * reajuste aplicado, lido de `vw_receita_preco_inicial`), PR = venda atual − PI.
 */

/** A obra tem reajuste aplicado que muda a venda (PR diferente de zero). */
export function temReajuste(vendaPr: number): boolean {
  return Math.abs(vendaPr) >= 0.005
}

export interface NoVenda {
  id: string
  tipo: string
  venda_total_calc: number | null
  children: NoVenda[]
}

/**
 * Venda a PI de um item da planilha: a soma das receitas abaixo dele (ou dele mesmo, se for receita). Receita sem
 * linha no mapa (sem preço inicial lido) entra pela venda atual, como se não tivesse reajuste.
 */
export function vendaPiDoItem(no: NoVenda, piPorReceita: Map<string, number>): number {
  if (no.tipo === 'receita') return piPorReceita.get(no.id) ?? Number(no.venda_total_calc ?? 0)
  return no.children.reduce((a, f) => a + vendaPiDoItem(f, piPorReceita), 0)
}
