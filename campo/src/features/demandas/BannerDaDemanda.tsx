import { ClipboardCheck } from 'lucide-react'
import type { DemandaDaSessao } from '@/features/producao/producaoStore'

/** Na sessão de produção aberta por um item de demanda: para qual item são os lançamentos. */
export function BannerDaDemanda({
  demanda,
}: {
  demanda: Pick<DemandaDaSessao, 'rotulo' | 'resumo'>
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-md border border-accent-line bg-accent/10 px-3 py-2"
      data-testid="sessao-da-demanda"
    >
      <ClipboardCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="rotulo text-accent">Lançamento para a demanda</p>
        <p className="tabular text-sm font-semibold text-on-surface">{demanda.rotulo}</p>
        {demanda.resumo && <p className="text-xs text-on-surface-dim">{demanda.resumo}</p>}
        <p className="mt-0.5 text-xs text-on-surface-dim">
          O lançamento fica ligado ao item quando a sessão for finalizada.
        </p>
      </div>
    </div>
  )
}
