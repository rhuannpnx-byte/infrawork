import { useEffect, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { useShortcuts } from '@/hooks/useShortcuts'
import { queryClient } from '@/lib/query-client'
import { AuthGate } from './AuthGate'
import { AppShell } from '@/components/layout/AppShell'
import { TabViewport } from './TabViewport'
import { Modals } from '@/components/modals/Modals'
import { installUrlSync } from './url-sync'
import { instalarAvisoAoFecharJanela } from '@/stores/alteracoes-nao-salvas'
import { useThemeStore } from '@/stores/theme-store'
import { AVISO_MS, ajustarTemposDosAvisos } from '@/lib/avisos'

ajustarTemposDosAvisos()

function ShortcutsBoot(): null {
  useShortcuts()
  return null
}

/** Espelha a aba ativa na URL do browser (só depois do login). */
function UrlSyncBoot(): null {
  useEffect(() => installUrlSync(), [])
  // fechar ou recarregar a janela com alteração não salva: o navegador pergunta
  useEffect(() => instalarAvisoAoFecharJanela(), [])
  return null
}

export function Providers(): ReactNode {
  const tema = useThemeStore((s) => s.tema)
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate>
        <ShortcutsBoot />
        <UrlSyncBoot />
        <AppShell>
          <TabViewport />
        </AppShell>
        <Modals />
      </AuthGate>
      {/* aviso curto, no máximo dois na tela e sem um cobrir o outro; erro fica mais tempo (lib/avisos) */}
      <Toaster
        position="bottom-right"
        theme={tema}
        duration={AVISO_MS}
        visibleToasts={2}
        expand
        gap={8}
        closeButton
        toastOptions={{
          style: {
            background: 'var(--bg-elevated)',
            color: 'var(--text)',
            border: '1px solid var(--border-strong)',
            fontSize: '13px',
            fontFamily: '"Archivo Variable", Archivo, system-ui'
          }
        }}
      />
    </QueryClientProvider>
  )
}
