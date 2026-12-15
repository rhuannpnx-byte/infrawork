// Biblioteca de equipes da empresa (migração 0117): uma obra especial, fora das listas de obras, só com Recursos,
// Serviços e Composições. Abrir a biblioteca troca a obra do escopo por ela; sair volta para a obra de antes.
// A cópia de composição (Duplicar, Trazer da biblioteca, Enviar para a biblioteca) e a troca de código ficam aqui.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidarCadeia } from '@/lib/query/cadeia'
import { supabase } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import { useObraStore } from '@/stores/obra-store'

/** Nome com que a biblioteca aparece no título, no seletor e nos destinos da cópia. */
export const NOME_BIBLIOTECA = 'Biblioteca de equipes'

/** Empresa do escopo: o god escolhe; os demais perfis usam a do cadastro. */
export function useEmpresaDoEscopo(): string | null {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const doPerfil = useAuthStore((s) => s.profile?.empresa_id ?? null)
  const escolhida = useObraStore((s) => s.currentEmpresaId)
  return role === 'god' ? escolhida : doPerfil
}

/** Quem enxerga a biblioteca (cliente e apontador, não). */
// os mesmos perfis que a função do banco aceita (biblioteca_da_empresa); o nível de cada um no orçamento continua
// valendo nas telas, pela matriz da empresa
const PERFIS_DA_BIBLIOTECA = new Set(['god', 'adm', 'engenheiro', 'apoio'])
function perfilVeBiblioteca(role: string | null): boolean {
  return !!role && PERFIS_DA_BIBLIOTECA.has(role)
}

/** Só o administrador da empresa (e o god) monta a biblioteca. */
export function usePodeEditarBiblioteca(): boolean {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  return role === 'god' || role === 'adm'
}

/** Id da biblioteca da empresa do escopo (null enquanto não existe). */
export function useBibliotecaId(): { id: string | null; carregando: boolean } {
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const empresaId = useEmpresaDoEscopo()
  const habilitado = !!empresaId && perfilVeBiblioteca(role)
  const q = useQuery({
    queryKey: ['orcamento', 'biblioteca', empresaId],
    enabled: habilitado,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.rpc('biblioteca_da_empresa', {
        _empresa_id: empresaId!
      })
      if (error) throw error
      return (data as string | null) ?? null
    }
  })
  return { id: q.data ?? null, carregando: habilitado && q.isLoading }
}

/** A obra do escopo é a biblioteca de equipes? */
export function useEstaNaBiblioteca(): boolean {
  const obraId = useObraStore((s) => s.currentObraId)
  const { id } = useBibliotecaId()
  return !!obraId && obraId === id
}

/** Abre a biblioteca (o administrador cria na primeira vez) e guarda a obra de onde veio. */
export function useAbrirBiblioteca(): ReturnType<typeof useMutation<string | null, Error, void>> {
  const qc = useQueryClient()
  const empresaId = useEmpresaDoEscopo()
  const podeCriar = usePodeEditarBiblioteca()
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('biblioteca_da_empresa', {
        _empresa_id: empresaId!,
        _criar: podeCriar
      })
      if (error) throw error
      const id = (data as string | null) ?? null
      qc.setQueryData(['orcamento', 'biblioteca', empresaId], id)
      if (id) {
        const st = useObraStore.getState()
        if (st.currentObraId && st.currentObraId !== id)
          st.setObraAntesDaBiblioteca(st.currentObraId)
        st.setObraId(id)
      }
      return id
    }
  })
}

/** Id da biblioteca sem trocar a obra do escopo (o administrador cria na primeira vez): destino do "Enviar". */
export function useGarantirBiblioteca(): ReturnType<
  typeof useMutation<string | null, Error, void>
> {
  const qc = useQueryClient()
  const empresaId = useEmpresaDoEscopo()
  const podeCriar = usePodeEditarBiblioteca()
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('biblioteca_da_empresa', {
        _empresa_id: empresaId!,
        _criar: podeCriar
      })
      if (error) throw error
      const id = (data as string | null) ?? null
      qc.setQueryData(['orcamento', 'biblioteca', empresaId], id)
      return id
    }
  })
}

/** Volta para a obra de antes da biblioteca (sem ela, deixa sem obra para o usuário escolher). */
export function sairDaBiblioteca(): void {
  const st = useObraStore.getState()
  st.setObraId(st.obraAntesDaBiblioteca)
}

// ─── Cópia e troca de código ─────────────────────────────────────────────

export interface CopiarComposicaoInput {
  servico_id: string
  obra_destino: string
  codigo?: string
  nome?: string
}

export interface CopiaFeita {
  servico_id: string
  cpu_id: string
  codigo: string
  obra_id: string
  recursos_criados: number
  avisos: Array<{ msg: string }>
}

function invalidarComposicoes(qc: ReturnType<typeof useQueryClient>): void {
  invalidarCadeia(qc)
  for (const k of [
    'cpus',
    'cpu',
    'servicos',
    'servico-cpu-links',
    'servico-custo-agregado',
    'recursos'
  ]) {
    void qc.invalidateQueries({ queryKey: ['orcamento', k] })
  }
}

export function useCopiarComposicao(): ReturnType<
  typeof useMutation<CopiaFeita, Error, CopiarComposicaoInput>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (b) => {
      const { data, error } = await supabase.rpc('composicao_copiar', {
        _servico_id: b.servico_id,
        _obra_destino: b.obra_destino,
        _codigo: b.codigo?.trim() || null,
        _nome: b.nome?.trim() || null
      })
      if (error) throw error
      return data as CopiaFeita
    },
    onSuccess: () => invalidarComposicoes(qc)
  })
}

export function useTrocarCodigoComposicao(): ReturnType<
  typeof useMutation<
    { codigo: string; codigo_antigo: string },
    Error,
    { servico_id: string; codigo: string }
  >
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (b) => {
      const { data, error } = await supabase.rpc('composicao_trocar_codigo', {
        _servico_id: b.servico_id,
        _codigo: b.codigo.trim()
      })
      if (error) throw error
      return data as { codigo: string; codigo_antigo: string }
    },
    onSuccess: () => invalidarComposicoes(qc)
  })
}

/** Código da composição: algarismos e pontos (1 a 3 por nível) ou o IMP-nnn gerado pelo sistema. */
export const CODIGO_COMPOSICAO_RE = /^(\d{1,3}(\.\d{1,3})*|IMP-\d{1,6})$/
