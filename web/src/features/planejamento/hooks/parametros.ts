/**
 * Parametrização dos serviços (`servico_parametro`, migração 0034): como cada serviço do orçamento é lançado no campo —
 * por quantidade ou por viagens, com ou sem controle de material, observação e local obrigatório. Sem linha = padrão.
 * Desde a 0120, também o que entra no valor: o % do serviço que será medido e se o fator de chuva da obra vale para ele.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ModoMedicao } from '@/lib/medida/calculo'
import { ordenarServicos } from '@/lib/orcamento/ordem-servicos'
import { invalidarCadeia } from '@/lib/query/cadeia'
import { supabase } from '@/lib/supabase/client'

export type { ModoMedicao }
export type ModoLancamento = 'quantidade' | 'viagens'
/** Viagem medida por volume ou por peso (peso exige o ticket da balança); a quantidade é lançada na unidade do serviço. */
export type MedicaoViagem = 'volume' | 'peso'

export interface ServicoParametro {
  item_orcamentario_id: string
  modo_lancamento: ModoLancamento
  controla_material: boolean
  material_recurso_id: string | null
  material_unidade: string | null
  material_obrigatorio: boolean
  /** o material é lançado com a mesma quantidade do serviço (0127): ninguém digita, o banco grava */
  material_pela_quantidade: boolean
  habilita_obs: boolean
  exige_local: boolean
  medicao_viagem: MedicaoViagem
  /** forma de medir (migração 0079): com medida, o banco calcula a quantidade */
  modo_medicao: ModoMedicao
  /** multiplica metros, m² ou m³ para dar a unidade do serviço (ha = 0,0001; km = 0,001; t = 2,4) */
  medida_fator: number
  pede_lado: boolean
  pede_faixa: boolean
  pede_chuva: boolean
  pede_gps: boolean
  /** o fator mensal de produtividade da obra (chuva) vale para este serviço (0120) */
  sofre_fator_mes: boolean
  /** quanto do serviço será medido, de 0 a 100: abate a venda prevista e a executada (0120) */
  medicao_perc: number
}

export const PARAMETRO_PADRAO: Omit<ServicoParametro, 'item_orcamentario_id'> = {
  modo_lancamento: 'quantidade',
  controla_material: false,
  material_recurso_id: null,
  material_unidade: null,
  material_obrigatorio: true,
  material_pela_quantidade: false,
  habilita_obs: true,
  exige_local: false,
  medicao_viagem: 'volume',
  modo_medicao: 'quantidade',
  medida_fator: 1,
  pede_lado: false,
  pede_faixa: false,
  pede_chuva: false,
  pede_gps: false,
  sofre_fator_mes: true,
  medicao_perc: 100
}

export interface ServicoParametrizavel {
  id: string
  codigo: string
  descricao: string
  servico_id: string
  unidade: string | null
}

export interface MaterialObra {
  id: string
  codigo: string | null
  nome: string
  unidade: string
  grupo: 'MATERIAL' | 'COMBUSTIVEL'
}

export interface ConsumoMaterial {
  item_orcamentario_id: string
  recurso_id: string
  unidade: string | null
  lancamentos: number
  material_total: number
  producao_total: number
  media_por_unidade: number | null
}

const CHAVE = 'servico-parametro'

/** Serviços (agrupadores com composição) da obra — o que se lança e se planeja. */
export function useServicosParametrizaveis(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ServicoParametrizavel[]>> {
  return useQuery({
    queryKey: [CHAVE, 'servicos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('item_orcamentario')
        .select(
          'id, codigo, ordem, descricao, servico_id, unidade_referencia, servico:servico_id(unidade)'
        )
        .eq('obra_id', obraId!)
        .eq('tipo', 'servico_grupo')
        .is('indireto_id', null)
        .not('servico_id', 'is', null)
      if (error) throw error
      // na ordem única dos serviços (EAP ou manual), com o código em ordem natural como desempate
      return ordenarServicos(data ?? []).map((r) => {
        const raw = (r as unknown as { servico: unknown }).servico
        const s = (Array.isArray(raw) ? raw[0] : raw) as { unidade: string | null } | null
        return {
          id: r.id as string,
          codigo: r.codigo as string,
          descricao: r.descricao as string,
          servico_id: r.servico_id as string,
          unidade: s?.unidade ?? (r.unidade_referencia as string | null) ?? null
        }
      })
    }
  })
}

/** Parâmetros gravados da obra, por item do orçamento (sem linha = padrão). */
export function useParametrosServicos(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<Map<string, ServicoParametro>>> {
  return useQuery({
    queryKey: [CHAVE, 'lista', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('servico_parametro')
        .select(
          'item_orcamentario_id, modo_lancamento, controla_material, material_recurso_id, material_unidade, material_obrigatorio, material_pela_quantidade, habilita_obs, exige_local, medicao_viagem, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps, sofre_fator_mes, medicao_perc'
        )
        .eq('obra_id', obraId!)
      if (error) throw error
      return new Map(
        ((data ?? []) as ServicoParametro[]).map((p) => [
          p.item_orcamentario_id,
          { ...p, medida_fator: Number(p.medida_fator), medicao_perc: Number(p.medicao_perc) }
        ])
      )
    }
  })
}

export function parametroDe(
  mapa: ReadonlyMap<string, ServicoParametro> | undefined,
  itemId: string
): ServicoParametro {
  return mapa?.get(itemId) ?? { item_orcamentario_id: itemId, ...PARAMETRO_PADRAO }
}

/** Materiais da obra; com `comCombustivel`, também os combustíveis (o tanque do estoque guarda os dois). */
export function useMateriaisObra(
  obraId: string | null | undefined,
  opcoes: { comCombustivel?: boolean } = {}
): ReturnType<typeof useQuery<MaterialObra[]>> {
  const grupos = opcoes.comCombustivel ? ['MATERIAL', 'COMBUSTIVEL'] : ['MATERIAL']
  return useQuery({
    queryKey: [CHAVE, 'materiais', obraId, grupos.join(',')],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recurso')
        .select('id, codigo, nome, unidade, grupo')
        .eq('obra_id', obraId!)
        .in('grupo', grupos)
        .eq('ativo', true)
        .order('nome')
      if (error) throw error
      return (data ?? []) as MaterialObra[]
    }
  })
}

/** Média de material lançado por unidade produzida (Σ material ÷ Σ produção), por serviço e material. */
export function useConsumoMaterial(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ConsumoMaterial[]>> {
  return useQuery({
    queryKey: [CHAVE, 'consumo', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_servico_consumo_material')
        .select(
          'item_orcamentario_id, recurso_id, unidade, lancamentos, material_total, producao_total, media_por_unidade'
        )
        .eq('obra_id', obraId!)
      if (error) throw error
      return (data ?? []).map((r) => ({
        ...(r as ConsumoMaterial),
        lancamentos: Number(r.lancamentos),
        material_total: Number(r.material_total),
        producao_total: Number(r.producao_total),
        media_por_unidade: r.media_por_unidade === null ? null : Number(r.media_por_unidade)
      }))
    }
  })
}

export function useSalvarParametro(
  obraId: string
): ReturnType<typeof useMutation<void, Error, ServicoParametro>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p) => {
      const { error } = await supabase.from('servico_parametro').upsert(
        {
          ...p,
          obra_id: obraId,
          material_recurso_id: p.controla_material ? p.material_recurso_id : null,
          material_unidade: p.controla_material ? p.material_unidade : null
        },
        { onConflict: 'item_orcamentario_id' }
      )
      if (error) throw new Error(error.message)
    },
    // a grade responde na hora; erro volta ao que estava
    onMutate: async (p) => {
      const chave = [CHAVE, 'lista', obraId]
      await qc.cancelQueries({ queryKey: chave })
      const antes = qc.getQueryData<Map<string, ServicoParametro>>(chave)
      const novo = new Map(antes ?? [])
      novo.set(p.item_orcamentario_id, p)
      qc.setQueryData(chave, novo)
      return { antes }
    },
    onError: (_e, _p, ctx) => {
      const c = ctx as { antes?: Map<string, ServicoParametro> } | undefined
      if (c?.antes) qc.setQueryData([CHAVE, 'lista', obraId], c.antes)
    },
    onSettled: (_d, _e, p, ctx) => {
      void qc.invalidateQueries({ queryKey: [CHAVE] })
      // o % a medir e o fator de chuva mudam a venda prevista, o executado e o cronograma
      const antes = parametroDe(
        (ctx as { antes?: Map<string, ServicoParametro> } | undefined)?.antes,
        p.item_orcamentario_id
      )
      if (antes.medicao_perc !== p.medicao_perc || antes.sofre_fator_mes !== p.sofre_fator_mes)
        invalidarCadeia(qc)
    }
  })
}
