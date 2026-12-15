import type { ReactNode } from 'react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'

/**
 * A página "Jornada das equipes" confere a capacidade da empresa (o menu esconde, mas a rota abre por endereço ou
 * pela aba guardada). Fica dentro de `RequireConserva`, que já esperou as capacidades e conferiu a obra.
 */
export function RequireJornada({ children }: { children: ReactNode }): ReactNode {
  const capacidades = useCapacidadesDoEscopo()
  if (capacidades && !capacidades.jornada_equipes)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Jornada das equipes" />
        <EmptyState
          icon="user-check"
          title="Abertura de jornada não habilitada"
          description="A empresa não tem a abertura de jornada das equipes ligada. Fale com o suporte do sistema para habilitar."
        />
      </div>
    )
  return <>{children}</>
}
