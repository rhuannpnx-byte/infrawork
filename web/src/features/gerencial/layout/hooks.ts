// Identidade visual da empresa (migração 0097): leitura pela tabela (a política deixa a empresa ver a própria) e
// gravação pelas funções do banco, que conferem que só o administrador da empresa (ou o god) mexe. As imagens vão
// para o bucket `marca` antes de gravar.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { URL_APP_CAMPO } from '@/config/app-campo'
import { pastaDaMarca, type MarcaServidor } from '@/lib/marca/local'
import { atualizarMarcaDoUsuario } from '@/lib/marca/useMarca'
import { useAuthStore } from '@/stores/auth-store'
import {
  ARQUIVOS,
  carregarImagem,
  gerarIcones,
  novaVersao,
  prepararIcone,
  prepararLogo
} from './imagens'

const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL as string
const BUCKET = 'marca'

export interface MarcaEmpresa {
  empresa_id: string
  nome: string
  nome_curto: string
  cor: string
  versao: string
  logo: boolean
  logo_escuro: boolean
  icone: boolean
  updated_at: string
}

export interface EmpresaComLink {
  id: string
  nome: string
  slug: string
}

/** Link da empresa: /e/<slug> no app de campo (QR code) e no sistema web. */
export function linkDoAppDeCampo(slug: string): string {
  return `${URL_APP_CAMPO.replace(/\/+$/, '')}/e/${slug}`
}

export function linkDoSistema(slug: string): string {
  return `${window.location.origin}/e/${slug}`
}

export function useEmpresaComLink(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<EmpresaComLink | null>> {
  return useQuery({
    queryKey: ['empresa-link', empresaId],
    enabled: !!empresaId,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('empresas')
        .select('id, nome, slug')
        .eq('id', empresaId!)
        .maybeSingle()
      if (error) throw error
      return (data as EmpresaComLink | null) ?? null
    }
  })
}

export function useMarcaEmpresa(
  empresaId: string | null | undefined
): ReturnType<typeof useQuery<MarcaEmpresa | null>> {
  return useQuery({
    queryKey: ['empresa-marca', empresaId],
    enabled: !!empresaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('empresa_marca')
        .select('empresa_id, nome, nome_curto, cor, versao, logo, logo_escuro, icone, updated_at')
        .eq('empresa_id', empresaId!)
        .maybeSingle()
      if (error) throw error
      return (data as MarcaEmpresa | null) ?? null
    }
  })
}

export function urlDaImagem(empresaId: string, versao: string, arquivo: string): string {
  return `${pastaDaMarca(URL_SUPABASE, empresaId, versao)}/${arquivo}`
}

/** Imagem escolhida para uma vaga: arquivo novo, a que já está gravada, ou nenhuma. */
export type FonteImagem =
  { tipo: 'arquivo'; arquivo: File } | { tipo: 'atual' } | { tipo: 'nenhuma' }

export interface SalvarMarca {
  empresa_id: string
  nome: string
  nome_curto: string
  cor: string
  logo: FonteImagem
  logo_escuro: FonteImagem
  icone: FonteImagem
  /** marca gravada antes (para reaproveitar as imagens e apagar a pasta antiga) */
  anterior: MarcaEmpresa | null
}

async function imagemDaFonte(
  f: FonteImagem,
  anterior: MarcaEmpresa | null,
  arquivo: string
): Promise<HTMLImageElement | null> {
  if (f.tipo === 'arquivo') return carregarImagem(f.arquivo)
  if (f.tipo === 'atual' && anterior) {
    return carregarImagem(urlDaImagem(anterior.empresa_id, anterior.versao, arquivo))
  }
  return null
}

/** imagem escolhida agora em SVG: a logo é desenhada no tamanho máximo, sem borrar */
function vetorial(f: FonteImagem): boolean {
  return f.tipo === 'arquivo' && f.arquivo.type === 'image/svg+xml'
}

async function apagarVersao(empresaId: string, versao: string): Promise<void> {
  const pasta = `${empresaId}/${versao}`
  const { data } = await supabase.storage.from(BUCKET).list(pasta, { limit: 100 })
  const nomes = (data ?? []).map((o) => `${pasta}/${o.name}`)
  if (nomes.length) await supabase.storage.from(BUCKET).remove(nomes)
}

/** Quem está logado é da empresa alterada: a marca nova vale já neste navegador. */
async function aplicarSeForDaMinhaEmpresa(empresaId: string): Promise<void> {
  if (useAuthStore.getState().profile?.empresa_id === empresaId) await atualizarMarcaDoUsuario()
}

export function useSalvarMarca(): ReturnType<typeof useMutation<MarcaEmpresa, Error, SalvarMarca>> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v) => {
      const versao = novaVersao()
      const pasta = `${v.empresa_id}/${versao}`
      const [logo, logoEscuro, icone] = await Promise.all([
        imagemDaFonte(v.logo, v.anterior, ARQUIVOS.logo),
        imagemDaFonte(v.logo_escuro, v.anterior, ARQUIVOS.logoEscuro),
        imagemDaFonte(v.icone, v.anterior, ARQUIVOS.icone)
      ])
      const envios: Array<[string, Blob]> = []
      if (logo) envios.push([ARQUIVOS.logo, await prepararLogo(logo, vetorial(v.logo))])
      if (logoEscuro) {
        envios.push([ARQUIVOS.logoEscuro, await prepararLogo(logoEscuro, vetorial(v.logo_escuro))])
      }
      if (icone) envios.push([ARQUIVOS.icone, await prepararIcone(icone)])
      const icones = await gerarIcones(icone ?? logo, v.cor, v.nome_curto)
      envios.push(
        [ARQUIVOS.icone512, icones.icone512],
        [ARQUIVOS.icone192, icones.icone192],
        [ARQUIVOS.iconeMascara, icones.iconeMascara],
        [ARQUIVOS.icone180, icones.icone180],
        [ARQUIVOS.icone64, icones.icone64]
      )
      for (const [nome, blob] of envios) {
        const { error } = await supabase.storage.from(BUCKET).upload(`${pasta}/${nome}`, blob, {
          contentType: 'image/png',
          cacheControl: '31536000',
          upsert: true
        })
        if (error) {
          await apagarVersao(v.empresa_id, versao).catch(() => undefined)
          throw new Error(`Não foi possível enviar as imagens: ${error.message}`)
        }
      }
      const { data, error } = await supabase.rpc('marca_salvar', {
        _empresa_id: v.empresa_id,
        _nome: v.nome,
        _nome_curto: v.nome_curto,
        _cor: v.cor,
        _versao: versao,
        _logo: !!logo,
        _logo_escuro: !!logoEscuro,
        _icone: !!icone
      })
      if (error) {
        await apagarVersao(v.empresa_id, versao).catch(() => undefined)
        throw error
      }
      if (v.anterior && v.anterior.versao !== versao) {
        await apagarVersao(v.empresa_id, v.anterior.versao).catch(() => undefined)
      }
      return data as MarcaEmpresa
    },
    meta: { avisoNaTela: true },
    onSuccess: async (marca, v) => {
      qc.setQueryData(['empresa-marca', v.empresa_id], marca)
      await aplicarSeForDaMinhaEmpresa(v.empresa_id)
    }
  })
}

export function useRemoverMarca(): ReturnType<
  typeof useMutation<void, Error, { empresa_id: string; anterior: MarcaEmpresa | null }>
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ empresa_id, anterior }) => {
      const { error } = await supabase.rpc('marca_remover', { _empresa_id: empresa_id })
      if (error) throw error
      if (anterior) await apagarVersao(empresa_id, anterior.versao).catch(() => undefined)
    },
    meta: { avisoNaTela: true },
    onSuccess: async (_r, v) => {
      qc.setQueryData(['empresa-marca', v.empresa_id], null)
      await aplicarSeForDaMinhaEmpresa(v.empresa_id)
    }
  })
}

export type { MarcaServidor }
