import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidarCadeia } from '@/lib/query/cadeia'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import type { Recurso, RecursoClasse, RecursoGrupo, RecursoPreco } from '@/types/orcamento'
import type { MemoriaSalario } from '../lib/salario'

// ─── Recursos ────────────────────────────────────────────────────────────

export function useRecursos(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<Recurso[]>> {
  return useQuery({
    queryKey: ['orcamento', 'recursos', obraId],
    enabled: !!obraId,
    queryFn: async (): Promise<Recurso[]> => {
      const data = await lerTodas((de, ate) =>
        supabase
          .from('vw_recurso_com_preco')
          .select(
            'id, obra_id, codigo, grupo, nome, unidade, ativo, fonte, observacao, created_at, updated_at, preco_vigente, operador_recurso_id, operador_quantidade, classe_id'
          )
          .eq('obra_id', obraId!)
          .order('grupo')
          .order('nome')
          .order('id')
          .range(de, ate)
      )
      return data as unknown as Recurso[]
    }
  })
}

export interface CreateRecursoInput {
  obra_id: string
  codigo?: string
  grupo: RecursoGrupo
  nome: string
  unidade: string
  fonte?: string
  observacao?: string
  /** Se informado, cria o primeiro preço vigente junto. */
  preco_inicial?: number
  preco_vigencia_inicio?: string
  /** Memória do primeiro preço (mão de obra calculada pelo salário). */
  preco_memoria?: MemoriaSalario | null
  /** Equipamento: operador ou motorista que vai junto na composição. */
  operador_recurso_id?: string | null
  operador_quantidade?: number | null
  /** Classe gerencial; sem ela, a classe padrão do grupo. */
  classe_id?: string | null
}

export function useCreateRecurso(): ReturnType<
  typeof useMutation<{ id: string }, Error, CreateRecursoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body) => {
      const insertRecurso = {
        obra_id: body.obra_id,
        codigo: body.codigo?.trim() || null,
        grupo: body.grupo,
        nome: body.nome.trim(),
        unidade: body.unidade.trim(),
        fonte: body.fonte?.trim() || null,
        observacao: body.observacao?.trim() || null,
        classe_id: body.classe_id ?? null,
        ...(body.grupo === 'MVE' && body.operador_recurso_id
          ? {
              operador_recurso_id: body.operador_recurso_id,
              operador_quantidade: body.operador_quantidade ?? 1
            }
          : {})
      }
      const { data: rec, error: errRec } = await supabase
        .from('recurso')
        .insert(insertRecurso)
        .select('id')
        .single()
      if (errRec) throw errRec

      if (body.preco_inicial !== undefined && body.preco_inicial !== null) {
        // Primeiro preço já entra como vigente (único do recurso).
        const { error: errPreco } = await supabase.from('recurso_preco').insert({
          recurso_id: rec.id,
          custo_unitario: body.preco_inicial,
          vigencia_inicio: body.preco_vigencia_inicio || new Date().toISOString().slice(0, 10),
          is_vigente: true,
          memoria: body.preco_memoria ?? null
        })
        if (errPreco) throw errPreco
      }
      return { id: rec.id as string }
    },
    onSuccess: () => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
    }
  })
}

export interface UpdateRecursoInput {
  id: string
  codigo?: string | null
  grupo?: RecursoGrupo
  nome?: string
  unidade?: string
  ativo?: boolean
  fonte?: string | null
  observacao?: string | null
  operador_recurso_id?: string | null
  operador_quantidade?: number
  classe_id?: string | null
}

export function useUpdateRecurso(): ReturnType<
  typeof useMutation<void, Error, UpdateRecursoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }) => {
      const { error } = await supabase
        .from('recurso')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
    }
  })
}

export function useToggleAtivoRecurso(): ReturnType<
  typeof useMutation<void, Error, { id: string; ativo: boolean }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ativo }) => {
      const { error } = await supabase
        .from('recurso')
        .update({ ativo, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
    }
  })
}

// ─── Preços ──────────────────────────────────────────────────────────────

export function useRecursoPrecos(
  recursoId: string | null | undefined
): ReturnType<typeof useQuery<RecursoPreco[]>> {
  return useQuery({
    queryKey: ['orcamento', 'recurso-precos', recursoId],
    enabled: !!recursoId,
    queryFn: async (): Promise<RecursoPreco[]> => {
      const { data, error } = await supabase
        .from('recurso_preco')
        .select(
          'id, recurso_id, custo_unitario, vigencia_inicio, vigencia_fim, is_vigente, origem, documento_url, observacao, criado_por, created_at, memoria'
        )
        .eq('recurso_id', recursoId!)
        // Histórico ordenado pela data de inserção (mais recente primeiro).
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as RecursoPreco[]
    }
  })
}

export interface AddRecursoPrecoInput {
  recurso_id: string
  custo_unitario: number
  vigencia_inicio: string
  vigencia_fim?: string | null
  origem?: string
  observacao?: string
  /** Mão de obra calculada pelo salário: a conta fica guardada com o preço. */
  memoria?: MemoriaSalario | null
  /** Se true (default), o novo preço passa a ser o vigente do recurso. */
  marcar_vigente?: boolean
}

export function useAddRecursoPreco(): ReturnType<
  typeof useMutation<{ id: string }, Error, AddRecursoPrecoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body) => {
      // Apenas insere no histórico. A vigência é explícita: o usuário marca
      // qual preço vale (ou marcamos este, quando pedido).
      const { data, error } = await supabase
        .from('recurso_preco')
        .insert({
          recurso_id: body.recurso_id,
          custo_unitario: body.custo_unitario,
          vigencia_inicio: body.vigencia_inicio,
          vigencia_fim: body.vigencia_fim ?? null,
          origem: body.origem?.trim() || null,
          observacao: body.observacao?.trim() || null,
          memoria: body.memoria ?? null
        })
        .select('id')
        .single()
      if (error) throw error
      const novoId = data.id as string
      if (body.marcar_vigente !== false) {
        const { error: errVig } = await supabase.rpc('set_recurso_preco_vigente', {
          _preco_id: novoId
        })
        if (errVig) throw errVig
      }
      return { id: novoId }
    },
    onSuccess: (_d, vars) => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recurso-precos', vars.recurso_id] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpu'] })
    }
  })
}

/** Marca explicitamente qual preço do histórico é o vigente do recurso. */
export function useSetRecursoPrecoVigente(): ReturnType<
  typeof useMutation<void, Error, { preco_id: string; recurso_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ preco_id }) => {
      const { error } = await supabase.rpc('set_recurso_preco_vigente', { _preco_id: preco_id })
      if (error) throw error
    },
    onSuccess: (_d, vars) => {
      invalidarCadeia(qc)
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recurso-precos', vars.recurso_id] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'cpu'] })
    }
  })
}

// ─── Classes gerenciais (0133) ───────────────────────────────────────────

/** A lista de classes gerenciais da empresa, na ordem dela (as desativadas também). */
export function useRecursoClasses(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<RecursoClasse[]>> {
  return useQuery({
    queryKey: ['orcamento', 'recurso-classes', empresaId],
    enabled: !!empresaId,
    queryFn: async (): Promise<RecursoClasse[]> => {
      const { data, error } = await supabase
        .from('recurso_classe')
        .select('id, empresa_id, nome, ordem, ativo, grupo_padrao')
        .eq('empresa_id', empresaId!)
        .order('ordem')
        .order('nome')
      if (error) throw error
      return (data ?? []) as RecursoClasse[]
    }
  })
}

export interface ClasseParaSalvar {
  id?: string
  nome: string
  ativo: boolean
}

export interface ResultadoSalvarClasses {
  criadas: number
  alteradas: number
  removidas: number
  desativadas: number
}

/** Grava a lista inteira, na ordem dada. Fora da lista: some a sem uso; a com recurso fica desativada. */
export function useSalvarClasses(): ReturnType<
  typeof useMutation<
    ResultadoSalvarClasses,
    Error,
    { empresaId: string; classes: ClasseParaSalvar[] }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ empresaId, classes }) => {
      const { data, error } = await supabase.rpc('recurso_classe_salvar', {
        _empresa_id: empresaId,
        _classes: classes
      })
      if (error) throw error
      return data as ResultadoSalvarClasses
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recurso-classes'] })
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
    }
  })
}

/** Põe a classe em vários recursos da obra (null tira: volta à do grupo). Vale com o orçamento travado. */
export function useDefinirClasse(): ReturnType<
  typeof useMutation<
    number,
    Error,
    { obraId: string; recursoIds: string[]; classeId: string | null }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obraId, recursoIds, classeId }) => {
      const { data, error } = await supabase.rpc('recurso_definir_classe', {
        _obra_id: obraId,
        _recurso_ids: recursoIds,
        _classe_id: classeId
      })
      if (error) throw error
      return Number(data ?? 0)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orcamento', 'recursos'] })
    }
  })
}
