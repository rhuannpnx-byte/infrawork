// Permissões por perfil da empresa (migração 0089): leitura e gravação pelas funções do banco, que conferem que só o
// administrador da empresa (ou o administrador geral) mexe.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import type { MatrizPermissoes, PerfilMatriz } from './matriz'
import type { ModuloPermissao, NivelPermissao } from '@/lib/permissoes'

export function usePermissoesEmpresa(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<MatrizPermissoes>> {
  return useQuery({
    queryKey: ['permissoes-empresa', empresaId],
    enabled: !!empresaId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('permissoes_empresa', { _empresa_id: empresaId! })
      if (error) throw error
      return data as MatrizPermissoes
    }
  })
}

export interface SalvarPermissoes {
  empresa_id: string
  celulas: Array<{ perfil: PerfilMatriz; modulo: ModuloPermissao; nivel: NivelPermissao }>
}

/** Grava as células que mudaram e devolve a matriz como ficou. */
export function useSalvarPermissoes(): ReturnType<
  typeof useMutation<MatrizPermissoes, Error, SalvarPermissoes>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ empresa_id, celulas }) => {
      const { data, error } = await supabase.rpc('permissoes_salvar', {
        _empresa_id: empresa_id,
        _celulas: celulas
      })
      if (error) throw error
      return data as MatrizPermissoes
    },
    meta: { avisoNaTela: true },
    onSuccess: (matriz, v) => {
      qc.setQueryData(['permissoes-empresa', v.empresa_id], matriz)
      // quem está logado relê os próprios níveis (o administrador não muda, mas o menu confere)
      void useAuthStore.getState().atualizarPermissoes()
    }
  })
}
