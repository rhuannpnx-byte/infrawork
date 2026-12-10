/**
 * Demandas do cliente no web (migração 0082): tipos da obra, demandas com os itens (vw_demanda_resumo e
 * vw_demanda_item), fotos e lançamentos de um item, e a gravação pelas funções do banco (demanda_tipos_salvar,
 * demanda_salvar, demandas_importar, demandas_importacao_desfazer, demanda_item_atender, demanda_foto_registrar). A
 * exclusão de demanda, de item e o desfazer apagam os arquivos das fotos pela acompanhamento-foto-delete.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type {
  DemandaAtendimentoEntrada,
  DemandaEntrada,
  DemandaFotoEntrada,
  DemandaItemVista,
  DemandaResumo,
  DemandasDesfazerResultado,
  DemandasImportacaoResultado,
  DemandasLote,
  DemandaTipoEntrada,
  DemandaFotoPapel,
  ObraDemandaTipo
} from '@/types/demandas'
import { apagarFotos } from './fotos'

const CHAVE = ['conserva', 'demandas'] as const

/** O que muda as demandas muda a prontidão, os alertas e os lançamentos ligados. */
function invalidar(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: CHAVE })
  void qc.invalidateQueries({ queryKey: ['prontidao'] })
  void qc.invalidateQueries({ queryKey: ['acompanhamento', 'alertas'] })
}

const num = (v: unknown): number => Number(v ?? 0)

// ── Tipos ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface TipoDemandaComUso extends ObraDemandaTipo {
  /** demandas do tipo (com demandas, não se exclui: desativa) */
  demandas: number
}

export function useTiposDemanda(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<TipoDemandaComUso[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'tipos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obra_demanda_tipo')
        .select('*, demanda(count)')
        .eq('obra_id', obraId!)
        .order('ordem')
        .order('nome')
      if (error) throw error
      return ((data ?? []) as (ObraDemandaTipo & { demanda?: { count: number }[] })[]).map(
        ({ demanda, ...t }) => ({ ...t, demandas: num(demanda?.[0]?.count) })
      )
    }
  })
}

export function useSalvarTiposDemanda(): ReturnType<
  typeof useMutation<unknown, Error, { obra_id: string; tipos: DemandaTipoEntrada[] }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, tipos }) => {
      const { data, error } = await supabase.rpc('demanda_tipos_salvar', {
        _obra_id: obra_id,
        _tipos: tipos
      })
      if (error) throw new Error(error.message)
      return data
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

// ── Demandas e itens ───────────────────────────────────────────────────────────────────────────────────────

export interface PeriodoRecebimento {
  /** AAAA-MM-DD (inclusive, -03:00) */
  de: string | null
  ate: string | null
}

const inicioDoDia = (d: string): string => `${d}T00:00:00-03:00`
const fimDoDia = (d: string): string => `${d}T23:59:59.999-03:00`

const numerosResumo = (d: DemandaResumo): DemandaResumo => ({
  ...d,
  itens_total: num(d.itens_total),
  itens_abertos: num(d.itens_abertos),
  itens_em_atendimento: num(d.itens_em_atendimento),
  itens_atendidos: num(d.itens_atendidos),
  itens_cancelados: num(d.itens_cancelados),
  itens_vencidos: num(d.itens_vencidos),
  itens_vencendo: num(d.itens_vencendo),
  itens_atendidos_fora_do_prazo: num(d.itens_atendidos_fora_do_prazo),
  itens_atendidos_sem_foto: num(d.itens_atendidos_sem_foto)
})

const numerosItem = (i: DemandaItemVista): DemandaItemVista => ({
  ...i,
  posicao_inicio_m: i.posicao_inicio_m == null ? null : Number(i.posicao_inicio_m),
  posicao_fim_m: i.posicao_fim_m == null ? null : Number(i.posicao_fim_m),
  fotos_evidencia: num(i.fotos_evidencia),
  fotos_correcao: num(i.fotos_correcao),
  producoes: num(i.producoes)
})

/** As demandas da obra recebidas no período (sem período, todas), na ordem do prazo. */
export function useDemandas(
  obraId: string | null | undefined,
  periodo: PeriodoRecebimento
): ReturnType<typeof useQuery<DemandaResumo[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'resumo', obraId, periodo.de, periodo.ate],
    enabled: !!obraId,
    queryFn: async () => {
      const r = await lerTodas<DemandaResumo>((a, b) => {
        let q = supabase.from('vw_demanda_resumo').select('*').eq('obra_id', obraId!)
        if (periodo.de) q = q.gte('recebida_em', inicioDoDia(periodo.de))
        if (periodo.ate) q = q.lte('recebida_em', fimDoDia(periodo.ate))
        return q.order('prazo_efetivo', { nullsFirst: false }).order('id').range(a, b)
      })
      return r.map(numerosResumo)
    }
  })
}

/** Os itens das demandas da obra recebidas no período, na ordem do prazo. */
export function useItensDemanda(
  obraId: string | null | undefined,
  periodo: PeriodoRecebimento
): ReturnType<typeof useQuery<DemandaItemVista[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'itens', obraId, periodo.de, periodo.ate],
    enabled: !!obraId,
    queryFn: () => carregarItens(obraId!, { periodo })
  })
}

/** Os itens (de uma lista de demandas ou do período), na ordem da demanda e do item. */
export async function carregarItens(
  obraId: string,
  f: { periodo?: PeriodoRecebimento; demandaIds?: string[] }
): Promise<DemandaItemVista[]> {
  const ids = f.demandaIds
  const lotes = ids
    ? Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
        ids.slice(i * 100, i * 100 + 100)
      )
    : [null]
  const out: DemandaItemVista[] = []
  for (const lote of lotes) {
    const r = await lerTodas<DemandaItemVista>((a, b) => {
      let q = supabase.from('vw_demanda_item').select('*').eq('obra_id', obraId)
      if (lote) q = q.in('demanda_id', lote)
      if (f.periodo?.de) q = q.gte('recebida_em', inicioDoDia(f.periodo.de))
      if (f.periodo?.ate) q = q.lte('recebida_em', fimDoDia(f.periodo.ate))
      return q.order('prazo_efetivo', { nullsFirst: false }).order('id').range(a, b)
    })
    out.push(...r.map(numerosItem))
  }
  return out
}

export interface FotoDoItem {
  id: string
  demanda_item_id: string
  papel: DemandaFotoPapel
  storage_key: string
  mime: string | null
  width: number | null
  height: number | null
  captured_at: string | null
  enviado_por: string | null
  obs: string | null
  created_at: string
}

/** As fotos (evidência e correção) dos itens. */
export async function carregarFotos(itemIds: string[]): Promise<FotoDoItem[]> {
  const out: FotoDoItem[] = []
  for (let i = 0; i < itemIds.length; i += 100) {
    const r = await lerTodas<FotoDoItem>((a, b) =>
      supabase
        .from('acompanhamento_foto')
        .select(
          'id, demanda_item_id, papel, storage_key, mime, width, height, captured_at, enviado_por, obs, created_at'
        )
        .in('demanda_item_id', itemIds.slice(i, i + 100))
        .is('excluida_em', null)
        .order('created_at')
        .order('id')
        .range(a, b)
    )
    out.push(...r)
  }
  return out
}

export function useFotosItem(
  itemId: string | null | undefined
): ReturnType<typeof useQuery<FotoDoItem[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'fotos', itemId],
    enabled: !!itemId,
    queryFn: () => carregarFotos([itemId!])
  })
}

export interface LancamentoLigado {
  id: string
  data: string
  servico_display_nome: string
  qtd: number
  unidade: string | null
  equipe_display_nome: string
  trecho_nome: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  lado: string | null
  lado_rotulo: string | null
  criado_por_nome: string | null
}

const COLS_LANC =
  'id, data, servico_display_nome, qtd, unidade, equipe_display_nome, trecho_nome, posicao_inicio_m, posicao_fim_m, lado, lado_rotulo, criado_por_nome'

/** Os lançamentos que atenderam o item. */
export function useLancamentosDoItem(
  itemId: string | null | undefined
): ReturnType<typeof useQuery<LancamentoLigado[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'lancamentos', itemId],
    enabled: !!itemId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vw_acompanhamento_producao_enriquecida')
        .select(COLS_LANC)
        .eq('demanda_item_id', itemId!)
        .order('data')
      if (error) throw error
      return ((data ?? []) as unknown as LancamentoLigado[]).map((l) => ({
        ...l,
        qtd: Number(l.qtd)
      }))
    }
  })
}

/** Lançamentos recentes da obra (no local do item, quando há) para ligar ao atendimento. */
export function useLancamentosParaLigar(
  obraId: string | null | undefined,
  trechoId: string | null,
  desde: string,
  ativo: boolean
): ReturnType<typeof useQuery<LancamentoLigado[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'para-ligar', obraId, trechoId, desde],
    enabled: !!obraId && ativo,
    queryFn: async () => {
      let q = supabase
        .from('vw_acompanhamento_producao_enriquecida')
        .select(COLS_LANC)
        .eq('obra_id', obraId!)
        .is('demanda_item_id', null)
        .gte('data', desde)
      if (trechoId) q = q.eq('trecho_id', trechoId)
      const { data, error } = await q.order('data', { ascending: false }).order('id').limit(200)
      if (error) throw error
      return ((data ?? []) as unknown as LancamentoLigado[]).map((l) => ({
        ...l,
        qtd: Number(l.qtd)
      }))
    }
  })
}

// ── Gravação ───────────────────────────────────────────────────────────────────────────────────────────────

export function useSalvarDemanda(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; dados: DemandaEntrada }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, dados }) => {
      const { data, error } = await supabase.rpc('demanda_salvar', {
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

/** O número da demanda (a avulsa ganha o da obra, AAAA-NNNN, ao ser criada). */
export async function numeroDaDemanda(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('demanda').select('numero').eq('id', id).maybeSingle()
  if (error) return null
  return (data as { numero: string } | null)?.numero ?? null
}

export function useImportarDemandas(): ReturnType<
  typeof useMutation<DemandasImportacaoResultado, Error, { obra_id: string; lote: DemandasLote }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, lote }) => {
      const { data, error } = await supabase.rpc('demandas_importar', {
        _obra_id: obra_id,
        _lote: lote
      })
      if (error) throw new Error(error.message)
      return data as DemandasImportacaoResultado
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** Desfaz o lote e apaga os arquivos das fotos dos itens excluídos. */
export function useDesfazerImportacaoDemandas(): ReturnType<
  typeof useMutation<
    DemandasDesfazerResultado & { fotos_apagadas: number },
    Error,
    { obra_id: string; importacao_id: string }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, importacao_id }) => {
      const { data, error } = await supabase.rpc('demandas_importacao_desfazer', {
        _obra_id: obra_id,
        _importacao_id: importacao_id
      })
      if (error) throw new Error(error.message)
      const r = data as DemandasDesfazerResultado
      const fotos_apagadas = r.fotos.length ? await apagarFotos(r.fotos) : 0
      return { ...r, fotos_apagadas }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useAtenderItem(): ReturnType<
  typeof useMutation<DemandaItemVista, Error, { item_id: string; dados: DemandaAtendimentoEntrada }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ item_id, dados }) => {
      const { data, error } = await supabase.rpc('demanda_item_atender', {
        _item_id: item_id,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return numerosItem(data as DemandaItemVista)
    },
    onError: () => undefined,
    onSuccess: () => {
      invalidar(qc)
      void qc.invalidateQueries({ queryKey: ['acompanhamento'] })
    }
  })
}

export function useRegistrarFotoItem(): ReturnType<
  typeof useMutation<
    { id: string; duplicada: boolean },
    Error,
    { item_id: string; foto: DemandaFotoEntrada; papel: DemandaFotoPapel }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ item_id, foto, papel }) => {
      const { data, error } = await supabase.rpc('demanda_foto_registrar', {
        _item_id: item_id,
        _dados: { ...foto, papel }
      })
      if (error) throw new Error(error.message)
      return data as { id: string; duplicada: boolean }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** Apaga uma foto do item (registro e arquivo). */
export function useApagarFotoItem(): ReturnType<
  typeof useMutation<number, Error, { foto_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ foto_id }) => apagarFotos([foto_id]),
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

async function fotosDosItens(itemIds: string[]): Promise<string[]> {
  return (await carregarFotos(itemIds)).map((f) => f.id)
}

/** Exclui a demanda (os itens vão junto) e apaga os arquivos das fotos dela. */
export function useExcluirDemanda(): ReturnType<
  typeof useMutation<{ fotos_apagadas: number }, Error, { obra_id: string; demanda_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, demanda_id }) => {
      const { data: itens, error: e1 } = await supabase
        .from('demanda_item')
        .select('id')
        .eq('demanda_id', demanda_id)
      if (e1) throw new Error(e1.message)
      const fotos = await fotosDosItens(((itens ?? []) as { id: string }[]).map((i) => i.id))
      const { error, count } = await supabase
        .from('demanda')
        .delete({ count: 'exact' })
        .eq('id', demanda_id)
        .eq('obra_id', obra_id)
      if (error) throw new Error(error.message)
      if (!count) throw new Error('A demanda não foi excluída (sem permissão ou já excluída).')
      return { fotos_apagadas: fotos.length ? await apagarFotos(fotos) : 0 }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** Exclui um item sem atendimento (o banco recusa o que já foi atendido) e apaga os arquivos das fotos dele. */
export function useExcluirItem(): ReturnType<
  typeof useMutation<
    { fotos_apagadas: number },
    Error,
    { obra_id: string; demanda_id: string; item_id: string }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, demanda_id, item_id }) => {
      const fotos = await fotosDosItens([item_id])
      const { error } = await supabase.rpc('demanda_salvar', {
        _obra_id: obra_id,
        _dados: { id: demanda_id, itens: [{ id: item_id, remover: true }] }
      })
      if (error) throw new Error(error.message)
      return { fotos_apagadas: fotos.length ? await apagarFotos(fotos) : 0 }
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

/** As demandas da obra (tipo e número), para a prévia da importação dizer o que já existe. */
export async function carregarExistentes(
  obraId: string
): Promise<{ id: string; tipo_id: string; numero: string }[]> {
  return lerTodas((a, b) =>
    supabase
      .from('demanda')
      .select('id, tipo_id, numero')
      .eq('obra_id', obraId)
      .order('id')
      .range(a, b)
  )
}
