/**
 * O tempo de uma tarefa: quando começou e terminou, as pausas, o tempo efetivo e a produção. Quem gere o
 * acompanhamento acerta os horários (a equipe que esqueceu de pausar ou de finalizar) e exclui o tempo de uma tarefa
 * iniciada por engano. Depois do ajuste, o app não muda mais os horários da tarefa.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { fmtQtd } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import {
  ROTULO_SITUACAO,
  ajusteMudou,
  diaBR,
  duracao,
  efetivoS,
  formDoAjuste,
  horaLocal,
  novaPausa,
  paradoS,
  produtividade,
  produtividadeTexto,
  situacao,
  validarAjuste,
  type ExecucaoDoPeriodo,
  type FormAjuste,
  type PausaForm
} from '../calculo'
import { useAjustarExecucao, useExcluirExecucao } from '../hooks'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function ExecucaoDialog({
  execucao: e,
  podeAjustar,
  aoFechar
}: {
  execucao: ExecucaoDoPeriodo
  podeAjustar: boolean
  aoFechar: () => void
}): ReactNode {
  const inicial = useMemo(
    () => formDoAjuste(e),
    // a partida é a do momento em que o diálogo abriu
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  const [form, setForm] = useState<FormAjuste>(inicial)
  const [erros, setErros] = useState<Record<string, string>>({})
  const ajustar = useAjustarExecucao()
  const excluir = useExcluirExecucao()
  const confirmar = useConfirm()
  const ocupado = ajustar.isPending || excluir.isPending
  const sujo = podeAjustar && ajusteMudou(form, inicial)
  const efetivo = efetivoS(e)
  const prod = produtividade(e.quantidade, efetivo)
  const unidade = e.servico_unidade ?? ''

  const mudarPausa = (chave: string, m: Partial<PausaForm>): void =>
    setForm((f) => ({
      ...f,
      pausas: f.pausas.map((p) => (p.chave === chave ? { ...p, ...m } : p))
    }))

  const gravar = async (): Promise<void> => {
    const achados = validarAjuste(form)
    setErros(achados)
    if (Object.keys(achados).length) return
    try {
      await ajustar.mutateAsync({ id: e.id, form })
      toast.success('Horários ajustados.')
      aoFechar()
    } catch (err) {
      toast.error(`Não foi possível salvar. ${(err as Error).message}`)
    }
  }

  const apagar = async (): Promise<void> => {
    const ok = await confirmar({
      title: 'Excluir o tempo desta tarefa?',
      description: `O tempo de ${e.equipe_nome ?? 'a equipe'} em ${diaBR(e.data)} sai do relatório. A produção e as fotos lançadas continuam.`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await excluir.mutateAsync(e.id)
      toast.success('Tempo da tarefa excluído.')
      aoFechar()
    } catch (err) {
      toast.error(`Não foi possível excluir. ${(err as Error).message}`)
    }
  }

  const dados: [string, string | null][] = [
    ['Equipe', [e.equipe_nome, e.equipamento_nome].filter(Boolean).join(' · ') || null],
    ['Tipo de equipe', e.tipo_nome],
    ['Encarregado', e.encarregado_nome],
    ['Serviço', e.servico_nome],
    ['Onde começou', e.local_texto],
    ['Iniciada por', e.iniciada_por_nome],
    [
      'Ajustada',
      e.ajustada_em
        ? `${horaLocal(e.ajustada_em, true)}${e.ajustada_por_nome ? ` por ${e.ajustada_por_nome}` : ''}`
        : null
    ]
  ]

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !ocupado && aoFechar()}
      size="lg"
      sujo={sujo}
      rotuloSujo="os horários"
      disableDismiss={ocupado}
      className="flex max-h-[90vh] flex-col"
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>
          {e.tarefa} · {e.equipe_nome ?? 'Equipe'}
        </DialogTitle>
        <DialogDescription>
          {[diaBR(e.data), ROTULO_SITUACAO[situacao(e)], `tempo efetivo ${duracao(efetivo)}`].join(
            ' · '
          )}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {dados
            .filter(([, v]) => !!v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-text-muted">{k}</dt>
                <dd className="min-w-0 text-text">{v}</dd>
              </div>
            ))}
          <div className="contents">
            <dt className="text-text-muted">Tempo</dt>
            <dd className="tabular-nums text-text">
              {duracao(efetivo)} efetivo · {duracao(paradoS(e))} parado ·{' '}
              {contar(e.n_pausas, 'pausa', 'pausas')}
            </dd>
          </div>
          <div className="contents">
            <dt className="text-text-muted">Produção</dt>
            <dd className="tabular-nums text-text">
              {e.quantidade != null
                ? `${fmtQtd(e.quantidade)} ${unidade} em ${contar(e.lancamentos, 'lançamento', 'lançamentos')}`.trim()
                : 'Nenhum lançamento ligado a esta tarefa'}
              {prod != null ? ` · ${produtividadeTexto(prod, unidade || null)}` : ''}
            </dd>
          </div>
        </dl>

        <section aria-label="Horários" className="space-y-3 border-t border-border pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Início" obrigatorio erro={erros.inicio}>
              <Input
                type="datetime-local"
                value={form.inicio}
                disabled={!podeAjustar || ocupado}
                onChange={(ev) => setForm((f) => ({ ...f, inicio: ev.target.value }))}
              />
            </Campo>
            <Campo
              rotulo="Fim"
              erro={erros.fim}
              dica={form.fim ? undefined : 'Em branco: a tarefa continua em andamento.'}
            >
              <Input
                type="datetime-local"
                value={form.fim}
                disabled={!podeAjustar || ocupado}
                onChange={(ev) => setForm((f) => ({ ...f, fim: ev.target.value }))}
              />
            </Campo>
          </div>

          <div className="space-y-1.5">
            <table className="w-full text-sm" data-sem-ajuste>
              <caption className="pb-1 text-left text-sm font-semibold text-text">Pausas</caption>
              <thead className="border-b border-border">
                <tr>
                  <th scope="col" className={`${CAB} py-1 text-left`}>
                    Parou
                  </th>
                  <th scope="col" className={`${CAB} py-1 pl-2 text-left`}>
                    Voltou
                  </th>
                  <th scope="col" className="w-9">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {form.pausas.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-2 text-text-muted">
                      Nenhuma pausa registrada.
                    </td>
                  </tr>
                ) : (
                  form.pausas.map((p, i) => {
                    const erro = erros[`pausa:${p.chave}`]
                    const idErro = `erro-pausa-${p.chave}`
                    return (
                      <tr key={p.chave} className="align-top">
                        <td className="py-1 pr-1">
                          <Input
                            type="datetime-local"
                            aria-label={`Pausa ${i + 1}: parou em`}
                            aria-invalid={erro ? true : undefined}
                            aria-describedby={erro ? idErro : undefined}
                            value={p.de}
                            disabled={!podeAjustar || ocupado}
                            onChange={(ev) => mudarPausa(p.chave, { de: ev.target.value })}
                          />
                          {erro ? (
                            <p id={idErro} role="alert" className="mt-1 text-xs text-danger">
                              {erro}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-1 pl-1">
                          <Input
                            type="datetime-local"
                            aria-label={`Pausa ${i + 1}: voltou em`}
                            value={p.ate}
                            disabled={!podeAjustar || ocupado}
                            onChange={(ev) => mudarPausa(p.chave, { ate: ev.target.value })}
                          />
                        </td>
                        <td className="py-1 pl-1">
                          {podeAjustar ? (
                            <IconButton
                              aria-label={`Tirar a pausa ${i + 1}`}
                              disabled={ocupado}
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  pausas: f.pausas.filter((x) => x.chave !== p.chave)
                                }))
                              }
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
            {podeAjustar ? (
              <Button
                variant="outline"
                size="sm"
                disabled={ocupado}
                onClick={() => setForm((f) => ({ ...f, pausas: [...f.pausas, novaPausa()] }))}
              >
                <Plus size={12} /> Incluir pausa
              </Button>
            ) : (
              <p className="text-xs text-text-muted">
                Só quem gere o acompanhamento da obra ajusta os horários.
              </p>
            )}
          </div>
        </section>
      </DialogBody>
      <DialogFooter className="shrink-0">
        {podeAjustar ? (
          <Button
            variant="danger"
            className="mr-auto"
            disabled={ocupado}
            onClick={() => void apagar()}
          >
            <Trash2 size={14} /> Excluir o tempo
          </Button>
        ) : null}
        <Button variant="outline" disabled={ocupado} onClick={aoFechar}>
          {podeAjustar ? 'Cancelar' : 'Fechar'}
        </Button>
        {podeAjustar ? (
          <Button
            disabled={ocupado || !sujo}
            title={!sujo ? 'Nenhum horário foi alterado' : undefined}
            onClick={() => void gravar()}
          >
            {ajustar.isPending ? 'Salvando…' : 'Salvar horários'}
          </Button>
        ) : null}
      </DialogFooter>
    </Dialog>
  )
}
