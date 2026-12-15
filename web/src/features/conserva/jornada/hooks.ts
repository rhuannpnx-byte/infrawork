/**
 * O que a página "Jornada das equipes" lê: `jornadas_do_dia` (as equipes ativas com o padrão e a abertura do dia) e
 * os endereços assinados das selfies. O dia de hoje se renova a cada minuto, para quem acompanha a abertura ao vivo.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { urlsAssinadas, type ArquivoFoto } from '../diario/imagens'
import { lerJornadas, type JornadasDoDia } from './calculo'

export function useJornadasDoDia(
  obraId: string | null | undefined,
  data: string,
  aoVivo: boolean
): UseQueryResult<JornadasDoDia> {
  return useQuery({
    queryKey: ['conserva', 'jornadas', obraId, data],
    enabled: !!obraId && !!data,
    refetchInterval: aoVivo ? 60_000 : false,
    queryFn: async () => {
      const { data: bruto, error } = await supabase.rpc('jornadas_do_dia', {
        _obra_id: obraId!,
        _data: data
      })
      if (error) throw error
      return lerJornadas(bruto)
    }
  })
}

/** Os endereços (por storage_key) das selfies, na variante pedida. */
export function useUrlsDasSelfies(
  fotos: readonly ArquivoFoto[],
  variante: 'miniatura' | 'grande'
): UseQueryResult<Record<string, string>> {
  const chaves = fotos
    .map((f) => f.storage_key)
    .filter(Boolean)
    .sort()
  return useQuery({
    queryKey: ['conserva', 'jornadas', 'urls', variante, chaves],
    enabled: chaves.length > 0,
    staleTime: 50 * 60_000,
    queryFn: () => urlsAssinadas(fotos, variante)
  })
}
