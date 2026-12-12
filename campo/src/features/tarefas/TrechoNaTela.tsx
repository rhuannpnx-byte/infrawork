import type { PrazoDoTrecho } from '@/features/programacao/regras'
import { cn } from '@/lib/cn'
import { textoDoAvanco } from './linhas'
import type { AvancoDoTrecho } from './regras'

const TOM_DO_PRAZO: Record<PrazoDoTrecho['tom'], string> = {
  normal: 'bg-on-surface/5 text-on-surface-dim',
  hoje: 'bg-warn/15 text-warn',
  passou: 'bg-bad/15 text-bad',
}

/** Até quando o trecho está programado ("até sexta"). */
export function SeloDoPrazoDoTrecho({
  prazo,
  className,
}: {
  prazo: PrazoDoTrecho
  className?: string
}) {
  return (
    <span
      className={cn('selo flex-shrink-0', TOM_DO_PRAZO[prazo.tom], className)}
      data-prazo={prazo.tom}
    >
      {prazo.texto}
    </span>
  )
}

/** A barra do avanço e, embaixo, "1,5 de 3,4 ha" e o percentual. Sem quantidade prevista, só o que foi lançado. */
export function AvancoDoTrechoNaTela({
  avanco,
  className,
}: {
  avanco: AvancoDoTrecho
  className?: string
}) {
  const pct = avanco.percentual
  if (pct == null && avanco.executado <= 0) return null
  return (
    <div className={className} data-testid="avanco-do-trecho" data-percentual={pct ?? undefined}>
      {pct != null && (
        <div
          className="h-2 w-full overflow-hidden rounded-sm bg-bg-elevated"
          role="img"
          aria-label={`Executado ${Math.round(pct)}%`}
        >
          <div
            className={cn('h-full rounded-sm', pct >= 99.95 ? 'bg-ok' : 'bg-accent')}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      <p className="tabular mt-1 flex items-baseline justify-between gap-2 text-sm text-on-surface">
        <span data-testid="avanco-em-quantidade">
          {textoDoAvanco(avanco)}
          {pct == null ? ' lançados' : ''}
        </span>
        {pct != null && <span className="font-semibold">{Math.round(pct)}%</span>}
      </p>
    </div>
  )
}
