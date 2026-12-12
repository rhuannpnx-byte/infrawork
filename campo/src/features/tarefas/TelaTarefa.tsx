import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { cn } from '@/lib/cn'

/**
 * A tela de uma tarefa na obra montada pelo organograma (um item de demanda, um trecho programado): tudo o que a
 * equipe precisa numa tela só, sem rolar. Em cima, o que é e onde; no meio, os dois passos numerados (produção e
 * fotos); embaixo, "Concluir". O formulário abre por cima (folha) e só a câmera troca de tela.
 *
 * A altura é a da janela: o cabeçalho e o rodapé ficam presos e o meio ocupa o resto. O meio só rola quando algo fora
 * do comum não coube (um aviso de recusa comprido); o roteiro de teste mede que, no caso normal, não rola.
 */
export function TelaTarefa({
  titulo,
  onVoltar,
  avisos,
  resumo,
  children,
  rodape,
}: {
  titulo: string
  onVoltar: () => void
  /** cancelado pelo escritório, envio recusado */
  avisos?: ReactNode
  /** o que fazer, onde e o prazo */
  resumo: ReactNode
  /** os passos */
  children: ReactNode
  /** o botão de concluir */
  rodape: ReactNode
}) {
  const rodapeRef = useRef<HTMLDivElement>(null)
  // os avisos do app ("Enviado: 1 lançamento") sobem para cima do rodapé: não cobrem o botão que vem em seguida
  useEffect(() => {
    const el = rodapeRef.current
    if (!el) return
    const raiz = document.documentElement
    const medir = () => raiz.style.setProperty('--rodape-da-tela', `${el.offsetHeight}px`)
    medir()
    const obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    obs?.observe(el)
    return () => {
      obs?.disconnect()
      raiz.style.removeProperty('--rodape-da-tela')
    }
  }, [])

  return (
    <main
      className="grid h-svh grid-rows-[auto_1fr_auto] overflow-hidden bg-bg-base"
      data-testid="tela-tarefa"
    >
      <header className="border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Button variant="ghost" size="icon" onClick={onVoltar} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="tabular min-w-0 flex-1 truncate pr-2 text-base font-semibold text-on-surface">
            {titulo}
          </h1>
        </div>
      </header>

      <div className="min-h-0 overflow-y-auto" data-testid="corpo-da-tarefa">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-3">
          {avisos}
          {resumo}
          {children}
        </div>
      </div>

      <div ref={rodapeRef} className="border-t border-border bg-bg-base pt-3 pb-safe-plus-3 px-safe-4">
        <div className="mx-auto w-full max-w-2xl">{rodape}</div>
      </div>
    </main>
  )
}

/**
 * Um passo numerado da tarefa. O passo da vez tem o número em destaque; o que já foi feito troca o número pelo visto.
 */
export function Passo({
  numero,
  titulo,
  detalhe,
  feito,
  atual,
  children,
  testId,
}: {
  numero: number
  titulo: string
  /** o que vem ao lado do título ("Poda de árvores · un", "2 fotos") */
  detalhe?: string | null
  feito: boolean
  atual: boolean
  children: ReactNode
  testId?: string
}) {
  return (
    <section
      className={cn(
        'rounded-md border bg-bg-panel p-3',
        atual ? 'border-accent' : 'border-border',
      )}
      aria-label={`Passo ${numero}: ${titulo}${feito ? ' (feito)' : ''}`}
      data-testid={testId}
      data-feito={feito ? 'sim' : 'nao'}
      data-atual={atual ? 'sim' : 'nao'}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className={cn(
            'tabular flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold',
            feito
              ? 'bg-ok text-on-status'
              : atual
                ? 'bg-accent text-accent-fg'
                : 'border border-border-strong text-on-surface-dim',
          )}
        >
          {feito ? <Check className="h-4 w-4" strokeWidth={3} /> : numero}
        </span>
        <h2 className="text-sm font-bold uppercase tracking-[0.06em] text-on-surface">{titulo}</h2>
        {detalhe && <p className="min-w-0 flex-1 truncate text-right text-xs text-on-surface-dim">{detalhe}</p>}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  )
}
