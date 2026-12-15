import { useMemo, useState, type ReactNode } from 'react'
import { CadeiaTravaBanner } from '@/features/orcamento/components/CadeiaTravaBanner'
import { useCadeiaTrava } from '@/features/planejamento/hooks/planejamentos'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, FileUp, LibraryBig, Plus, Trash2 } from 'lucide-react'
import type { ColumnDef } from '@tanstack/react-table'
import { useNavigate } from '@tanstack/react-router'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ErroConsulta } from '@/components/ui/estado'
import { DataTable } from '@/components/data-table/DataTable'
import { RequireObra } from '@/components/layout/RequireObra'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { usePermissao } from '@/hooks/usePermissao'
import { useOrdemServicos } from '@/hooks/useOrdemServicos'
import { compararPorMapa } from '@/lib/orcamento/ordem-servicos'
import { useCpus } from '@/features/orcamento/hooks/cpus'
import { previewCascadeCpus } from '@/features/orcamento/hooks/cascade'
import { supabase } from '@/lib/supabase/client'
import { formatNumber } from '@/lib/format'
import { fmtBRL4 } from '@/lib/money'
import { formatDate } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import type { CpuComServico } from '@/types/orcamento'
import { nomeDaCpu } from '@/features/orcamento/lib/nomeDaCpu'
import { ImportComposicoesDialog } from '@/features/orcamento/modals/ImportComposicoesDialog'
import { detalheDoErro } from '@/features/orcamento/lib/erro'
import {
  DuplicarComposicaoDialog,
  type ComposicaoParaCopiar
} from '@/features/orcamento/modals/DuplicarComposicaoDialog'
import { TrazerDaBibliotecaDialog } from '@/features/orcamento/modals/TrazerDaBibliotecaDialog'

export function ComposicoesPage(): ReactNode {
  return (
    <RequireObra pageTitle="Composições">
      <ComposicoesInner />
    </RequireObra>
  )
}

function ComposicoesInner(): ReactNode {
  const navigate = useNavigate()
  const scope = useCurrentScope()
  const podeOrcamento = usePermissao('orcamento').edita
  const obraId = scope.obraId!

  const { data: cpusLidas = [], isLoading, error, refetch } = useCpus(obraId, null)
  // na ordem única dos serviços: cada composição na posição do primeiro serviço que a usa; as que nenhum serviço
  // usa vão ao fim, pelo código
  const { porComposicao } = useOrdemServicos(obraId)
  const cpus = useMemo(
    () =>
      [...cpusLidas].sort(
        compararPorMapa(
          porComposicao,
          (c) => c.servico_id,
          (c) => c.servico?.codigo
        )
      ),
    [cpusLidas, porComposicao]
  )
  const confirm = useConfirm()
  const qc = useQueryClient()
  const [openImport, setOpenImport] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [duplicar, setDuplicar] = useState<ComposicaoParaCopiar | null>(null)
  const [openTrazer, setOpenTrazer] = useState(false)

  const { data: cadeiaTrava, isLoading: travaCarregando } = useCadeiaTrava(obraId)
  const podeEditar = podeOrcamento && !travaCarregando && !cadeiaTrava

  const handleBulkDelete = async (rows: CpuComServico[], clear: () => void): Promise<void> => {
    if (rows.length === 0) return
    let preview
    try {
      preview = await previewCascadeCpus(rows.map((r) => r.id))
    } catch (err) {
      toast.error(
        `Não foi possível conferir onde as composições são usadas. ${detalheDoErro(err) ?? ''}`.trim()
      )
      return
    }
    const ok = await confirm({
      title: `Excluir ${contar(rows.length, 'composição', 'composições')}?`,
      description: (
        <div className="space-y-2">
          <p>
            O serviço continua existindo: só a composição de custo e os insumos dela são excluídos.
            Não dá para desfazer.
          </p>
          {preview.itensOrcamentoComCpuOrigem > 0 ? (
            <p>
              <strong className="font-semibold text-text">
                {contar(preview.itensOrcamentoComCpuOrigem, 'serviço', 'serviços')} do orçamento
              </strong>{' '}
              {preview.itensOrcamentoComCpuOrigem === 1
                ? 'usa essas composições e fica'
                : 'usam essas composições e ficam'}{' '}
              sem custo. O orçamento é recalculado na hora.
            </p>
          ) : null}
        </div>
      ),
      confirmLabel: rows.length === 1 ? 'Excluir composição' : 'Excluir composições',
      variant: 'danger'
    })
    if (!ok) return
    clear()
    setBulkDeleting(true)
    try {
      const { error: errCpu } = await supabase
        .from('cpu')
        .delete()
        .in(
          'id',
          rows.map((r) => r.id)
        )
      if (errCpu) {
        toast.error(`Não foi possível excluir as composições. ${errCpu.message}`)
        return
      }
      toast.success(`${contar(rows.length, 'composição excluída', 'composições excluídas')}.`)
    } finally {
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpus'] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpu'] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'plan-orc'] })
      setBulkDeleting(false)
    }
  }

  const columns = useMemo<ColumnDef<CpuComServico, unknown>[]>(
    () => [
      {
        id: 'codigo',
        header: 'Código',
        accessorFn: (row) => row.servico?.codigo ?? '',
        cell: (info) => <span className="text-text-dim">{String(info.getValue() || '—')}</span>,
        meta: { label: 'Código' },
        size: 90
      },
      {
        id: 'nome',
        header: 'Serviço / composição',
        accessorFn: (row) => nomeDaCpu(row),
        cell: (info) => (
          <span className="text-text font-medium">{String(info.getValue() ?? '—')}</span>
        ),
        meta: { label: 'Nome' }
      },
      {
        id: 'unidade',
        header: 'Un.',
        accessorFn: (row) => row.servico?.unidade ?? row.producao_diaria_unidade ?? '',
        cell: (info) => <span className="text-text-muted">{String(info.getValue() || '—')}</span>,
        meta: { label: 'Unidade' },
        size: 70
      },
      {
        accessorKey: 'producao_diaria_qtde',
        header: 'Produção/dia',
        cell: (info) => (
          <span className="text-text-muted">{formatNumber(Number(info.getValue() ?? 0))}</span>
        ),
        meta: { label: 'Produção/dia', align: 'right' },
        size: 140
      },
      {
        accessorKey: 'custo_unit_calc',
        header: 'Custo unitário',
        cell: (info) => <span className="text-text">{fmtBRL4(info.getValue() as number)}</span>,
        meta: { label: 'Custo unitário', align: 'right' },
        size: 160
      },
      {
        accessorKey: 'versao',
        header: 'Versão',
        cell: (info) => (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-text-muted">v{String(info.getValue())}</span>
            <Badge variant="success">Vigente</Badge>
          </span>
        ),
        meta: { label: 'Versão', align: 'left' },
        size: 120
      },
      {
        accessorKey: 'created_at',
        header: 'Atualizada em',
        cell: (info) => (
          <span className="text-text-muted">{formatDate(info.getValue() as string)}</span>
        ),
        meta: { label: 'Atualizada em' },
        size: 148
      }
    ],
    []
  )

  const botoesNovo = podeEditar ? (
    <div className="flex items-center gap-2">
      {scope.ehBiblioteca ? null : (
        <Button variant="secondary" size="sm" onClick={() => setOpenTrazer(true)}>
          <LibraryBig size={12} aria-hidden /> Trazer da biblioteca
        </Button>
      )}
      <Button variant="secondary" size="sm" onClick={() => setOpenImport(true)}>
        <FileUp size={12} aria-hidden /> Importar planilha
      </Button>
      <Button
        variant="default"
        size="sm"
        onClick={() => navigate({ to: '/orcamento/composicoes/nova' })}
      >
        <Plus size={12} aria-hidden /> Nova composição
      </Button>
    </div>
  ) : null

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="Composições"
        subtitle="Custo unitário de cada serviço: insumos e produção por dia"
        actions={botoesNovo}
      />
      <CadeiaTravaBanner obraId={obraId} />
      {error ? (
        <div className="px-5 pt-3">
          <ErroConsulta
            erro={error}
            oQue="as composições"
            aoTentar={() => void refetch()}
            compacto
          />
        </div>
      ) : null}
      {error && cpus.length === 0 ? null : cpus.length === 0 && !isLoading ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon="calculator"
            title="Nenhuma composição cadastrada"
            description={
              podeEditar
                ? 'Crie a primeira composição ou importe várias de uma vez pela planilha modelo.'
                : 'Esta obra ainda não tem composições de custo.'
            }
            action={botoesNovo}
          />
        </div>
      ) : (
        <DataTable
          exportTitulo="Composições"
          data={cpus}
          columns={columns}
          loading={isLoading}
          globalSearchPlaceholder="Buscar composição…"
          emptyMessage="Nenhuma composição encontrada"
          emptyDescription="Confira a busca ou crie uma nova composição."
          onRowClick={(row) =>
            navigate({ to: '/orcamento/composicoes/$id', params: { id: row.id } })
          }
          // duplicar vale mesmo com a obra travada (a cópia pode ir para outra obra); excluir, só com a obra livre
          enableRowSelection={podeOrcamento}
          selectionActions={
            podeOrcamento
              ? (rows, clear) => {
                  const umaSo = rows.length === 1 && rows[0]!.servico_id && rows[0]!.servico?.codigo
                  return (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!umaSo}
                        title={umaSo ? undefined : 'Marque uma composição só para duplicar.'}
                        onClick={() => {
                          const r = rows[0]!
                          setDuplicar({
                            servico_id: r.servico_id!,
                            codigo: r.servico!.codigo,
                            nome: r.nome?.trim() || r.servico?.nome || nomeDaCpu(r)
                          })
                          clear()
                        }}
                      >
                        <Copy size={12} aria-hidden /> Duplicar
                      </Button>
                      {podeEditar ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void handleBulkDelete(rows, clear)}
                          disabled={bulkDeleting}
                        >
                          <Trash2 size={12} aria-hidden />{' '}
                          {bulkDeleting
                            ? 'Excluindo…'
                            : `Excluir ${contar(rows.length, 'composição', 'composições')}`}
                        </Button>
                      ) : null}
                    </>
                  )
                }
              : undefined
          }
        />
      )}

      <ImportComposicoesDialog open={openImport} onOpenChange={setOpenImport} obraId={obraId} />
      {duplicar ? (
        <DuplicarComposicaoDialog
          open
          onOpenChange={(o) => (o ? undefined : setDuplicar(null))}
          composicao={duplicar}
        />
      ) : null}
      {openTrazer ? (
        <TrazerDaBibliotecaDialog open onOpenChange={setOpenTrazer} obraId={obraId} />
      ) : null}
    </div>
  )
}
