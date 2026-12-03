/**
 * Medição por disponibilidade (migração 0087): os grupos e itens do contrato (contrato_medicao_grupo/_item), a
 * presença diária (contrato_presenca), os materiais, o rateio por município, a importação do boletim do cliente
 * (contrato_bm_importar), o painel dos contratos (conserva_painel) e o resumo para o Início (vw_contrato_resumo).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type {
  ContratoMedicaoGrupo,
  ContratoMedicaoItem,
  ContratoPresenca,
  ContratoRateioLinha,
  ContratoResumo,
  MaterialInput,
  PainelConserva,
  PresencaInput
} from '@/types/conserva-medicao'

const CHAVE = ['conserva', 'disponibilidade'] as const

function invalidar(qc: ReturnType<typeof useQueryClient>, orcamento = false): void {
  void qc.invalidateQueries({ queryKey: [...CHAVE] })
  // a conta da medição, as medições e o painel
  void qc.invalidateQueries({ queryKey: ['conserva', 'medicao'] })
  void qc.invalidateQueries({ queryKey: ['conserva', 'contratos'] })
  if (orcamento) void qc.invalidateQueries({ queryKey: ['orcamento'] })
}

const n = (v: unknown): number => Number(v ?? 0)
const nn = (v: unknown): number | null => (v == null ? null : Number(v))

/** A presença do contrato num período (a grade e a memória da planilha). */
export async function lerPresenca(
  contratoId: string,
  periodo: { de: string; ate: string }
): Promise<ContratoPresenca[]> {
  const r = await lerTodas<ContratoPresenca>((a, b) =>
    supabase
      .from('contrato_presenca')
      .select('item_id, dia, quantidade, peso')
      .eq('contrato_id', contratoId)
      .gte('dia', periodo.de)
      .lte('dia', periodo.ate)
      .order('item_id')
      .order('dia')
      .range(a, b)
  )
  return r.map((p) => ({ ...p, quantidade: n(p.quantidade), peso: nn(p.peso) }))
}

/** As linhas do rateio por município do contrato. */
export async function lerRateio(contratoId: string): Promise<ContratoRateioLinha[]> {
  const { data, error } = await supabase
    .from('obra_contrato_rateio')
    .select(
      'id, municipio, rodovia, centro_custo, percentual, trecho_id, km_inicial, km_final, ordem'
    )
    .eq('contrato_id', contratoId)
    .order('ordem')
  if (error) throw error
  return ((data ?? []) as ContratoRateioLinha[]).map((l) => ({
    ...l,
    percentual: nn(l.percentual),
    km_inicial: nn(l.km_inicial),
    km_final: nn(l.km_final)
  }))
}

export interface GrupoComItens extends ContratoMedicaoGrupo {
  itens: ContratoMedicaoItem[]
}

/** Os grupos do contrato (os do contrato primeiro, depois os extras) com os itens, na ordem. */
export function useItensMedicao(
  contratoId: string | null | undefined
): ReturnType<typeof useQuery<GrupoComItens[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'itens', contratoId],
    enabled: !!contratoId,
    queryFn: async () => {
      const [g, i] = await Promise.all([
        supabase
          .from('contrato_medicao_grupo')
          .select('*')
          .eq('contrato_id', contratoId!)
          .order('extra')
          .order('ordem')
          .order('nome'),
        lerTodas<ContratoMedicaoItem>((a, b) =>
          supabase
            .from('contrato_medicao_item')
            .select('*')
            .eq('contrato_id', contratoId!)
            .order('ordem')
            .order('id')
            .range(a, b)
        )
      ])
      if (g.error) throw g.error
      const porGrupo = new Map<string, ContratoMedicaoItem[]>()
      for (const it of i) {
        const x: ContratoMedicaoItem = {
          ...it,
          mobilizada: n(it.mobilizada),
          preco_unitario: n(it.preco_unitario),
          quantidade_contratada: nn(it.quantidade_contratada),
          acumulado_inicial: n(it.acumulado_inicial)
        }
        porGrupo.set(it.grupo_id, [...(porGrupo.get(it.grupo_id) ?? []), x])
      }
      return ((g.data ?? []) as ContratoMedicaoGrupo[]).map((gr) => ({
        ...gr,
        itens: (porGrupo.get(gr.id) ?? []).sort(
          (a, b) =>
            a.ordem - b.ordem ||
            (a.codigo ?? '').localeCompare(b.codigo ?? '', 'pt-BR', { numeric: true })
        )
      }))
    }
  })
}

/** A presença do contrato no período. */
export function usePresenca(
  contratoId: string | null | undefined,
  periodo: { de: string; ate: string } | null
): ReturnType<typeof useQuery<ContratoPresenca[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'presenca', contratoId, periodo?.de, periodo?.ate],
    enabled: !!contratoId && !!periodo,
    queryFn: () => lerPresenca(contratoId!, periodo!)
  })
}

export function useSalvarPresenca(): ReturnType<
  typeof useMutation<
    { gravados: number; apagados: number },
    Error,
    { contrato_id: string; linhas: PresencaInput[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, linhas }) => {
      const { data, error } = await supabase.rpc('contrato_presenca_salvar', {
        _contrato_id: contrato_id,
        _linhas: linhas
      })
      if (error) throw new Error(error.message)
      return data as { gravados: number; apagados: number }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function usePreencherPresenca(): ReturnType<
  typeof useMutation<
    { gravados: number },
    Error,
    {
      contrato_id: string
      de: string
      ate: string
      itens?: string[] | null
      sobrescrever?: boolean
    }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, de, ate, itens, sobrescrever }) => {
      const { data, error } = await supabase.rpc('contrato_presenca_preencher', {
        _contrato_id: contrato_id,
        _de: de,
        _ate: ate,
        _itens: itens ?? null,
        _sobrescrever: sobrescrever ?? false
      })
      if (error) throw new Error(error.message)
      return data as { gravados: number }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** `_dados` de `contrato_medicao_itens_salvar`. */
export interface ItensMedicaoInput {
  grupos: (Partial<Omit<ContratoMedicaoGrupo, 'obra_id' | 'contrato_id'>> & {
    remover?: boolean
    itens?: (Partial<Omit<ContratoMedicaoItem, 'obra_id' | 'contrato_id' | 'grupo_id'>> & {
      remover?: boolean
    })[]
  })[]
}

export function useSalvarItensMedicao(): ReturnType<
  typeof useMutation<
    { grupos: number; itens: number },
    Error,
    { contrato_id: string; dados: ItensMedicaoInput }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, dados }) => {
      const { data, error } = await supabase.rpc('contrato_medicao_itens_salvar', {
        _contrato_id: contrato_id,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return data as { grupos: number; itens: number }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useSalvarMateriais(): ReturnType<
  typeof useMutation<unknown, Error, { contrato_id: string; itens: MaterialInput[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, itens }) => {
      const { data, error } = await supabase.rpc('contrato_material_salvar', {
        _contrato_id: contrato_id,
        _itens: itens
      })
      if (error) throw new Error(error.message.replace(/^Material \d+: /, ''))
      return data
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** As linhas do rateio por município do contrato. */
export function useRateioContrato(
  contratoId: string | null | undefined
): ReturnType<typeof useQuery<ContratoRateioLinha[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'rateio', contratoId],
    enabled: !!contratoId,
    queryFn: () => lerRateio(contratoId!)
  })
}

export function useSalvarRateio(): ReturnType<
  typeof useMutation<
    ContratoRateioLinha[],
    Error,
    { contrato_id: string; modo?: 'percentual' | 'producao'; linhas?: ContratoRateioLinha[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, modo, linhas }) => {
      const { data, error } = await supabase.rpc('contrato_rateio_salvar', {
        _contrato_id: contrato_id,
        _dados: { ...(modo ? { modo } : {}), ...(linhas ? { linhas } : {}) }
      })
      if (error) throw new Error(error.message)
      return (data ?? []) as ContratoRateioLinha[]
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export interface ResultadoImportacaoBm {
  etapa_id: string | null
  medicao_id: string | null
  grupos: number
  itens: number
  presencas: number
  materiais: number
  receitas_criadas: number
}

export function useImportarBm(): ReturnType<
  typeof useMutation<
    ResultadoImportacaoBm,
    Error,
    { contrato_id: string; dados: Record<string, unknown> }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contrato_id, dados }) => {
      const { data, error } = await supabase.rpc('contrato_bm_importar', {
        _contrato_id: contrato_id,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return data as unknown as ResultadoImportacaoBm
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc, true)
  })
}

/** O painel dos contratos por disponibilidade da obra (vazio quando a obra não tem nenhum). */
export function usePainelConserva(
  obraId: string | null | undefined,
  ate?: string | null
): ReturnType<typeof useQuery<PainelConserva>> {
  return useQuery({
    queryKey: [...CHAVE, 'painel', obraId, ate ?? null],
    enabled: !!obraId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('conserva_painel', {
        _obra_id: obraId!,
        _ate: ate ?? null
      })
      if (error) throw new Error(error.message)
      return data as unknown as PainelConserva
    }
  })
}

/** Contratado e medido dos contratos por disponibilidade das obras que o usuário vê (para o Início). */
export function useResumoContratos(
  habilitado = true
): ReturnType<typeof useQuery<ContratoResumo[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'resumo'],
    enabled: habilitado,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_contrato_resumo')
        .select('*')
        .order('obra_id')
        .order('numero')
      if (error) throw error
      return ((data ?? []) as ContratoResumo[]).map((r) => ({
        ...r,
        valor_contratado: n(r.valor_contratado),
        valor_inicial: n(r.valor_inicial),
        valor_medido_fechado: n(r.valor_medido_fechado),
        valor_medido: n(r.valor_medido)
      }))
    }
  })
}
