/**
 * O executado do item na tela: a célula da coluna de execução (barra e "x de y km" ou "n lançamentos"), a tabela dos
 * lançamentos que caíram no item e o painel lateral com eles e o atalho para Lançamentos da conserva.
 */
import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraAvanco } from '@/components/ui/indicador'
import { Sheet, SheetBody, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { LancamentoConserva } from '@/features/conserva/hooks'
import { dataBR } from '@/lib/format/local-date'
import { formatNumber } from '@/lib/format'
import { contar, rotuloLado } from '@/lib/rotulos'
import { kmDaPosicao } from '@/lib/xlsx/conserva/layouts'
import { cn } from '@/lib/utils'
import type { ProgramacaoItemExecucao } from '@/types/programacao'
import { execucaoDoItem, lancamentosDoItem } from '../execucao'
import type { LocalCad } from '../itens'
import { textoDosDias } from '../semana'

const KM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 })
export const kmTexto = (v: number | null | undefined): string => (v == null ? '' : KM.format(v))

/** "393,6 → 385" (na ordem do trabalho), "187,9" (ponto) ou "Área". */
export function faixaDoItem(
  i: Pick<ProgramacaoItemExecucao, 'km_inicial' | 'km_final' | 'trecho_tipo'>
): string {
  if (i.trecho_tipo === 'area' || i.km_inicial == null) return 'Área'
  return i.km_final == null
    ? kmTexto(i.km_inicial)
    : `${kmTexto(i.km_inicial)} → ${kmTexto(i.km_final)}`
}

/** "TP 01 · BR-060 km 393,6 → 385 · Sul / Norte". */
export function descricaoDoItem(i: ProgramacaoItemExecucao): string {
  const faixa = faixaDoItem(i)
  return [
    i.executor_nome ?? 'Frente toda',
    `${i.trecho_nome}${faixa === 'Área' ? '' : ` km ${faixa}`}`,
    i.lados_texto
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A célula de execução: barra e "x de y km" (extensão) ou "n lançamentos" (contagem). */
export function CelulaExecucao({
  item,
  futura,
  aoAbrir
}: {
  item: ProgramacaoItemExecucao
  /** a semana ainda não começou */
  futura: string | null
  aoAbrir?: () => void
}): ReactNode {
  if (futura) return <span className="text-xs text-text-muted">Começa em {futura}</span>
  const e = execucaoDoItem(item)
  const conteudo = (
    <span className="flex min-w-[9rem] flex-col gap-1">
      {e.fracao != null ? (
        <BarraAvanco valor={e.fracao} tom={e.tom === 'success' ? 'success' : 'accent'} />
      ) : null}
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className={cn('tabular', e.tom === 'warn' ? 'text-text-muted' : 'text-text')}>
          {e.texto}
        </span>
        {e.percentual ? (
          <span
            className={cn(
              'tabular font-semibold',
              e.tom === 'success' ? 'text-success' : 'text-text'
            )}
          >
            {e.percentual}
          </span>
        ) : null}
      </span>
    </span>
  )
  if (!aoAbrir) return conteudo
  return (
    <button
      type="button"
      onClick={aoAbrir}
      aria-label={`Ver os lançamentos de ${descricaoDoItem(item)}: ${e.texto}${e.percentual ? `, ${e.percentual}` : ''}`}
      className="rounded px-1 py-0.5 text-left hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {conteudo}
    </button>
  )
}

/** "/acompanhamento/conserva?frente=…&mes=AAAA-MM": Lançamentos da conserva na frente e no mês. */
export const rotaLancamentos = (frenteId: string, data: string): string =>
  `/acompanhamento/conserva?frente=${encodeURIComponent(frenteId)}&mes=${data.slice(0, 7)}`

/** A tabela dos lançamentos que caíram no item. */
export function TabelaLancamentos({
  lancamentos,
  locais
}: {
  lancamentos: readonly LancamentoConserva[]
  locais: readonly LocalCad[]
}): ReactNode {
  if (!lancamentos.length)
    return <p className="text-sm text-text-muted">Nenhum lançamento caiu neste item.</p>
  const cab = 'px-2 py-1.5 text-left font-semibold'
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Lançamentos do item">
      <table className="w-full min-w-[520px] text-sm" data-sem-ajuste>
        <thead>
          <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            <th className={cab}>Data</th>
            <th className={cab}>Executor</th>
            <th className={cab}>Lado</th>
            <th className={cab}>Km</th>
            <th className={cab}>Serviço</th>
            <th className={cn(cab, 'text-right')}>Quantidade</th>
          </tr>
        </thead>
        <tbody>
          {lancamentos.map((l) => {
            const local = locais.find((x) => x.id === l.trecho_id)
            const kmL =
              local && local.tipo === 'eixo' && l.posicao_inicio_m != null
                ? [l.posicao_inicio_m, l.posicao_fim_m]
                    .filter((x): x is number => x != null)
                    .map((x) => kmTexto(kmDaPosicao(Number(x), local)))
                    .join(' a ')
                : '—'
            return (
              <tr key={l.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-2 py-1.5 tabular">{dataBR(l.data)}</td>
                <td className="px-2 py-1.5">{l.equipamento_apelido ?? l.equipe_display_nome}</td>
                <td className="px-2 py-1.5">
                  {l.lado ? (l.lado_rotulo ?? rotuloLado(l.lado)) : 'Todos'}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 tabular">{kmL}</td>
                <td className="px-2 py-1.5">{l.servico_grupo_descricao ?? l.servico_nome}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular">
                  {formatNumber(Number(l.qtd), 2)} {l.unidade_plano ?? l.unidade ?? ''}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Painel lateral com os lançamentos do item. */
export function LancamentosDoItemPainel({
  item,
  lancamentos,
  consulta,
  locais,
  onClose
}: {
  item: ProgramacaoItemExecucao
  lancamentos: readonly LancamentoConserva[]
  consulta: { isLoading: boolean; error: unknown; refetch?: () => unknown }
  locais: readonly LocalCad[]
  onClose: () => void
}): ReactNode {
  const doItem = lancamentosDoItem(item, lancamentos)
  const e = execucaoDoItem(item)
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} className="w-[600px]">
      <SheetHeader>
        <SheetTitle>{item.frente_nome}</SheetTitle>
        <p className="pr-8 text-sm text-text-muted">{descricaoDoItem(item)}</p>
      </SheetHeader>
      <SheetBody className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Dias
            </dt>
            <dd className="text-text">{textoDosDias(item.dias)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Executado
            </dt>
            <dd className="tabular text-text">
              {e.texto}
              {e.percentual ? ` (${e.percentual})` : ''}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-text-muted">
          Contam os lançamentos da semana da mesma frente e local, do executor do item (sem
          executor, a frente toda), no lado do item (lançamento sem lado vale para todos) e dentro
          da faixa programada.
          {item.medida === 'extensao'
            ? ' O executado é a extensão lançada dentro da faixa, por lado, sem contar duas vezes o mesmo trecho.'
            : ''}
        </p>
        <EstadoConsulta consulta={consulta} oQue="os lançamentos">
          <section aria-label="Lançamentos que caíram no item" className="space-y-2">
            <h3 className="text-md font-semibold text-text">
              {contar(doItem.length, 'lançamento', 'lançamentos')}
            </h3>
            <TabelaLancamentos lancamentos={doItem} locais={locais} />
          </section>
        </EstadoConsulta>
      </SheetBody>
      <SheetFooter>
        <Button
          variant="secondary"
          onClick={() => {
            onClose()
            navigateActiveTab(rotaLancamentos(item.frente_id, item.semana_inicio))
          }}
        >
          <ExternalLink size={12} /> Abrir em Lançamentos da conserva
        </Button>
      </SheetFooter>
    </Sheet>
  )
}
