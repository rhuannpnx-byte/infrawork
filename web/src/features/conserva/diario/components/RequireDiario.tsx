import type { ReactNode } from 'react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { Carregando } from '@/components/ui/estado'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useModalidadeObra } from '../../hooks'
import { useObraTemDiario } from '../hooks'

/**
 * O diário vale para qualquer obra, mas a tela fica na conserva por enquanto: abre na obra de conserva (empresa com a
 * capacidade e obra nessa modalidade) e em qualquer obra que já tenha diário (feito pelo assistente, por exemplo) —
 * a mesma régua do alerta diario_pendente. O menu mostra a entrada só na conserva; a rota abre pelo endereço.
 */
export function RequireDiario({ children }: { children: ReactNode }): ReactNode {
  const { obraId } = useCurrentScope()
  const capacidades = useCapacidadesDoEscopo()
  const modalidade = useModalidadeObra(obraId)
  const existe = useObraTemDiario(obraId)
  if (!capacidades || modalidade.isLoading || existe.isLoading)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Diário de obra" />
        <Carregando texto="Conferindo a obra…" className="m-5" />
      </div>
    )
  if ((capacidades.conserva && modalidade.data === 'conserva') || existe.data)
    return <>{children}</>
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Diário de obra" />
      <EmptyState
        icon="notebook-pen"
        title="Esta obra ainda não tem diário"
        description="Por enquanto, a tela do diário de obra fica na obra de conserva. Em outra obra, ela abre depois que o primeiro diário for feito (pelo assistente do InfraWork, por exemplo)."
      />
    </div>
  )
}
