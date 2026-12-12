import { useState } from 'react'
import { ImageOff, Loader2, ZoomIn } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { baixarEvidenciaAgora } from '@/core/sync/demandaListaSync'
import { cn } from '@/lib/cn'
import type { DemandaItemDto, FotoEvidenciaDto } from '@/types/demandas'
import { useFotoDeEvidencia } from './useDemandas'
import { VisorDeFoto } from './VisorDeFoto'

/** As fotos de evidência do item (a que o cliente mandou), do aparelho; tocar abre em tela cheia com zoom. */
export function Evidencias({
  obraId,
  item,
  rotulo,
  online,
}: {
  obraId: string
  item: DemandaItemDto
  rotulo: string
  online: boolean
}) {
  const [aberta, setAberta] = useState<{ url: string; titulo: string } | null>(null)
  if (item.evidencias.length === 0)
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed border-border-strong p-3 text-sm text-on-surface-dim">
        <ImageOff className="h-4 w-4 flex-shrink-0" aria-hidden />
        O pedido veio sem foto de evidência.
      </div>
    )
  return (
    <section aria-label="Fotos de evidência" className="space-y-2">
      <h2 className="rotulo">
        {item.evidencias.length === 1 ? 'Foto do pedido' : `Fotos do pedido (${item.evidencias.length})`}
      </h2>
      <ul className={cn('grid gap-2', item.evidencias.length > 1 && 'grid-cols-2')}>
        {item.evidencias.map((e, n) => (
          <li key={e.id}>
            <Evidencia
              obraId={obraId}
              pendenteNoServidor={item.situacao === 'aberto' || item.situacao === 'em_atendimento'}
              foto={e}
              item={item}
              titulo={`${rotulo} · evidência${item.evidencias.length > 1 ? ` ${n + 1}` : ''}`}
              online={online}
              onAbrir={setAberta}
            />
          </li>
        ))}
      </ul>
      {aberta && <VisorDeFoto url={aberta.url} titulo={aberta.titulo} onFechar={() => setAberta(null)} />}
    </section>
  )
}

function Evidencia({
  obraId,
  pendenteNoServidor,
  foto,
  item,
  titulo,
  online,
  onAbrir,
}: {
  obraId: string
  /** só a foto do item pendente fica guardada no aparelho */
  pendenteNoServidor: boolean
  foto: FotoEvidenciaDto
  item: DemandaItemDto
  titulo: string
  online: boolean
  onAbrir: (f: { url: string; titulo: string }) => void
}) {
  const url = useFotoDeEvidencia(foto.id)
  const [baixando, setBaixando] = useState(false)
  const [falhou, setFalhou] = useState(false)
  if (url)
    return (
      <button
        type="button"
        onClick={() => onAbrir({ url, titulo })}
        className="group relative block w-full overflow-hidden rounded-md border border-border bg-bg-elevated"
        aria-label={`Ampliar ${titulo}`}
        data-testid="foto-evidencia"
      >
        <img src={url} alt={titulo} className="aspect-[4/3] w-full object-cover" />
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white">
          <ZoomIn className="h-3.5 w-3.5" aria-hidden />
          Ampliar
        </span>
      </button>
    )
  return (
    <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-strong bg-bg-elevated p-3 text-center">
      {url === undefined ? (
        <Loader2 className="h-5 w-5 animate-spin text-on-surface-dim" aria-hidden />
      ) : (
        <>
          <p className="text-sm text-on-surface-dim">
            {falhou
              ? 'A foto não baixou.'
              : pendenteNoServidor
                ? 'A foto ainda não está no aparelho.'
                : 'Item encerrado: a foto do pedido não fica guardada no aparelho.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={!online || baixando}
            title={!online ? 'Sem internet' : undefined}
            onClick={() => {
              setBaixando(true)
              setFalhou(false)
              void baixarEvidenciaAgora({
                id: foto.id,
                obraId,
                itemId: item.id,
                storageKey: foto.storage_key,
                mime: foto.mime ?? 'image/jpeg',
              })
                .catch(() => setFalhou(true))
                .finally(() => setBaixando(false))
            }}
          >
            {baixando ? 'Baixando…' : 'Baixar agora'}
          </Button>
        </>
      )}
    </div>
  )
}
