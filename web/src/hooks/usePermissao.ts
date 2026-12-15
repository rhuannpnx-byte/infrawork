import { useMemo } from 'react'
import {
  motivoNivel,
  nivelEdita,
  nivelLanca,
  nivelVe,
  permissoesPadrao,
  type ModuloPermissao,
  type NivelPermissao,
  type Permissoes
} from '@/lib/permissoes'
import { useAuthStore } from '@/stores/auth-store'
import { useEstaNaBiblioteca } from '@/features/orcamento/hooks/biblioteca'

/** Os níveis de quem está logado em cada módulo (a matriz da empresa; o padrão do perfil enquanto carrega). */
export function usePermissoes(): Permissoes {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const permissoes = useAuthStore((s) => s.permissoes)
  return useMemo(() => permissoes ?? permissoesPadrao(role), [permissoes, role])
}

export interface Permissao {
  nivel: NivelPermissao
  /** Abre o módulo. */
  ve: boolean
  /** Lança (Acompanhamento): o lançador altera só o que lançou. */
  lanca: boolean
  /** Altera tudo do módulo. */
  edita: boolean
  /** Por que não altera (null quando altera): vai no `title` do controle desabilitado. */
  motivo: string | null
}

/** O que o usuário pode fazer no módulo. A regra que vale é a do banco; a tela só esconde e explica. */
export function usePermissao(modulo: ModuloPermissao): Permissao {
  const nivel = usePermissoes()[modulo]
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const naBiblioteca = useEstaNaBiblioteca()
  return useMemo(() => {
    const p = {
      nivel,
      ve: nivelVe(nivel),
      lanca: nivelLanca(nivel),
      edita: nivelEdita(nivel),
      motivo: motivoNivel(modulo, nivel)
    }
    // a biblioteca de equipes da empresa é montada só pelo administrador (os demais leem e trazem para a obra)
    if (modulo === 'orcamento' && naBiblioteca && p.edita && role !== 'adm' && role !== 'god') {
      return {
        ...p,
        edita: false,
        motivo: 'Só o administrador da empresa edita a biblioteca de equipes.'
      }
    }
    return p
  }, [modulo, nivel, naBiblioteca, role])
}

/**
 * Altera e exclui só o que lançou? Vale para quem lança sem ser editor do Acompanhamento (o apoio e o apontador, no
 * padrão). É a mesma regra das funções e das regras de acesso do banco.
 */
export function useSoOQueLancou(): boolean {
  return !usePermissao('acompanhamento').edita
}
