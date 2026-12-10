/**
 * Organograma da obra de conserva (migração 0103): encarregados, equipes (com o tipo, o contrato, a base, o login e os
 * fiscais) e os tipos de equipe (a frente, com o pacote de serviços e os recursos).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import type { FrenteExecutor, FrenteLayout } from '@/types/conserva'

export type CategoriaRecurso = 'mao_de_obra' | 'equipamento' | 'material'

export interface EquipeOrg {
  id: string
  obra_id: string
  nome: string
  tipo: string
  cor: string
  ativo: boolean
  ordem: number
  is_sistema: boolean
  encarregado_id: string | null
  frente_id: string | null
  contrato_id: string | null
  base: string | null
  user_id: string | null
}

export interface EncarregadoOrg {
  id: string
  obra_id: string
  nome: string
  apelido: string | null
  telefone: string | null
  ativo: boolean
  user_id: string | null
}

export interface FiscalEquipe {
  id: string
  equipe_id: string
  nome: string
  telefone: string | null
  equipamento_id: string | null
  ordem: number
}

export interface RecursoTipo {
  id: string
  frente_id: string
  categoria: CategoriaRecurso
  descricao: string
  quantidade: number
  ordem: number
}

export interface Organograma {
  equipes: EquipeOrg[]
  encarregados: EncarregadoOrg[]
  fiscais: FiscalEquipe[]
  recursos: RecursoTipo[]
}

export const CATEGORIAS_RECURSO: { valor: CategoriaRecurso; rotulo: string }[] = [
  { valor: 'mao_de_obra', rotulo: 'Mão de obra' },
  { valor: 'equipamento', rotulo: 'Equipamento' },
  { valor: 'material', rotulo: 'Material' }
]

export const rotuloCategoria = (c: CategoriaRecurso): string =>
  CATEGORIAS_RECURSO.find((x) => x.valor === c)?.rotulo ?? c

function invalidar(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: ['conserva'] })
  void qc.invalidateQueries({ queryKey: ['planejamento', 'equipes'] })
  void qc.invalidateQueries({ queryKey: ['acompanhamento', 'encarregados'] })
  void qc.invalidateQueries({ queryKey: ['prontidao'] })
}

export function useOrganograma(
  obraId: string | null | undefined
): ReturnType<typeof useQuery<Organograma>> {
  return useQuery({
    queryKey: ['conserva', 'organograma', obraId],
    enabled: !!obraId,
    queryFn: async () => {
      const [q, e, f, r] = await Promise.all([
        supabase
          .from('equipe')
          .select(
            'id, obra_id, nome, tipo, cor, ativo, ordem, is_sistema, encarregado_id, frente_id, contrato_id, base, user_id'
          )
          .eq('obra_id', obraId!)
          .eq('is_sistema', false)
          .order('ordem')
          .order('nome'),
        supabase
          .from('encarregado')
          .select('id, obra_id, nome, apelido, telefone, ativo, user_id')
          .eq('obra_id', obraId!)
          .order('nome'),
        supabase
          .from('equipe_fiscal')
          .select('id, equipe_id, nome, telefone, equipamento_id, ordem')
          .eq('obra_id', obraId!)
          .order('ordem'),
        supabase
          .from('obra_frente_recurso')
          .select('id, frente_id, categoria, descricao, quantidade, ordem')
          .eq('obra_id', obraId!)
          .order('ordem')
      ])
      for (const x of [q, e, f, r]) if (x.error) throw x.error
      return {
        equipes: (q.data ?? []) as EquipeOrg[],
        encarregados: (e.data ?? []) as EncarregadoOrg[],
        fiscais: (f.data ?? []) as FiscalEquipe[],
        recursos: ((r.data ?? []) as RecursoTipo[]).map((x) => ({
          ...x,
          quantidade: Number(x.quantidade)
        }))
      }
    }
  })
}

export interface EquipeInput {
  id?: string
  nome?: string
  frente_id?: string | null
  contrato_id?: string | null
  encarregado_id?: string | null
  base?: string | null
  user_id?: string | null
  ativo?: boolean
  fiscais?: {
    id?: string
    nome: string
    telefone?: string | null
    equipamento_id?: string | null
  }[]
}

const mensagemEquipe = (m: string): string =>
  /equipe_obra_id_nome_key|duplicate/.test(m) ? 'Já existe uma equipe com esse nome nesta obra.' : m

export function useSalvarEquipeConserva(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; equipe: EquipeInput }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, equipe }) => {
      const { data, error } = await supabase.rpc('conserva_equipe_salvar', {
        _obra_id: obra_id,
        _equipe: equipe
      })
      if (error) throw new Error(mensagemEquipe(error.message))
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export interface EncarregadoInputOrg {
  id?: string
  obra_id: string
  nome: string
  apelido: string | null
  telefone: string | null
  ativo: boolean
  user_id: string | null
}

export function useSalvarEncarregadoConserva(): ReturnType<
  typeof useMutation<void, Error, EncarregadoInputOrg>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...p }) => {
      const { error } = id
        ? await supabase.from('encarregado').update(p).eq('id', id)
        : await supabase.from('encarregado').insert(p)
      if (error)
        throw new Error(
          /encarregado_obra_id_nome_key|duplicate/.test(error.message)
            ? 'Já existe um encarregado com esse nome nesta obra.'
            : error.message
        )
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export interface TipoInput {
  id?: string
  nome?: string
  layout?: FrenteLayout
  executor?: FrenteExecutor
  ordem?: number
  ativa?: boolean
  servicos?: { item_orcamentario_id: string; rotulo?: string | null }[]
  recursos?: { categoria: CategoriaRecurso; descricao: string; quantidade: number }[]
}

export function useSalvarTipoEquipe(): ReturnType<
  typeof useMutation<string, Error, { obra_id: string; tipo: TipoInput }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, tipo }) => {
      const { data, error } = await supabase.rpc('conserva_tipo_salvar', {
        _obra_id: obra_id,
        _tipo: tipo
      })
      if (error)
        throw new Error(
          /uq_obra_frente_nome|duplicate/.test(error.message)
            ? 'Já existe um tipo de equipe com esse nome nesta obra.'
            : error.message
        )
      return data as string
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}

export interface ResultadoImportacao {
  contratos: number
  servicos: number
  tipos: number
  encarregados: number
  equipes: number
  tipos_desativados: number
}

export function useImportarOrganograma(): ReturnType<
  typeof useMutation<
    ResultadoImportacao,
    Error,
    { obra_id: string; dados: Record<string, unknown> }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ obra_id, dados }) => {
      const { data, error } = await supabase.rpc('conserva_organograma_importar', {
        _obra_id: obra_id,
        _dados: dados
      })
      if (error) throw new Error(error.message)
      return data as ResultadoImportacao
    },
    onError: () => undefined,
    onSuccess: () => invalidar(qc)
  })
}
