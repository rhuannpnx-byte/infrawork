// A senha do próprio usuário: a mesma regra no web, no app de campo e nas Edge Functions (create-usuario,
// update-usuario, trocar-senha). Quem cria ou redefine a senha de outra pessoa passa uma senha provisória; no próximo
// acesso ela define a dela, e depois troca quando quiser.

import { supabase } from '@/lib/supabase/client'

export const SENHA_MINIMA = 10

/** Erro da troca de senha, com o código do servidor para pôr a mensagem no campo certo. */
export class ErroSenha extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message)
    this.name = 'ErroSenha'
  }
}

/** Em que campo do formulário o erro aparece. */
export function campoDoErro(code: string): 'atual' | 'nova' | null {
  if (code === 'senha_atual_errada' || code === 'senha_atual_faltando') return 'atual'
  if (
    code === 'senha_curta' ||
    code === 'senha_longa' ||
    code === 'senha_fraca' ||
    code === 'senha_igual'
  )
    return 'nova'
  return null
}

/** Confere a nova senha e a confirmação antes de ir ao servidor. */
export function conferirSenhaNova(
  nova: string,
  confirmacao: string
): { nova?: string; confirmacao?: string } {
  if (nova.length < SENHA_MINIMA) return { nova: `Use pelo menos ${SENHA_MINIMA} caracteres.` }
  if (confirmacao !== nova) return { confirmacao: 'As senhas não coincidem.' }
  return {}
}

/**
 * Define ou troca a senha de quem está na sessão (Edge Function trocar-senha). Sem `senhaAtual` só vale com a senha
 * provisória; o servidor confere. A troca encerra as sessões da pessoa em todos os aparelhos; esta entra de novo.
 */
export async function trocarSenha(senhaNova: string, senhaAtual?: string): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const email = data.session?.user.email
  if (!token || !email) throw new ErroSenha('Sua sessão terminou. Entre de novo.', 'sem_sessao')
  let r: Response
  try {
    r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/trocar-senha`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        senha_nova: senhaNova,
        ...(senhaAtual ? { senha_atual: senhaAtual } : {})
      })
    })
  } catch {
    throw new ErroSenha('Sem conexão com o servidor. Tente de novo.', 'sem_rede')
  }
  if (r.ok) {
    // trocar a senha encerra todas as sessões da pessoa (os outros aparelhos saem): esta entra de novo com a nova
    const { error } = await supabase.auth.signInWithPassword({ email, password: senhaNova })
    if (error)
      throw new ErroSenha('Senha trocada. Entre de novo com a nova senha.', 'entrar_de_novo')
    return
  }
  const corpo = (await r.json().catch(() => null)) as { error?: string; code?: string } | null
  throw new ErroSenha(
    corpo?.error ?? 'Não foi possível trocar a senha. Tente de novo.',
    corpo?.code ?? 'falha'
  )
}
