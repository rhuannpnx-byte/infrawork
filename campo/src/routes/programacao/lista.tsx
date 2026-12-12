import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useListaDemandas, useObra } from '@/core/db/daos'
import type { OutProducao } from '@/core/db/entities'
import { quandoGuardado } from '@/core/offline/pacotes'
import { sincronizarProgramacao } from '@/core/sync/programacaoSync'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import {
  executoresDasSemanas,
  nomeDoExecutor,
  periodoDaSemana,
  prazoDoTrecho,
  segundaDaSemana,
  semanaPadrao,
  type QualSemana,
} from '@/features/programacao/regras'
import { useSemanaDaProgramacao } from '@/features/programacao/semanaStore'
import { useProgramacaoDaObra, useRenovarProgramacao } from '@/features/programacao/useProgramacao'
import {
  inicioDoDia,
  oQueFaltaParaConcluir,
  resumoDosConcluidos,
  textoDosConcluidos,
  trechosPorFazer,
} from '@/features/tarefas/regras'
import { avancoDoTrechoNoAparelho, lugarDoTrecho, servicoDoTrecho } from '@/features/tarefas/trecho'
import { AvancoDoTrechoNaTela, SeloDoPrazoDoTrecho } from '@/features/tarefas/TrechoNaTela'
import { useFilaDosTrechos, useTrechosConcluidos } from '@/features/tarefas/useTarefa'
import { cn } from '@/lib/cn'
import { hojeLocal } from '@/lib/datas'
import { producaoLancadaFora } from '@/lib/equipes'
import { contar } from '@/lib/texto'
import { useVoltar } from '@/lib/voltar'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'

const NOME_DA_SEMANA: Record<QualSemana, string> = {
  atual: 'Semana atual',
  proxima: 'Próxima semana',
}

/**
 * A programação na obra montada pelo organograma: a lista do que falta fazer. Cada trecho é uma tarefa (o serviço,
 * onde, até quando e o avanço pela quantidade); tocar abre a tarefa. O trecho concluído sai da lista e vira o contador
 * "Enviados hoje". O trecho que atende uma demanda abre a tarefa da demanda (é uma tarefa só). Os campos de semana e de
 * equipe só aparecem quando há o que escolher. Funciona sem internet.
 */
export function TrechosParaFazer() {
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
  const conclusoes = useTrechosConcluidos(obraId)
  // a semana escolhida vale enquanto o app está aberto (abrir um trecho e voltar não muda de semana); a entrada do
  // app abre a lista já na semana que vem ("Próxima semana: 3 trechos")
  const qual = useSemanaDaProgramacao((s) => (obraId ? (s.porObra[obraId] ?? null) : null))
  const definirSemana = useSemanaDaProgramacao((s) => s.definir)
  const escolhida = qual ?? semanaPadrao(p.semanas)
  const semana = p.semanas[escolhida]
  const itens = trechosPorFazer(p.itensDe(semana), conclusoes)
  const fila = useFilaDosTrechos(itens.map((i) => i.id))
  const [picker, setPicker] = useState<'semana' | 'executor' | null>(null)
  const [atualizando, setAtualizando] = useState(false)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  const todas = [p.semanas.atual, p.semanas.proxima]
  const executores = executoresDasSemanas(todas)
  const nomeExecutor = executores.find((e) => e.chave === p.filtro.executor)?.nome ?? null
  // os campos só aparecem quando há o que escolher
  const escolheSemana = todas.filter((s) => (s?.itens.length ?? 0) > 0).length > 1 || qual != null
  const escolheExecutor = executores.length > 1 || !!p.filtro.executor
  const demandasNoAparelho = new Set(
    (listaDemandas?.itens ?? [])
      .filter((d) => d.situacao === 'aberto' || d.situacao === 'em_atendimento')
      .map((d) => d.id),
  )
  const lancaProducao = !producaoLancadaFora(catalogo)
  const concluidos = textoDosConcluidos(
    resumoDosConcluidos(
      conclusoes.map((c) => ({
        itemId: c.itemId,
        situacao: 'atendido',
        capturedAt: c.capturedAt,
        syncStatus: c.syncStatus,
      })),
      inicioDoDia(),
    ),
  )
  const recusados = new Set(
    conclusoes.filter((c) => c.syncStatus === 'REJEITADA').map((c) => c.itemId),
  )
  const foraDaSemana = semana && semana.inicio !== segundaDaSemana(hoje)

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

  function abrir(item: ItemProgramadoDto) {
    // o trecho que atende uma demanda por fazer é a tarefa da demanda: uma tarefa só
    if (item.demanda && demandasNoAparelho.has(item.demanda.item_id))
      navigate(`/demandas/${item.demanda.item_id}`, { state: { origem: '/programacao' } })
    else navigate(`/programacao/${item.id}`, { state: { origem: '/programacao' } })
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

        {(escolheSemana || escolheExecutor) && (
          <div className={cn('grid gap-3', escolheSemana && escolheExecutor && 'grid-cols-2')}>
            {escolheSemana && (
              <PickerField
                label="Semana"
                value={NOME_DA_SEMANA[escolhida]}
                onClick={() => setPicker('semana')}
              />
            )}
            {escolheExecutor && (
              <PickerField
                label="Equipe"
                value={nomeExecutor ?? (p.filtro.executor ? 'Fora desta programação' : 'Todas')}
                onClick={() => setPicker('executor')}
                opcional={!p.filtro.executor}
              />
            )}
          </div>
        )}

        <section aria-labelledby="trechos-para-fazer">
          <h2 id="trechos-para-fazer" className="rotulo">
            Para fazer{p.filtro.executor ? ' (filtrados)' : ''} · {itens.length}
          </h2>
          {foraDaSemana && itens.length > 0 && (
            <p className="mt-1 text-sm text-on-surface-dim" data-testid="semana-fora">
              {semana.inicio > segundaDaSemana(hoje)
                ? `Semana de ${periodoDaSemana(semana)}: ainda não começou.`
                : `Semana de ${periodoDaSemana(semana)}: já terminou.`}
            </p>
          )}
          {itens.length === 0 ? (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-on-surface-dim">
                {p.guardada === undefined
                  ? 'Lendo…'
                  : p.filtro.executor
                    ? `Nada para fazer${nomeExecutor ? ` em ${nomeExecutor}` : ''} nesta semana.`
                    : 'Nada para fazer agora.'}
              </p>
              {p.filtro.executor && (
                <Button
                  variant="outline"
                  onClick={() => p.definirFiltro({ frente: null, executor: null })}
                >
                  Ver todas as equipes
                </Button>
              )}
            </div>
          ) : (
            <ul className="mt-2 space-y-2">
              {itens.map((i) => (
                <li key={i.id}>
                  <CartaoDoTrecho
                    item={i}
                    semana={semana!}
                    hoje={hoje}
                    producoes={fila.producoes.get(i.id) ?? []}
                    fotos={fila.fotos.get(i.id) ?? null}
                    lancaProducao={lancaProducao}
                    comExecutor={executores.length > 1}
                    daDemanda={!!i.demanda && demandasNoAparelho.has(i.demanda.item_id)}
                    recusado={recusados.has(i.id)}
                    onClick={() => abrir(i)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        {concluidos && (
          <p
            className="tabular border-t border-border pt-3 text-sm text-on-surface-dim"
            data-testid="enviados-hoje"
          >
            {concluidos}
          </p>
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
              ? `${periodoDaSemana(x.s)} · ${contar(trechosPorFazer(x.s.itens, conclusoes).length, 'trecho', 'trechos')}`
              : 'Sem programação'
          }
          onPick={(x) => {
            definirSemana(obraId, x.q)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar semana"
        />
      )}
      {picker === 'executor' && (
        <PickerSheet
          open
          title="Equipe"
          items={[{ chave: null as string | null, nome: 'Todas' }, ...executores]}
          label={(e) => e.nome}
          sublabel={(e) => (e.chave ? null : 'Toda a programação')}
          onPick={(e) => {
            p.definirFiltro({ frente: null, executor: e.chave })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar equipe"
          emptyMessage="Nenhuma equipe programada"
        />
      )}
    </main>
  )
}

export function CartaoDoTrecho({
  item: i,
  semana,
  hoje,
  producoes,
  fotos,
  lancaProducao,
  comExecutor,
  daDemanda,
  recusado,
  onClick,
}: {
  item: ItemProgramadoDto
  semana: SemanaProgramadaDto
  hoje: string
  /** os lançamentos do trecho na fila do aparelho */
  producoes: OutProducao[]
  fotos: { total: number; enviadas: number } | null
  lancaProducao: boolean
  /** a conta vê mais de uma equipe: o cartão diz de quem é o trecho */
  comExecutor: boolean
  /** o trecho atende uma demanda por fazer: o toque abre a tarefa dela */
  daDemanda: boolean
  recusado: boolean
  onClick: () => void
}) {
  const avanco = avancoDoTrechoNoAparelho(i, producoes)
  const prazo = prazoDoTrecho(i, semana, hoje)
  const noServidor = new Set((i.producoes ?? []).map((x) => x.app_uuid ?? x.id))
  const soNoAparelho = producoes.filter(
    (x) => !noServidor.has(x.id) && x.syncStatus !== 'REJEITADA',
  )
  const feito = {
    producoes: Math.max(
      (i.producoes?.length ?? 0) + soNoAparelho.length,
      i.executado.lancamentos ?? 0,
    ),
    fotos: Math.max(0, (i.fotos ?? 0) - (fotos?.enviadas ?? 0)) + (fotos?.total ?? 0),
    lancaProducao,
  }
  const comecado = feito.producoes > 0 || feito.fotos > 0
  const falta = comecado ? oQueFaltaParaConcluir(feito) : null
  const aguardando =
    soNoAparelho.filter((x) => x.syncStatus !== 'SYNCED').length +
    ((fotos?.total ?? 0) - (fotos?.enviadas ?? 0))
  const demanda = i.demanda ? [i.demanda.tipo, i.demanda.numero].filter(Boolean).join(' ') : null
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="trecho-programado"
      data-item={i.id}
      className={cn(
        'card-surface flex w-full items-start gap-3 p-3 text-left active:bg-bg-elevated',
        prazo.tom === 'passou' && 'border-bad/60',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="rotulo tabular text-on-surface">
            {daDemanda && demanda ? `Programação · ${demanda}` : 'Programação'}
          </p>
          <SeloDoPrazoDoTrecho prazo={prazo} />
        </div>
        <p className="mt-1 font-medium text-on-surface">{servicoDoTrecho(i)}</p>
        <p className="tabular text-sm text-on-surface-dim" data-testid="onde">
          {[lugarDoTrecho(i), i.lados_texto].filter(Boolean).join(' · ')}
        </p>
        {comExecutor && <p className="text-xs text-on-surface-dim">{nomeDoExecutor(i)}</p>}
        <AvancoDoTrechoNaTela avanco={avanco} className="mt-2" />
        {(comecado || aguardando > 0 || recusado) && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {comecado && (
              <span
                className={cn('selo', falta ? 'bg-info/15 text-info' : 'bg-ok/15 text-ok')}
                data-testid="andamento"
              >
                {falta ?? 'Pronto para concluir'}
              </span>
            )}
            {aguardando > 0 && (
              <span className="selo bg-warn/15 text-warn" data-testid="aguardando-envio">
                Aguardando envio
              </span>
            )}
            {recusado && <span className="selo bg-bad/15 text-bad">Recusado</span>}
          </div>
        )}
      </div>
      <ChevronRight className="mt-1 h-5 w-5 flex-shrink-0 text-on-surface-muted" aria-hidden />
    </button>
  )
}
