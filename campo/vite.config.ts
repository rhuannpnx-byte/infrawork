import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'

// App de campo do InfraWork Web (cópia do Monito Mobile): PWA que grava direto no Supabase do InfraWork Web.
//
// HTTPS: em localhost o navegador já trata como contexto seguro (câmera, GPS, service worker). Para testar no celular
// pela rede local use CAMPO_HTTPS=1 — com `dev-cert.pem`/`dev-key.pem` do mkcert, se existirem, senão self-signed.
const CERT_PATH = path.resolve(__dirname, 'dev-cert.pem')
const KEY_PATH = path.resolve(__dirname, 'dev-key.pem')
const hasMkcert = fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)
const https = process.env.CAMPO_HTTPS === '1'

export default defineConfig({
  plugins: [
    react(),
    ...(https && !hasMkcert ? [basicSsl()] : []),
    VitePWA({
      // prompt: SW novo espera o operador tocar em "Atualizar" (NovaVersaoBanner)
      registerType: 'prompt',
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'service-worker.ts',
      // registro manual em main.tsx
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      // SW desligado em dev — HMR cobre e o SW só atrapalharia o debug local.
      devOptions: {
        enabled: false,
      },
      // Manifest estático em `public/manifest.webmanifest`.
      manifest: false,
    }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(
      `${JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')).version}` +
        `+${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    ),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // 5174 é o InfraWork Web; o app de campo fica na 5175.
    port: 5175,
    strictPort: true,
    host: true, // acesso de outros aparelhos na rede local
    ...(https && hasMkcert
      ? { https: { cert: fs.readFileSync(CERT_PATH), key: fs.readFileSync(KEY_PATH) } }
      : {}),
    // manifest da empresa (/e/<slug>/manifest.webmanifest): na Vercel é um rewrite do vercel.json para a função marca
    ...(process.env.VITE_SUPABASE_URL
      ? {
          proxy: {
            '^/e/[a-z0-9-]+/manifest\\.webmanifest$': {
              target: process.env.VITE_SUPABASE_URL,
              changeOrigin: true,
              rewrite: (p: string) => `/functions/v1/marca?slug=${p.split('/')[2]}&o=manifest`,
            },
          },
        }
      : {}),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
  },
})
