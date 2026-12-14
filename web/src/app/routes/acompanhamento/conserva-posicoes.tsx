import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { PaginaPosicoes } from '@/features/conserva/posicoes/components/PaginaPosicoes'
import { RequirePosicoes } from '@/features/conserva/posicoes/components/RequirePosicoes'

/**
 * Posições da obra de conserva: o mapa com os aparelhos das equipes, as demandas e a programação, agora ou na
 * linha do tempo do período. Só para a empresa com a posição dos aparelhos ligada.
 */
export function AcompanhamentoConservaPosicoesPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Posições">
      <RequireObra pageTitle="Posições">
        <RequireConserva titulo="Posições">
          <RequirePosicoes>
            <PaginaPosicoes />
          </RequirePosicoes>
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
