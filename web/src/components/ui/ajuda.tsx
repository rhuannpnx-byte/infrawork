import { useId, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { Popover } from './popover'
import { cn } from '@/lib/utils'

/**
 * O botão (i) ao lado de um conceito: abre uma nota curta com o que ele é e como é contado. Abre por clique, toque,
 * Enter ou espaço; Esc fecha e devolve o foco. Use no lugar de legenda e de frase explicativa na tela.
 */
export function Ajuda({
  titulo,
  children,
  className
}: {
  /** O conceito, como aparece na tela ("Atraso previsto"). */
  titulo: string
  /** O texto da nota: uma ou duas frases. */
  children: ReactNode
  className?: string
}): ReactNode {
  const [aberto, setAberto] = useState(false)
  const id = useId()
  return (
    <Popover
      open={aberto}
      onOpenChange={setAberto}
      align="start"
      emLinha
      className="max-w-[320px] p-0"
      trigger={
        <button
          type="button"
          aria-label={`O que é ${titulo.toLowerCase()}`}
          aria-expanded={aberto}
          aria-controls={aberto ? id : undefined}
          onClick={() => setAberto((v) => !v)}
          className={cn(
            // 24 px: o alvo mínimo de toque e clique
            'inline-flex size-6 items-center justify-center rounded-full text-text-dim align-middle',
            'hover:text-text hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            className
          )}
        >
          <Info size={14} aria-hidden />
        </button>
      }
    >
      <div
        id={id}
        role="note"
        tabIndex={0}
        aria-label={titulo}
        className="px-3 py-2.5 text-sm text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <p className="mb-1 font-semibold text-text">{titulo}</p>
        <div className="space-y-1.5">{children}</div>
      </div>
    </Popover>
  )
}
