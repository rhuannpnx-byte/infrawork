import { useLocation, useNavigate } from 'react-router-dom'

/** O que a navegação leva no estado para a tela aberta saber de onde veio. */
export interface Origem {
  origem?: string
}

/** A tela de onde esta foi aberta (o caminho), quando a navegação veio de dentro do app. */
export function useOrigem(): string | null {
  return (useLocation().state as Origem | null)?.origem ?? null
}

/**
 * A seta "Voltar" de uma tela aberta por outra. Aberta de dentro do app pela tela-mãe (`origem` igual a `destino`),
 * volta no histórico: a seta e o voltar do aparelho levam ao mesmo lugar e não sobra tela repetida na pilha. Sem
 * isso (endereço aberto direto, app reaberto, tela aberta por outro caminho), vai para a tela-mãe no lugar da atual.
 */
export function useVoltar(destino: string): () => void {
  const navigate = useNavigate()
  const origem = useOrigem()
  return () => (origem === destino ? navigate(-1) : navigate(destino, { replace: true }))
}
