import { useEffect, useMemo } from 'react'
import { useAuthStore } from '@/stores/auth-store'
import { useObraStore } from '@/stores/obra-store'
import { useEmpresas } from '@/features/gerencial/hooks'
import { NOME_BIBLIOTECA, useBibliotecaId } from '@/features/orcamento/hooks/biblioteca'
import type { AuthObra } from '@/types/auth'

interface ScopeInfo {
  /** Empresa atual: God escolhe via picker; demais herdam do profile. */
  empresaId: string | null
  /** Obra atualmente selecionada (escopo do trabalho do usuário). */
  obraId: string | null
  obra: AuthObra | null
  /** Lista de obras visíveis ao caller, já filtrada pela empresa atual (relevante p/ God). */
  obrasNaEmpresa: AuthObra[]
  /** A obra do escopo é a biblioteca de equipes da empresa (fica fora de `obrasNaEmpresa`). */
  ehBiblioteca: boolean
  isGod: boolean
  precisaSelecionarEmpresa: boolean
  precisaSelecionarObra: boolean
}

/**
 * Resolve a "empresa e obra atualmente em uso" para o caller, combinando
 * `auth-store` (lista de obras visíveis + papel) com `obra-store` (seleção
 * persistida). Também faz auto-saneamento: se a seleção persistida apontar
 * para uma obra à qual o usuário não tem mais acesso, é limpa.
 */
export function useCurrentScope(): ScopeInfo {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const callerEmpresaId = useAuthStore((s) => s.profile?.empresa_id ?? null)
  const obras = useAuthStore((s) => s.obras)
  const currentEmpresaId = useObraStore((s) => s.currentEmpresaId)
  const currentObraId = useObraStore((s) => s.currentObraId)
  const setEmpresaId = useObraStore((s) => s.setEmpresaId)
  const setObraId = useObraStore((s) => s.setObraId)

  const isGod = role === 'god'
  // Para Adm/Eng/Apoio a empresa "atual" é a do profile, ignorando a do store.
  const empresaId = isGod ? currentEmpresaId : callerEmpresaId

  const obrasNaEmpresa = useMemo(
    () => (empresaId ? obras.filter((o) => o.empresa_id === empresaId) : []),
    [obras, empresaId]
  )

  // A biblioteca de equipes não vem na lista de obras (é inativa): vale como obra do escopo à parte.
  const biblioteca = useBibliotecaId()
  const ehBiblioteca = !!currentObraId && currentObraId === biblioteca.id

  // Sanitização: se a obra selecionada não existe mais na lista visível
  // (revogação, troca de empresa, etc.), zera. Espera saber qual é a biblioteca.
  useEffect(() => {
    if (!currentObraId || biblioteca.carregando || ehBiblioteca) return
    if (!obrasNaEmpresa.some((o) => o.id === currentObraId)) {
      setObraId(null)
    }
  }, [currentObraId, obrasNaEmpresa, setObraId, biblioteca.carregando, ehBiblioteca])

  // Para God: se a empresa selecionada não existe mais (excluída/inativa), zera.
  // Confere no cadastro de empresas — não nas obras: empresa recém-criada, ainda
  // sem obra, é uma seleção válida (antes era zerada logo após o clique).
  const { data: empresasCatalogo, isSuccess: catalogoCarregado } = useEmpresas()
  useEffect(() => {
    if (!isGod || !currentEmpresaId || !catalogoCarregado) return
    const ativa = (empresasCatalogo ?? []).some((e) => e.id === currentEmpresaId && e.ativo)
    if (!ativa && !obras.some((o) => o.empresa_id === currentEmpresaId)) {
      setEmpresaId(null)
    }
  }, [isGod, currentEmpresaId, catalogoCarregado, empresasCatalogo, obras, setEmpresaId])

  const obraBiblioteca = useMemo<AuthObra | null>(
    () =>
      ehBiblioteca && empresaId
        ? {
            id: currentObraId!,
            nome: NOME_BIBLIOTECA,
            codigo: 'BIBLIOTECA',
            status: 'em_andamento',
            empresa_id: empresaId
          }
        : null,
    [ehBiblioteca, empresaId, currentObraId]
  )
  const obra = currentObraId
    ? (obraBiblioteca ?? obrasNaEmpresa.find((o) => o.id === currentObraId) ?? null)
    : null

  return {
    empresaId,
    obraId: obra?.id ?? null,
    obra,
    obrasNaEmpresa,
    ehBiblioteca,
    isGod,
    precisaSelecionarEmpresa: isGod && !empresaId,
    precisaSelecionarObra: !!empresaId && !obra
  }
}
