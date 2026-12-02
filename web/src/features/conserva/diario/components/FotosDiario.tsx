/**
 * As fotos do diário: as escolhidas, na ordem do relatório, com a legenda editável (subir, descer, tirar), e as
 * outras fotos do dia (candidatas da montagem) para incluir, com a legenda sugerida. Qualquer uma amplia.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Maximize2,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { ErroConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { contar, rotuloDiarioFotoPapel } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { DiarioFotoCandidata, DiarioFotoPapel } from '@/types/diario'
import { urlsAssinadas } from '../imagens'
import { LEITURA } from './estilos'
import { fotoDaCandidata, moverFoto, type FotoEscolhida } from '../regras'

interface FotoNaTela {
  foto_id: string
  storage_bucket: string | null
  storage_key: string | null
  papel: DiarioFotoPapel
  hora: string | null
  legenda: string
  excluida?: boolean
}

function useUrls(
  fotos: readonly FotoNaTela[],
  variante: 'miniatura' | 'grande'
): UseQueryResult<Record<string, string>> {
  const chaves = fotos.map((f) => f.storage_key ?? '').join('|')
  return useQuery({
    queryKey: ['conserva', 'diario', 'urls', variante, chaves],
    enabled: fotos.length > 0,
    staleTime: 50 * 60_000,
    meta: { silent: true },
    queryFn: () => urlsAssinadas(fotos, variante)
  })
}

function Miniatura({
  foto,
  url,
  rotulo,
  aoAmpliar
}: {
  foto: FotoNaTela
  url: string | undefined
  rotulo: string
  aoAmpliar: () => void
}): ReactNode {
  return (
    <button
      type="button"
      onClick={aoAmpliar}
      aria-label={`Ampliar ${rotulo}`}
      className="group relative block aspect-[4/3] w-full overflow-hidden rounded border border-border bg-bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {foto.excluida ? (
        <span className="flex h-full items-center justify-center px-2 text-center text-xs text-text-dim">
          Foto excluída da galeria
        </span>
      ) : url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full items-center justify-center text-xs text-text-dim">
          Sem a imagem
        </span>
      )}
      <span className="absolute right-1 top-1 rounded bg-[color:var(--sobre-foto)] p-0.5 text-[color:var(--na-foto)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <Maximize2 size={12} aria-hidden />
      </span>
      {foto.hora ? (
        <span className="absolute bottom-1 left-1 rounded bg-[color:var(--sobre-foto)] px-1 text-2xs tabular text-[color:var(--na-foto)]">
          {foto.hora}
        </span>
      ) : null}
    </button>
  )
}

export function FotosDiario({
  escolhidas,
  candidatas,
  editavel,
  motivoTravado,
  erros,
  aoMudar
}: {
  escolhidas: FotoEscolhida[]
  /** as outras fotos do dia (as candidatas que ainda não estão no diário); vazio para quem não monta */
  candidatas: DiarioFotoCandidata[]
  editavel: boolean
  motivoTravado?: string
  erros: Record<string, string>
  aoMudar: (fotos: FotoEscolhida[]) => void
}): ReactNode {
  const todas: FotoNaTela[] = useMemo(
    () => [...escolhidas, ...candidatas.map((c) => ({ ...c, legenda: c.legenda_sugerida ?? '' }))],
    [escolhidas, candidatas]
  )
  const miniaturas = useUrls(todas, 'miniatura')
  const [aberta, setAberta] = useState<number | null>(null)

  const incluir = (c: DiarioFotoCandidata): void => aoMudar([...escolhidas, fotoDaCandidata(c)])
  const incluirTodas = (): void => aoMudar([...escolhidas, ...candidatas.map(fotoDaCandidata)])
  const tirar = (id: string): void => aoMudar(escolhidas.filter((f) => f.foto_id !== id))
  const legenda = (id: string, v: string): void =>
    aoMudar(escolhidas.map((f) => (f.foto_id === id ? { ...f, legenda: v } : f)))

  return (
    <div className="space-y-4">
      {miniaturas.error ? (
        <ErroConsulta
          erro={miniaturas.error}
          oQue="as fotos"
          aoTentar={() => void miniaturas.refetch()}
          compacto
        />
      ) : null}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-text">
          No diário{' '}
          <span className="font-normal text-text-muted">
            ({contar(escolhidas.length, 'foto', 'fotos')}, na ordem do relatório)
          </span>
        </h3>
        {escolhidas.length === 0 ? (
          <p className="text-sm text-text-muted">
            {candidatas.length
              ? 'Nenhuma foto escolhida. Inclua as fotos do dia que vão para o relatório.'
              : 'Nenhuma foto no diário.'}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {escolhidas.map((f, i) => {
              const erro = erros[`fotos.${f.foto_id}.legenda`]
              return (
                <li key={f.foto_id} className="rounded border border-border bg-bg-panel p-2">
                  <Miniatura
                    foto={f}
                    url={f.storage_key ? miniaturas.data?.[f.storage_key] : undefined}
                    rotulo={`a foto ${i + 1} do diário`}
                    aoAmpliar={() => setAberta(i)}
                  />
                  <div className="mt-2 flex items-start gap-1">
                    <span className="tabular mt-1.5 w-5 shrink-0 text-right text-xs font-semibold text-text-muted">
                      {i + 1}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <Input
                        aria-label={`Legenda da foto ${i + 1}`}
                        value={f.legenda}
                        maxLength={500}
                        disabled={!editavel}
                        title={!editavel ? motivoTravado : undefined}
                        aria-invalid={erro ? true : undefined}
                        placeholder={f.legenda_sugerida ?? 'Legenda'}
                        onChange={(e) => legenda(f.foto_id, e.target.value)}
                        className={`h-7 text-xs ${LEITURA}`}
                      />
                      <span className="mt-0.5 block text-2xs text-text-dim">
                        {rotuloDiarioFotoPapel(f.papel)}
                      </span>
                      {erro ? (
                        <span role="alert" className="block text-xs font-medium text-danger">
                          {erro}
                        </span>
                      ) : null}
                    </div>
                    {editavel ? (
                      <span className="flex shrink-0">
                        <IconButton
                          size="sm"
                          aria-label={`Subir a foto ${i + 1}`}
                          disabled={i === 0}
                          onClick={() => aoMudar(moverFoto(escolhidas, f.foto_id, -1))}
                        >
                          <ArrowUp size={13} />
                        </IconButton>
                        <IconButton
                          size="sm"
                          aria-label={`Descer a foto ${i + 1}`}
                          disabled={i === escolhidas.length - 1}
                          onClick={() => aoMudar(moverFoto(escolhidas, f.foto_id, 1))}
                        >
                          <ArrowDown size={13} />
                        </IconButton>
                        <IconButton
                          size="sm"
                          variant="danger"
                          aria-label={`Tirar a foto ${i + 1} do diário`}
                          onClick={() => tirar(f.foto_id)}
                        >
                          <X size={13} />
                        </IconButton>
                      </span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {candidatas.length ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text">
              Outras fotos do dia{' '}
              <span className="font-normal text-text-muted">
                ({contar(candidatas.length, 'foto', 'fotos')})
              </span>
            </h3>
            {editavel ? (
              <Button size="sm" variant="ghost" onClick={incluirTodas}>
                <ImagePlus size={12} /> Incluir todas
              </Button>
            ) : null}
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
            {candidatas.map((c, k) => (
              <li key={c.foto_id} className="min-w-0">
                <Miniatura
                  foto={{ ...c, legenda: c.legenda_sugerida ?? '' }}
                  url={miniaturas.data?.[c.storage_key]}
                  rotulo={`a outra foto do dia ${k + 1}`}
                  aoAmpliar={() => setAberta(escolhidas.length + k)}
                />
                <p
                  className="mt-1 line-clamp-2 text-xs text-text-muted"
                  title={c.legenda_sugerida ?? undefined}
                >
                  {c.legenda_sugerida ?? rotuloDiarioFotoPapel(c.papel)}
                </p>
                {editavel ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-1 w-full"
                    onClick={() => incluir(c)}
                    aria-label={`Incluir no diário a foto ${c.hora ? `das ${c.hora}` : k + 1}`}
                  >
                    <ImagePlus size={12} /> Incluir
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {aberta !== null && todas[aberta] ? (
        <FotoAmpliada
          fotos={todas}
          indice={aberta}
          noDiario={escolhidas.length}
          aoMudar={setAberta}
          aoFechar={() => setAberta(null)}
        />
      ) : null}
    </div>
  )
}

function FotoAmpliada({
  fotos,
  indice,
  noDiario,
  aoMudar,
  aoFechar
}: {
  fotos: FotoNaTela[]
  indice: number
  noDiario: number
  aoMudar: (i: number) => void
  aoFechar: () => void
}): ReactNode {
  const f = fotos[indice]!
  const grande = useUrls([f], 'grande')
  const url = f.storage_key ? grande.data?.[f.storage_key] : undefined
  const titulo =
    indice < noDiario
      ? `Foto ${indice + 1} do diário`
      : `Outra foto do dia (${indice - noDiario + 1})`
  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()} size="xl">
      <DialogHeader>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>
          {[rotuloDiarioFotoPapel(f.papel), f.hora].filter(Boolean).join(' · ')}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col items-center gap-2 bg-bg-elevated">
        {url ? (
          <img
            src={url}
            alt={f.legenda || titulo}
            className="max-h-[65vh] max-w-full object-contain"
          />
        ) : (
          <p className="py-10 text-sm text-text-muted">
            {grande.isLoading ? 'Carregando a foto…' : 'Sem a imagem.'}
          </p>
        )}
        <p className={cn('text-sm', f.legenda ? 'text-text' : 'text-text-muted')}>
          {f.legenda || 'Sem legenda'}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button
          variant="ghost"
          disabled={indice === 0}
          onClick={() => aoMudar(indice - 1)}
          aria-label="Foto anterior"
        >
          <ChevronLeft size={14} /> Anterior
        </Button>
        <Button
          variant="ghost"
          disabled={indice >= fotos.length - 1}
          onClick={() => aoMudar(indice + 1)}
          aria-label="Próxima foto"
        >
          Próxima <ChevronRight size={14} />
        </Button>
        <Button onClick={aoFechar}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}
