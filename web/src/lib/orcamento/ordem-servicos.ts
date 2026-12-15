import { compararCodigo } from '@/lib/ordenar-codigo'

/**
 * Ordem única dos serviços da obra (migração 0118): `item_orcamentario.ordem` do serviço, mantida pelo banco pela
 * EAP da planilha de venda (ou escolhida à mão, com a ordem manual da obra). Empatados ou sem ordem, vale o código em
 * ordem natural. Toda lista de serviços do web usa estas funções, não uma ordenação própria.
 */
export interface ComOrdemServico {
  ordem?: number | null
  codigo?: string | null
}

const SEM_ORDEM = Number.MAX_SAFE_INTEGER

function ordemDe(o: number | null | undefined): number {
  return o != null && o > 0 ? o : SEM_ORDEM
}

/** Compara dois serviços pela ordem única. */
export function compararServicos(a: ComOrdemServico, b: ComOrdemServico): number {
  return ordemDe(a.ordem) - ordemDe(b.ordem) || compararCodigo(a.codigo, b.codigo)
}

/** Ordena uma cópia da lista pela ordem única. */
export function ordenarServicos<T extends ComOrdemServico>(lista: readonly T[]): T[] {
  return [...lista].sort(compararServicos)
}

/** Posição de cada serviço da obra (id do item `servico_grupo` → ordem) e de cada composição usada por ele. */
export interface MapaOrdemServicos {
  porItem: Map<string, number>
  /** composição do catálogo (`servico.id`) → menor ordem entre os serviços que a usam */
  porComposicao: Map<string, number>
}

export interface LinhaOrdemServico {
  id: string
  servico_id?: string | null
  ordem?: number | null
}

export function montarMapaOrdem(linhas: readonly LinhaOrdemServico[]): MapaOrdemServicos {
  const porItem = new Map<string, number>()
  const porComposicao = new Map<string, number>()
  for (const l of linhas) {
    const o = ordemDe(l.ordem)
    porItem.set(l.id, o)
    if (l.servico_id) {
      const atual = porComposicao.get(l.servico_id)
      if (atual == null || o < atual) porComposicao.set(l.servico_id, o)
    }
  }
  return { porItem, porComposicao }
}

/**
 * Comparador para linhas que não trazem a ordem do serviço (views, agregados): busca a posição pelo id do serviço
 * no mapa e desempata pelo código.
 */
export function compararPorMapa<T>(
  mapa: Map<string, number> | undefined,
  id: (x: T) => string | null | undefined,
  codigo: (x: T) => string | null | undefined
): (a: T, b: T) => number {
  return (a, b) => {
    const ia = id(a)
    const ib = id(b)
    const oa = (ia && mapa?.get(ia)) || SEM_ORDEM
    const ob = (ib && mapa?.get(ib)) || SEM_ORDEM
    return oa - ob || compararCodigo(codigo(a), codigo(b))
  }
}

/** A lista com o item da posição `de` levado para a posição `para` (índices a partir de 0). */
export function moverNaLista<T>(lista: readonly T[], de: number, para: number): T[] {
  const out = [...lista]
  if (de < 0 || de >= out.length) return out
  const [x] = out.splice(de, 1)
  out.splice(Math.max(0, Math.min(para, out.length)), 0, x!)
  return out
}
