import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronRight, ClipboardCheck, HardHat, RefreshCw } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useLancamentosDoPeriodo, useListaDemandas, useObra } from '@/core/db/daos'
import { quandoGuardado } from '@/core/offline/pacotes'
import { sincronizarProgramacao } from '@/core/sync/programacaoSync'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { useProducaoStore } from '@/features/producao/producaoStore'
import {
  agruparPorFrente,
  aguardandoEnvioNoItem,
  diasTexto,
  executadoNaTela,
  executoresDasSemanas,
  extensaoTexto,
  frentesDasSemanas,
  kmTexto,
  nomeDoExecutor,
  periodoDaSemana,
  programadoHoje,
  resumoDaSemana,
  semanaPadrao,
  type LancamentoDoAparelho,
  type QualSemana,
} from '@/features/programacao/regras'
import { abrirSessaoDaProgramacao, motivoSemLancar } from '@/features/programacao/sessaoDaProgramacao'
import { useProgramacaoDaObra, useRenovarProgramacao } from '@/features/programacao/useProgramacao'
import { cn } from '@/lib/cn'
import { hojeLocal } from '@/lib/datas'
import { contar, plural } from '@/lib/texto'
import type { CatCatalogo } from '@/core/db/entities'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'
import { obraComOrganograma } from '@/lib/equipes'
import { useVoltar } from '@/lib/voltar'
import { TrechosParaFazer } from './lista'

const NOME_DA_SEMANA: Record<QualSemana, string> = { atual: 'Semana atual', proxima: 'Próxima semana' }

/**
 * A programação no app. Na obra montada pelo organograma é a lista do que falta fazer, e cada trecho é uma tarefa de
 * uma tela só (`lista.tsx` e `tarefa.tsx`); nas outras, a tela de sempre, logo abaixo.
 */
export function ProgramacaoRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const obraId = session?.obraAtualId ?? null
  const catalogo = useCatalogo(obraId)
  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  // o catálogo ainda está sendo lido do aparelho: não pisca a tela errada
  if (catalogo === undefined) return null
  return obraComOrganograma(catalogo) ? <TrechosParaFazer /> : <ProgramacaoDaSemana />
}

/**
 * A programação semanal da obra (o que o escritório programou para cada frente e executor): a semana atual ou a
 * próxima (escolhida numa folha), filtro por frente e por quem executa (lembrado no aparelho), os itens por frente com
 * o executor, a rodovia, o km de → até, os lados, os dias, a interdição, a observação, a demanda ligada e a barra do
 * executado; selo nos programados para hoje. "Lançar aqui" abre a sessão de produção com a frente e o executor do item
 * e o formulário no local, no lado e no km onde a execução parou. Funciona sem internet (a programação fica no
 * aparelho; o executado anda quando os lançamentos sobem).
 */
function ProgramacaoDaSemana() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const voltarParaAEntrada = useVoltar('/')
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const listaDemandas = useListaDemandas(obraId)
  const { online } = useSyncStatus()
  const hoje = hojeLocal()
  const p = useProgramacaoDaObra(obraId, hoje)
  useRenovarProgramacao(obraId)
  const [qual, setQual] = useState<QualSemana | null>(null)
  const escolhida = qual ?? semanaPadrao(p.semanas)
  const semana = p.semanas[escolhida]
  const lancamentos = useLancamentosDoPeriodo(obraId, semana?.inicio, semana?.fim)
  const [picker, setPicker] = useState<'semana' | 'frente' | 'executor' | null>(null)
  const [atualizando, setAtualizando] = useState(false)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  const todas = [p.semanas.atual, p.semanas.proxima]
  const frentes = frentesDasSemanas(todas)
  const executores = executoresDasSemanas(todas)
  const nomeFrente = frentes.find((f) => f.id === p.filtro.frente)?.nome ?? null
  const nomeExecutor = executores.find((e) => e.chave === p.filtro.executor)?.nome ?? null
  const filtrando = !!(p.filtro.frente || p.filtro.executor)
  const itens = p.itensDe(semana)
  const grupos = agruparPorFrente(itens)
  const resumo = resumoDaSemana(itens)
  const demandasNoAparelho = new Set((listaDemandas?.itens ?? []).map((i) => i.id))

  async function atualizar() {
    if (!obraId) return
    setAtualizando(true)
    try {
      await sincronizarProgramacao(obraId)
    } catch {
      /* sem rede: a programação guardada continua */
    } finally {
      setAtualizando(false)
    }
  }

  function lancarAqui(item: ItemProgramadoDto) {
    if (!obra || !semana) return
    // uma sessão em construção com lançamentos não finalizados seria descartada: o apontador confirma
    const rascunho = useProducaoStore.getState()
    const naoFinalizados = rascunho.itens.filter((i) => i.syncStatus == null).length
    if (
      naoFinalizados > 0 &&
      !window.confirm(
        `Há uma sessão de produção em construção com ${contar(naoFinalizados, 'lançamento não finalizado', 'lançamentos não finalizados')}. Descartar e lançar neste trecho?`,
      )
    )
      return
    abrirSessaoDaProgramacao(obra, semana, item, catalogo)
    navigate('/producao/setup', { state: { origem: '/programacao' } })
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={voltarParaAEntrada} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Programação</h1>
            <p className="tabular truncate text-xs text-on-surface-dim">
              {[obra?.codigo, semana ? periodoDaSemana(semana) : NOME_DA_SEMANA[escolhida]]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void atualizar()}
            disabled={!online || atualizando}
            aria-label="Atualizar a programação"
            title={!online ? 'Sem internet: a programação guardada continua valendo' : undefined}
          >
            <RefreshCw className={cn('h-5 w-5', atualizando && 'animate-spin')} aria-hidden />
          </Button>
          <SyncStatusIndicator />
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 pb-8">
        <p className="tabular text-xs text-on-surface-dim" data-testid="programacao-de-quando">
          {p.guardada
            ? p.guardada.semSuporte
              ? 'O servidor ainda não tem a programação semanal.'
              : `Programação de ${quandoGuardado(p.guardada.fetchedAt)}${atualizando ? ' · atualizando…' : ''}${online ? '' : ' · sem internet'}`
            : p.guardada === undefined
              ? 'Lendo…'
              : 'A programação ainda não foi baixada. Conecte-se à internet uma vez.'}
        </p>

        <PickerField
          label="Semana"
          value={`${NOME_DA_SEMANA[escolhida]}${semana ? ` · ${periodoDaSemana(semana)}` : ''}`}
          onClick={() => setPicker('semana')}
        />
        <div className="grid grid-cols-2 gap-3">
          <PickerField
            label="Frente"
            value={nomeFrente ?? 'Todas'}
            onClick={() => setPicker('frente')}
            opcional={!p.filtro.frente}
          />
          <PickerField
            label="Quem executa"
            value={nomeExecutor ?? (p.filtro.executor ? 'Fora desta programação' : 'Todos')}
            onClick={() => setPicker('executor')}
            opcional={!p.filtro.executor}
          />
        </div>

        {semana && <SituacaoDaSemana semana={semana} />}

        {semana && itens.length > 0 && (
          <section aria-label="Executado na semana" className="space-y-1" data-testid="resumo-da-semana">
            <div className="flex items-baseline justify-between gap-2">
              <p className="tabular text-xl font-semibold text-on-surface">
                {resumo.percentual != null
                  ? `${Math.round(resumo.percentual)}% executado`
                  : contar(resumo.lancamentos, 'lançamento', 'lançamentos')}
              </p>
              <p className="tabular text-xs text-on-surface-dim">
                {contar(resumo.trechos, 'trecho', 'trechos')}
                {filtrando ? ` (${plural(resumo.trechos, 'filtrado', 'filtrados')})` : ''}
              </p>
            </div>
            {resumo.percentual != null && (
              <>
                <BarraExecutado percentual={resumo.percentual} />
                <p className="tabular text-xs text-on-surface-dim">
                  {extensaoTexto(resumo.executadaM)} de {extensaoTexto(resumo.programadaM)} nos trechos
                  medidos pela extensão
                  {resumo.lancamentos ? ` · ${contar(resumo.lancamentos, 'lançamento', 'lançamentos')} nos demais` : ''}
                </p>
              </>
            )}
          </section>
        )}

        {itens.length === 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-on-surface-dim">
              {!semana
                ? `Nenhuma programação para a ${NOME_DA_SEMANA[escolhida].toLowerCase()}.`
                : filtrando
                  ? `Nenhum trecho ${nomeExecutor ? `de ${nomeExecutor} ` : ''}${nomeFrente ? `na frente ${nomeFrente} ` : ''}nesta semana.`
                  : 'Nenhum trecho programado nesta semana.'}
            </p>
            {filtrando && semana && semana.itens.length > 0 && (
              <Button variant="outline" onClick={() => p.definirFiltro({ frente: null, executor: null })}>
                Ver todos os trechos
              </Button>
            )}
          </div>
        ) : (
          grupos.map((g) => (
            <section key={g.frenteId} aria-labelledby={`frente-${g.frenteId}`} data-testid="frente-programada">
              <h2 id={`frente-${g.frenteId}`} className="rotulo">
                {g.frenteNome} · {contar(g.itens.length, 'trecho', 'trechos')}
              </h2>
              <ul className="mt-2 space-y-2">
                {g.itens.map((i) => (
                  <li key={i.id}>
                    <CartaoDoItem
                      item={i}
                      semana={semana!}
                      hoje={hoje}
                      catalogo={catalogo}
                      lancamentos={lancamentos ?? []}
                      demandaNoAparelho={!!i.demanda && demandasNoAparelho.has(i.demanda.item_id)}
                      onDemanda={() => i.demanda && navigate(`/demandas/${i.demanda.item_id}`)}
                      onLancar={() => lancarAqui(i)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      {picker === 'semana' && (
        <PickerSheet
          open
          title="Semana"
          items={(['atual', 'proxima'] as const).map((q) => ({ q, s: p.semanas[q] }))}
          label={(x) => NOME_DA_SEMANA[x.q]}
          sublabel={(x) =>
            x.s
              ? `${periodoDaSemana(x.s)} · ${contar(x.s.itens.length, 'trecho', 'trechos')}`
              : 'Sem programação'
          }
          onPick={(x) => {
            setQual(x.q)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar semana"
        />
      )}
      {picker === 'frente' && (
        <PickerSheet
          open
          title="Frente"
          items={[{ id: null as string | null, nome: 'Todas' }, ...frentes]}
          label={(f) => f.nome}
          sublabel={(f) =>
            f.id
              ? contar(semana?.itens.filter((i) => i.frente_id === f.id).length ?? 0, 'trecho', 'trechos') +
                ' nesta semana'
              : null
          }
          onPick={(f) => {
            p.definirFiltro({ frente: f.id })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar frente"
          emptyMessage="Nenhuma frente programada"
        />
      )}
      {picker === 'executor' && (
        <PickerSheet
          open
          title="Quem executa"
          items={[
            { chave: null as string | null, nome: 'Todos', frentes: [] as string[], tipo: null as string | null },
            ...executores,
          ]}
          label={(e) => e.nome}
          sublabel={(e) =>
            e.chave
              ? [e.tipo === 'equipamento' ? 'Equipamento' : 'Equipe', e.frentes.join(', ')].join(' · ')
              : 'Toda a programação'
          }
          onPick={(e) => {
            p.definirFiltro({ executor: e.chave })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar equipamento ou equipe"
          emptyMessage="Nenhum executor programado"
        />
      )}
    </main>
  )
}

/** Enviada ao cliente (com quando) ou ainda rascunho, e a observação da semana. */
function SituacaoDaSemana({ semana }: { semana: SemanaProgramadaDto }) {
  const enviada = semana.situacao === 'enviada'
  return (
    <div className="card-surface-variant px-3 py-2" data-testid="situacao-da-semana" data-situacao={semana.situacao}>
      <p className="text-sm text-on-surface">
        <span className={cn('selo mr-2', enviada ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn')}>
          {enviada ? 'Enviada' : 'Rascunho'}
        </span>
        {enviada && semana.enviada_em
          ? `Enviada ao cliente em ${dataHora(semana.enviada_em)}`
          : 'O escritório ainda pode mudar esta programação'}
      </p>
      {semana.obs && <p className="mt-1 text-xs text-on-surface-dim">{semana.obs}</p>}
    </div>
  )
}

const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

function BarraExecutado({ percentual }: { percentual: number }) {
  const p = Math.max(0, Math.min(100, percentual))
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-sm bg-bg-elevated"
      role="img"
      aria-label={`Executado ${Math.round(p)}%`}
    >
      <div
        className={cn('h-full rounded-sm', p >= 99.95 ? 'bg-ok' : 'bg-accent')}
        style={{ width: `${p}%` }}
      />
    </div>
  )
}

function CartaoDoItem({
  item: i,
  semana,
  hoje,
  catalogo,
  lancamentos,
  demandaNoAparelho,
  onDemanda,
  onLancar,
}: {
  item: ItemProgramadoDto
  semana: SemanaProgramadaDto
  hoje: string
  catalogo: CatCatalogo | null | undefined
  lancamentos: LancamentoDoAparelho[]
  demandaNoAparelho: boolean
  onDemanda: () => void
  onLancar: () => void
}) {
  const paraHoje = programadoHoje(i, semana, hoje)
  const exec = executadoNaTela(i)
  const aguardando = aguardandoEnvioNoItem(i, semana, lancamentos)
  const motivo = motivoSemLancar(i, semana, catalogo, hoje)
  const km = kmTexto(i)
  const demanda = i.demanda ? [i.demanda.tipo, i.demanda.numero].filter(Boolean).join(' ') : null
  return (
    <article
      className={cn('card-surface space-y-2 p-3', paraHoje && 'border-accent-line')}
      data-testid="item-programado"
      data-item={i.id}
      data-hoje={paraHoje ? 'true' : undefined}
      aria-label={`${nomeDoExecutor(i)} · ${i.trecho_nome}${km ? ` ${km}` : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="font-semibold text-on-surface">{nomeDoExecutor(i)}</p>
        {paraHoje && (
          <span className="selo bg-accent/15 text-accent" data-testid="selo-hoje">
            Programado para hoje
          </span>
        )}
      </div>
      <div>
        <p className="tabular text-base text-on-surface" data-testid="onde">
          {[i.trecho_nome, km].filter(Boolean).join(' · ')}
        </p>
        <p className="text-xs text-on-surface-dim">
          {[i.lados_texto, diasTexto(i.dias)].filter(Boolean).join(' · ')}
        </p>
      </div>
      {(i.interdicao || i.obs) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">
          {i.interdicao && (
            <>
              <dt className="text-on-surface-dim">Interdição</dt>
              <dd className="text-on-surface">{i.interdicao}</dd>
            </>
          )}
          {i.obs && (
            <>
              <dt className="text-on-surface-dim">Observação</dt>
              <dd className="text-on-surface">{i.obs}</dd>
            </>
          )}
        </dl>
      )}
      {demanda && (
        <button
          type="button"
          onClick={onDemanda}
          disabled={!demandaNoAparelho}
          title={!demandaNoAparelho ? 'O item da demanda não está na lista do aparelho' : undefined}
          className={cn(
            'flex min-h-touch w-full items-center gap-2 rounded-md border border-border px-3 text-left text-sm',
            demandaNoAparelho
              ? 'text-on-surface transition-colors hover:border-accent'
              : 'cursor-not-allowed bg-bg-elevated text-on-surface-dim',
          )}
          data-testid="demanda-do-item"
        >
          <ClipboardCheck className="h-4 w-4 flex-shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            Demanda <span className="tabular font-semibold">{demanda}</span>
            {!demandaNoAparelho && ' · fora da lista do aparelho'}
          </span>
          {demandaNoAparelho && <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-dim" aria-hidden />}
        </button>
      )}
      <div className="space-y-1" data-testid="executado-do-item" data-percentual={exec.percentual ?? undefined}>
        {exec.percentual != null && <BarraExecutado percentual={exec.percentual} />}
        <p className="tabular text-xs text-on-surface">
          {exec.texto}
          {i.executado.ultimo_lancamento && (
            <span className="text-on-surface-dim">
              {' '}
              · último em {i.executado.ultimo_lancamento.slice(8, 10)}/{i.executado.ultimo_lancamento.slice(5, 7)}
            </span>
          )}
        </p>
        {aguardando > 0 && (
          <p className="text-xs text-warn" data-testid="aguardando-no-item">
            + {contar(aguardando, 'lançamento', 'lançamentos')} deste aparelho aguardando envio
          </p>
        )}
      </div>
      <Button
        variant="outline"
        className="w-full gap-2"
        onClick={onLancar}
        disabled={!!motivo}
        title={motivo ?? undefined}
      >
        <HardHat className="h-4 w-4" aria-hidden />
        Lançar aqui
      </Button>
      {motivo && <p className="text-xs text-on-surface-dim">{motivo}.</p>}
    </article>
  )
}
