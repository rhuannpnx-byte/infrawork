import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { LancamentosConserva } from '@/features/conserva/components/LancamentosConserva'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { PainelDemandas } from '@/features/conserva/demandas/components/PainelDemandas'
import { PaginaFila } from '@/features/conserva/fila/components/PaginaFila'
import { ProgramacaoSemanal } from '@/features/conserva/programacao/components/ProgramacaoSemanal'

const PAPEIS = ['god', 'adm', 'engenheiro', 'apoio'] as const

/** Lançamentos da obra de conserva: por frente, no layout da planilha de produção do contrato. */
export function AcompanhamentoConservaPage(): ReactNode {
  return (
    <RequireRole allow={[...PAPEIS]} pageTitle="Lançamentos da conserva">
      <RequireObra pageTitle="Lançamentos da conserva">
        <RequireConserva titulo="Lançamentos da conserva">
          <LancamentosConserva />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}

/** Demandas do cliente: prazos, itens, atendimento, importação da planilha do fiscal e a resposta. */
export function AcompanhamentoConservaDemandasPage(): ReactNode {
  return (
    <RequireRole allow={[...PAPEIS]} pageTitle="Demandas do cliente">
      <RequireObra pageTitle="Demandas do cliente">
        <RequireConserva titulo="Demandas do cliente">
          <PainelDemandas />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}

/** Programação semanal: o que cada frente faz na semana, para o centro de operação, e o programado × executado. */
export function AcompanhamentoConservaProgramacaoPage(): ReactNode {
  return (
    <RequireRole allow={[...PAPEIS]} pageTitle="Programação semanal">
      <RequireObra pageTitle="Programação semanal">
        <RequireConserva titulo="Programação semanal">
          <ProgramacaoSemanal />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}

/** Fila das equipes: o que cada equipe tem para fazer, na ordem do app, e a prioridade dada pelo escritório. */
export function AcompanhamentoConservaFilaPage(): ReactNode {
  return (
    <RequireRole allow={[...PAPEIS]} pageTitle="Fila das equipes">
      <RequireObra pageTitle="Fila das equipes">
        <RequireConserva titulo="Fila das equipes">
          <PaginaFila />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
