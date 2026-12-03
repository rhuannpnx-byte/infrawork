/**
 * Ordem natural de códigos (itens do orçamento, serviços, composições): os números contam pelo valor, não letra a
 * letra. Assim 1.2 vem antes de 1.10 e S99 antes de S100 — a comparação de texto pura dava 1, 10, 11, 2, 3…
 */
const COLADOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })

export function compararCodigo(a: string | null | undefined, b: string | null | undefined): number {
  return COLADOR.compare(a ?? '', b ?? '')
}
