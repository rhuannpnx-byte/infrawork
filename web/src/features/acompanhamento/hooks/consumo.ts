import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerConsumo, type ConsumoMateriais } from '@/features/acompanhamento/lib/consumo'

/** Consumo de materiais e combustível da obra no período (pela composição × lançado × saiu do estoque). */
export function useConsumoMateriais(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<ConsumoMateriais>> {
  return useQuery({
    queryKey: ['acompanhamento', 'consumo-materiais', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('consumo_materiais', {
        _obra_id: obraId!,
        _de: de,
        _ate: ate
      })
      if (error) throw error
      return lerConsumo(data)
    }
  })
}
