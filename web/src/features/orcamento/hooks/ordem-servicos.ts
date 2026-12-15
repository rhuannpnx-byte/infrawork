import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidarCadeia } from '@/lib/query/cadeia'
import { supabase } from '@/lib/supabase/client'

/** A obra segue a ordem dos serviços escolhida à mão (true) ou a EAP da planilha de venda (false). */
export function useOrdemManualServicos(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<boolean>> {
  return useQuery({
    queryKey: ['orcamento', 'ordem-manual', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obras')
        .select('servicos_ordem_manual')
        .eq('id', obraId!)
        .maybeSingle()
      if (error) throw error
      return !!(data as { servicos_ordem_manual?: boolean } | null)?.servicos_ordem_manual
    }
  })
}

/** Grava a ordem dos serviços escolhida à mão (liga a ordem manual da obra). */
export function useReordenarServicos(): ReturnType<
  typeof useMutation<number, Error, { obra_id: string; ids: string[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, ids }) => {
      const { data, error } = await supabase.rpc('servicos_reordenar', {
        _obra: obra_id,
        _ids: ids
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: () => invalidarCadeia(qc)
  })
}

/** Volta a ordenar os serviços pela EAP da planilha de venda. */
export function useOrdemEapServicos(): ReturnType<typeof useMutation<number, Error, string>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (obraId) => {
      const { data, error } = await supabase.rpc('servicos_ordem_eap', { _obra: obraId })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: () => invalidarCadeia(qc)
  })
}
