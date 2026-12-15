// Hooks do módulo Gerencial.
//
// - Leitura: consulta direta via supabase-js. RLS filtra por papel/empresa.
// - Escrita: via Edge Functions (adminApi) que aplicam defesa em profundidade. Cada tela mostra a falha no
//   próprio lugar (faixa do diálogo ou aviso), por isso as mutações calam o aviso global (`semAvisoGlobal`).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { adminApi } from '@/lib/supabase/functions'
import { useAuthStore } from '@/stores/auth-store'
import type {
  Empresa,
  ObraComEmpresa,
  ObraPermissao,
  UsuarioComEmpresa,
  UsuarioRow
} from '@/types/gerencial'

const semAvisoGlobal = (): void => undefined

// ─── Empresas ────────────────────────────────────────────────────────────

export function useEmpresas(): ReturnType<typeof useQuery<Empresa[]>> {
  return useQuery({
    queryKey: ['gerencial', 'empresas'],
    queryFn: async (): Promise<Empresa[]> => {
      const { data, error } = await supabase
        .from('empresas')
        .select('id, nome, cnpj, ativo, created_at')
        .order('nome', { ascending: true })
      if (error) throw error
      return (data ?? []) as Empresa[]
    }
  })
}

export function useCreateEmpresa(): ReturnType<
  typeof useMutation<
    Awaited<ReturnType<typeof adminApi.createEmpresa>>,
    Error,
    Parameters<typeof adminApi.createEmpresa>[0]
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.createEmpresa(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'empresas'] })
    }
  })
}

// ─── Usuários ────────────────────────────────────────────────────────────

export function useUsuarios(opts?: {
  refetchInterval?: number
}): ReturnType<typeof useQuery<UsuarioComEmpresa[]>> {
  const quem = useAuthStore((s) => s.profile)
  const ehGod = quem?.role === 'god'
  const empresaId = quem?.empresa_id ?? null
  return useQuery({
    // a chave diz de quem é a lista: a de um usuário nunca aparece para outro na mesma aba
    queryKey: ['gerencial', 'usuarios', quem?.id ?? null],
    enabled: !!quem && (ehGod || !!empresaId),
    // refetch periódico mantém "Online agora" atualizado (só ligado p/ God na UI).
    refetchInterval: opts?.refetchInterval,
    queryFn: async (): Promise<UsuarioComEmpresa[]> => {
      // A regra do banco filtra (god vê todos; adm, engenheiro e apoio, os da empresa deles; os demais, só a si).
      // Fora o god, a consulta também pede só a empresa do usuário: a lista nunca passa da empresa dele.
      let q = supabase
        .from('profiles')
        .select(
          'id, email, nome, role, empresa_id, engenheiro_id, ativo, whatsapp, created_at, acessos_count, last_access_at, last_seen_at, empresa:empresa_id(id, nome), engenheiro:engenheiro_id(id, nome)'
        )
      if (!ehGod) q = q.eq('empresa_id', empresaId!)
      const { data, error } = await q.order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as UsuarioComEmpresa[]
    }
  })
}

/**
 * Engenheiros ativos de uma empresa específica — usado pra atribuir `engenheiro_id`
 * ao criar um Apoio (caso o caller seja Adm) e pra escolher target em
 * grant-obra-permissao.
 */
export function useEngenheiros(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<UsuarioRow[]>> {
  return useQuery({
    queryKey: ['gerencial', 'engenheiros', empresaId],
    enabled: !!empresaId,
    queryFn: async (): Promise<UsuarioRow[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, nome, role, empresa_id, engenheiro_id, ativo, whatsapp, created_at')
        .eq('role', 'engenheiro')
        .eq('empresa_id', empresaId!)
        .eq('ativo', true)
        .order('nome')
      if (error) throw error
      return (data ?? []) as UsuarioRow[]
    }
  })
}

/**
 * Clientes e apontadores ativos de uma empresa — usado pra escolher target em
 * grant-obra-permissao (recebem permissão direta, como engenheiros).
 */
export function useClientes(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<UsuarioRow[]>> {
  return useQuery({
    queryKey: ['gerencial', 'clientes', empresaId],
    enabled: !!empresaId,
    queryFn: async (): Promise<UsuarioRow[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, nome, role, empresa_id, engenheiro_id, ativo, whatsapp, created_at')
        .in('role', ['cliente', 'apontador'])
        .eq('empresa_id', empresaId!)
        .eq('ativo', true)
        .order('nome')
      if (error) throw error
      return (data ?? []) as UsuarioRow[]
    }
  })
}

export function useCreateUsuario(): ReturnType<
  typeof useMutation<
    { id: string; email: string; role: string },
    Error,
    Parameters<typeof adminApi.createUsuario>[0]
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.createUsuario(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'usuarios'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'engenheiros'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'clientes'] })
    }
  })
}

/** Edição de usuário (God/Adm). Atualiza nome, whatsapp, papel, vínculos, ativo. */
export function useUpdateUsuario(): ReturnType<
  typeof useMutation<
    Awaited<ReturnType<typeof adminApi.updateUsuario>>,
    Error,
    Parameters<typeof adminApi.updateUsuario>[0]
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.updateUsuario(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'usuarios'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'engenheiros'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'clientes'] })
    }
  })
}

/** Exclusão definitiva de usuário (God/Adm). */
export function useDeleteUsuario(): ReturnType<
  typeof useMutation<Awaited<ReturnType<typeof adminApi.deleteUsuario>>, Error, { id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.deleteUsuario(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'usuarios'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'engenheiros'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'clientes'] })
    }
  })
}

// ─── Obras ───────────────────────────────────────────────────────────────

export function useObras(): ReturnType<typeof useQuery<ObraComEmpresa[]>> {
  return useQuery({
    queryKey: ['gerencial', 'obras'],
    queryFn: async (): Promise<ObraComEmpresa[]> => {
      const { data, error } = await supabase
        .from('obras')
        .select(
          'id, empresa_id, nome, codigo, status, ativa, created_at, modalidade, empresa:empresa_id(id, nome)'
        )
        // a biblioteca de equipes (0117) é da empresa, não uma obra: fica fora das listas e contagens
        .neq('modalidade', 'biblioteca')
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as ObraComEmpresa[]
    }
  })
}

export function useObra(id: string | undefined): ReturnType<typeof useQuery<ObraComEmpresa>> {
  return useQuery({
    queryKey: ['gerencial', 'obra', id],
    enabled: !!id,
    queryFn: async (): Promise<ObraComEmpresa> => {
      const { data, error } = await supabase
        .from('obras')
        .select(
          'id, empresa_id, nome, codigo, status, ativa, created_at, rodovia, trecho, extensao_km, modalidade, ' +
            'data_base_orcamento, data_inicio_planejada, data_fim_planejada, empresa:empresa_id(id, nome)'
        )
        .eq('id', id!)
        .single()
      if (error) throw error
      return data as unknown as ObraComEmpresa
    }
  })
}

export function useCreateObra(): ReturnType<
  typeof useMutation<
    { id: string; nome: string; codigo: string },
    Error,
    Parameters<typeof adminApi.createObra>[0]
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.createObra(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obras'] })
      // A obra nova entra na lista selecionável (vem do /me).
      void useAuthStore.getState().refreshMe()
    }
  })
}

/** Habilita/desabilita uma obra. Desabilitada some da seleção (refreshMe) e do agente. */
export function useSetObraAtiva(): ReturnType<
  typeof useMutation<
    { ok: boolean; obra_id: string; ativa: boolean; codigo: string },
    Error,
    { obra_id: string; ativa: boolean }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.setObraAtiva(body),
    onError: semAvisoGlobal,
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obras'] })
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obra', vars.obra_id] })
      // Atualiza a lista de obras selecionáveis (a desabilitada sai do escopo).
      void useAuthStore.getState().refreshMe()
    }
  })
}

/** Exclusão DEFINITIVA (hard delete, cascata). Irreversível. */
export function useDeleteObra(): ReturnType<
  typeof useMutation<
    { ok: boolean; deleted: { id: string; nome: string; codigo: string } },
    Error,
    { obra_id: string }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.deleteObra(body),
    onError: semAvisoGlobal,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obras'] })
      void useAuthStore.getState().refreshMe()
    }
  })
}

// ─── Permissões de obra ──────────────────────────────────────────────────

export function useObraPermissoes(
  obraId: string | undefined
): ReturnType<typeof useQuery<ObraPermissao[]>> {
  return useQuery({
    queryKey: ['gerencial', 'obra-permissoes', obraId],
    enabled: !!obraId,
    queryFn: async (): Promise<ObraPermissao[]> => {
      const { data, error } = await supabase
        .from('obra_permissoes')
        .select(
          'id, obra_id, user_id, concedido_por, created_at, usuario:user_id(id, nome, email, role), concedente:concedido_por(id, nome)'
        )
        .eq('obra_id', obraId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as ObraPermissao[]
    }
  })
}

export function useGrantPermissao(): ReturnType<
  typeof useMutation<
    { id: string; obra_id: string; user_id: string },
    Error,
    { obra_id: string; user_id: string }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.grantObraPermissao(body),
    onError: semAvisoGlobal,
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obra-permissoes', vars.obra_id] })
    }
  })
}

export function useRevokePermissao(): ReturnType<
  typeof useMutation<{ revoked: { id: string } }, Error, { obra_id: string; user_id: string }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body) => adminApi.revokeObraPermissao(body),
    onError: semAvisoGlobal,
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ['gerencial', 'obra-permissoes', vars.obra_id] })
    }
  })
}
