import { type KeyboardEvent, type ReactNode, useMemo, useState } from 'react'
import { PlusCircle } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { RequireRole } from '@/components/layout/RequireRole'
import { RequireObra } from '@/components/layout/RequireObra'
import { PulseBlock } from '@/components/ui/PulseBlock'
import { Segmentado } from '@/components/ui/segmentado'
import { Button } from '@/components/ui/button'
import { Ajuda } from '@/components/ui/ajuda'
import { CabecalhoPar, LinhaPar } from '@/components/ui/linha-par'
import { ErroConsulta, Vazio } from '@/components/ui/estado'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ProducaoEnriquecida } from '@/types/acompanhamento'
import { useProducoesDashboard } from '@/features/acompanhamento/hooks/dashboard'
import { useSeriesObra } from '@/features/acompanhamento/hooks/series'
import {
  useDashboardFiltrosStore,
  useJanelaAcompanhamento
} from '@/features/acompanhamento/stores/dashboard-filtros'
import {
  analisarServico,
  prepararDaObra,
  rendimentoPorDono,
  sinaisDaObra,
  tomRazao,
  type AnaliseServico,
  type LinhaDetalhe,
  type RendimentoDono,
  type RendimentoPorDono,
  type ServicoPreparado
} from '@/features/acompanhamento/lib/analise-servico'
import { diasDoPeriodo } from '@/features/acompanhamento/lib/mapa-calor-mes'
import { BarraPeriodo } from '@/features/acompanhamento/components/servico/BarraPeriodo'
import { Produtividade, Ritmo } from '@/features/acompanhamento/components/servico/PainelServico'
import {
  ajudaDe,
  ddmm,
  escalaDe,
  num,
  qtd,
  TOM_PAR,
  unidadeNaEscala
} from '@/features/acompanhamento/components/servico/formato'
import { MapaCalorProducao } from '@/features/acompanhamento/components/performance/MapaCalorProducao'

export function AcompanhamentoPerformancePage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm', 'engenheiro', 'apoio']} pageTitle="Performance">
      <RequireObra pageTitle="Performance">
        <Inner />
      </RequireObra>
    </RequireRole>
  )
}

type Por = 'equipe' | 'encarregado'

/**
 * Um serviço no período: a produtividade contra a meta e o Rendimento (o degrau da ponte "Do plano ao real") aberto
 * por equipe ou por encarregado, o ritmo com quem está em foco destacado e o mapa de calor. O serviço e o período são
 * os mesmos do Dashboard e do Previsto e realizado.
 */
function Inner(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const janela = useJanelaAcompanhamento()
  const periodo = useMemo(() => ({ de: janela.de, ate: janela.ate }), [janela.de, janela.ate])
  const escolhido = useDashboardFiltrosStore((s) => s.servico_item_id)

  const consultaSeries = useSeriesObra(obraId)
  const series = consultaSeries.data
  const sinais = useMemo(() => (series ? sinaisDaObra(series, periodo) : []), [series, periodo])
  // sem escolha, o primeiro da lista (por atraso previsto) que produziu no período
  const padrao = (sinais.find((s) => s.pares.periodo.real > 0) ?? sinais[0])?.id ?? null
  const servicoId = escolhido && series?.servicos[escolhido] ? escolhido : padrao

  const consultaLinhas = useProducoesDashboard(
    servicoId ? obraId : null,
    janela.de,
    janela.ate,
    servicoId
  )
  const an = useMemo(
    () => (series && servicoId ? analisarServico(series, servicoId, periodo) : null),
    [series, servicoId, periodo]
  )
  const preparado = useMemo(
    () => (series && servicoId ? prepararDaObra(series, servicoId) : null),
    [series, servicoId]
  )

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Performance"
        subtitle="Quem produziu no serviço e quanto rendeu contra a meta, no período"
      />
      <div className="flex-1 overflow-auto">
        <BarraPeriodo
          servicos={sinais.map((s) => ({
            valor: s.id,
            rotulo: [s.codigo, s.descricao].filter(Boolean).join(' · ')
          }))}
          semTodos
          servicoPadrao={padrao}
        />
        <div className="space-y-4 p-5">
          {consultaSeries.isLoading ? (
            <div className="space-y-4" role="status" aria-label="Carregando os serviços">
              <PulseBlock h={120} />
              <PulseBlock h={320} />
            </div>
          ) : consultaSeries.error ? (
            <ErroConsulta
              erro={consultaSeries.error}
              oQue="os serviços"
              aoTentar={() => void consultaSeries.refetch()}
            />
          ) : !an ? (
            <EmptyState
              icon="bar-chart-3"
              title="Sem serviço para analisar"
              description="A Performance usa a linha de base vigente e os lançamentos de produção de cada serviço. Trave um plano como linha de base e lance a produção para ver quem produziu e quanto rendeu."
              action={
                <Button onClick={() => navigateActiveTab('/acompanhamento/lancar')}>
                  <PlusCircle size={14} /> Lançar produção
                </Button>
              }
            />
          ) : consultaLinhas.error ? (
            <ErroConsulta
              erro={consultaLinhas.error}
              oQue="a produção do período"
              aoTentar={() => void consultaLinhas.refetch()}
            />
          ) : (
            <PainelPerformance
              key={an.id}
              an={an}
              preparado={preparado}
              linhas={consultaLinhas.data ?? []}
              carregando={consultaLinhas.isLoading}
              periodo={periodo}
            />
          )}
        </div>
      </div>
    </div>
  )
}

const chaveDe = (id: string | null): string => id ?? ''

function PainelPerformance({
  an,
  preparado,
  linhas,
  carregando,
  periodo
}: {
  an: AnaliseServico
  preparado: ServicoPreparado | null
  linhas: ProducaoEnriquecida[]
  carregando: boolean
  periodo: { de: string; ate: string }
}): ReactNode {
  const [por, setPor] = useState<Por>('equipe')
  const [foco, setFoco] = useState<string | null>(null)
  const un = an.serie.unidade ?? ''

  const detalhe = useMemo<LinhaDetalhe[]>(
    () =>
      linhas.map((l) => ({
        d: l.data,
        e: l.equipe_id,
        n: l.encarregado_id,
        q: Number(l.qtd_convertida ?? 0)
      })),
    [linhas]
  )
  const rend = useMemo(
    () => (preparado ? rendimentoPorDono(preparado, periodo, detalhe, por) : null),
    [preparado, periodo, detalhe, por]
  )
  const nomes = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of linhas) {
      if (por === 'equipe')
        m.set(chaveDe(l.equipe_id), l.equipe_id ? l.equipe_display_nome : 'Sem equipe')
      else
        m.set(
          chaveDe(l.encarregado_id),
          l.encarregado_id ? (l.encarregado_display_nome ?? 'Encarregado') : 'Sem encarregado'
        )
    }
    return m
  }, [linhas, por])

  // quem está em foco some ao trocar entre equipes e encarregados
  const focoValido = foco != null && nomes.has(foco) ? foco : null
  const nomeFoco = focoValido != null ? nomes.get(focoValido) : null

  const porDia = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of linhas) {
      const dono = chaveDe(por === 'equipe' ? l.equipe_id : l.encarregado_id)
      if (focoValido != null && dono !== focoValido) continue
      const q = Number(l.qtd_convertida ?? 0)
      if (q > 0) m.set(l.data, (m.get(l.data) ?? 0) + q)
    }
    return m
  }, [linhas, por, focoValido])
  const dias = useMemo(() => diasDoPeriodo(periodo.de, periodo.ate), [periodo.de, periodo.ate])

  const quem = por === 'equipe' ? 'equipe' : 'encarregado'
  const todos = por === 'equipe' ? 'todas as equipes' : 'todos os encarregados'

  return (
    <section
      aria-label={[an.serie.codigo, an.serie.descricao].filter(Boolean).join(' · ')}
      className="rounded border border-border bg-bg-panel p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-text">
            {[an.serie.codigo, an.serie.descricao].filter(Boolean).join(' · ')}
          </h2>
          <p className="text-sm text-text-muted">
            {ddmm(an.periodo.de)} a {ddmm(an.periodo.ate)}
            {un ? ` · ${un}` : ''}
          </p>
        </div>
        <Segmentado
          rotulo="Abrir por"
          tamanho="sm"
          valor={por}
          aoMudar={(v) => {
            setPor(v)
            setFoco(null)
          }}
          opcoes={[
            { valor: 'equipe', rotulo: 'Equipes' },
            { valor: 'encarregado', rotulo: 'Encarregados' }
          ]}
        />
      </header>

      <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-6 xl:grid-cols-2">
        <div className="min-w-0">
          <CabecalhoPar>real | meta</CabecalhoPar>
          <Produtividade an={an} />
          <ValorRendimento rend={rend} unidade={un} />

          <div className="my-4 h-px bg-border" />

          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="flex items-center gap-1 text-md text-text">
              Por {quem}
              <Ajuda titulo={`Rendimento por ${quem}`}>{ajudaDe('rendimento_por_dono')}</Ajuda>
            </h3>
            <CabecalhoPar>média | meta{un ? `, ${un} por dia` : ' por dia'}</CabecalhoPar>
          </div>
          {carregando ? (
            <PulseBlock h={160} />
          ) : !rend || rend.donos.length === 0 ? (
            <Vazio>Sem produção do serviço no período.</Vazio>
          ) : (
            <ListaDonos
              rend={rend}
              nomes={nomes}
              unidade={un}
              foco={focoValido}
              aoFocar={(k) => setFoco((cur) => (cur === k ? null : k))}
              quem={quem}
            />
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <div>
            {nomeFoco ? (
              <p className="mb-2 flex flex-wrap items-center gap-2 text-sm text-text-muted">
                Em destaque: <strong className="font-semibold text-text">{nomeFoco}</strong>
                <Button variant="ghost" size="sm" onClick={() => setFoco(null)}>
                  Ver {por === 'equipe' ? 'todas' : 'todos'}
                </Button>
              </p>
            ) : (
              <p className="mb-2 text-sm text-text-muted">
                Escolha {por === 'equipe' ? 'uma equipe' : 'um encarregado'} na lista para destacar
                no ritmo e no mapa de calor.
              </p>
            )}
            <Ritmo an={an} linhas={linhas} destaque={focoValido} por={por} />
          </div>
          <div>
            <h3 className="mb-2 text-md text-text">Mapa de calor: {nomeFoco ?? todos}</h3>
            <MapaCalorProducao porDia={porDia} dias={dias} unidade={un || null} />
          </div>
        </div>
      </div>
    </section>
  )
}

/** O degrau Rendimento do período, com a conferência contra a ponte. */
function ValorRendimento({
  rend,
  unidade
}: {
  rend: RendimentoPorDono | null
  unidade: string
}): ReactNode {
  if (!rend) return null
  const e = escalaDe(rend.total, ...rend.donos.map((d) => d.produzido))
  const sinal = rend.total > 0 ? '+' : ''
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="flex items-center gap-1 text-md text-text">
        Rendimento
        <Ajuda titulo="Rendimento">{ajudaDe('rendimento')}</Ajuda>
      </span>
      <span className="flex flex-col items-end leading-tight">
        <span
          className={cn(
            'tabular text-xl font-semibold',
            Math.abs(rend.total) < 1e-9
              ? 'text-text'
              : rend.total > 0
                ? 'text-success'
                : 'text-danger'
          )}
        >
          {sinal}
          {qtd(rend.total, e)}
          <span className="ml-1 text-sm font-normal text-text-muted">
            {unidadeNaEscala(e, unidade)}
          </span>
        </span>
        <span className="text-sm text-text-muted">produzido menos a meta das equipes</span>
        {rend.fecha ? null : (
          <span className="text-xs text-warn">
            A soma por quem produziu difere da ponte em {qtd(rend.diferenca, e)}{' '}
            {unidadeNaEscala(e, unidade)}.
          </span>
        )}
      </span>
    </div>
  )
}

function ListaDonos({
  rend,
  nomes,
  unidade,
  foco,
  aoFocar,
  quem
}: {
  rend: RendimentoPorDono
  nomes: Map<string, string>
  unidade: string
  foco: string | null
  aoFocar: (chave: string) => void
  quem: string
}): ReactNode {
  const metaDia = (d: RendimentoDono): number => (d.dias ? d.meta / d.dias : 0)
  const escala = Math.max(...rend.donos.map((d) => Math.max(d.media, metaDia(d)))) * 1.25 || 1
  // a mesma escala do Rendimento total, para a soma da lista bater à vista
  const e = escalaDe(rend.total, ...rend.donos.map((d) => d.produzido))
  const casas = (v: number): number => (Math.abs(v) < 100 ? 1 : 0)
  return (
    <div role="list" aria-label={`Rendimento por ${quem}`} className="-mx-2">
      {rend.donos.map((d) => {
        const chave = chaveDe(d.id)
        const nome = nomes.get(chave) ?? (d.id ? '—' : `Sem ${quem}`)
        const meta = metaDia(d)
        const variacao =
          d.mediaRecente != null && d.mediaAnterior != null
            ? d.mediaRecente - d.mediaAnterior
            : null
        const ativo = foco === chave
        const alternar = (): void => aoFocar(chave)
        const tecla = (ev: KeyboardEvent): void => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault()
            alternar()
          }
        }
        return (
          <div role="listitem" key={chave}>
            <div
              role="button"
              tabIndex={0}
              aria-pressed={ativo}
              title={ativo ? 'Tirar o destaque' : 'Destacar no ritmo e no mapa de calor'}
              onClick={alternar}
              onKeyDown={tecla}
              className={cn(
                'cursor-pointer rounded px-2 outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent',
                ativo && 'bg-accent-glow-strong'
              )}
            >
              <LinhaPar
                rotulo={nome}
                barra={d.media / escala}
                marca={meta ? meta / escala : null}
                rotuloMarca={meta ? `O traço marca a meta: ${num(meta, casas(meta))}` : undefined}
                real={num(d.media, casas(d.media))}
                referencia={meta ? num(meta, casas(meta)) : null}
                apoio={
                  <>
                    {contar(d.dias, 'dia', 'dias')}, {d.rendimento > 0 ? '+' : ''}
                    {qtd(d.rendimento, e)} {unidadeNaEscala(e, unidade)} no rendimento
                    {variacao != null && Math.abs(variacao) >= 0.05 ? (
                      <span
                        className={cn(
                          'ml-2 font-semibold',
                          variacao > 0 ? 'text-success' : 'text-danger'
                        )}
                        title="Média dos últimos 15 dias trabalhados contra os 15 anteriores"
                      >
                        <span aria-hidden>{variacao > 0 ? '▲' : '▼'}</span>
                        <span className="sr-only">
                          {variacao > 0 ? 'subiu' : 'caiu'} nos últimos 15 dias
                        </span>{' '}
                        {num(Math.abs(variacao), casas(variacao))}
                      </span>
                    ) : null}
                  </>
                }
                tom={TOM_PAR[tomRazao(meta ? d.media / meta : null, 'meta')]}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
