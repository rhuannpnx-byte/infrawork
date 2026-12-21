import { useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import type { OutExecucao } from '@/core/db/entities'
import { cn } from '@/lib/cn'
import { pausarExecucao, retomarExecucao } from './execucaoRepo'
import {
  MOTIVO_FIM_DO_EXPEDIENTE,
  comPausaAutomatica,
  pausaAberta,
  relogio,
  tempoEfetivoMs,
} from './regras'
import { useRelogio } from './useExecucao'

/**
 * A faixa da tarefa em andamento, no alto da tela da tarefa: o cronômetro do tempo efetivo com "Pausar" (ou
 * "Retomar"), ou, na tarefa ainda não iniciada, o botão "Iniciar". Uma linha só, para caber na tela sem rolar.
 */
export function FaixaExecucao({
  execucao,
  fimExpediente,
  onIniciar,
  motivoParaNaoIniciar,
}: {
  /** null = a tarefa ainda não foi iniciada */
  execucao: OutExecucao | null
  fimExpediente: string
  onIniciar: () => void
  /** o que impede de iniciar (a equipe não lança por este aparelho) */
  motivoParaNaoIniciar?: string | null
}) {
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)
  const pausas = execucao ? comPausaAutomatica(execucao, Date.now(), fimExpediente) : []
  const pausada = execucao ? pausaAberta(pausas) : null
  const agora = useRelogio(!!execucao && !pausada)

  if (!execucao) {
    return (
      <div
        className="flex items-center gap-3 rounded-md border border-warn bg-warn/10 px-3 py-2"
        data-testid="faixa-execucao"
        data-situacao="nao-iniciada"
      >
        <p className="min-w-0 flex-1 text-sm font-medium text-on-surface">
          {motivoParaNaoIniciar ?? 'Toque em Iniciar ao começar o serviço.'}
        </p>
        <Button
          variant="primary"
          className="flex-shrink-0 gap-2"
          onClick={onIniciar}
          disabled={!!motivoParaNaoIniciar}
          data-testid="iniciar-tarefa"
        >
          <Play className="h-4 w-4" aria-hidden />
          Iniciar
        </Button>
      </div>
    )
  }

  const automatica = pausada?.motivo === MOTIVO_FIM_DO_EXPEDIENTE
  const tempo = relogio(tempoEfetivoMs({ ...execucao, pausas }, agora, fimExpediente))

  async function alternar() {
    if (!execucao || gravando) return
    setErro(null)
    setGravando(true)
    try {
      await (pausada ? retomarExecucao(execucao) : pausarExecucao(execucao))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      setGravando(false)
    }
  }

  return (
    <div
      className={cn(
        'rounded-md border px-3 py-2',
        pausada ? 'border-warn bg-warn/10' : 'border-ok/60 bg-ok/10',
      )}
      data-testid="faixa-execucao"
      data-situacao={pausada ? 'pausada' : 'andamento'}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-dim">
            {pausada ? (automatica ? 'Pausada no fim do expediente' : 'Pausada') : 'Em andamento'}
          </p>
          <p
            className="tabular text-xl font-bold leading-tight text-on-surface"
            role="timer"
            aria-label={`Tempo de execução: ${tempo}`}
            data-testid="tempo-da-tarefa"
          >
            {tempo}
          </p>
        </div>
        <Button
          variant={pausada ? 'primary' : 'outline'}
          className="flex-shrink-0 gap-2"
          onClick={() => void alternar()}
          disabled={gravando}
          data-testid={pausada ? 'retomar-tarefa' : 'pausar-tarefa'}
        >
          {pausada ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
          {pausada ? 'Retomar' : 'Pausar'}
        </Button>
      </div>
      {(erro || execucao.syncStatus === 'REJEITADA') && (
        <p role="alert" className="mt-1 text-sm text-bad" data-testid="erro-da-execucao">
          {erro ?? `O servidor recusou o tempo desta tarefa: ${execucao.failureReason ?? 'motivo não informado'}.`}
        </p>
      )}
    </div>
  )
}
