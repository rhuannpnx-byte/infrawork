/**
 * As fotos de um item (evidência ou correção da demanda, ou as do trecho programado, sem papel): miniaturas, a foto
 * ampliada, baixar e excluir.
 */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { rotuloFotoPapel } from '@/lib/rotulos'
import { baixarFoto, urlsDasFotos } from '../fotos'
import type { DemandaFotoPapel } from '@/types/demandas'
import { dataHoraBR } from '../prazo'

/** O que a galeria precisa de uma foto. */
export interface FotoDaGaleria {
  id: string
  storage_key: string
  captured_at: string | null
  created_at: string
  /** só nas fotos de demanda */
  papel?: DemandaFotoPapel | null
}

const papelDe = (f: FotoDaGaleria): string => (f.papel ? rotuloFotoPapel(f.papel) : 'Foto')

export function FotosDoItem<T extends FotoDaGaleria>({
  fotos,
  titulo,
  nomeArquivo,
  aoExcluir,
  vazio
}: {
  fotos: T[]
  /** "TRO 123 · item 2" (legenda da foto ampliada) */
  titulo: string
  /** base do nome do arquivo baixado */
  nomeArquivo: string
  aoExcluir?: (f: T) => void
  vazio: ReactNode
}): ReactNode {
  const keys = fotos.map((f) => f.storage_key)
  const urls = useQuery({
    queryKey: ['conserva', 'demandas', 'urls', keys.join('|')],
    enabled: keys.length > 0,
    staleTime: 50 * 60_000,
    queryFn: () => urlsDasFotos(keys)
  })
  const [aberta, setAberta] = useState<T | null>(null)
  const [baixando, setBaixando] = useState(false)

  const baixar = async (f: T, i: number): Promise<void> => {
    setBaixando(true)
    try {
      const blob = await baixarFoto(f.storage_key)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${nomeArquivo}${fotos.length > 1 ? ` (${i + 1})` : ''}.jpg`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } finally {
      setBaixando(false)
    }
  }

  if (!fotos.length) return <p className="text-sm text-text-muted">{vazio}</p>
  if (urls.isLoading) return <Carregando texto="Carregando as fotos…" />
  if (urls.error)
    return (
      <ErroConsulta
        erro={urls.error}
        oQue="as fotos"
        aoTentar={() => void urls.refetch()}
        compacto
      />
    )
  return (
    <>
      <ul className="grid grid-cols-3 gap-2">
        {fotos.map((f, i) => (
          <li key={f.id} className="group relative">
            <button
              type="button"
              onClick={() => setAberta(f)}
              aria-label={
                f.papel
                  ? `Ampliar a foto de ${papelDe(f).toLowerCase()} ${i + 1}`
                  : `Ampliar a foto ${i + 1}`
              }
              className="block aspect-[4/3] w-full overflow-hidden rounded border border-border bg-bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {urls.data?.[f.storage_key] ? (
                <img
                  src={urls.data[f.storage_key]}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-xs text-text-dim">Sem a imagem</span>
              )}
            </button>
            <div className="mt-0.5 flex items-center justify-between gap-1 text-2xs text-text-muted">
              <span className="truncate tabular">{dataHoraBR(f.captured_at ?? f.created_at)}</span>
              <span className="flex shrink-0">
                <IconButton
                  size="sm"
                  aria-label={`Baixar a foto ${i + 1}`}
                  disabled={baixando}
                  onClick={() => void baixar(f, i)}
                >
                  <Download size={13} />
                </IconButton>
                {aoExcluir ? (
                  <IconButton
                    size="sm"
                    variant="danger"
                    aria-label={`Excluir a foto ${i + 1}`}
                    onClick={() => aoExcluir(f)}
                  >
                    <Trash2 size={13} />
                  </IconButton>
                ) : null}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {aberta ? (
        <Dialog open onOpenChange={(o) => !o && setAberta(null)} size="xl">
          <DialogHeader>
            <DialogTitle>
              {papelDe(aberta)} · {titulo}
            </DialogTitle>
            <DialogDescription>
              {dataHoraBR(aberta.captured_at ?? aberta.created_at)}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex justify-center bg-bg-elevated">
            {urls.data?.[aberta.storage_key] ? (
              <img
                src={urls.data[aberta.storage_key]}
                alt={`${papelDe(aberta)} de ${titulo}`}
                className="max-h-[70vh] max-w-full object-contain"
              />
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={baixando}
              onClick={() => void baixar(aberta, fotos.indexOf(aberta))}
            >
              <Download size={12} /> Baixar a foto
            </Button>
            <Button onClick={() => setAberta(null)}>Fechar</Button>
          </DialogFooter>
        </Dialog>
      ) : null}
    </>
  )
}
