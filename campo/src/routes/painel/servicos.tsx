import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Search } from 'lucide-react'
import { cn } from '@/lib/cn'
import { usePainelSeries } from '@/core/db/daos'
import type { CatPainel } from '@/core/db/entities'
import type { PainelServicoDto, StatusServico } from '@/types/dtos'
import { PainelShell } from '@/features/painel/PainelShell'
import { BarraAvanco } from '@/features/painel/graficos'
import {
  contarStatus,
  moeda,
  ordenarServicos,
  pct,
  qtd,
  STATUS_INFO,
  statusInfo,
  TOM_FUNDO,
  TOM_TEXTO,
} from '@/features/painel/lib'
import { SeletorPeriodo } from '@/features/painel/SeletorPeriodo'
import { usePeriodo } from '@/features/painel/periodo'
import { leituraPrazo, sinaisDaObra, tomRazao, type SinalServico } from '@/features/painel/analise'
import { NOME_PERDA, pctInteiro } from '@/features/painel/servico/formato'
import { VariacaoAtraso } from '@/features/painel/servico/pecas'

/**
 * Visão estratégica › Serviços: todos os serviços na ordem de atenção (o maior atraso previsto primeiro), com o
 * acumulado contra o previsto e a maior perda do período; filtro por situação.
 */
export function PainelServicosRoute() {
  return <PainelShell titulo="Serviços">{(p) => <Servicos p={p} />}</PainelShell>
}

const FILTROS: (StatusServico | 'todos')[] = [
  'todos',
  'atrasado',
  'em_risco',
  'em_andamento',
  'no_prazo',
  'adiantado',
  'nao_iniciado',
  'concluido',
  'sem_plano',
]

function Servicos({ p }: { p: CatPainel }) {
  const [params, setParams] = useSearchParams()
  const filtro = (params.get('status') as StatusServico | null) ?? 'todos'
  const [busca, setBusca] = useState('')
  const series = usePainelSeries(p.obraId) ?? null
  const periodo = usePeriodo(p.hoje, p.producao?.desde ?? p.hoje)
  const sinais = useMemo(
    () => (series ? new Map(sinaisDaObra(series, periodo).map((s, i) => [s.id, { s, i }])) : null),
    [series, periodo],
  )
  const contagem = useMemo(() => contarStatus(p.servicos ?? []), [p.servicos])
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const ordem = ordenarServicos(p.servicos ?? [])
    // com as séries, a ordem é a do atraso previsto; quem não está nelas vai para o fim, na ordem da situação
    const ordenada = sinais
      ? ordem
          .map((s, j) => ({ s, k: sinais.get(s.id)?.i ?? ordem.length + j }))
          .sort((a, b) => a.k - b.k)
          .map((x) => x.s)
      : ordem
    return ordenada.filter(
      (s) =>
        (filtro === 'todos' || s.status === filtro) &&
        (!termo || `${s.codigo} ${s.descricao}`.toLowerCase().includes(termo)),
    )
  }, [p.servicos, filtro, busca, sinais])

  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
        {FILTROS.filter((f) => f === 'todos' || contagem[f]).map((f) => {
          const ativo = f === filtro
          const info = f === 'todos' ? null : STATUS_INFO[f]
          return (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={ativo}
              onClick={() => setParams(f === 'todos' ? {} : { status: f }, { replace: true })}
              className={cn(
                'flex min-h-touch flex-shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm',
                ativo
                  ? 'border-accent bg-accent/10 font-semibold text-on-surface'
                  : 'border-border-strong bg-bg-panel text-on-surface-dim',
              )}
            >
              {info && <span className={cn('h-2 w-2 rounded-full', TOM_FUNDO[info.tom])} />}
              {info ? info.label : 'Todos'}
              <span className="tabular text-on-surface-muted">
                {f === 'todos' ? (p.servicos ?? []).length : contagem[f]}
              </span>
            </button>
          )
        })}
      </div>

      {p.producao && <SeletorPeriodo hoje={p.hoje} desde={p.producao.desde} />}

      <label className="flex items-center gap-2 rounded-md border border-border-strong bg-bg-panel px-3 focus-within:border-accent">
        <Search className="h-4 w-4 text-on-surface-muted" aria-hidden />
        <input
          type="search"
          aria-label="Buscar serviço"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar serviço"
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-on-surface outline-none placeholder:text-on-surface-muted focus-visible:ring-0"
        />
      </label>

      {lista.length === 0 ? (
        <p className="py-8 text-center text-sm text-on-surface-dim">
          {(p.servicos ?? []).length === 0
            ? 'Esta lista mostra os serviços da linha de base vigente, e a obra ainda não tem uma. Aprove a linha de base no InfraWork Web.'
            : busca.trim()
              ? 'Nenhum serviço com esse texto. Confira a busca.'
              : 'Nenhum serviço nesta situação.'}
        </p>
      ) : (
        <ul className="space-y-2" data-testid="painel-servicos">
          {lista.map((s) => (
            <li key={s.id}>
              <CartaoServico s={s} sinal={sinais?.get(s.id)?.s ?? null} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Um serviço na lista: situação e atraso previsto, a barra do acumulado contra o previsto e a maior perda. */
function CartaoServico({ s, sinal }: { s: PainelServicoDto; sinal: SinalServico | null }) {
  const st = statusInfo(s.status)
  const lido = sinal ? leituraPrazo(sinal.atraso) : null
  // "Concluído · concluído", "Não iniciado · não iniciado": a leitura repetiria a situação
  const leitura = lido && lido.texto.toLowerCase() !== st.label.toLowerCase() ? lido : null
  const total = sinal?.pares.total ?? null
  const acc = sinal?.pares.acumulado ?? null
  // com as séries o acumulado vai até o fim do período escolhido; sem elas, o do retrato (até hoje)
  const real = total && acc ? acc.real / total : s.pct_avanco
  const previsto =
    total && acc ? (acc.previsto == null ? null : acc.previsto / total) : s.pct_esperado
  const tomBarra =
    total && acc ? tomRazao(acc.previsto ? acc.real / acc.previsto : null, 'previsto') : st.tom
  const perda = sinal?.perda.principal ?? null
  return (
    <Link
      to={`/painel/servicos/${s.id}`}
      className="block rounded-md border border-border bg-bg-panel px-3 py-2.5 active:bg-bg-elevated"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-on-surface">
            <span className="tabular text-on-surface-dim">{s.codigo}</span> {s.descricao}
          </p>
          <p className="mt-0.5 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate">
              <span className={TOM_TEXTO[st.tom]}>{st.label}</span>
              {leitura && (
                <>
                  {' · '}
                  <span className={cn('tabular font-semibold', TOM_TEXTO[leitura.tom])}>
                    {leitura.texto}
                  </span>{' '}
                  <VariacaoAtraso dias={sinal!.atraso.variacaoDias} pequena />
                </>
              )}
            </span>
            <span className="tabular flex-shrink-0 text-on-surface">
              {moeda(s.valor_executado)}
            </span>
          </p>
        </div>
        <ChevronRight className="mt-0.5 h-5 w-5 flex-shrink-0 text-on-surface-muted" />
      </div>
      <BarraAvanco
        real={real}
        esperado={previsto}
        tom={tomBarra === 'muted' ? 'accent' : tomBarra}
        oculta
        className="mt-2"
      />
      <div className="tabular mt-1.5 flex items-baseline justify-between gap-2 whitespace-nowrap text-xs text-on-surface-dim">
        <span>
          <span className="text-on-surface">
            {total && acc ? pctInteiro(acc.real / total) : pct(s.pct_avanco)}
          </span>
          {previsto != null &&
            ` | ${total && acc ? pctInteiro(previsto) : pct(s.pct_esperado)} previsto`}
        </span>
        <span className="truncate">
          {perda ? (
            <>
              maior perda: <span className="text-on-surface">{NOME_PERDA[perda]}</span>
            </>
          ) : (
            <>
              {qtd(s.qtd_real)} de {qtd(s.qtd_plan, s.unidade)}
            </>
          )}
        </span>
      </div>
    </Link>
  )
}
