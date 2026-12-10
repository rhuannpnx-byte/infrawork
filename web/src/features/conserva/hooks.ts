/**
 * Obra de conserva (migrações 0078, 0079 e 0081): modalidade da obra, contratos, frentes de serviço (e os serviços
 * de cada uma), serviços com a forma de medir, equipamentos com apelido, marcos de km e os lançamentos da conserva.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type { ModoMedicao } from '@/lib/medida/calculo'
import type { MetaDiaria } from '@/types/conserva-mapa'
import type {
  FrenteExecutor,
  FrenteLayout,
  Lado,
  ObraContrato,
  ObraEquipamento,
  ObraFrente,
  ObraModalidade,
  ObraTrechoMarco,
  ServicoConservaInput
} from '@/types/conserva'

const CHAVE = 'conserva'

/** O que muda o cadastro muda a prontidão, o catálogo do lançamento e a lista de serviços. */
function invalidar(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: [CHAVE] })
  void qc.invalidateQueries({ queryKey: ['prontidao'] })
  void qc.invalidateQueries({ queryKey: ['servico-parametro'] })
  void qc.invalidateQueries({ queryKey: ['acompanhamento', 'itens-lancaveis'] })
}

// ── Modalidade ─────────────────────────────────────────────────────────────────────────────────────────────

/** A modalidade da obra (obra ou conserva). null enquanto carrega. */
export function useModalidadeObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ObraModalidade>> {
  return useQuery({
    queryKey: [CHAVE, 'modalidade', obraId],
    enabled: !!obraId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obras')
        .select('modalidade')
        .eq('id', obraId!)
        .single()
      if (error) throw error
      return ((data as { modalidade?: ObraModalidade }).modalidade ?? 'obra') as ObraModalidade
    }
  })
}

export function useDefinirModalidade(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; modalidade: ObraModalidade }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, modalidade }) => {
      const { data, error } = await supabase.rpc('obra_definir_modalidade', {
        _obra_id: obra_id,
        _modalidade: modalidade
      })
      if (error) throw new Error(error.message)
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => {
      invalidar(qc)
      void qc.invalidateQueries({ queryKey: ['gerencial'] })
    }
  })
}

// ── Contratos ──────────────────────────────────────────────────────────────────────────────────────────────

export function useContratos(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ObraContrato[]>> {
  return useQuery({
    queryKey: [CHAVE, 'contratos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obra_contrato')
        .select('*')
        .eq('obra_id', obraId!)
        .order('ordem')
        .order('numero')
      if (error) throw error
      return (data ?? []) as ObraContrato[]
    }
  })
}

export type ContratoInput = Partial<
  Pick<
    ObraContrato,
    'numero' | 'nome' | 'cliente' | 'vigencia_inicio' | 'vigencia_fim' | 'ativo' | 'ordem'
  >
> & { id?: string; obra_id: string }

export function useSalvarContrato(): ReturnType<typeof useMutation<void, Error, ContratoInput>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, obra_id, ...p }) => {
      const r = id
        ? await supabase.from('obra_contrato').update(p).eq('id', id)
        : await supabase.from('obra_contrato').insert({ ...p, obra_id })
      if (r.error)
        throw new Error(
          /uq_obra_contrato_numero|duplicate/.test(r.error.message)
            ? 'Já existe um contrato com esse número nesta obra.'
            : r.error.message
        )
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useExcluirContrato(): ReturnType<typeof useMutation<void, Error, { id: string }>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { error } = await supabase.from('obra_contrato').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSuccess: () => invalidar(qc)
  })
}

// ── Frentes ────────────────────────────────────────────────────────────────────────────────────────────────

export interface FrenteComServicos extends ObraFrente {
  servicos: { item_orcamentario_id: string; rotulo: string | null; ordem: number }[]
}

export function useFrentes(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<FrenteComServicos[]>> {
  return useQuery({
    queryKey: [CHAVE, 'frentes', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const [f, s] = await Promise.all([
        supabase
          .from('obra_frente')
          .select('*')
          .eq('obra_id', obraId!)
          .order('ordem')
          .order('nome'),
        supabase
          .from('obra_frente_servico')
          .select('frente_id, item_orcamentario_id, rotulo, ordem')
          .eq('obra_id', obraId!)
          .order('ordem')
      ])
      if (f.error) throw f.error
      if (s.error) throw s.error
      const servicos = (s.data ?? []) as {
        frente_id: string
        item_orcamentario_id: string
        rotulo: string | null
        ordem: number
      }[]
      return ((f.data ?? []) as ObraFrente[]).map((x) => ({
        ...x,
        servicos: servicos
          .filter((y) => y.frente_id === x.id)
          .map(({ item_orcamentario_id, rotulo, ordem }) => ({
            item_orcamentario_id,
            rotulo,
            ordem
          }))
      }))
    }
  })
}

export interface FrenteInput {
  id?: string
  obra_id: string
  nome?: string
  contrato_id?: string | null
  layout?: FrenteLayout
  executor?: FrenteExecutor
  ordem?: number
  ativa?: boolean
  /** troca a lista de serviços da frente (na ordem) */
  servicos?: { item_orcamentario_id: string; rotulo?: string | null }[]
}

export function useSalvarFrente(): ReturnType<typeof useMutation<string, Error, FrenteInput>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, obra_id, servicos, ...p }) => {
      let frenteId = id
      if (id) {
        if (Object.keys(p).length) {
          const { error } = await supabase.from('obra_frente').update(p).eq('id', id)
          if (error) throw new Error(mensagemFrente(error.message))
        }
      } else {
        const { data, error } = await supabase
          .from('obra_frente')
          .insert({ ...p, obra_id })
          .select('id')
          .single()
        if (error) throw new Error(mensagemFrente(error.message))
        frenteId = (data as { id: string }).id
      }
      if (servicos) {
        const { error } = await supabase.rpc('conserva_frente_servicos_salvar', {
          _frente_id: frenteId!,
          _servicos: servicos.map((s, i) => ({ ...s, ordem: i + 1 }))
        })
        if (error) throw new Error(error.message)
      }
      return frenteId!
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

const mensagemFrente = (m: string): string =>
  /uq_obra_frente_nome|duplicate/.test(m) ? 'Já existe uma frente com esse nome nesta obra.' : m

export function useExcluirFrente(): ReturnType<typeof useMutation<void, Error, { id: string }>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { error } = await supabase.from('obra_frente').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSuccess: () => invalidar(qc)
  })
}

// ── Serviços ───────────────────────────────────────────────────────────────────────────────────────────────

export interface ServicoConserva {
  id: string
  codigo: string
  descricao: string
  unidade: string | null
  quantidade_referencia: number | null
  servico_codigo: string | null
  modo_medicao: ModoMedicao
  medida_fator: number
  pede_lado: boolean
  pede_faixa: boolean
  pede_chuva: boolean
  pede_gps: boolean
  exige_local: boolean
  controla_material: boolean
  material_recurso_id: string | null
  material_unidade: string | null
  /** meta por dia de trabalho, por lado ou total, na unidade da forma de medir (null = sem meta) */
  meta_diaria: MetaDiaria | null
  /** parágrafo padrão que descreve o serviço no diário de obra (null = sem texto) */
  texto_diario: string | null
}

/** Os serviços lançáveis da obra (agrupadores com serviço de custo) com a forma de medir. */
export function useServicosConserva(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<ServicoConserva[]>> {
  return useQuery({
    queryKey: [CHAVE, 'servicos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const [itens, pars] = await Promise.all([
        lerTodas((de, ate) =>
          supabase
            .from('item_orcamentario')
            .select(
              'id, codigo, descricao, unidade_referencia, quantidade_referencia, servico:servico_id(codigo, unidade)'
            )
            .eq('obra_id', obraId!)
            .eq('tipo', 'servico_grupo')
            .is('indireto_id', null)
            .not('servico_id', 'is', null)
            .order('ordem')
            .order('codigo')
            .order('id')
            .range(de, ate)
        ),
        supabase
          .from('servico_parametro')
          .select(
            'item_orcamentario_id, modo_medicao, medida_fator, pede_lado, pede_faixa, pede_chuva, pede_gps, exige_local, controla_material, material_recurso_id, material_unidade, meta_diaria, texto_diario'
          )
          .eq('obra_id', obraId!)
      ])
      if (pars.error) throw pars.error
      const par = new Map(
        ((pars.data ?? []) as Record<string, unknown>[]).map((p) => [
          p.item_orcamentario_id as string,
          p
        ])
      )
      return (
        itens as unknown as {
          id: string
          codigo: string
          descricao: string
          unidade_referencia: string | null
          quantidade_referencia: number | null
          servico: { codigo: string; unidade: string | null } | null
        }[]
      ).map((i) => {
        const p = par.get(i.id) ?? {}
        return {
          id: i.id,
          codigo: i.codigo,
          descricao: i.descricao,
          unidade: i.servico?.unidade ?? i.unidade_referencia,
          quantidade_referencia: i.quantidade_referencia,
          servico_codigo: i.servico?.codigo ?? null,
          modo_medicao: (p.modo_medicao as ModoMedicao) ?? 'quantidade',
          medida_fator: Number(p.medida_fator ?? 1),
          pede_lado: !!p.pede_lado,
          pede_faixa: !!p.pede_faixa,
          pede_chuva: !!p.pede_chuva,
          pede_gps: !!p.pede_gps,
          exige_local: !!p.exige_local,
          controla_material: !!p.controla_material,
          material_recurso_id: (p.material_recurso_id as string | null) ?? null,
          material_unidade: (p.material_unidade as string | null) ?? null,
          meta_diaria: (p.meta_diaria as MetaDiaria | null) ?? null,
          texto_diario: (p.texto_diario as string | null) ?? null
        }
      })
    }
  })
}

export function useSalvarServicoConserva(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; servico: ServicoConservaInput }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, servico }) => {
      const { data, error } = await supabase.rpc('conserva_servico_salvar', {
        _obra_id: obra_id,
        _servico: servico
      })
      if (error) throw new Error(error.message)
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => {
      invalidar(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento'] })
    }
  })
}

// ── Equipamentos ───────────────────────────────────────────────────────────────────────────────────────────

export interface EquipamentoObra extends ObraEquipamento {
  veiculo: {
    prefixo: string | null
    placa: string | null
    tipo: string
    modelo: string | null
  } | null
}

export function useEquipamentosObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<EquipamentoObra[]>> {
  return useQuery({
    queryKey: [CHAVE, 'equipamentos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('obra_equipamento')
        .select('*, veiculo:veiculo_id(prefixo, placa, tipo, modelo)')
        .eq('obra_id', obraId!)
        .order('apelido')
      if (error) throw error
      return (data ?? []) as unknown as EquipamentoObra[]
    }
  })
}

export interface VeiculoFrota {
  id: string
  prefixo: string | null
  placa: string | null
  tipo: string
  modelo: string | null
}

/** Os veículos da frota que a obra enxerga (`veiculos_da_obra`). */
export function useVeiculosDaObra(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<VeiculoFrota[]>> {
  return useQuery({
    queryKey: [CHAVE, 'veiculos', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('veiculos_da_obra', { _obra_id: obraId! })
      if (error) throw error
      return ((data ?? []) as VeiculoFrota[]).sort((a, b) =>
        (a.prefixo ?? a.placa ?? '').localeCompare(b.prefixo ?? b.placa ?? '', 'pt-BR', {
          numeric: true
        })
      )
    }
  })
}

export interface EquipamentoInput {
  id?: string
  obra_id: string
  veiculo_id?: string | null
  apelido?: string
  equipe_id?: string | null
  ativo?: boolean
}

export function useSalvarEquipamento(): ReturnType<
  typeof useMutation<void, Error, EquipamentoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, obra_id, ...p }) => {
      const r = id
        ? await supabase.from('obra_equipamento').update(p).eq('id', id)
        : await supabase.from('obra_equipamento').insert({ ...p, obra_id })
      if (r.error)
        throw new Error(
          /uq_obra_equipamento_apelido/.test(r.error.message)
            ? 'Já existe um equipamento com esse apelido nesta obra.'
            : /uq_obra_equipamento_veiculo/.test(r.error.message)
              ? 'Esse veículo já ocupa outra vaga nesta obra.'
              : r.error.message
        )
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export function useExcluirEquipamento(): ReturnType<
  typeof useMutation<void, Error, { id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { error } = await supabase.from('obra_equipamento').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSuccess: () => invalidar(qc)
  })
}

// ── Marcos de km ───────────────────────────────────────────────────────────────────────────────────────────

export function useMarcosTrecho(
  trechoId: string | null | undefined
): ReturnType<typeof useQuery<ObraTrechoMarco[]>> {
  return useQuery({
    queryKey: [CHAVE, 'marcos', trechoId],
    enabled: !!trechoId,
    queryFn: async () => {
      const r = await lerTodas((de, ate) =>
        supabase
          .from('obra_trecho_marco')
          .select('*')
          .eq('trecho_id', trechoId!)
          .order('km')
          .order('id')
          .range(de, ate)
      )
      return (r as unknown as ObraTrechoMarco[]).map((m) => ({
        ...m,
        km: Number(m.km),
        lat: Number(m.lat),
        lng: Number(m.lng),
        dist_m: Number(m.dist_m),
        posicao_m: Number(m.posicao_m)
      }))
    }
  })
}

export function useSalvarMarcos(): ReturnType<
  typeof useMutation<
    number,
    Error,
    { trecho_id: string; marcos: { km: number; lat: number; lng: number }[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ trecho_id, marcos }) => {
      const { data, error } = await supabase.rpc('trecho_marcos_salvar', {
        _trecho_id: trecho_id,
        _marcos: marcos
      })
      if (error) throw new Error(error.message)
      return data as number
    },
    onError: () => undefined,
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: [CHAVE, 'marcos', v.trecho_id] })
      void qc.invalidateQueries({ queryKey: ['prontidao'] })
    }
  })
}

// ── Lançamentos da conserva ────────────────────────────────────────────────────────────────────────────────

/** As colunas da view que a grade e a planilha usam. */
const COLS =
  'id, obra_id, data, item_orcamentario_id, servico_nome, servico_grupo_descricao, qtd, unidade, unidade_plano, ' +
  'obs, origem, importacao_id, equipe_id, equipe_display_nome, encarregado_id, trecho_id, trecho_nome, ' +
  'posicao_inicio_m, posicao_fim_m, estaca_inicial, estaca_final, frente_id, frente_nome, frente_layout, ' +
  'contrato_id, contrato_numero, equipamento_id, equipamento_apelido, lado, lado_rotulo, faixa, comprimento_m, ' +
  'largura_m, espessura_m, chuva, gps_desvio_m, tem_gps, fotos_count, created_at'

export interface LancamentoConserva {
  id: string
  obra_id: string
  data: string
  item_orcamentario_id: string | null
  servico_nome: string
  servico_grupo_descricao: string | null
  qtd: number
  unidade: string | null
  unidade_plano: string | null
  obs: string | null
  origem: string
  importacao_id: string | null
  equipe_id: string | null
  equipe_display_nome: string
  encarregado_id: string | null
  trecho_id: string | null
  trecho_nome: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  estaca_inicial: string | null
  estaca_final: string | null
  frente_id: string | null
  frente_nome: string | null
  frente_layout: FrenteLayout | null
  contrato_id: string | null
  contrato_numero: string | null
  equipamento_id: string | null
  equipamento_apelido: string | null
  lado: Lado | null
  lado_rotulo: string | null
  faixa: string | null
  comprimento_m: number | null
  largura_m: number | null
  espessura_m: number | null
  chuva: boolean
  gps_desvio_m: number | null
  tem_gps: boolean
  fotos_count: number
  created_at: string
  /** marcado pela leitura do SIGA quando o lançamento foi alterado lá (quando a view expõe) */
  alterado_siga?: boolean | null
  /** toneladas do material (t) do lançamento */
  toneladas?: number | null
}

/** Os lançamentos da conserva no período (das frentes da obra), com as toneladas do material. */
export function useLancamentosConserva(
  obraId: string | null | undefined,
  de: string,
  ate: string
): ReturnType<typeof useQuery<LancamentoConserva[]>> {
  return useQuery({
    queryKey: ['acompanhamento', 'conserva', obraId, de, ate],
    enabled: !!obraId && !!de && !!ate,
    queryFn: () => carregarLancamentosConserva(obraId!, de, ate)
  })
}

export async function carregarLancamentosConserva(
  obraId: string,
  de: string,
  ate: string
): Promise<LancamentoConserva[]> {
  const ler = (colunas: string): Promise<unknown[]> =>
    lerTodas((a, b) =>
      supabase
        .from('vw_acompanhamento_producao_enriquecida')
        .select(colunas)
        .eq('obra_id', obraId)
        .not('frente_id', 'is', null)
        .gte('data', de)
        .lte('data', ate)
        .order('data')
        .order('id')
        .range(a, b)
    )
  // a marca de divergência com o SIGA (divergente_siga) entra quando a view a tiver
  let brutas: (LancamentoConserva & { divergente_siga?: unknown })[]
  try {
    brutas = (await ler(`${COLS}, divergente_siga`)) as typeof brutas
  } catch (e) {
    if (!/divergente_siga|42703|does not exist/i.test(String((e as Error)?.message ?? e))) throw e
    brutas = (await ler(COLS)) as typeof brutas
  }
  const linhas: LancamentoConserva[] = brutas.map(({ divergente_siga, ...l }) => ({
    ...l,
    alterado_siga: divergente_siga != null
  }))
  // toneladas reais: o material em t dos lançamentos (o "Toneladas real" da correção de patologias); em lotes de
  // 100 ids (a lista vai no endereço da consulta)
  const ids = linhas.map((l) => l.id)
  const toneladas = new Map<string, number>()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from('acompanhamento_producao_material')
      .select('producao_id, quantidade, unidade')
      .in('producao_id', ids.slice(i, i + 100))
    if (error) throw error
    for (const m of (data ?? []) as {
      producao_id: string
      quantidade: number | null
      unidade: string | null
    }[])
      if (m.quantidade != null && /^(t|ton|tonelada)s?$/i.test((m.unidade ?? '').trim()))
        toneladas.set(m.producao_id, (toneladas.get(m.producao_id) ?? 0) + Number(m.quantidade))
  }
  return linhas.map((l) => ({
    ...l,
    qtd: Number(l.qtd),
    posicao_inicio_m: l.posicao_inicio_m == null ? null : Number(l.posicao_inicio_m),
    posicao_fim_m: l.posicao_fim_m == null ? null : Number(l.posicao_fim_m),
    comprimento_m: l.comprimento_m == null ? null : Number(l.comprimento_m),
    largura_m: l.largura_m == null ? null : Number(l.largura_m),
    espessura_m: l.espessura_m == null ? null : Number(l.espessura_m),
    gps_desvio_m: l.gps_desvio_m == null ? null : Number(l.gps_desvio_m),
    toneladas: toneladas.get(l.id) ?? null
  }))
}

/** Grava os lançamentos importados (uma transação; desfaz pela importação). */
export function useImportarConserva(): ReturnType<
  typeof useMutation<
    { inseridos: number; importacao_id: string },
    Error,
    { registros: Record<string, unknown>[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ registros }) => {
      const importacao_id = crypto.randomUUID()
      // em lotes de 500, todos com a mesma importação (desfazer apaga todos)
      let inseridos = 0
      for (let i = 0; i < registros.length; i += 500) {
        const { data, error } = await supabase.rpc('producao_salvar', {
          _registros: registros.slice(i, i + 500),
          _origem: 'importacao',
          _importacao_id: importacao_id
        })
        if (error) {
          if (inseridos > 0)
            await supabase
              .from('acompanhamento_producao')
              .delete()
              .eq('importacao_id', importacao_id)
          throw new Error(error.message)
        }
        inseridos += ((data as { ids: string[] }).ids ?? []).length
      }
      return { inseridos, importacao_id }
    },
    onError: () => undefined,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['acompanhamento'] })
      void qc.invalidateQueries({ queryKey: ['prontidao'] })
    }
  })
}
