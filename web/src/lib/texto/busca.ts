/**
 * Busca das listas e tabelas: sem diferenciar acento nem maiúsculas, e com várias palavras ("4011 escav" acha
 * "4011276 Escavação, carga e transporte"). Toda busca de tela passa por aqui, para valer a mesma regra em todas.
 */

/** Texto sem acento, em minúsculas e com os espaços juntados. */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Palavras da busca, já normalizadas (vazio = sem filtro). */
export function termosDaBusca(busca: string | null | undefined): string[] {
  return normalizar(busca).split(' ').filter(Boolean)
}

/**
 * Casa quando cada palavra digitada aparece em algum dos campos (código, nome, unidade...). Busca vazia casa
 * com tudo.
 */
export function casaBusca(
  busca: string | null | undefined,
  ...campos: ReadonlyArray<string | number | null | undefined>
): boolean {
  const termos = termosDaBusca(busca)
  if (!termos.length) return true
  const alvo = normalizar(campos.filter((c) => c != null && c !== '').join(' '))
  return termos.every((t) => alvo.includes(t))
}

/** Filtra uma lista pela busca, com os campos de cada item. */
export function filtrarPorBusca<T>(
  itens: readonly T[],
  busca: string | null | undefined,
  campos: (item: T) => ReadonlyArray<string | number | null | undefined>
): T[] {
  const termos = termosDaBusca(busca)
  if (!termos.length) return [...itens]
  return itens.filter((item) => {
    const alvo = normalizar(
      campos(item)
        .filter((c) => c != null && c !== '')
        .join(' ')
    )
    return termos.every((t) => alvo.includes(t))
  })
}
