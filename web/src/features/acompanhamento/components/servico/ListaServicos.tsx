import { useMemo, type ReactNode } from 'react'
import { type ColumnDef } from '@tanstack/react-table'
import { DataTable } from '@/components/data-table/DataTable'
import type { TableExportConfig } from '@/components/data-table/export-types'
import { BarraAvanco } from '@/components/ui/indicador'
import { StatusComparativoChip } from '@/features/acompanhamento/components/comparativo/StatusComparativoChip'
import {
  leituraPrazo,
  tomRazao,
  type Perda,
  type SinalServico
} from '@/features/acompanhamento/lib/analise-servico'
import { STATUS_COMP_LABEL, type StatusComparativo } from '@/types/acompanhamento'
import { cn } from '@/lib/utils'
import { VariacaoAtraso } from './PainelServico'
import { num, pct, TOM_PAR, TOM_TINTA } from './formato'

const NOME_PERDA: Record<NonNullable<Perda['principal']>, string> = {
  dia_parado: 'dia parado',
  equipe: 'equipe a menos',
  rendimento: 'rendimento'
}

/** A perda do período numa barra de três partes (dia parado, equipe a menos, rendimento), sobre o previsto. */
export function BarraPerda({ perda }: { perda: Perda }): ReactNode {
  const base = perda.plano > 0 ? perda.plano : 0
  const partes = [
    { k: 'dia_parado', v: perda.diaParado, cor: 'bg-danger' },
    { k: 'equipe', v: perda.equipe, cor: 'bg-warn' },
    { k: 'rendimento', v: perda.rendimento, cor: 'bg-text-muted' }
  ] as const
  const soma = perda.diaParado + perda.equipe + perda.rendimento
  if (!base || soma <= 0) return <span className="text-xs text-text-dim">sem perda</span>
  const descricao = partes
    .filter((p) => p.v > 0)
    .map((p) => `${NOME_PERDA[p.k]} ${pct(p.v / base)}`)
    .join(', ')
  return (
    <span className="flex min-w-[7rem] flex-col gap-0.5">
      <span
        className="flex h-2 w-full overflow-hidden border border-border bg-bg-elevated"
        role="img"
        aria-label={`Perda no período: ${descricao}`}
        title={`Perda no período, sobre o previsto: ${descricao}`}
      >
        {partes.map((p) =>
          p.v > 0 ? (
            <span
              key={p.k}
              className={p.cor}
              style={{ width: `${Math.min(100, (p.v / base) * 100)}%` }}
            />
          ) : null
        )}
      </span>
      {perda.principal ? (
        <span className="text-xs text-text-muted">{NOME_PERDA[perda.principal]}</span>
      ) : null}
    </span>
  )
}

const TINTA_CURTA = {
  success: 'text-success',
  warn: 'text-warn',
  danger: 'text-danger',
  accent: 'text-text'
} as const

/** Barra curta "real | referência" para célula de tabela. */
function ParCurto({
  barra,
  marca,
  real,
  referencia,
  tom
}: {
  barra: number
  marca: number | null
  real: string
  referencia: string | null
  tom: 'success' | 'warn' | 'danger' | 'accent'
}): ReactNode {
  return (
    <span className="flex min-w-[6.5rem] flex-col gap-1">
      <span className="tabular text-sm">
        <span className={cn('font-semibold', TINTA_CURTA[tom])}>{real}</span>
        <span className="mx-1 text-text-dim" aria-hidden>
          |
        </span>
        <span className="sr-only"> de </span>
        <span className="text-text-muted">{referencia ?? '—'}</span>
      </span>
      <BarraAvanco valor={barra} marca={marca} tom={tom} />
    </span>
  )
}

export interface LinhaLista extends SinalServico {
  situacao: StatusComparativo | null
}

/**
 * Os serviços com os sinais curtos do painel: Situação, atraso previsto com a variação, Acumulado e Período (real |
 * previsto), Produtividade (real | meta) e a perda do período. O clique abre o painel do serviço.
 */
export function ListaServicos({
  linhas,
  selecionado,
  aoEscolher,
  carregando,
  exportar,
  compacta = false
}: {
  linhas: LinhaLista[]
  selecionado: string | null
  aoEscolher: (id: string | null) => void
  carregando?: boolean
  /** título e obra da exportação; sem ela, a tabela não exporta */
  exportar?: { titulo: string; obraNome: string; relatorio?: TableExportConfig['relatorio'] }
  /** no Dashboard: sem busca nem colunas de quantidade */
  compacta?: boolean
}): ReactNode {
  const colunas = useMemo<ColumnDef<LinhaLista, unknown>[]>(() => {
    const cols: ColumnDef<LinhaLista, unknown>[] = [
      {
        id: 'servico',
        header: 'Serviço',
        accessorFn: (r) => `${r.codigo ?? ''} ${r.descricao ?? ''}`,
        meta: { label: 'Serviço' },
        cell: ({ row }) => (
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className={cn(
                'font-mono text-xs',
                row.original.id === selecionado ? 'font-semibold text-accent' : 'text-text-muted'
              )}
            >
              {row.original.codigo}
            </span>
            <span
              className="max-w-[12rem] truncate text-sm"
              title={row.original.descricao ?? undefined}
            >
              {row.original.descricao}
            </span>
          </span>
        )
      },
      {
        id: 'situacao',
        header: 'Situação',
        accessorFn: (r) => (r.situacao ? STATUS_COMP_LABEL[r.situacao] : ''),
        meta: { label: 'Situação' },
        cell: ({ row }) =>
          row.original.situacao ? (
            <StatusComparativoChip status={row.original.situacao} />
          ) : (
            <span className="text-xs text-text-dim">—</span>
          )
      },
      {
        id: 'atraso',
        header: 'Atraso previsto',
        accessorFn: (r) => r.atraso.atrasoDias ?? Number.NEGATIVE_INFINITY,
        meta: { label: 'Atraso previsto' },
        cell: ({ row }) => {
          const l = leituraPrazo(row.original.atraso)
          return (
            <span className="flex items-baseline gap-2 whitespace-nowrap">
              <span className={cn('tabular text-sm font-semibold', TOM_TINTA[l.tom])}>
                {l.texto}
              </span>
              <span className="text-xs">
                <VariacaoAtraso dias={row.original.atraso.variacaoDias} />
              </span>
            </span>
          )
        }
      }
    ]
    const par = (c: 'acumulado' | 'periodo', rotulo: string): ColumnDef<LinhaLista, unknown> => ({
      id: c,
      header: rotulo,
      accessorFn: (r) => (r.pares.total ? r.pares[c].real / r.pares.total : 0),
      meta: { label: rotulo },
      cell: ({ row }) => {
        const { total } = row.original.pares
        const p = row.original.pares[c]
        if (!total) return <span className="text-xs text-text-dim">—</span>
        return (
          <ParCurto
            barra={p.real / total}
            marca={p.previsto == null ? null : p.previsto / total}
            real={pct(p.real / total)}
            referencia={p.previsto == null ? null : pct(p.previsto / total)}
            tom={(() => {
              const t = TOM_PAR[tomRazao(p.previsto ? p.real / p.previsto : null, 'previsto')]
              return t === 'muted' ? 'accent' : t
            })()}
          />
        )
      }
    })
    cols.push(par('acumulado', 'Acumulado'), par('periodo', 'Período'))
    if (!compacta) {
      cols.push({
        id: 'produtividade',
        header: 'Produtividade',
        accessorFn: (r) => r.pares.produtividade.real ?? -1,
        meta: { label: 'Produtividade' },
        cell: ({ row }) => {
          const p = row.original.pares.produtividade
          if (p.real == null) return <span className="text-xs text-text-dim">—</span>
          const escala = Math.max(p.real, p.meta ?? 0) * 1.25 || 1
          const t = TOM_PAR[tomRazao(p.meta ? p.real / p.meta : null, 'meta')]
          return (
            <ParCurto
              barra={p.real / escala}
              marca={p.meta == null ? null : p.meta / escala}
              real={num(p.real, p.real < 100 ? 1 : 0)}
              referencia={p.meta == null ? null : num(p.meta, p.meta < 100 ? 1 : 0)}
              tom={t === 'muted' ? 'accent' : t}
            />
          )
        }
      })
    }
    cols.push({
      id: 'perda',
      header: 'Perda no período',
      accessorFn: (r) =>
        r.perda.plano > 0
          ? (r.perda.diaParado + r.perda.equipe + r.perda.rendimento) / r.perda.plano
          : 0,
      meta: { label: 'Perda no período' },
      cell: ({ row }) => <BarraPerda perda={row.original.perda} />
    })
    return cols
  }, [selecionado, compacta])

  const getExportConfig = useMemo(
    () =>
      exportar
        ? (visiveis: LinhaLista[]): TableExportConfig => ({
            filenameBase: `${exportar.titulo} - ${exportar.obraNome}`,
            titulo: exportar.titulo,
            obraNome: exportar.obraNome,
            colunas: [
              { header: 'Código' },
              { header: 'Descrição' },
              { header: 'Unidade' },
              { header: 'Situação' },
              { header: 'Atraso previsto (dias)' },
              { header: 'Variação em 15 dias (dias)' },
              { header: 'Fim do plano' },
              { header: 'Fim projetado' },
              { header: 'Total previsto', numFmt: '#,##0.0' },
              { header: 'Acumulado real', numFmt: '#,##0.0' },
              { header: 'Acumulado previsto', numFmt: '#,##0.0' },
              { header: 'Período real', numFmt: '#,##0.0' },
              { header: 'Período previsto', numFmt: '#,##0.0' },
              { header: 'Produtividade real', numFmt: '#,##0.0' },
              { header: 'Meta', numFmt: '#,##0.0' },
              { header: 'Perda por dia parado', numFmt: '#,##0.0' },
              { header: 'Perda por equipe a menos', numFmt: '#,##0.0' },
              { header: 'Perda de rendimento', numFmt: '#,##0.0' }
            ],
            linhas: visiveis.map((r) => [
              r.codigo ?? '',
              r.descricao ?? '',
              r.unidade ?? '',
              r.situacao ? STATUS_COMP_LABEL[r.situacao] : '',
              r.atraso.situacao === 'projetado'
                ? r.atraso.atrasoDias
                : leituraPrazo(r.atraso).texto,
              r.atraso.variacaoDias,
              r.atraso.fimPlano ? r.atraso.fimPlano.split('-').reverse().join('/') : '',
              r.atraso.fimProjetado ? r.atraso.fimProjetado.split('-').reverse().join('/') : '',
              r.pares.total,
              r.pares.acumulado.real,
              r.pares.acumulado.previsto,
              r.pares.periodo.real,
              r.pares.periodo.previsto,
              r.pares.produtividade.real,
              r.pares.produtividade.meta,
              r.perda.diaParado,
              r.perda.equipe,
              r.perda.rendimento
            ]),
            relatorio: exportar.relatorio
          })
        : undefined,
    [exportar]
  )

  return (
    <DataTable
      data={linhas}
      columns={colunas}
      loading={carregando}
      emptyMessage="Nenhum serviço com linha de base ou produção"
      emptyDescription="Trave um plano como linha de base no Planejamento e lance a produção dos serviços programados."
      onRowClick={(r) => aoEscolher(r.id === selecionado ? null : r.id)}
      getExportConfig={getExportConfig}
      enableExport={!!exportar}
      initialPageSize={compacta ? 8 : undefined}
    />
  )
}
