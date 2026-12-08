import { useEffect, useSyncExternalStore } from 'react'
import { supabase, SUPABASE_URL } from '@/core/supabase'
import {
  marcaAtual,
  NOME_PADRAO,
  ouvirMarca,
  receberMarca,
  type MarcaGuardada,
  type MarcaServidor,
} from './local'

/** Marca em uso no aparelho (a da empresa de quem entrou por último, ou o padrão). */
export function useMarca(): MarcaGuardada {
  return useSyncExternalStore(ouvirMarca, marcaAtual)
}

/** Nome do sistema na tela: o da empresa ou o padrão. */
export function useNomeDoSistema(): string {
  return useMarca().marca?.nome ?? NOME_PADRAO
}

let perguntou = false

/** Pergunta a marca da empresa de quem entrou. Sem internet fica a guardada (e pergunta quando a rede voltar). */
export async function atualizarMarcaDoUsuario(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  try {
    const { data, error } = await supabase.rpc('marca_atual')
    if (error || !data) return
    await receberMarca(data as MarcaServidor, SUPABASE_URL)
    perguntou = true
  } catch {
    /* fica a marca guardada até a próxima abertura com internet */
  }
}

/** Ao abrir com sessão, ao entrar com outro usuário e quando a rede volta (se ainda não perguntou). */
export function useAtualizarMarca(userId: string | null | undefined): void {
  useEffect(() => {
    if (!userId) return
    perguntou = false
    void atualizarMarcaDoUsuario()
    const aoVoltar = () => {
      if (!perguntou) void atualizarMarcaDoUsuario()
    }
    window.addEventListener('online', aoVoltar)
    return () => window.removeEventListener('online', aoVoltar)
  }, [userId])
}

const LINK_EMPRESA = /^\/e\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/

/**
 * Link da empresa (/e/<slug>, também o endereço de início do app instalado por ele): guarda a marca da empresa no
 * aparelho para a tela de entrada e segue para o início. Com sessão aberta vale a empresa de quem entrou.
 */
export function abrirLinkDaEmpresa(): void {
  if (typeof window === 'undefined') return
  const m = LINK_EMPRESA.exec(window.location.pathname)
  if (!m) return
  const slug = m[1]
  window.history.replaceState(null, '', '/')
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession()
      if (data.session) return
      const r = await fetch(`${SUPABASE_URL}/functions/v1/marca?slug=${encodeURIComponent(slug)}`)
      if (!r.ok) return
      await receberMarca((await r.json()) as MarcaServidor, SUPABASE_URL)
    } catch {
      /* sem internet: segue com a marca guardada */
    }
  })()
}
