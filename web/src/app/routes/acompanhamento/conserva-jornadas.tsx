import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { PaginaJornadas } from '@/features/conserva/jornada/components/PaginaJornadas'
import { RequireJornada } from '@/features/conserva/jornada/components/RequireJornada'

/**
 * Jornada das equipes da obra de conserva: quem abriu a jornada no app em cada dia, com a selfie e o efetivo
 * lançado. Só para a empresa com a abertura de jornada ligada.
 */
export function AcompanhamentoConservaJornadasPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Jornada das equipes">
      <RequireObra pageTitle="Jornada das equipes">
        <RequireConserva titulo="Jornada das equipes">
          <RequireJornada>
            <PaginaJornadas />
          </RequireJornada>
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
