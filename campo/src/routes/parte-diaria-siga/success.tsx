import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useObra } from '@/core/db/daos'
import { db } from '@/core/db/dexie'
import type { SyncStatus } from '@/core/db/entities'
import type { PushSummary } from '@/core/sync/carreteiroSigaSync'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { SeloEnvio } from '@/features/common/SyncStatusIndicator'
import { ROTULO_ENVIO, TOM_ENVIO } from '@/features/common/rotulosEnvio'
import { recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import { dataBR } from '@/features/parteDiariaSiga/parteDiariaRegras'
import { reabrirParteRecusada } from '@/features/parteDiariaSiga/parteDiariaSigaRepo'
import { rotuloMve, useParteDiariaSigaStore } from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'

interface State {
  id?: string
  modulo?: 'MVE' | 'EPP' | null
  pushResult?: PushSummary | null
}

/** Sem o lançamento no banco local (tela aberta por um endereço antigo), vale o resultado do envio feito ao salvar. */
function situacaoDoEnvio(push: PushSummary | null | undefined): SyncStatus {
  if (push == null || push.failed > 0) return 'PENDING'
  if (push.rejected > 0) return 'REJEITADA'
  return push.accepted > 0 ? 'SYNCED' : 'PENDING'
}

/**
 * Parte diária salva: a tela mostra a situação real do envio, lida do lançamento no aparelho (gravada no SIGA,
 * simulada, aguardando rede ou recusada com o motivo), e acompanha se ela mudar com a tela aberta.
 */
export function ParteDiariaSigaSuccessRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const obra = useObra(session?.obraAtualId)
  const state = (useLocation().state ?? {}) as State
  const parte = useLiveQuery(
    async () => (state.id ? ((await db.out_parte_diaria_siga.get(state.id)) ?? null) : null),
    [state.id],
  )
  if (!authed) return <Navigate to="/login" replace />
  // ainda lendo o lançamento: não mostra uma situação que pode estar errada
  if (parte === undefined) return <main className="min-h-svh bg-bg-base" />

  const status: SyncStatus = parte?.syncStatus ?? situacaoDoEnvio(state.pushResult)
  const tom = ROTULO_ENVIO[status].tom
  const epp = (parte?.modulo ?? state.modulo) === 'EPP'
  const resposta = parte?.resposta ?? null
  const simulada = status === 'SYNCED' && resposta?.simulado === true
  const corrigivel = status === 'REJEITADA' && parte?.rejeicao?.corrigivel === true
  const linhas = parte?.mve?.linhas.length ?? 0
  // o servidor aceitou, mas usou um contrato de outro projeto (o equipamento não tem item no projeto da obra)
  const avisos = (resposta?.avisos ?? []).filter((a) => typeof a === 'string' && a !== '')
  // o que foi lançado, em poucas palavras
  const oQue = !parte
    ? null
    : epp && parte.epp
      ? `${rotuloMve(parte)} · ${dataBR(parte.epp.dtInicial)} a ${dataBR(parte.epp.dtFinal)}`
      : `${rotuloMve(parte)} · ${dataBR(parte.dt)} · ${contar(linhas, 'linha', 'linhas')}`
  const noAparelho = 'O lançamento está salvo no aparelho.'
  const valor =
    epp && typeof resposta?.valor === 'number'
      ? resposta.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
      : null

  const [Icone, titulo, texto] = simulada
    ? [
        CheckCircle2,
        'Parte diária simulada',
        'Conferida pelo SIGA. Nada foi gravado lá: a obra está em simulação.',
      ]
    : status === 'SYNCED'
      ? [
          CheckCircle2,
          'Parte diária gravada',
          `${epp ? 'O período foi gravado' : contar(linhas, 'linha gravada', 'linhas gravadas')} no SIGA. Para alterar ou excluir, use o SIGA.`,
        ]
      : status === 'REJEITADA'
        ? [
            AlertCircle,
            'Parte diária recusada',
            corrigivel
              ? `${noAparelho} O SIGA não aceitou. Corrija e salve de novo.`
              : recusaPodeReenviar(parte?.rejeicao?.code)
                ? `${noAparelho} O envio foi recusado por algo que o administrador resolve. Depois, envie de novo pela lista de partes diárias, sem redigitar.`
                : `${noAparelho} O SIGA não aceitou, e este motivo não tem correção pelo app.`,
          ]
        : status === 'FAILED'
          ? [
              AlertCircle,
              'Parte diária salva, envio com erro',
              `${noAparelho} O app tenta enviar de novo sozinho.`,
            ]
          : [
              Clock,
              'Parte diária salva no aparelho',
              `${noAparelho} Ainda não foi enviado: sai sozinho quando a rede voltar.`,
            ]

  async function corrigir() {
    if (!parte) return
    const reaberta = await reabrirParteRecusada(parte.id)
    if (!reaberta) return navigate('/parte-diaria-siga', { replace: true })
    useParteDiariaSigaStore.getState().loadFromState(reaberta)
    navigate('/parte-diaria-siga/step1', { replace: true })
  }

  function outroEquipamento() {
    if (!session?.obraAtualId) return navigate('/parte-diaria-siga', { replace: true })
    useParteDiariaSigaStore.getState().nova(session.obraAtualId, obra?.codigo ?? '')
    navigate('/parte-diaria-siga/step0', { replace: true })
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-bg-base p-6">
      <div
        className="w-full max-w-md text-center"
        data-testid="parte-diaria-situacao"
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
        {oQue && <p className="tabular mt-3 text-sm text-on-surface">{oQue}</p>}
        <p className="mt-2 text-sm text-on-surface-dim">{texto}</p>
        {status === 'SYNCED' && valor && (
          <p className="tabular mt-2 text-sm text-on-surface">
            {simulada ? `Se fosse gravado: valor de ${valor}.` : `Valor do período: ${valor}.`}
          </p>
        )}
        {status === 'SYNCED' && !epp && resposta?.chefeEquipeNome && (
          <p className="mt-2 text-sm text-on-surface">
            Chefe de equipe: {resposta.chefeEquipeNome}.
          </p>
        )}
        {status === 'SYNCED' && avisos.length > 0 && (
          <Aviso tom="warn" titulo="Confira o contrato" className="mt-4 text-left">
            {avisos.map((a) => (
              <p key={a}>{a}</p>
            ))}
          </Aviso>
        )}
        {(status === 'REJEITADA' || status === 'FAILED') && parte?.failureReason && (
          <p
            role="alert"
            className="mt-4 rounded-md border border-bad/40 bg-bad/10 px-4 py-3 text-left text-sm text-on-surface"
          >
            <span className="rotulo block text-bad">Motivo</span>
            {parte.failureReason}
          </p>
        )}
        {corrigivel && (
          <Button
            variant="primary"
            size="lg"
            onClick={() => void corrigir()}
            className="mt-8 w-full"
          >
            Corrigir a parte diária
          </Button>
        )}
        <Button
          variant={corrigivel ? 'outline' : 'primary'}
          size="lg"
          onClick={outroEquipamento}
          className={cn('w-full', corrigivel ? 'mt-3' : 'mt-8')}
        >
          Lançar outro equipamento
        </Button>
        <Button
          variant="outline"
          size="lg"
          onClick={() => navigate('/parte-diaria-siga', { replace: true })}
          className="mt-3 w-full"
        >
          Ver partes diárias
        </Button>
      </div>
    </main>
  )
}
