import {
  memo,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent,
  type ReactNode,
  type SetStateAction
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Minus,
  Folder,
  FileText,
  Filter,
  Plus,
  Trash2,
  MoreVertical,
  ArrowUp,
  ArrowDown,
  Move,
  Split,
  Unlink
} from 'lucide-react'
import { toast } from 'sonner'
import { Dropdown, DropdownItem } from '@/components/ui/dropdown'
import { Popover } from '@/components/ui/popover'
import { Carregando } from '@/components/ui/estado'
import { AlcaColuna } from '@/components/ui/alca-coluna'
import { useLargurasColunas } from '@/lib/tabelas/useLargurasColunas'
import { fmtBRL, fmtPct2, parseBR } from '@/lib/money'
import { cn } from '@/lib/utils'
import {
  erroCodigoReferencia,
  useDeleteItem,
  useReorderItem,
  useSalvarCodigoReferencia,
  useUpsertItem
} from '../hooks/plan-orc'
import { PlanOrcInlineCell } from './PlanOrcInlineCell'
import { AlocacaoGlyph } from './AlocacaoGlyph'
import { DRAG_RECEITAS } from '../lib/alocacao-ui'
import { alternarGrupo, estadoDoGrupo, idsPorGrupo, idsSelecionaveis } from '../lib/selecao-grupo'
import {
  ALOC_STATUS_LABEL,
  type AlocInfo,
  type AlocStatus,
  type ItemTreeNode
} from '@/types/orcamento'
import { useConfirm } from '@/components/modals/ConfirmDialog'

interface Props {
  obraId: string
  flat: ItemTreeNode[]
  /** Estado da consulta da planilha: sem itens, a árvore diz se ainda carrega ou se não carregou. */
  estado?: 'carregando' | 'erro' | 'pronto'
  /** Editar a planilha de venda (quantidade, preço, itens). */
  podeEditar: boolean
  /** Editar o código do órgão: só o perfil, porque ele não muda valor e vale com a planilha travada. */
  podeEditarCodigo?: boolean
  /** Por que a planilha não pode ser editada (dica dos campos desabilitados). */
  motivoSomenteLeitura?: string
  /** Agrupar/ratear esta receita (com a cadeia travada: só receitas de aditivo). */
  podeAlocar: (node: ItemTreeNode) => boolean
  selectedIds: Set<string>
  /** Setter direto do estado de seleção: "selecionar todos" no cabeçalho e a caixa de cada etapa (o grupo). */
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>
  onToggleSelect: (
    id: string,
    e?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }
  ) => void
  onSelect: (id: string) => void
  onNewChild: (parent: ItemTreeNode | null) => void
  onMover: (node: ItemTreeNode) => void
  expandedIds: Set<string>
  setExpandedIds: (next: Set<string>) => void
  /** Situação de alocação por receita/etapa. */
  alocInfo: Map<string, AlocInfo>
  /** Filtro da coluna de alocação (vazio = todos). */
  filtroAloc: Set<AlocStatus>
  setFiltroAloc: (next: Set<AlocStatus>) => void
  /** Receitas do serviço destacado no painel → fração (null = sem destaque). */
  destaque: Map<string, number> | null
  onRatear: (node: ItemTreeNode) => void
  onRemoverAlocacao: (node: ItemTreeNode) => void
}

const ROW_HEIGHT = 28

/** Larguras padrão das colunas da planilha; o usuário ajusta no cabeçalho e o navegador guarda. */
const COLUNAS_PLANILHA = {
  item: 410,
  codRef: 110,
  un: 60,
  qtd: 126,
  vendaUnit: 130,
  vendaTotal: 130,
  custoTotal: 130,
  lucro: 80
}
type LargurasPlanilha = Record<keyof typeof COLUNAS_PLANILHA, number>
/** Só algarismos, ponto e vírgula: o que o `parseBR` entende como número. */
const NUMERO = /^\d[\d.,]*$/
const FILTROS: AlocStatus[] = ['sem', 'saldo', 'rateado', 'unico']

export function PlanOrcTree({
  obraId,
  flat,
  estado = 'pronto',
  podeEditar,
  podeEditarCodigo = false,
  motivoSomenteLeitura,
  podeAlocar,
  selectedIds,
  setSelectedIds,
  onToggleSelect,
  onSelect,
  onNewChild,
  onMover,
  expandedIds,
  setExpandedIds,
  alocInfo,
  filtroAloc,
  setFiltroAloc,
  destaque,
  onRatear,
  onRemoverAlocacao
}: Props): ReactNode {
  const parentRef = useRef<HTMLDivElement>(null)
  const [filtroAberto, setFiltroAberto] = useState(false)

  // Filtro por situação de alocação: receitas que batem + seus ancestrais.
  const permitidos = useMemo(() => {
    if (filtroAloc.size === 0) return null
    const byId = new Map(flat.map((n) => [n.id, n]))
    const ok = new Set<string>()
    for (const n of flat) {
      if (n.tipo !== 'receita') continue
      const st = alocInfo.get(n.id)?.status ?? 'sem'
      if (!filtroAloc.has(st)) continue
      let cur: ItemTreeNode | undefined = n
      while (cur && !ok.has(cur.id)) {
        ok.add(cur.id)
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
      }
    }
    return ok
  }, [flat, alocInfo, filtroAloc])

  // Esconde filhos de etapas recolhidas (e, com filtro, o que não bate)
  const visible = useMemo(() => {
    const out: ItemTreeNode[] = []
    let hideUntilDepth: number | null = null
    for (const node of flat) {
      if (hideUntilDepth !== null) {
        if (node.depth > hideUntilDepth) continue
        hideUntilDepth = null
      }
      if (permitidos && !permitidos.has(node.id)) continue
      out.push(node)
      if (node.tipo === 'etapa' && !expandedIds.has(node.id)) hideUntilDepth = node.depth
    }
    return out
  }, [flat, expandedIds, permitidos])

  const {
    larguras: w,
    definir,
    restaurar
  } = useLargurasColunas('grade:/orcamento/obra/plan-orc', COLUNAS_PLANILHA)
  const somaLarguras = Object.values(w).reduce((a, b) => a + b, 0)

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12
  })

  const toggleExpand = (id: string): void => {
    const next = new Set(expandedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setExpandedIds(next)
  }

  // Seleção por grupo: a caixa da etapa marca tudo o que está dentro dela (também o que está recolhido), para
  // somar ou agrupar as receitas do grupo de uma vez. Com filtro, só as receitas que passam nele. Marcar é livre
  // (também com a planilha travada ou para quem só lê, para somar); agrupar e excluir conferem a permissão.
  const opcoesSelecao = useMemo(
    () => ({
      selecionavel: (_n: ItemTreeNode) => true,
      passaFiltro:
        filtroAloc.size === 0
          ? null
          : (n: ItemTreeNode) => filtroAloc.has(alocInfo.get(n.id)?.status ?? 'sem')
    }),
    [filtroAloc, alocInfo]
  )
  const grupos = useMemo(() => idsPorGrupo(flat, opcoesSelecao), [flat, opcoesSelecao])
  const todosIds = useMemo(() => idsSelecionaveis(flat, opcoesSelecao), [flat, opcoesSelecao])
  const headerSelectState = estadoDoGrupo(todosIds, selectedIds)
  const onToggleSelectAll = (): void => setSelectedIds((prev) => alternarGrupo(todosIds, prev))
  const alternarSelecao = (node: ItemTreeNode): void => {
    const grupo = node.tipo === 'etapa' ? grupos.get(node.id) : undefined
    if (grupo) setSelectedIds((prev) => alternarGrupo(grupo, prev))
    else onToggleSelect(node.id)
  }

  // Arrastar: a receita (ou todas as receitas selecionadas, se ela estiver na seleção)
  const receitasSelecionadas = useMemo(
    () => flat.filter((n) => n.tipo === 'receita' && selectedIds.has(n.id)).map((n) => n.id),
    [flat, selectedIds]
  )
  const onDragStart = (e: DragEvent, node: ItemTreeNode): void => {
    // só as marcadas que esta pessoa pode agrupar (marcar é livre, agrupar não)
    const arrastaveis = receitasSelecionadas.filter((id) => {
      const n = flat.find((f) => f.id === id)
      return !!n && podeAlocar(n)
    })
    const ids = selectedIds.has(node.id) && arrastaveis.length > 0 ? arrastaveis : [node.id]
    e.dataTransfer.setData(DRAG_RECEITAS, JSON.stringify(ids))
    e.dataTransfer.effectAllowed = 'copy'
  }

  const toggleFiltro = (st: AlocStatus): void => {
    const next = new Set(filtroAloc)
    if (next.has(st)) next.delete(st)
    else next.add(st)
    setFiltroAloc(next)
  }

  return (
    <div data-density="compact" ref={parentRef} className="h-full overflow-auto">
      <div style={{ minWidth: 32 + 26 + somaLarguras + 80 }}>
        <div className="flex items-center text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim bg-bg-elevated border-b border-border-strong sticky top-0 z-10">
          <div
            className="shrink-0 flex items-center justify-center"
            style={{ width: 32 }}
            title={
              todosIds.length > 0
                ? headerSelectState === 'all'
                  ? 'Desmarcar todos'
                  : filtroAloc.size > 0
                    ? 'Selecionar todas as receitas do filtro'
                    : 'Selecionar todos os itens'
                : undefined
            }
          >
            {todosIds.length > 0 ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={
                  headerSelectState === 'all'
                    ? true
                    : headerSelectState === 'some'
                      ? 'mixed'
                      : false
                }
                aria-label={
                  filtroAloc.size > 0
                    ? 'Selecionar todas as receitas do filtro'
                    : 'Selecionar todos os itens'
                }
                onClick={onToggleSelectAll}
                className="group/caixa w-6 h-6 grid place-items-center rounded"
              >
                <span
                  className={cn(
                    'w-4 h-4 inline-flex items-center justify-center rounded-sm border',
                    headerSelectState === 'all'
                      ? 'border-accent bg-accent text-[color:var(--on-accent)]'
                      : headerSelectState === 'some'
                        ? 'border-accent bg-accent/40 text-[color:var(--on-accent)]'
                        : 'border-border-strong bg-bg-panel group-hover/caixa:border-accent'
                  )}
                >
                  {headerSelectState === 'all' ? (
                    <Check size={12} strokeWidth={3} />
                  ) : headerSelectState === 'some' ? (
                    <Minus size={12} strokeWidth={3} />
                  ) : null}
                </span>
              </button>
            ) : null}
          </div>
          {/* Alocação: filtro */}
          <div className="shrink-0 flex items-center justify-center" style={{ width: 26 }}>
            <Popover
              open={filtroAberto}
              onOpenChange={setFiltroAberto}
              trigger={
                <button
                  type="button"
                  onClick={() => setFiltroAberto((o) => !o)}
                  aria-label="Filtrar por situação de agrupamento"
                  aria-expanded={filtroAberto}
                  title="Filtrar por situação de agrupamento"
                  className={cn(
                    'w-6 h-6 grid place-items-center rounded hover:bg-bg-hover',
                    filtroAloc.size > 0 ? 'text-accent' : 'text-text-dim'
                  )}
                >
                  <Filter size={12} className={filtroAloc.size > 0 ? 'fill-current' : ''} />
                </button>
              }
              className="w-[220px] p-1 normal-case tracking-normal font-sans"
            >
              <div className="px-2 py-1 text-xs text-text-muted">Mostrar só as receitas</div>
              {FILTROS.map((st) => (
                <label
                  key={st}
                  className="flex items-center gap-2 px-2 py-1.5 rounded text-sm text-text hover:bg-bg-hover cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={filtroAloc.has(st)}
                    onChange={() => toggleFiltro(st)}
                    className="accent-[var(--accent)]"
                  />
                  <AlocacaoGlyph info={exemplo(st)} />
                  {ALOC_STATUS_LABEL[st]}
                </label>
              ))}
              {filtroAloc.size > 0 ? (
                <button
                  type="button"
                  onClick={() => setFiltroAloc(new Set())}
                  className="w-full text-left px-2 py-1.5 text-sm font-semibold text-accent hover:underline"
                >
                  Limpar filtro
                </button>
              ) : null}
            </Popover>
          </div>
          {/* a descrição fica com a sobra da largura: a grade ocupa a área toda e as ações ficam no fim */}
          <div
            className="px-2 py-1.5 relative overflow-hidden celula-ajustavel"
            style={{ flex: `1 0 ${w.item}px` }}
          >
            Item
            <AlcaColuna
              rotulo="Item"
              largura={w.item}
              aoMudar={(v, f) => definir('item', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.codRef }}
            title="Código do serviço na tabela do órgão (SICRO, SINAPI, tabela estadual)"
          >
            Código
            <AlcaColuna
              rotulo="Código"
              largura={w.codRef}
              aoMudar={(v, f) => definir('codRef', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-center relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.un }}
          >
            Un.
            <AlcaColuna
              rotulo="Un."
              largura={w.un}
              aoMudar={(v, f) => definir('un', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-right tabular-nums relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.qtd }}
          >
            Qtd
            <AlcaColuna
              rotulo="Qtd"
              largura={w.qtd}
              aoMudar={(v, f) => definir('qtd', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-right tabular-nums relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.vendaUnit }}
          >
            Venda unit.
            <AlcaColuna
              rotulo="Venda unit."
              largura={w.vendaUnit}
              aoMudar={(v, f) => definir('vendaUnit', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-right tabular-nums relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.vendaTotal }}
          >
            Venda total
            <AlcaColuna
              rotulo="Venda total"
              largura={w.vendaTotal}
              aoMudar={(v, f) => definir('vendaTotal', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-right tabular-nums relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.custoTotal }}
          >
            Custo total
            <AlcaColuna
              rotulo="Custo total"
              largura={w.custoTotal}
              aoMudar={(v, f) => definir('custoTotal', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div
            className="px-2 py-1.5 text-right tabular-nums relative shrink-0 overflow-hidden celula-ajustavel"
            style={{ width: w.lucro }}
          >
            Lucro %
            <AlcaColuna
              rotulo="Lucro %"
              largura={w.lucro}
              aoMudar={(v, f) => definir('lucro', v, f)}
              aoRestaurar={restaurar}
            />
          </div>
          <div className="px-2 py-1.5 text-center shrink-0" style={{ width: 80 }}>
            Ações
          </div>
        </div>

        {/* Lista virtualizada: o cabeçalho rola junto e as linhas de folga cobrem a altura dele */}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const node = visible[vi.index]
            return (
              <div
                key={node.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${vi.start}px)`,
                  height: ROW_HEIGHT
                }}
              >
                <PlanOrcRow
                  node={node}
                  obraId={obraId}
                  podeEditar={podeEditar}
                  podeEditarCodigo={podeEditarCodigo}
                  motivoSomenteLeitura={motivoSomenteLeitura}
                  podeAlocar={podeAlocar(node)}
                  selecao={
                    node.tipo === 'etapa'
                      ? estadoDoGrupo(grupos.get(node.id) ?? [], selectedIds)
                      : selectedIds.has(node.id)
                        ? 'all'
                        : 'none'
                  }
                  podeMarcar={node.tipo === 'etapa' ? (grupos.get(node.id)?.length ?? 0) > 0 : true}
                  isExpanded={expandedIds.has(node.id)}
                  info={alocInfo.get(node.id)}
                  destaque={destaque ? (destaque.get(node.id) ?? null) : null}
                  emDestaque={destaque !== null}
                  onToggle={() => toggleExpand(node.id)}
                  onToggleSelect={() => alternarSelecao(node)}
                  onOpen={() => onSelect(node.id)}
                  onNewChild={() => onNewChild(node)}
                  onMover={() => onMover(node)}
                  onRatear={() => onRatear(node)}
                  onRemoverAlocacao={() => onRemoverAlocacao(node)}
                  onDragStart={(e) => onDragStart(e, node)}
                  w={w}
                />
              </div>
            )
          })}
        </div>
      </div>
      {visible.length > 0 || estado === 'erro' ? null : estado === 'carregando' ? (
        <Carregando
          texto="Carregando a planilha orçamentária…"
          className="sticky left-0 justify-center"
        />
      ) : (
        <div className="sticky left-0 p-8 text-center text-sm text-text-muted">
          {filtroAloc.size > 0
            ? 'Nenhuma receita nessa situação.'
            : podeEditar
              ? 'A planilha ainda não tem itens. Use "Novo item" ou "Importar planilha".'
              : 'A planilha ainda não tem itens.'}
        </div>
      )}
    </div>
  )
}

/** Info fictícia só para desenhar o símbolo de cada filtro. */
function exemplo(st: AlocStatus): AlocInfo {
  if (st === 'rateado')
    return {
      status: 'rateado',
      fracao: 1,
      destinos: [0.6, 0.4].map((f) => ({
        servico: { id: '', codigo: '', descricao: '' } as never,
        alocacao: { fracao: f } as never
      }))
    }
  return { status: st, fracao: st === 'saldo' ? 0.6 : st === 'unico' ? 1 : 0, destinos: [] }
}

interface RowProps {
  node: ItemTreeNode
  obraId: string
  podeEditar: boolean
  podeEditarCodigo: boolean
  motivoSomenteLeitura?: string
  podeAlocar: boolean
  /** Caixa de seleção: na etapa, quanto do grupo (o que está dentro dela) está marcado. */
  selecao: 'none' | 'some' | 'all'
  /** A caixa aparece: o item pode ser marcado (na etapa, há algo no grupo que pode). */
  podeMarcar: boolean
  isExpanded: boolean
  info: AlocInfo | undefined
  /** Fração desta receita no serviço destacado (null = não pertence). */
  destaque: number | null
  /** Há um serviço destacado no painel. */
  emDestaque: boolean
  onToggle: () => void
  onToggleSelect: () => void
  onOpen: () => void
  onNewChild: () => void
  onMover: () => void
  onRatear: () => void
  onRemoverAlocacao: () => void
  onDragStart: (e: DragEvent) => void
  /** Larguras das colunas (ajustáveis no cabeçalho). */
  w: LargurasPlanilha
}

const PlanOrcRow = memo(function PlanOrcRow({
  node,
  obraId,
  podeEditar,
  podeEditarCodigo,
  motivoSomenteLeitura,
  podeAlocar,
  selecao,
  podeMarcar,
  isExpanded,
  info,
  destaque,
  emDestaque,
  onToggle,
  onToggleSelect,
  onOpen,
  onNewChild,
  onMover,
  onRatear,
  onRemoverAlocacao,
  onDragStart,
  w
}: RowProps): ReactNode {
  const upsert = useUpsertItem()
  const salvarCodigo = useSalvarCodigoReferencia()
  const del = useDeleteItem()
  const reorder = useReorderItem()
  const confirm = useConfirm()
  const isEtapa = node.tipo === 'etapa'
  const isReceita = node.tipo === 'receita'
  const alocada = isReceita && (info?.destinos.length ?? 0) > 0
  const isSelected = selecao === 'all'

  const nomeCampo = (field: 'quantidade' | 'venda_unitaria'): string =>
    `${field === 'quantidade' ? 'a quantidade' : 'a venda unitária'} de ${node.codigo}`

  // a receita não fica sem quantidade nem sem venda unitária, e texto que não é número não vira zero
  const validarReceita =
    (field: 'quantidade' | 'venda_unitaria') =>
    (texto: string): string | null => {
      if (texto === '') return `Informe ${nomeCampo(field)}.`
      if (!NUMERO.test(texto) || !Number.isFinite(parseBR(texto).toNumber()))
        return `Digite ${nomeCampo(field)} como um número, por exemplo ${field === 'quantidade' ? '1.250,5' : '38,50'}.`
      return null
    }

  const onChangeReceita =
    (field: 'quantidade' | 'venda_unitaria') =>
    async (val: string): Promise<void> => {
      const num = parseBR(val).toNumber()
      try {
        await upsert.mutateAsync({ id: node.id, obra_id: obraId, tipo: node.tipo, [field]: num })
      } catch (err) {
        const detalhe = (err as { message?: string } | null)?.message
        throw new Error(
          `Não foi possível salvar ${nomeCampo(field)}.${detalhe ? ` ${detalhe}` : ' Tente de novo.'}`
        )
      }
    }

  return (
    <div
      draggable={podeAlocar && isReceita}
      onDragStart={isReceita ? onDragStart : undefined}
      className={cn(
        'flex items-center border-b border-border group h-7',
        destaque !== null
          ? 'bg-accent-glow-strong'
          : isSelected
            ? 'bg-accent-glow'
            : 'hover:bg-bg-hover',
        emDestaque && destaque === null && isReceita && 'text-text-muted'
      )}
    >
      {/* Seleção */}
      <div className="shrink-0 flex items-center justify-center" style={{ width: 32 }}>
        {podeMarcar ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onToggleSelect()
            }}
            role="checkbox"
            aria-checked={selecao === 'all' ? true : selecao === 'some' ? 'mixed' : false}
            aria-label={isEtapa ? `Selecionar o grupo ${node.codigo}` : `Selecionar ${node.codigo}`}
            title={
              isEtapa
                ? 'Marcar o grupo: tudo o que está dentro dele, para somar, agrupar ou excluir'
                : 'Marcar para somar, agrupar ou excluir'
            }
            className="group/caixa w-6 h-6 grid place-items-center rounded"
          >
            <span
              className={cn(
                'w-4 h-4 inline-flex items-center justify-center rounded-sm border',
                selecao === 'all'
                  ? 'border-accent bg-accent text-[color:var(--on-accent)]'
                  : selecao === 'some'
                    ? 'border-accent bg-accent/40 text-[color:var(--on-accent)]'
                    : 'border-border-strong bg-bg-panel group-hover/caixa:border-accent'
              )}
            >
              {selecao === 'all' ? (
                <Check size={12} strokeWidth={3} />
              ) : selecao === 'some' ? (
                <Minus size={12} strokeWidth={3} />
              ) : null}
            </span>
          </button>
        ) : null}
      </div>
      {/* Alocação */}
      <div className="shrink-0 flex items-center justify-center" style={{ width: 26 }}>
        <AlocacaoGlyph info={info} />
      </div>
      {/* Código + descrição (com indentação) */}
      <div
        className="px-2 flex items-center gap-1 truncate"
        style={{ flex: `1 0 ${w.item}px`, paddingLeft: `${node.depth * 14 + 4}px` }}
      >
        {isEtapa ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${node.codigo}`}
            className="w-6 h-6 -mx-1 shrink-0 flex items-center justify-center rounded text-text-muted hover:text-text hover:bg-bg-hover"
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="w-4 h-4 shrink-0" />
        )}
        {isEtapa ? (
          <Folder size={12} className="text-text-muted shrink-0" />
        ) : (
          <FileText size={12} className="text-text-dim shrink-0" />
        )}
        <button
          type="button"
          onClick={(e) => {
            if ((e.shiftKey || e.ctrlKey || e.metaKey) && podeMarcar) {
              onToggleSelect()
            } else {
              onOpen()
            }
          }}
          className={cn(
            'flex-1 h-6 text-left truncate text-xs',
            isEtapa ? 'font-semibold text-text uppercase tracking-wide' : 'text-text'
          )}
          title={`${node.codigo} ${node.descricao}`}
        >
          <span className="text-text-dim mr-2 tabular">{node.codigo}</span>
          {node.descricao}
        </button>
        {node.aditivo_id ? (
          <span
            className="shrink-0 rounded border border-accent-line px-1 text-2xs font-semibold text-accent"
            title="Item incluído por aditivo"
          >
            aditivo
          </span>
        ) : null}
        {destaque !== null ? (
          <span className="shrink-0 rounded px-1 text-2xs font-semibold tabular bg-accent text-[color:var(--on-accent)]">
            {fmtPct2(destaque)}
          </span>
        ) : null}
      </div>

      {/* Código do órgão: edita mesmo com a planilha travada (não muda valor) */}
      <div className="px-1 shrink-0 overflow-hidden" style={{ width: w.codRef }}>
        <PlanOrcInlineCell
          value={node.codigo_referencia ?? ''}
          onCommit={async (val) => {
            try {
              await salvarCodigo.mutateAsync({
                id: node.id,
                obra_id: obraId,
                codigo_referencia: val
              })
            } catch (err) {
              const detalhe = (err as { message?: string } | null)?.message
              throw new Error(
                `Não foi possível salvar o código do órgão de ${node.codigo}.${detalhe ? ` ${detalhe}` : ''}`
              )
            }
          }}
          validar={erroCodigoReferencia}
          rotulo={`Código do órgão de ${node.codigo}`}
          className="tabular"
          disabled={!podeEditarCodigo}
          motivoDesabilitado={podeEditarCodigo ? undefined : 'Seu perfil não edita o orçamento.'}
        />
      </div>

      {/* Unidade */}
      <div
        className="px-2 shrink-0 overflow-hidden text-xs text-text-muted text-center"
        style={{ width: w.un }}
      >
        {isReceita ? (node.unidade ?? '—') : '—'}
      </div>

      {/* Quantidade */}
      <div className="px-1 shrink-0 overflow-hidden" style={{ width: w.qtd }}>
        {isReceita ? (
          <PlanOrcInlineCell
            value={node.quantidade !== null ? String(node.quantidade) : ''}
            onCommit={onChangeReceita('quantidade')}
            validar={validarReceita('quantidade')}
            rotulo={`Quantidade de ${node.codigo}`}
            qtd
            align="right"
            disabled={!podeEditar}
            motivoDesabilitado={motivoSomenteLeitura}
          />
        ) : (
          <span className="text-text-dim text-xs pl-1">—</span>
        )}
      </div>

      {/* Venda unitária */}
      <div className="px-1 shrink-0 overflow-hidden" style={{ width: w.vendaUnit }}>
        {isReceita ? (
          <PlanOrcInlineCell
            value={node.venda_unitaria !== null ? String(node.venda_unitaria) : ''}
            onCommit={onChangeReceita('venda_unitaria')}
            validar={validarReceita('venda_unitaria')}
            rotulo={`Venda unitária de ${node.codigo}`}
            money
            align="right"
            disabled={!podeEditar}
            motivoDesabilitado={motivoSomenteLeitura}
          />
        ) : (
          <span className="text-text-dim text-xs pl-1">—</span>
        )}
      </div>

      {/* Venda total */}
      <div
        className="px-2 shrink-0 overflow-hidden text-xs text-right tabular-nums text-text"
        style={{ width: w.vendaTotal }}
      >
        {fmtBRL(node.venda_total_calc)}
      </div>

      {/* Custo total (apropriado dos serviços) */}
      <div
        className="px-2 shrink-0 overflow-hidden text-xs text-right tabular-nums text-text-muted"
        style={{ width: w.custoTotal }}
      >
        {fmtBRL(node.custo_total_calc)}
      </div>

      {/* Lucratividade */}
      <div
        className={cn(
          'px-2 text-xs text-right tabular-nums',
          node.lucratividade_perc_calc !== null && node.lucratividade_perc_calc < 0
            ? 'text-danger'
            : node.lucratividade_perc_calc !== null && node.lucratividade_perc_calc < 0.1
              ? 'text-warn'
              : 'text-success'
        )}
        style={{ width: w.lucro, flexShrink: 0, overflow: 'hidden' }}
      >
        {node.lucratividade_perc_calc !== null ? fmtPct2(node.lucratividade_perc_calc) : '—'}
      </div>

      {/* Ações */}
      <div
        className="px-2 text-center flex items-center justify-center gap-1 shrink-0"
        style={{ width: 80 }}
      >
        {podeEditar ? (
          <>
            {isEtapa ? (
              <button
                type="button"
                onClick={onNewChild}
                aria-label={`Novo item dentro de ${node.codigo}`}
                title={`Novo item dentro de ${node.codigo}`}
                className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-accent hover:bg-bg-elevated"
              >
                <Plus size={12} />
              </button>
            ) : null}
            <Dropdown
              align="end"
              trigger={
                <button
                  type="button"
                  aria-label={`Mais ações de ${node.codigo}`}
                  title="Mais ações"
                  className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-text hover:bg-bg-elevated"
                >
                  <MoreVertical size={12} />
                </button>
              }
            >
              {isReceita ? (
                <DropdownItem onClick={onRatear}>
                  <Split size={12} /> {alocada ? 'Editar rateio…' : 'Ratear…'}
                </DropdownItem>
              ) : null}
              {alocada ? (
                <DropdownItem onClick={onRemoverAlocacao}>
                  <Unlink size={12} /> Remover alocação
                </DropdownItem>
              ) : null}
              <DropdownItem
                onClick={() => reorder.mutate({ id: node.id, obra_id: obraId, direction: 'up' })}
              >
                <ArrowUp size={12} /> Subir
              </DropdownItem>
              <DropdownItem
                onClick={() => reorder.mutate({ id: node.id, obra_id: obraId, direction: 'down' })}
              >
                <ArrowDown size={12} /> Descer
              </DropdownItem>
              <DropdownItem onClick={onMover}>
                <Move size={12} /> Mover para…
              </DropdownItem>
              <DropdownItem
                onClick={async () => {
                  if (alocada) {
                    toast.error(
                      'Esta receita está alocada num serviço. Remova a alocação antes de excluir.'
                    )
                    return
                  }
                  const ok = await confirm({
                    title: `Excluir "${node.codigo} ${node.descricao}"?`,
                    description: isEtapa
                      ? 'Todos os itens abaixo (filhos) também serão excluídos.'
                      : 'A receita será excluída da planilha de venda.',
                    confirmLabel: 'Excluir',
                    variant: 'danger'
                  })
                  if (ok)
                    del.mutate(
                      { id: node.id, obra_id: obraId },
                      {
                        onError: (err) =>
                          toast.error(`Não foi possível excluir o item. ${err.message}`)
                      }
                    )
                }}
              >
                <Trash2 size={12} /> Excluir
              </DropdownItem>
            </Dropdown>
          </>
        ) : podeAlocar && isReceita ? (
          <Dropdown
            align="end"
            trigger={
              <button
                type="button"
                aria-label={`Mais ações de ${node.codigo}`}
                title="Mais ações"
                className="w-6 h-6 flex items-center justify-center rounded text-text-muted hover:text-text hover:bg-bg-elevated"
              >
                <MoreVertical size={12} />
              </button>
            }
          >
            <DropdownItem onClick={onRatear}>
              <Split size={12} /> {alocada ? 'Editar rateio…' : 'Ratear…'}
            </DropdownItem>
            {alocada ? (
              <DropdownItem onClick={onRemoverAlocacao}>
                <Unlink size={12} /> Remover alocação
              </DropdownItem>
            ) : null}
          </Dropdown>
        ) : null}
      </div>
    </div>
  )
})
