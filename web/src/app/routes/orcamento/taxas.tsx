import { useMemo, useState, type ReactNode } from 'react'
import { Pencil, Plus, Power } from 'lucide-react'
import type { ColumnDef } from '@tanstack/react-table'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { IconButton } from '@/components/ui/IconButton'
import { ErroConsulta } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { DataTable } from '@/components/data-table/DataTable'
import { RequireObra } from '@/components/layout/RequireObra'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { usePermissao } from '@/hooks/usePermissao'
import { usePlanOrc } from '@/features/orcamento/hooks/plan-orc'
import { useTaxas, useToggleAtivoTaxa, useTaxaVigente } from '@/features/orcamento/hooks/taxas'
import { NewTaxaRegimeDialog } from '@/features/orcamento/modals/NewTaxaRegimeDialog'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { dataBR } from '@/lib/format/local-date'
import {
  aliquotasDaTaxa,
  componentesDaTaxa,
  descreverAliquotas,
  lucroComTaxas,
  valorDasTaxas
} from '@/lib/orcamento/taxas'
import type { TaxaRegime } from '@/types/orcamento'

export function TaxasPage(): ReactNode {
  return (
    <RequireObra pageTitle="Taxas">
      <TaxasInner />
    </RequireObra>
  )
}

const colunaTotal = (
  chave: 'total_perc_calc' | 'total_custo_perc_calc',
  rotulo: string
): ColumnDef<TaxaRegime, unknown> => ({
  accessorFn: (t) => Number(t[chave] ?? 0),
  id: chave,
  header: rotulo,
  cell: (info) => (
    <span className="font-semibold text-text">{fmtPct2(info.getValue() as number)}</span>
  ),
  meta: { label: rotulo, align: 'right' },
  size: 110
})

/** "ISS 5,00% · PIS 0,65% · Adm. central 4,00% (custo)". */
const textoComponentes = (t: TaxaRegime): string =>
  componentesDaTaxa(t)
    .map((c) => `${c.nome} ${fmtPct2(c.perc)}${c.base === 'custo' ? ' (custo)' : ''}`)
    .join(' · ') || 'Sem componentes'

function TaxasInner(): ReactNode {
  const scope = useCurrentScope()
  const podeOrcamento = usePermissao('orcamento').edita
  const obraId = scope.obraId!
  const { data: taxas = [], isLoading, error, refetch } = useTaxas(obraId)
  const { data: taxaVigente } = useTaxaVigente(obraId)
  const { data: plan } = usePlanOrc(obraId)
  const { mutate: alternarAtivo, isPending: alternandoAtivo } = useToggleAtivoTaxa()
  const [openNew, setOpenNew] = useState(false)
  const [editando, setEditando] = useState<TaxaRegime | null>(null)

  const podeEditar = podeOrcamento

  // Totais da obra para mostrar o lucro real no rodapé
  const totalRaizVenda = (plan?.tree ?? []).reduce((acc, n) => acc + n.venda_total_calc, 0)
  const totalRaizCusto = (plan?.tree ?? []).reduce((acc, n) => acc + n.custo_total_calc, 0)
  const aliquotas = aliquotasDaTaxa(taxaVigente)
  const impostos = valorDasTaxas(totalRaizVenda, totalRaizCusto, aliquotas)
  const lucro = lucroComTaxas(totalRaizVenda, totalRaizCusto, aliquotas)
  const margemLiquida = totalRaizVenda > 0 ? lucro / totalRaizVenda : null

  const columns = useMemo<ColumnDef<TaxaRegime, unknown>[]>(
    () => [
      {
        accessorKey: 'nome',
        header: 'Nome',
        cell: (info) => <span className="text-text font-medium">{String(info.getValue())}</span>,
        meta: { label: 'Nome' }
      },
      {
        id: 'componentes',
        accessorFn: textoComponentes,
        header: 'Componentes',
        cell: (info) => <span className="text-text-muted">{String(info.getValue())}</span>,
        meta: { label: 'Componentes' }
      },
      colunaTotal('total_perc_calc', 'Sobre a venda'),
      colunaTotal('total_custo_perc_calc', 'Sobre o custo'),
      {
        accessorKey: 'vigencia_inicio',
        header: 'Vigência',
        cell: (info) => {
          const v = info.getValue() as string | null
          return <span className="text-text-muted">{dataBR(v)}</span>
        },
        meta: { label: 'Vigência' },
        size: 110
      },
      {
        accessorKey: 'ativo',
        header: 'Situação',
        cell: (info) =>
          (info.getValue() as boolean) ? (
            <Badge variant="success">Ativa</Badge>
          ) : (
            <Badge>Inativa</Badge>
          ),
        meta: { label: 'Situação' },
        size: 90
      },
      {
        id: 'acoes',
        header: '',
        size: 80,
        enableSorting: false,
        cell: ({ row }) =>
          podeEditar ? (
            <div className="flex items-center justify-end gap-1">
              <IconButton
                size="sm"
                variant="ghost"
                onClick={() => setEditando(row.original)}
                aria-label={`Editar a taxa ${row.original.nome}`}
                title="Editar"
              >
                <Pencil size={12} aria-hidden />
              </IconButton>
              <IconButton
                size="sm"
                variant="ghost"
                disabled={alternandoAtivo}
                onClick={() =>
                  alternarAtivo({
                    id: row.original.id,
                    ativo: !row.original.ativo,
                    obra_id: obraId
                  })
                }
                aria-label={`${row.original.ativo ? 'Desativar' : 'Reativar'} a taxa ${row.original.nome}`}
                title={row.original.ativo ? 'Desativar' : 'Reativar'}
              >
                <Power size={12} aria-hidden />
              </IconButton>
            </div>
          ) : null,
        meta: { label: 'Ações' }
      }
    ],
    [alternarAtivo, alternandoAtivo, podeEditar, obraId]
  )

  const botaoNovo = podeEditar ? (
    <Button variant="default" size="sm" onClick={() => setOpenNew(true)}>
      <Plus size={12} aria-hidden /> Nova taxa
    </Button>
  ) : null

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="Taxas"
        subtitle="Impostos e encargos sobre a venda ou sobre o custo, descontados no cálculo do lucro"
        actions={botaoNovo}
      />
      {error ? (
        <div className="px-5 pt-3">
          <ErroConsulta erro={error} oQue="as taxas" aoTentar={() => void refetch()} compacto />
        </div>
      ) : null}
      {error && taxas.length === 0 ? null : taxas.length === 0 && !isLoading ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon="percent"
            title="Nenhuma taxa cadastrada"
            description={
              podeEditar
                ? 'Cadastre a taxa com os componentes da obra (ISS, PIS, COFINS sobre a venda; administração central sobre o custo, por exemplo) para o lucro sair já descontado.'
                : 'Esta obra ainda não tem taxa cadastrada. Sem ela, o lucro aparece sem desconto de impostos.'
            }
            action={botaoNovo}
          />
        </div>
      ) : (
        <DataTable
          exportTitulo="Taxas"
          data={taxas}
          columns={columns}
          loading={isLoading}
          globalSearchPlaceholder="Buscar taxa…"
          emptyMessage="Nenhuma taxa encontrada"
          emptyDescription="Confira a busca ou cadastre uma nova taxa."
        />
      )}

      {/* Rodapé: aplica a taxa em vigor sobre a venda e o custo da obra para mostrar o lucro real */}
      {taxas.length > 0 ? (
        <FaixaIndicadores
          rotulo="Resultado com a taxa em vigor"
          className="shrink-0 rounded-none border-x-0 border-b-0"
        >
          <Indicador
            rotulo="Taxa em vigor"
            valor={taxaVigente ? descreverAliquotas(aliquotas) : '—'}
            tamanho="sm"
            tom={taxaVigente ? 'neutro' : 'warn'}
          >
            <span>{taxaVigente ? taxaVigente.nome : 'Nenhuma taxa ativa'}</span>
          </Indicador>
          <Indicador
            rotulo="Venda"
            valor={fmtBRL(totalRaizVenda)}
            tamanho="sm"
            carregando={!plan}
          />
          <Indicador
            rotulo="Custo"
            valor={fmtBRL(totalRaizCusto)}
            tamanho="sm"
            carregando={!plan}
          />
          <Indicador rotulo="Taxas" valor={fmtBRL(impostos)} tamanho="sm" carregando={!plan} />
          <Indicador
            rotulo="Lucro"
            valor={fmtBRL(lucro)}
            tamanho="sm"
            carregando={!plan}
            tom={lucro < 0 ? 'danger' : lucro > 0 ? 'success' : 'neutro'}
          />
          <Indicador
            rotulo="Margem líquida"
            valor={margemLiquida !== null ? fmtPct2(margemLiquida) : '—'}
            tamanho="sm"
            carregando={!plan}
            tom={
              margemLiquida === null
                ? 'neutro'
                : margemLiquida < 0
                  ? 'danger'
                  : margemLiquida < 0.1
                    ? 'warn'
                    : 'success'
            }
          />
        </FaixaIndicadores>
      ) : null}

      <NewTaxaRegimeDialog open={openNew} onOpenChange={setOpenNew} obraId={obraId} />
      <NewTaxaRegimeDialog
        key={editando?.id ?? 'nenhuma'}
        open={!!editando}
        onOpenChange={(o) => {
          if (!o) setEditando(null)
        }}
        obraId={obraId}
        taxa={editando}
      />
    </div>
  )
}
