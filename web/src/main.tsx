import '@fontsource-variable/archivo/wght.css'
import './styles/globals.css'
import './app/OAuthConsentimento'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Providers } from './app/Providers'
import { bootTabsFromUrl } from './app/url-sync'
import { iniciarMarca } from './lib/marca/local'
import { abrirLinkDaEmpresa } from './lib/marca/useMarca'
// Link da empresa (/e/<slug>) antes de as abas lerem a URL; a marca guardada já foi aplicada pelo marca-boot.js.
abrirLinkDaEmpresa()
iniciarMarca()
// Deep link / F5: abre a aba do módulo apontado pela URL antes do primeiro render.
bootTabsFromUrl()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers />
  </StrictMode>
)
