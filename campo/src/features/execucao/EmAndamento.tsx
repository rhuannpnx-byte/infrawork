import { useId } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, Pause, Play } from 'lucide-react'
import type { OutExecucao } from '@/core/db/entities'
import { cn } from '@/lib/cn'
import {
  MOTIVO_FIM_DO_EXPEDIENTE,
  comPausaAutomatica,
  pausaAberta,
  relogio,
  telaDaExecucao,
  tempoEfetivoMs,
} from './regras'
import { useRelogio } from './useExecucao'

/**
 * "Em andamento", no alto da entrada do app: as tarefas iniciadas e ainda não finalizadas (as deste aparelho e as
 * abertas em outro), com o cronômetro. Tocar abre a tarefa para lançar, fotografar, pausar ou finalizar.
 */
export function EmAndamento({
  execucoes,
  fimExpediente,
  comEquipe,
}: {
  execucoes: OutExecucao[]
  fimExpediente: string
  /** a conta vê mais de uma equipe (o encarregado): o cartão diz de qual é */
  comEquipe: boolean
}) {
  const navigate = useNavigate()
  const titulo = useId()
  const agora = useRelogio(execucoes.length > 0)
  if (execucoes.length === 0) return null
  return (
    <section aria-labelledby={titulo} data-testid="em-andamento">
      <h2 id={titulo} className="rotulo tabular">
        Em andamento · {execucoes.length}
      </h2>
      <ul className="mt-1 space-y-2">
        {execucoes.map((e) => {
          const pausas = comPausaAutomatica(e, agora, fimExpediente)
          const pausada = pausaAberta(pausas)
          const tempo = relogio(tempoEfetivoMs({ ...e, pausas }, agora, fimExpediente))
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => navigate(telaDaExecucao(e), { state: { origem: '/' } })}
                data-testid="tarefa-em-andamento"
                data-situacao={pausada ? 'pausada' : 'andamento'}
                className={cn(
                  'flex min-h-[56px] w-full items-center gap-3 rounded-md border px-3 py-2 text-left active:bg-bg-elevated',
                  pausada ? 'border-warn bg-warn/10' : 'border-ok/60 bg-ok/10',
                )}
              >
                {pausada ? (
                  <Pause className="h-5 w-5 flex-shrink-0 text-warn" aria-hidden />
                ) : (
                  <Play className="h-5 w-5 flex-shrink-0 text-ok" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-on-surface">{e.rotulo}</span>
                  <span className="tabular block truncate text-sm text-on-surface-dim">
                    {[
                      comEquipe ? e.equipeNome : null,
                      e.localTexto,
                      pausada
                        ? pausada.motivo === MOTIVO_FIM_DO_EXPEDIENTE
                          ? 'pausada no fim do expediente'
                          : 'pausada'
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'em andamento'}
                  </span>
                </span>
                <span className="tabular flex-shrink-0 text-base font-bold text-on-surface" aria-label={`Tempo: ${tempo}`}>
                  {tempo}
                </span>
                <ChevronRight className="h-5 w-5 flex-shrink-0 text-on-surface-dim" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
