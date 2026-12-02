/**
 * Preços do contrato (Cadastro da conserva): por contrato, o preço unitário de cada serviço com a vigência — incluir,
 * mudar o preço com uma vigência nova (o antigo continua valendo até a véspera), corrigir, desativar e excluir. O
 * banco recusa a mudança que mexe no valor de uma medição fechada, e a mensagem dele aparece no diálogo.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { CalendarPlus, Pencil, Plus, Power, Trash2 } from 'lucide-react'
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
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { dataBR } from '@/lib/format/local-date'
import { numeroParaCampo } from '@/lib/mascara/numero'
import type { ObraContrato } from '@/types/conserva'
import type { PrecoContrato } from '@/types/conserva-medicao'
import type { ServicoConserva } from '../../hooks'
import { usePrecosContrato, useSalvarPrecos } from '../hooks'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const preco = (v: number): string =>
  v.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  })

type Modo =
  | { tipo: 'novo' }
  | { tipo: 'editar'; preco: PrecoContrato }
  | { tipo: 'vigencia'; preco: PrecoContrato }

export function SecaoPrecosContrato({
  contratos,
  servicos,
  podeGravar
}: {
  contratos: ObraContrato[]
  servicos: ServicoConserva[]
  podeGravar: boolean
}): ReactNode {
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const contrato =
    contratos.find((c) => c.id === escolhido) ??
    contratos.find((c) => c.ativo) ??
    contratos[0] ??
    null
  const precos = usePrecosContrato(contrato?.id)
  const salvar = useSalvarPrecos()
  const confirm = useConfirm()
  const [modo, setModo] = useState<Modo | null>(null)
  const motivo = podeGravar
    ? undefined
    : 'Só quem edita o orçamento da obra muda os preços do contrato'
  const semPreco = useMemo(
    () =>
      servicos.filter(
        (s) => !(precos.data ?? []).some((p) => p.item_orcamentario_id === s.id && p.ativo)
      ),
    [servicos, precos.data]
  )

  const gravar = async (
    itens: Parameters<typeof salvar.mutateAsync>[0]['itens'],
    ok: string
  ): Promise<void> => {
    if (!contrato) return
    try {
      await salvar.mutateAsync({ contrato_id: contrato.id, itens })
      toast.success(ok)
    } catch (e) {
      toast.error(`Não foi possível mudar o preço. ${(e as Error).message}`)
    }
  }
  const alternar = (p: PrecoContrato): Promise<void> =>
    gravar([{ id: p.id, ativo: !p.ativo }], p.ativo ? 'Preço desativado.' : 'Preço ativado.')
  const remover = async (p: PrecoContrato): Promise<void> => {
    const ok = await confirm({
      title: `Excluir o preço de ${p.descricao}?`,
      description: `${preco(p.preco_unitario)} ${p.vigencia_inicio ? `desde ${dataBR(p.vigencia_inicio)}` : 'sem vigência'}. A medição aberta passa a usar o preço anterior (ou fica sem preço).`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (ok) await gravar([{ id: p.id, remover: true }], 'Preço excluído.')
  }

  return (
    <Secao
      titulo="Preços do contrato"
      nota="Preço unitário de cada serviço, com vigência; cada lançamento usa o preço vigente na sua data."
      semRecuo
      acoes={
        <>
          {contratos.length > 1 ? (
            <div className="w-52">
              <Select
                aria-label="Contrato dos preços"
                value={contrato?.id ?? ''}
                onChange={(e) => setEscolhido(e.target.value)}
                className="h-7"
              >
                {contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero}
                    {c.nome ? ` · ${c.nome}` : ''}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <Button
            size="sm"
            disabled={!podeGravar || !contrato}
            title={motivo ?? (!contrato ? 'Cadastre o contrato antes' : undefined)}
            onClick={() => setModo({ tipo: 'novo' })}
          >
            <Plus size={12} /> Novo preço
          </Button>
        </>
      }
    >
      {!contrato ? (
        <p className="px-4 pb-4 text-sm text-text-muted">
          Cadastre o contrato para lançar os preços.
        </p>
      ) : (
        <EstadoConsulta
          consulta={precos}
          oQue="os preços"
          vazio={(precos.data ?? []).length === 0}
          textoVazio={`O contrato ${contrato.numero} não tem preço. Sem preço, a medição mostra a quantidade sem o valor.`}
          className="px-4 pb-4"
        >
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label={`Preços do contrato ${contrato.numero}`}
          >
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className={CAB}>
                  <th className="px-4 py-2 font-semibold">Serviço</th>
                  <th className="px-2 py-2 font-semibold">Unid.</th>
                  <th className="px-2 py-2 text-right font-semibold">Preço unitário</th>
                  <th className="px-2 py-2 font-semibold">Vigência</th>
                  <th className="px-2 py-2 font-semibold">Situação</th>
                  <th className="w-32 px-2 py-2" aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {(precos.data ?? []).map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-1.5 text-text">
                      {p.codigo ? (
                        <span className="mr-2 tabular text-text-dim">{p.codigo}</span>
                      ) : null}
                      {p.descricao}
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">{p.unidade ?? '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular">{preco(p.preco_unitario)}</td>
                    <td className="px-2 py-1.5 tabular text-text-muted">
                      {p.vigencia_inicio ? `desde ${dataBR(p.vigencia_inicio)}` : 'desde sempre'}
                    </td>
                    <td className="px-2 py-1.5">
                      {p.ativo ? (
                        <Badge variant="success">Ativo</Badge>
                      ) : (
                        <Badge variant="warn">Inativo</Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {podeGravar ? (
                        <>
                          <IconButton
                            size="sm"
                            aria-label={`Novo preço de ${p.descricao} com outra vigência`}
                            onClick={() => setModo({ tipo: 'vigencia', preco: p })}
                          >
                            <CalendarPlus size={14} />
                          </IconButton>
                          <IconButton
                            size="sm"
                            variant="accent"
                            aria-label={`Corrigir o preço de ${p.descricao}`}
                            onClick={() => setModo({ tipo: 'editar', preco: p })}
                          >
                            <Pencil size={14} />
                          </IconButton>
                          <IconButton
                            size="sm"
                            aria-label={`${p.ativo ? 'Desativar' : 'Ativar'} o preço de ${p.descricao}`}
                            disabled={salvar.isPending}
                            onClick={() => void alternar(p)}
                          >
                            <Power size={14} />
                          </IconButton>
                          <IconButton
                            size="sm"
                            variant="danger"
                            aria-label={`Excluir o preço de ${p.descricao}`}
                            disabled={salvar.isPending}
                            onClick={() => void remover(p)}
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
          {semPreco.length ? (
            <p className="px-4 py-2 text-sm text-warn">
              Sem preço ativo:{' '}
              {semPreco
                .slice(0, 6)
                .map((s) => s.descricao)
                .join(', ')}
              {semPreco.length > 6 ? ` e mais ${semPreco.length - 6}` : ''}.
            </p>
          ) : null}
        </EstadoConsulta>
      )}
      {modo && contrato ? (
        <PrecoDialog
          contrato={contrato}
          servicos={servicos}
          modo={modo}
          existentes={precos.data ?? []}
          onClose={() => setModo(null)}
        />
      ) : null}
    </Secao>
  )
}

function PrecoDialog({
  contrato,
  servicos,
  modo,
  existentes,
  onClose
}: {
  contrato: ObraContrato
  servicos: ServicoConserva[]
  modo: Modo
  existentes: PrecoContrato[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarPrecos()
  const base = modo.tipo === 'novo' ? null : modo.preco
  const [servico, setServico] = useState(base?.item_orcamentario_id ?? '')
  const [valor, setValor] = useState(
    modo.tipo === 'editar' ? numeroParaCampo(base!.preco_unitario, 4) : ''
  )
  const [vigencia, setVigencia] = useState(
    modo.tipo === 'editar' ? (base!.vigencia_inicio ?? '') : ''
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const n = Number(valor.replace(/\./g, '').replace(',', '.'))
  const erros: { servico?: string; valor?: string; vigencia?: string } = {}
  if (!servico) erros.servico = 'Escolha o serviço.'
  if (!valor.trim() || !Number.isFinite(n) || n <= 0)
    erros.valor = 'Informe o preço, maior que zero.'
  if (modo.tipo === 'vigencia' && !vigencia)
    erros.vigencia = 'Informe a partir de quando o preço novo vale.'
  const repetido = existentes.find(
    (p) =>
      p.item_orcamentario_id === servico &&
      (p.vigencia_inicio ?? '') === vigencia &&
      p.id !== (modo.tipo === 'editar' ? base!.id : '')
  )
  if (!erros.vigencia && repetido)
    erros.vigencia = `Esse serviço já tem preço ${vigencia ? `com vigência a partir de ${dataBR(vigencia)}` : 'sem vigência'}: corrija aquele.`
  const titulo =
    modo.tipo === 'novo'
      ? 'Novo preço'
      : modo.tipo === 'vigencia'
        ? 'Preço com nova vigência'
        : 'Corrigir o preço'
  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        contrato_id: contrato.id,
        itens: [
          modo.tipo === 'editar'
            ? { id: base!.id, preco_unitario: valor, vigencia_inicio: vigencia || null }
            : {
                item_orcamentario_id: servico,
                preco_unitario: valor,
                vigencia_inicio: vigencia || null
              }
        ]
      },
      {
        onSuccess: () => {
          toast.success('Preço salvo.')
          onClose()
        },
        onError: (er) => setErro(er.message)
      }
    )
  }
  const f = (k: keyof typeof erros): string | null => (tentou ? (erros[k] ?? null) : null)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {titulo} · contrato {contrato.numero}
          </DialogTitle>
          <DialogDescription>
            {modo.tipo === 'vigencia'
              ? `O preço atual (${preco(base!.preco_unitario)}) continua valendo para os lançamentos antes da nova vigência.`
              : modo.tipo === 'editar'
                ? 'Corrige este preço (o valor e a vigência). Para mudar o preço a partir de uma data, use a nova vigência.'
                : 'Sem vigência, o preço vale desde sempre.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro ? `Não foi possível salvar o preço. ${erro}` : null} />
          <Campo rotulo="Serviço" obrigatorio erro={f('servico')}>
            <Select
              value={servico}
              disabled={modo.tipo !== 'novo'}
              onChange={(x) => setServico(x.target.value)}
              title={modo.tipo !== 'novo' ? 'O preço não muda de serviço: crie outro' : undefined}
              data-foco-inicial={modo.tipo === 'novo' ? '' : undefined}
            >
              <option value="">Escolha…</option>
              {servicos.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.descricao}
                  {s.unidade ? ` (${s.unidade})` : ''}
                </option>
              ))}
            </Select>
          </Campo>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo={`Preço unitário (R$${servicos.find((s) => s.id === servico)?.unidade ? ` por ${servicos.find((s) => s.id === servico)!.unidade}` : ''})`}
              obrigatorio
              erro={f('valor')}
            >
              <Input
                mascara="decimal"
                casas={4}
                value={valor}
                onChange={(x) => setValor(x.target.value)}
                className="text-right tabular"
                data-foco-inicial={modo.tipo === 'novo' ? undefined : ''}
              />
            </Campo>
            <Campo
              rotulo="Vigência a partir de"
              obrigatorio={modo.tipo === 'vigencia'}
              erro={f('vigencia')}
              dica={modo.tipo === 'vigencia' ? undefined : 'Vazio: desde sempre.'}
            >
              <Input type="date" value={vigencia} onChange={(x) => setVigencia(x.target.value)} />
            </Campo>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
