import { sessionStore, useSession } from '@/core/auth/SessionStore'
import { Button } from '@/core/ui/Button'
import { useAuth } from '@/features/auth/useAuth'
import { SenhaForm } from '@/features/auth/SenhaForm'
import { showToast } from '@/features/common/toastBus'

/**
 * Senha provisória: quem criou o usuário, ou redefiniu a senha dele, passou uma senha que não é só dele. Antes de
 * qualquer tela, o app pede a senha nova (vale também no web). Precisa de internet: o servidor confere e grava.
 */
export function DefinirSenhaRoute() {
  const session = useSession()
  const { logout } = useAuth()

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="flex flex-col items-center px-6 pb-6 pt-10 pt-safe-plus-3">
        <img src="/icon-288.webp" alt="" decoding="async" className="h-20 w-20" />
        <h1 className="mt-2 text-xl font-semibold text-on-surface">Defina sua senha</h1>
        <p className="mt-1 max-w-sm text-center text-sm text-on-surface-dim">
          A senha que você recebeu é provisória. Escolha uma só sua para continuar
          {session?.userEmail ? ` (conta ${session.userEmail})` : ''}.
        </p>
      </header>
      <section className="flex flex-1 items-start justify-center px-4">
        <div className="w-full max-w-sm space-y-3">
          <div className="rounded-md border border-border bg-bg-panel p-5">
            <SenhaForm
              pedirAtual={false}
              textoBotao="Salvar e continuar"
              onPronto={() => {
                sessionStore.patch({ trocarSenha: false })
                showToast('ok', 'Senha definida. Use-a no app e no web.')
              }}
            />
          </div>
          <Button
            type="button"
            size="lg"
            variant="ghost"
            className="w-full"
            onClick={() => void logout()}
          >
            Sair
          </Button>
        </div>
      </section>
      <div className="pb-6 pb-safe" />
    </main>
  )
}
