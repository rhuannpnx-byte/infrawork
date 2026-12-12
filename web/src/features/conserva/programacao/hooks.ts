/**
 * Programação semanal no web (migração 0083): a semana com os totais (`vw_programacao_semana_resumo`), os itens com
 * o executado (`vw_programacao_item_execucao`), a sugestão (`programacao_sugerir`, não grava) e a gravação pelas
 * funções do banco (`programacao_salvar`, `programacao_enviar`, `programacao_reabrir`, `programacao_copiar`).
 * Com a migração 0114: a prévia da quantidade prevista (`programacao_item_prever`), os lançamentos e as fotos que a
 * equipe ligou ao trecho pelo app e o reabrir do trecho concluído (`programacao_item_reabrir`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type { DemandaItemVista } from '@/types/demandas'
import type {
  ProgramacaoEntrada,
  ProgramacaoFrenteResumo,
  ProgramacaoItemExecucao,
  ProgramacaoSemanaResumo,
  ProgramacaoSugestoes
} from '@/types/programacao'

const CHAVE = ['conserva', 'programacao'] as const

function invalidar(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: CHAVE })
}

const num = (v: unknown): number | null => (v == null ? null : Number(v))

const numerosResumo = (s: ProgramacaoSemanaResumo): ProgramacaoSemanaResumo => ({
  ...s,
  itens: Number(s.itens ?? 0),
  itens_com_execucao: Number(s.itens_com_execucao ?? 0),
  itens_concluidos: Number(s.itens_concluidos ?? 0),
  extensao_programada_m: num(s.extensao_programada_m),
  extensao_executada_m: num(s.extensao_executada_m),
  percentual_executado: num(s.percentual_executado),
  avanco_percentual: num(s.avanco_percentual),
  lancamentos: Number(s.lancamentos ?? 0),
  frentes: ((s.frentes ?? []) as ProgramacaoFrenteResumo[]).map((f) => ({
    ...f,
    itens: Number(f.itens ?? 0),
    itens_com_execucao: Number(f.itens_com_execucao ?? 0),
    itens_concluidos: Number(f.itens_concluidos ?? 0),
    extensao_programada_m: num(f.extensao_programada_m),
    extensao_executada_m: num(f.extensao_executada_m),
    percentual_executado: num(f.percentual_executado),
    avanco_percentual: num(f.avanco_percentual),
    lancamentos: Number(f.lancamentos ?? 0)
  }))
})

const numerosItem = (i: ProgramacaoItemExecucao): ProgramacaoItemExecucao => ({
  ...i,
  posicao_inicio_m: num(i.posicao_inicio_m),
  posicao_fim_m: num(i.posicao_fim_m),
  km_inicial: num(i.km_inicial),
  km_final: num(i.km_final),
  extensao_programada_m: num(i.extensao_programada_m),
  extensao_executada_m: num(i.extensao_executada_m),
  percentual_executado: num(i.percentual_executado),
  lancamentos: Number(i.lancamentos ?? 0),
  item_orcamentario_id: i.item_orcamentario_id ?? null,
  quantidade_prevista: num(i.quantidade_prevista),
  quantidade_manual: !!i.quantidade_manual,
  quantidade_executada: num(i.quantidade_executada),
  avanco_percentual: Number(i.avanco_percentual ?? 0),
  concluido: !!i.concluido,
  concluido_em: i.concluido_em ?? null,
  concluido_por: i.concluido_por ?? null,
  fotos: Number(i.fotos ?? 0),
  lados: i.lados ?? [],
  dias: (i.dias ?? []).map(Number) as ProgramacaoItemExecucao['dias'],
  lados_rotulos: i.lados_rotulos ?? []
})

/** A semana da obra que começa em `inicio` (null quando ainda não existe). */
export function useSemanaProgramacao(
  obraId: string | null | undefined,
  inicio: string
): ReturnType<typeof useQuery<ProgramacaoSemanaResumo | null>> {
  return useQuery({
    queryKey: [...CHAVE, 'semana', obraId, inicio],
    enabled: !!obraId && !!inicio,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_programacao_semana_resumo')
        .select('*')
        .eq('obra_id', obraId!)
        .eq('inicio', inicio)
        .maybeSingle()
      if (error) throw error
      return data ? numerosResumo(data as ProgramacaoSemanaResumo) : null
    }
  })
}

/** Os itens da semana com o executado, na ordem da frente e do item. */
export async function carregarItensSemana(semanaId: string): Promise<ProgramacaoItemExecucao[]> {
  const r = await lerTodas<ProgramacaoItemExecucao>((a, b) =>
    supabase
      .from('vw_programacao_item_execucao')
      .select('*')
      .eq('semana_id', semanaId)
      .order('frente_ordem')
      .order('frente_nome')
      .order('ordem')
      .order('id')
      .range(a, b)
  )
  return r.map(numerosItem)
}

export function useItensSemana(
  semanaId: string | null | undefined
): ReturnType<typeof useQuery<ProgramacaoItemExecucao[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'itens', semanaId],
    enabled: !!semanaId,
    queryFn: () => carregarItensSemana(semanaId!)
  })
}

/** A sugestão de onde cada executor parou (não grava). */
export function useSugestoes(
  obraId: string | null | undefined,
  inicio: string,
  ativo: boolean
): ReturnType<typeof useQuery<ProgramacaoSugestoes>> {
  return useQuery({
    queryKey: [...CHAVE, 'sugestoes', obraId, inicio],
    enabled: !!obraId && !!inicio && ativo,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('programacao_sugerir', {
        _obra_id: obraId!,
        _inicio: inicio
      })
      if (error) throw new Error(error.message)
      return data as ProgramacaoSugestoes
    }
  })
}

/** Os itens de demanda pendentes (aberto e em atendimento) da obra, na ordem do prazo. */
export function useDemandasPendentes(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<DemandaItemVista[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'demandas-pendentes', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const r = await lerTodas<DemandaItemVista>((a, b) =>
        supabase
          .from('vw_demanda_item')
          .select('*')
          .eq('obra_id', obraId!)
          .in('situacao', ['aberto', 'em_atendimento'])
          .order('prazo_efetivo', { nullsFirst: false })
          .order('id')
          .range(a, b)
      )
      return r.map((i) => ({
        ...i,
        posicao_inicio_m: num(i.posicao_inicio_m),
        posicao_fim_m: num(i.posicao_fim_m)
      }))
    }
  })
}

// ── Serviço e quantidade do trecho (0114) ────────────────────────────────────────────────────────────────────

export interface PreviaQuantidade {
  /** null = o sistema não calcula para este serviço e trecho (o planejador digita) */
  quantidade: number | null
  unidade: string | null
}

/** A quantidade que o banco calcularia para o serviço, o trecho e os lados do formulário (não grava). */
export function usePreviaQuantidade(
  obraId: string | null | undefined,
  item: {
    item_orcamentario_id: string
    trecho_id: string
    posicao_inicio_m: number
    posicao_fim_m: number | null
    lados: readonly string[]
  } | null
): ReturnType<typeof useQuery<PreviaQuantidade>> {
  return useQuery({
    queryKey: [...CHAVE, 'previa-quantidade', obraId, item],
    enabled: !!obraId && !!item,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('programacao_item_prever', {
        _obra_id: obraId!,
        _item: item
      })
      if (error) throw new Error(error.message)
      const r = (data ?? {}) as { quantidade?: unknown; unidade?: string | null }
      return { quantidade: num(r.quantidade), unidade: r.unidade ?? null }
    }
  })
}

/**
 * Os lançamentos que a equipe ligou a um trecho programado pelo app, no período: id do lançamento → id do item. A
 * tela junta isso aos lançamentos da semana para listar o que caiu em cada item.
 */
export function useLigadosAosTrechos(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<Map<string, string>>> {
  return useQuery({
    queryKey: [...CHAVE, 'ligados', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    queryFn: async () => {
      const r = await lerTodas<{ id: string; programacao_item_id: string }>((a, b) =>
        supabase
          .from('acompanhamento_producao')
          .select('id, programacao_item_id')
          .eq('obra_id', obraId!)
          .not('programacao_item_id', 'is', null)
          .gte('data', de)
          .lte('data', ate)
          .order('id')
          .range(a, b)
      )
      return new Map(r.map((x) => [x.id, x.programacao_item_id]))
    }
  })
}

/** Uma foto que a equipe tirou no trecho programado. */
export interface FotoDoTrecho {
  id: string
  storage_key: string
  captured_at: string | null
  created_at: string
}

/** As fotos do trecho programado (as que não foram excluídas), da mais antiga para a mais nova. */
export function useFotosDoTrecho(
  itemId: string | null | undefined
): ReturnType<typeof useQuery<FotoDoTrecho[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'fotos-do-trecho', itemId],
    enabled: !!itemId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('acompanhamento_foto')
        .select('id, storage_key, captured_at, created_at')
        .eq('programacao_item_id', itemId!)
        .is('excluida_em', null)
        .order('created_at')
        .order('id')
        .limit(200)
      if (error) throw error
      return (data ?? []) as FotoDoTrecho[]
    }
  })
}

/** O escritório desfaz o "concluído" que a equipe deu no app (o trecho volta para ela com o avanço lançado). */
export function useReabrirTrecho(): ReturnType<
  typeof useMutation<void, Error, { item_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ item_id }) => {
      const { error } = await supabase.rpc('programacao_item_reabrir', { _item_id: item_id })
      if (error) throw new Error(error.message)
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

// ── Gravação ───────────────────────────────────────────────────────────────────────────────────────────────

export function useSalvarProgramacao(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; dados: ProgramacaoEntrada }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, dados }) => {
      const { data, error } = await supabase.rpc('programacao_salvar', {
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

export function useEnviarProgramacao(): ReturnType<
  typeof useMutation<ProgramacaoSemanaResumo, Error, { semana_id: string; reabrir?: boolean }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ semana_id, reabrir }) => {
      const { data, error } = await supabase.rpc(
        reabrir ? 'programacao_reabrir' : 'programacao_enviar',
        { _semana_id: semana_id }
      )
      if (error) throw new Error(error.message)
      return numerosResumo(data as ProgramacaoSemanaResumo)
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useCopiarProgramacao(): ReturnType<
  typeof useMutation<
    string,
    Error,
    { obra_id: string; de: string; para: string; substituir: boolean }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, de, para, substituir }) => {
      const { data, error } = await supabase.rpc('programacao_copiar', {
        _obra_id: obra_id,
        _de: de,
        _para: para,
        _substituir: substituir
      })
      if (error) throw new Error(error.message)
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/**
 * Quantos itens a semana anterior deixou para esta (trecho sem lançamento, por lado, e contagem sem lançamento) e
 * que ainda não foram trazidos. Só conta: `programacao_absorver` com `_simular`.
 */
export function useFaltouDaAnterior(
  obraId: string | null | undefined,
  inicio: string,
  ativo: boolean
): ReturnType<typeof useQuery<number>> {
  return useQuery({
    queryKey: [...CHAVE, 'faltou', obraId, inicio],
    enabled: !!obraId && !!inicio && ativo,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('programacao_absorver', {
        _obra_id: obraId!,
        _inicio: inicio,
        _simular: true
      })
      if (error) throw new Error(error.message)
      return Number(data ?? 0)
    }
  })
}

/** Traz para a semana o que a anterior não executou (não repete o que já veio). Devolve quantos itens entraram. */
export function useTrazerFaltou(): ReturnType<
  typeof useMutation<number, Error, { obra_id: string; inicio: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, inicio }) => {
      const { data, error } = await supabase.rpc('programacao_absorver', {
        _obra_id: obra_id,
        _inicio: inicio
      })
      if (error) throw new Error(error.message)
      return Number(data ?? 0)
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}
