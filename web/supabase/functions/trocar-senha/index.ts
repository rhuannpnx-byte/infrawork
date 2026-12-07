// POST /functions/v1/trocar-senha  { senha_nova, senha_atual? }
// O próprio usuário define ou troca a senha dele (web: Configurações › Conta e a tela de senha provisória; app de
// campo: Conta, na tela inicial).
//   - senha provisória (profiles.trocar_senha, marcada por quem criou ou redefiniu): basta a nova senha;
//   - fora disso, a senha atual é conferida no Auth antes da troca. A sessão não basta: as sessões do MCP (token
//     pessoal) e do link de recuperação têm a mesma marca de entrada; o link de recuperação troca pelo próprio Auth;
//   - a nova senha tem ao menos 10 caracteres e é diferente da atual;
//   - quem entra com o usuário do sistema da empresa (SIGA, origem 'login') não tem senha no InfraWork: recusa.
// A troca é feita com a chave de serviço (não depende da regra de reautenticação do Auth) e desmarca a senha
// provisória. O Auth encerra todas as sessões da pessoa (os outros aparelhos saem); a tela que trocou entra de novo
// com a senha nova. A senha não é registrada em lugar nenhum.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handlePreflight, json } from '../_shared/cors.ts'
import { resolveCaller } from '../_shared/auth.ts'

const SENHA_MINIMA = 10

Deno.serve(async (req) => {
  const pre = handlePreflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)

  const ctx = await resolveCaller(req)
  if (ctx instanceof Response) return ctx
  const { caller, admin } = ctx

  let body: { senha_nova?: unknown; senha_atual?: unknown } = {}
  try {
    body = await req.json()
  } catch { /* sem corpo */ }
  const nova = typeof body.senha_nova === 'string' ? body.senha_nova : ''
  const atual = typeof body.senha_atual === 'string' ? body.senha_atual : ''

  const { data: externo } = await admin
    .from('integracao_usuario')
    .select('origem')
    .eq('user_id', caller.id)
    .maybeSingle()
  if (externo?.origem === 'login') {
    return json(
      { error: 'Você entra com o usuário do sistema da empresa: a senha é trocada nele.', code: 'senha_externa' },
      403
    )
  }

  if (nova.length < SENHA_MINIMA) {
    return json({ error: `A nova senha precisa ter ao menos ${SENHA_MINIMA} caracteres.`, code: 'senha_curta' }, 400)
  }
  if (nova.length > 200) return json({ error: 'A nova senha é longa demais.', code: 'senha_longa' }, 400)

  const { data: perfil } = await admin.from('profiles').select('trocar_senha').eq('id', caller.id).single()
  const semConferir = !!perfil?.trocar_senha

  if (!semConferir || atual) {
    if (!atual) return json({ error: 'Informe a senha atual.', code: 'senha_atual_faltando' }, 400)
    // confere a senha atual com uma entrada à parte, encerrada logo em seguida
    const conferencia = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false }
    })
    const { data: entrou, error: errEntrada } = await conferencia.auth.signInWithPassword({
      email: caller.email,
      password: atual
    })
    if (errEntrada || !entrou.session) {
      return json({ error: 'A senha atual não confere.', code: 'senha_atual_errada' }, 400)
    }
    await conferencia.auth.signOut({ scope: 'local' }).catch(() => undefined)
    if (nova === atual) {
      return json({ error: 'A nova senha precisa ser diferente da atual.', code: 'senha_igual' }, 400)
    }
  }

  const { error: errTroca } = await admin.auth.admin.updateUserById(caller.id, { password: nova })
  if (errTroca) {
    const fraca = /weak|pwned|character/i.test(errTroca.message)
    return json(
      {
        error: fraca ? 'Senha fraca. Misture letras, números e símbolos.' : 'Não foi possível trocar a senha.',
        code: fraca ? 'senha_fraca' : 'falha',
        detalhe: errTroca.message
      },
      400
    )
  }
  const { error: errMarca } = await admin.from('profiles').update({ trocar_senha: false }).eq('id', caller.id)
  if (errMarca) return json({ error: 'A senha foi trocada, mas a marca de provisória ficou.', code: 'falha' }, 500)

  return json({ ok: true }, 200)
})
