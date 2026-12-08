// Identidade visual da empresa guardada no aparelho (Gerencial › Layout).
//
// Este arquivo existe em dois lugares, com o mesmo conteúdo: web/src/lib/marca/local.ts e
// campo/src/lib/marca/local.ts (o teste do web confere). public/marca-boot.js repete a parte de aplicar, para a
// marca guardada valer já na primeira pintura, inclusive na tela de entrada.
//
// A marca fica guardada até mudar: o sistema e o app perguntam a versão ao abrir com internet e só baixam as
// imagens de novo quando ela muda. Sem marca (ou o god) vale o padrão do sistema.

import { cssDaMarca, tonsDaMarca } from './cores'

export const CHAVE_MARCA = 'infrawork.marca'
export const NOME_PADRAO = 'InfraWork'

/** O que o servidor devolve: marca_atual() e a função marca (?slug=). */
export interface MarcaServidor {
  empresa_id: string | null
  slug: string | null
  marca: null | {
    nome: string
    nome_curto: string
    cor: string
    versao: string
    logo: boolean
    logo_escuro: boolean
    /** a empresa enviou o próprio ícone (sem ele, o ícone sai da logo ou das iniciais) */
    icone: boolean
  }
}

export interface MarcaGuardada {
  v: 1
  empresaId: string | null
  slug: string | null
  marca: null | {
    versao: string
    nome: string
    nomeCurto: string
    cor: string
    css: string
    /** endereço público da pasta da versão no bucket marca */
    pasta: string
    /** ícone quadrado (192 px) para a barra e a tela de entrada: data URL, ou o endereço se não coube */
    icone: string
    /** ícone da aba do navegador (64 px) */
    favicon: string
    logo: string | null
    logoEscuro: string | null
  }
}

const VAZIA: MarcaGuardada = { v: 1, empresaId: null, slug: null, marca: null }

let atual: MarcaGuardada | null = null
const ouvintes = new Set<() => void>()

function lerGuardada(): MarcaGuardada {
  try {
    const bruto = localStorage.getItem(CHAVE_MARCA)
    if (!bruto) return VAZIA
    const m = JSON.parse(bruto) as MarcaGuardada
    return m && m.v === 1 ? m : VAZIA
  } catch {
    return VAZIA
  }
}

/** Marca em uso no aparelho (padrão: `marca` null). */
export function marcaAtual(): MarcaGuardada {
  if (!atual) atual = lerGuardada()
  return atual
}

export function ouvirMarca(fn: () => void): () => void {
  ouvintes.add(fn)
  return () => ouvintes.delete(fn)
}

/** Nome do sistema para quem está neste aparelho: o da empresa ou o padrão. */
export function nomeDoSistema(): string {
  return marcaAtual().marca?.nome ?? NOME_PADRAO
}

export function pastaDaMarca(supabaseUrl: string, empresaId: string, versao: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/marca/${empresaId}/${versao}`
}

function definirLink(seletor: string, valor: string | null): void {
  document.querySelectorAll<HTMLLinkElement>(seletor).forEach((el) => {
    if (!el.hasAttribute('data-padrao'))
      el.setAttribute('data-padrao', el.getAttribute('href') ?? '')
    el.setAttribute('href', valor ?? el.getAttribute('data-padrao') ?? '')
  })
}

/** Aplica a marca ao documento: cores, nome da aba, ícones e (no app de campo) o manifest da empresa. */
export function aplicarMarca(g: MarcaGuardada): void {
  if (typeof document === 'undefined') return
  const m = g.marca
  let estilo = document.getElementById('marca-css')
  if (m) {
    if (!estilo) {
      estilo = document.createElement('style')
      estilo.id = 'marca-css'
      document.head.appendChild(estilo)
    }
    estilo.textContent = m.css
  } else if (estilo) {
    estilo.remove()
  }
  definirLink('link[rel~="icon"]', m ? m.favicon : null)
  definirLink('link[rel="apple-touch-icon"]', m ? `${m.pasta}/icone-180.png` : null)
  definirLink('link[rel="manifest"]', g.slug ? `/e/${g.slug}/manifest.webmanifest` : null)
  const titulo = document.querySelector('meta[name="apple-mobile-web-app-title"]')
  if (titulo) {
    if (!titulo.hasAttribute('data-padrao'))
      titulo.setAttribute('data-padrao', titulo.getAttribute('content') ?? '')
    titulo.setAttribute(
      'content',
      m ? m.nomeCurto : (titulo.getAttribute('data-padrao') ?? NOME_PADRAO),
    )
  }
}

function guardar(g: MarcaGuardada): void {
  atual = g
  try {
    localStorage.setItem(CHAVE_MARCA, JSON.stringify(g))
  } catch {
    // sem espaço para as imagens: guarda os endereços (a marca continua, só precisa de internet para as imagens)
    if (g.marca) {
      const p = g.marca.pasta
      const leve: MarcaGuardada = {
        ...g,
        marca: {
          ...g.marca,
          icone: `${p}/icone-192.png`,
          favicon: `${p}/icone-64.png`,
          logo: g.marca.logo ? `${p}/logo.png` : null,
          logoEscuro: g.marca.logoEscuro ? `${p}/logo-escuro.png` : null,
        },
      }
      atual = leve
      try {
        localStorage.setItem(CHAVE_MARCA, JSON.stringify(leve))
      } catch {
        /* segue só na memória */
      }
    }
  }
  aplicarMarca(atual)
  ouvintes.forEach((fn) => fn())
}

/** Imagem em data URL (sem FileReader: serve também fora do navegador, nos testes). */
export async function comoDataUrl(url: string): Promise<string> {
  const r = await fetch(url, { cache: 'no-cache' })
  if (!r.ok) throw new Error(`Imagem da marca indisponível (${r.status})`)
  const tipo = (r.headers.get('content-type') ?? 'image/png').split(';')[0]
  const bytes = new Uint8Array(await r.arrayBuffer())
  let binario = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:${tipo};base64,${btoa(binario)}`
}

/**
 * Guarda o que o servidor disse. Mesma versão: só confere o link. Versão nova: baixa as imagens e troca tudo de uma
 * vez (se uma imagem falhar, a marca anterior continua até a próxima abertura).
 */
export async function receberMarca(s: MarcaServidor, supabaseUrl: string): Promise<void> {
  const antes = marcaAtual()
  if (!s.marca || !s.empresa_id) {
    if (antes.marca || antes.slug !== s.slug || antes.empresaId !== s.empresa_id) {
      guardar({ v: 1, empresaId: s.empresa_id, slug: s.slug, marca: null })
    }
    return
  }
  const m = s.marca
  if (antes.marca && antes.marca.versao === m.versao && antes.empresaId === s.empresa_id) {
    if (antes.slug !== s.slug) guardar({ ...antes, slug: s.slug })
    else aplicarMarca(antes)
    return
  }
  const tons = tonsDaMarca(m.cor)
  if (!tons) return
  const pasta = pastaDaMarca(supabaseUrl, s.empresa_id, m.versao)
  const [icone, favicon, logo, logoEscuro] = await Promise.all([
    comoDataUrl(`${pasta}/icone-192.png`),
    comoDataUrl(`${pasta}/icone-64.png`),
    m.logo ? comoDataUrl(`${pasta}/logo.png`) : Promise.resolve(null),
    m.logo_escuro ? comoDataUrl(`${pasta}/logo-escuro.png`) : Promise.resolve(null),
  ])
  guardar({
    v: 1,
    empresaId: s.empresa_id,
    slug: s.slug,
    marca: {
      versao: m.versao,
      nome: m.nome,
      nomeCurto: m.nome_curto,
      cor: m.cor,
      css: cssDaMarca(tons),
      pasta,
      icone,
      favicon,
      logo,
      logoEscuro,
    },
  })
}

/** Lê a marca guardada e aplica (chamar uma vez ao abrir; o marca-boot.js já fez o mesmo antes da pintura). */
export function iniciarMarca(): void {
  aplicarMarca(marcaAtual())
}
