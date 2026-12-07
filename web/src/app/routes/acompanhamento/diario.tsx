import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequirePermissao, RequireRole } from '@/components/layout/RequireRole'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { Carregando } from '@/components/ui/estado'
import { PaginaDiario } from '@/features/conserva/diario/components/PaginaDiario'
import { PaginaEnvioDiario } from '@/features/conserva/diario/components/PaginaEnvioDiario'
import { RequireDiario } from '@/features/conserva/diario/components/RequireDiario'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'

/**
 * Diário de obra (RDO): o mês com a situação de cada dia, o diário do dia (montado dos lançamentos, aprovado e
 * impresso) e o PDF do período. O cliente da obra lê os diários aprovados e baixa o PDF.
 */
export function AcompanhamentoConservaDiarioPage(): ReactNode {
  return (
    <RequireRole
      allow={['god', 'adm', 'engenheiro', 'apoio', 'cliente']}
      pageTitle="Diário de obra"
    >
      <RequireObra pageTitle="Diário de obra">
        <RequireDiario>
          <PaginaDiario />
        </RequireDiario>
      </RequireObra>
    </RequireRole>
  )
}

/** Só com a capacidade `diario_obra` (o conector do sistema de diário de obra). */
function RequireConectorDiario({ children }: { children: ReactNode }): ReactNode {
  const capacidades = useCapacidadesDoEscopo()
  if (!capacidades)
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Envio ao diário" />
        <Carregando texto="Conferindo a empresa…" className="m-5" />
      </div>
    )
  if (capacidades.diario_obra) return <>{children}</>
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Envio ao diário" />
      <EmptyState
        icon="book-up"
        title="Envio ao sistema de diário não habilitado"
        description="Esta empresa não usa um sistema de diário de obra externo. O diário de cada dia continua no Diário da obra, com o PDF."
      />
    </div>
  )
}

/**
 * Envio ao sistema de diário de obra: o relatório do dia como vai lá, para conferir e aprovar. O editor do
 * Acompanhamento aprova e envia; a obra precisa estar ligada a uma obra de lá.
 */
export function AcompanhamentoConservaDiarioEnvioPage(): ReactNode {
  return (
    <RequirePermissao modulo="acompanhamento" nivel="editar" pageTitle="Envio ao diário">
      <RequireObra pageTitle="Envio ao diário">
        <RequireConectorDiario>
          <RequireDiario>
            <PaginaEnvioDiario />
          </RequireDiario>
        </RequireConectorDiario>
      </RequireObra>
    </RequirePermissao>
  )
}
