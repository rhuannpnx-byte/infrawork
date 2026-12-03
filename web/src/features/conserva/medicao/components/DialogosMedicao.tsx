/**
 * Diálogos da medição: criar ou mudar o período (com a prévia do valor) e a lista do que a leitura do sistema externo
 * mudou depois do fechamento.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { fmtBRL } from '@/lib/money'
import { formatNumber, parseNumero } from '@/lib/format'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { dataBR } from '@/lib/format/local-date'
import { contar, rotuloMedicaoAlteracao } from '@/lib/rotulos'
import type { MedicaoDisponibilidade, MedicaoItem, VwObraMedicao } from '@/types/conserva-medicao'
import { useMedicaoCalculada, useSalvarMedicao } from '../hooks'

/** Criar a medição (sem `medicao`) ou mudar o período e a observação da aberta. */
export function MedicaoDialog({
  obraId,
  contrato,
  medicao,
  sugerido,
  disponibilidade = false,
  onClose,
  aoSalvar
}: {
  obraId: string
  contrato: { id: string; numero: string }
  medicao: VwObraMedicao | null
  sugerido: { de: string; ate: string }
  /** contrato medido por disponibilidade: pede os dias úteis e mostra a prévia do contrato e do extra */
  disponibilidade?: boolean
  onClose: () => void
  aoSalvar: (id: string) => void
}): ReactNode {
  const salvar = useSalvarMedicao()
  const [de, setDe] = useState(medicao?.periodo_inicio ?? sugerido.de)
  const [ate, setAte] = useState(medicao?.periodo_fim ?? sugerido.ate)
  const [obs, setObs] = useState(medicao?.obs ?? '')
  const [du, setDu] = useState(numeroParaCampo(medicao?.dias_uteis ?? null, 2))
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erros: { de?: string; ate?: string; du?: string } = {}
  if (!de) erros.de = 'Informe o início do período.'
  if (!ate) erros.ate = 'Informe o fim do período.'
  else if (de && ate < de) erros.ate = 'O fim não pode ser antes do início.'
  const duNum = du.trim() ? parseNumero(du) : null
  if (disponibilidade && du.trim() && !(duNum != null && duNum > 0))
    erros.du = 'Os dias úteis precisam ser maiores que zero (ou vazio, pelo calendário).'
  const valido = !erros.de && !erros.ate
  const previa = useMedicaoCalculada(obraId, contrato.id, valido ? { de, ate } : null)

  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (!valido || erros.du) return
    const diasUteis = disponibilidade ? { dias_uteis: duNum } : {}
    salvar.mutate(
      {
        obra_id: obraId,
        dados: medicao
          ? {
              id: medicao.id,
              periodo_inicio: de,
              periodo_fim: ate,
              obs: obs.trim() || null,
              ...diasUteis
            }
          : {
              contrato_id: contrato.id,
              periodo_inicio: de,
              periodo_fim: ate,
              obs: obs.trim() || null,
              ...diasUteis
            }
      },
      {
        onSuccess: (id) => {
          toast.success(medicao ? 'Medição salva.' : 'Medição criada.')
          aoSalvar(id)
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar a medição. ${er.message}`)
      }
    )
  }
  const cruzadas = (previa.data?.medicoes ?? []).filter((m) => m.id !== medicao?.id)
  const disp =
    (previa.data as unknown as { forma?: string } | undefined)?.forma === 'disponibilidade'
      ? (previa.data as unknown as MedicaoDisponibilidade)
      : null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {medicao ? `Medição nº ${medicao.numero}` : 'Nova medição'} · contrato {contrato.numero}
          </DialogTitle>
          <DialogDescription>
            O período da medição. O número é o seguinte do contrato; o período não cruza o de outra
            medição.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="De" obrigatorio erro={tentou ? erros.de : null}>
              <Input
                type="date"
                value={de}
                onChange={(x) => setDe(x.target.value)}
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Até" obrigatorio erro={tentou ? erros.ate : null}>
              <Input type="date" value={ate} onChange={(x) => setAte(x.target.value)} />
            </Campo>
          </div>
          {disponibilidade ? (
            <Campo
              rotulo="Dias úteis do período"
              erro={tentou ? erros.du : null}
              dica={
                disp
                  ? `Vazio: os do calendário da obra (${formatNumber(disp.dias_uteis_calendario, 0)}). Informe só quando o boletim do cliente usar outra contagem.`
                  : 'Vazio: os do calendário da obra. Informe só quando o boletim do cliente usar outra contagem.'
              }
              className="sm:w-1/2"
            >
              <Input
                mascara="decimal"
                casas={2}
                value={du}
                onChange={(x) => setDu(x.target.value)}
                className="text-right tabular"
              />
            </Campo>
          ) : null}
          <Campo rotulo="Observação">
            <textarea
              value={obs}
              onChange={(x) => setObs(x.target.value)}
              maxLength={2000}
              rows={2}
              className="w-full rounded border border-border-strong bg-bg-panel px-2.5 py-1.5 text-sm text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </Campo>
          <div
            role="status"
            className="rounded border border-border bg-bg-elevated px-3 py-2 text-sm"
          >
            {!valido ? (
              <span className="text-text-muted">Informe o período para ver a prévia.</span>
            ) : previa.isLoading ? (
              <span className="text-text-muted">Calculando a prévia…</span>
            ) : previa.error ? (
              <span className="text-danger">{(previa.error as Error).message}</span>
            ) : disp ? (
              <span className="space-y-0.5">
                <span className="block text-text">
                  Prévia: <strong className="tabular">{fmtBRL(disp.totais.valor_periodo)}</strong>{' '}
                  do contrato e{' '}
                  <strong className="tabular">{fmtBRL(disp.totais.extra_periodo)}</strong> fora
                  dele, com a presença já lançada e {formatNumber(disp.dias_uteis_calendario, 0)}{' '}
                  dias úteis pelo calendário
                </span>
                {cruzadas.length ? (
                  <span className="block text-danger">
                    O período cruza{' '}
                    {cruzadas
                      .map(
                        (m) =>
                          `a medição nº ${m.numero} (${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)})`
                      )
                      .join(', ')}
                    .
                  </span>
                ) : null}
              </span>
            ) : previa.data ? (
              <span className="space-y-0.5">
                <span className="block text-text">
                  Prévia:{' '}
                  <strong className="tabular">{fmtBRL(previa.data.totais.valor_periodo)}</strong> em{' '}
                  {contar(previa.data.totais.lancamentos_periodo, 'lançamento', 'lançamentos')}
                </span>
                {previa.data.totais.itens_sem_preco ? (
                  <span className="block text-warn">
                    {contar(
                      previa.data.totais.itens_sem_preco,
                      'serviço sem preço',
                      'serviços sem preço'
                    )}{' '}
                    no período: a quantidade entra, o valor não.
                  </span>
                ) : null}
                {cruzadas.length ? (
                  <span className="block text-danger">
                    O período cruza{' '}
                    {cruzadas
                      .map(
                        (m) =>
                          `a medição nº ${m.numero} (${dataBR(m.periodo_inicio)} a ${dataBR(m.periodo_fim)})`
                      )
                      .join(', ')}
                    .
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : medicao ? 'Salvar' : 'Criar medição'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

/** O que a leitura do sistema externo mudou nos lançamentos do período depois do fechamento. */
export function AlteracoesDialog({
  medicao,
  itens,
  onClose
}: {
  medicao: VwObraMedicao
  itens: MedicaoItem[]
  onClose: () => void
}): ReactNode {
  const nome = (id: string | null): string =>
    itens.find((i) => i.item_orcamentario_id === id)?.descricao ?? '—'
  const unidade = (id: string | null): string =>
    itens.find((i) => i.item_orcamentario_id === id)?.unidade ?? ''
  const q = (v: number | null): string => (v == null ? '—' : formatNumber(Number(v), 4))
  const lista = [...(medicao.alteracoes ?? [])].reverse()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl">
      <DialogHeader>
        <DialogTitle>Alterações depois do fechamento</DialogTitle>
        <DialogDescription>
          Medição nº {medicao.numero}: o que a leitura automática do sistema externo mudou nos
          lançamentos do período depois de {dataBR(medicao.fechada_em)}. O boletim continua o do
          fechamento; para recalcular, reabra e feche de novo.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Alterações">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                <th className="px-2 py-1.5 font-semibold">Quando</th>
                <th className="px-2 py-1.5 font-semibold">O quê</th>
                <th className="px-2 py-1.5 font-semibold">Lançamento de</th>
                <th className="px-2 py-1.5 font-semibold">Serviço</th>
                <th className="px-2 py-1.5 text-right font-semibold">Quantidade</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((a, i) => (
                <tr
                  key={`${a.lancamento_id}-${i}`}
                  className="border-b border-border last:border-b-0"
                >
                  <td className="px-2 py-1.5 tabular text-text-muted">
                    {new Date(a.em).toLocaleString('pt-BR', {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })}
                  </td>
                  <td className="px-2 py-1.5 text-text">{rotuloMedicaoAlteracao(a.op)}</td>
                  <td className="px-2 py-1.5 tabular">{dataBR(a.data)}</td>
                  <td className="px-2 py-1.5 text-text">{nome(a.item_orcamentario_id)}</td>
                  <td className="px-2 py-1.5 text-right tabular">
                    {a.op === 'alterado'
                      ? `${q(a.quantidade_antes)} → ${q(a.quantidade_depois)}`
                      : a.op === 'excluido'
                        ? q(a.quantidade_antes)
                        : q(a.quantidade_depois)}{' '}
                    {unidade(a.item_orcamentario_id)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {medicao.alteracoes_qtd >= 100 ? (
          <p className="mt-2 text-xs text-text-muted">A lista guarda as 100 últimas alterações.</p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}
