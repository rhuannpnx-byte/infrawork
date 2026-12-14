/**
 * A fila de uma equipe: as tarefas por fazer na ordem em que aparecem no app. Quem pode planejar arrasta a linha (ou
 * usa as setas na alça) para mudar a ordem; a nova ordem vai para o app da equipe na próxima atualização dele. O menu
 * de exportar gera a ordem de serviço da equipe (PDF ou Excel).
 */
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { Download, GripVertical } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownItem, DropdownLabel } from '@/components/ui/dropdown'
import { IconButton } from '@/components/ui/IconButton'
import { Secao } from '@/components/ui/secao'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  mover,
  ondeDaTarefa,
  oQueDaTarefa,
  prazoDaTarefa,
  temNovas,
  tituloDaTarefa,
  type TarefaDaFila
} from '../ordem'

export type FormatoOrdem = 'pdf' | 'xlsx'

const TOM_PRAZO = {
  normal: 'text-text-muted',
  atencao: 'text-warn font-semibold',
  vencido: 'text-danger font-semibold'
} as const

const chaveDa = (t: TarefaDaFila): string => `${t.tipo}:${t.id}`

export function FilaDaEquipe({
  nome,
  nota,
  fila,
  agora,
  podeOrdenar,
  motivo,
  aoOrdenar,
  aoAnunciar,
  aoExportar,
  exportando = false
}: {
  nome: string
  nota: string | null
  fila: TarefaDaFila[]
  agora: number
  podeOrdenar: boolean
  /** por que não ordena (vai na alça desabilitada) */
  motivo: string | null
  /** grava a fila inteira na ordem nova (lista vazia = volta à ordem do prazo) */
  aoOrdenar: (fila: TarefaDaFila[]) => void
  /** texto para o leitor de tela depois de mover */
  aoAnunciar: (texto: string) => void
  /** gera a ordem de serviço desta equipe */
  aoExportar?: (formato: FormatoOrdem) => void
  /** uma exportação está em andamento */
  exportando?: boolean
}): ReactNode {
  const [arrastando, setArrastando] = useState<number | null>(null)
  const [alvo, setAlvo] = useState<number | null>(null)
  // as setas mudam a ordem na tela na hora e gravam quando a pessoa para de mexer
  const [teclado, setTeclado] = useState<TarefaDaFila[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focar = useRef<string | null>(null)
  const alcas = useRef(new Map<string, HTMLButtonElement>())
  const lista = teclado ?? fila
  const priorizada = fila.some((t) => t.prioridade != null)
  const novas = temNovas(fila)

  useEffect(() => {
    if (!focar.current) return
    alcas.current.get(focar.current)?.focus()
    focar.current = null
  })
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const anunciar = (l: TarefaDaFila[], t: TarefaDaFila): void => {
    const i = l.findIndex((x) => chaveDa(x) === chaveDa(t))
    aoAnunciar(`${tituloDaTarefa(t)} na posição ${i + 1} de ${l.length}, na fila de ${nome}.`)
  }

  const soltar = (de: number, para: number): void => {
    setArrastando(null)
    setAlvo(null)
    // `para` é o vão antes da linha `para`: levando para baixo, a própria linha sai de cima
    const destino = para > de ? para - 1 : para
    if (destino === de) return
    const nova = mover(lista, de, destino)
    aoOrdenar(nova)
    anunciar(nova, lista[de]!)
  }

  const noTeclado = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const passo = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    const ponta = e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : null
    if (!passo && ponta == null) return
    e.preventDefault()
    const destino = ponta ?? i + passo
    if (destino < 0 || destino >= lista.length || destino === i) return
    const nova = mover(lista, i, destino)
    focar.current = chaveDa(lista[i]!)
    setTeclado(nova)
    anunciar(nova, lista[i]!)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      aoOrdenar(nova)
      setTeclado(null)
    }, 800)
  }

  const sobre = (e: DragEvent<HTMLLIElement>, i: number): void => {
    if (arrastando == null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = e.currentTarget.getBoundingClientRect()
    setAlvo(e.clientY < r.top + r.height / 2 ? i : i + 1)
  }

  return (
    <Secao
      titulo={nome}
      nota={nota}
      semRecuo
      className="self-start"
      acoes={
        <>
          <Badge variant={fila.length ? 'accent' : 'outline'}>
            {contar(fila.length, 'tarefa', 'tarefas')}
          </Badge>
          {podeOrdenar && priorizada ? (
            <Button
              variant="ghost"
              size="sm"
              title="Tira a ordem dada aqui: a fila volta a seguir o prazo, como no app"
              onClick={() => {
                aoOrdenar([])
                aoAnunciar(`A fila de ${nome} voltou à ordem do prazo.`)
              }}
            >
              Ordem pelo prazo
            </Button>
          ) : null}
          {aoExportar && fila.length ? (
            <Dropdown
              align="end"
              trigger={
                <IconButton
                  size="sm"
                  variant="ghost"
                  disabled={exportando}
                  aria-label={`Exportar a ordem de serviço de ${nome}`}
                  title={exportando ? 'Gerando a ordem de serviço…' : 'Exportar a ordem de serviço'}
                >
                  <Download size={14} />
                </IconButton>
              }
            >
              <DropdownLabel>Ordem de serviço</DropdownLabel>
              <DropdownItem onClick={() => aoExportar('pdf')}>PDF para imprimir</DropdownItem>
              <DropdownItem onClick={() => aoExportar('xlsx')}>Planilha do Excel</DropdownItem>
            </Dropdown>
          ) : null}
        </>
      }
    >
      {lista.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-text-muted">Nada por fazer.</p>
      ) : (
        <ol
          aria-label={`Fila de ${nome}`}
          className="border-t border-border"
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAlvo(null)
          }}
        >
          {lista.map((t, i) => {
            const prazo = prazoDaTarefa(t, agora)
            const titulo = tituloDaTarefa(t)
            return (
              <li
                key={chaveDa(t)}
                draggable={podeOrdenar}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', chaveDa(t))
                  setArrastando(i)
                }}
                onDragOver={(e) => sobre(e, i)}
                onDrop={(e) => {
                  e.preventDefault()
                  if (arrastando != null && alvo != null) soltar(arrastando, alvo)
                }}
                onDragEnd={() => {
                  setArrastando(null)
                  setAlvo(null)
                }}
                className={cn(
                  'relative flex items-start gap-2 border-b border-border px-2 py-2 last:border-b-0',
                  podeOrdenar && 'cursor-grab active:cursor-grabbing',
                  arrastando === i && 'opacity-40'
                )}
              >
                {alvo === i && arrastando != null ? (
                  <span aria-hidden className="absolute inset-x-0 -top-px h-0.5 bg-accent" />
                ) : null}
                {alvo === i + 1 && arrastando != null && i === lista.length - 1 ? (
                  <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" />
                ) : null}
                <IconButton
                  ref={(el) => {
                    if (el) alcas.current.set(chaveDa(t), el)
                    else alcas.current.delete(chaveDa(t))
                  }}
                  size="sm"
                  disabled={!podeOrdenar}
                  aria-label={`Mover ${titulo}: use as setas para cima e para baixo`}
                  title={podeOrdenar ? 'Arraste a linha ou use as setas' : (motivo ?? undefined)}
                  onKeyDown={(e) => noTeclado(e, i)}
                  className="shrink-0 cursor-grab"
                >
                  <GripVertical size={14} />
                </IconButton>
                <span className="mt-1 w-5 shrink-0 text-right text-sm font-semibold tabular text-text-dim">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        'truncate text-2xs font-semibold uppercase tracking-[0.06em]',
                        t.tipo === 'demanda' ? 'text-accent' : 'text-text-dim'
                      )}
                    >
                      {titulo}
                    </span>
                    {prazo ? (
                      <span className={cn('shrink-0 text-xs', TOM_PRAZO[prazo.tom])}>
                        {prazo.texto}
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm font-medium text-text">{oQueDaTarefa(t)}</p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs text-text-muted">
                      {ondeDaTarefa(t) || 'Sem local'}
                    </p>
                    <span className="flex shrink-0 items-center gap-1">
                      {t.tipo === 'programacao' && t.trecho.avanco_percentual > 0 ? (
                        <span className="text-xs tabular text-text-muted">
                          {Math.round(t.trecho.avanco_percentual)}%
                        </span>
                      ) : null}
                      {novas && t.prioridade == null ? (
                        <Badge
                          variant="warn"
                          title="Chegou depois da ordem dada: está no fim, pelo prazo"
                        >
                          Nova
                        </Badge>
                      ) : null}
                    </span>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </Secao>
  )
}
