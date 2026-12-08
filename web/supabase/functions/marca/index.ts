// GET /functions/v1/marca?slug=<link da empresa>            → identidade visual da empresa (JSON)
// GET /functions/v1/marca?slug=<link da empresa>&o=manifest → manifest do app de campo com o nome e o ícone dela
//
// Aberta sem sessão (verify_jwt = false): a tela de entrada e o ícone do celular precisam da marca antes do login.
// Devolve só o que a própria tela de entrada já mostra (nome, cor, imagens); empresa inativa ou link inexistente
// recebe 404 no JSON e o manifest padrão. O app de campo chega ao manifest por /e/<slug>/manifest.webmanifest
// (rewrite do vercel.json), então o navegador o vê no mesmo domínio do app.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsHeaders, handlePreflight, json } from '../_shared/cors.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false }
})

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const FUNDO = '#f8f7f4'
const DESCRICAO = 'Lançamentos de campo: produção, viagens e fotos, mesmo sem sinal'

interface Marca {
  nome: string
  nome_curto: string
  cor: string
  versao: string
  logo: boolean
  logo_escuro: boolean
}

function manifest(slug: string | null, empresaId: string | null, m: Marca | null): Response {
  const pasta = m && empresaId ? `${SUPABASE_URL}/storage/v1/object/public/marca/${empresaId}/${m.versao}` : null
  const icones = pasta
    ? [
        { src: `${pasta}/icone-64.png`, sizes: '64x64', type: 'image/png', purpose: 'any' },
        { src: `${pasta}/icone-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${pasta}/icone-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: `${pasta}/icone-mascara-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    : [
        { src: '/pwa-64x64.png', sizes: '64x64', type: 'image/png', purpose: 'any' },
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
  const corpo = {
    // o mesmo id do manifest padrão: quem já instalou o app recebe o nome e o ícone novos no mesmo atalho
    id: '/',
    name: m?.nome ?? 'InfraWork',
    short_name: m?.nome_curto ?? 'InfraWork',
    description: m ? DESCRICAO : 'Lançamentos de campo do InfraWork Web: produção, viagens e fotos, mesmo sem sinal',
    start_url: slug ? `/e/${slug}` : '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'portrait',
    lang: 'pt-BR',
    dir: 'ltr',
    background_color: FUNDO,
    theme_color: FUNDO,
    categories: ['business', 'productivity', 'utilities'],
    icons: icones
  }
  return new Response(JSON.stringify(corpo), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=300'
    }
  })
}

Deno.serve(async (req) => {
  const pre = handlePreflight(req)
  if (pre) return pre
  if (req.method !== 'GET') return json({ error: 'Use GET' }, 405)

  const url = new URL(req.url)
  const slug = (url.searchParams.get('slug') ?? '').trim().toLowerCase()
  const comoManifest = url.searchParams.get('o') === 'manifest'
  if (!SLUG.test(slug) || slug.length > 40) {
    return comoManifest ? manifest(null, null, null) : json({ error: 'Link de empresa inválido' }, 400)
  }

  const { data: empresa, error } = await admin
    .from('empresas')
    .select('id, slug, ativo')
    .eq('slug', slug)
    .maybeSingle()
  if (error) return comoManifest ? manifest(null, null, null) : json({ error: 'Falha ao ler a empresa' }, 500)
  if (!empresa || empresa.ativo === false) {
    return comoManifest ? manifest(null, null, null) : json({ error: 'Empresa não encontrada' }, 404)
  }

  const { data: marca } = await admin
    .from('empresa_marca')
    .select('nome, nome_curto, cor, versao, logo, logo_escuro')
    .eq('empresa_id', empresa.id)
    .maybeSingle()

  if (comoManifest) return manifest(empresa.slug, empresa.id, (marca as Marca | null) ?? null)

  return new Response(
    JSON.stringify({
      empresa_id: empresa.id,
      slug: empresa.slug,
      marca: marca ?? null
    }),
    {
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60'
      }
    }
  )
})
