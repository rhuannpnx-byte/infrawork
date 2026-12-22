import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerMesAMes, type MesAMesDados } from '@/lib/orcamento/mes-a-mes'

/**
 * Venda e custo de cada serviço por mês do plano em edição (sem ele, a linha de base), com a planilha de venda e os
 * grupos do indireto: base da Lucratividade por ano e da aba Mês a mês (`orcamento_mes_a_mes`, migração 0132). A
 * conta dos anos e da grade fica em `lib/orcamento/mes-a-mes.ts`, a mesma do assistente.
 */
export async function carregarMesAMes(obraId: string): Promise<MesAMesDados> {
  const { data, error } = await supabase.rpc('orcamento_mes_a_mes', { _obra_id: obraId })
  if (error) throw error
  return lerMesAMes(data)
}

/** Muda com o orçamento (a cadeia invalida ['orcamento']) e com o cálculo do plano (que invalida esta chave). */
export function useMesAMes(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<MesAMesDados>> {
  return useQuery({
    queryKey: ['orcamento', 'mes-a-mes', obraId],
    enabled: !!obraId,
    staleTime: 15_000,
    queryFn: () => carregarMesAMes(obraId!)
  })
}
