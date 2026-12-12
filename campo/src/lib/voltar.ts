import { useLocation, useNavigate } from 'react-router-dom'

/** O que a navegação leva no estado para a tela aberta saber de onde veio. */
export interface Origem {
  origem?: string
  /** a tela de origem foi aberta pela entrada do app: duas voltas no histórico chegam à entrada */
  daEntrada?: boolean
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

/**
 * A seta "Voltar" de uma tela que mais de uma tela abre (a tarefa, aberta pela entrada do app, pela lista de demandas
 * ou pelo trecho programado que a atende): volta para a tela de onde veio, seja a tela-mãe ou uma das `outras`. Sem
 * origem conhecida (endereço aberto direto, app reaberto), vai para a tela-mãe no lugar da atual.
 */
export function useVoltarParaOrigem(destino: string, outras: readonly string[]): () => void {
  const navigate = useNavigate()
  const origem = useOrigem()
  return () =>
    origem != null && (origem === destino || outras.includes(origem))
      ? navigate(-1)
      : navigate(destino, { replace: true })
}

/**
 * "Voltar ao início" de uma tela aberta por outra que veio da entrada do app. Com a pilha conhecida, volta as duas
 * no histórico e não sobra tela para o voltar do aparelho; sem isso, a entrada entra no lugar da tela atual.
 */
export function useVoltarAoInicio(): () => void {
  const navigate = useNavigate()
  const estado = useLocation().state as Origem | null
  return () => (estado?.origem && estado.daEntrada ? navigate(-2) : navigate('/', { replace: true }))
}
