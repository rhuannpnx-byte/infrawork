import { useMemo, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Pencil, Table2, Trash2 } from 'lucide-react'
import type { ColumnDef } from '@tanstack/react-table'
import { DataTable } from '@/components/data-table/DataTable'
import { IconButton } from '@/components/ui/IconButton'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { contar, rotuloIndiretoModo } from '@/lib/rotulos'
import { INDIRETO_TIPO_LABEL, type Indireto, type IndiretoTipo } from '@/types/orcamento'
import { useDeleteIndireto } from '../hooks/indireto'
import { useConfirm } from '@/components/modals/ConfirmDialog'

interface Props {
  obraId: string
  data: Indireto[]
  loading: boolean
  podeEditar: boolean
  onEditar: (item: Indireto) => void
}

export function IndiretoTable({ obraId, data, loading, podeEditar, onEditar }: Props): ReactNode {
  const { mutate: excluir, isPending: excluindo } = useDeleteIndireto()
  const confirm = useConfirm()
  const navigate = useNavigate()

  const columns = useMemo<ColumnDef<Indireto, unknown>[]>(
    () => [
      {
        accessorKey: 'codigo',
        header: 'Código',
        cell: (info) => <span className="text-text-dim">{String(info.getValue())}</span>,
        meta: { label: 'Código' },
        size: 100
      },
      {
        accessorKey: 'descricao',
        header: 'Descrição',
        // no analítico, a descrição leva à grade da composição mês a mês
        cell: ({ row }) =>
          row.original.modo === 'analitico' ? (
            <button
              type="button"
              className="text-left text-accent underline-offset-2 hover:underline"
              onClick={() =>
                void navigate({
                  to: '/orcamento/obra/indireto/$id',
                  params: { id: row.original.id }
                })
              }
              title="Abrir a composição mês a mês"
            >
              {row.original.descricao}
            </button>
          ) : (
            <span className="text-text">{row.original.descricao}</span>
          ),
        meta: { label: 'Descrição' }
      },
      {
        accessorKey: 'tipo',
        header: 'Tipo',
        cell: (info) => (
          <span className="text-text-muted">
            {INDIRETO_TIPO_LABEL[info.getValue() as IndiretoTipo]}
          </span>
        ),
        meta: { label: 'Tipo' },
        size: 170
      },
      {
        id: 'modo',
        header: 'Modo',
        accessorFn: (row) => rotuloIndiretoModo(row.modo),
        cell: ({ row }) => (
          <span className="text-text-muted">
            {rotuloIndiretoModo(row.original.modo)}
            {row.original.modo === 'analitico' && row.original.meses ? (
              <span className="text-text-dim"> · {contar(row.original.meses, 'mês', 'meses')}</span>
            ) : null}
          </span>
        ),
        meta: { label: 'Modo' },
        size: 250
      },
      {
        accessorKey: 'valor_total',
        header: 'Valor total',
        cell: ({ row }) => (
          <span
            className="text-text"
            title={
              row.original.modo === 'analitico'
                ? 'Soma da composição mês a mês, ao preço vigente dos recursos'
                : undefined
            }
          >
            {fmtBRL(row.original.valor_total)}
          </span>
        ),
        meta: { label: 'Valor total', align: 'right' },
        size: 140
      },
      {
        accessorKey: 'distribuicao_perc',
        header: 'Distribuição',
        cell: (info) => (
          <span className="text-text-muted">{fmtPct2(info.getValue() as number)}</span>
        ),
        meta: { label: 'Distribuição', align: 'right' },
        size: 110
      },
      {
        id: 'efetivo',
        header: 'Valor efetivo',
        accessorFn: (row) => Number(row.valor_total) * Number(row.distribuicao_perc),
        cell: (info) => (
          <span className="font-semibold text-text">{fmtBRL(info.getValue() as number)}</span>
        ),
        meta: { label: 'Valor efetivo', align: 'right' },
        size: 160
      },
      ...(podeEditar
        ? [
            {
              id: 'acoes',
              header: '',
              size: 110,
              enableSorting: false,
              cell: ({ row }) => (
                <div className="flex justify-end gap-1">
                  {row.original.modo === 'analitico' ? (
                    <IconButton
                      size="sm"
                      variant="ghost"
                      aria-label={`Abrir a composição mês a mês de ${row.original.descricao}`}
                      onClick={() =>
                        void navigate({
                          to: '/orcamento/obra/indireto/$id',
                          params: { id: row.original.id }
                        })
                      }
                    >
                      <Table2 size={12} aria-hidden />
                    </IconButton>
                  ) : null}
                  <IconButton
                    size="sm"
                    variant="ghost"
                    aria-label={`Editar ${row.original.descricao}`}
                    title={`Editar ${row.original.descricao}`}
                    onClick={() => onEditar(row.original)}
                  >
                    <Pencil size={12} aria-hidden />
                  </IconButton>
                  <IconButton
                    size="sm"
                    variant="danger"
                    aria-label={`Excluir ${row.original.descricao}`}
                    title={`Excluir ${row.original.descricao}`}
                    disabled={excluindo}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Excluir "${row.original.descricao}"?`,
                        description:
                          row.original.modo === 'analitico'
                            ? 'O custo indireto sai do orçamento, com a composição mês a mês, e deixa de contar na lucratividade. Os recursos continuam no cadastro. Não dá para desfazer.'
                            : 'O custo indireto sai do orçamento e deixa de contar na lucratividade. Não dá para desfazer.',
                        confirmLabel: 'Excluir',
                        variant: 'danger'
                      })
                      if (ok) excluir({ id: row.original.id, obra_id: obraId })
                    }}
                  >
                    <Trash2 size={12} aria-hidden />
                  </IconButton>
                </div>
              ),
              meta: { label: 'Ações' }
            } as ColumnDef<Indireto, unknown>
          ]
        : [])
    ],
    [confirm, excluir, excluindo, navigate, obraId, onEditar, podeEditar]
  )

  return (
    <DataTable
      exportTitulo="Indireto"
      data={data}
      columns={columns}
      loading={loading}
      globalSearchPlaceholder="Buscar custo indireto…"
      emptyMessage="Nenhum custo indireto encontrado"
      emptyDescription="Confira a busca ou cadastre um novo custo indireto."
    />
  )
}
