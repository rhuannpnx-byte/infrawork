import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidarCadeia } from '@/lib/query/cadeia'
import { supabase } from '@/lib/supabase/client'
import type { GradeIndireto } from '@/lib/indireto/grade'
import type {
  EfetivoDoMes,
  EfetivoMesDetalhe,
  ParamRegra,
  RegraIndireto
} from '@/lib/indireto/efetivo'
import {
  ancoraDoPlano,
  mesesEntre,
  planoDosMeses,
  type AncoraMeses,
  type PlanoDosMeses
} from '@/lib/indireto/meses'
import type { Indireto, IndiretoModo, IndiretoTipo } from '@/types/orcamento'

const COLUNAS =
  'id, obra_id, parent_id, codigo, descricao, tipo, valor_total, distribuicao_perc, ordem, created_at, modo, meses, grade_rev'

/** Itens de custo indireto cadastrados na obra. */
export async function carregarIndireto(obraId: string): Promise<Indireto[]> {
  const { data, error } = await supabase
    .from('indireto_item')
    .select(COLUNAS)
    .eq('obra_id', obraId)
    .order('ordem')
    .order('codigo')
  if (error) throw error
  return (data ?? []) as Indireto[]
}

export function useIndireto(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<Indireto[]>> {
  return useQuery({
    queryKey: ['orcamento', 'indireto', obraId],
    enabled: !!obraId,
    queryFn: () => carregarIndireto(obraId!)
  })
}

export interface UpsertIndiretoInput {
  id?: string
  obra_id: string
  parent_id?: string | null
  codigo: string
  descricao: string
  tipo: IndiretoTipo
  /**
   * Só no valor fechado. No item em composição mês a mês o total é a soma da grade (o banco recusa a edição):
   * deixe sem.
   */
  valor_total?: number
  distribuicao_perc?: number
  ordem?: number
  /** Só na criação: o item pode nascer em composição mês a mês. O modo de um item existente muda por `useDefinirModoIndireto`. */
  modo?: IndiretoModo
  /** Só na criação analítica: meses da grade (sem informar, o banco usa os meses do plano; sem plano, 12). */
  meses?: number | null
}

export function useUpsertIndireto(): ReturnType<
  typeof useMutation<{ id: string }, Error, UpsertIndiretoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...body }) => {
      const payload: Record<string, unknown> = {
        obra_id: body.obra_id,
        parent_id: body.parent_id ?? null,
        codigo: body.codigo.trim(),
        descricao: body.descricao.trim(),
        tipo: body.tipo,
        distribuicao_perc: body.distribuicao_perc ?? 1.0,
        ordem: body.ordem ?? 0
      }
      if (body.valor_total !== undefined) payload.valor_total = body.valor_total
      if (id) {
        const { error } = await supabase.from('indireto_item').update(payload).eq('id', id)
        if (error) throw error
        return { id }
      }
      if (body.modo === 'analitico') {
        // nasce com a grade vazia: o total é a soma da grade (zero até preencher)
        payload.modo = 'analitico'
        payload.meses = body.meses ?? null
        payload.valor_total = 0
      }
      const { data, error } = await supabase
        .from('indireto_item')
        .insert(payload)
        .select('id')
        .single()
      if (error) throw error
      return { id: data.id as string }
    },
    onSuccess: (_d, vars) => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'indireto', vars.obra_id] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'lucratividade', vars.obra_id] })
      if (vars.id) void qc.invalidateQueries({ queryKey: ['indireto-grade', vars.id] })
    }
  })
}

export function useDeleteIndireto(): ReturnType<
  typeof useMutation<void, Error, { id: string; obra_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id }) => {
      const { error } = await supabase.from('indireto_item').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'indireto', vars.obra_id] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'lucratividade', vars.obra_id] })
    }
  })
}

/** Total ponderado de indireto (valor_total × distribuicao_perc). No analítico, o valor_total já é a soma da grade. */
export function totalIndireto(items: Indireto[]): number {
  return items.reduce(
    (acc, i) => acc + Number(i.valor_total ?? 0) * Number(i.distribuicao_perc ?? 1),
    0
  )
}

// ─── Modo do item (valor fechado ↔ composição mês a mês) ──────────────────

/** Resposta de `indireto_definir_modo`. `ok: false` com `motivo: 'apagar_composicao'` pede confirmação. */
export interface RespostaModoIndireto {
  ok: boolean
  inalterado?: boolean
  motivo?: 'apagar_composicao'
  /** quantos insumos a composição tem (na recusa por apagar_composicao) */
  insumos?: number
  modo: IndiretoModo
  meses: number | null
  rev: number
  valor_total: number
}

export interface DefinirModoInput {
  id: string
  obra_id: string
  modo: IndiretoModo
  /** só ao virar analítico; sem informar, os meses do plano */
  meses?: number | null
  /** voltar a valor fechado apagando a composição (sem isto o banco devolve `apagar_composicao`) */
  apagar_composicao?: boolean
}

/**
 * Muda o modo do item. Virar composição mês a mês zera o total até a grade ser preenchida; voltar a valor fechado
 * mantém o total como o valor e só apaga a composição com `apagar_composicao`. O banco recusa (exceção) quando o
 * item tem tarefa no plano em edição.
 */
export function useDefinirModoIndireto(): ReturnType<
  typeof useMutation<RespostaModoIndireto, Error, DefinirModoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v) => {
      const { data, error } = await supabase.rpc('indireto_definir_modo', {
        _indireto_id: v.id,
        _modo: v.modo,
        _meses: v.meses ?? null,
        _apagar_composicao: v.apagar_composicao ?? false
      })
      if (error) throw error
      return data as RespostaModoIndireto
    },
    onSuccess: (r, vars) => {
      if (!r.ok) return
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'indireto', vars.obra_id] })
      void qc.invalidateQueries({ queryKey: ['indireto-grade', vars.id] })
    }
  })
}

// ─── Grade do item analítico ──────────────────────────────────────────────

export interface GradeIndiretoLida {
  item: Indireto
  /** `null` quando o item é de valor fechado */
  grade: GradeIndireto | null
}

/**
 * O item e a composição mês a mês dele. A versão (`item.grade_rev`) é lida antes da grade: se alguém gravar entre
 * as duas leituras, a próxima gravação é recusada como desatualizada e a tela relê (nunca grava por cima).
 *
 * Fica fora da chave `orcamento` de propósito: cada gravação invalida a cadeia, e a grade aberta não pode ser
 * relida no meio da digitação.
 */
export function useGradeIndireto(
  id: string | null | undefined
): ReturnType<typeof useQuery<GradeIndiretoLida | null>> {
  return useQuery({
    queryKey: ['indireto-grade', id],
    enabled: !!id,
    queryFn: async (): Promise<GradeIndiretoLida | null> => {
      const { data: item, error } = await supabase
        .from('indireto_item')
        .select(COLUNAS)
        .eq('id', id!)
        .maybeSingle()
      if (error) throw error
      if (!item) return null
      if ((item as Indireto).modo !== 'analitico') return { item: item as Indireto, grade: null }
      const { data: grade, error: e2 } = await supabase.rpc('indireto_analitico_json', {
        _indireto_id: id!
      })
      if (e2) throw e2
      return {
        item: item as Indireto,
        grade: normalizarGrade(grade as GradeIndireto | null, (item as Indireto).meses ?? 1)
      }
    }
  })
}

/** Números do JSON chegam como número; a chave de mês é texto. Garante a forma esperada pela tela. */
export function normalizarGrade(g: GradeIndireto | null, meses: number): GradeIndireto {
  if (!g) return { meses, grupos: [], insumos: [] }
  return {
    meses: Number(g.meses ?? meses),
    grupos: (g.grupos ?? []).map((x) => ({
      id: x.id,
      parent_id: x.parent_id ?? null,
      nome: x.nome,
      ordem: Number(x.ordem ?? 0)
    })),
    insumos: (g.insumos ?? []).map((i) => ({
      ...i,
      recurso_id: i.recurso_id ?? null,
      grupo_id: i.grupo_id ?? null,
      avulsa: i.avulsa ?? i.recurso_id == null,
      grupo: i.grupo ?? null,
      preco: i.preco === null || i.preco === undefined ? null : Number(i.preco),
      ordem: Number(i.ordem ?? 0),
      regra: i.regra ?? null,
      regra_param: i.regra ? (i.regra_param ?? {}) : null,
      conta_efetivo: i.conta_efetivo ?? null,
      come_na_obra: i.come_na_obra ?? true,
      qtd: Object.fromEntries(Object.entries(i.qtd ?? {}).map(([k, v]) => [k, Number(v)]))
    }))
  }
}

/** Um grupo (ou subgrupo) no envio de `indireto_grade_salvar`. */
export interface GrupoGradeEnvio {
  /** gerado por quem chama; gravar de novo com o mesmo id atualiza */
  id: string
  parent_id?: string | null
  nome?: string
  ordem?: number
  /** leva os subgrupos e as linhas do grupo */
  remover?: boolean
}

/** Uma linha no envio de `indireto_grade_salvar`. */
export interface InsumoGradeEnvio {
  /** a linha; sem ela, a linha do recurso (que precisa estar numa linha só da composição) */
  insumo_id?: string
  /** linha do cadastro: o recurso pelo id */
  recurso_id?: string
  /** linha do cadastro: o recurso pelo código ou nome (criado com `criar_recursos`) */
  recurso?: {
    grupo?: string
    codigo?: string | null
    nome?: string
    unidade?: string
    preco?: number | null
  }
  /** linha avulsa */
  descricao?: string
  unidade?: string
  preco?: number | null
  /** onde a linha fica: o grupo pelo id (`null` = sem grupo), ou pelo nome (criado se não existe) */
  grupo_id?: string | null
  grupo?: string | null
  subgrupo?: string | null
  ordem?: number
  observacao?: string | null
  /** quantidade por mês; `null` ou 0 apaga a célula (a linha com regra não recebe: é calculada) */
  qtd?: Record<string, number | null>
  /** linha calculada pelo efetivo do mês; `null` tira a regra (as quantidades ficam para digitar) */
  regra?: RegraIndireto | null
  /** parâmetros da regra (o que faltar fica com o padrão) */
  regra_param?: ParamRegra | null
  /** a linha é de pessoas e entra no efetivo; `null` = automático (linha do cadastro de mão de obra) */
  conta_efetivo?: boolean | null
  /** falso = as pessoas da linha não comem na obra */
  come_na_obra?: boolean
  remover?: boolean
}

export interface SalvarGradeInput {
  id: string
  obra_id: string
  rev: number
  meses?: number
  modo?: 'mesclar' | 'substituir'
  criar_recursos?: boolean
  grupos?: GrupoGradeEnvio[]
  insumos: InsumoGradeEnvio[]
}

export type RespostaGrade =
  | { ok: true; rev: number; valor_total: number; meses: number; recursos_criados: number }
  | { ok: false; motivo: 'desatualizado'; rev: number }

/** Grava a grade numa transação. Versão antiga volta `{ok:false, motivo:'desatualizado'}` sem gravar nada. */
export function useSalvarGradeIndireto(): ReturnType<
  typeof useMutation<RespostaGrade, Error, SalvarGradeInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, obra_id: _obra, ...dados }) => {
      const { data, error } = await supabase.rpc('indireto_grade_salvar', {
        _indireto_id: id,
        _dados: dados
      })
      if (error) throw error
      return data as RespostaGrade
    },
    onSuccess: (r, vars) => {
      if (!r.ok) return
      // o total do item mudou: lista, serviço ligado, lucratividade e plano
      invalidarCadeia(qc)
      // linha de pessoas muda o efetivo; a primeira linha com regra guarda o efetivo usado
      void qc.invalidateQueries({ queryKey: ['indireto-efetivo'] })
      if (r.recursos_criados > 0)
        void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos', vars.obra_id] })
    }
  })
}

// ─── Meses do plano (Mês 1 e duração) ─────────────────────────────────────

export interface PlanoDosMesesInfo {
  /** o plano que dá o Mês 1 (em edição; sem ele, a linha de base de referência); `null` sem plano */
  plano: { id: string; nome: string; is_baseline: boolean; data_referencia_inicio: string } | null
  ancora: AncoraMeses | null
  /** meses do plano, do mês do início ao mês do último término (sem tarefas, do prazo); `null` sem datas */
  meses: number | null
}

/**
 * O plano que dá o calendário dos meses da grade e quantos meses ele tem. Mesma regra do banco
 * (`fn_indireto_meses_padrao`): o fim é o último término das tarefas do plano; sem tarefas, o prazo.
 */
export function usePlanoDosMeses(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<PlanoDosMesesInfo>> {
  return useQuery({
    queryKey: ['planejamento', 'indireto-meses', obraId],
    enabled: !!obraId,
    queryFn: async (): Promise<PlanoDosMesesInfo> => {
      const { data, error } = await supabase
        .from('planejamento')
        .select(
          'id, nome, is_baseline, vigente, vigente_em, created_at, data_referencia_inicio, prazo'
        )
        .eq('obra_id', obraId!)
      if (error) throw error
      type Linha = PlanoDosMeses & { nome: string; prazo: string | null }
      const p = planoDosMeses((data ?? []) as Linha[])
      if (!p) return { plano: null, ancora: null, meses: null }
      const { data: ult, error: e2 } = await supabase
        .from('planejamento_tarefa')
        .select('data_fim')
        .eq('planejamento_id', p.id)
        .not('data_fim', 'is', null)
        .order('data_fim', { ascending: false })
        .limit(1)
      if (e2) throw e2
      const fim = (ult?.[0] as { data_fim: string } | undefined)?.data_fim ?? p.prazo
      return {
        plano: {
          id: p.id,
          nome: p.nome,
          is_baseline: p.is_baseline,
          data_referencia_inicio: p.data_referencia_inicio ?? ''
        },
        ancora: ancoraDoPlano(p),
        meses: mesesEntre(p.data_referencia_inicio, fim)
      }
    }
  })
}

// ─── Efetivo do mês (linhas calculadas pelo efetivo) ──────────────────────

/** Função de mão de obra das equipes do plano (efetivo direto). */
export interface FuncaoEfetivo {
  recurso_id: string
  codigo: string | null
  nome: string
  come_na_obra: boolean
  /** soma das médias mensais: pessoas × meses */
  pessoas_mes: number
}

/** Linha sem regra de uma composição mês a mês da obra, para marcar se é de pessoas e se come na obra. */
export interface LinhaEfetivo {
  insumo_id: string
  indireto_id: string
  item: string
  item_descricao: string
  grupo: string | null
  nome: string
  codigo: string | null
  unidade: string
  recurso_grupo: string | null
  /** a marca da linha; `null` = automático */
  conta_efetivo: boolean | null
  /** sem marca, a linha conta (cadastro de mão de obra) */
  automatico: boolean
  /** entra no efetivo (a marca ou o automático) */
  no_efetivo: boolean
  come_na_obra: boolean
  pessoas_mes: number
}

export interface EfetivoIndireto {
  /** o plano que dá o Mês 1 e o efetivo direto; `null` sem plano */
  plano: {
    id: string
    nome: string
    calculado_em: string | null
    linha_de_base: boolean
    ancora: string
  } | null
  /** o efetivo de agora por mês da obra ("k" → diretos, indiretos, todos, comem); só os meses com gente */
  meses: Record<string, EfetivoMesDetalhe>
  /** o efetivo que as linhas com regra usam; `null` antes da primeira */
  usado: {
    plano_id: string | null
    calculado_em: string | null
    meses: Record<string, EfetivoDoMes>
  } | null
  usado_em: string | null
  tem_regras: boolean
  /** as linhas com regra usam um efetivo diferente do de agora */
  mudou: boolean
  funcoes: FuncaoEfetivo[]
  linhas: LinhaEfetivo[]
}

/** O JSON do banco pode trazer número como texto: cada campo de cada mês vira número. */
function numeros<T extends object>(m: Record<string, T> | null | undefined): Record<string, T> {
  return Object.fromEntries(
    Object.entries(m ?? {}).map(([k, v]) => [
      k,
      Object.fromEntries(Object.entries(v).map(([c, x]) => [c, Number(x) || 0])) as T
    ])
  )
}

/** O efetivo do mês (de agora e o usado pelas linhas com regra), as funções diretas e as linhas de pessoas. */
export function useEfetivoIndireto(
  id: string | null | undefined
): ReturnType<typeof useQuery<EfetivoIndireto>> {
  return useQuery({
    queryKey: ['indireto-efetivo', id],
    enabled: !!id,
    queryFn: async (): Promise<EfetivoIndireto> => {
      const { data, error } = await supabase.rpc('indireto_efetivo_json', { _indireto_id: id! })
      if (error) throw error
      const d = data as EfetivoIndireto
      return {
        ...d,
        meses: numeros<EfetivoMesDetalhe>(d.meses),
        usado: d.usado ? { ...d.usado, meses: numeros<EfetivoDoMes>(d.usado.meses) } : null,
        funcoes: (d.funcoes ?? []).map((f) => ({ ...f, pessoas_mes: Number(f.pessoas_mes) || 0 })),
        linhas: (d.linhas ?? []).map((l) => ({ ...l, pessoas_mes: Number(l.pessoas_mes) || 0 }))
      }
    }
  })
}

export type RespostaEfetivoAplicar =
  | { ok: true; rev: number; valor_total: number; celulas: number }
  | { ok: false; motivo: 'desatualizado'; rev: number }

/** Refaz as linhas com regra com o efetivo de agora (`indireto_efetivo_aplicar`). */
export function useAplicarEfetivo(): ReturnType<
  typeof useMutation<RespostaEfetivoAplicar, Error, { id: string; rev: number }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, rev }) => {
      const { data, error } = await supabase.rpc('indireto_efetivo_aplicar', {
        _indireto_id: id,
        _rev: rev
      })
      if (error) throw error
      return data as RespostaEfetivoAplicar
    },
    onSuccess: (r) => {
      if (!r.ok) return
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['indireto-efetivo'] })
    }
  })
}

export interface MarcarEfetivoInput {
  obra_id: string
  recursos?: { id: string; come_na_obra: boolean }[]
  linhas?: { insumo_id: string; conta_efetivo?: boolean | null; come_na_obra?: boolean }[]
}

/** Marca quem entra no efetivo e quem come na obra (`indireto_efetivo_marcar`). */
export function useMarcarEfetivo(): ReturnType<
  typeof useMutation<{ ok: true; recursos: number; linhas: number }, Error, MarcarEfetivoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, recursos = [], linhas = [] }) => {
      const { data, error } = await supabase.rpc('indireto_efetivo_marcar', {
        _obra_id: obra_id,
        _dados: { recursos, linhas }
      })
      if (error) throw error
      return data as { ok: true; recursos: number; linhas: number }
    },
    onSuccess: (_r, vars) => {
      void qc.invalidateQueries({ queryKey: ['indireto-efetivo'] })
      void qc.invalidateQueries({ queryKey: ['indireto-grade'] })
      if (vars.recursos?.length)
        void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos', vars.obra_id] })
    }
  })
}
