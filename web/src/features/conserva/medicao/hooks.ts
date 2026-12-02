/**
 * Preços do contrato e medição (migração 0085): os preços por serviço com vigência (obra_contrato_item, gravados
 * por contrato_precos_salvar), as medições gravadas (vw_obra_medicao), a medição calculada na hora
 * (conserva_medicao), criar e alterar (medicao_salvar), fechar (medicao_fechar), reabrir (medicao_reabrir) e excluir
 * a aberta; e os lançamentos do contrato no período para a memória do boletim.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type { NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import type { LancamentoBoletim } from '@/lib/xlsx/medicao-conserva/boletim'
import {
  COLUNAS_MEMORIA_BOLETIM,
  lancamentosDoBoletim,
  type FrenteDoContrato
} from '@/lib/xlsx/medicao-conserva/lancamentos'
import type {
  ConservaMedicao,
  MedicaoInput,
  PrecoContrato,
  PrecoContratoInput,
  VwObraMedicao
} from '@/types/conserva-medicao'
import type { MedicaoFechada } from './regras'

const CHAVE = ['conserva', 'medicao'] as const

function invalidar(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: [...CHAVE] })
  // a trava dos lançamentos muda com o fechamento
  void qc.invalidateQueries({ queryKey: ['acompanhamento', 'conserva'] })
}

// ── Preços do contrato ──

/** Os preços do contrato (todos, com as vigências), na ordem do serviço e da vigência. */
export function usePrecosContrato(
  contratoId: string | null | undefined
): ReturnType<typeof useQuery<PrecoContrato[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'precos', contratoId],
    enabled: !!contratoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obra_contrato_item')
        .select(
          'id, item_orcamentario_id, preco_unitario, vigencia_inicio, ativo, item:item_orcamentario_id(codigo, descricao, ordem, unidade_referencia, servico:servico_id(unidade))'
        )
        .eq('contrato_id', contratoId!)
        .order('vigencia_inicio', { nullsFirst: true })
        .order('id')
      if (error) throw error
      type Linha = {
        id: string
        item_orcamentario_id: string
        preco_unitario: number
        vigencia_inicio: string | null
        ativo: boolean
        item: {
          codigo: string | null
          descricao: string
          ordem: number | null
          unidade_referencia: string | null
          servico: { unidade: string | null } | null
        } | null
      }
      return ((data ?? []) as unknown as Linha[])
        .map((l) => ({
          id: l.id,
          item_orcamentario_id: l.item_orcamentario_id,
          codigo: l.item?.codigo ?? null,
          descricao: l.item?.descricao ?? '?',
          unidade: l.item?.servico?.unidade ?? l.item?.unidade_referencia ?? null,
          preco_unitario: Number(l.preco_unitario),
          vigencia_inicio: l.vigencia_inicio,
          ativo: l.ativo,
          ordem: l.item?.ordem ?? 0
        }))
        .sort(
          (a, b) =>
            a.ordem - b.ordem ||
            (a.codigo ?? '').localeCompare(b.codigo ?? '', 'pt-BR', { numeric: true }) ||
            (a.vigencia_inicio ?? '').localeCompare(b.vigencia_inicio ?? '')
        )
        .map(({ ordem: _o, ...p }) => p)
    }
  })
}

export function useSalvarPrecos(): ReturnType<
  typeof useMutation<PrecoContrato[], Error, { contrato_id: string; itens: PrecoContratoInput[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, itens }) => {
      const { data, error } = await supabase.rpc('contrato_precos_salvar', {
        _contrato_id: contrato_id,
        _itens: itens
      })
      if (error) throw new Error(error.message.replace(/^Preço \d+: /, ''))
      return (data ?? []) as PrecoContrato[]
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

// ── Medições ──

const num = (v: unknown): number => Number(v ?? 0)

/** As medições gravadas da obra (o cliente da obra lê só as fechadas), da mais nova para a mais antiga. */
export function useMedicoes(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<VwObraMedicao[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'lista', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const r = await lerTodas<VwObraMedicao>((a, b) =>
        supabase
          .from('vw_obra_medicao')
          .select('*')
          .eq('obra_id', obraId!)
          .order('periodo_inicio', { ascending: false })
          .order('id')
          .range(a, b)
      )
      return r.map((m) => ({
        ...m,
        total: m.total == null ? null : num(m.total),
        alteracoes: m.alteracoes ?? []
      }))
    }
  })
}

/** As medições fechadas da obra (para a trava dos lançamentos); vazio para quem não lê as medições. */
export function useMedicoesFechadas(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<MedicaoFechada[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'fechadas', obraId],
    enabled: !!obraId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_obra_medicao')
        .select('id, contrato_id, contrato_numero, numero, periodo_inicio, periodo_fim')
        .eq('obra_id', obraId!)
        .eq('situacao', 'fechada')
        .order('periodo_inicio')
      if (error) throw error
      return (data ?? []) as MedicaoFechada[]
    }
  })
}

/** A medição do contrato no período, calculada na hora (não grava). */
export function useMedicaoCalculada(
  obraId: string | null | undefined,
  contratoId: string | null | undefined,
  periodo: { de: string; ate: string } | null
): ReturnType<typeof useQuery<ConservaMedicao>> {
  return useQuery({
    queryKey: [...CHAVE, 'calculo', obraId, contratoId, periodo?.de, periodo?.ate],
    enabled: !!obraId && !!contratoId && !!periodo,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('conserva_medicao', {
        _obra_id: obraId!,
        _contrato_id: contratoId!,
        _de: periodo!.de,
        _ate: periodo!.ate
      })
      if (error) throw new Error(error.message)
      return data as unknown as ConservaMedicao
    }
  })
}

export function useSalvarMedicao(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; dados: MedicaoInput }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, dados }) => {
      const { data, error } = await supabase.rpc('medicao_salvar', {
        _obra_id: obra_id,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useFecharMedicao(): ReturnType<
  typeof useMutation<VwObraMedicao, Error, { id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { data, error } = await supabase.rpc('medicao_fechar', { _medicao_id: id })
      if (error) throw new Error(error.message)
      return data as unknown as VwObraMedicao
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useReabrirMedicao(): ReturnType<
  typeof useMutation<VwObraMedicao, Error, { id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { data, error } = await supabase.rpc('medicao_reabrir', { _medicao_id: id })
      if (error) throw new Error(error.message)
      return data as unknown as VwObraMedicao
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useExcluirMedicao(): ReturnType<typeof useMutation<void, Error, { id: string }>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { error } = await supabase.from('obra_medicao').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

// ── Lançamentos do boletim ──

type TrechoNumeracao = NumeracaoLocal & { id: string }

/**
 * Os lançamentos do contrato no período, por serviço, para a memória do boletim: a mesma regra do banco (o contrato
 * da frente; sem frente, o único contrato das frentes que têm o serviço; dentro da vigência do contrato).
 */
export async function carregarLancamentosBoletim(p: {
  obraId: string
  contratoId: string
  vigencia: { inicio: string | null; fim: string | null }
  de: string
  ate: string
  itens: string[]
  frentes: readonly FrenteDoContrato[]
  locais: readonly TrechoNumeracao[]
}): Promise<Record<string, LancamentoBoletim[]>> {
  const linhas: Record<string, unknown>[] = []
  for (let i = 0; i < p.itens.length; i += 50) {
    const lote = p.itens.slice(i, i + 50)
    linhas.push(
      ...(await lerTodas<Record<string, unknown>>((a, b) =>
        supabase
          .from('vw_acompanhamento_producao_enriquecida')
          .select(COLUNAS_MEMORIA_BOLETIM)
          .eq('obra_id', p.obraId)
          .in('item_orcamentario_id', lote)
          .gte('data', p.de)
          .lte('data', p.ate)
          .order('data')
          .order('id')
          .range(a, b)
      ))
    )
  }
  return lancamentosDoBoletim(linhas, p)
}
