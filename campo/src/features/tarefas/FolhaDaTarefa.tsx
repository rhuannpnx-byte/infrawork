import { useId, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useFolha } from '@/features/common/useFolha'

/** Folha que sobe por cima da tela da tarefa (os detalhes do pedido, a lista de lançamentos). O corpo rola. */
export function FolhaDaTarefa({
  titulo,
  onDismiss,
  children,
  testId,
}: {
  titulo: string
  onDismiss: () => void
  children: ReactNode
  testId?: string
}) {
  const ref = useFolha<HTMLDivElement>(true, onDismiss)
  const id = useId()
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        data-testid={testId}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-center justify-between border-b border-border px-4 pb-2 pt-2">
          <h2 id={id} className="text-lg font-semibold text-on-surface">
            {titulo}
          </h2>
          <Button variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-3 pb-safe-plus-4">{children}</div>
      </div>
    </div>
  )
}
