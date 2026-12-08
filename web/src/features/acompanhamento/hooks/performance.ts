// Produtividade equipe × serviço da obra (usada em Equipes e encarregados).

import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { ProdutividadeEquipeItem } from '@/types/acompanhamento'

/** Produtividade equipe×serviço da obra (meta diária = taxa da equipe ou CPU). */
export function useProdutividadeObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ProdutividadeEquipeItem[]>> {
  return useQuery({
    queryKey: ['acompanhamento', 'perf-produtividade', obraId],
    enabled: !!obraId,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<ProdutividadeEquipeItem[]> => {
      const { data, error } = await supabase
        .from('vw_acompanhamento_produtividade_equipe')
        .select('*')
        .eq('obra_id', obraId!)
      if (error) throw error
      return (data ?? []) as unknown as ProdutividadeEquipeItem[]
    }
  })
}
