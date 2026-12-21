import type { ReactNode } from 'react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'

/**
 * A página "Tempo de execução" confere a capacidade da empresa (o menu esconde, mas a rota abre por endereço ou pela
 * aba guardada). Fica dentro de `RequireConserva`, que já esperou as capacidades e conferiu a obra.
 */
export function RequireExecucao({ children }: { children: ReactNode }): ReactNode {
  const capacidades = useCapacidadesDoEscopo()
  if (capacidades && !capacidades.execucao_tarefas)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Tempo de execução" />
        <EmptyState
          icon="timer"
          title="Tempo de execução não habilitado"
          description="A empresa não tem a tarefa em andamento e o tempo de execução ligados. Fale com o suporte do sistema para habilitar."
        />
      </div>
    )
  return <>{children}</>
}
