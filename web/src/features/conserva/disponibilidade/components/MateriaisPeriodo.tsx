/**
 * Materiais fornecidos no período de uma medição por disponibilidade: cobrados à parte, pelo custo × (1 + BDI do
 * contrato). A tabela da medição aberta inclui, altera e exclui; a da fechada só mostra o retrato.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { formatNumber, parseNumero } from '@/lib/format'
import { dataBR, hojeLocalISO } from '@/lib/format/local-date'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { fmtBRL } from '@/lib/money'
import type { MedicaoDispMaterial } from '@/types/conserva-medicao'
import { useSalvarMateriais } from '../hooks'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const TH = 'px-2 py-2 font-semibold'

export function MateriaisPeriodo({
  contratoId,
  periodo,
  materiais,
  bdi,
  editavel,
  motivo
}: {
  contratoId: string
  periodo: { de: string; ate: string }
  materiais: MedicaoDispMaterial[]
  /** 0 a 1 */
  bdi: number
  editavel: boolean
  motivo?: string
}): ReactNode {
  const salvar = useSalvarMateriais()
  const confirm = useConfirm()
  const [dialogo, setDialogo] = useState<{ material: MedicaoDispMaterial | null } | null>(null)
  const custo = materiais.reduce((s, m) => s + Number(m.custo_total ?? 0), 0)

  const excluir = async (m: MedicaoDispMaterial): Promise<void> => {
    if (
      !(await confirm({
        title: `Excluir o material ${m.descricao}?`,
        description: `${dataBR(m.data)} · ${fmtBRL(m.custo_total)} de custo. Sai da medição do período.`,
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await salvar.mutateAsync({ contrato_id: contratoId, itens: [{ id: m.id, remover: true }] })
      toast.success('Material excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  return (
    <div className="space-y-2 px-4 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          {materiais.length
            ? `${formatNumber(materiais.length, 0)} ${materiais.length === 1 ? 'material' : 'materiais'} · custo ${fmtBRL(custo)} · com o BDI de ${formatNumber(bdi * 100, 2)}%, ${fmtBRL(custo * (1 + bdi))}`
            : `Nenhum material no período. O custo entra com o BDI de ${formatNumber(bdi * 100, 2)}% do contrato.`}
        </p>
        <Button
          size="sm"
          variant="secondary"
          disabled={!editavel}
          title={motivo}
          onClick={() => setDialogo({ material: null })}
        >
          <Plus size={12} /> Novo material
        </Button>
      </div>
      {materiais.length ? (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full min-w-[820px] text-sm">
            <caption className="sr-only">Materiais fornecidos no período</caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className={TH}>
                  Data
                </th>
                <th scope="col" className={`${TH} min-w-[220px]`}>
                  Material
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Quantidade
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Custo unitário
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Custo
                </th>
                <th scope="col" className={TH}>
                  Nota fiscal
                </th>
                <th scope="col" className={TH}>
                  Fornecedor
                </th>
                <th scope="col" className="w-20 px-2 py-2">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {materiais.map((m) => (
                <tr key={m.id} className="border-b border-border last:border-b-0">
                  <td className="px-2 py-1.5 tabular">{dataBR(m.data)}</td>
                  <td className="px-2 py-1.5 text-text">{m.descricao}</td>
                  <td className="px-2 py-1.5 text-right tabular">
                    {formatNumber(Number(m.quantidade), 2)} {m.unidade ?? ''}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(m.custo_unitario)}</td>
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(m.custo_total)}</td>
                  <td className="px-2 py-1.5 text-text-muted">{m.documento ?? '—'}</td>
                  <td className="px-2 py-1.5 text-text-muted">{m.fornecedor ?? '—'}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right">
                    {editavel ? (
                      <>
                        <IconButton
                          size="sm"
                          variant="accent"
                          aria-label={`Editar o material ${m.descricao}`}
                          onClick={() => setDialogo({ material: m })}
                        >
                          <Pencil size={14} />
                        </IconButton>
                        <IconButton
                          size="sm"
                          variant="danger"
                          aria-label={`Excluir o material ${m.descricao}`}
                          onClick={() => void excluir(m)}
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {dialogo ? (
        <MaterialDialog
          contratoId={contratoId}
          periodo={periodo}
          material={dialogo.material}
          onClose={() => setDialogo(null)}
        />
      ) : null}
    </div>
  )
}

function MaterialDialog({
  contratoId,
  periodo,
  material,
  onClose
}: {
  contratoId: string
  periodo: { de: string; ate: string }
  material: MedicaoDispMaterial | null
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarMateriais()
  const hoje = hojeLocalISO()
  const [f, setF] = useState({
    data: material?.data ?? (hoje >= periodo.de && hoje <= periodo.ate ? hoje : periodo.ate),
    descricao: material?.descricao ?? '',
    unidade: material?.unidade ?? '',
    quantidade: numeroParaCampo(material?.quantidade ?? null, 4),
    custo: numeroParaCampo(material?.custo_unitario ?? null, 4),
    documento: material?.documento ?? '',
    fornecedor: material?.fornecedor ?? '',
    obs: material?.obs ?? ''
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const qtd = parseNumero(f.quantidade)
  const custo = parseNumero(f.custo)
  const erros: Record<string, string> = {}
  if (!f.data) erros.data = 'Informe a data.'
  else if (f.data < periodo.de || f.data > periodo.ate)
    erros.data = `A data fica no período da medição (${dataBR(periodo.de)} a ${dataBR(periodo.ate)}).`
  if (!f.descricao.trim()) erros.descricao = 'Informe o material.'
  if (!(qtd != null && qtd > 0)) erros.quantidade = 'Informe a quantidade (maior que zero).'
  if (custo == null || custo < 0) erros.custo = 'Informe o custo unitário.'
  const e = (k: string): string | null => (tentou ? (erros[k] ?? null) : null)

  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        contrato_id: contratoId,
        itens: [
          {
            ...(material ? { id: material.id } : {}),
            data: f.data,
            descricao: f.descricao.trim(),
            unidade: f.unidade.trim() || null,
            quantidade: qtd!,
            custo_unitario: custo!,
            documento: f.documento.trim() || null,
            fornecedor: f.fornecedor.trim() || null,
            obs: f.obs.trim() || null
          }
        ]
      },
      {
        onSuccess: () => {
          toast.success(material ? 'Material salvo.' : 'Material incluído.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o material. ${er.message}`)
      }
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>{material ? 'Editar material' : 'Novo material'}</DialogTitle>
          <DialogDescription>
            Material fornecido no período, cobrado fora do contrato pelo custo com o BDI do
            contrato.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo rotulo="Data" obrigatorio erro={e('data')}>
              <Input
                type="date"
                value={f.data}
                min={periodo.de}
                max={periodo.ate}
                onChange={(x) => setF({ ...f, data: x.target.value })}
              />
            </Campo>
            <Campo rotulo="Material" obrigatorio erro={e('descricao')} className="sm:col-span-2">
              <Input
                value={f.descricao}
                onChange={(x) => setF({ ...f, descricao: x.target.value })}
                maxLength={300}
                placeholder="Ex.: Herbicida glifosato"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Unidade">
              <Input
                value={f.unidade}
                onChange={(x) => setF({ ...f, unidade: x.target.value })}
                maxLength={20}
                placeholder="l, kg, un"
              />
            </Campo>
            <Campo rotulo="Quantidade" obrigatorio erro={e('quantidade')}>
              <Input
                mascara="decimal"
                casas={4}
                value={f.quantidade}
                onChange={(x) => setF({ ...f, quantidade: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
            <Campo rotulo="Custo unitário (R$)" obrigatorio erro={e('custo')}>
              <Input
                mascara="decimal"
                casas={4}
                value={f.custo}
                onChange={(x) => setF({ ...f, custo: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
            <Campo rotulo="Nota fiscal">
              <Input
                value={f.documento}
                onChange={(x) => setF({ ...f, documento: x.target.value })}
                maxLength={60}
              />
            </Campo>
            <Campo rotulo="Fornecedor" className="sm:col-span-2">
              <Input
                value={f.fornecedor}
                onChange={(x) => setF({ ...f, fornecedor: x.target.value })}
                maxLength={200}
              />
            </Campo>
          </div>
          <Campo rotulo="Observação">
            <Input
              value={f.obs}
              onChange={(x) => setF({ ...f, obs: x.target.value })}
              maxLength={500}
            />
          </Campo>
          {qtd != null && custo != null ? (
            <p className="text-sm text-text-muted" role="status">
              Custo: <span className="tabular text-text">{fmtBRL(qtd * custo)}</span>
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : material ? 'Salvar' : 'Incluir material'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
