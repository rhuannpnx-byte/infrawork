import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACENTO_PADRAO,
  FUNDOS,
  TINTAS,
  contraste,
  cssDaMarca,
  hexParaOklch,
  oklchParaHex,
  tonsDaMarca,
  type Oklch
} from './cores'
import type { MarcaServidor } from './local'

function ler(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
}

// Cores escolhidas de propósito difíceis: amarelo e branco (claros demais para texto no tema claro), preto e azul
// marinho (escuros demais no escuro), cinza sem croma, vermelho e verde saturados, laranja de marca.
const CASOS = [
  '#ffd400',
  '#ffffff',
  '#000000',
  '#0b1f4d',
  '#808080',
  '#e30613',
  '#00a651',
  '#f39200',
  '#2f4fb3'
]

describe('cores da marca', () => {
  it('hexadecimal ida e volta', () => {
    for (const hex of CASOS) {
      const o = hexParaOklch(hex)
      expect(o).not.toBeNull()
      expect(oklchParaHex(o!)).toBe(hex)
    }
    expect(hexParaOklch('azul')).toBeNull()
    expect(tonsDaMarca('#12')).toBeNull()
  })

  it('o acento lê como texto sobre os fundos dos dois temas, e o texto sobre o acento também (4,5:1)', () => {
    for (const hex of CASOS) {
      const t = tonsDaMarca(hex)!
      for (const fundo of [FUNDOS.claro, FUNDOS.painelClaro]) {
        expect(contraste(t.claro.accent, fundo), `${hex} claro`).toBeGreaterThanOrEqual(4.5)
      }
      for (const fundo of [FUNDOS.escuro, FUNDOS.painelEscuro]) {
        expect(contraste(t.escuro.accent, fundo), `${hex} escuro`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contraste(t.claro.sobre, t.claro.accent), `${hex} botão claro`).toBeGreaterThanOrEqual(
        4.5
      )
      expect(
        contraste(t.escuro.sobre, t.escuro.accent),
        `${hex} botão escuro`
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('a cor do sistema passa sem ajuste no tema claro e o matiz da escolha se mantém', () => {
    const padrao = tonsDaMarca(oklchParaHex(ACENTO_PADRAO))!
    expect(padrao.ajustada.claro).toBe(false)
    expect(Math.abs(padrao.claro.accent.l - ACENTO_PADRAO.l)).toBeLessThan(0.01)
    const laranja = tonsDaMarca('#f39200')!
    expect(laranja.ajustada.claro).toBe(true)
    expect(Math.abs(laranja.claro.accent.h - hexParaOklch('#f39200')!.h)).toBeLessThan(1)
  })

  it('a folha de estilo ganha do theme.css (html:root) e troca os dois temas', () => {
    const css = cssDaMarca(tonsDaMarca('#e30613')!)
    expect(css).toMatch(/^html:root\{--accent:oklch\(/)
    expect(css).toContain("html:root[data-theme='dark']{--accent:oklch(")
    for (const v of ['--accent-hover', '--on-accent', '--chart-1', '--chart-real']) {
      expect(css.split(v).length - 1).toBe(2)
    }
  })

  it('os fundos e as tintas de referência são os do theme.css (web e app de campo)', () => {
    const oklch = (css: string, bloco: 'claro' | 'escuro', nome: string): Oklch => {
      const [claro, escuro] = css.split(":root[data-theme='dark']")
      const m = new RegExp(`--${nome}:\\s*oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`).exec(
        bloco === 'claro' ? claro : escuro
      )
      if (!m) throw new Error(`--${nome} sem oklch no tema ${bloco}`)
      return { l: Number((Number(m[1]) / 100).toFixed(4)), c: Number(m[2]), h: Number(m[3]) }
    }
    const web = ler('../../styles/theme.css')
    expect(FUNDOS.claro).toEqual(oklch(web, 'claro', 'bg-tabs'))
    expect(FUNDOS.painelClaro).toEqual(oklch(web, 'claro', 'bg-panel'))
    expect(FUNDOS.escuro).toEqual(oklch(web, 'escuro', 'bg-elevated'))
    expect(FUNDOS.painelEscuro).toEqual(oklch(web, 'escuro', 'bg-panel'))
    expect(TINTAS.claro).toEqual(oklch(web, 'claro', 'text'))
    expect(TINTAS.escuro).toEqual(oklch(web, 'escuro', 'text'))
    expect(ACENTO_PADRAO).toEqual(oklch(web, 'claro', 'accent'))
    const campo = ler('../../../../campo/src/styles/theme.css')
    expect(FUNDOS.painelEscuro).toEqual(oklch(campo, 'escuro', 'bg-panel'))
    expect(ACENTO_PADRAO).toEqual(oklch(campo, 'claro', 'accent'))
  })

  it('o web e o app de campo têm cópias idênticas (regras, cache e o script de antes da pintura)', () => {
    for (const rel of ['cores.ts', 'local.ts']) {
      expect(ler(`../../../../campo/src/lib/marca/${rel}`), rel).toBe(ler(`./${rel}`))
    }
    expect(ler('../../../../campo/public/marca-boot.js')).toBe(ler('../../../public/marca-boot.js'))
  })
})

// ── Cache no aparelho ────────────────────────────────────────────────────────────────────────────────────────────

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

describe('marca guardada no aparelho', () => {
  let guardado: Map<string, string>
  let chamadas: string[]

  beforeEach(() => {
    vi.resetModules()
    guardado = new Map()
    chamadas = []
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
      removeItem: (k: string) => void guardado.delete(k)
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        chamadas.push(url)
        return new Response(PNG, { headers: { 'content-type': 'image/png' } })
      })
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const servidor = (
    versao: string,
    extra: Partial<{ logo: boolean; logo_escuro: boolean }> = {}
  ): MarcaServidor => ({
    empresa_id: 'e1',
    slug: 'construtora-x',
    marca: {
      nome: 'Construtora X',
      nome_curto: 'X',
      cor: '#e30613',
      versao,
      logo: true,
      logo_escuro: false,
      icone: false,
      ...extra
    }
  })

  it('versão nova baixa as imagens e guarda tudo; a mesma versão não baixa de novo', async () => {
    const local = await import('./local')
    expect(local.nomeDoSistema()).toBe('InfraWork')
    await local.receberMarca(servidor('abc123'), 'https://exemplo.supabase.co')
    const g = JSON.parse(guardado.get(local.CHAVE_MARCA)!)
    expect(g.slug).toBe('construtora-x')
    expect(g.marca.nome).toBe('Construtora X')
    expect(g.marca.icone).toMatch(/^data:image\/png;base64,/)
    expect(g.marca.logo).toMatch(/^data:image\/png;base64,/)
    expect(g.marca.logoEscuro).toBeNull()
    expect(g.marca.pasta).toBe(
      'https://exemplo.supabase.co/storage/v1/object/public/marca/e1/abc123'
    )
    expect(g.marca.css).toContain('html:root{--accent:')
    expect(chamadas).toHaveLength(3)
    expect(local.nomeDoSistema()).toBe('Construtora X')

    await local.receberMarca(servidor('abc123'), 'https://exemplo.supabase.co')
    expect(chamadas).toHaveLength(3)

    await local.receberMarca(servidor('def456', { logo: false }), 'https://exemplo.supabase.co')
    expect(chamadas).toHaveLength(5)
    expect(JSON.parse(guardado.get(local.CHAVE_MARCA)!).marca.logo).toBeNull()
  })

  it('empresa sem marca (ou o god) volta ao padrão e guarda o link', async () => {
    const local = await import('./local')
    await local.receberMarca(servidor('abc123'), 'https://exemplo.supabase.co')
    await local.receberMarca(
      { empresa_id: 'e1', slug: 'construtora-x', marca: null },
      'https://exemplo.supabase.co'
    )
    expect(JSON.parse(guardado.get(local.CHAVE_MARCA)!)).toEqual({
      v: 1,
      empresaId: 'e1',
      slug: 'construtora-x',
      marca: null
    })
    expect(local.nomeDoSistema()).toBe('InfraWork')
  })

  it('imagem que falha mantém a marca anterior', async () => {
    const local = await import('./local')
    await local.receberMarca(servidor('abc123'), 'https://exemplo.supabase.co')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('não', { status: 404 }))
    )
    await expect(
      local.receberMarca(servidor('zzz999'), 'https://exemplo.supabase.co')
    ).rejects.toThrow()
    expect(JSON.parse(guardado.get(local.CHAVE_MARCA)!).marca.versao).toBe('abc123')
  })
  it('planilhas e PDFs levam o ícone da empresa; sem rede, a cópia guardada; sem marca, o padrão', async () => {
    const local = await import('./local')
    const docs = await import('./documentos')
    expect(await docs.iconeDosDocumentos()).toMatch(/^data:image\/png;base64,/)
    expect(chamadas.at(-1)).not.toContain('/marca/')

    await local.receberMarca(servidor('abc123'), 'https://exemplo.supabase.co')
    chamadas = []
    expect(await docs.iconeDosDocumentos()).toMatch(/^data:image\/png;base64,/)
    expect(chamadas).toEqual([
      'https://exemplo.supabase.co/storage/v1/object/public/marca/e1/abc123/icone-512.png'
    ])
    expect(new Uint8Array((await docs.iconeDosDocumentosEmBytes())!)).toEqual(PNG)

    await local.receberMarca(servidor('def456'), 'https://exemplo.supabase.co')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('sem rede')
      })
    )
    expect(await docs.iconeDosDocumentos()).toBe(local.marcaAtual().marca!.icone)
  })
})
