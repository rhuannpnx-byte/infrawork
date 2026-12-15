import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { TaxaRegime } from '@/types/orcamento'
import { invalidarCadeia } from '@/lib/query/cadeia'
import type { ComponenteTaxa } from '@/lib/orcamento/taxas'

const TAXA_COLUNAS =
  'id, obra_id, nome, componentes, total_perc_calc, total_custo_perc_calc, iss_perc, pis_perc, cofins_perc, ' +
  'csll_perc, irpj_perc, cprb_perc, outros_perc, vigencia_inicio, vigencia_fim, ativo, created_at'

/** Os componentes como o banco grava: nome aparado, percentual em fração e a base. */
const paraGravar = (lista: readonly ComponenteTaxa[]): ComponenteTaxa[] =>
  lista.map((c) => ({ nome: c.nome.trim(), perc: c.perc, base: c.base }))

/** Regimes de taxas cadastrados na obra, do mais recente para o mais antigo. */
export async function carregarTaxas(obraId: string): Promise<TaxaRegime[]> {
  const { data, error } = await supabase
    .from('encargos_sociais_regime')
    .select(TAXA_COLUNAS)
    .eq('obra_id', obraId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as unknown as TaxaRegime[]
}

export function useTaxas(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<TaxaRegime[]>> {
  return useQuery({
    queryKey: ['orcamento', 'taxas', obraId],
    enabled: !!obraId,
    queryFn: () => carregarTaxas(obraId!)
  })
}

/**
 * A taxa vigente da obra hoje: ativa, com a vigência incluindo hoje e, entre várias, a de início mais recente
 * (a mesma regra de `public.taxa_vigente` e de `taxaVigente` em `lib/orcamento/taxas`).
 */
export function useTaxaVigente(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<TaxaRegime | null>> {
  return useQuery({
    queryKey: ['orcamento', 'taxa-vigente', obraId],
    enabled: !!obraId,
    queryFn: async (): Promise<TaxaRegime | null> => {
      const hoje = new Date().toISOString().slice(0, 10)
      const { data, error } = await supabase
        .from('encargos_sociais_regime')
        .select(TAXA_COLUNAS)
        .eq('obra_id', obraId!)
        .eq('ativo', true)
        .or(`vigencia_inicio.is.null,vigencia_inicio.lte.${hoje}`)
        .or(`vigencia_fim.is.null,vigencia_fim.gte.${hoje}`)
        .order('vigencia_inicio', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(1)
      if (error) throw error
      return ((data ?? [])[0] ?? null) as unknown as TaxaRegime | null
    }
  })
}

export interface CreateTaxaInput {
  obra_id: string
  nome: string
  /** componentes livres, cada um sobre a venda ou sobre o custo (percentual em fração) */
  componentes: ComponenteTaxa[]
  vigencia_inicio?: string
}

export function useCreateTaxa(): ReturnType<
  typeof useMutation<{ id: string }, Error, CreateTaxaInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body) => {
      const { data, error } = await supabase
        .from('encargos_sociais_regime')
        .insert({
          obra_id: body.obra_id,
          nome: body.nome.trim(),
          componentes: paraGravar(body.componentes),
          vigencia_inicio: body.vigencia_inicio ?? null,
          ativo: true
        })
        .select('id')
        .single()
      if (error) throw error
      return { id: data.id as string }
    },
    onSuccess: () => {
      // a taxa entra na lucratividade de cada item (recalculada no banco)
      invalidarCadeia(qc)
    }
  })
}

export interface UpdateTaxaInput extends Omit<CreateTaxaInput, 'obra_id' | 'vigencia_inicio'> {
  id: string
}

export function useUpdateTaxa(): ReturnType<typeof useMutation<void, Error, UpdateTaxaInput>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, nome, componentes }) => {
      const { error } = await supabase
        .from('encargos_sociais_regime')
        .update({ nome: nome.trim(), componentes: paraGravar(componentes) })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      // a taxa entra na lucratividade de cada item (recalculada no banco)
      invalidarCadeia(qc)
    }
  })
}

export function useToggleAtivoTaxa(): ReturnType<
  typeof useMutation<void, Error, { id: string; ativo: boolean; obra_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ativo }) => {
      const { error } = await supabase
        .from('encargos_sociais_regime')
        .update({ ativo })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      // a taxa entra na lucratividade de cada item (recalculada no banco)
      invalidarCadeia(qc)
    }
  })
}
