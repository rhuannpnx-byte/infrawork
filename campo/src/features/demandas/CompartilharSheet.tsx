import { useEffect, useId, useMemo, useState } from 'react'
import { Copy, Download, Loader2, Share2, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useFolha } from '@/features/common/useFolha'
import type { DemandaItemDto } from '@/types/demandas'
import { contar } from '@/lib/texto'
import { arquivosDaCorrecao } from './demandaRepo'
import { comoCompartilhar } from './regras'
import { AVISO_TEXTO_COPIADO, compartilharNoAparelho } from '@/features/common/compartilhar'

/**
 * Compartilhar o atendimento com o cliente (hoje pelo WhatsApp): a foto da correção e o texto do item, pelo
 * compartilhamento do próprio aparelho (Web Share). O aparelho que não compartilha arquivo manda só o texto, e a foto
 * fica para baixar e anexar; o que não compartilha nada copia o texto. Com `semCopiar` (obra montada pelo
 * organograma) o "Copiar o texto" só aparece no aparelho que não compartilha nada.
 */
export function CompartilharSheet({
  item,
  carregarArquivos,
  titulo = 'Compartilhar o atendimento',
  descricao = 'A foto da correção e o texto do item, para mandar ao cliente.',
  texto,
  semCopiar = false,
  onDismiss,
}: {
  /** o item de demanda (as fotos da correção dele); sem ele, `carregarArquivos` diz de onde vêm as fotos */
  item?: DemandaItemDto
  /** as fotos de outra tarefa (o trecho programado) */
  carregarArquivos?: () => Promise<File[]>
  titulo?: string
  descricao?: string
  texto: string
  semCopiar?: boolean
  onDismiss: () => void
}) {
  const folhaRef = useFolha<HTMLDivElement>(true, onDismiss)
  const tituloId = useId()
  const [arquivos, setArquivos] = useState<File[] | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void (
      carregarArquivos
        ? carregarArquivos()
        : item
          ? arquivosDaCorrecao(item)
          : Promise.resolve([] as File[])
    )
      .catch(() => [] as File[])
      .then((a) => {
        if (vivo) setArquivos(a)
      })
    return () => {
      vivo = false
    }
    // as fotos são lidas uma vez, ao abrir (a função de leitura muda a cada desenho da tela de origem)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item])

  const urls = useMemo(() => (arquivos ?? []).map((f) => URL.createObjectURL(f)), [arquivos])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])

  const modo = comoCompartilhar(typeof navigator !== 'undefined' ? navigator : undefined, arquivos ?? [])

  async function compartilhar() {
    setAviso(null)
    if (modo === 'nenhum') return
    try {
      const r = await compartilharNoAparelho(navigator, modo, arquivos ?? [], texto)
      if (r.copiado) setAviso(AVISO_TEXTO_COPIADO)
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return
      setAviso(
        semCopiar
          ? 'O aparelho não conseguiu compartilhar. Tente de novo.'
          : 'O aparelho não conseguiu compartilhar. Copie o texto e baixe a foto.',
      )
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setAviso('Texto copiado.')
    } catch {
      setAviso('Não foi possível copiar: selecione o texto acima e copie.')
    }
  }

  const nFotos = arquivos?.length ?? 0
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <div
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <h2 id={tituloId} className="text-lg font-semibold text-on-surface">
              {titulo}
            </h2>
            <p className="mt-0.5 text-xs text-on-surface-dim">{descricao}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <div>
            <p className="rotulo">Texto</p>
            <p
              className="tabular mt-1 select-all whitespace-pre-wrap rounded-md border border-border bg-bg-elevated px-3 py-2 text-sm text-on-surface"
              data-testid="texto-compartilhar"
            >
              {texto}
            </p>
          </div>
          <div>
            <p className="rotulo">{item ? 'Fotos da correção' : 'Fotos'}</p>
            {arquivos == null ? (
              <p className="mt-1 flex items-center gap-2 text-sm text-on-surface-dim">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo as fotos…
              </p>
            ) : nFotos === 0 ? (
              <p className="mt-1 text-sm text-on-surface-dim">
                {item ? 'Nenhuma foto da correção neste aparelho' : 'Nenhuma foto neste aparelho'}
                {item?.correcoes.length ? ' (as do servidor precisam de internet)' : ''}.
              </p>
            ) : (
              <ul className="mt-1 grid grid-cols-3 gap-2">
                {(arquivos ?? []).map((f, i) => (
                  <li key={f.name} className="space-y-1">
                    <img
                      src={urls[i]}
                      alt={item ? `Foto da correção ${i + 1}` : `Foto ${i + 1}`}
                      className="aspect-square w-full rounded-md border border-border object-cover"
                    />
                    {modo !== 'arquivos' && (
                      <a
                        href={urls[i]}
                        download={f.name}
                        className="flex min-h-touch items-center justify-center gap-1 rounded-md border border-border-strong text-xs font-semibold text-accent hover:border-accent"
                      >
                        <Download className="h-4 w-4" aria-hidden />
                        Baixar a foto
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {modo !== 'arquivos' && arquivos != null && (
            <p className="text-xs text-on-surface-dim" data-testid="compartilhar-sem-arquivo">
              {modo === 'texto'
                ? 'Este aparelho compartilha só o texto: baixe a foto e anexe na conversa.'
                : 'Este navegador não compartilha: copie o texto e baixe a foto.'}
            </p>
          )}
          {aviso && (
            <p role="status" className="text-sm text-on-surface">
              {aviso}
            </p>
          )}
        </div>

        <div className="space-y-2 border-t border-border p-4 pb-safe-plus-4">
          {modo !== 'nenhum' && (
            <Button
              variant="primary"
              size="lg"
              className="w-full gap-2"
              onClick={() => void compartilhar()}
              disabled={arquivos == null}
            >
              <Share2 className="h-5 w-5" aria-hidden />
              {modo === 'arquivos'
                ? `Compartilhar com ${nFotos === 1 ? 'a foto' : contar(nFotos, 'foto', 'fotos')}`
                : 'Compartilhar o texto'}
            </Button>
          )}
          {(!semCopiar || modo === 'nenhum') && (
            <Button variant="outline" size="lg" className="w-full gap-2" onClick={() => void copiar()}>
              <Copy className="h-5 w-5" aria-hidden />
              Copiar o texto
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
