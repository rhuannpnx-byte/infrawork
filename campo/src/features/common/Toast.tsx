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
 * Auto-dismiss: ok=2s, info=3s, warn/bad=6s.
 *
 * A tela com rodapé preso (a da tarefa) informa a altura dele em `--rodape-da-tela`, e os avisos sobem para cima
 * dele: o "Enviado" não cobre o botão que a pessoa vai tocar em seguida.
 */

export type ToastKind = 'ok' | 'warn' | 'bad' | 'info'

interface ToastDetail {
  kind: ToastKind
  message: string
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
      setToasts((cur) => [...cur, { ...detail, id }])
      const ttl = detail.kind === 'ok' ? 2000 : detail.kind === 'info' ? 3000 : 6000
      window.setTimeout(() => {
        setToasts((cur) => cur.filter((t) => t.id !== id))
      }, ttl)
    }
    window.addEventListener('monitor:toast', onToast)
    return () => window.removeEventListener('monitor:toast', onToast)
  }, [])

  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[var(--rodape-da-tela,0px)] z-50 flex flex-col items-center gap-2 p-3 pb-safe-plus-4">
      {toasts.map((t) => (
        <ToastItem
          key={t.id}
          toast={t}
          onDismiss={() => setToasts((cur) => cur.filter((x) => x.id !== t.id))}
        />
      ))}
    </div>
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
