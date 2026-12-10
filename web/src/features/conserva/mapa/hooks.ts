/**
 * Diagrama da rodovia e memória de quantidades (migração 0085): o mapa por faixa e lado (conserva_mapa, só leitura), os
 * lançamentos de uma faixa, a memória de quantidades por local (obra_trecho_memoria, gravada por
 * trecho_memoria_salvar), a meta diária da frente (obra_frente.meta_diaria) e os itens de demanda pendentes do local
 * (vw_demanda_item).
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type { Lado } from '@/types/conserva'
import type {
  ConservaMapa,
  ConservaMapaFiltro,
  LinhaMemoriaInput,
  MetaDiaria,
  ObraTrechoMemoria
} from '@/types/conserva-mapa'
import type { DemandaItemVista } from '@/types/demandas'
import type { LancamentoConserva } from '../hooks'

const CHAVE = ['conserva', 'mapa'] as const

/** O local em faixas × lados (não grava). */
export function useConservaMapa(
  obraId: string | null | undefined,
  trechoId: string | null | undefined,
  filtro: ConservaMapaFiltro,
  habilitado = true
): ReturnType<typeof useQuery<ConservaMapa>> {
  return useQuery({
    queryKey: [...CHAVE, 'mapa', obraId, trechoId, filtro],
    enabled: !!obraId && !!trechoId && habilitado,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('conserva_mapa', {
        _obra_id: obraId!,
        _trecho_id: trechoId!,
        _filtro: filtro
      })
      if (error) throw new Error(error.message)
      return data as unknown as ConservaMapa
    }
  })
}

const COLS_FAIXA =
  'id, obra_id, data, item_orcamentario_id, servico_nome, servico_grupo_descricao, qtd, qtd_convertida, unidade, ' +
  'unidade_plano, obs, origem, equipe_id, equipe_display_nome, trecho_id, trecho_nome, posicao_inicio_m, ' +
  'posicao_fim_m, frente_id, frente_nome, frente_layout, contrato_id, contrato_numero, equipamento_id, ' +
  'equipamento_apelido, lado, lado_rotulo, faixa, comprimento_m, largura_m, espessura_m, chuva, fotos_count, created_at'

export type LancamentoDaFaixa = LancamentoConserva & { qtd_convertida: number }

/**
 * Os lançamentos do local que tocam o trecho [inicio, fim] (metros internos), no período, de todos os lados; o
 * filtro de frente e serviço é feito por quem chama (a frente "efetiva" do lançamento sem frente é a única que tem
 * o serviço).
 */
export function useLancamentosDaFaixa(
  obraId: string | null | undefined,
  trechoId: string | null | undefined,
  trecho: { inicio_m: number; fim_m: number } | null,
  periodo: { de: string | null; ate: string }
): ReturnType<typeof useQuery<LancamentoDaFaixa[]>> {
  return useQuery({
    queryKey: [
      ...CHAVE,
      'faixa',
      obraId,
      trechoId,
      trecho?.inicio_m,
      trecho?.fim_m,
      periodo.de,
      periodo.ate
    ],
    enabled: !!obraId && !!trechoId && !!trecho,
    queryFn: async () => {
      const brutas = await lerTodas<Record<string, unknown>>((a, b) => {
        let q = supabase
          .from('vw_acompanhamento_producao_enriquecida')
          .select(COLS_FAIXA)
          .eq('obra_id', obraId!)
          .eq('trecho_id', trechoId!)
          .not('posicao_inicio_m', 'is', null)
          .lte('data', periodo.ate)
        if (periodo.de) q = q.gte('data', periodo.de)
        return q.order('data', { ascending: false }).order('id').range(a, b)
      })
      const lo = trecho!.inicio_m
      const hi = trecho!.fim_m
      return brutas
        .map((l) => {
          const pi = Number(l.posicao_inicio_m)
          const pf = l.posicao_fim_m == null ? pi : Number(l.posicao_fim_m)
          return {
            ...(l as unknown as LancamentoDaFaixa),
            qtd: Number(l.qtd ?? 0),
            qtd_convertida: Number(l.qtd_convertida ?? l.qtd ?? 0),
            posicao_inicio_m: pi,
            posicao_fim_m: l.posicao_fim_m == null ? null : pf,
            comprimento_m: l.comprimento_m == null ? null : Number(l.comprimento_m),
            largura_m: l.largura_m == null ? null : Number(l.largura_m),
            espessura_m: l.espessura_m == null ? null : Number(l.espessura_m),
            chuva: !!l.chuva,
            tem_gps: false,
            gps_desvio_m: null,
            estaca_inicial: null,
            estaca_final: null,
            encarregado_id: null,
            importacao_id: null
          }
        })
        .filter((l) => {
          const a = Math.min(l.posicao_inicio_m!, l.posicao_fim_m ?? l.posicao_inicio_m!)
          const b = Math.max(l.posicao_inicio_m!, l.posicao_fim_m ?? l.posicao_inicio_m!)
          // o de extensão, com sobreposição; o ponto, dentro (o fim do local fecha a última faixa)
          return b > a ? Math.min(b, hi) > Math.max(a, lo) : a >= lo && a <= hi
        })
    }
  })
}

// ── Memória de quantidades ──

/** A memória geral (sem serviço) e a dos serviços da obra, todas as faixas. */
export function useMemoriaObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ObraTrechoMemoria[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'memoria', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const r = await lerTodas<ObraTrechoMemoria>((a, b) =>
        supabase
          .from('obra_trecho_memoria')
          .select('*')
          .eq('obra_id', obraId!)
          .order('trecho_id')
          .order('posicao_inicio_m')
          .order('id')
          .range(a, b)
      )
      return r.map((m) => ({
        ...m,
        posicao_inicio_m: Number(m.posicao_inicio_m),
        posicao_fim_m: Number(m.posicao_fim_m),
        area_m2: Number(m.area_m2),
        largura_m: m.largura_m == null ? null : Number(m.largura_m)
      }))
    }
  })
}

export interface SalvarMemoriaInput {
  trecho_id: string
  linhas: LinhaMemoriaInput[]
  /** troca a memória do local nos serviços das linhas (lista vazia apaga a memória inteira do local) */
  substituir?: boolean
  /** a meta diária da frente (a linha Meta/Dia da planilha) */
  meta?: { frente_id: string; meta_diaria: MetaDiaria } | null
}

export function useSalvarMemoria(): ReturnType<
  typeof useMutation<number, Error, SalvarMemoriaInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ trecho_id, linhas, substituir = true, meta }) => {
      const { data, error } = await supabase.rpc('trecho_memoria_salvar', {
        _trecho_id: trecho_id,
        _linhas: linhas,
        _substituir: substituir
      })
      if (error) throw new Error(error.message)
      if (meta) {
        const r = await supabase
          .from('obra_frente')
          .update({ meta_diaria: meta.meta_diaria })
          .eq('id', meta.frente_id)
        if (r.error)
          throw new Error(`A memória foi gravada, mas a meta da frente não: ${r.error.message}`)
      }
      return Number(data ?? 0)
    },
    onError: () => undefined,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...CHAVE] })
      void qc.invalidateQueries({ queryKey: ['conserva', 'frentes'] })
    }
  })
}

/** Grava a meta diária da frente (null apaga). */
export function useSalvarMetaFrente(): ReturnType<
  typeof useMutation<void, Error, { frente_id: string; meta_diaria: MetaDiaria | null }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ frente_id, meta_diaria }) => {
      const { error } = await supabase
        .from('obra_frente')
        .update({ meta_diaria })
        .eq('id', frente_id)
      if (error) throw new Error(error.message)
    },
    onError: () => undefined,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['conserva', 'frentes'] })
      void qc.invalidateQueries({ queryKey: [...CHAVE] })
    }
  })
}

// ── Demandas pendentes do local ──

export interface ItemDemandaMapa {
  id: string
  trecho_id: string
  posicao_inicio_m: number
  posicao_fim_m: number | null
  lado: Lado | null
  elemento: string | null
  acao: string | null
  tipo_nome: string
  numero: string
  prazo_efetivo: string | null
  vencido: boolean | null
  situacao: DemandaItemVista['situacao']
  frente_id: string | null
}

/** Os itens de demanda pendentes (abertos ou em atendimento) do local, com posição. */
export function useDemandasPendentesDoLocal(
  obraId: string | null | undefined,
  trechoId: string | null | undefined
): ReturnType<typeof useQuery<ItemDemandaMapa[]>> {
  return useQuery({
    queryKey: [...CHAVE, 'demandas', obraId, trechoId],
    enabled: !!obraId && !!trechoId,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await lerTodas<Record<string, unknown>>((a, b) =>
        supabase
          .from('vw_demanda_item')
          .select(
            'id, trecho_id, posicao_inicio_m, posicao_fim_m, lado, elemento, acao, tipo_nome, numero, prazo_efetivo, vencido, situacao, frente_id'
          )
          .eq('obra_id', obraId!)
          .eq('trecho_id', trechoId!)
          .in('situacao', ['aberto', 'em_atendimento'])
          .not('posicao_inicio_m', 'is', null)
          .order('posicao_inicio_m')
          .order('id')
          .range(a, b)
      )
      return r.map((i) => ({
        ...(i as unknown as ItemDemandaMapa),
        posicao_inicio_m: Number(i.posicao_inicio_m),
        posicao_fim_m: i.posicao_fim_m == null ? null : Number(i.posicao_fim_m)
      }))
    }
  })
}
