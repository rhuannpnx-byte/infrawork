import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { PaginaDiario } from '@/features/conserva/diario/components/PaginaDiario'
import { RequireDiario } from '@/features/conserva/diario/components/RequireDiario'

/**
 * Diário de obra (RDO): o mês com a situação de cada dia, o diário do dia (montado dos lançamentos, aprovado e
 * impresso) e o PDF do período. O cliente da obra lê os diários aprovados e baixa o PDF. Com o conector do sistema de
 * diário, quem edita o Acompanhamento tem também a aba do envio.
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
