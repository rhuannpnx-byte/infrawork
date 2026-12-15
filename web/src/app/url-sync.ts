import { moduleKeyForLocation, useTabsStore } from '@/stores/tabs-store'
import { navigateActiveTab } from './navigateActiveTab'
import { alteracoesDaAba, podeDescartarAba } from '@/stores/alteracoes-nao-salvas'

/**
 * Espelha a aba ativa (routers em memória, um por aba) na URL do browser:
 *
 *  - `bootTabsFromUrl()` — no boot, se a URL aponta para uma rota conhecida,
 *    abre/foca a aba desse módulo nela (deep link / F5).
 *  - `installUrlSync()` — assina a tabs-store: toda mudança de aba ativa ou de
 *    localização dentro dela vira `history.pushState`; `popstate` (Back/Forward)
 *    navega a aba correspondente.
 *
 * Parâmetros de query reservados (ex.: `?empresa=slug`) são preservados pelo
 * resolvedor de marca antes deste módulo rodar.
 */

function currentUrlLocation(): string {
  return window.location.pathname + window.location.search
}

function activeLocation(): string | null {
  const s = useTabsStore.getState()
  return s.tabs.find((t) => t.id === s.activeTabId)?.location ?? null
}

export function bootTabsFromUrl(): void {
  const loc = currentUrlLocation()
  const pathname = window.location.pathname
  if (pathname === '/' || pathname === '') return
  const moduleKey = moduleKeyForLocation(pathname)
  if (!moduleKey) return
  useTabsStore.getState().openModule(moduleKey, loc)
}

export function installUrlSync(): () => void {
  let suppress = false

  const pushIfChanged = (): void => {
    if (suppress) return
    const loc = activeLocation()
    if (!loc) return
    if (loc === currentUrlLocation()) return
    window.history.pushState({ infrawork: true }, '', loc)
  }

  // Primeira sincronização (sem empilhar entrada nova).
  const first = activeLocation()
  if (first && first !== currentUrlLocation()) {
    window.history.replaceState({ infrawork: true }, '', first)
  }

  const unsubscribe = useTabsStore.subscribe(pushIfChanged)

  const navegarPelaUrl = (): void => {
    suppress = true
    try {
      navigateActiveTab(currentUrlLocation())
    } finally {
      // libera no próximo tick: a navegação do router dispara `setTabLocation`
      // de forma assíncrona.
      setTimeout(() => {
        suppress = false
      }, 0)
    }
  }
  // Voltar/Avançar que fica na mesma aba e sai de uma página com alteração não salva pergunta antes; se a pessoa
  // continuar editando, a URL volta para a página atual. Ir para outra aba não perde nada (ela fica montada).
  const onPop = (): void => {
    const s = useTabsStore.getState()
    const ativa = s.tabs.find((t) => t.id === s.activeTabId)
    const destino = currentUrlLocation()
    const mesmaAba = !!ativa && moduleKeyForLocation(window.location.pathname) === ativa.moduleKey
    const mesmaPagina = !!ativa && ativa.location.split('?')[0] === window.location.pathname
    if (!ativa || !mesmaAba || mesmaPagina || alteracoesDaAba(ativa.id).length === 0) {
      navegarPelaUrl()
      return
    }
    const voltarPara = ativa.location
    window.history.pushState({ infrawork: true }, '', voltarPara)
    void podeDescartarAba(ativa.id).then((ok) => {
      if (!ok) return
      window.history.replaceState({ infrawork: true }, '', destino)
      navegarPelaUrl()
    })
  }
  window.addEventListener('popstate', onPop)

  return () => {
    unsubscribe()
    window.removeEventListener('popstate', onPop)
  }
}
