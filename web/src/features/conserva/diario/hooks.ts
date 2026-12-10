/**
 * Consultas e gravações do diário de obra (migração 0084): os diários e os lançamentos do mês, o diário do dia com as
 * fotos escolhidas, a proposta do dia (`diario_montar`, não grava) e as funções que gravam (`diario_salvar`,
 * `diario_aprovar`, `diario_reabrir`; o rascunho é excluído direto na tabela, pela regra de quem planeja).
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type {
  DiarioAdministracaoItem,
  DiarioProposta,
  DiarioSalvar,
  ObraDiarioFoto,
  ObraDiarioResumo
} from '@/types/diario'
import { lancamentosPorDia, limitesDoMes, type DiarioDoMes, type LancamentosDoDia } from './regras'

const CHAVE = ['conserva', 'diario'] as const

const COLUNAS_MES =
  'id, data, situacao, clima, chuva_mm, atividades_total, efetivo_total, equipamentos_total, fotos_total, aprovado_em, aprovado_por_nome, externo_id'

/** Invalida o que depende do diário (a tela, o alerta de pendência e o resumo do dia). */
export function invalidarDiario(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: CHAVE })
  void qc.invalidateQueries({ queryKey: ['acompanhamento', 'alertas'] })
}

/** Os diários do mês (rascunho e aprovado; o cliente lê só os aprovados). */
export function useDiariosDoMes(
  obraId: string | null | undefined,
  mes: string
): ReturnType<typeof useQuery<DiarioDoMes[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'mes', obraId, mes],
    enabled: !!obraId,
    queryFn: async () => {
      const { de, ate } = limitesDoMes(mes)
      const { data, error } = await supabase
        .from('vw_obra_diario')
        .select(COLUNAS_MES)
        .eq('obra_id', obraId!)
        .gte('data', de)
        .lte('data', ate)
        .order('data')
      if (error) throw error
      return (data ?? []) as DiarioDoMes[]
    }
  })
}

/** Os diários de um período (para o PDF do período; o aprovado vem com o retrato da aprovação). */
export async function carregarDiariosDoPeriodo(
  obraId: string,
  de: string,
  ate: string
): Promise<ObraDiarioResumo[]> {
  const linhas = await lerTodas<ObraDiarioResumo>((a, b) =>
    supabase
      .from('vw_obra_diario')
      .select('*')
      .eq('obra_id', obraId)
      .gte('data', de)
      .lte('data', ate)
      .order('data')
      .order('id')
      .range(a, b)
  )
  return linhas
}

/** As datas dos diários aprovados de um mês (para o número do diário no mês). */
export async function datasDosDiariosDoMes(obraId: string, mes: string): Promise<string[]> {
  const { de, ate } = limitesDoMes(mes)
  const { data, error } = await supabase
    .from('obra_diario')
    .select('data')
    .eq('obra_id', obraId)
    .eq('situacao', 'aprovado')
    .gte('data', de)
    .lte('data', ate)
  if (error) throw error
  return (data ?? []).map((d) => String(d.data))
}

/**
 * Quantos lançamentos cada dia do mês tem (e quantos com chuva). Só a equipe da obra lê os lançamentos; para o
 * cliente a consulta não roda.
 */
export function useLancamentosDoMes(
  obraId: string | null | undefined,
  mes: string,
  habilitado: boolean
): ReturnType<typeof useQuery<Map<string, LancamentosDoDia>>> {
  return useQuery({
    queryKey: [...CHAVE, 'lancamentos', obraId, mes],
    enabled: !!obraId && habilitado,
    queryFn: async () => {
      const { de, ate } = limitesDoMes(mes)
      const linhas = await lerTodas((a, b) =>
        supabase
          .from('vw_acompanhamento_producao_enriquecida')
          .select('id, data, chuva')
          .eq('obra_id', obraId!)
          .gte('data', de)
          .lte('data', ate)
          .order('data')
          .order('id')
          .range(a, b)
      )
      return lancamentosPorDia(linhas as Array<{ data: string; chuva?: boolean | null }>)
    }
  })
}

/** A obra já tem algum diário (a tela do diário abre para ela mesmo fora da conserva). */
export function useObraTemDiario(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<boolean>> {
  return useQuery({
    queryKey: [...CHAVE, 'existe', obraId],
    enabled: !!obraId,
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('obra_diario')
        .select('id', { count: 'exact', head: true })
        .eq('obra_id', obraId!)
      if (error) throw error
      return (count ?? 0) > 0
    }
  })
}

/** O diário salvo do dia (ou null), com o retrato da última aprovação. */
export function useDiarioDoDia(
  obraId: string | null | undefined,
  data: string | null
): ReturnType<typeof useQuery<ObraDiarioResumo | null>> {
  return useQuery({
    queryKey: [...CHAVE, 'dia', obraId, data],
    enabled: !!obraId && !!data,
    queryFn: async () => {
      const { data: d, error } = await supabase
        .from('vw_obra_diario')
        .select('*')
        .eq('obra_id', obraId!)
        .eq('data', data!)
        .maybeSingle()
      if (error) throw error
      return (d as ObraDiarioResumo | null) ?? null
    }
  })
}

/** As fotos escolhidas do diário, na ordem do relatório. */
export async function carregarFotosDoDiario(diarioIds: string[]): Promise<ObraDiarioFoto[]> {
  if (!diarioIds.length) return []
  const out: ObraDiarioFoto[] = []
  for (let i = 0; i < diarioIds.length; i += 50) {
    const linhas = await lerTodas<ObraDiarioFoto>((a, b) =>
      supabase
        .from('vw_obra_diario_foto')
        .select('*')
        .in('diario_id', diarioIds.slice(i, i + 50))
        .order('diario_id')
        .order('ordem')
        .order('foto_id')
        .range(a, b)
    )
    out.push(...linhas)
  }
  return out
}

export function useFotosDoDiario(
  diarioId: string | null | undefined
): ReturnType<typeof useQuery<ObraDiarioFoto[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'fotos', diarioId],
    enabled: !!diarioId,
    queryFn: () => carregarFotosDoDiario([diarioId!])
  })
}

/** A proposta do dia a partir dos lançamentos (não grava; só a equipe interna da obra). */
export async function montarDiario(obraId: string, data: string): Promise<DiarioProposta> {
  const { data: p, error } = await supabase.rpc('diario_montar', { _obra_id: obraId, _data: data })
  if (error) throw new Error(error.message)
  const r = p as DiarioProposta
  // a montagem anterior à 0109 não devolvia a composição
  return {
    ...r,
    administracao: r.administracao ?? [],
    equipes_da_obra: r.equipes_da_obra ?? [],
    programacao: r.programacao ?? []
  }
}

export function useMontarDiario(
  obraId: string | null | undefined,
  data: string | null,
  habilitado: boolean
): ReturnType<typeof useQuery<DiarioProposta>> {
  return useQuery({
    queryKey: [...CHAVE, 'montar', obraId, data],
    enabled: !!obraId && !!data && habilitado,
    staleTime: 30_000,
    queryFn: () => montarDiario(obraId!, data!)
  })
}

/** Grava o diário do dia (cria em rascunho se ainda não existe). Devolve o id. */
export function useSalvarDiario(): ReturnType<
  typeof useMutation<string, Error, { obraId: string; dados: DiarioSalvar }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obraId, dados }) => {
      const { data, error } = await supabase.rpc('diario_salvar', {
        _obra_id: obraId,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return data as string
    },
    // a tela mostra o erro no próprio lugar
    onError: () => undefined,
    onSuccess: () => invalidarDiario(qc)
  })
}

/** Aprova (trava) ou reabre o diário. */
export function useAprovacaoDiario(): ReturnType<
  typeof useMutation<ObraDiarioResumo, Error, { diarioId: string; acao: 'aprovar' | 'reabrir' }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ diarioId, acao }) => {
      const { data, error } = await supabase.rpc(
        acao === 'aprovar' ? 'diario_aprovar' : 'diario_reabrir',
        { _diario_id: diarioId }
      )
      if (error) throw new Error(error.message)
      return data as ObraDiarioResumo
    },
    onError: () => undefined,
    onSuccess: () => invalidarDiario(qc)
  })
}

/** Exclui o rascunho do dia (o aprovado precisa ser reaberto antes; o banco confere). */
export function useExcluirDiario(): ReturnType<
  typeof useMutation<void, Error, { diarioId: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ diarioId }) => {
      const { data, error } = await supabase
        .from('obra_diario')
        .delete()
        .eq('id', diarioId)
        .select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) throw new Error('O diário não foi excluído: sem permissão ou já excluído.')
    },
    onError: () => undefined,
    onSuccess: () => invalidarDiario(qc)
  })
}

// ── Administração da obra (a estrutura que entra em todo diário; migração 0109) ────────────────────────────────

/** A administração da obra, na ordem gravada. */
export function useAdministracaoDiario(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<DiarioAdministracaoItem[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'administracao', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obra_diario_administracao')
        .select('categoria, descricao, quantidade, vinculo')
        .eq('obra_id', obraId!)
        .order('ordem')
        .order('descricao')
      if (error) throw error
      return ((data ?? []) as DiarioAdministracaoItem[]).map((a) => ({
        ...a,
        quantidade: Number(a.quantidade)
      }))
    }
  })
}

/** Grava a lista inteira da administração da obra (`diario_administracao_salvar`). */
export function useSalvarAdministracaoDiario(): ReturnType<
  typeof useMutation<number, Error, { obraId: string; itens: DiarioAdministracaoItem[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obraId, itens }) => {
      const { data, error } = await supabase.rpc('diario_administracao_salvar', {
        _obra_id: obraId,
        _itens: itens
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: () => invalidarDiario(qc)
  })
}
