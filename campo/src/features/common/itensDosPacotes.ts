import { contar } from '@/lib/texto'

/** O que um pacote do SIGA guardado tem, numa frase para a tela (as contagens ficam em `pacote_estado.itens`). */

/** "58 caminhões de 3 obras" */
export function itensDoCarreteiro(itens: Record<string, number> | null | undefined): string | null {
  if (!itens) return null
  return `${contar(itens.caminhoes ?? 0, 'caminhão', 'caminhões')} de ${contar(itens.obras ?? 0, 'obra', 'obras')}`
}

/** "116 equipamentos e 3 obras" */
export function itensDaParteDiaria(
  itens: Record<string, number> | null | undefined,
): string | null {
  if (!itens) return null
  return `${contar(itens.equipamentos ?? 0, 'equipamento', 'equipamentos')} e ${contar(itens.obras ?? 0, 'obra', 'obras')}`
}
