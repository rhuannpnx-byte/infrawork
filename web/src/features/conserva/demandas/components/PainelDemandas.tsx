/**
 * Painel de prazos das demandas do cliente: os indicadores (pendentes, vencidos, vencendo em 6 h, atendidos no prazo,
 * fora do prazo e sem foto), as demandas na ordem do prazo com os itens (expandir), os filtros (tipo, situação,
 * grupo ou equipe, período de recebimento, dia do atendimento, número), o painel do item e as ações: nova demanda, importar a planilha
 * do fiscal, exportar a resposta, o PDF do atendimento, editar, desfazer a importação e excluir.
 */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  MoreHorizontal,
  Plus,
  Upload
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/dropdown'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraFiltros, Filtro, FiltroUnico } from '@/components/ui/filtros'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { usePermissao } from '@/hooks/usePermissao'
import type { DemandaItemVista, DemandaResumo } from '@/types/demandas'
import { useFrentes, useServicosConserva } from '../../hooks'
import { obraTemOrganograma } from '../equipes-da-obra'
import { exportarResposta } from '../exportar-resposta'
import {
  useDemandas,
  useDesfazerImportacaoDemandas,
  useExcluirDemanda,
  useItensDemanda,
  useTiposDemanda,
  type PeriodoRecebimento
} from '../hooks'
import { atendidoNoPeriodo, dataHoraBR, estadoPrazo, indicadores, pendente } from '../prazo'
import { kmDoItem, ladoDoItem } from '../resposta'
import { AtenderDialog } from './AtenderDialog'
import { DemandaDialog, type LocalDoForm } from './DemandaDialog'
import { ImportarDemandasDialog } from './ImportarDemandasDialog'
import { ItemDemandaPainel } from './ItemDemandaPainel'
import { Prazo, SeloDemanda, SeloItem } from './Selos'

type FiltroSituacao =
  'pendentes' | 'vencidas' | 'aberta' | 'em_atendimento' | 'atendida' | 'cancelada'

const OPCOES_SITUACAO: { valor: FiltroSituacao; rotulo: string }[] = [
  { valor: 'pendentes', rotulo: 'Pendentes' },
  { valor: 'vencidas', rotulo: 'Vencidas ou vencendo em 6 h' },
  { valor: 'aberta', rotulo: 'Abertas' },
  { valor: 'em_atendimento', rotulo: 'Em atendimento' },
  { valor: 'atendida', rotulo: 'Atendidas' },
  { valor: 'cancelada', rotulo: 'Canceladas' }
]

type Dialogo =
  | { tipo: 'nova' }
  | { tipo: 'editar'; demanda: DemandaResumo }
  | { tipo: 'importar' }
  | { tipo: 'atender'; item: DemandaItemVista }

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
/** O valor do filtro "A quem" para os itens que ainda aguardam a equipe (obra com organograma). */
const SEM_EQUIPE = 'sem-equipe'

/** As chaves do filtro de grupo que o item atende: o grupo como veio, a equipe e a frente. */
const chaveGrupo = (i: DemandaItemVista): string[] =>
  [
    i.grupo ? `g:${i.grupo}` : null,
    i.equipe_id ? `e:${i.equipe_id}` : null,
    i.frente_id ? `f:${i.frente_id}` : null
  ].filter((x): x is string => !!x)

/** Relógio da tela: o prazo e a contagem regressiva andam sozinhos (a cada minuto). */
function useAgora(): number {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return agora
}

export function PainelDemandas(): ReactNode {
  const { obraId, obra } = useCurrentScope()
  const podePlanejar = usePermissao('acompanhamento').edita
  const motivoPlanejar = podePlanejar
    ? undefined
    : 'Só quem planeja a obra cadastra e importa demandas'
  const agora = useAgora()
  const [periodo, setPeriodo] = useState<PeriodoRecebimento>({ de: null, ate: null })
  // o dia (ou período) em que o item foi atendido: filtra na tela, entre as demandas carregadas
  const [atendidas, setAtendidas] = useState<PeriodoRecebimento>({ de: null, ate: null })
  const [tipoId, setTipoId] = useState<string | null>(null)
  const [situacao, setSituacao] = useState<FiltroSituacao | null>('pendentes')
  const [grupo, setGrupo] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [expandidas, setExpandidas] = useState<Set<string> | null>(null)
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const [itemAberto, setItemAberto] = useState<string | null>(null)
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const [exportando, setExportando] = useState<string | null>(null)

  const tipos = useTiposDemanda(obraId)
  const demandas = useDemandas(obraId, periodo)
  const itens = useItensDemanda(obraId, periodo)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const { data: equipes = [] } = useEquipes(obraId)
  const organograma = obraTemOrganograma(equipes)
  const frentesQ = useFrentes(obraId)
  const frentes = useMemo(
    () => (frentesQ.data ?? []).map((f) => ({ id: f.id, nome: f.nome, servicos: f.servicos })),
    [frentesQ.data]
  )
  const servicosQ = useServicosConserva(obraId)
  const servicos = useMemo(
    () =>
      (servicosQ.data ?? []).map((s) => ({ id: s.id, descricao: s.descricao, unidade: s.unidade })),
    [servicosQ.data]
  )
  const confirm = useConfirm()
  const excluir = useExcluirDemanda()
  const desfazer = useDesfazerImportacaoDemandas()

  const locais: LocalDoForm[] = useMemo(
    () =>
      trechos.map((t) => ({
        id: t.id,
        nome: t.nome,
        tipo: t.tipo,
        comprimento_m: t.comprimento_m == null ? null : Number(t.comprimento_m),
        unidade_espaco_padrao: t.unidade_espaco_padrao,
        unidade_custom_divisor_m:
          t.unidade_custom_divisor_m == null ? null : Number(t.unidade_custom_divisor_m),
        marcador_valor_inicial: Number(t.marcador_valor_inicial ?? 0),
        geometry_sentido: t.geometry_sentido,
        lado_rotulos: t.lado_rotulos ?? null
      })),
    [trechos]
  )
  const obraRef = obra
    ? { id: obra.id, empresa_id: obra.empresa_id, codigo: obra.codigo, nome: obra.nome }
    : null

  // ── filtros ──
  const listaItens = useMemo(() => itens.data ?? [], [itens.data])
  const opcoesGrupo = useMemo(() => {
    const m = new Map<string, string>()
    for (const i of listaItens) {
      if (i.grupo) m.set(`g:${i.grupo}`, `Grupo ${i.grupo}`)
      if (i.equipe_id) m.set(`e:${i.equipe_id}`, `Equipe ${i.equipe_nome ?? ''}`)
      if (i.frente_id) m.set(`f:${i.frente_id}`, `Frente ${i.frente_nome ?? ''}`)
    }
    const ops = [...m.entries()]
      .map(([valor, rotulo]) => ({ valor, rotulo }))
      .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
    return organograma ? [{ valor: SEM_EQUIPE, rotulo: 'Sem equipe (aguardando)' }, ...ops] : ops
  }, [listaItens, organograma])
  const numeroBusca = busca.trim().toLowerCase()
  const filtraAtendidas = !!(atendidas.de || atendidas.ate)
  const itensFiltrados = useMemo(
    () =>
      listaItens.filter(
        (i) =>
          (!tipoId || i.tipo_id === tipoId) &&
          (!grupo || (grupo === SEM_EQUIPE ? !i.equipe_id : chaveGrupo(i).includes(grupo))) &&
          (!numeroBusca || i.numero.toLowerCase().includes(numeroBusca)) &&
          (!filtraAtendidas ||
            (i.situacao === 'atendido' &&
              atendidoNoPeriodo(i.atendido_em, atendidas.de, atendidas.ate)))
      ),
    [listaItens, tipoId, grupo, numeroBusca, filtraAtendidas, atendidas.de, atendidas.ate]
  )
  const itensPorDemanda = useMemo(() => {
    const m = new Map<string, DemandaItemVista[]>()
    for (const i of itensFiltrados) m.set(i.demanda_id, [...(m.get(i.demanda_id) ?? []), i])
    for (const l of m.values())
      l.sort(
        (a, b) =>
          (a.prazo_efetivo ?? '9').localeCompare(b.prazo_efetivo ?? '9') || a.ordem - b.ordem
      )
    return m
  }, [itensFiltrados])
  const lista = useMemo(() => {
    const ds = (demandas.data ?? []).filter((d) => {
      if (tipoId && d.tipo_id !== tipoId) return false
      if (numeroBusca && !d.numero.toLowerCase().includes(numeroBusca)) return false
      if ((grupo || filtraAtendidas) && !itensPorDemanda.has(d.id)) return false
      const its = itensPorDemanda.get(d.id) ?? []
      switch (situacao) {
        case 'pendentes':
          return d.situacao === 'aberta' || d.situacao === 'em_atendimento'
        case 'vencidas':
          return its.some((i) => {
            const e = estadoPrazo(i, agora)
            return e === 'vencido' || e === 'vencendo'
          })
        case null:
          return true
        default:
          return d.situacao === situacao
      }
    })
    const pend = (d: DemandaResumo): boolean =>
      d.situacao === 'aberta' || d.situacao === 'em_atendimento'
    return ds.sort((a, b) => {
      if (pend(a) !== pend(b)) return pend(a) ? -1 : 1
      if (pend(a))
        return (
          (a.prazo_efetivo ?? '9').localeCompare(b.prazo_efetivo ?? '9') ||
          a.numero.localeCompare(b.numero)
        )
      return b.recebida_em.localeCompare(a.recebida_em)
    })
  }, [demandas.data, tipoId, numeroBusca, grupo, filtraAtendidas, situacao, itensPorDemanda, agora])
  const ind = useMemo(() => indicadores(itensFiltrados, agora), [itensFiltrados, agora])
  // itens ainda não distribuídos: sem equipe, não aparecem no app
  const aguardandoEquipe = organograma
    ? listaItens.filter((i) => !i.equipe_id && pendente(i.situacao)).length
    : 0

  // a mais urgente começa aberta (até o usuário abrir ou fechar alguma)
  const abertas = expandidas ?? new Set(lista[0] ? [lista[0].id] : [])
  const aberta = (id: string): boolean => abertas.has(id)
  const alternar = (id: string): void =>
    setExpandidas(() => {
      const n = new Set(abertas)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const marcar = (id: string): void =>
    setMarcadas((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const limpar =
    tipoId ||
    situacao !== 'pendentes' ||
    grupo ||
    busca ||
    periodo.de ||
    periodo.ate ||
    filtraAtendidas
      ? () => {
          setTipoId(null)
          setSituacao('pendentes')
          setGrupo(null)
          setBusca('')
          setPeriodo({ de: null, ate: null })
          setAtendidas({ de: null, ate: null })
        }
      : null

  const exportar = async (ids: string[], somentePendentes = false): Promise<void> => {
    if (!obraId || !ids.length) return
    setExportando('Preparando…')
    try {
      const r = await exportarResposta({
        obraId,
        obraCodigo: obra?.codigo ?? 'obra',
        demandaIds: ids,
        somentePendentes,
        locais,
        aoAvancar: setExportando
      })
      toast.success(
        `${r.arquivo}: ${contar(r.itens, 'item', 'itens')} e ${contar(r.fotos, 'foto', 'fotos')}.`
      )
    } catch (e) {
      toast.error(`Não foi possível gerar a resposta. ${(e as Error).message}`)
    } finally {
      setExportando(null)
    }
  }

  // o PDF do atendimento da demanda inteira: uma folha de resumo e uma por item
  const pdfDaDemanda = async (d: DemandaResumo): Promise<void> => {
    const its = listaItens.filter((i) => i.demanda_id === d.id)
    if (!obraRef || !its.length) return
    setExportando('Preparando o PDF…')
    try {
      const { gerarPdfAtendimento } = await import('../gerar-atendimento')
      await gerarPdfAtendimento({
        obra: obraRef,
        itens: its,
        trechos,
        locais,
        aoAvancar: setExportando
      })
    } catch (e) {
      toast.error(`Não foi possível gerar o PDF. ${(e as Error).message}`)
    } finally {
      setExportando(null)
    }
  }

  const excluirDemanda = async (d: DemandaResumo): Promise<void> => {
    if (
      !(await confirm({
        title: `Excluir ${d.tipo_nome} ${d.numero}?`,
        description: `${contar(d.itens_total, 'item', 'itens')}${d.itens_atendidos ? `, ${contar(d.itens_atendidos, 'atendido', 'atendidos')}` : ''}. As fotos saem do armazenamento e os lançamentos ligados ficam sem demanda. Sem volta.`,
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      const r = await excluir.mutateAsync({ obra_id: obraId!, demanda_id: d.id })
      toast.success(
        `${d.tipo_nome} ${d.numero} excluída${r.fotos_apagadas ? ` com ${contar(r.fotos_apagadas, 'foto', 'fotos')}` : ''}.`
      )
      setMarcadas((s) => {
        const n = new Set(s)
        n.delete(d.id)
        return n
      })
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  const desfazerImportacao = async (d: DemandaResumo): Promise<void> => {
    const doLote = (demandas.data ?? []).filter((x) => x.importacao_id === d.importacao_id)
    if (
      !(await confirm({
        title: 'Desfazer a importação?',
        description: `Saem as demandas do mesmo arquivo (${doLote.map((x) => `${x.tipo_nome} ${x.numero}`).join(', ')}) e as fotos delas. Só dá se nenhum item foi atendido ou mexido depois.`,
        confirmLabel: 'Desfazer',
        variant: 'danger'
      }))
    )
      return
    try {
      const r = await desfazer.mutateAsync({ obra_id: obraId!, importacao_id: d.importacao_id! })
      toast.success(
        `Importação desfeita: ${contar(r.demandas, 'demanda', 'demandas')}, ${contar(r.fotos_apagadas, 'foto apagada', 'fotos apagadas')}.`
      )
    } catch (e) {
      toast.error(`Não foi possível desfazer. ${(e as Error).message}`)
    }
  }

  const itemSel = itemAberto ? (listaItens.find((i) => i.id === itemAberto) ?? null) : null
  const semTipos = !tipos.isLoading && (tipos.data ?? []).length === 0
  const pendentesDaLista = lista.filter(
    (d) => d.situacao === 'aberta' || d.situacao === 'em_atendimento'
  )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Demandas do cliente"
        subtitle="Pedidos com prazo e o atendimento de cada item."
        actions={
          <>
            <Dropdown
              align="end"
              trigger={
                <Button size="sm" variant="secondary" disabled={!!exportando || lista.length === 0}>
                  <Download size={12} /> {exportando ? 'Gerando…' : 'Exportar resposta'}{' '}
                  <ChevronDown size={12} />
                </Button>
              }
            >
              <DropdownLabel>Planilha no layout do cliente</DropdownLabel>
              <DropdownItem
                disabled={marcadas.size === 0}
                title={marcadas.size === 0 ? 'Marque as demandas na lista' : undefined}
                onClick={() => void exportar([...marcadas])}
              >
                Demandas marcadas ({marcadas.size})
              </DropdownItem>
              <DropdownItem
                disabled={pendentesDaLista.length === 0}
                onClick={() =>
                  void exportar(
                    pendentesDaLista.map((d) => d.id),
                    true
                  )
                }
              >
                Itens pendentes da lista ({contar(pendentesDaLista.length, 'demanda', 'demandas')})
              </DropdownItem>
              <DropdownItem onClick={() => void exportar(lista.map((d) => d.id))}>
                Toda a lista ({contar(lista.length, 'demanda', 'demandas')})
              </DropdownItem>
            </Dropdown>
            <Button
              size="sm"
              variant="secondary"
              disabled={!podePlanejar || semTipos}
              title={
                motivoPlanejar ?? (semTipos ? 'Cadastre os tipos de demanda antes' : undefined)
              }
              onClick={() => setDialogo({ tipo: 'importar' })}
            >
              <Upload size={12} /> Importar planilha
            </Button>
            <Button
              size="sm"
              disabled={!podePlanejar || semTipos}
              title={
                motivoPlanejar ?? (semTipos ? 'Cadastre os tipos de demanda antes' : undefined)
              }
              onClick={() => setDialogo({ tipo: 'nova' })}
            >
              <Plus size={12} /> Nova demanda
            </Button>
          </>
        }
      />
      <BarraFiltros aoLimpar={limpar}>
        <FiltroUnico
          rotulo="Tipo"
          opcoes={(tipos.data ?? []).map((t) => ({ valor: t.id, rotulo: t.nome }))}
          valor={tipoId}
          aoMudar={setTipoId}
          largura={140}
        />
        <FiltroUnico
          rotulo="Situação"
          opcoes={OPCOES_SITUACAO}
          valor={situacao}
          aoMudar={(v) => setSituacao(v as FiltroSituacao | null)}
          todos="Todas"
          largura={200}
        />
        <FiltroUnico
          rotulo={organograma ? 'A quem' : 'Grupo'}
          opcoes={opcoesGrupo}
          valor={grupo}
          aoMudar={setGrupo}
          largura={200}
        />
        <Filtro rotulo="Recebidas">
          <DateRangePopover
            from={periodo.de}
            to={periodo.ate}
            onChange={(de, ate) => setPeriodo({ de, ate })}
            placeholder="Todo o período"
          />
        </Filtro>
        <Filtro rotulo="Atendidas">
          <DateRangePopover
            from={atendidas.de}
            to={atendidas.ate}
            onChange={(de, ate) => {
              setAtendidas({ de, ate })
              // "Pendentes" esconderia as demandas que o dia escolhido concluiu
              if ((de || ate) && situacao === 'pendentes') setSituacao(null)
            }}
            placeholder="Qualquer dia"
          />
        </Filtro>
        <Input
          aria-label="Buscar pelo número da demanda"
          placeholder="Número"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-7 w-36"
        />
      </BarraFiltros>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-5">
        {exportando ? (
          <p role="status" className="text-sm text-text-muted">
            {exportando}
          </p>
        ) : null}
        <FaixaIndicadores rotulo="Itens das demandas">
          {organograma ? (
            <Indicador
              rotulo="Sem equipe"
              valor={<span className="tabular">{aguardandoEquipe.toLocaleString('pt-BR')}</span>}
              tom={aguardandoEquipe ? 'warn' : 'neutro'}
              tamanho="sm"
              carregando={itens.isLoading}
              aoClicar={() => {
                setGrupo(SEM_EQUIPE)
                setSituacao('pendentes')
              }}
            />
          ) : null}
          <Indicador
            rotulo="Pendentes"
            valor={<span className="tabular">{ind.pendentes.toLocaleString('pt-BR')}</span>}
            tamanho="sm"
            carregando={itens.isLoading}
            aoClicar={() => setSituacao('pendentes')}
          />
          <Indicador
            rotulo="Vencidos"
            valor={<span className="tabular">{ind.vencidos.toLocaleString('pt-BR')}</span>}
            tom={ind.vencidos ? 'danger' : 'neutro'}
            tamanho="sm"
            carregando={itens.isLoading}
            aoClicar={() => setSituacao('vencidas')}
          />
          <Indicador
            rotulo="Vencendo em 6 h"
            valor={<span className="tabular">{ind.vencendo.toLocaleString('pt-BR')}</span>}
            tom={ind.vencendo ? 'warn' : 'neutro'}
            tamanho="sm"
            carregando={itens.isLoading}
            aoClicar={() => setSituacao('vencidas')}
          />
          <Indicador
            rotulo="Atendidos no prazo"
            valor={<span className="tabular">{ind.atendidosNoPrazo.toLocaleString('pt-BR')}</span>}
            tom="success"
            tamanho="sm"
            carregando={itens.isLoading}
          />
          <Indicador
            rotulo="Atendidos fora do prazo"
            valor={
              <span className="tabular">{ind.atendidosForaDoPrazo.toLocaleString('pt-BR')}</span>
            }
            tom={ind.atendidosForaDoPrazo ? 'warn' : 'neutro'}
            tamanho="sm"
            carregando={itens.isLoading}
          />
          <Indicador
            rotulo="Atendidos sem foto"
            valor={<span className="tabular">{ind.atendidosSemFoto.toLocaleString('pt-BR')}</span>}
            tom={ind.atendidosSemFoto ? 'warn' : 'neutro'}
            tamanho="sm"
            carregando={itens.isLoading}
          />
        </FaixaIndicadores>

        <section aria-label="Demandas" className="rounded border border-border bg-bg-panel">
          <EstadoConsulta
            consulta={{
              isLoading: demandas.isLoading || itens.isLoading || tipos.isLoading,
              error: demandas.error ?? itens.error ?? tipos.error,
              refetch: () => {
                void demandas.refetch()
                void itens.refetch()
                void tipos.refetch()
              }
            }}
            oQue="as demandas"
            vazio={lista.length === 0}
            textoVazio={
              semTipos
                ? 'A obra não tem tipos de demanda. Cadastre o nome curto que o cliente usa (ex.: TRO) e o prazo em horas.'
                : (demandas.data ?? []).length === 0
                  ? 'Nenhuma demanda ainda. Importe a planilha do cliente ou cadastre a que chegou por mensagem.'
                  : 'Nenhuma demanda com estes filtros.'
            }
            acaoVazio={
              semTipos ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigateActiveTab('/planejamento/parametrizacao')}
                >
                  Abrir Planejamento › Parametrização
                </Button>
              ) : undefined
            }
            className="p-4"
          >
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Lista de demandas"
            >
              <table className="w-full min-w-[880px] text-sm" data-sem-ajuste>
                <thead className="border-b border-border bg-bg-elevated">
                  <tr className={CAB}>
                    <th className="w-9 px-3 py-2" aria-label="Marcar" />
                    <th className="px-2 py-2 text-left font-semibold">Demanda</th>
                    <th className="px-2 py-2 text-left font-semibold">Recebida</th>
                    <th className="px-2 py-2 text-left font-semibold">Prazo</th>
                    <th className="px-2 py-2 text-left font-semibold">Itens</th>
                    <th className="px-2 py-2 text-left font-semibold">Situação</th>
                    <th className="w-20 px-2 py-2" aria-label="Ações" />
                  </tr>
                </thead>
                <tbody>
                  {lista.map((d) => {
                    const its = itensPorDemanda.get(d.id) ?? []
                    const venc = its.filter((i) => estadoPrazo(i, agora) === 'vencido').length
                    const vencendo = its.filter((i) => estadoPrazo(i, agora) === 'vencendo').length
                    const prazoD =
                      its
                        .filter((i) => pendente(i.situacao))
                        .map((i) => i.prazo_efetivo)
                        .filter(Boolean)
                        .sort()[0] ?? null
                    const exp = aberta(d.id)
                    return (
                      <Fragment key={d.id}>
                        <tr className="border-b border-border">
                          <td className="px-3 py-1.5 align-top">
                            <input
                              type="checkbox"
                              checked={marcadas.has(d.id)}
                              onChange={() => marcar(d.id)}
                              aria-label={`Marcar ${d.tipo_nome} ${d.numero}`}
                              className="mt-1 h-4 w-4 accent-[var(--accent)]"
                            />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <button
                              type="button"
                              onClick={() => alternar(d.id)}
                              aria-expanded={exp}
                              aria-label={`${exp ? 'Esconder' : 'Mostrar'} os itens de ${d.tipo_nome} ${d.numero}`}
                              className="flex items-center gap-1 text-left font-semibold text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              {exp ? (
                                <ChevronDown size={14} aria-hidden />
                              ) : (
                                <ChevronRight size={14} aria-hidden />
                              )}
                              <span className="tabular">
                                {d.tipo_nome} {d.numero}
                              </span>
                            </button>
                            <span className="block pl-5 text-xs text-text-muted">
                              {[d.origem, d.descricao, d.importacao_id ? 'importada' : null]
                                .filter(Boolean)
                                .join(' · ') || ' '}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 align-top tabular text-text-muted">
                            {dataHoraBR(d.recebida_em)}
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            {prazoD ? (
                              <Prazo
                                item={{
                                  situacao: 'aberto',
                                  prazo_efetivo: prazoD,
                                  atendido_em: null,
                                  fotos_correcao: 0
                                }}
                                agora={agora}
                              />
                            ) : (
                              <span className="text-text-dim">
                                {d.situacao === 'atendida' ? 'Concluída' : '—'}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <span className="tabular text-text">
                              {d.itens_atendidos} de {d.itens_total - d.itens_cancelados} atendidos
                            </span>
                            <span className="flex flex-wrap gap-1 pt-0.5">
                              {venc ? (
                                <Badge variant="danger">
                                  {contar(venc, 'vencido', 'vencidos')}
                                </Badge>
                              ) : null}
                              {vencendo ? (
                                <Badge variant="warn">
                                  {contar(vencendo, 'vencendo', 'vencendo')}
                                </Badge>
                              ) : null}
                              {d.itens_atendidos_sem_foto ? (
                                <Badge variant="outline">
                                  {contar(d.itens_atendidos_sem_foto, 'sem foto', 'sem foto')}
                                </Badge>
                              ) : null}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <SeloDemanda situacao={d.situacao} />
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right align-top">
                            <IconButton
                              size="sm"
                              variant="accent"
                              aria-label={`Exportar a resposta de ${d.tipo_nome} ${d.numero}`}
                              disabled={!!exportando}
                              onClick={() => void exportar([d.id])}
                            >
                              <FileSpreadsheet size={14} />
                            </IconButton>
                            <Dropdown
                              align="end"
                              trigger={
                                <IconButton
                                  size="sm"
                                  aria-label={`Mais ações de ${d.tipo_nome} ${d.numero}`}
                                >
                                  <MoreHorizontal size={14} />
                                </IconButton>
                              }
                            >
                              <DropdownItem
                                disabled={!!exportando}
                                title={exportando ? 'Aguarde o documento em preparo' : undefined}
                                onClick={() => void pdfDaDemanda(d)}
                              >
                                PDF do atendimento
                              </DropdownItem>
                              <DropdownSeparator />
                              <DropdownItem
                                disabled={!podePlanejar}
                                title={motivoPlanejar}
                                onClick={() => setDialogo({ tipo: 'editar', demanda: d })}
                              >
                                Editar a demanda
                              </DropdownItem>
                              {d.importacao_id ? (
                                <DropdownItem
                                  disabled={!podePlanejar}
                                  title={motivoPlanejar}
                                  onClick={() => void desfazerImportacao(d)}
                                >
                                  Desfazer a importação
                                </DropdownItem>
                              ) : null}
                              <DropdownSeparator />
                              <DropdownItem
                                variant="danger"
                                disabled={!podePlanejar}
                                title={motivoPlanejar}
                                onClick={() => void excluirDemanda(d)}
                              >
                                Excluir a demanda
                              </DropdownItem>
                            </Dropdown>
                          </td>
                        </tr>
                        {exp ? (
                          <tr className="border-b border-border">
                            <td colSpan={7} className="bg-bg-elevated px-3 pb-3 pt-1">
                              <ItensDaDemanda
                                itens={its}
                                organograma={organograma}
                                locais={locais}
                                agora={agora}
                                aoAbrir={(i) => setItemAberto(i.id)}
                                aoAtender={(i) => setDialogo({ tipo: 'atender', item: i })}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </EstadoConsulta>
        </section>
      </div>

      {itemSel && obraRef ? (
        <ItemDemandaPainel
          key={itemSel.id}
          item={itemSel}
          obra={obraRef}
          trechos={trechos}
          locais={locais}
          equipes={equipes}
          frentes={frentes}
          servicos={servicos}
          podePlanejar={podePlanejar}
          agora={agora}
          aoEditarDemanda={(id) => {
            const d = (demandas.data ?? []).find((x) => x.id === id)
            if (d) {
              setItemAberto(null)
              setDialogo({ tipo: 'editar', demanda: d })
            }
          }}
          onClose={() => setItemAberto(null)}
        />
      ) : null}
      {dialogo?.tipo === 'atender' && obraRef ? (
        <AtenderDialog
          obra={obraRef}
          item={dialogo.item}
          modo="atender"
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {(dialogo?.tipo === 'nova' || dialogo?.tipo === 'editar') && obraRef ? (
        <DemandaDialog
          obra={obraRef}
          demanda={dialogo.tipo === 'editar' ? dialogo.demanda : null}
          tipos={tipos.data ?? []}
          locais={locais}
          equipes={equipes}
          frentes={frentes}
          servicos={servicos}
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {dialogo?.tipo === 'importar' && obraRef ? (
        <ImportarDemandasDialog
          obra={obraRef}
          tipos={tipos.data ?? []}
          locais={locais}
          equipes={equipes}
          frentes={frentes}
          servicos={servicos}
          open
          onOpenChange={(o) => !o && setDialogo(null)}
        />
      ) : null}
    </div>
  )
}

function ItensDaDemanda({
  itens,
  organograma,
  locais,
  agora,
  aoAbrir,
  aoAtender
}: {
  itens: DemandaItemVista[]
  organograma: boolean
  locais: LocalDoForm[]
  agora: number
  aoAbrir: (i: DemandaItemVista) => void
  aoAtender: (i: DemandaItemVista) => void
}): ReactNode {
  if (!itens.length) return <p className="py-2 text-sm text-text-muted">A demanda não tem itens.</p>
  return (
    <table className="w-full text-sm" data-sem-ajuste>
      <thead>
        <tr className={CAB}>
          <th className="w-12 px-2 py-1.5 text-right font-semibold">Item</th>
          <th className="px-2 py-1.5 text-left font-semibold">A quem</th>
          <th className="px-2 py-1.5 text-left font-semibold">Onde</th>
          <th className="px-2 py-1.5 text-left font-semibold">O quê</th>
          <th className="px-2 py-1.5 text-left font-semibold">Prazo</th>
          <th className="px-2 py-1.5 text-left font-semibold">Situação</th>
          <th className="px-2 py-1.5 text-left font-semibold">Fotos</th>
          <th className="w-40 px-2 py-1.5" aria-label="Ações" />
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => {
          const km = kmDoItem(i, locais).texto
          const lado = ladoDoItem(i)
          const rot = `item ${i.ordem} de ${i.tipo_nome} ${i.numero}`
          return (
            <tr key={i.id} className="border-t border-border align-top hover:bg-bg-hover">
              <td className="px-2 py-1.5 text-right tabular text-text-muted">{i.ordem}</td>
              <td className="px-2 py-1.5 text-text">
                {organograma && !i.equipe_id ? (
                  <>
                    <span className="text-warn">Aguardando equipe</span>
                    {i.grupo ? (
                      <span className="block text-xs text-text-muted">{i.grupo}</span>
                    ) : null}
                  </>
                ) : (
                  (i.equipe_nome ??
                  i.frente_nome ?? <span className="text-text-muted">{i.grupo ?? '—'}</span>)
                )}
                {i.equipe_nome && i.frente_nome ? (
                  <span className="block text-xs text-text-muted">{i.frente_nome}</span>
                ) : null}
              </td>
              <td className="px-2 py-1.5 text-text">
                {i.trecho_nome ?? i.local_texto ?? '—'}
                <span className="block text-xs text-text-muted tabular">
                  {[km ? `km ${km}` : null, lado].filter(Boolean).join(' · ') || ' '}
                </span>
              </td>
              <td className="max-w-[22rem] px-2 py-1.5 text-text">
                {[i.elemento, i.acao].filter(Boolean).join(' — ') || '—'}
                {i.detalhe ? (
                  <span className="block truncate text-xs text-text-muted">{i.detalhe}</span>
                ) : null}
              </td>
              <td className="px-2 py-1.5">
                <Prazo item={i} agora={agora} />
              </td>
              <td className="px-2 py-1.5">
                <SeloItem situacao={i.situacao} />
                {i.situacao === 'atendido' && i.atendido_em ? (
                  <span className="block text-xs text-text-muted tabular">
                    {dataHoraBR(i.atendido_em)}
                  </span>
                ) : null}
              </td>
              <td className="whitespace-nowrap px-2 py-1.5 text-xs text-text-muted">
                <span
                  className="flex flex-col"
                  title="Fotos de evidência (do pedido) e de correção (da resposta)"
                >
                  <span className="inline-flex items-center gap-1">
                    <ImageIcon size={12} aria-hidden />
                    <span className="tabular">
                      {contar(i.fotos_evidencia, 'evidência', 'evidências')}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'tabular',
                      i.situacao === 'atendido' && i.fotos_correcao === 0 && 'text-warn'
                    )}
                  >
                    {contar(i.fotos_correcao, 'correção', 'correções')}
                  </span>
                </span>
              </td>
              <td className="whitespace-nowrap px-2 py-1.5 text-right">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => aoAbrir(i)}
                  aria-label={`Abrir o ${rot}`}
                >
                  Abrir
                </Button>
                {pendente(i.situacao) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => aoAtender(i)}
                    aria-label={`Atender o ${rot}`}
                  >
                    Atender
                  </Button>
                ) : null}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
