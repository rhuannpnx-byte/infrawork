import type { ReactNode } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Faixa de aviso das telas do Carreteiro: recusa ou bloqueio (bad), atenção (warn) e informação (info). */
const TOM = {
  bad: { caixa: 'border-bad/40 bg-bad/10', icone: 'text-bad' },
  warn: { caixa: 'border-warn/50 bg-warn/10', icone: 'text-warn' },
  info: { caixa: 'border-info/40 bg-info/10', icone: 'text-info' },
} as const

export function Aviso({
  tom,
  titulo,
  children,
  className,
}: {
  tom: keyof typeof TOM
  titulo?: string
  children: ReactNode
  className?: string
}) {
  const Icone = tom === 'info' ? Info : AlertTriangle
  return (
    <div
      role={tom === 'bad' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-md border px-4 py-3',
        TOM[tom].caixa,
        className,
      )}
    >
      <Icone className={cn('mt-0.5 h-5 w-5 flex-shrink-0', TOM[tom].icone)} aria-hidden />
      <div className="min-w-0 flex-1 text-sm text-on-surface">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children}
      </div>
    </div>
  )
}

/** O que a obra em simulação faz com a ficha: dito no topo da lista do módulo e na revisão. */
export const TEXTO_SIMULACAO = 'Simulação: a ficha é conferida pelo SIGA, mas não é gravada lá.'

export function AvisoSimulacao({ className }: { className?: string }) {
  return (
    <Aviso tom="info" className={className}>
      <p>{TEXTO_SIMULACAO}</p>
    </Aviso>
  )
}
