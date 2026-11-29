import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, ChevronRight, Clock, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useFichasCarreteiroSiga, useObra } from '@/core/db/daos'
import { db } from '@/core/db/dexie'
import type { DraftCarreteiroSiga, OutCarreteiroSiga } from '@/core/db/entities'
import { SeloEnvio, SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { Aviso, AvisoSimulacao } from '@/features/carreteiroSiga/Aviso'
import { lerCache, quandoGuardado } from '@/features/carreteiroSiga/carreteiroCache'
import {
  aquecerCarreteiroSiga,
  chavePreCarga,
  type PreCargaCarreteiro,
} from '@/features/carreteiroSiga/carreteiroOffline'
import { dataBR, hojeSP } from '@/features/carreteiroSiga/carreteiroRegras'
import {
  descartarFichaRecusada,
  reenviarFichaRecusada,
  reabrirFichaRecusada,
} from '@/features/carreteiroSiga/carreteiroSigaRepo'
import { useCarreteiroSigaStore } from '@/features/carreteiroSiga/carreteiroSigaStore'
import {
  ROTULO_AGUARDANDO,
  esperandoParaALista,
  fichasEsperando,
  naoGravadasParaALista,
  type FichaPropriaNaLista,
} from '@/features/carreteiroSiga/frotaPropria'
import { recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import {
  carregarRascunho,
  excluirRascunho,
} from '@/features/carreteiroSiga/draftCarreteiroSigaRepo'
import {
  useCatalogoCarreteiro,
  useModoCarreteiro,
} from '@/features/carreteiroSiga/useCatalogoCarreteiro'
import { useFichasPropriasNoServidor } from '@/features/carreteiroSiga/useFichasPropriasNoServidor'
import { cn } from '@/lib/cn'
import { contar, plural } from '@/lib/texto'

const NAO_LIGADO = 'O Carreteiro desta obra ainda não está ligado'

/**
 * Carreteiro (obra ligada ao SIGA: caminhão de terceiro e da frota própria). A lista do módulo:
 *  - "Recusadas pelo servidor": fichas que o SIGA não aceitou (medição gerada, contrato, viagem inválida…). Não são
 *    reenviadas. Tocar reabre como rascunho, com o erro marcado; recusa sem correção só pode ser descartada;
 *  - "O servidor não conseguiu gravar": fichas de frota própria que ficaram guardadas no servidor e não entraram
 *    (expiraram, ou o SIGA recusou na hora de anexar). As viagens precisam ser lançadas de novo;
 *  - "Em andamento": os rascunhos. O operador pode manter várias fichas e alternar entre elas;
 *  - "Aguardando a Parte Diária": fichas de frota própria que o servidor ACEITOU e está guardando até a parte
 *    diária do caminhão no dia existir. Não há o que fazer com elas: entram sozinhas;
 *  - "Nova ficha".
 * A ficha gravada sai da tela (depois de enviada só muda no SIGA); a que ainda espera o envio vira uma linha.
 *
 * Ao abrir, com rede, renova as listas do SIGA e guarda as de hoje para usar sem sinal.
 */
export function CarreteiroSigaIndexRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogoObra = useCatalogo(obraId)
  const cat = useCatalogoCarreteiro(obraId)
  const modo = useModoCarreteiro(obraId)
  const fichas = useFichasCarreteiroSiga(obraId)
  const [preCarga, setPreCarga] = useState<PreCargaCarreteiro | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Frota própria: pergunta ao servidor como estão as fichas que ele guarda (uma vez, ao abrir a lista). Com o
  // módulo desligado só pergunta se o aparelho sabe de alguma esperando.
  const esperandoNoAparelho = fichas ? fichasEsperando(fichas.enviadas).length : 0
  const noServidor = useFichasPropriasNoServidor(
    obraId,
    fichas != null && (modo === 'simulacao' || modo === 'ligada' || esperandoNoAparelho > 0),
  )

  // Com o catálogo confirmado online, guarda os caminhões e os serviços de hoje (uma vez por dia por obra).
  const catalogoAoVivo = cat.source === 'live' && !cat.loading ? cat.catalogo : null
  useEffect(() => {
    if (!obraId) return
    let vivo = true
    void (async () => {
      const guardada = await lerCache<PreCargaCarreteiro>(chavePreCarga(obraId))
      if (!vivo) return
      setPreCarga(guardada?.value ?? null)
      if (!catalogoAoVivo) return
      // obras com ficha em andamento primeiro
      const emUso = (await db.draft_carreteiro_siga.where('obraId').equals(obraId).toArray())
        .map((d) => d.obraSigaId)
        .filter((id): id is number => id != null)
      if (!vivo) return
      setGuardando(true)
      const feita = await aquecerCarreteiroSiga(obraId, catalogoAoVivo, emUso)
      if (!vivo) return
      setGuardando(false)
      if (feita) setPreCarga(feita)
    })()
    return () => {
      vivo = false
    }
  }, [obraId, catalogoAoVivo])

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  // o módulo é das obras ligadas ao SIGA; nas outras as viagens são lançadas em "Viagens"
  if (catalogoObra && !catalogoObra.obra?.producao_externa) return <Navigate to="/" replace />

  const ligado = modo === 'simulacao' || modo === 'ligada'
  const drafts = fichas?.drafts ?? []
  const recusadas = fichas?.recusadas ?? []
  const aguardando = fichas?.aguardando ?? []
  const ultimaFalha = aguardando.find((f) => (f.retryCount ?? 0) > 0 && f.failureReason)
  const esperandoParteDiaria = esperandoParaALista(fichas?.enviadas ?? [], noServidor)
  const naoGravadas = naoGravadasParaALista(noServidor)
  const motivoSemNova = cat.recusa
    ? 'O SIGA não liberou o Carreteiro para o seu usuário'
    : modo === undefined
      ? 'Carregando…'
      : !ligado
        ? NAO_LIGADO
        : null

  function novaFicha() {
    useCarreteiroSigaStore.getState().nova(obraId!, obra?.codigo ?? '')
    navigate('/carreteiro-siga/step0')
  }

  async function abrirRascunho(d: DraftCarreteiroSiga) {
    const state = await carregarRascunho(d.id)
    if (!state) {
      // rascunho ilegível: sai da lista
      await excluirRascunho(d.id)
      return
    }
    useCarreteiroSigaStore.getState().loadFromState(state)
    navigate(
      state.obraSigaId != null && state.mveId != null
        ? '/carreteiro-siga/step1'
        : '/carreteiro-siga/step0',
    )
  }

  async function removerRascunho(d: DraftCarreteiroSiga) {
    if (
      !window.confirm(
        d.viagensCount > 0
          ? `Descartar esta ficha em andamento? ${contar(d.viagensCount, 'viagem será perdida', 'viagens serão perdidas')}.`
          : 'Descartar esta ficha em andamento?',
      )
    )
      return
    await excluirRascunho(d.id)
    // se era a ficha aberta, fecha: senão a próxima mudança gravaria o rascunho de novo
    const store = useCarreteiroSigaStore.getState()
    if (store.id === d.id) store.reset()
  }

  async function descartarRecusada(f: OutCarreteiroSiga) {
    const motivo = f.rejeicao?.message ?? f.failureReason ?? 'Recusada pelo servidor'
    const n = f.ficha.viagens.length
    if (
      !window.confirm(
        `Descartar esta ficha?\n\n${motivo}\n\n${contar(n, 'viagem será perdida', 'viagens serão perdidas')}.`,
      )
    )
      return
    await descartarFichaRecusada(f.id)
  }

  async function abrirRecusada(f: OutCarreteiroSiga) {
    // o que o administrador resolve (módulo desligado, usuário sem vínculo…): a mesma ficha vai de novo
    if (recusaPodeReenviar(f.rejeicao?.code)) {
      await reenviarFichaRecusada(f.id)
      return
    }
    if (!f.rejeicao?.corrigivel) return descartarRecusada(f)
    const state = await reabrirFichaRecusada(f.id)
    if (!state) {
      window.alert('Não foi possível reabrir esta ficha para correção. Ela só pode ser descartada.')
      return
    }
    useCarreteiroSigaStore.getState().loadFromState(state)
    navigate('/carreteiro-siga/step1')
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={() => navigate('/')} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Carreteiro</h1>
            <p className="truncate text-xs text-on-surface-dim">
              {contar(drafts.length, 'ficha', 'fichas')} em andamento · {obra?.codigo ?? '—'}
            </p>
          </div>
          <SyncStatusIndicator />
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-5 overflow-y-auto p-4 pb-32">
        {(modo === 'simulacao' || cat.recusa || (modo !== undefined && !ligado)) && (
          <div className="space-y-2">
            {modo === 'simulacao' && <AvisoSimulacao />}
            {modo !== undefined && !ligado && (
              <Aviso tom="warn">
                <p>{NAO_LIGADO}. Fale com o administrador.</p>
              </Aviso>
            )}
            {cat.recusa && (
              <Aviso tom="bad" titulo="O SIGA não liberou o Carreteiro">
                <p>{cat.recusa}</p>
              </Aviso>
            )}
          </div>
        )}

        {recusadas.length > 0 && (
          <section>
            <p className="rotulo mb-2 text-bad">Recusadas pelo servidor ({recusadas.length})</p>
            <ul className="space-y-2">
              {recusadas.map((f) => (
                <li key={f.id}>
                  <RecusadaCard
                    ficha={f}
                    onOpen={() => void abrirRecusada(f)}
                    onDelete={() => void descartarRecusada(f)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {naoGravadas.length > 0 && (
          <section data-testid="fichas-nao-gravadas">
            <p className="rotulo mb-2 text-bad">
              Frota própria: o servidor não conseguiu gravar ({naoGravadas.length})
            </p>
            <ul className="space-y-2">
              {naoGravadas.map((f) => (
                <li key={f.id}>
                  <FichaPropriaCard ficha={f} tom="bad" />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-on-surface-dim">
              Essas viagens precisam ser lançadas de novo (ou direto no SIGA).
            </p>
          </section>
        )}

        {drafts.length > 0 && (
          <section>
            <p className="rotulo mb-2">Em andamento</p>
            <ul className="space-y-2">
              {drafts.map((d) => (
                <li key={d.id}>
                  <RascunhoCard
                    rascunho={d}
                    onOpen={() => void abrirRascunho(d)}
                    onDelete={() => void removerRascunho(d)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {fichas == null ? (
          <p className="text-sm text-on-surface-dim">Carregando…</p>
        ) : drafts.length === 0 && recusadas.length === 0 ? (
          <p className="text-sm text-on-surface-dim">
            Nenhuma ficha em andamento.
            {motivoSemNova == null &&
              ' Toque em "Nova ficha" para lançar as viagens de um caminhão.'}
          </p>
        ) : null}

        {esperandoParteDiaria.length > 0 && (
          <section data-testid="fichas-aguardando-parte-diaria">
            <p className="rotulo mb-2 text-info">
              {ROTULO_AGUARDANDO} ({esperandoParteDiaria.length})
            </p>
            <ul className="space-y-2">
              {esperandoParteDiaria.map((f) => (
                <li key={f.id}>
                  <FichaPropriaCard ficha={f} tom="info" />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-on-surface-dim">
              Fichas de caminhão da frota própria já aceitas pelo servidor. Não há o que fazer aqui:
              as viagens entram sozinhas no SIGA quando a parte diária do caminhão for lançada (o
              número da ficha sai nessa hora).
            </p>
          </section>
        )}

        {aguardando.length > 0 && (
          <p role="status" className="text-xs text-on-surface-dim">
            {contar(aguardando.length, 'ficha gravada aguardando', 'fichas gravadas aguardando')} o
            envio.
            {ultimaFalha && (
              <span className="block">Última tentativa: {ultimaFalha.failureReason}</span>
            )}
          </p>
        )}

        <SituacaoDasListas
          cat={cat}
          preCarga={preCarga}
          guardando={guardando}
          mostrar={ligado && !cat.recusa}
        />
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          onClick={novaFicha}
          disabled={motivoSemNova != null}
          title={motivoSemNova ?? undefined}
          className="w-full gap-2"
        >
          <Plus className="h-5 w-5" />
          Nova ficha
        </Button>
      </div>
    </main>
  )
}

/** De onde vêm as listas do SIGA (agora ou do aparelho) e se o aparelho está pronto para trabalhar sem sinal. */
function SituacaoDasListas({
  cat,
  preCarga,
  guardando,
  mostrar,
}: {
  cat: ReturnType<typeof useCatalogoCarreteiro>
  preCarga: PreCargaCarreteiro | null
  guardando: boolean
  mostrar: boolean
}) {
  if (!mostrar) return null
  const deHoje = preCarga?.dt === hojeSP() ? preCarga : null
  return (
    <div className="space-y-1 text-xs text-on-surface-dim">
      {cat.loading && cat.source == null && <p>Buscando as listas do SIGA…</p>}
      {!cat.loading && cat.source === 'cache' && cat.fetchedAt != null && (
        <p className="text-warn">
          Sem rede: usando as listas do SIGA guardadas em {quandoGuardado(cat.fetchedAt)}.
        </p>
      )}
      {!cat.loading && cat.source == null && cat.error && (
        <p className="text-warn">
          Sem rede e sem as listas do SIGA neste aparelho. Conecte-se à internet para começar uma
          ficha.
        </p>
      )}
      {guardando ? (
        <p>Guardando os caminhões e os serviços de hoje para usar sem sinal…</p>
      ) : deHoje?.status === 'ok' ? (
        <p>
          Pronto para usar sem sinal: {contar(deHoje.caminhoes, 'caminhão', 'caminhões')} de{' '}
          {contar(deHoje.obras, 'obra', 'obras')}{' '}
          {plural(deHoje.caminhoes, 'guardado', 'guardados')} em {quandoGuardado(deHoje.at)}.
        </p>
      ) : deHoje?.status === 'parcial' ? (
        <p className="text-warn">
          A rede caiu ao guardar as listas de hoje. Sem sinal, só aparecem as obras e os caminhões
          que já foram abertos.
        </p>
      ) : null}
    </div>
  )
}

function rotuloCaminhao(prefixo: string | null, placa: string | null): string {
  if (prefixo == null) return placa ?? 'sem caminhão'
  return placa ? `${prefixo} · ${placa}` : prefixo
}

const SELO_TIPO = 'selo flex-shrink-0 bg-on-surface/10 text-on-surface-dim'

function RecusadaCard({
  ficha,
  onOpen,
  onDelete,
}: {
  ficha: OutCarreteiroSiga
  onOpen: () => void
  onDelete: () => void
}) {
  const corrigivel = ficha.rejeicao?.corrigivel ?? false
  const reenviavel = recusaPodeReenviar(ficha.rejeicao?.code)
  return (
    <div className="card-surface flex items-stretch overflow-hidden border-bad/60">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center text-left">
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="tabular font-medium text-on-surface">{dataBR(ficha.dt)}</p>
            <SeloEnvio status="REJEITADA" />
            <span className={SELO_TIPO}>{ficha.tipo === 'R' ? 'Rodoviária' : 'Urbana'}</span>
          </div>
          <p className="mt-1 truncate text-sm text-on-surface-dim">
            {rotuloCaminhao(ficha.mvePrefixo, ficha.mvePlaca)}
            {ficha.proprio ? ' (frota própria)' : ''} · {ficha.obraSigaNome || 'sem obra'}
          </p>
          <p className="tabular mt-1 text-sm text-on-surface">
            {contar(ficha.ficha.viagens.length, 'viagem', 'viagens')}
          </p>
          <p className="mt-1 text-xs text-bad">
            Motivo: {ficha.rejeicao?.message ?? ficha.failureReason ?? 'Recusada pelo servidor'}
            <span className="block">
              {reenviavel
                ? 'Quem resolve é o administrador. Depois, toque para enviar de novo.'
                : corrigivel
                  ? 'Toque para corrigir.'
                  : 'Não tem correção pelo app. Toque para descartar.'}
            </span>
          </p>
        </div>
        {(corrigivel || reenviavel) && (
          <ChevronRight className="mr-2 h-5 w-5 flex-shrink-0 text-on-surface-muted" aria-hidden />
        )}
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-on-surface-dim transition-colors hover:bg-bad/10 hover:text-bad"
        aria-label="Descartar ficha recusada"
      >
        <Trash2 className="h-5 w-5" />
      </button>
    </div>
  )
}

/** Ficha de frota própria que está no servidor: esperando a parte diária (info) ou encerrada sem gravar (bad). */
function FichaPropriaCard({ ficha, tom }: { ficha: FichaPropriaNaLista; tom: 'info' | 'bad' }) {
  const Icone = tom === 'info' ? Clock : AlertTriangle
  return (
    <div
      className={cn(
        'card-surface flex items-start gap-3 p-4',
        tom === 'bad' ? 'border-bad/60' : 'border-info/40',
      )}
    >
      <Icone
        className={cn('mt-0.5 h-5 w-5 flex-shrink-0', tom === 'bad' ? 'text-bad' : 'text-info')}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="tabular font-medium text-on-surface">{ficha.titulo}</p>
        <p className={cn('mt-1 text-xs', tom === 'bad' ? 'text-bad' : 'text-on-surface-dim')}>
          {tom === 'bad' ? 'Motivo: ' : 'O que falta: '}
          {ficha.detalhe}
        </p>
      </div>
    </div>
  )
}

function RascunhoCard({
  rascunho,
  onOpen,
  onDelete,
}: {
  rascunho: DraftCarreteiroSiga
  onOpen: () => void
  onDelete: () => void
}) {
  return (
    <div className="card-surface flex items-stretch overflow-hidden">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center text-left">
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="tabular font-medium text-on-surface">{dataBR(rascunho.dt)}</p>
            {rascunho.obraSigaId != null && (
              <span className={SELO_TIPO}>{rascunho.tipo === 'R' ? 'Rodoviária' : 'Urbana'}</span>
            )}
          </div>
          <p className="mt-1 truncate text-sm text-on-surface-dim">
            {rotuloCaminhao(rascunho.mvePrefixo, rascunho.mvePlaca)}
            {rascunho.mveProprio ? ' (frota própria)' : ''} · {rascunho.obraSigaNome || 'sem obra'}
          </p>
          <p className="tabular mt-1 text-sm text-on-surface">
            {contar(rascunho.viagensCount, 'viagem', 'viagens')}
            <span className="text-on-surface-dim"> · {haQuanto(rascunho.lastUpdatedAt)}</span>
          </p>
        </div>
        <ChevronRight className="mr-2 h-5 w-5 flex-shrink-0 text-on-surface-muted" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-on-surface-dim transition-colors hover:bg-bad/10 hover:text-bad"
        aria-label="Descartar ficha em andamento"
      >
        <Trash2 className="h-5 w-5" />
      </button>
    </div>
  )
}

function haQuanto(epochMs: number): string {
  const min = Math.floor((Date.now() - epochMs) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `há ${h} h`
  return `há ${contar(Math.floor(h / 24), 'dia', 'dias')}`
}
