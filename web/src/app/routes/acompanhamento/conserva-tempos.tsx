import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { PaginaTempoExecucao } from '@/features/conserva/execucao/components/PaginaTempoExecucao'
import { RequireExecucao } from '@/features/conserva/execucao/components/RequireExecucao'

/**
 * Tempo de execução das tarefas da obra de conserva: o que as equipes iniciaram no app, com o tempo efetivo, as
 * pausas e a produção. Só para a empresa com a tarefa em andamento ligada.
 */
export function AcompanhamentoConservaTemposPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Tempo de execução">
      <RequireObra pageTitle="Tempo de execução">
        <RequireConserva titulo="Tempo de execução">
          <RequireExecucao>
            <PaginaTempoExecucao />
          </RequireExecucao>
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
