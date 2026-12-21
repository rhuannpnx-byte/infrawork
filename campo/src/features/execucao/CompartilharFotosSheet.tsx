import { useEffect, useMemo, useState } from 'react'
import { Check, Download, Loader2, Share2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'
import { arquivosDaTarefa, compartilhaArquivos } from './fotosDaTarefa'
import type { TarefaRef } from './regras'

/**
 * Compartilhar as fotos da tarefa em andamento (hoje pelo WhatsApp): só as imagens, sem texto nem link, pelo
 * compartilhamento do próprio aparelho. A equipe escolhe quais vão; todas vêm marcadas. O aparelho que não
 * compartilha arquivo oferece baixar as fotos para anexar na conversa.
 */
export function CompartilharFotosSheet({ tarefa, onDismiss }: { tarefa: TarefaRef; onDismiss: () => void }) {
  const [arquivos, setArquivos] = useState<File[] | null>(null)
  const [fora, setFora] = useState<Set<number>>(new Set())
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void arquivosDaTarefa(tarefa)
      .catch(() => [] as File[])
      .then((a) => {
        if (vivo) setArquivos(a)
      })
    return () => {
      vivo = false
    }
    // as fotos são lidas uma vez, ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tarefa.origem, tarefa.id])

  const urls = useMemo(() => (arquivos ?? []).map((f) => URL.createObjectURL(f)), [arquivos])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])

  const escolhidas = (arquivos ?? []).filter((_, i) => !fora.has(i))
  const podeCompartilhar = compartilhaArquivos(typeof navigator !== 'undefined' ? navigator : undefined, escolhidas)

  function alternar(i: number) {
    setFora((atual) => {
      const novo = new Set(atual)
      if (novo.has(i)) novo.delete(i)
      else novo.add(i)
      return novo
    })
  }

  async function compartilhar() {
    setAviso(null)
    try {
      // só as imagens: nem texto, nem título, nem endereço
      await navigator.share({ files: escolhidas })
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return
      setAviso('O aparelho não conseguiu compartilhar. Baixe as fotos e anexe na conversa.')
    }
  }

  return (
    <FolhaDaTarefa titulo="Compartilhar fotos" onDismiss={onDismiss} testId="compartilhar-fotos">
      {arquivos == null ? (
        <p className="flex items-center gap-2 text-sm text-on-surface-dim">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo as fotos…
        </p>
      ) : arquivos.length === 0 ? (
        <p className="text-sm text-on-surface-dim" data-testid="sem-fotos-para-compartilhar">
          Nenhuma foto desta tarefa está no aparelho. Tire a foto e volte aqui.
        </p>
      ) : (
        <>
          <p className="text-sm text-on-surface-dim">
            Vão só as imagens, sem texto. Toque na foto para tirar ou pôr de volta.
          </p>
          <ul className="grid grid-cols-3 gap-2">
            {arquivos.map((f, i) => {
              const vai = !fora.has(i)
              return (
                <li key={f.name}>
                  <button
                    type="button"
                    onClick={() => alternar(i)}
                    aria-pressed={vai}
                    aria-label={`Foto ${i + 1}: ${vai ? 'vai' : 'não vai'}`}
                    data-testid="foto-para-compartilhar"
                    className={cn(
                      'relative block aspect-square w-full overflow-hidden rounded-md border-2',
                      vai ? 'border-accent' : 'border-border opacity-50',
                    )}
                  >
                    <img src={urls[i]} alt="" className="h-full w-full object-cover" />
                    {vai && (
                      <span
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-fg"
                        aria-hidden
                      >
                        <Check className="h-4 w-4" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
          {aviso && (
            <p role="alert" className="text-sm text-bad">
              {aviso}
            </p>
          )}
          {podeCompartilhar ? (
            <Button
              variant="primary"
              size="lg"
              className="w-full gap-2"
              onClick={() => void compartilhar()}
              data-testid="compartilhar-so-fotos"
            >
              <Share2 className="h-5 w-5" aria-hidden />
              Compartilhar {contar(escolhidas.length, 'foto', 'fotos')}
            </Button>
          ) : (
            <div className="space-y-2" data-testid="baixar-fotos">
              <p className="text-sm text-on-surface-dim">
                {escolhidas.length === 0
                  ? 'Marque pelo menos uma foto.'
                  : 'Este aparelho não compartilha fotos direto. Baixe e anexe na conversa:'}
              </p>
              {escolhidas.map((f) => {
                const i = arquivos.indexOf(f)
                return (
                  <a
                    key={f.name}
                    href={urls[i]}
                    download={f.name}
                    className="flex min-h-touch items-center gap-2 rounded-md border border-border-strong px-3 text-sm font-medium text-on-surface"
                  >
                    <Download className="h-4 w-4" aria-hidden />
                    Baixar a foto {i + 1}
                  </a>
                )
              })}
            </div>
          )}
        </>
      )}
    </FolhaDaTarefa>
  )
}
