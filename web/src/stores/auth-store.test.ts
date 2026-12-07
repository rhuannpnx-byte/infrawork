// O que um usuário carregou nunca aparece para o próximo na mesma aba: sair, entrar e a troca de sessão vinda de
// outra aba esquecem as consultas em memória (um adm via a lista de usuários de todas as empresas que o god abrira).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthProfile, MePayload } from '@/types/auth'

type Ouvinte = (evento: string, sessao: { user: { id: string } } | null) => void
const ouvintes: Ouvinte[] = []

vi.mock('@/lib/supabase/client', () => ({
  SUPABASE_CONFIGURADO: true,
  LINK_AUTH: { recuperacao: null, erro: null },
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: {
      signOut: vi.fn(async () => ({ error: null })),
      signInWithPassword: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: 'token' } } })),
      onAuthStateChange: vi.fn((cb: Ouvinte) => {
        ouvintes.push(cb)
        return { data: { subscription: { unsubscribe: () => undefined } } }
      })
    }
  }
}))

const { useAuthStore } = await import('./auth-store')
const { queryClient } = await import('@/lib/query-client')

const perfil = (id: string, role: AuthProfile['role']): AuthProfile => ({
  id,
  email: `${id}@teste.local`,
  nome: id,
  role,
  empresa_id: role === 'god' ? null : 'empresa-b',
  engenheiro_id: null,
  ativo: true
})

function guardarListaDoGod(): void {
  queryClient.setQueryData(['gerencial', 'usuarios', 'god-1'], [{ id: 'x', empresa_id: 'empresa-a' }])
  queryClient.setQueryData(['gerencial', 'obras'], [{ id: 'obra-a' }])
}
const consultasGuardadas = (): number => queryClient.getQueryCache().getAll().length
const avisarSessao: Ouvinte = (evento, sessao) => ouvintes.forEach((o) => o(evento, sessao))

beforeEach(() => {
  queryClient.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const me: MePayload = { profile: perfil('adm-b', 'adm'), empresa: null, obras: [] }
      return new Response(JSON.stringify(me), { status: 200 })
    })
  )
  useAuthStore.setState({
    status: 'authenticated',
    profile: perfil('god-1', 'god'),
    empresa: null,
    obras: [],
    permissoes: null
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('troca de usuário na mesma aba', () => {
  it('o app escuta a sessão desde a abertura, com um ouvinte só', () => {
    expect(ouvintes.length).toBe(1)
  })

  it('sair apaga as consultas em memória', async () => {
    guardarListaDoGod()
    expect(consultasGuardadas()).toBe(2)
    await useAuthStore.getState().signOut()
    expect(consultasGuardadas()).toBe(0)
    expect(useAuthStore.getState().profile).toBeNull()
  })

  it('entrar apaga o que a sessão anterior deixou, mesmo sem ter saído', async () => {
    guardarListaDoGod()
    useAuthStore.setState({ status: 'guest' })
    await useAuthStore.getState().signInWithPassword('adm-b@teste.local', 'senha')
    expect(consultasGuardadas()).toBe(0)
    expect(useAuthStore.getState().profile?.id).toBe('adm-b')
  })

  it('outra aba trocou o usuário: esquece tudo e passa ao novo', async () => {
    guardarListaDoGod()
    avisarSessao('SIGNED_IN', { user: { id: 'adm-b' } })
    expect(consultasGuardadas()).toBe(0)
    await vi.waitFor(() => expect(useAuthStore.getState().profile?.id).toBe('adm-b'))
    expect(useAuthStore.getState().status).toBe('authenticated')
  })

  it('outra aba saiu ou a sessão venceu: esquece tudo e volta à entrada', () => {
    guardarListaDoGod()
    avisarSessao('SIGNED_OUT', null)
    expect(consultasGuardadas()).toBe(0)
    expect(useAuthStore.getState().status).toBe('guest')
  })

  it('renovar o token do mesmo usuário não apaga nada', () => {
    guardarListaDoGod()
    avisarSessao('TOKEN_REFRESHED', { user: { id: 'god-1' } })
    avisarSessao('SIGNED_IN', { user: { id: 'god-1' } })
    expect(consultasGuardadas()).toBe(2)
    expect(useAuthStore.getState().profile?.id).toBe('god-1')
  })
})
