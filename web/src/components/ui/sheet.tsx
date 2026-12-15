import { useRef, type ReactNode, type HTMLAttributes } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { normalizarRota } from '@/lib/tabelas/colunas-ajustaveis'
import { useLarguraGaveta } from '@/lib/gavetas/largura'
import { IconButton } from './IconButton'
import { AlcaGaveta } from './alca-gaveta'
import { useCamadaModal } from './camada-modal'
import { useAlteracaoNaoSalva } from '@/hooks/useAlteracaoNaoSalva'
import { confirmarDescarte } from '@/stores/alteracoes-nao-salvas'

interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  side?: 'right' | 'left'
  className?: string
  /**
   * Onde guardar a largura que o usuário escolher arrastando a borda. Padrão: a tela (a gaveta de cada tela
   * lembra a própria largura). Gaveta que abre em qualquer tela (Configurações) passa um nome fixo.
   */
  chaveLargura?: string
  /** Há algo digitado e não salvo: Esc, X e clique fora perguntam antes de fechar (como no Dialog). */
  sujo?: boolean
  /** O que tem alteração, para a pergunta. Padrão: "este painel". */
  rotuloSujo?: string
}

export function Sheet({
  open,
  onOpenChange,
  children,
  side = 'right',
  className,
  chaveLargura,
  sujo = false,
  rotuloSujo = 'este painel'
}: SheetProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  useAlteracaoNaoSalva(open && sujo, rotuloSujo)
  const tentarFechar = (): void => {
    if (!sujo) {
      onOpenChange(false)
      return
    }
    void confirmarDescarte([rotuloSujo]).then((ok) => {
      if (ok) onOpenChange(false)
    })
  }
  useCamadaModal(open, ref, { aoFechar: tentarFechar })
  const { largura, definir } = useLarguraGaveta(
    `gaveta:${chaveLargura ?? normalizarRota(window.location.pathname)}`
  )

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50"
      onClick={(e) => {
        if (e.target === e.currentTarget) tentarFechar()
      }}
    >
      <div
        className="absolute inset-0 bg-[color:var(--veu)] animate-fade-in"
        onClick={tentarFechar}
      />
      <div
        ref={ref}
        tabIndex={-1}
        className={cn(
          'absolute top-0 bottom-0 w-[420px] max-w-full bg-bg-panel border-border-strong shadow-[var(--sombra-flutuante)] flex flex-col focus:outline-none',
          side === 'right' ? 'right-0 border-l' : 'left-0 border-r',
          className
        )}
        style={largura ? { width: largura } : undefined}
      >
        <IconButton
          size="sm"
          aria-label="Fechar"
          data-fechar=""
          onClick={tentarFechar}
          className="absolute top-2 right-2 z-10"
        >
          <X size={14} />
        </IconButton>
        {children}
        <AlcaGaveta
          alvo={ref}
          lado={side === 'right' ? 'direita' : 'esquerda'}
          rotulo="painel"
          largura={largura}
          aoDefinir={definir}
        />
      </div>
    </div>
  )
}

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('px-4 py-3 border-b border-border', className)} {...props} />
}

export function SheetTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>): ReactNode {
  return <h2 className={cn('text-lg font-semibold text-text pr-8', className)} {...props} />
}

export function SheetBody({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('flex-1 overflow-auto px-4 py-4', className)} {...props} />
}

export function SheetFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 px-4 py-3 border-t border-border',
        className
      )}
      {...props}
    />
  )
}
