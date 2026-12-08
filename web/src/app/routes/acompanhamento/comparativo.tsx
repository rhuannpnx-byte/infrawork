import { AvisoSemLinhaDeBase } from '@/features/acompanhamento/components/AvisoSemLinhaDeBase'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { type ColumnDef } from '@tanstack/react-table'
import { X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireObra } from '@/components/layout/RequireObra'
import { DataTable } from '@/components/data-table/DataTable'
import type { TableExportConfig } from '@/components/data-table/export-types'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useAuthStore } from '@/stores/auth-store'
import { usePrevistoXRealizado, useCurvaS } from '@/features/acompanhamento/hooks/comparativo'
import { useProducoesDashboard } from '@/features/acompanhamento/hooks/dashboard'
import { useSeriesObra } from '@/features/acompanhamento/hooks/series'
import { CurvaS, reaisCurto } from '@/components/charts/CurvaS'
import { Secao } from '@/components/ui/secao'
import { EstadoConsulta, Vazio, ErroConsulta } from '@/components/ui/estado'
import { contar } from '@/lib/rotulos'
import { useCurvaSValor } from '@/features/acompanhamento/hooks/curva-valor'
import { Button } from '@/components/ui/button'
import { ProgressBarPrevReal } from '@/features/acompanhamento/components/comparativo/ProgressBarPrevReal'
import { CurvaSAcompanhamento } from '@/features/acompanhamento/components/dashboard/CurvaSAcompanhamento'
import { BarraPeriodo } from '@/features/acompanhamento/components/servico/BarraPeriodo'
import {
  ListaServicos,
  type LinhaLista
} from '@/features/acompanhamento/components/servico/ListaServicos'
import { PainelServico } from '@/features/acompanhamento/components/servico/PainelServico'
import {
  useDashboardFiltrosStore,
  useJanelaAcompanhamento
} from '@/features/acompanhamento/stores/dashboard-filtros'
import {
  prepararDaObra,
  sinaisDaObra,
  atrasoPrevisto
} from '@/features/acompanhamento/lib/analise-servico'
import type { CurvaSPonto, PrevistoRealizadoItem } from '@/types/acompanhamento'
import { cn } from '@/lib/utils'
import { formatNumber } from '@/lib/format'
import infraworkIcon from '@/assets/infrawork-icon.png'

export function AcompanhamentoComparativoPage(): ReactNode {
  return (
    <RequireObra pageTitle="Previsto e realizado">
      <Inner />
    </RequireObra>
  )
}

function Inner(): ReactNode {
  // o cliente continua com a visão pura previsto × realizado, sem projeção nem julgamento de atraso
  const isCliente = useAuthStore((s) => s.profile?.role === 'cliente')
  return isCliente ? <VisaoCliente /> : <VisaoServicos />
}

/** Logo (data URL) para embutir no relatório PDF, carregada uma vez. */
function useLogoDataUrl(): string {
  const [logo, setLogo] = useState('')
  useEffect(() => {
    let cancel = false
    fetch(infraworkIcon)
      .then((r) => r.blob())
      .then((b) => {
        const fr = new FileReader()
        fr.onload = () => {
          if (!cancel) setLogo(String(fr.result))
        }
        fr.readAsDataURL(b)
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [])
  return logo
}

function porItem(curva: CurvaSPonto[]): Map<string, CurvaSPonto[]> {
  const m = new Map<string, CurvaSPonto[]>()
  for (const p of curva) {
    if (!p.item_orcamentario_id) continue
    const arr = m.get(p.item_orcamentario_id) ?? []
    arr.push(p)
    m.set(p.item_orcamentario_id, arr)
  }
  return m
}

/**
 * Engenheiro, apoio e adm: a lista dos serviços com os sinais do painel; a linha escolhida abre o painel do serviço
 * no período (o mesmo período do Dashboard e da Performance).
 */
function VisaoServicos(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const janela = useJanelaAcompanhamento()
  const periodo = useMemo(() => ({ de: janela.de, ate: janela.ate }), [janela.de, janela.ate])
  const selecionado = useDashboardFiltrosStore((s) => s.servico_item_id)
  const setSelecionado = useDashboardFiltrosStore((s) => s.setServicoItem)

  const consultaSeries = useSeriesObra(obraId)
  const series = consultaSeries.data
  const { data: itens = [] } = usePrevistoXRealizado(obraId)
  const { data: curva = [] } = useCurvaS(obraId, null)
  const curvaValor = useCurvaSValor(obraId)
  const { data: linhasServico = [] } = useProducoesDashboard(
    selecionado ? obraId : null,
    janela.de,
    janela.ate,
    selecionado
  )
  const logoDataUrl = useLogoDataUrl()

  const linhas = useMemo<LinhaLista[]>(() => {
    if (!series) return []
    const situacao = new Map(itens.map((i) => [i.item_orcamentario_id, i.status]))
    return sinaisDaObra(series, periodo).map((s) => ({
      ...s,
      situacao: situacao.get(s.id) ?? null
    }))
  }, [series, itens, periodo])

  const servicoAtual = selecionado && series?.servicos[selecionado] ? selecionado : null
  const rotuloAtual = servicoAtual ? linhas.find((l) => l.id === servicoAtual) : null

  // relatório por serviço (PDF e abas do Excel): a curva de cada serviço e a média e o fim projetado do painel
  const relatorio = useMemo(() => {
    const cs = porItem(curva)
    return {
      logoDataUrl,
      servicos: itens.map((pr) => {
        const p = series ? prepararDaObra(series, pr.item_orcamentario_id) : null
        const a = p ? atrasoPrevisto(p) : null
        return {
          pr,
          cs: cs.get(pr.item_orcamentario_id) ?? [],
          projecao: a ? { media: a.media.valor, fimProjetado: a.fimProjetado } : undefined
        }
      })
    }
  }, [curva, itens, series, logoDataUrl])

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Previsto e realizado"
        subtitle={
          consultaSeries.isLoading
            ? 'Carregando os serviços…'
            : consultaSeries.error
              ? undefined
              : `${contar(linhas.length, 'serviço', 'serviços')}${rotuloAtual ? `, mostrando ${rotuloAtual.codigo ?? ''}` : ''}`
        }
        actions={
          servicoAtual ? (
            <Button variant="secondary" size="sm" onClick={() => setSelecionado(null)}>
              <X size={12} /> Ver todos os serviços
            </Button>
          ) : null
        }
      />
      <AvisoSemLinhaDeBase obraId={obraId} />
      <div className="flex-1 overflow-auto">
        <BarraPeriodo
          servicos={linhas.map((l) => ({
            valor: l.id,
            rotulo: [l.codigo, l.descricao].filter(Boolean).join(' · ')
          }))}
        />
        <div className="space-y-4 p-5">
          {servicoAtual && series ? (
            <PainelServico
              series={series}
              servicoId={servicoAtual}
              periodo={periodo}
              linhas={linhasServico}
            />
          ) : (
            <Secao
              titulo="Curva S"
              nota="valor previsto e executado de todos os serviços, por semana"
            >
              <EstadoConsulta
                consulta={curvaValor}
                oQue="a curva S"
                vazio={curvaValor.pontos.length === 0}
                textoVazio="A curva S aparece quando a obra tem linha de base vigente com o cronograma calculado."
              >
                <CurvaS
                  pontos={curvaValor.pontos}
                  formatar={reaisCurto}
                  rotuloRealizado="Executado"
                  altura={300}
                />
              </EstadoConsulta>
              <p className="mt-2 text-sm text-text-muted">
                Escolha um serviço da lista para abrir o painel dele.
              </p>
            </Secao>
          )}

          {consultaSeries.error ? (
            <ErroConsulta
              erro={consultaSeries.error}
              oQue="os serviços"
              aoTentar={() => void consultaSeries.refetch()}
            />
          ) : (
            // tabela recuada na página leva a moldura dos outros blocos (recuo sem borda fica solto)
            <div className="overflow-hidden rounded border border-border bg-bg-panel">
              <ListaServicos
                linhas={linhas}
                selecionado={servicoAtual}
                aoEscolher={setSelecionado}
                carregando={consultaSeries.isLoading}
                exportar={{
                  titulo: 'Previsto e realizado',
                  obraNome: scope.obra?.nome ?? 'obra',
                  relatorio
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** O cliente: previsto × realizado por serviço e a curva do serviço escolhido, sem projeção nem situação. */
function VisaoCliente(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const consultaItens = usePrevistoXRealizado(obraId)
  const { data: itens = [], isLoading } = consultaItens
  const { data: curva = [] } = useCurvaS(obraId, null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const itemSelecionado = useMemo(
    () => (selectedId ? itens.find((i) => i.item_orcamentario_id === selectedId) : null) ?? null,
    [selectedId, itens]
  )
  const curvaFiltrada = useMemo(
    () => (selectedId ? curva.filter((p) => p.item_orcamentario_id === selectedId) : []),
    [selectedId, curva]
  )

  const getExportConfig = useMemo(
    () =>
      (visibleRows: PrevistoRealizadoItem[]): TableExportConfig => ({
        filenameBase: `Previsto x Realizado - ${scope.obra?.nome ?? 'obra'}`,
        titulo: 'Previsto e realizado',
        obraNome: scope.obra?.nome ?? '',
        colunas: [
          { header: 'Código' },
          { header: 'Descrição' },
          { header: 'Unidade' },
          { header: 'Qtd prevista', numFmt: '#,##0.0' },
          { header: 'Prevista até hoje', numFmt: '#,##0.0' },
          { header: 'Qtd realizada', numFmt: '#,##0.0' },
          { header: 'Avanço', numFmt: '0.0"%"' }
        ],
        linhas: visibleRows.map(
          (it) =>
            [
              it.codigo,
              it.descricao,
              it.unidade ?? '',
              it.qtd_plan ?? null,
              it.qtd_plan_periodo ?? null,
              it.qtd_real ?? 0,
              (it.pct_avanco ?? 0) * 100
            ] as Array<string | number | null>
        )
      }),
    [scope.obra?.nome]
  )

  const qtdCelula = (v: number | null | undefined, unidade: string | null): ReactNode => (
    <span className="font-mono tabular-nums text-xs">
      {v != null ? formatNumber(Number(v), 1) : '—'}
      {unidade ? <span className="ml-1 text-text-dim">{unidade}</span> : null}
    </span>
  )

  const columns = useMemo<ColumnDef<PrevistoRealizadoItem, unknown>[]>(
    () => [
      {
        header: 'Código',
        accessorKey: 'codigo',
        meta: { label: 'Código' },
        cell: ({ row }) => (
          <span
            className={cn(
              'font-mono text-xs',
              row.original.item_orcamentario_id === selectedId && 'font-semibold text-accent'
            )}
          >
            {row.original.codigo}
          </span>
        )
      },
      {
        header: 'Descrição',
        accessorKey: 'descricao',
        meta: { label: 'Descrição' },
        cell: ({ row }) => (
          <span className="block max-w-[280px] truncate text-xs" title={row.original.descricao}>
            {row.original.descricao}
          </span>
        )
      },
      {
        header: 'Qtd prevista',
        accessorKey: 'qtd_plan',
        meta: { label: 'Quantidade prevista' },
        cell: ({ row }) => qtdCelula(row.original.qtd_plan, row.original.unidade)
      },
      {
        header: 'Prevista até hoje',
        accessorKey: 'qtd_plan_periodo',
        meta: { label: 'Prevista até hoje' },
        cell: ({ row }) => qtdCelula(row.original.qtd_plan_periodo, row.original.unidade)
      },
      {
        header: 'Qtd realizada',
        accessorKey: 'qtd_real',
        meta: { label: 'Quantidade realizada' },
        cell: ({ row }) => qtdCelula(row.original.qtd_real ?? 0, row.original.unidade)
      },
      {
        header: 'Avanço',
        accessorKey: 'pct_avanco',
        meta: { label: 'Avanço' },
        cell: ({ row }) => (
          <ProgressBarPrevReal
            pct={row.original.pct_avanco}
            esperado={row.original.pct_esperado_hoje}
            status={row.original.status}
            neutral
          />
        )
      },
      {
        header: 'Dias previstos',
        accessorKey: 'dias_plan',
        meta: { label: 'Dias previstos' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-xs">{row.original.dias_plan ?? '—'}</span>
        )
      },
      {
        header: 'Dias realizados',
        accessorKey: 'dias_real',
        meta: { label: 'Dias realizados' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-xs">{row.original.dias_real ?? '—'}</span>
        )
      }
    ],
    [selectedId]
  )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Previsto e realizado"
        subtitle={
          isLoading
            ? 'Carregando os serviços…'
            : consultaItens.error
              ? undefined
              : `${contar(itens.length, 'serviço', 'serviços')} na linha de base${itemSelecionado ? `, mostrando ${itemSelecionado.codigo}` : ''}`
        }
        actions={
          selectedId && (
            <Button variant="secondary" size="sm" onClick={() => setSelectedId(null)}>
              <X size={12} /> Ver todos os serviços
            </Button>
          )
        }
      />
      <AvisoSemLinhaDeBase obraId={obraId} />
      <div className="flex-1 space-y-4 overflow-auto p-5">
        <Secao
          titulo="Curva S"
          nota={
            itemSelecionado ? `${itemSelecionado.codigo} · ${itemSelecionado.descricao}` : undefined
          }
        >
          {itemSelecionado ? (
            <CurvaSAcompanhamento
              pontos={curvaFiltrada}
              unidade={itemSelecionado.unidade}
              altura={320}
            />
          ) : (
            <Vazio>Clique em um serviço da tabela para ver a curva S dele.</Vazio>
          )}
        </Secao>

        {consultaItens.error ? (
          <ErroConsulta
            erro={consultaItens.error}
            oQue="os serviços da linha de base"
            aoTentar={() => void consultaItens.refetch()}
          />
        ) : (
          <div className="overflow-hidden rounded border border-border bg-bg-panel">
            <DataTable
              data={itens}
              columns={columns}
              loading={isLoading}
              emptyMessage="Sem comparativo disponível"
              emptyDescription="A obra ainda não tem linha de base com serviços programados."
              onRowClick={(row) =>
                setSelectedId((cur) =>
                  cur === row.item_orcamentario_id ? null : row.item_orcamentario_id
                )
              }
              getExportConfig={getExportConfig}
            />
          </div>
        )}
      </div>
    </div>
  )
}
