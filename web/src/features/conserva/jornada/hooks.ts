/**
 * O que a página "Jornada das equipes" lê: `jornadas_do_dia` (as equipes ativas com o padrão e a abertura do dia) e
 * os endereços assinados das selfies. O dia de hoje se renova a cada minuto, para quem acompanha a abertura ao vivo.
 * E o que o escritório grava: `jornada_salvar` (lança ou edita, com a foto enviada antes para a pasta da jornada),
 * `jornada_excluir` e o histórico de cada jornada.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { descartarArquivos } from '../demandas/fotos'
import { urlsAssinadas, type ArquivoFoto } from '../diario/imagens'
import { subirFotoJornada } from './fotos'
import {
  lerHistorico,
  lerJornadas,
  paraEnvio,
  type FormJornada,
  type JornadasDoDia,
  type MudancaJornada
} from './calculo'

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

/** O histórico de uma jornada (abertura, correções, lançamento e edições pelo escritório), do mais antigo ao último. */
export function useHistoricoJornada(
  jornadaId: string | null | undefined
): UseQueryResult<MudancaJornada[]> {
  return useQuery({
    queryKey: ['conserva', 'jornadas', 'historico', jornadaId],
    enabled: !!jornadaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('equipe_jornada_historico')
        .select('acao, origem, por_nome, em, antes, depois')
        .eq('jornada_id', jornadaId!)
        .order('em')
      if (error) throw error
      return lerHistorico(data)
    }
  })
}

const renovar = (qc: ReturnType<typeof useQueryClient>, obraId: string): void => {
  void qc.invalidateQueries({ queryKey: ['conserva', 'jornadas'] })
  // o diário propõe o efetivo e oferece a selfie da jornada
  void qc.invalidateQueries({ queryKey: ['conserva', 'diario', 'montar', obraId] })
}

export interface SalvarJornada {
  equipeId: string
  data: string
  form: FormJornada
  /** a foto nova (troca a atual) */
  arquivo: File | null
  removerFoto: boolean
}

/** Lança ou edita a jornada: sobe a foto nova (se houver) e grava; a foto que não chegou a ser registrada sai. */
export function useSalvarJornada(
  obra: { id: string; empresa_id: string } | null
): UseMutationResult<unknown, Error, SalvarJornada> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ equipeId, data, form, arquivo, removerFoto }) => {
      if (!obra) throw new Error('Escolha a obra')
      const foto = arquivo ? await subirFotoJornada(obra, arquivo) : null
      const { data: r, error } = await supabase.rpc('jornada_salvar', {
        _obra_id: obra.id,
        _jornada: {
          ...paraEnvio(form, equipeId, data),
          ...(foto ? { foto } : removerFoto ? { remover_foto: true } : {})
        }
      })
      if (error) {
        if (foto) await descartarArquivos([foto.storage_key])
        throw new Error(error.message)
      }
      return r
    },
    onSuccess: () => {
      if (obra) renovar(qc, obra.id)
    }
  })
}

/** Exclui a jornada (a selfie fica marcada como excluída; o histórico guarda o que havia). */
export function useExcluirJornada(
  obraId: string | null | undefined
): UseMutationResult<unknown, Error, string> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (jornadaId) => {
      const { data, error } = await supabase.rpc('jornada_excluir', { _jornada_id: jornadaId })
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: () => {
      if (obraId) renovar(qc, obraId)
    }
  })
}
