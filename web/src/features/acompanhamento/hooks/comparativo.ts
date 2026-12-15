import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import { compararPorMapa } from '@/lib/orcamento/ordem-servicos'
import { useOrdemServicos } from '@/hooks/useOrdemServicos'
import { useAuthStore } from '@/stores/auth-store'
import type { PrevistoRealizadoItem, CurvaSPonto } from '@/types/acompanhamento'

// O Cliente não tem RLS direto nas views (que dependeriam das tabelas de
// orçamento e vazariam preço). Em vez disso lê via funções SECURITY DEFINER
// (cliente_*), que retornam só colunas seguras filtradas por obra concedida.
const CURVA_S_COLS =
  'data, planejado_acumulado, realizado_acumulado, planejado_dia, realizado_dia, servico_grupo_codigo, item_orcamentario_id'

/**
 * Previsto × realizado por serviço, na ordem única dos serviços (EAP ou manual, migração 0118), com o código em
 * ordem natural como desempate. Sem acesso à ordem (o cliente não lê o orçamento), fica só pelo código.
 */
export function usePrevistoXRealizado(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<PrevistoRealizadoItem[]>> {
  const isCliente = useAuthStore((s) => s.profile?.role === 'cliente')
  const { porItem } = useOrdemServicos(isCliente ? null : obraId)
  const ordenar = useCallback(
    (lista: PrevistoRealizadoItem[]): PrevistoRealizadoItem[] =>
      [...lista].sort(
        compararPorMapa(
          porItem,
          (i) => i.item_orcamentario_id,
          (i) => i.codigo
        )
      ),
    [porItem]
  )
  return useQuery({
    queryKey: ['acompanhamento', 'previsto-realizado', obraId, isCliente],
    enabled: !!obraId,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const q = isCliente
        ? supabase
            .rpc('cliente_previsto_realizado', { _obra_id: obraId! })
            .select('*')
            .order('codigo')
        : supabase
            .from('vw_acompanhamento_previsto_x_realizado')
            .select('*')
            .eq('obra_id', obraId!)
            .order('codigo')
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as unknown as PrevistoRealizadoItem[]
    },
    select: ordenar
  })
}

export function useCurvaS(
  obraId: string | null | undefined,
  /** null = a obra inteira */
  diasAtras: number | null = 60
): ReturnType<typeof useQuery<CurvaSPonto[]>> {
  const isCliente = useAuthStore((s) => s.profile?.role === 'cliente')
  return useQuery({
    queryKey: ['acompanhamento', 'curva-s', obraId, diasAtras, isCliente],
    enabled: !!obraId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const limite = new Date()
      limite.setDate(limite.getDate() - (diasAtras ?? 0))
      const desde = diasAtras === null ? '1900-01-01' : limite.toISOString().slice(0, 10)
      const sb = supabase
      const data = await lerTodas((de, ate) =>
        (isCliente
          ? sb.rpc('cliente_curva_s', { _obra_id: obraId! }).select(CURVA_S_COLS)
          : sb.from('vw_acompanhamento_curva_s').select(CURVA_S_COLS).eq('obra_id', obraId!)
        )
          .gte('data', desde)
          .order('data')
          .order('item_orcamentario_id')
          .range(de, ate)
      )
      return data as unknown as CurvaSPonto[]
    }
  })
}
