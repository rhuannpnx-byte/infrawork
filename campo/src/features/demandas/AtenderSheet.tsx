import { useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { Camera, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { focarPrimeiroInvalido, useFolha } from '@/features/common/useFolha'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'
import { MAX_OBS } from './demandaRepo'

/**
 * "Marcar como atendido": a observação (opcional) e a foto da correção, que o cliente cobra uma por item. Sem foto,
 * o operador tem de marcar "Atender sem foto" e dizer por quê (o motivo vai na observação do atendimento).
 */
export function AtenderSheet({
  rotulo,
  fotos,
  onFotografar,
  onConfirmar,
  onDismiss,
}: {
  rotulo: string
  /** fotos da correção do item (no aparelho e no servidor) */
  fotos: number
  onFotografar: () => void
  onConfirmar: (r: { obs: string | null; semFoto: boolean }) => Promise<void> | void
  onDismiss: () => void
}) {
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)
  const tituloId = useId()
  const obsId = useId()
  const motivoId = useId()
  const [obs, setObs] = useState('')
  const [semFoto, setSemFoto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const precisaMotivo = fotos === 0

  async function confirmar() {
    if (precisaMotivo && (!semFoto || !motivo.trim())) {
      flushSync(() =>
        setErro(
          semFoto
            ? 'Diga por que o item é atendido sem foto.'
            : 'Fotografe a correção ou marque "Atender sem foto" e diga o motivo.',
        ),
      )
      return focarPrimeiroInvalido(folhaRef.current)
    }
    setSalvando(true)
    try {
      const partes = [
        obs.trim() || null,
        precisaMotivo && semFoto ? `Sem foto: ${motivo.trim()}` : null,
      ].filter((x): x is string => !!x)
      await onConfirmar({ obs: partes.length ? partes.join(' · ') : null, semFoto: precisaMotivo })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <form
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void confirmar()
        }}
        onClick={(e) => e.stopPropagation()}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <p className="rotulo tabular">{rotulo}</p>
            <h2 id={tituloId} className="mt-1 text-lg font-semibold text-on-surface">
              Marcar como atendido
            </h2>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {fotos > 0 ? (
            <p className="text-sm text-on-surface" data-testid="fotos-da-correcao">
              {contar(fotos, 'foto da correção', 'fotos da correção')} neste item.
            </p>
          ) : (
            <div
              className={cn(
                'space-y-3 rounded-md border p-3',
                erro && !semFoto ? 'border-bad bg-bad/10' : 'border-warn/50 bg-warn/10',
              )}
            >
              <p className="text-sm text-on-surface">
                Nenhuma foto da correção. O cliente pede uma foto por item.
              </p>
              <Button type="button" variant="outline" size="sm" className="w-full gap-2" onClick={onFotografar}>
                <Camera className="h-4 w-4" aria-hidden />
                Fotografar a correção
              </Button>
              <button
                type="button"
                role="switch"
                aria-checked={semFoto}
                data-invalido={erro && !semFoto ? 'true' : undefined}
                onClick={() => {
                  setSemFoto(!semFoto)
                  setErro(null)
                }}
                className={cn(
                  'flex min-h-touch w-full items-center gap-3 rounded-md border px-3 py-2 text-left',
                  semFoto ? 'border-accent bg-accent/10' : 'border-border-strong bg-bg-panel',
                )}
              >
                <span className="flex-1 text-base text-on-surface">Atender sem foto</span>
                <span
                  aria-hidden
                  className={cn(
                    'relative h-6 w-11 flex-shrink-0 rounded-full border transition-colors',
                    semFoto ? 'border-accent bg-accent' : 'border-border-strong bg-bg-elevated',
                  )}
                >
                  <span
                    className={cn(
                      'absolute top-0.5 h-4 w-4 rounded-full transition-all',
                      semFoto ? 'left-5 bg-accent-fg' : 'left-0.5 bg-on-surface-dim',
                    )}
                  />
                </span>
              </button>
              {semFoto && (
                <div>
                  <label className="rotulo block" htmlFor={motivoId}>
                    Por que sem foto? *
                  </label>
                  <textarea
                    id={motivoId}
                    value={motivo}
                    onChange={(e) => {
                      setMotivo(e.target.value)
                      setErro(null)
                    }}
                    rows={2}
                    maxLength={500}
                    aria-required
                    aria-invalid={erro && semFoto ? true : undefined}
                    aria-describedby={erro ? `${motivoId}-erro` : undefined}
                    className={cn(
                      'mt-1 block w-full rounded-md border bg-bg-panel px-3 py-2 text-base text-on-surface',
                      'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-0',
                      erro && semFoto ? 'border-bad' : 'border-border-strong',
                    )}
                    placeholder="Ex.: câmera sem bateria; o fiscal acompanhou"
                  />
                </div>
              )}
              {erro && (
                <p id={`${motivoId}-erro`} role="alert" className="text-xs text-bad">
                  {erro}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="rotulo block" htmlFor={obsId}>
              Observação
            </label>
            <textarea
              id={obsId}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              rows={3}
              maxLength={MAX_OBS - 520}
              className={cn(
                'mt-1 block w-full rounded-md border border-border-strong bg-bg-panel px-3 py-2 text-base',
                'text-on-surface placeholder:text-on-surface-muted',
                'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-0',
              )}
              placeholder="Opcional: o que foi feito"
            />
          </div>
        </div>

        <div className="border-t border-border p-4 pb-safe-plus-4">
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Marcar como atendido'}
          </Button>
        </div>
      </form>
    </div>
  )
}
