import { useSyncExternalStore } from 'react'
import { supabase, SUPABASE_CONFIGURADO } from '@/lib/supabase/client'
import {
  marcaAtual,
  NOME_PADRAO,
  ouvirMarca,
  receberMarca,
  type MarcaGuardada,
  type MarcaServidor
} from './local'

/** Marca em uso neste navegador (a da empresa de quem entrou por último, ou o padrão). */
export function useMarca(): MarcaGuardada {
  return useSyncExternalStore(ouvirMarca, marcaAtual)
}

/** Nome do sistema na tela: o da empresa ou o padrão. */
export function useNomeDoSistema(): string {
  return useMarca().marca?.nome ?? NOME_PADRAO
}

const URL_SUPABASE = import.meta.env.VITE_SUPABASE_URL as string

/** Ao entrar (ou abrir com sessão): pergunta a marca da empresa de quem entrou. Sem internet fica a guardada. */
export async function atualizarMarcaDoUsuario(): Promise<void> {
  if (!SUPABASE_CONFIGURADO) return
  try {
    const { data, error } = await supabase.rpc('marca_atual')
    if (error || !data) return
    await receberMarca(data as MarcaServidor, URL_SUPABASE)
  } catch {
    /* fica a marca guardada até a próxima abertura com internet */
  }
}

const LINK_EMPRESA = /^\/e\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/

/**
 * Link da empresa (/e/<slug>): guarda a marca dela neste navegador para a tela de entrada e segue para o início.
 * Com sessão aberta vale a empresa de quem entrou, então o link só troca a marca de quem ainda não entrou.
 */
export function abrirLinkDaEmpresa(): void {
  if (typeof window === 'undefined') return
  const m = LINK_EMPRESA.exec(window.location.pathname)
  if (!m) return
  const slug = m[1]
  window.history.replaceState(null, '', '/')
  if (!SUPABASE_CONFIGURADO) return
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession()
      if (data.session) return
      const r = await fetch(`${URL_SUPABASE}/functions/v1/marca?slug=${encodeURIComponent(slug)}`)
      if (!r.ok) return
      await receberMarca((await r.json()) as MarcaServidor, URL_SUPABASE)
    } catch {
      /* sem internet: segue com a marca guardada */
    }
  })()
}

export { nomeDoSistema } from './local'
