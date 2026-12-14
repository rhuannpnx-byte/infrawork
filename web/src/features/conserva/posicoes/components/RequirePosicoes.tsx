import type { ReactNode } from 'react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'

/**
 * A página Posições confere a capacidade da empresa (o menu esconde, mas a rota abre por endereço ou pela aba
 * guardada). Fica dentro de `RequireConserva`, que já esperou as capacidades e conferiu a obra.
 */
export function RequirePosicoes({ children }: { children: ReactNode }): ReactNode {
  const capacidades = useCapacidadesDoEscopo()
  if (capacidades && !capacidades.posicao_aparelhos)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Posições" />
        <EmptyState
          icon="locate-fixed"
          title="Posição dos aparelhos não habilitada"
          description="A empresa não tem a posição dos aparelhos ligada. Fale com o suporte do sistema para habilitar."
        />
      </div>
    )
  return <>{children}</>
}
