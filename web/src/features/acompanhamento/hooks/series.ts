import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import type { SeriesObra } from '@/features/acompanhamento/lib/analise-servico'

/**
 * Séries por serviço da obra (plano e realizado por dia, com as equipes, a meta e o calendário) para o painel do
 * serviço. A conta é do módulo de análise. O cliente não lê (continua com a versão de antes).
 */
export function useSeriesObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<SeriesObra>> {
  const isCliente = useAuthStore((s) => s.profile?.role === 'cliente')
  return useQuery({
    queryKey: ['acompanhamento', 'series', obraId],
    enabled: !!obraId && !isCliente,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('acompanhamento_series', { _obra_id: obraId! })
      if (error) throw error
      return data as SeriesObra
    }
  })
}
