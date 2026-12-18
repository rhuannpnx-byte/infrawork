import { useEffect, useId, useState } from 'react'
import { CheckCircle2, Loader2, Share2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useFolha } from '@/features/common/useFolha'
import { comoCompartilhar } from '@/features/demandas/regras'
import { AVISO_TEXTO_COPIADO, compartilharNoAparelho } from '@/features/common/compartilhar'
import { TEXTO_DO_ENVIO, type EnvioDaTarefa } from './regras'

/**
 * A tela que fecha uma tarefa: "Concluído", se já foi enviado ou se espera a internet, e as duas saídas —
 * compartilhar com as fotos (pelo compartilhamento do próprio aparelho) e voltar para a lista. Não pede observação
 * nem confirma de novo. No aparelho que não compartilha, o botão abre a folha com o texto e as fotos para baixar.
 */
export function Concluido({
  titulo = 'Concluído',
  rotulo,
  envio,
  recusa,
  texto,
  carregarArquivos,
  onSemCompartilhar,
  onVoltar,
  voltarRotulo,
  onFechar,
}: {
  /** "Concluído" (a tarefa) ou "Jornada aberta" */
  titulo?: string
  rotulo: string
  envio: EnvioDaTarefa
  /** o motivo, quando o servidor recusou a conclusão */
  recusa?: string | null
  /** o texto que acompanha as fotos */
  texto: string
  carregarArquivos: () => Promise<File[]>
  onSemCompartilhar: () => void
  onVoltar: () => void
  voltarRotulo: string
  /** Esc ou o voltar do aparelho: fecha a tela e fica na tarefa */
  onFechar: () => void
}) {
  // sem entrada no histórico: aqui o voltar do aparelho sai da tarefa, como o botão de voltar para a lista
  const ref = useFolha<HTMLDivElement>(true, onFechar, { historico: false })
  const tituloId = useId()
  const [arquivos, setArquivos] = useState<File[] | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    let vivo = true
    void carregarArquivos()
      .catch(() => [] as File[])
      .then((a) => {
        if (vivo) setArquivos(a)
      })
    return () => {
      vivo = false
    }
    // as fotos são lidas uma vez, ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const modo = comoCompartilhar(typeof navigator !== 'undefined' ? navigator : undefined, arquivos ?? [])
  const n = arquivos?.length ?? 0

  async function compartilhar() {
    setAviso(null)
    if (modo === 'nenhum') return onSemCompartilhar()
    try {
      const r = await compartilharNoAparelho(navigator, modo, arquivos ?? [], texto)
      setCopiado(r.copiado)
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return
      setAviso('O aparelho não conseguiu compartilhar.')
    }
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={tituloId}
      tabIndex={-1}
      data-testid="tarefa-concluida"
      className="fixed inset-0 z-50 flex flex-col bg-bg-base pt-safe focus-visible:ring-0"
    >
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <CheckCircle2 className="h-20 w-20 text-ok" strokeWidth={1.6} aria-hidden />
        <h2 id={tituloId} className="text-2xl font-semibold text-on-surface">
          {titulo}
        </h2>
        <p className="tabular text-base text-on-surface">{rotulo}</p>
        {recusa ? (
          <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad" data-testid="recusa-da-tarefa">
            O servidor não aceitou: {recusa}
          </p>
        ) : (
          <p role="status" className="text-sm text-on-surface-dim" data-testid="envio-da-tarefa">
            {TEXTO_DO_ENVIO[envio]}
          </p>
        )}
        {aviso && (
          <p role="alert" className="text-sm text-bad">
            {aviso}
          </p>
        )}
        {copiado && !aviso && (
          <p role="status" className="max-w-sm text-sm text-on-surface-dim" data-testid="texto-copiado">
            {AVISO_TEXTO_COPIADO}
          </p>
        )}
      </div>
      <div className="space-y-2 border-t border-border pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          className="w-full gap-2"
          onClick={() => void compartilhar()}
          disabled={arquivos == null}
        >
          {arquivos == null ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <Share2 className="h-5 w-5" aria-hidden />
          )}
          {modo === 'arquivos'
            ? n === 1
              ? 'Compartilhar com a foto'
              : `Compartilhar com as ${n} fotos`
            : 'Compartilhar'}
        </Button>
        <Button variant="outline" size="lg" className="w-full" onClick={onVoltar}>
          {voltarRotulo}
        </Button>
      </div>
    </div>
  )
}
