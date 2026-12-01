import type { ReactNode } from 'react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { Carregando } from '@/components/ui/estado'
import { Button } from '@/components/ui/button'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { useAuthStore } from '@/stores/auth-store'
import { useModalidadeObra } from '../hooks'

/**
 * As telas da conserva conferem a capacidade da empresa e a modalidade da obra (o menu esconde, mas a rota abre
 * por endereço ou pela aba guardada).
 */
export function RequireConserva({
  titulo,
  children
}: {
  titulo: string
  children: ReactNode
}): ReactNode {
  const { obraId } = useCurrentScope()
  const capacidades = useCapacidadesDoEscopo()
  const modalidade = useModalidadeObra(obraId)
  const role = useAuthStore((s) => s.profile?.role ?? null)
  if (!capacidades || modalidade.isLoading)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={titulo} />
        <Carregando texto="Conferindo a obra…" className="m-5" />
      </div>
    )
  const bloqueio = !capacidades.conserva
    ? {
        titulo: 'Conserva não habilitada',
        texto:
          'A empresa não tem a conserva rodoviária ligada. Fale com o suporte do InfraWork para habilitar.'
      }
    : modalidade.data !== 'conserva'
      ? {
          titulo: 'Esta obra não é de conserva',
          texto:
            'As frentes de serviço e os lançamentos por medida são da obra de conserva. O administrador muda a modalidade da obra em Gerencial › Obras.'
        }
      : null
  if (bloqueio)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title={titulo} />
        <EmptyState
          icon="tractor"
          title={bloqueio.titulo}
          description={bloqueio.texto}
          action={
            capacidades.conserva && (role === 'god' || role === 'adm') ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigateActiveTab('/gerencial/obras')}
              >
                Abrir Gerencial › Obras
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  return <>{children}</>
}
