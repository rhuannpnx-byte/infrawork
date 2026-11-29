import { Aviso } from '@/features/carreteiroSiga/Aviso'

/** O que a obra em simulação faz com a parte diária: dito no topo da lista do módulo e na revisão. */
export const TEXTO_SIMULACAO_PD =
  'Simulação: a parte diária é conferida pelo SIGA, mas não é gravada lá.'

export const PARTE_DIARIA_NAO_LIGADA = 'A Parte Diária desta obra ainda não está ligada'

export function AvisoSimulacaoPD({ className }: { className?: string }) {
  return (
    <Aviso tom="info" className={className}>
      <p>{TEXTO_SIMULACAO_PD}</p>
    </Aviso>
  )
}
