/**
 * Trocar o serviço de uma tarefa do plano em edição. A tarefa fica com as datas, as dependências e os locais; as
 * quantidades que vêm dos locais são refeitas para o serviço novo (local sem quantidade do serviço novo fica com a
 * quantidade digitada, com aviso). Com a unidade diferente, a quantidade da tarefa é obrigatória.
 */
import { useId, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import { useItensSincronizaveis } from '@/features/planejamento/hooks/tarefas'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { traduzirErro, useTrocarServico } from '../hooks/edicao'
import type { TarefaEntrada } from '../motor/tipos'
import { fmtNum } from '../visoes/formato'
import { lerNumero } from './campos-util'

interface Props {
  planoId: string
  tarefa: TarefaEntrada
  aberto: boolean
  onFechar: () => void
}

const mesmaUnidade = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

export function TrocarServicoDialog({ planoId, tarefa, aberto, onFechar }: Props): ReactNode {
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()} size="lg">
      {aberto ? <Conteudo planoId={planoId} tarefa={tarefa} onFechar={onFechar} /> : null}
    </Dialog>
  )
}

function Conteudo({
  planoId,
  tarefa,
  onFechar
}: {
  planoId: string
  tarefa: TarefaEntrada
  onFechar: () => void
}): ReactNode {
  const obraId = useCurrentScope().obraId
  const itensQ = useItensSincronizaveis(planoId, obraId)
  const trocar = useTrocarServico()
  const [itemId, setItemId] = useState<string | null>(null)
  const [qtd, setQtd] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const idMotivo = useId()

  const itens = useMemo(() => itensQ.data ?? [], [itensQ.data])
  const atual = itens.find((i) => i.id === tarefa.item_orcamentario_id)
  const opcoes: OpcaoLista[] = useMemo(
    () =>
      itens
        .filter((i) => i.servico_id && !i.indireto_id && i.id !== tarefa.item_orcamentario_id)
        .map((i) => ({
          valor: i.id,
          rotulo: `${i.codigo} ${i.descricao}`,
          dica: `${i.unidade ?? 'sem unidade'} · saldo ${fmtNum(i.restante, 'auto')}`,
          busca: `${i.codigo} ${i.descricao}`
        })),
    [itens, tarefa.item_orcamentario_id]
  )
  const novo = itens.find((i) => i.id === itemId)
  const outraUnidade = !!novo && !mesmaUnidade(atual?.unidade, novo.unidade)
  const quantidade = qtd.trim() ? lerNumero(qtd) : null

  const motivo = !novo
    ? 'Escolha o serviço novo.'
    : outraUnidade && quantidade == null
      ? `O serviço novo usa outra unidade (${atual?.unidade || 'sem unidade'} → ${novo.unidade || 'sem unidade'}): informe a quantidade da tarefa.`
      : qtd.trim() && (quantidade == null || quantidade <= 0)
        ? 'A quantidade precisa ser maior que zero.'
        : quantidade != null && quantidade > novo.restante + 0.0001
          ? `Passa do saldo do serviço no orçamento (restam ${fmtNum(novo.restante, 'auto')} ${novo.unidade ?? ''}).`
          : null

  const executar = async (): Promise<void> => {
    if (motivo || !novo) return
    setErro(null)
    try {
      const r = await trocar.mutateAsync({
        planejamentoId: planoId,
        tarefaId: tarefa.id,
        itemId: novo.id,
        quantidade
      })
      toast.success(`Serviço trocado para ${novo.codigo} ${novo.descricao}.`)
      if (r.avisos?.length) toast.warning(r.avisos.join(' '), { duration: 6000 })
      onFechar()
    } catch (x) {
      setErro(traduzirErro(x instanceof Error ? x.message : String(x)))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Trocar serviço: {tarefa.nome}</DialogTitle>
        <DialogDescription>
          A tarefa fica com as datas, as dependências e os locais. As quantidades que vêm dos locais
          são refeitas para o serviço novo.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <DialogErrorBanner message={erro} />
        <p className="text-sm text-text-muted">
          Hoje:{' '}
          <span className="text-text">
            {atual ? `${atual.codigo} ${atual.descricao}` : 'sem serviço'}
          </span>{' '}
          · {fmtNum(tarefa.quantidade, 'auto')} {atual?.unidade ?? ''}
        </p>
        <Campo rotulo="Serviço novo" obrigatorio>
          <ListaPesquisavel
            rotulo="Serviço novo"
            placeholder={itensQ.isLoading ? 'Carregando os serviços…' : 'Código ou nome do serviço'}
            opcoes={opcoes}
            valor={itemId}
            aoEscolher={(o) => {
              setItemId(o.valor)
              setErro(null)
            }}
            aoLimpar={() => setItemId(null)}
          />
        </Campo>
        {novo ? (
          <p className="text-xs text-text-muted">
            No orçamento: {fmtNum(novo.quantidade_referencia, 'auto')} {novo.unidade ?? ''} · já
            programado neste plano {fmtNum(novo.alocado, 'auto')} · saldo{' '}
            <span className="font-medium text-text">
              {fmtNum(novo.restante, 'auto')} {novo.unidade ?? ''}
            </span>
          </p>
        ) : null}
        <Campo
          rotulo={`Quantidade da tarefa${novo?.unidade ? ` (${novo.unidade})` : ''}`}
          obrigatorio={outraUnidade}
          dica={
            outraUnidade
              ? 'A unidade muda: informe quanto do serviço novo a tarefa faz.'
              : 'Em branco, os locais refazem a quantidade pelo serviço novo. Preenchida, os locais ficam com a quantidade digitada, na proporção de hoje.'
          }
        >
          <Input
            mascara="decimal"
            casas={4}
            value={qtd}
            onChange={(ev) => setQtd(ev.target.value)}
            className="w-40 text-right tabular"
          />
        </Campo>
      </DialogBody>
      <DialogFooter>
        {motivo && novo ? (
          <p id={idMotivo} role="status" className="mr-auto text-xs font-medium text-danger">
            {motivo}
          </p>
        ) : null}
        <Button variant="ghost" onClick={onFechar} disabled={trocar.isPending}>
          Cancelar
        </Button>
        <Button
          onClick={() => void executar()}
          disabled={trocar.isPending || !!motivo}
          aria-describedby={motivo && novo ? idMotivo : undefined}
          title={motivo ?? undefined}
        >
          {trocar.isPending ? 'Trocando…' : 'Trocar serviço'}
        </Button>
      </DialogFooter>
    </>
  )
}
