/**
 * O que a página "Tempo de execução" lê (`execucoes_do_periodo`: as tarefas iniciadas no app no período, com os
 * tempos, as pausas e a produção ligada) e o que o escritório grava: `execucao_ajustar` (acerta o início, o fim e as
 * pausas) e `execucao_excluir`. Com o dia de hoje no período, a consulta se renova a cada minuto.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerExecucoes, paraEnvio, type ExecucoesDoPeriodo, type FormAjuste } from './calculo'

export function useExecucoesDoPeriodo(
  obraId: string | null | undefined,
  de: string | null,
  ate: string | null,
  aoVivo: boolean
): UseQueryResult<ExecucoesDoPeriodo> {
  return useQuery({
    queryKey: ['conserva', 'execucoes', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    refetchInterval: aoVivo ? 60_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('execucoes_do_periodo', {
        _obra_id: obraId!,
        _de: de!,
        _ate: ate!
      })
      if (error) throw error
      return lerExecucoes(data)
    }
  })
}

/** Acerta os horários de uma tarefa (o início, o fim e as pausas). Fica marcado quem ajustou. */
export function useAjustarExecucao(): UseMutationResult<
  unknown,
  Error,
  { id: string; form: FormAjuste }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, form }) => {
      const { data, error } = await supabase.rpc('execucao_ajustar', {
        _id: id,
        _dados: paraEnvio(form)
      })
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['conserva', 'execucoes'] })
  })
}

/** Exclui o tempo de uma tarefa (iniciada por engano). A produção e as fotos lançadas continuam. */
export function useExcluirExecucao(): UseMutationResult<unknown, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id) => {
      const { data, error } = await supabase.rpc('execucao_excluir', { _id: id })
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['conserva', 'execucoes'] })
  })
}
