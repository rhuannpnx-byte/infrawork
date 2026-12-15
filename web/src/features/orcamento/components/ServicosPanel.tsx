import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { toast } from 'sonner'
import { ChevronsRight, GripVertical, Link2Off, Plus, Search, Undo2 } from 'lucide-react'
import { IconButton } from '@/components/ui/IconButton'
import { cn } from '@/lib/utils'
import { contar } from '@/lib/rotulos'
import { Carregando } from '@/components/ui/estado'
import { AlcaGaveta } from '@/components/ui/alca-gaveta'
import { useLarguraGaveta } from '@/lib/gavetas/largura'
import { fmtBRL, fmtQtd } from '@/lib/money'
import type { ItemAlocacao, ItemOrcamentario } from '@/types/orcamento'
import { useAlocarReceitas, useCriarServico } from '../hooks/alocacao'
import { DRAG_RECEITAS, avisarAlocacao } from '../lib/alocacao-ui'
import { detalheDoErro } from '@/features/orcamento/lib/erro'
import { casaBusca } from '@/lib/texto/busca'
import { moverNaLista } from '@/lib/orcamento/ordem-servicos'
import {
  useOrdemEapServicos,
  useOrdemManualServicos,
  useReordenarServicos
} from '../hooks/ordem-servicos'

/** Tipo do arrasto de um serviço para mudar a ordem (o arrasto de receitas usa DRAG_RECEITAS). */
const DRAG_SERVICO = 'application/x-infrawork-servico'

interface Props {
  obraId: string
  servicos: ItemOrcamentario[]
  alocacoes: ItemAlocacao[]
  /** A planilha ainda está carregando: não dizer "nenhum serviço". */
  carregando?: boolean
  podeEditar: boolean
  /** Serviço destacado na planilha (clique alterna). */
  destacadoId: string | null
  onDestacar: (id: string | null) => void
  onAbrir: (id: string) => void
  onRecolher: () => void
}

/**
 * Painel "Serviços" ao lado da planilha de venda: lista os agrupadores com
 * venda, quantidade e preço unitário cheio. Clique destaca as receitas do
 * serviço na planilha; arrastar receitas para um serviço as aloca.
 *
 * A lista segue a ordem única dos serviços (EAP ou manual). Quem edita o
 * orçamento muda a ordem pela alça (arrastar ou setas); "Ordem da EAP" volta
 * ao padrão. Todas as telas, o MCP e o app de campo seguem essa ordem.
 */
export function ServicosPanel({
  obraId,
  servicos,
  alocacoes,
  carregando,
  podeEditar,
  destacadoId,
  onDestacar,
  onAbrir,
  onRecolher
}: Props): ReactNode {
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState('')
  const [dropAlvo, setDropAlvo] = useState<string | null>(null)
  const criar = useCriarServico()
  const alocar = useAlocarReceitas()
  const painel = useRef<HTMLElement>(null)
  const { largura, definir } = useLarguraGaveta('gaveta:orcamento.servicos')
  const { data: ordemManual = false } = useOrdemManualServicos(obraId)
  const reordenar = useReordenarServicos()
  const voltarEap = useOrdemEapServicos()
  // arrastar: índice da linha arrastada e o vão de destino (antes da linha `alvo`)
  const [arrastando, setArrastando] = useState<number | null>(null)
  const [alvo, setAlvo] = useState<number | null>(null)
  // a ordem nova fica na tela até a planilha recarregar (as setas gravam quando a pessoa para)
  const [local, setLocal] = useState<string[] | null>(null)
  const [anuncio, setAnuncio] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focar = useRef<string | null>(null)
  const alcas = useRef(new Map<string, HTMLButtonElement>())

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
  // a planilha recarregou com a ordem gravada: a ordem provisória sai
  useEffect(() => {
    if (!reordenar.isPending && !timer.current) setLocal(null)
  }, [servicos, reordenar.isPending])

  const filtrando = busca.trim() !== ''
  const podeOrdenar = podeEditar && !filtrando && servicos.length > 1
  const motivoOrdem = !podeEditar
    ? 'Sem permissão para mudar a ordem dos serviços'
    : filtrando
      ? 'Limpe a busca para mudar a ordem'
      : null

  const nReceitas = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of alocacoes) m.set(a.grupo_id, (m.get(a.grupo_id) ?? 0) + 1)
    return m
  }, [alocacoes])

  const ordenados = useMemo(() => {
    if (!local) return servicos
    const pos = new Map(local.map((id, i) => [id, i]))
    return [...servicos].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity))
  }, [servicos, local])

  const lista = useMemo(() => {
    return ordenados.filter((s) => casaBusca(busca, s.codigo, s.descricao))
  }, [ordenados, busca])

  const gravarOrdem = async (ids: string[]): Promise<void> => {
    try {
      await reordenar.mutateAsync({ obra_id: obraId, ids })
    } catch (err) {
      setLocal(null)
      toast.error(`Não foi possível mudar a ordem. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  const anunciar = (ids: string[], id: string): void => {
    const s = servicos.find((x) => x.id === id)
    setAnuncio(
      `${s?.codigo ?? ''} ${s?.descricao ?? ''} na posição ${ids.indexOf(id) + 1} de ${ids.length}.`
    )
  }

  const soltar = (de: number, para: number): void => {
    setArrastando(null)
    setAlvo(null)
    // `para` é o vão antes da linha `para`: levando para baixo, a própria linha sai de cima
    const destino = para > de ? para - 1 : para
    if (destino === de) return
    const ids = moverNaLista(
      lista.map((s) => s.id),
      de,
      destino
    )
    setLocal(ids)
    anunciar(ids, lista[de]!.id)
    void gravarOrdem(ids)
  }

  const noTeclado = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const passo = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    const ponta = e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : null
    if (!passo && ponta == null) return
    e.preventDefault()
    e.stopPropagation()
    const destino = ponta ?? i + passo
    if (destino < 0 || destino >= lista.length || destino === i) return
    const ids = moverNaLista(
      lista.map((s) => s.id),
      i,
      destino
    )
    focar.current = lista[i]!.id
    setLocal(ids)
    anunciar(ids, lista[i]!.id)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void gravarOrdem(ids)
    }, 800)
  }

  const sobreServico = (e: DragEvent<HTMLDivElement>, i: number): boolean => {
    if (arrastando == null || !e.dataTransfer.types.includes(DRAG_SERVICO)) return false
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = e.currentTarget.getBoundingClientRect()
    setAlvo(e.clientY < r.top + r.height / 2 ? i : i + 1)
    return true
  }

  const ordemEap = async (): Promise<void> => {
    try {
      await voltarEap.mutateAsync(obraId)
      setLocal(null)
      setAnuncio('Os serviços voltaram à ordem da EAP.')
      toast.success('Os serviços voltaram à ordem da EAP.')
    } catch (err) {
      toast.error(
        `Não foi possível voltar à ordem da EAP. ${detalheDoErro(err) ?? 'Tente de novo.'}`
      )
    }
  }

  const onDrop = async (e: DragEvent, grupoId: string): Promise<void> => {
    e.preventDefault()
    setDropAlvo(null)
    const raw = e.dataTransfer.getData(DRAG_RECEITAS)
    if (!raw) return
    const ids = JSON.parse(raw) as string[]
    try {
      const r = await alocar.mutateAsync({ obra_id: obraId, grupo_id: grupoId, receita_ids: ids })
      avisarAlocacao(r.alocadas, r.avisos)
    } catch (err) {
      toast.error(`Não foi possível agrupar as receitas. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  const criarServico = async (): Promise<void> => {
    const nome = novo.trim()
    if (!nome) return
    try {
      const r = await criar.mutateAsync({ obra_id: obraId, descricao: nome })
      setNovo('')
      toast.success(`Serviço ${r.codigo} criado.`)
    } catch (err) {
      toast.error(`Não foi possível criar o serviço. ${detalheDoErro(err) ?? 'Tente de novo.'}`)
    }
  }

  return (
    <aside
      ref={painel}
      aria-label="Serviços"
      className="relative w-[320px] shrink-0 border-l border-border bg-bg-panel flex flex-col min-h-0"
      style={largura ? { width: largura } : undefined}
    >
      <div className="flex items-center gap-2 px-3 h-10 border-b border-border">
        <h2 className="text-md font-semibold text-text flex-1">
          Serviços <span className="font-normal text-text-muted tabular">{servicos.length}</span>
        </h2>
        {servicos.length > 1 ? (
          ordemManual ? (
            <button
              type="button"
              onClick={() => void ordemEap()}
              disabled={!podeEditar || voltarEap.isPending}
              title={
                podeEditar
                  ? 'A ordem foi definida à mão. Clique para voltar a seguir a EAP da planilha de venda'
                  : 'Ordem definida à mão. Sem permissão para voltar à ordem da EAP'
              }
              className="inline-flex items-center gap-1 h-6 px-1.5 rounded text-xs text-text-muted hover:text-text hover:bg-bg-hover disabled:opacity-60 disabled:hover:bg-transparent"
            >
              <Undo2 size={12} />
              Ordem da EAP
            </button>
          ) : (
            <span
              className="text-xs text-text-dim"
              title="Os serviços seguem a ordem da EAP da planilha de venda. Arraste pela alça para mudar."
            >
              Ordem da EAP
            </span>
          )
        ) : null}
        <button
          type="button"
          onClick={onRecolher}
          title="Recolher os serviços"
          aria-label="Recolher os serviços"
          className="w-7 h-7 grid place-items-center rounded text-text-muted hover:text-text hover:bg-bg-hover"
        >
          <ChevronsRight size={14} />
        </button>
      </div>

      {servicos.length > 8 ? (
        <div className="px-2 py-1.5 border-b border-border">
          <div className="flex items-center gap-1.5 h-8 px-2 rounded bg-bg-panel border border-border-strong focus-within:border-accent">
            <Search size={12} className="text-text-dim" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar serviço"
              aria-label="Buscar serviço"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-dim"
            />
          </div>
        </div>
      ) : null}

      <span role="status" aria-live="polite" className="sr-only">
        {anuncio}
      </span>
      <div
        className="flex-1 overflow-auto"
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAlvo(null)
        }}
      >
        {lista.map((s, i) => {
          const qtd = Number(s.quantidade_referencia ?? 0)
          const venda = Number(s.venda_total_calc ?? 0)
          const unit = qtd > 0 ? venda / qtd : null
          const ativo = destacadoId === s.id
          const semVinculo = !s.servico_id && !s.indireto_id
          return (
            <div
              key={s.id}
              onDragOver={(e) => {
                if (sobreServico(e, i)) return
                if (!podeEditar || !e.dataTransfer.types.includes(DRAG_RECEITAS)) return
                e.preventDefault()
                setDropAlvo(s.id)
              }}
              onDragLeave={() => setDropAlvo((d) => (d === s.id ? null : d))}
              onDrop={(e) => {
                if (arrastando != null && e.dataTransfer.types.includes(DRAG_SERVICO)) {
                  e.preventDefault()
                  if (alvo != null) soltar(arrastando, alvo)
                  return
                }
                void onDrop(e, s.id)
              }}
              tabIndex={0}
              aria-current={ativo || undefined}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter') onAbrir(s.id)
                else if (e.key === ' ') {
                  e.preventDefault()
                  onDestacar(ativo ? null : s.id)
                }
              }}
              className={cn(
                'group relative px-3 py-2 border-b border-border cursor-pointer focus-visible:outline-none focus-visible:bg-bg-active',
                ativo ? 'bg-accent-glow-strong' : 'hover:bg-bg-hover',
                dropAlvo === s.id && 'bg-accent-glow ring-1 ring-inset ring-accent',
                arrastando === i && 'opacity-40'
              )}
              onClick={() => onDestacar(ativo ? null : s.id)}
              onDoubleClick={() => onAbrir(s.id)}
              title="Clique para destacar as receitas na planilha; duplo clique ou Enter para abrir"
            >
              {alvo === i && arrastando != null ? (
                <span aria-hidden className="absolute inset-x-0 -top-px h-0.5 bg-accent" />
              ) : null}
              {alvo === i + 1 && arrastando != null && i === lista.length - 1 ? (
                <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" />
              ) : null}
              <div className="flex items-baseline gap-2">
                <IconButton
                  ref={(el) => {
                    if (el) alcas.current.set(s.id, el)
                    else alcas.current.delete(s.id)
                  }}
                  size="sm"
                  draggable={podeOrdenar}
                  disabled={!podeOrdenar}
                  onDragStart={(e) => {
                    e.stopPropagation()
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData(DRAG_SERVICO, s.id)
                    setArrastando(i)
                  }}
                  onDragEnd={() => {
                    setArrastando(null)
                    setAlvo(null)
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => noTeclado(e, i)}
                  aria-label={`Mover ${s.codigo} ${s.descricao}: use as setas para cima e para baixo`}
                  title={
                    podeOrdenar
                      ? 'Arraste ou use as setas para mudar a ordem'
                      : (motivoOrdem ?? undefined)
                  }
                  className="-ml-1.5 shrink-0 self-center h-5 w-5 cursor-grab text-text-dim disabled:cursor-default"
                >
                  <GripVertical size={12} />
                </IconButton>
                <span className="text-xs tabular text-text-dim">{s.codigo}</span>
                <span className="text-sm text-text font-medium truncate flex-1">{s.descricao}</span>
                <span className="text-sm tabular-nums text-text">{fmtBRL(venda)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-text-muted">
                <span className="tabular-nums">
                  {qtd > 0 ? `${fmtQtd(qtd)} ${s.unidade_referencia ?? ''}` : 'Sem quantidade'}
                </span>
                {unit !== null ? (
                  <span className="tabular-nums">
                    · {fmtBRL(unit)}/{s.unidade_referencia?.trim() || 'un'}
                  </span>
                ) : null}
                <span className="ml-auto">
                  {contar(nReceitas.get(s.id) ?? 0, 'receita', 'receitas')}
                </span>
                {semVinculo ? (
                  <span
                    role="img"
                    aria-label="Sem composição vinculada"
                    title="Sem composição vinculada: não entra em custo, programação e produção"
                  >
                    <Link2Off size={12} className="text-warn" />
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onAbrir(s.id)
                  }}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 font-semibold text-accent hover:underline"
                >
                  Abrir
                </button>
              </div>
            </div>
          )
        })}
        {carregando ? (
          <Carregando className="px-4" />
        ) : servicos.length === 0 ? (
          <div className="p-4 text-sm text-text-muted">
            Nenhum serviço ainda. Selecione receitas na planilha e use &quot;Agrupar em um
            serviço&quot;, ou crie um serviço abaixo e arraste as receitas para ele.
          </div>
        ) : null}
      </div>

      {podeEditar ? (
        <div className="p-2 border-t border-border">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void criarServico()
            }}
            className="flex items-center gap-1.5 h-8 px-2 rounded border border-dashed border-border-strong focus-within:border-accent"
          >
            <Plus size={12} className="text-text-dim" />
            <input
              value={novo}
              onChange={(e) => setNovo(e.target.value)}
              placeholder="Novo serviço (Enter para criar)"
              aria-label="Nome do novo serviço"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-dim"
              disabled={criar.isPending}
            />
          </form>
        </div>
      ) : null}
      <AlcaGaveta
        alvo={painel}
        lado="direita"
        rotulo="Serviços"
        largura={largura}
        aoDefinir={definir}
        maximo={() => window.innerWidth - 400}
      />
    </aside>
  )
}
