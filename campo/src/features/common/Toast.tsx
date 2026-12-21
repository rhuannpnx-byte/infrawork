import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '@/lib/cn'

/**
 * Toast simples baseado em evento global `monitor:toast`. Sem Context provider
 * porque o consumer único é o root do App. Para disparar:
 *
 *   window.dispatchEvent(new CustomEvent('monitor:toast', { detail: {
 *     kind: 'ok' | 'warn' | 'bad' | 'info',
 *     message: '...',
 *   } }))
 *
 * Auto-dismiss: ok=2s, info=3s, warn/bad=6s (`ms` muda).
 *
 * A tela com rodapé preso (a da tarefa) informa a altura dele em `--rodape-da-tela`, e os avisos sobem para cima
 * dele: o "Enviado" não cobre o botão que a pessoa vai tocar em seguida. O aviso com `bottom` (o de "falta
 * preencher", `showToast(..., { acimaDe })`) aparece logo acima do botão de salvar, por cima da folha aberta.
 */

export type ToastKind = 'ok' | 'warn' | 'bad' | 'info'

interface ToastDetail {
  kind: ToastKind
  message: string
  /** tempo na tela; sem ele, o padrão do tipo */
  ms?: number
  /** distância do pé da tela, em px (acima do botão de salvar) */
  bottom?: number
}

interface ActiveToast extends ToastDetail {
  id: number
}

let seq = 0

export function ToastHost() {
  const [toasts, setToasts] = useState<ActiveToast[]>([])

  useEffect(() => {
    function onToast(e: Event) {
      const detail = (e as CustomEvent<ToastDetail>).detail
      if (!detail || !detail.message) return
      const id = ++seq
      // o aviso perto do botão substitui o anterior do mesmo jeito (tocar em salvar de novo não empilha)
      setToasts((cur) => [
        ...cur.filter((t) => detail.bottom == null || t.bottom == null),
        { ...detail, id },
      ])
      const ttl = detail.ms ?? (detail.kind === 'ok' ? 2000 : detail.kind === 'info' ? 3000 : 6000)
      window.setTimeout(() => {
        setToasts((cur) => cur.filter((t) => t.id !== id))
      }, ttl)
    }
    window.addEventListener('monitor:toast', onToast)
    return () => window.removeEventListener('monitor:toast', onToast)
  }, [])

  if (toasts.length === 0) return null
  const fechar = (id: number) => setToasts((cur) => cur.filter((x) => x.id !== id))
  const doPe = toasts.filter((t) => t.bottom == null)
  const perto = toasts.filter((t) => t.bottom != null)

  return (
    <>
      {doPe.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[var(--rodape-da-tela,0px)] z-[60] flex flex-col items-center gap-2 p-3 pb-safe-plus-4">
          {doPe.map((t) => (
            <ToastItem key={t.id} toast={t} onDismiss={() => fechar(t.id)} />
          ))}
        </div>
      )}
      {perto.map((t) => (
        <div
          key={t.id}
          className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4"
          style={{ bottom: t.bottom }}
        >
          <ToastItem toast={t} onDismiss={() => fechar(t.id)} />
        </div>
      ))}
    </>
  )
}

// Fundo cheio na cor do estado com o texto em --on-status: 6:1 ou mais nos dois temas (antes era branco sobre
// verde/ciano claros, abaixo de 2:1).
const TOM: Record<ToastKind, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  info: 'bg-info',
}

function ToastItem({ toast, onDismiss }: { toast: ActiveToast; onDismiss: () => void }) {
  const { kind, message } = toast
  const Icon = kind === 'ok' ? CheckCircle2 : kind === 'info' ? Info : AlertTriangle

  return (
    <div
      className={cn(
        'pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-md pl-4 text-on-status shadow-flutuante',
        TOM[kind],
      )}
      role={kind === 'bad' || kind === 'warn' ? 'alert' : 'status'}
    >
      <Icon className="h-5 w-5 flex-shrink-0" aria-hidden />
      <p className="flex-1 py-3 text-sm font-medium">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center"
        aria-label="Fechar aviso"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}
