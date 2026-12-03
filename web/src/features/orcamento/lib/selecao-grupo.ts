/**
 * Seleção por grupo na planilha de venda: marcar uma etapa marca tudo o que está dentro dela (filhos, netos…),
 * para agrupar de uma vez as receitas do grupo num serviço. A mesma regra serve ao MCP (agrupadores.alocar com
 * etapa_ids).
 */
export interface NoPlanilha {
  id: string
  parent_id: string | null
  tipo: string
}

interface Opcoes<N extends NoPlanilha> {
  /** O item pode ser marcado por este usuário (editar a planilha ou agrupar a receita). */
  selecionavel: (n: N) => boolean
  /**
   * Filtro da planilha (null = sem filtro). Com filtro, o grupo leva só as receitas que passam nele: a etapa e as
   * subetapas ficam de fora, para "Excluir" não apagar junto o que o filtro escondeu.
   */
  passaFiltro: ((n: N) => boolean) | null
}

function filhosPorPai<N extends NoPlanilha>(itens: N[]): Map<string, N[]> {
  const m = new Map<string, N[]>()
  for (const n of itens) {
    if (!n.parent_id) continue
    const l = m.get(n.parent_id)
    if (l) l.push(n)
    else m.set(n.parent_id, [n])
  }
  return m
}

/** Para cada etapa, os ids que marcá-la seleciona (a própria etapa, se couber, e o que está dentro dela). */
export function idsPorGrupo<N extends NoPlanilha>(itens: N[], o: Opcoes<N>): Map<string, string[]> {
  const filhos = filhosPorPai(itens)
  const ids = new Set(itens.map((n) => n.id))
  const out = new Map<string, string[]>()
  const visitar = (etapa: N): string[] => {
    const lista: string[] = []
    if (!o.passaFiltro && o.selecionavel(etapa)) lista.push(etapa.id)
    for (const f of filhos.get(etapa.id) ?? []) {
      if (f.tipo === 'etapa') {
        for (const id of visitar(f)) lista.push(id)
      } else if (o.selecionavel(f) && (!o.passaFiltro || o.passaFiltro(f))) {
        lista.push(f.id)
      }
    }
    out.set(etapa.id, lista)
    return lista
  }
  for (const n of itens)
    if (n.tipo === 'etapa' && (!n.parent_id || !ids.has(n.parent_id))) visitar(n)
  return out
}

/** Tudo o que o "selecionar todos" marca: o que pode ser marcado e, com filtro, só as receitas que passam nele. */
export function idsSelecionaveis<N extends NoPlanilha>(itens: N[], o: Opcoes<N>): string[] {
  return itens
    .filter(
      (n) => o.selecionavel(n) && (!o.passaFiltro || (n.tipo !== 'etapa' && o.passaFiltro(n)))
    )
    .map((n) => n.id)
}

/** Situação da caixa de um grupo: nenhum, alguns ou todos os seus ids marcados. */
export function estadoDoGrupo(
  grupo: readonly string[],
  marcados: ReadonlySet<string>
): 'none' | 'some' | 'all' {
  let n = 0
  for (const id of grupo) if (marcados.has(id)) n++
  return n === 0 ? 'none' : n === grupo.length ? 'all' : 'some'
}

/** Marca o grupo inteiro ou, se ele já está todo marcado, desmarca. */
export function alternarGrupo(
  grupo: readonly string[],
  marcados: ReadonlySet<string>
): Set<string> {
  const next = new Set(marcados)
  if (grupo.length > 0 && estadoDoGrupo(grupo, marcados) === 'all')
    for (const id of grupo) next.delete(id)
  else for (const id of grupo) next.add(id)
  return next
}

/** Receitas que estão dentro das etapas informadas (em qualquer nível), sem repetir. */
export function receitasDentro<N extends NoPlanilha>(
  itens: N[],
  etapaIds: Iterable<string>
): string[] {
  const grupos = idsPorGrupo(itens, {
    selecionavel: (n) => n.tipo === 'receita',
    passaFiltro: null
  })
  const tipo = new Map(itens.map((n) => [n.id, n.tipo]))
  const out = new Set<string>()
  for (const e of etapaIds) {
    if (tipo.get(e) === 'receita') {
      out.add(e)
      continue
    }
    for (const id of grupos.get(e) ?? []) out.add(id)
  }
  return [...out]
}
