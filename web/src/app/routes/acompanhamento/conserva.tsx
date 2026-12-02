import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { CadastroConserva } from '@/features/conserva/components/CadastroConserva'
import { LancamentosConserva } from '@/features/conserva/components/LancamentosConserva'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'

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

/** Cadastro da obra de conserva: contratos, frentes, serviços e equipamentos. */
export function AcompanhamentoConservaCadastroPage(): ReactNode {
  return (
    <RequireRole allow={[...PAPEIS]} pageTitle="Cadastro da conserva">
      <RequireObra pageTitle="Cadastro da conserva">
        <RequireConserva titulo="Cadastro da conserva">
          <CadastroConserva />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
