import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { LucratividadeResumo } from '@/types/orcamento'
import { lerTodas } from '@/lib/supabase/paginar'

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
        'aliquota_total_perc, aliquota_custo_perc, impostos, lucro_liquido, lucratividade_perc, venda_pi, venda_pr'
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
    venda_pi: number | null
    venda_pr: number | null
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
    margem_perc: data?.lucratividade_perc != null ? Number(data.lucratividade_perc) : null,
    venda_pi: Number(data?.venda_pi ?? data?.venda_total ?? 0),
    venda_pr: Number(data?.venda_pr ?? 0)
  }
}

/** Venda a preços iniciais (PI) de cada item de venda da obra (`vw_receita_preco_inicial`, migração 0121). */
export async function carregarVendaPi(obraId: string): Promise<Map<string, number>> {
  const linhas = await lerTodas<{ receita_id: string; venda_pi: number | string | null }>(
    (de, ate) =>
      supabase
        .from('vw_receita_preco_inicial')
        .select('receita_id, venda_pi')
        .eq('obra_id', obraId)
        .order('receita_id')
        .range(de, ate)
  )
  return new Map(linhas.map((l) => [l.receita_id, Number(l.venda_pi ?? 0)]))
}

/** PI por item de venda, só quando a obra tem reajuste (sem ele, o PI é a própria venda). */
export function useVendaPi(
  obraId: string | null | undefined,
  comReajuste: boolean
): ReturnType<typeof useQuery<Map<string, number>>> {
  return useQuery({
    queryKey: ['orcamento', 'venda-pi', obraId],
    enabled: !!obraId && comReajuste,
    queryFn: () => carregarVendaPi(obraId!)
  })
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
