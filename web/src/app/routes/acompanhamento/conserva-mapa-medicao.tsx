import type { ReactNode } from 'react'
import { RequireObra } from '@/components/layout/RequireObra'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireConserva } from '@/features/conserva/components/RequireConserva'
import { MapaRodovia } from '@/features/conserva/mapa/components/MapaRodovia'
import { PaginaMedicao } from '@/features/conserva/medicao/components/PaginaMedicao'

/**
 * Mapa da rodovia: o local em faixas de km × lados (dias desde a última execução, % coberto da memória de
 * quantidades, reincidência), os totais por lado e os pontos de demanda agrupados.
 */
export function AcompanhamentoConservaMapaPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Mapa da rodovia">
      <RequireObra pageTitle="Mapa da rodovia">
        <RequireConserva titulo="Mapa da rodovia">
          <MapaRodovia />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}

/**
 * Medição do contrato: as medições por período, o boletim (quantidade, preço vigente e valor por serviço), fechar e
 * reabrir, e o boletim em planilha e PDF. O cliente da obra lê as medições fechadas.
 */
export function AcompanhamentoConservaMedicaoPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio', 'cliente']} pageTitle="Medição">
      <RequireObra pageTitle="Medição">
        <RequireConserva titulo="Medição">
          <PaginaMedicao />
        </RequireConserva>
      </RequireObra>
    </RequireRole>
  )
}
