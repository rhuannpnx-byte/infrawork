import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Info, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useFolha } from '@/features/common/useFolha'
import { cn } from '@/lib/cn'
import { AJUDA, type Conceito } from '../analise'

/**
 * O botão (i) de um conceito do painel do serviço: abre uma folha com o que o número quer dizer (os textos são os
 * mesmos do web). O alvo de toque passa do desenho do ícone para não exigir pontaria.
 */
export function Ajuda({ conceito, className }: { conceito: Conceito; className?: string }) {
  const [aberta, setAberta] = useState(false)
  const a = AJUDA[conceito]
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setAberta(true)
        }}
        aria-label={`O que é: ${a.titulo}`}
        aria-haspopup="dialog"
        className={cn(
          'relative inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-on-surface-muted',
          "after:absolute after:-inset-2.5 after:content-['']",
          'hover:text-accent focus-visible:text-accent',
          className,
        )}
      >
        <Info className="h-4 w-4" aria-hidden />
      </button>
      {aberta &&
        createPortal(
          <FolhaAjuda titulo={a.titulo} texto={a.texto} onDismiss={() => setAberta(false)} />,
          document.body,
        )}
    </>
  )
}

function FolhaAjuda({
  titulo,
  texto,
  onDismiss,
}: {
  titulo: string
  texto: string
  onDismiss: () => void
}) {
  const folhaRef = useFolha(true, onDismiss)
  const tituloId = useId()
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={(e) => {
        // o portal repassa o toque para quem está em volta do (i) na árvore do React: para aqui
        e.stopPropagation()
        onDismiss()
      }}
    >
      <div
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="folha-flutuante flex max-h-[80dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
        data-testid="folha-ajuda"
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
          <h2 id={tituloId} className="text-lg font-semibold text-on-surface">
            {titulo}
          </h2>
          <Button variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>
        <p className="overflow-y-auto px-4 text-base text-on-surface pb-safe-plus-4">{texto}</p>
      </div>
    </div>
  )
}
