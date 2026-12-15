import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { LucratividadeResumo } from '@/types/orcamento'

/**
 * Lucratividade da obra, lida de `vw_orcamento_consolidado` (a regra fica no banco, igual para a tela, o relatório
 * e o MCP). Só entra o indireto ligado à planilha (migração 0090):
 *   - custo_direto   = custo dos serviços sem o indireto ligado a eles
 *   - custo_indireto = indireto ligado a um serviço da planilha (item_orcamentario.indireto_id)
 *   - lucro_liquido  = venda − custo_direto − custo_indireto − impostos (o mesmo da planilha orçamentária)
 * O indireto lançado no catálogo sem ligação com a planilha vem à parte (custo_indireto_standalone), só para
 * avisar: não entra no custo nem no lucro.
 */
/** Lê o resumo de lucratividade da obra em `vw_orcamento_consolidado`. */
export async function carregarLucratividade(obraId: string): Promise<LucratividadeResumo> {
  const { data: raw, error } = await supabase
    .from('vw_orcamento_consolidado')
    .select(
      'venda_total, custo_direto_real, custo_indireto_standalone, custo_indireto_vinculado, ' +
        'aliquota_total_perc, aliquota_custo_perc, impostos, lucro_liquido, lucratividade_perc'
    )
    .eq('obra_id', obraId)
    .maybeSingle()

  if (error) throw error
  // Cast pra unknown — supabase-js não infere tipo de view recém-criada.
  const data = raw as unknown as {
    venda_total: number | null
    custo_direto_real: number | null
    custo_indireto_standalone: number | null
    custo_indireto_vinculado: number | null
    aliquota_total_perc: number | null
    aliquota_custo_perc: number | null
    impostos: number | null
    lucro_liquido: number | null
    lucratividade_perc: number | null
  } | null

  const standalone = Number(data?.custo_indireto_standalone ?? 0)
  const vinculado = Number(data?.custo_indireto_vinculado ?? 0)

  return {
    venda_total: Number(data?.venda_total ?? 0),
    custo_direto: Number(data?.custo_direto_real ?? 0),
    custo_indireto: vinculado,
    custo_indireto_standalone: standalone,
    custo_indireto_vinculado: vinculado,
    aliquota_total_perc: Number(data?.aliquota_total_perc ?? 0),
    aliquota_custo_perc: Number(data?.aliquota_custo_perc ?? 0),
    impostos: Number(data?.impostos ?? 0),
    lucro_liquido: Number(data?.lucro_liquido ?? 0),
    margem_perc: data?.lucratividade_perc != null ? Number(data.lucratividade_perc) : null
  }
}

export function useLucratividade(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<LucratividadeResumo>> {
  return useQuery({
    queryKey: ['orcamento', 'lucratividade', obraId],
    enabled: !!obraId,
    queryFn: () => carregarLucratividade(obraId!)
  })
}
