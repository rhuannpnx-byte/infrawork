/**
 * Tipos de demanda do cliente na obra (seção do cadastro da conserva): o nome curto ("TRO"), a descrição, o prazo
 * padrão em horas (contado da chegada), a ordem e se está ativo. Tipo com demandas não se exclui: desativa.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { parseNumero } from '@/lib/format'
import { useSalvarTiposDemanda, useTiposDemanda, type TipoDemandaComUso } from '../hooks'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function SecaoTiposDemanda({ obraId, ro }: { obraId: string; ro: boolean }): ReactNode {
  const tipos = useTiposDemanda(obraId)
  const salvar = useSalvarTiposDemanda()
  const confirm = useConfirm()
  const [dialogo, setDialogo] = useState<{ tipo: TipoDemandaComUso | null } | null>(null)
  const motivoRo = ro ? 'Só quem planeja a obra altera a parametrização' : undefined
  const lista = tipos.data ?? []

  const excluir = async (t: TipoDemandaComUso): Promise<void> => {
    if (
      !(await confirm({
        title: `Excluir o tipo ${t.nome}?`,
        description: 'O tipo sai do cadastro. Sem volta.',
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await salvar.mutateAsync({ obra_id: obraId, tipos: [{ id: t.id, remover: true }] })
      toast.success('Tipo de demanda excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  return (
    <Secao
      titulo="Tipos de demanda"
      nota="Os pedidos com prazo do cliente (termo de ocorrência, levantamento, pedido do centro de operação)."
      semRecuo
      acoes={
        <>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigateActiveTab('/acompanhamento/conserva/demandas')}
          >
            Demandas <ArrowRight size={12} />
          </Button>
          <Button
            size="sm"
            disabled={ro}
            title={motivoRo}
            onClick={() => setDialogo({ tipo: null })}
          >
            <Plus size={12} /> Novo tipo de demanda
          </Button>
        </>
      }
    >
      <EstadoConsulta
        consulta={tipos}
        oQue="os tipos de demanda"
        vazio={lista.length === 0}
        textoVazio="Nenhum tipo ainda. Cadastre o nome curto que o cliente usa (ex.: TRO) e o prazo em horas."
        className="px-4 pb-4"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className={CAB}>
                <th className="w-16 px-4 py-2 text-right font-semibold">Ordem</th>
                <th className="px-2 py-2 font-semibold">Nome</th>
                <th className="px-2 py-2 font-semibold">Descrição</th>
                <th className="px-2 py-2 text-right font-semibold">Prazo padrão</th>
                <th className="px-2 py-2 text-right font-semibold">Demandas</th>
                <th className="w-24 px-2 py-2" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {lista.map((t) => (
                <tr key={t.id} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-1.5 text-right tabular text-text-muted">{t.ordem}</td>
                  <td className="px-2 py-1.5 font-medium text-text">
                    {t.nome} {!t.ativo ? <Badge variant="warn">Inativo</Badge> : null}
                  </td>
                  <td className="px-2 py-1.5 text-text-muted">{t.descricao ?? '—'}</td>
                  <td className="px-2 py-1.5 text-right tabular text-text">
                    {t.prazo_horas ? `${t.prazo_horas.toLocaleString('pt-BR')} h` : 'Sem prazo'}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular text-text-muted">{t.demandas}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    {!ro ? (
                      <>
                        <IconButton
                          size="sm"
                          variant="accent"
                          aria-label={`Editar o tipo ${t.nome}`}
                          onClick={() => setDialogo({ tipo: t })}
                        >
                          <Pencil size={14} />
                        </IconButton>
                        <IconButton
                          size="sm"
                          variant="danger"
                          aria-label={`Excluir o tipo ${t.nome}`}
                          disabled={t.demandas > 0}
                          title={
                            t.demandas > 0
                              ? 'O tipo tem demandas: desative-o em vez de excluir'
                              : undefined
                          }
                          onClick={() => void excluir(t)}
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
      </EstadoConsulta>
      {dialogo ? (
        <TipoDemandaDialog
          obraId={obraId}
          tipo={dialogo.tipo}
          proximaOrdem={Math.max(0, ...lista.map((t) => t.ordem)) + 1}
          onClose={() => setDialogo(null)}
        />
      ) : null}
    </Secao>
  )
}

export function TipoDemandaDialog({
  obraId,
  tipo,
  proximaOrdem,
  onClose
}: {
  obraId: string
  tipo: TipoDemandaComUso | null
  proximaOrdem: number
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarTiposDemanda()
  const [f, setF] = useState({
    nome: tipo?.nome ?? '',
    descricao: tipo?.descricao ?? '',
    prazo: numeroParaCampo(tipo?.prazo_horas ?? (tipo ? null : 24), 0),
    ordem: numeroParaCampo(tipo?.ordem ?? proximaOrdem, 0),
    ativo: tipo?.ativo ?? true
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const prazo = f.prazo.trim() ? parseNumero(f.prazo) : null
  const erros: Record<string, string> = {}
  if (!f.nome.trim()) erros.nome = 'Informe o nome curto (ex.: TRO).'
  else if (f.nome.trim().length > 30) erros.nome = 'Até 30 caracteres.'
  if (f.prazo.trim() && (prazo == null || !Number.isInteger(prazo) || prazo < 1 || prazo > 8760))
    erros.prazo = 'Horas inteiras, de 1 a 8.760.'
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)
  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        obra_id: obraId,
        tipos: [
          {
            ...(tipo ? { id: tipo.id } : {}),
            nome: f.nome.trim(),
            descricao: f.descricao.trim() || null,
            prazo_horas: prazo,
            ordem: parseNumero(f.ordem) ?? 0,
            ativo: f.ativo
          }
        ]
      },
      {
        onSuccess: () => {
          toast.success(tipo ? 'Tipo de demanda salvo.' : 'Tipo de demanda criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o tipo. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {tipo ? `Tipo de demanda ${tipo.nome}` : 'Novo tipo de demanda'}
          </DialogTitle>
          <DialogDescription>
            O prazo padrão conta da chegada da demanda; o prazo da demanda ou do item, quando
            informado, vale antes.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          {!tipo ? (
            <p className="text-sm text-text-muted">
              Um nome que já existe nesta obra (sem diferença de maiúsculas) altera o tipo
              existente.
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_8rem_6rem]">
            <Campo rotulo="Nome curto" obrigatorio erro={e('nome')}>
              <Input
                value={f.nome}
                maxLength={30}
                onChange={(x) => setF({ ...f, nome: x.target.value })}
                placeholder="Ex.: TRO"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Prazo (horas)" erro={e('prazo')} dica="Vazio: sem prazo padrão.">
              <Input
                mascara="inteiro"
                value={f.prazo}
                onChange={(x) => setF({ ...f, prazo: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
            <Campo rotulo="Ordem">
              <Input
                mascara="inteiro"
                value={f.ordem}
                onChange={(x) => setF({ ...f, ordem: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
          </div>
          <Campo rotulo="Descrição">
            <Input
              value={f.descricao}
              onChange={(x) => setF({ ...f, descricao: x.target.value })}
              placeholder="Ex.: termo de registro de ocorrência do fiscal"
            />
          </Campo>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={f.ativo}
              onChange={(x) => setF({ ...f, ativo: x.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Tipo ativo (recebe demandas novas)
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar o tipo'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
