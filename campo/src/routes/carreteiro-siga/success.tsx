import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertCircle, CheckCircle2, Clock, type LucideIcon } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated } from '@/core/auth/SessionStore'
import { db } from '@/core/db/dexie'
import type { SyncStatus } from '@/core/db/entities'
import type { PushSummary } from '@/core/sync/carreteiroSigaSync'
import { SeloEnvio } from '@/features/common/SyncStatusIndicator'
import {
  ROTULO_AGUARDANDO,
  TEXTO_DA_ESPERA,
  aguardaParteDiaria,
  oQueAconteceria,
  oQueFalta,
} from '@/features/carreteiroSiga/frotaPropria'
import { recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import { ROTULO_ENVIO, TOM_ENVIO, type TomEnvio } from '@/features/common/rotulosEnvio'
import { reabrirFichaRecusada } from '@/features/carreteiroSiga/carreteiroSigaRepo'
import { useCarreteiroSigaStore } from '@/features/carreteiroSiga/carreteiroSigaStore'
import { cn } from '@/lib/cn'
import { contar, plural } from '@/lib/texto'

interface State {
  fichaId?: string
  viagens?: number
  pushResult?: PushSummary | null
}

/** Sem a ficha no banco local (tela aberta por um endereço antigo), vale o resultado do envio feito ao salvar. */
function situacaoDoEnvio(push: PushSummary | null | undefined): SyncStatus {
  if (push == null || push.failed > 0) return 'PENDING'
  if (push.rejected > 0) return 'REJEITADA'
  return push.accepted > 0 ? 'SYNCED' : 'PENDING'
}

/**
 * Ficha salva: a tela mostra a situação real do envio, lida da ficha no aparelho (gravada no SIGA, simulada,
 * aguardando rede ou recusada com o motivo), e acompanha se ela mudar com a tela aberta.
 *
 * Caminhão da frota própria sem a parte diária do dia: o servidor ACEITOU a ficha e a está guardando. A tela diz
 * "Aguardando a Parte Diária" e o que falta; não é recusa e a ficha não volta para a fila.
 */
export function CarreteiroSigaSuccessRoute() {
  const authed = useIsAuthenticated()
  const navigate = useNavigate()
  const state = (useLocation().state ?? {}) as State
  const ficha = useLiveQuery(
    async () =>
      state.fichaId ? ((await db.out_carreteiro_siga.get(state.fichaId)) ?? null) : null,
    [state.fichaId],
  )
  if (!authed) return <Navigate to="/login" replace />
  // ainda lendo a ficha: não mostra uma situação que pode estar errada
  if (ficha === undefined) return <main className="min-h-svh bg-bg-base" />

  const status: SyncStatus = ficha?.syncStatus ?? situacaoDoEnvio(state.pushResult)
  const n = ficha?.ficha.viagens.length ?? state.viagens ?? 0
  const resposta = ficha?.resposta ?? null
  const enviada = status === 'SYNCED'
  const simulada = enviada && resposta?.simulado === true
  // frota própria: guardada no servidor até a parte diária do dia existir
  const esperando = enviada && aguardaParteDiaria(resposta)
  // a espera terminou sem gravar (o app soube ao perguntar ao servidor)
  const naoGravada = enviada && !simulada && !esperando ? (resposta?.naoGravada ?? null) : null
  const corrigivel = status === 'REJEITADA' && ficha?.rejeicao?.corrigivel === true
  const noAparelho = `${contar(n, 'viagem', 'viagens')} ${plural(n, 'salva', 'salvas')} no aparelho.`
  const numero = resposta?.numeroFicha ? `Ficha nº ${resposta.numeroFicha}` : null
  const valor =
    typeof resposta?.valorFicha === 'number'
      ? `valor de ${resposta.valorFicha.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
      : null
  const doSiga = [numero, valor].filter(Boolean).join(', ')

  const situacao = ((): { Icone: LucideIcon; tom: TomEnvio; titulo: string; texto: string } => {
    if (simulada)
      return {
        Icone: CheckCircle2,
        tom: 'ok',
        titulo: 'Ficha simulada',
        texto: `${contar(n, 'viagem conferida', 'viagens conferidas')} pelo SIGA. Nada foi gravado lá: a obra está em simulação.`,
      }
    if (esperando)
      return {
        Icone: Clock,
        tom: 'info',
        titulo: ROTULO_AGUARDANDO,
        texto: `${contar(n, 'viagem aceita', 'viagens aceitas')} pelo servidor. ${TEXTO_DA_ESPERA}`,
      }
    if (naoGravada)
      return {
        Icone: AlertCircle,
        tom: 'bad',
        titulo: 'Ficha não gravada',
        texto:
          'O servidor guardou a ficha à espera da parte diária e não conseguiu gravar. As viagens precisam ser lançadas de novo (ou direto no SIGA).',
      }
    if (enviada)
      return {
        Icone: CheckCircle2,
        tom: 'ok',
        titulo: 'Ficha gravada',
        texto:
          resposta?.proprio === true
            ? `${contar(n, 'viagem gravada', 'viagens gravadas')} no SIGA, na parte diária do caminhão. Para alterar ou excluir, use o SIGA.`
            : `${contar(n, 'viagem gravada', 'viagens gravadas')} no SIGA. Para alterar ou excluir, use o SIGA.`,
      }
    if (status === 'REJEITADA')
      return {
        Icone: AlertCircle,
        tom: 'bad',
        titulo: 'Ficha recusada',
        texto: corrigivel
          ? `${noAparelho} O SIGA não aceitou a ficha. Corrija e salve de novo.`
          : recusaPodeReenviar(ficha?.rejeicao?.code)
            ? `${noAparelho} O envio foi recusado por algo que o administrador resolve. Depois, envie de novo pela lista de fichas, sem redigitar.`
            : `${noAparelho} O SIGA não aceitou a ficha, e este motivo não tem correção pelo app.`,
      }
    if (status === 'FAILED')
      return {
        Icone: AlertCircle,
        tom: 'bad',
        titulo: 'Ficha salva, envio com erro',
        texto: `${noAparelho} O app tenta enviar de novo sozinho.`,
      }
    return {
      Icone: Clock,
      tom: ROTULO_ENVIO[status].tom,
      titulo: 'Ficha salva no aparelho',
      texto: `${noAparelho} Ainda não foi enviada: sai sozinha quando a rede voltar.`,
    }
  })()
  const { Icone } = situacao
  // em simulação nada fica esperando: a resposta só diz o que aconteceria com a ficha do caminhão próprio
  const aconteceria = simulada ? oQueAconteceria(resposta) : null

  async function corrigir() {
    if (!ficha) return
    const reaberta = await reabrirFichaRecusada(ficha.id)
    if (!reaberta) return navigate('/carreteiro-siga', { replace: true })
    useCarreteiroSigaStore.getState().loadFromState(reaberta)
    navigate('/carreteiro-siga/step1', { replace: true })
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-bg-base p-6">
      <div
        className="w-full max-w-md text-center"
        data-testid="ficha-carreteiro-situacao"
        data-status={status}
        data-simulada={simulada || undefined}
        data-aguardando={esperando || undefined}
      >
        <Icone className={cn('mx-auto h-20 w-20', TOM_ENVIO[situacao.tom].texto)} aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold text-on-surface">{situacao.titulo}</h1>
        {/* na simulada o título já diz tudo: "Enviado" ao lado de "nada foi gravado" confundiria; na que o servidor
            não conseguiu gravar, também */}
        {!simulada && !naoGravada && (
          <div className="mt-3 flex justify-center">
            <SeloEnvio status={status} />
          </div>
        )}
        <p className="mt-3 text-sm text-on-surface-dim">{situacao.texto}</p>
        {enviada && !esperando && !naoGravada && doSiga && (
          <p className="tabular mt-2 text-sm text-on-surface">
            {simulada ? `Se fosse gravada: ${doSiga}.` : `${doSiga}.`}
          </p>
        )}
        {aconteceria && <p className="mt-2 text-sm text-on-surface">{aconteceria}</p>}
        {esperando && (
          <p
            role="status"
            className="mt-4 rounded-md border border-info/40 bg-info/10 px-4 py-3 text-left text-sm text-on-surface"
          >
            <span className="rotulo block text-info">O que falta</span>
            {oQueFalta(resposta)}
          </p>
        )}
        {naoGravada && (
          <p
            role="alert"
            className="mt-4 rounded-md border border-bad/40 bg-bad/10 px-4 py-3 text-left text-sm text-on-surface"
          >
            <span className="rotulo block text-bad">Motivo</span>
            {naoGravada}
          </p>
        )}
        {(status === 'REJEITADA' || status === 'FAILED') && ficha?.failureReason && (
          <p
            role="alert"
            className="mt-4 rounded-md border border-bad/40 bg-bad/10 px-4 py-3 text-left text-sm text-on-surface"
          >
            <span className="rotulo block text-bad">Motivo</span>
            {ficha.failureReason}
          </p>
        )}
        {corrigivel && (
          <Button
            variant="primary"
            size="lg"
            onClick={() => void corrigir()}
            className="mt-8 w-full"
          >
            Corrigir a ficha
          </Button>
        )}
        <Button
          variant={corrigivel ? 'outline' : 'primary'}
          size="lg"
          onClick={() => navigate('/carreteiro-siga', { replace: true })}
          className={cn('w-full', corrigivel ? 'mt-3' : 'mt-8')}
        >
          Ver fichas
        </Button>
      </div>
    </main>
  )
}
