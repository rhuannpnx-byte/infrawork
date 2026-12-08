import { type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Segmentado } from '@/components/ui/segmentado'
import { FiltroUnico } from '@/components/ui/filtros'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { useDashboardFiltrosStore } from '@/features/acompanhamento/stores/dashboard-filtros'

/**
 * Barra fixa do acompanhamento: o período (7, 30, 90 dias ou outro) e, quando a tela pede, o serviço. O estado é
 * compartilhado entre as telas: quem escolhe o período no Dashboard encontra o mesmo na Performance.
 */
export function BarraPeriodo({
  servicos,
  todos = 'Todos os serviços',
  semTodos = false,
  servicoPadrao = null
}: {
  /** a lista de serviços do filtro; sem ela, só o período */
  servicos?: { valor: string; rotulo: string }[]
  todos?: string
  /** a tela precisa de um serviço (Performance): sem a opção "todos" e sem o botão Limpar */
  semTodos?: boolean
  /** o serviço mostrado quando nenhum foi escolhido (só com semTodos); não muda a escolha das outras telas */
  servicoPadrao?: string | null
}): ReactNode {
  const periodo = useDashboardFiltrosStore((s) => s.periodo)
  const setPeriodo = useDashboardFiltrosStore((s) => s.setPeriodo)
  const dataDe = useDashboardFiltrosStore((s) => s.data_de)
  const dataAte = useDashboardFiltrosStore((s) => s.data_ate)
  const setCustomRange = useDashboardFiltrosStore((s) => s.setCustomRange)
  const servicoItemId = useDashboardFiltrosStore((s) => s.servico_item_id)
  const setServicoItem = useDashboardFiltrosStore((s) => s.setServicoItem)
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-bg px-5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-text-muted">Período</span>
        <Segmentado
          rotulo="Período"
          tamanho="sm"
          valor={periodo === 'custom' ? null : periodo}
          aoMudar={setPeriodo}
          opcoes={[
            { valor: '7d', rotulo: '7 dias' },
            { valor: '30d', rotulo: '30 dias' },
            { valor: '90d', rotulo: '90 dias' }
          ]}
        />
        <DateRangePopover
          from={periodo === 'custom' ? dataDe : null}
          to={periodo === 'custom' ? dataAte : null}
          onChange={(de, ate) => {
            if (de || ate) setCustomRange(de, ate)
            else setPeriodo('30d')
          }}
          placeholder="Outro período"
        />
      </div>
      {servicos ? (
        <>
          <FiltroUnico
            rotulo="Serviço"
            todos={todos}
            opcoes={servicos}
            valor={servicoItemId ?? (semTodos ? servicoPadrao : null)}
            aoMudar={setServicoItem}
            semTodos={semTodos}
          />
          {servicoItemId && !semTodos ? (
            <Button variant="ghost" size="sm" onClick={() => setServicoItem(null)}>
              <X size={12} /> Limpar
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
