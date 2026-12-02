import { AlarmClock, Clock } from 'lucide-react'
import { cn } from '@/lib/cn'
import type { PrazoRelativo } from './regras'

/** O prazo em contagem regressiva: vencido em vermelho, vencendo (6 h) em âmbar, no prazo discreto. */
export function PrazoSelo({ prazo, className }: { prazo: PrazoRelativo; className?: string }) {
  const Icone = prazo.tom === 'vencido' || prazo.tom === 'vencendo' ? AlarmClock : Clock
  return (
    <span
      className={cn(
        'selo tabular flex-shrink-0',
        prazo.tom === 'vencido'
          ? 'bg-bad/15 text-bad'
          : prazo.tom === 'vencendo'
            ? 'bg-warn/15 text-warn'
            : 'bg-on-surface/5 text-on-surface-dim',
        className,
      )}
      data-prazo={prazo.tom}
    >
      <Icone className="h-3 w-3" aria-hidden />
      {prazo.texto}
    </span>
  )
}
