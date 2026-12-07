import { useId, useState } from 'react'
import { KeyRound, X } from 'lucide-react'
import { useSession } from '@/core/auth/SessionStore'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { Button } from '@/core/ui/Button'
import { showToast } from '@/features/common/toastBus'
import { useFolha } from '@/features/common/useFolha'
import { SenhaForm } from './SenhaForm'

/**
 * "Conta": quem está no aparelho e a troca da própria senha (a mesma do web). Quem entra com o usuário do sistema da
 * empresa (sem "@") não tem senha no InfraWork: a troca é feita lá. Abre pelo nome, no topo da tela inicial.
 */
export function ContaSheet({ onDismiss }: { onDismiss: () => void }) {
  const folhaRef = useFolha(true, onDismiss)
  const tituloId = useId()
  const session = useSession()
  const { online } = useSyncStatus()
  const [trocando, setTrocando] = useState(false)
  const pelaEmpresa = !!session && !session.userEmail.includes('@')

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <div
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <h2 id={tituloId} className="text-lg font-semibold text-on-surface">
              Conta
            </h2>
            <p className="mt-0.5 truncate text-sm text-on-surface">{session?.userNome}</p>
            <p className="truncate text-xs text-on-surface-dim">{session?.userEmail}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 pb-safe">
          {pelaEmpresa ? (
            <p className="text-sm text-on-surface-dim">
              Você entra com o usuário do sistema da empresa. A senha é a de lá: para trocá-la, use
              esse sistema.
            </p>
          ) : trocando ? (
            <SenhaForm
              pedirAtual
              textoBotao="Salvar nova senha"
              onPronto={() => {
                showToast('ok', 'Senha trocada. Use a nova no app e no web.')
                onDismiss()
              }}
            />
          ) : (
            <>
              <p className="text-sm text-on-surface-dim">
                A senha é a mesma do web. Esqueceu? Peça ao responsável pela obra uma senha
                provisória: no próximo acesso você define a sua.
              </p>
              <Button
                type="button"
                size="lg"
                variant="secondary"
                className="w-full"
                disabled={!online}
                onClick={() => setTrocando(true)}
              >
                <KeyRound className="h-5 w-5" aria-hidden />
                Trocar senha
              </Button>
              {!online && (
                <p className="text-xs text-on-surface-dim">
                  Sem internet: a senha só pode ser trocada com conexão.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
