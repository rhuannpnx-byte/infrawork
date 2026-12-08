import { useMemo } from 'react'
import { create } from 'zustand'
import { useObraStore } from '@/stores/obra-store'

export type PeriodoPreset = '7d' | '30d' | '90d' | 'custom'

export interface DashboardFiltros {
  periodo: PeriodoPreset
  /** Custom range — usado quando periodo='custom' */
  data_de: string | null
  data_ate: string | null
  /** ID do item_orcamentario (servico_grupo) selecionado para drill-down */
  servico_item_id: string | null
}

interface DashboardFiltrosStore extends DashboardFiltros {
  setPeriodo: (p: PeriodoPreset) => void
  setCustomRange: (de: string | null, ate: string | null) => void
  setServicoItem: (id: string | null) => void
  reset: () => void
}

const initial: DashboardFiltros = {
  periodo: '30d',
  data_de: null,
  data_ate: null,
  servico_item_id: null
}

export const useDashboardFiltrosStore = create<DashboardFiltrosStore>((set) => ({
  ...initial,
  setPeriodo: (p) =>
    set((s) => ({
      periodo: p,
      // mantém custom range se selecionar custom; senão limpa
      data_de: p === 'custom' ? s.data_de : null,
      data_ate: p === 'custom' ? s.data_ate : null
    })),
  setCustomRange: (de, ate) => set({ periodo: 'custom', data_de: de, data_ate: ate }),
  setServicoItem: (id) => set({ servico_item_id: id }),
  reset: () => set(initial)
}))

export function periodoDias(p: PeriodoPreset): number {
  switch (p) {
    case '7d':
      return 7
    case '30d':
      return 30
    case '90d':
      return 90
    default:
      return 30
  }
}

// ids de serviço são da obra: ao trocar de obra o filtro volta ao padrão
useObraStore.subscribe((s, antes) => {
  if (s.currentObraId !== antes.currentObraId) useDashboardFiltrosStore.getState().reset()
})

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A janela do período escolhido (o mesmo no Dashboard, no Previsto e realizado e na Performance). */
export function janelaDoPeriodo(
  periodo: PeriodoPreset,
  dataDe: string | null,
  dataAte: string | null
): { dias: number; de: string; ate: string } {
  if (periodo === 'custom' && dataDe && dataAte) {
    const a = new Date(dataDe + 'T00:00:00')
    const b = new Date(dataAte + 'T00:00:00')
    const dias = Math.max(1, Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1)
    return { dias, de: dataDe, ate: dataAte }
  }
  const dias = periodoDias(periodo)
  const fim = new Date()
  fim.setHours(0, 0, 0, 0)
  const ini = new Date(fim)
  ini.setDate(ini.getDate() - dias + 1)
  return { dias, de: isoLocal(ini), ate: isoLocal(fim) }
}

/** O período escolhido, o mesmo no Dashboard, no Previsto e realizado e na Performance. */
export function useJanelaAcompanhamento(): { dias: number; de: string; ate: string } {
  const periodo = useDashboardFiltrosStore((s) => s.periodo)
  const dataDe = useDashboardFiltrosStore((s) => s.data_de)
  const dataAte = useDashboardFiltrosStore((s) => s.data_ate)
  return useMemo(() => janelaDoPeriodo(periodo, dataDe, dataAte), [periodo, dataDe, dataAte])
}
