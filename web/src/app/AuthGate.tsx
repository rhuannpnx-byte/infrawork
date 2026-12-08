import { useEffect, type ReactNode } from 'react'
import { useAuthStore } from '@/stores/auth-store'
import { LoginPage, RedefinirSenhaPage } from './routes/LoginPage'
import { OAuthConsentimento, PEDIDO_OAUTH } from './OAuthConsentimento'
import { CurvasDeNivel } from '@/components/layout/CurvasDeNivel'
import { Carregando } from '@/components/ui/estado'
import { URL_APP_CAMPO } from '@/config/app-campo'
import { useMarca } from '@/lib/marca/useMarca'
import { linkDoAppDeCampo } from '@/features/gerencial/layout/hooks'

export function AuthGate({ children }: { children: ReactNode }): ReactNode {
  const status = useAuthStore((s) => s.status)
  const bootstrap = useAuthStore((s) => s.bootstrap)
  const recuperacaoSenha = useAuthStore((s) => s.recuperacaoSenha)
  const senhaProvisoria = useAuthStore((s) => !!s.profile?.trocar_senha)
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const signOut = useAuthStore((s) => s.signOut)
  const marca = useMarca()
  const comMarca = !!marca.marca

  useEffect(() => {
    if (status === 'idle') void bootstrap()
  }, [status, bootstrap])

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="relative isolate flex h-screen items-center justify-center overflow-hidden bg-bg">
        <CurvasDeNivel className="-z-10" semente={7} />
        <Carregando texto={comMarca ? 'Abrindo…' : 'Abrindo o InfraWork…'} className="py-0" />
      </div>
    )
  }

  if (status === 'guest') {
    return <LoginPage />
  }

  // link de recuperação, ou senha provisória (dada por quem criou ou redefiniu): a pessoa define a dela antes de tudo
  if (recuperacaoSenha || senhaProvisoria) {
    return <RedefinirSenhaPage />
  }

  if (PEDIDO_OAUTH) {
    return <OAuthConsentimento pedido={PEDIDO_OAUTH} />
  }

  // apontador: só o app de campo
  if (role === 'apontador') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-bg px-6 text-center">
        <h1 className="text-xl font-semibold text-text">Use o app de campo</h1>
        <p className="max-w-sm text-sm text-text-muted">
          Seu acesso é de apontador: produção, viagens e fotos são lançadas pelo aplicativo de
          campo.
        </p>
        <a
          href={marca.slug ? linkDoAppDeCampo(marca.slug) : URL_APP_CAMPO}
          className="inline-flex h-9 items-center rounded border border-accent bg-accent px-3.5 text-sm font-semibold text-[color:var(--on-accent)] hover:bg-accent-hover"
        >
          Abrir o app de campo
        </a>
        <button
          type="button"
          onClick={() => void signOut()}
          className="text-sm text-text-muted underline hover:text-text"
        >
          Sair
        </button>
      </div>
    )
  }

  return <>{children}</>
}
