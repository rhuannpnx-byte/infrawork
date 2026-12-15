import {
  createContext,
  useContext,
  useId,
  useRef,
  type ReactNode,
  type HTMLAttributes
} from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCamadaModal } from './camada-modal'
import { useAlteracaoNaoSalva } from '@/hooks/useAlteracaoNaoSalva'
import { confirmarDescarte } from '@/stores/alteracoes-nao-salvas'

const TituloId = createContext<string | undefined>(undefined)

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  className?: string
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
  /**
   * Quando true, bloqueia ESC e click-outside. Use durante operações em andamento
   * pra não perder o form preenchido por engano.
   */
  disableDismiss?: boolean
  /**
   * Quando true, clicar fora não fecha (o X e o Esc continuam fechando). Use em modal de digitação longa, onde
   * um clique solto faria perder o que já foi preenchido.
   */
  manterAoClicarFora?: boolean
  /**
   * Quando true, renderiza acima de qualquer overlay externo (lightbox,
   * leaflet popup, etc). Use no ConfirmDialog global.
   */
  topmost?: boolean
  /**
   * Esconde o botão X padrão (canto sup. direito). Use quando o conteúdo já
   * provê o próprio controle de fechar no cabeçalho (ex.: Visualizador).
   */
  hideClose?: boolean
  /**
   * Há algo digitado e não salvo: Esc, X e clique fora perguntam antes de fechar, e fechar a aba, trocar de
   * obra ou sair da conta também. O "Cancelar" do rodapé continua fechando direto (é a escolha de descartar).
   */
  sujo?: boolean
  /** O que tem alteração, para a pergunta: "o lançamento", "a tarefa". Padrão: "este formulário". */
  rotuloSujo?: string
}

const SIZES = {
  sm: 'w-full max-w-md',
  md: 'w-full max-w-lg',
  lg: 'w-full max-w-2xl',
  xl: 'w-full max-w-4xl',
  // Quase tela cheia, em coluna — para layouts ricos (workbench de painéis).
  full: 'w-[96vw] max-w-none h-[92vh] flex flex-col overflow-hidden'
}

export function Dialog({
  open,
  onOpenChange,
  children,
  className,
  size = 'md',
  disableDismiss = false,
  manterAoClicarFora = false,
  topmost = false,
  hideClose = false,
  sujo = false,
  rotuloSujo = 'este formulário'
}: DialogProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const tituloId = useId()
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
  useCamadaModal(open, ref, { aoFechar: disableDismiss ? undefined : tentarFechar })

  if (!open) return null

  // Renderiza via portal direto em document.body — escapa stacking contexts
  // de pais e fica AO LADO de outros portais (lightbox, leaflet popup).
  // yet-another-react-lightbox usa z-index 9999. topmost=10010 garante
  // o ConfirmDialog acima de qualquer overlay externo.
  // Click-outside: usa ref do box ao inves de e.target===e.currentTarget,
  // porque o overlay (filho do wrapper) sempre invalidaria a igualdade.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={tituloId}
      className={cn(
        'fixed inset-0 flex items-center justify-center',
        topmost ? 'z-[10010]' : 'z-50'
      )}
      onMouseDown={(e) => {
        if (disableDismiss || manterAoClicarFora) return
        if (ref.current && !ref.current.contains(e.target as Node)) tentarFechar()
      }}
    >
      <div className="absolute inset-0 bg-[color:var(--veu)] animate-fade-in pointer-events-none" />
      <div
        ref={ref}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'relative mx-4 rounded-md border border-border-strong bg-bg-panel shadow-[var(--sombra-flutuante)] animate-slide-up focus:outline-none',
          SIZES[size],
          className
        )}
      >
        {!disableDismiss && !hideClose ? (
          <button
            type="button"
            aria-label="Fechar"
            data-fechar=""
            onClick={tentarFechar}
            className="absolute top-2 right-2 z-10 inline-flex items-center justify-center w-7 h-7 rounded text-text-dim hover:text-text hover:bg-bg-hover transition-colors"
          >
            <X size={14} />
          </button>
        ) : null}
        <TituloId.Provider value={tituloId}>{children}</TituloId.Provider>
      </div>
    </div>,
    document.body
  )
}

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('px-4 py-3 border-b border-border', className)} {...props} />
}

export function DialogTitle({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>): ReactNode {
  const id = useContext(TituloId)
  return <h2 id={id} className={cn('text-lg font-semibold text-text pr-8', className)} {...props} />
}

export function DialogDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>): ReactNode {
  return <p className={cn('text-sm text-text-muted mt-0.5', className)} {...props} />
}

export function DialogBody({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('px-4 py-4', className)} {...props} />
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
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

/** Banner de erro pra usar no topo do DialogBody. */
export function DialogErrorBanner({ message }: { message: string | null }): ReactNode {
  if (!message) return null
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mb-3 flex items-start gap-2 rounded border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
    >
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  )
}
