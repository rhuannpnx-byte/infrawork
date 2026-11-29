import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated } from '@/core/auth/SessionStore'
import { db } from '@/core/db/dexie'
import type { SyncStatus } from '@/core/db/entities'
import type { PushSummary } from '@/core/sync/carreteiroSigaSync'
import { SeloEnvio } from '@/features/common/SyncStatusIndicator'
import { recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import { ROTULO_ENVIO, TOM_ENVIO } from '@/features/common/rotulosEnvio'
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
  const tom = ROTULO_ENVIO[status].tom
  const n = ficha?.ficha.viagens.length ?? state.viagens ?? 0
  const resposta = ficha?.resposta ?? null
  const simulada = status === 'SYNCED' && resposta?.simulado === true
  const corrigivel = status === 'REJEITADA' && ficha?.rejeicao?.corrigivel === true
  const noAparelho = `${contar(n, 'viagem', 'viagens')} ${plural(n, 'salva', 'salvas')} no aparelho.`
  const numero = resposta?.numeroFicha ? `Ficha nº ${resposta.numeroFicha}` : null
  const valor =
    typeof resposta?.valorFicha === 'number'
      ? `valor de ${resposta.valorFicha.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
      : null
  const doSiga = [numero, valor].filter(Boolean).join(', ')

  const [Icone, titulo, texto] = simulada
    ? [
        CheckCircle2,
        'Ficha simulada',
        `${contar(n, 'viagem conferida', 'viagens conferidas')} pelo SIGA. Nada foi gravado lá: a obra está em simulação.`,
      ]
    : status === 'SYNCED'
      ? [
          CheckCircle2,
          'Ficha gravada',
          `${contar(n, 'viagem gravada', 'viagens gravadas')} no SIGA. Para alterar ou excluir, use o SIGA.`,
        ]
      : status === 'REJEITADA'
        ? [
            AlertCircle,
            'Ficha recusada',
            corrigivel
              ? `${noAparelho} O SIGA não aceitou a ficha. Corrija e salve de novo.`
              : recusaPodeReenviar(ficha?.rejeicao?.code)
                ? `${noAparelho} O envio foi recusado por algo que o administrador resolve. Depois, envie de novo pela lista de fichas, sem redigitar.`
                : `${noAparelho} O SIGA não aceitou a ficha, e este motivo não tem correção pelo app.`,
          ]
        : status === 'FAILED'
          ? [
              AlertCircle,
              'Ficha salva, envio com erro',
              `${noAparelho} O app tenta enviar de novo sozinho.`,
            ]
          : [
              Clock,
              'Ficha salva no aparelho',
              `${noAparelho} Ainda não foi enviada: sai sozinha quando a rede voltar.`,
            ]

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
      >
        <Icone className={cn('mx-auto h-20 w-20', TOM_ENVIO[tom].texto)} aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold text-on-surface">{titulo}</h1>
        {/* na simulada o título já diz tudo: "Enviado" ao lado de "nada foi gravado" confundiria */}
        {!simulada && (
          <div className="mt-3 flex justify-center">
            <SeloEnvio status={status} />
          </div>
        )}
        <p className="mt-3 text-sm text-on-surface-dim">{texto}</p>
        {status === 'SYNCED' && doSiga && (
          <p className="tabular mt-2 text-sm text-on-surface">
            {simulada ? `Se fosse gravada: ${doSiga}.` : `${doSiga}.`}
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
