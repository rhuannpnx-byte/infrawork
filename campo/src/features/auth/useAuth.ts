import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import { sessionStore, useSession } from '@/core/auth/SessionStore'
import { contarNaoEnviados } from '@/core/db/daos'
import { deleteDatabase } from '@/core/db/dexie'
import { CHAVE_RASCUNHO_PRODUCAO, useProducaoStore } from '@/features/producao/producaoStore'
import { useCarreteiroSigaStore } from '@/features/carreteiroSiga/carreteiroSigaStore'
import { useParteDiariaSigaStore } from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import { refreshAllCatalogs } from '@/core/sync/catalogSync'
import { sincronizarPacotes } from '@/core/offline/pacotesSync'
import { esquecerConferencias } from '@/features/parteDiariaSiga/useParteDiariaSiga'
import { esquecerCabecalhos } from '@/features/carreteiro/ultimoCabecalho'
import { contar, plural } from '@/lib/texto'

async function limparDadosLocais() {
  // caches do SW + banco inteiro: não vazar dados do usuário A para o usuário B
  if ('caches' in window) {
    const keys = await caches.keys()
    await Promise.all(
      keys.filter((k) => !k.startsWith('workbox-precache')).map((k) => caches.delete(k)),
    )
  }
  try {
    await deleteDatabase()
  } catch (e) {
    console.warn('[auth] falha ao limpar o banco local:', e)
  }
  useProducaoStore.getState().reset()
  // a ficha do Carreteiro e a parte diária que estavam abertas eram do usuário anterior
  useCarreteiroSigaStore.getState().reset()
  useParteDiariaSigaStore.getState().reset()
  esquecerConferencias()
  esquecerCabecalhos()
  try {
    localStorage.removeItem(CHAVE_RASCUNHO_PRODUCAO)
  } catch {
    /* sem localStorage */
  }
}

interface UseAuthResult {
  session: ReturnType<typeof useSession>
  login: (email: string, senha: string) => Promise<void>
  logout: () => Promise<void>
  loading: boolean
  error: string | null
}

/**
 * Login/logout com o usuário do InfraWork Web (e-mail) ou com o usuário do sistema da empresa (SIGA). Entrar de novo com o mesmo usuário preserva obra,
 * catálogos e filas; outro usuário só entra se não houver nada pendente do anterior.
 */
export function useAuth(): UseAuthResult {
  const navigate = useNavigate()
  const session = useSession()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const login = useCallback(
    async (email: string, senha: string) => {
      setLoading(true)
      setError(null)
      try {
        // e-mail em minúsculas; o usuário do sistema da empresa (sem "@") vai como foi digitado
        const quem = email.trim()
        const r = await authEndpoints.login(quem.includes('@') ? quem.toLowerCase() : quem, senha)
        const anterior = sessionStore.current()
        const mesmoUsuario = anterior != null && anterior.userId === r.userId
        if (anterior && !mesmoUsuario) {
          const pendentes = await contarNaoEnviados()
          if (pendentes > 0) {
            await authEndpoints.logout()
            setError(
              `Este aparelho tem ${contar(pendentes, 'item', 'itens')} de ${anterior.userNome} ` +
                `ainda não ${plural(pendentes, 'enviado', 'enviados')}. ` +
                'Entre com esse usuário para enviar, ou use Sair, na tela inicial, para descartar.',
            )
            return
          }
          await limparDadosLocais()
        }
        sessionStore.save({
          token: r.accessToken,
          expiresAtEpochMs: r.expiresAtEpochMs,
          userId: r.userId,
          userNome: r.nome,
          userEmail: r.email,
          role: r.role,
          empresaId: r.empresaId,
          trocarSenha: r.trocarSenha,
          obraAtualId: mesmoUsuario ? anterior.obraAtualId : null,
        })
        if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
        // logo ao entrar, sem esperar o operador abrir tela: as obras e o catálogo de cada uma e, em seguida, as
        // listas do SIGA de cada obra (o que o app precisa para lançar sem internet)
        void refreshAllCatalogs()
          .catch(() => undefined)
          .then(() => sincronizarPacotes({ motivo: 'entrada' }))
        navigate('/', { replace: true })
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(e.message)
        else if (e instanceof ApiError && e.isOffline) setError('Sem conexão. Verifique sua rede.')
        else setError(e instanceof Error ? e.message : 'Erro inesperado')
      } finally {
        setLoading(false)
      }
    },
    [navigate],
  )

  const logout = useCallback(async () => {
    const pendentes = await contarNaoEnviados()
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    if (pendentes > 0) {
      const ok = window.confirm(
        `${contar(pendentes, 'item (lançamento, ficha ou foto)', 'itens (lançamentos, fichas ou fotos)')} ` +
          `ainda NÃO ${plural(pendentes, 'foi enviado', 'foram enviados')} ao servidor.\n\n` +
          'Sair agora APAGA esses dados deste aparelho.\n\nDeseja sair mesmo assim?',
      )
      if (!ok) return
    } else if (offline) {
      const ok = window.confirm(
        'Você está sem internet. Se sair agora, só conseguirá entrar de novo quando tiver conexão.\n\nDeseja sair mesmo assim?',
      )
      if (!ok) return
    }
    sessionStore.clear()
    await authEndpoints.logout()
    await limparDadosLocais()
    navigate('/login', { replace: true })
  }, [navigate])

  return { session, login, logout, loading, error }
}
