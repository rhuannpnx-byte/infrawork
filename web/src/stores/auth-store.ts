import { create } from 'zustand'
import { lerPermissoes, type Permissoes } from '@/lib/permissoes'
import { queryClient } from '@/lib/query-client'
import { trocarSenha } from '@/lib/senha'
import { LINK_AUTH, supabase, SUPABASE_CONFIGURADO } from '@/lib/supabase/client'
import { useObraStore } from '@/stores/obra-store'
import { useTabsStore } from '@/stores/tabs-store'
import type { AuthEmpresa, AuthObra, AuthProfile, MePayload, Role } from '@/types/auth'
import { atualizarMarcaDoUsuario } from '@/lib/marca/useMarca'

/**
 * Remove abas persistidas de módulos que o novo papel (ou o nível da empresa) não deixa acessar.
 * Segurança: abas de uma sessão god/adm não podem sobreviver ao login de um
 * cliente (que só acessa Acompanhamento).
 */
function sanitizarAbasParaPapel(role: Role | null, permissoes: Permissoes | null): void {
  useTabsStore.getState().sanitizeForRole(role, permissoes)
}

/**
 * Esquece tudo o que a sessão anterior carregou: as consultas em memória (a lista de usuários, as obras, os
 * orçamentos…), as abas e a obra escolhida. As chaves das consultas não dizem de quem é o dado, então, sem isso, quem
 * entra depois na mesma aba vê o que o anterior carregou (um adm via a lista de usuários de todas as empresas que o
 * god tinha aberto) até a consulta ser refeita.
 */
function esquecerSessaoAnterior(): void {
  void queryClient.cancelQueries()
  queryClient.clear()
  useTabsStore.getState().resetToHome()
  useObraStore.getState().clear()
}

/** O estado da sessão a partir do /me: o perfil, a empresa, as obras e os níveis de cada módulo. */
function estadoDoMe(
  me: MePayload
): Pick<AuthStore, 'profile' | 'empresa' | 'obras' | 'permissoes'> {
  return {
    profile: me.profile,
    empresa: me.empresa,
    obras: me.obras,
    permissoes: lerPermissoes(me.permissoes, me.profile.role)
  }
}

interface AuthStore {
  status: 'idle' | 'loading' | 'authenticated' | 'guest'
  profile: AuthProfile | null
  empresa: AuthEmpresa | null
  obras: AuthObra[]
  /** Nível em cada módulo (matriz da empresa; o padrão do perfil enquanto o /me não traz). */
  permissoes: Permissoes | null
  error: string | null
  /** Entrou por link de redefinição de senha: mostrar "Definir nova senha" antes do app. */
  recuperacaoSenha: boolean
  /** Aviso para a tela de login (ex.: link de redefinição expirado). */
  avisoLogin: string | null

  bootstrap: () => Promise<void>
  signInWithPassword: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refreshMe: () => Promise<void>
  /** Relê só os níveis (a empresa pode ter mudado a matriz): ao voltar o foco para a janela. */
  atualizarPermissoes: () => Promise<void>
  enviarLinkRecuperacao: (email: string) => Promise<void>
  /** Senha nova pelo link de recuperação ou no lugar da provisória (sem a atual; o servidor confere). */
  definirNovaSenha: (senha: string) => Promise<void>
  /** Troca a própria senha, conferindo a atual (Configurações › Conta). */
  trocarMinhaSenha: (atual: string, nova: string) => Promise<void>
  cancelarRecuperacao: () => Promise<void>
}

function avisoDoLink(codigo: string | null): string | null {
  if (!codigo) return null
  if (codigo === 'otp_expired') return 'O link de redefinição expirou. Solicite um novo.'
  return 'O link de acesso é inválido ou já foi usado. Solicite um novo.'
}

// ─── Presença / acessos ────────────────────────────────────────────────────
// Heartbeat enquanto o app está aberto + registro de 1 acesso por boot/login.
// "Online agora" no painel de usuários = last_seen_at nos últimos ~2,5 min.

const HEARTBEAT_MS = 60_000
let heartbeatTimer: ReturnType<typeof setInterval> | null = null

function pararHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function iniciarHeartbeat(): void {
  if (heartbeatTimer) return
  heartbeatTimer = setInterval(() => {
    void supabase.rpc('registrar_presenca').then(
      () => {},
      () => {} // best-effort — nunca quebra a sessão
    )
  }, HEARTBEAT_MS)
}

/** Registra 1 acesso (login OU abertura do app com sessão) e liga o heartbeat. */
async function registrarAcessoEHeartbeat(): Promise<void> {
  // identidade visual da empresa de quem entrou (Gerencial › Layout): guardada até mudar
  void atualizarMarcaDoUsuario()
  try {
    await supabase.rpc('registrar_acesso')
  } catch {
    /* não bloqueia o login se a RPC falhar */
  }
  iniciarHeartbeat()
}

async function fetchMe(): Promise<MePayload | null> {
  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  if (!accessToken) return null

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/me`
  const r = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` }
  })
  if (!r.ok) {
    throw new Error(`/me retornou ${r.status}`)
  }
  return (await r.json()) as MePayload
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  status: 'idle',
  profile: null,
  empresa: null,
  obras: [],
  permissoes: null,
  error: null,
  recuperacaoSenha: false,
  avisoLogin: avisoDoLink(LINK_AUTH.erro),

  async bootstrap() {
    if (get().status !== 'idle') return
    if (!SUPABASE_CONFIGURADO) {
      set({ status: 'guest', profile: null, empresa: null, obras: [], permissoes: null })
      return
    }
    set({ status: 'loading', error: null })
    try {
      if (LINK_AUTH.recuperacao) {
        const tokens = LINK_AUTH.recuperacao
        LINK_AUTH.recuperacao = null
        const { error } = await supabase.auth.setSession(tokens)
        if (error) {
          set({ status: 'guest', avisoLogin: avisoDoLink('invalido') })
          return
        }
        set({ recuperacaoSenha: true })
      }
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        set({ status: 'guest', profile: null, empresa: null, obras: [], permissoes: null })
        return
      }
      const me = await fetchMe()
      if (!me) {
        set({ status: 'guest' })
        return
      }
      const estado = estadoDoMe(me)
      set({ status: 'authenticated', ...estado, error: null })
      sanitizarAbasParaPapel(me.profile.role, estado.permissoes)
      void registrarAcessoEHeartbeat()
    } catch (e) {
      set({ status: 'guest', error: e instanceof Error ? e.message : String(e) })
    }
  },

  async signInWithPassword(email, password) {
    // Sem status 'loading' aqui: o AuthGate trocaria a tela de login pelo
    // "Carregando…" e, se o login falhar, a mensagem de erro se perderia.
    set({ error: null, avisoLogin: null })
    // a sessão anterior pode ter acabado sem "Sair" (vencida, ou encerrada em outra aba): nada dela fica na tela
    esquecerSessaoAnterior()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      set({ status: 'guest', error: error.message })
      throw error
    }
    // Carrega o perfil diretamente (em vez de refreshMe, que engole erros): assim uma
    // falha pós-login no /me vira erro visível na tela de login.
    try {
      const me = await fetchMe()
      if (!me) {
        set({ status: 'guest', profile: null, empresa: null, obras: [], permissoes: null })
        throw new Error('/me retornou vazio')
      }
      const estado = estadoDoMe(me)
      set({ status: 'authenticated', ...estado, error: null })
      sanitizarAbasParaPapel(me.profile.role, estado.permissoes)
      void registrarAcessoEHeartbeat()
    } catch (e) {
      set({ status: 'guest', error: e instanceof Error ? e.message : String(e) })
      throw e
    }
  },

  async signOut() {
    pararHeartbeat()
    if (supabase) {
      await supabase.auth.signOut()
    }
    set({ status: 'guest', profile: null, empresa: null, obras: [], permissoes: null })
    // Nada da sessão (consultas em memória, abas, obra escolhida) sobrevive à saída.
    esquecerSessaoAnterior()
  },

  async enviarLinkRecuperacao(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/'
    })
    if (error) throw error
  },

  async definirNovaSenha(senha) {
    const { profile, recuperacaoSenha } = get()
    if (recuperacaoSenha && !profile?.trocar_senha) {
      // link de recuperação: o próprio Auth troca (a sessão do link prova o e-mail)
      const { error } = await supabase.auth.updateUser({ password: senha })
      if (error) throw error
    } else {
      // senha provisória (também quando ela chega pelo link): o servidor troca e tira a marca
      await trocarSenha(senha)
    }
    set({
      recuperacaoSenha: false,
      profile: profile ? { ...profile, trocar_senha: false } : profile
    })
  },

  async trocarMinhaSenha(atual, nova) {
    await trocarSenha(nova, atual)
  },

  async cancelarRecuperacao() {
    set({ recuperacaoSenha: false })
    await useAuthStore.getState().signOut()
  },

  async refreshMe() {
    if (!SUPABASE_CONFIGURADO) return
    try {
      const me = await fetchMe()
      if (!me) {
        set({ status: 'guest', profile: null, empresa: null, obras: [], permissoes: null })
        return
      }
      const estado = estadoDoMe(me)
      set({ status: 'authenticated', ...estado, error: null })
      sanitizarAbasParaPapel(me.profile.role, estado.permissoes)
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  },

  async atualizarPermissoes() {
    const { status, profile } = get()
    if (!SUPABASE_CONFIGURADO || status !== 'authenticated' || !profile) return
    const { data, error } = await supabase.rpc('minhas_permissoes')
    if (error) return
    const permissoes = lerPermissoes(data, profile.role)
    const atual = get().permissoes
    if (atual && JSON.stringify(atual) === JSON.stringify(permissoes)) return
    set({ permissoes })
    sanitizarAbasParaPapel(profile.role, permissoes)
  }
}))

// A empresa pode mudar a matriz com o app aberto: ao voltar à janela, relê os níveis (no máximo a cada minuto).
let ultimaLeituraPermissoes = 0
if (SUPABASE_CONFIGURADO && typeof window !== 'undefined') {
  window.addEventListener('focus', () => {
    if (Date.now() - ultimaLeituraPermissoes < 60_000) return
    ultimaLeituraPermissoes = Date.now()
    void useAuthStore.getState().atualizarPermissoes()
  })
}

// Mantém a store sincronizada com o Supabase Auth: saída em outra aba, sessão vencida e troca de usuário. Renovação do
// token e volta à aba não mudam o perfil; o login e a abertura já carregam o perfil por conta própria. Na saída e na
// troca, o que estava em memória era de outra pessoa: vai embora antes de o novo usuário ver qualquer tela.
if (SUPABASE_CONFIGURADO) {
  supabase.auth.onAuthStateChange((event, session) => {
    const semSessao = (): void => {
      pararHeartbeat()
      useAuthStore.setState({
        status: 'guest',
        profile: null,
        empresa: null,
        obras: [],
        permissoes: null
      })
      esquecerSessaoAnterior()
    }
    if (event === 'SIGNED_OUT' || !session) {
      semSessao()
    } else if (event === 'SIGNED_IN') {
      const { status, profile } = useAuthStore.getState()
      if (status === 'authenticated' && profile?.id !== session.user.id) {
        semSessao()
        void useAuthStore
          .getState()
          .refreshMe()
          .then(() => {
            if (useAuthStore.getState().status === 'authenticated') iniciarHeartbeat()
          })
      }
    }
  })
}
