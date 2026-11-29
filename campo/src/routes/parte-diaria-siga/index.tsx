import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useObra, usePartesDiariasSiga } from '@/core/db/daos'
import type { DraftParteDiariaSiga, OutParteDiariaSiga } from '@/core/db/entities'
import { SeloEnvio, SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import { AvisoSimulacaoPD, PARTE_DIARIA_NAO_LIGADA } from '@/features/parteDiariaSiga/avisos'
import {
  carregarRascunho,
  excluirRascunho,
} from '@/features/parteDiariaSiga/draftParteDiariaSigaRepo'
import {
  chavePreCarga,
  lerCache,
  quandoGuardado,
} from '@/features/parteDiariaSiga/parteDiariaCache'
import {
  aquecerParteDiariaSiga,
  preCargaVale,
  type PreCargaParteDiaria,
} from '@/features/parteDiariaSiga/parteDiariaOffline'
import { dataBR, datasPermitidas, hojeSP } from '@/features/parteDiariaSiga/parteDiariaRegras'
import {
  descartarParteRecusada,
  reabrirParteRecusada,
  reenviarParteRecusada,
} from '@/features/parteDiariaSiga/parteDiariaSigaRepo'
import {
  rotuloMve,
  useParteDiariaSigaStore,
  type ParteDiariaSigaState,
} from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import { useModoParteDiaria } from '@/features/parteDiariaSiga/useParteDiariaSiga'
import { contar, plural } from '@/lib/texto'

/** O que a pré-carga disse ao abrir a lista (a situação das listas do SIGA no aparelho). */
interface SituacaoPreCarga {
  guardada: PreCargaParteDiaria | null
  guardando: boolean
  /** o servidor recusou (usuário sem vínculo com o SIGA, sem permissão…) */
  recusa: string | null
  semRede: boolean
}

const SEM_PRE_CARGA: SituacaoPreCarga = {
  guardada: null,
  guardando: false,
  recusa: null,
  semRede: false,
}

/**
 * Parte Diária (obra ligada ao SIGA): máquinas e veículos por horímetro e equipamentos de pequeno porte por período.
 * A lista do módulo:
 *  - "Recusadas pelo servidor": lançamentos que o SIGA não aceitou. Não são reenviados. Tocar reabre como rascunho,
 *    com o erro marcado; recusa sem correção só pode ser descartada; a que o administrador resolve vai de novo;
 *  - "Em andamento": os rascunhos (um por equipamento, vários em paralelo);
 *  - "Nova parte diária".
 * O lançamento gravado sai da tela (depois de enviado só muda no SIGA); o que ainda espera o envio vira uma linha.
 *
 * Ao abrir, com rede, guarda no aparelho o que o módulo precisa para trabalhar sem sinal hoje.
 */
export function ParteDiariaSigaIndexRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogoObra = useCatalogo(obraId)
  const modo = useModoParteDiaria(obraId)
  const partes = usePartesDiariasSiga(obraId)
  const [pre, setPre] = useState<SituacaoPreCarga>(SEM_PRE_CARGA)
  const ligado = modo === 'simulacao' || modo === 'ligada'

  // Com o módulo ligado, guarda os equipamentos, as obras, os serviços e o resumo do dia (no máximo a cada meia hora).
  useEffect(() => {
    if (!obraId || !ligado) {
      setPre(SEM_PRE_CARGA)
      return
    }
    let vivo = true
    void (async () => {
      const guardada = (await lerCache<PreCargaParteDiaria>(chavePreCarga(obraId)))?.value ?? null
      if (!vivo) return
      // só diz que está buscando quando vai mesmo consultar o SIGA (a última ainda pode valer)
      setPre({ ...SEM_PRE_CARGA, guardada, guardando: !preCargaVale(guardada) })
      const r = await aquecerParteDiariaSiga(obraId)
      if (!vivo) return
      setPre({
        guardada: r.situacao === 'feita' || r.situacao === 'em_dia' ? r.resumo : guardada,
        guardando: false,
        recusa: r.situacao === 'recusada' ? r.mensagem : null,
        semRede: r.situacao === 'sem_rede',
      })
    })()
    return () => {
      vivo = false
    }
  }, [obraId, ligado])

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  // o módulo é das obras ligadas ao SIGA
  if (catalogoObra && !catalogoObra.obra?.producao_externa) return <Navigate to="/" replace />

  const drafts = partes?.drafts ?? []
  const recusadas = partes?.recusadas ?? []
  const aguardando = partes?.aguardando ?? []
  const ultimaFalha = aguardando.find((f) => (f.retryCount ?? 0) > 0 && f.failureReason)
  const motivoSemNova = pre.recusa
    ? 'O SIGA não liberou a Parte Diária para o seu usuário'
    : modo === undefined
      ? 'Carregando…'
      : !ligado
        ? PARTE_DIARIA_NAO_LIGADA
        : null

  function nova() {
    useParteDiariaSigaStore.getState().nova(obraId!, obra?.codigo ?? '')
    navigate('/parte-diaria-siga/step0')
  }

  async function abrirRascunho(d: DraftParteDiariaSiga) {
    const state = await carregarRascunho(d.id)
    if (!state) {
      // rascunho ilegível: sai da lista
      await excluirRascunho(d.id)
      return
    }
    abrir(state)
  }

  /**
   * Abre o lançamento no passo certo. O app lança hoje e ontem (e o período de EPP tem o dia de hoje como
   * referência): lançamento de data mais antiga volta para o passo 1, onde a data passa a ser a de hoje e as
   * linhas, que eram daquele dia, saem. Por isso pergunta antes.
   */
  function abrir(state: ParteDiariaSigaState) {
    const hoje = hojeSP()
    const dataVale =
      state.modulo === 'EPP' ? state.dt === hoje : datasPermitidas(hoje).includes(state.dt)
    if (
      !dataVale &&
      state.linhas.length > 0 &&
      !window.confirm(
        `Este lançamento é de ${dataBR(state.dt)}, e o app só lança o dia de hoje e o anterior.\n\n` +
          `Abrir com a data de hoje? ${plural(state.linhas.length, 'A linha lançada será apagada', 'As linhas lançadas serão apagadas')}.`,
      )
    )
      return
    useParteDiariaSigaStore.getState().loadFromState(state)
    navigate(
      state.mveId != null && dataVale ? '/parte-diaria-siga/step1' : '/parte-diaria-siga/step0',
    )
  }

  async function removerRascunho(d: DraftParteDiariaSiga) {
    if (
      !window.confirm(
        d.modulo !== 'EPP' && d.linhasCount > 0
          ? `Descartar esta parte diária em andamento? ${contar(d.linhasCount, 'linha será perdida', 'linhas serão perdidas')}.`
          : 'Descartar esta parte diária em andamento?',
      )
    )
      return
    await excluirRascunho(d.id)
    // se era o lançamento aberto, fecha: senão a próxima mudança gravaria o rascunho de novo
    const store = useParteDiariaSigaStore.getState()
    if (store.id === d.id) store.reset()
  }

  async function descartarRecusada(f: OutParteDiariaSiga) {
    const motivo = f.rejeicao?.message ?? f.failureReason ?? 'Recusada pelo servidor'
    if (!window.confirm(`Descartar esta parte diária?\n\n${motivo}\n\nO lançamento será perdido.`))
      return
    await descartarParteRecusada(f.id)
  }

  async function abrirRecusada(f: OutParteDiariaSiga) {
    // o que o administrador resolve (módulo desligado, usuário sem vínculo…): o mesmo lançamento vai de novo
    if (recusaPodeReenviar(f.rejeicao?.code)) {
      await reenviarParteRecusada(f.id)
      return
    }
    if (!f.rejeicao?.corrigivel) return descartarRecusada(f)
    const state = await reabrirParteRecusada(f.id)
    if (!state) {
      window.alert(
        'Não foi possível reabrir esta parte diária para correção. Ela só pode ser descartada.',
      )
      return
    }
    abrir(state)
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={() => navigate('/')} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Parte Diária</h1>
            <p className="truncate text-xs text-on-surface-dim">
              {contar(drafts.length, 'parte diária', 'partes diárias')} em andamento ·{' '}
              {obra?.codigo ?? '—'}
            </p>
          </div>
          <SyncStatusIndicator />
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-5 overflow-y-auto p-4 pb-32">
        {(modo === 'simulacao' || pre.recusa || (modo !== undefined && !ligado)) && (
          <div className="space-y-2">
            {modo === 'simulacao' && <AvisoSimulacaoPD />}
            {modo !== undefined && !ligado && (
              <Aviso tom="warn">
                <p>{PARTE_DIARIA_NAO_LIGADA}. Fale com o administrador.</p>
              </Aviso>
            )}
            {pre.recusa && (
              <Aviso tom="bad" titulo="O SIGA não liberou a Parte Diária">
                <p>{pre.recusa}</p>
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
                    parte={f}
                    onOpen={() => void abrirRecusada(f)}
                    onDelete={() => void descartarRecusada(f)}
                  />
                </li>
              ))}
            </ul>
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

        {partes == null ? (
          <p className="text-sm text-on-surface-dim">Carregando…</p>
        ) : drafts.length === 0 && recusadas.length === 0 ? (
          <p className="text-sm text-on-surface-dim">
            Nenhuma parte diária em andamento.
            {motivoSemNova == null &&
              ' Toque em "Nova parte diária" para lançar o dia de uma máquina ou o período de um equipamento de pequeno porte.'}
          </p>
        ) : null}

        {aguardando.length > 0 && (
          <p role="status" className="text-xs text-on-surface-dim">
            {contar(
              aguardando.length,
              'parte diária gravada aguardando',
              'partes diárias gravadas aguardando',
            )}{' '}
            o envio.
            {ultimaFalha && (
              <span className="block">Última tentativa: {ultimaFalha.failureReason}</span>
            )}
          </p>
        )}

        {ligado && !pre.recusa && <SituacaoDasListas pre={pre} />}
      </div>

      <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
        <Button
          variant="primary"
          size="lg"
          onClick={nova}
          disabled={motivoSemNova != null}
          title={motivoSemNova ?? undefined}
          className="w-full gap-2"
        >
          <Plus className="h-5 w-5" />
          Nova parte diária
        </Button>
      </div>
    </main>
  )
}

/** Se o aparelho está pronto para trabalhar sem sinal e de quando são as listas do SIGA guardadas. */
function SituacaoDasListas({ pre }: { pre: SituacaoPreCarga }) {
  const g = pre.guardada
  const deHoje = g?.dt === hojeSP() ? g : null
  return (
    <div className="space-y-1 text-xs text-on-surface-dim">
      {pre.guardando && !g && <p>Buscando as listas do SIGA…</p>}
      {pre.guardando && g && <p>Atualizando as listas do SIGA guardadas no aparelho…</p>}
      {!pre.guardando && pre.semRede && g && (
        <p className="text-warn">
          Sem rede: usando as listas do SIGA guardadas em {quandoGuardado(g.at)}.
        </p>
      )}
      {!pre.guardando && pre.semRede && !g && (
        <p className="text-warn">
          Sem rede e sem as listas do SIGA neste aparelho. Conecte-se à internet para começar uma
          parte diária.
        </p>
      )}
      {!pre.guardando && !pre.semRede && deHoje?.status === 'ok' && (
        <p>
          Pronto para usar sem sinal: {contar(deHoje.mves, 'equipamento', 'equipamentos')} e{' '}
          {contar(deHoje.obras, 'obra', 'obras')} {plural(deHoje.mves, 'guardado', 'guardados')} em{' '}
          {quandoGuardado(deHoje.at)}.
        </p>
      )}
      {!pre.guardando && !pre.semRede && deHoje?.status === 'parcial' && (
        <p className="text-warn">
          A rede caiu ao guardar os dados de hoje. Sem sinal, os equipamentos que ainda não foram
          abertos aparecem sem os bloqueios do SIGA (conferidos no envio).
        </p>
      )}
    </div>
  )
}

const SELO_MODULO = 'selo flex-shrink-0 bg-on-surface/10 text-on-surface-dim'
const nomeDoModulo = (m: 'MVE' | 'EPP' | null): string | null =>
  m === 'EPP' ? 'Pequeno porte' : m === 'MVE' ? 'Horímetro' : null

function resumoDaFila(p: OutParteDiariaSiga): string {
  if (p.modulo === 'EPP' && p.epp) return `${dataBR(p.epp.dtInicial)} a ${dataBR(p.epp.dtFinal)}`
  return contar(p.mve?.linhas.length ?? 0, 'linha', 'linhas')
}

function RecusadaCard({
  parte,
  onOpen,
  onDelete,
}: {
  parte: OutParteDiariaSiga
  onOpen: () => void
  onDelete: () => void
}) {
  const corrigivel = parte.rejeicao?.corrigivel ?? false
  const reenviavel = recusaPodeReenviar(parte.rejeicao?.code)
  const modulo = nomeDoModulo(parte.modulo)
  return (
    <div className="card-surface flex items-stretch overflow-hidden border-bad/60">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center text-left">
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="tabular font-medium text-on-surface">{dataBR(parte.dt)}</p>
            <SeloEnvio status="REJEITADA" />
            {modulo && <span className={SELO_MODULO}>{modulo}</span>}
          </div>
          <p className="mt-1 truncate text-sm text-on-surface-dim">{rotuloMve(parte)}</p>
          <p className="tabular mt-1 text-sm text-on-surface">{resumoDaFila(parte)}</p>
          <p className="mt-1 text-xs text-bad">
            Motivo: {parte.rejeicao?.message ?? parte.failureReason ?? 'Recusada pelo servidor'}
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
        aria-label="Descartar parte diária recusada"
      >
        <Trash2 className="h-5 w-5" />
      </button>
    </div>
  )
}

function RascunhoCard({
  rascunho,
  onOpen,
  onDelete,
}: {
  rascunho: DraftParteDiariaSiga
  onOpen: () => void
  onDelete: () => void
}) {
  const modulo = nomeDoModulo(rascunho.modulo)
  return (
    <div className="card-surface flex items-stretch overflow-hidden">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center text-left">
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="tabular font-medium text-on-surface">{dataBR(rascunho.dt)}</p>
            {modulo && <span className={SELO_MODULO}>{modulo}</span>}
          </div>
          <p className="mt-1 truncate text-sm text-on-surface-dim">{rotuloMve(rascunho)}</p>
          <p className="tabular mt-1 text-sm text-on-surface">
            {rascunho.modulo === 'EPP'
              ? rascunho.linhasCount > 0
                ? 'Período em preenchimento'
                : 'Período ainda sem datas'
              : contar(rascunho.linhasCount, 'linha', 'linhas')}
            <span className="text-on-surface-dim"> · {haQuanto(rascunho.lastUpdatedAt)}</span>
          </p>
        </div>
        <ChevronRight className="mr-2 h-5 w-5 flex-shrink-0 text-on-surface-muted" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-on-surface-dim transition-colors hover:bg-bad/10 hover:text-bad"
        aria-label="Descartar parte diária em andamento"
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
