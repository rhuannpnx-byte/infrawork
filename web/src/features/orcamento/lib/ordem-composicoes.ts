import { compararPorMapa, compararServicos } from '@/lib/orcamento/ordem-servicos'

/** O que a lista de Composições precisa de cada linha para ordenar. */
export interface ComposicaoParaOrdenar {
  servico_id: string | null
  servico?: { codigo?: string | null; ordem?: number | null } | null
}

/**
 * Ordem da lista de Composições (0125). Com a ordem manual da obra, a posição gravada em `servico.ordem` (a
 * composição nova, ainda sem posição, vai ao fim pelo código). Sem ela, a ordem única dos serviços (0118): cada
 * composição na posição do primeiro serviço que a usa e as demais no fim, pelo código.
 */
export function ordenarComposicoes<T extends ComposicaoParaOrdenar>(
  lista: readonly T[],
  manual: boolean,
  porComposicao: Map<string, number>
): T[] {
  const cmp = manual
    ? (a: T, b: T): number =>
        compararServicos(
          { ordem: a.servico?.ordem, codigo: a.servico?.codigo },
          { ordem: b.servico?.ordem, codigo: b.servico?.codigo }
        )
    : compararPorMapa<T>(
        porComposicao,
        (c) => c.servico_id,
        (c) => c.servico?.codigo
      )
  return [...lista].sort(cmp)
}
