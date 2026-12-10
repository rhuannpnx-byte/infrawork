import { type ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { PulseBlock } from '@/components/ui/PulseBlock'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { CadastroConserva } from '@/features/conserva/components/CadastroConserva'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { useModalidadeObra } from '@/features/conserva/hooks'
import { ParametrizacaoPagina } from '@/features/planejamento/components/parametrizacao/ParametrizacaoPagina'

/**
 * Parametrização da obra. Na obra comum, a dos serviços (como cada um é lançado); na obra de conserva, os contratos,
 * as frentes, os serviços com a forma de medir, os equipamentos, a memória de quantidades e os tipos de demanda.
 */
export function PlanejamentoParametrizacaoPage(): ReactNode {
  return (
    <RequireObra pageTitle="Parametrização">
      <Inner />
    </RequireObra>
  )
}

function Inner(): ReactNode {
  const scope = useCurrentScope()
  const modalidade = useModalidadeObra(scope.obraId)
  if (modalidade.isLoading) return <PulseBlock h={256} className="m-5" />
  if (modalidade.data === 'conserva')
    return (
      <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Parametrização">
        <RequireConserva titulo="Parametrização">
          <CadastroConserva />
        </RequireConserva>
      </RequireRole>
    )
  return <ParametrizacaoPagina obraId={scope.obraId!} />
}
