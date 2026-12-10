import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { PainelConserva } from '@/features/conserva/painel/components/PainelConserva'

/**
 * Dashboard da obra de conserva: a programação semanal cumprida, o tempo de atendimento das demandas, o
 * deslocamento das equipes, as visitas que poderiam ser juntadas e o diagrama da rodovia, com um filtro só.
 */
export function AcompanhamentoConservaPainelPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Dashboard">
      <RequireObra pageTitle="Dashboard">
        <RequireConserva titulo="Dashboard">
          <PainelConserva />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
