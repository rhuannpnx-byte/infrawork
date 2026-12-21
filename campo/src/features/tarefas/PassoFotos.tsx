import { Camera, Check, Clock, Share2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import type { SyncStatus } from '@/core/db/entities'
import { contar } from '@/lib/texto'
import { Passo } from './TelaTarefa'

export interface FotoDaTarefa {
  id: string
  /** a miniatura (null = o arquivo já saiu do aparelho) */
  url: string | null
  syncStatus: SyncStatus
}

/** Quantas miniaturas cabem ao lado do botão sem cortar o nome dele (no celular de 360 px). */
const MINIATURAS = 2

/**
 * Passo 2 da tarefa: as fotos. As miniaturas das últimas fotos (tocar abre em tela cheia), quantas há ao todo e o
 * botão de tirar outra. A tarefa aceita quantas fotos forem precisas.
 */
export function PassoFotos({
  numero,
  atual,
  fotos,
  doServidor,
  onFoto,
  onAbrir,
  onCompartilhar,
}: {
  numero: number
  atual: boolean
  /** as fotos da tarefa neste aparelho, da mais antiga para a mais nova */
  fotos: FotoDaTarefa[]
  /** fotos que só estão no servidor (de outro aparelho, ou que este já apagou) */
  doServidor: number
  onFoto: () => void
  onAbrir: (foto: FotoDaTarefa) => void
  /** a tarefa em andamento manda as fotos (só as imagens) pelo compartilhamento do aparelho */
  onCompartilhar?: (() => void) | null
}) {
  const total = fotos.length + doServidor
  const naTela = fotos.slice(-MINIATURAS)
  const aMais = total - naTela.length
  return (
    <Passo
      numero={numero}
      titulo="Fotos"
      detalhe={total > 0 ? contar(total, 'foto', 'fotos') : null}
      feito={total > 0}
      atual={atual}
      testId="passo-fotos"
    >
      <div className="flex items-center gap-2">
        {naTela.map((f, n) => {
          const posicao = fotos.length - naTela.length + n + 1
          const naFila = f.syncStatus !== 'SYNCED'
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onAbrir(f)}
              disabled={!f.url}
              className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-md border border-border bg-bg-elevated"
              // a foto já enviada não fica no aparelho: no lugar da miniatura, o visto de enviada
              aria-label={
                f.url ? `Abrir a foto ${posicao}${naFila ? ' (aguardando envio)' : ''}` : `Foto ${posicao}: enviada`
              }
              data-testid="miniatura-da-foto"
              data-envio={naFila ? 'aguardando' : 'enviado'}
            >
              {f.url ? (
                <img src={f.url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-ok/15 text-ok" aria-hidden>
                  <Check className="h-5 w-5" />
                </span>
              )}
              {naFila && (
                <span className="absolute bottom-0.5 right-0.5 rounded bg-black/65 p-0.5 text-white" aria-hidden>
                  <Clock className="h-3 w-3" />
                </span>
              )}
            </button>
          )
        })}
        {aMais > 0 && naTela.length > 0 && (
          <span className="tabular flex-shrink-0 text-sm font-semibold text-on-surface-dim" data-testid="fotos-a-mais">
            +{aMais}
          </span>
        )}
        {onCompartilhar && fotos.some((f) => !!f.url) && (
          <Button
            variant="outline"
            size="icon"
            className="h-12 w-12"
            onClick={onCompartilhar}
            aria-label="Compartilhar as fotos"
            data-testid="compartilhar-fotos-da-tarefa"
          >
            <Share2 className="h-5 w-5" aria-hidden />
          </Button>
        )}
        <Button
          variant={atual ? 'primary' : 'outline'}
          className="h-12 min-w-0 flex-1 px-2"
          onClick={onFoto}
          data-testid="tirar-foto"
        >
          <Camera className="h-5 w-5 flex-shrink-0" aria-hidden />
          <span className="truncate">{total > 0 ? 'Outra foto' : 'Tirar foto'}</span>
        </Button>
      </div>
    </Passo>
  )
}
