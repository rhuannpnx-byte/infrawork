import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'

const chave = (obraId: string | null | undefined): unknown[] => [
  'orcamento',
  'ordem-composicoes',
  obraId
]

/** A lista de Composições segue a ordem escolhida à mão (true) ou a ordem dos serviços (false). */
export function useOrdemManualComposicoes(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<boolean>> {
  return useQuery({
    queryKey: chave(obraId),
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obras')
        .select('composicoes_ordem_manual')
        .eq('id', obraId!)
        .maybeSingle()
      if (error) throw error
      return !!(data as { composicoes_ordem_manual?: boolean } | null)?.composicoes_ordem_manual
    }
  })
}

/** Grava a ordem das composições escolhida à mão (ids das composições, `servico.id`). */
export function useReordenarComposicoes(): ReturnType<
  typeof useMutation<number, Error, { obra_id: string; ids: string[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, ids }) => {
      const { data, error } = await supabase.rpc('composicoes_reordenar', {
        _obra: obra_id,
        _ids: ids
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: (_n, { obra_id }) => {
      void qc.invalidateQueries({ queryKey: chave(obra_id) })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpus', obra_id] })
    }
  })
}

/** Volta a lista de Composições à ordem dos serviços. */
export function useOrdemServicosComposicoes(): ReturnType<
  typeof useMutation<boolean, Error, string>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (obraId) => {
      const { data, error } = await supabase.rpc('composicoes_ordem_servicos', { _obra: obraId })
      if (error) throw error
      return !!data
    },
    onSuccess: (_r, obraId) => {
      void qc.invalidateQueries({ queryKey: chave(obraId) })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpus', obraId] })
    }
  })
}
