import { useCallback } from 'react'
import type { OutExecucao } from '@/core/db/entities'
import { finalizarExecucao, iniciarExecucao, type InicioDaTarefa } from './execucaoRepo'
import { FIM_DO_EXPEDIENTE, type TarefaRef } from './regras'
import { useExecucaoDaTarefa, useExecucoesDaObra, useRenovarExecucoes } from './useExecucao'

export interface ExecucaoDaTela {
  /** a obra registra o tempo de execução (a capacidade da empresa): a tela mostra o cronômetro */
  ligado: boolean
  fimExpediente: string
  /** a execução aberta da tarefa (null = ainda não iniciada) */
  execucao: OutExecucao | null
  /** inicia a tarefa com o que a tela já sabe dela (ou devolve a que está aberta); null = a obra não registra */
  iniciar: (extra?: Partial<InicioDaTarefa>) => Promise<OutExecucao | null>
  /** encerra a execução aberta, se houver (o "Concluir" da tarefa) */
  finalizar: () => Promise<void>
}

/**
 * A execução de uma tarefa na tela dela. `inicio` diz como a tarefa começa (a equipe, o serviço, o km que o item já
 * traz); null = a tela ainda não tem os dados para iniciar (a equipe não lança por este aparelho).
 */
export function useExecucaoDaTela(
  obraId: string | null | undefined,
  tarefa: TarefaRef | null,
  inicio: InicioDaTarefa | null,
): ExecucaoDaTela {
  const execucoes = useExecucoesDaObra(obraId)
  useRenovarExecucoes(obraId)
  const execucao = useExecucaoDaTarefa(execucoes, tarefa) ?? null
  const ligado = !!execucoes?.ligado

  const iniciar = useCallback(
    async (extra?: Partial<InicioDaTarefa>) => {
      if (!ligado) return null
      if (execucao) return execucao
      if (!inicio) return null
      return iniciarExecucao({ ...inicio, ...extra })
    },
    [ligado, execucao, inicio],
  )

  const finalizar = useCallback(async () => {
    if (execucao) await finalizarExecucao(execucao)
  }, [execucao])

  return { ligado, fimExpediente: execucoes?.fimExpediente ?? FIM_DO_EXPEDIENTE, execucao, iniciar, finalizar }
}
