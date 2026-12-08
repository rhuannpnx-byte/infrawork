// Cor predominante da empresa → tons de acento nos dois temas, com o contraste de leitura conferido.
//
// Este arquivo existe em dois lugares, com o mesmo conteúdo: web/src/lib/marca/cores.ts e
// campo/src/lib/marca/cores.ts (o teste do web confere). Sem imports: só conta.
//
// A cor escolhida dá o matiz e a saturação; a luminosidade é ajustada para o acento ser lido como texto sobre os
// fundos de cada tema (4,5:1) e para o texto sobre o acento (botão cheio) também. Cor clara demais escurece no tema
// claro; cor escura demais clareia no escuro.

export interface Oklch {
  /** luminosidade, 0 a 1 */
  l: number
  /** croma, 0 a ~0,37 */
  c: number
  /** matiz em graus */
  h: number
}

export interface TonsTema {
  accent: Oklch
  hover: Oklch
  sobre: Oklch
  grafico: Oklch
}

export interface TonsMarca {
  claro: TonsTema
  escuro: TonsTema
  /** a cor escolhida precisou mudar de luminosidade em algum tema */
  ajustada: { claro: boolean; escuro: boolean }
}

/** Fundos onde o acento aparece como texto (theme.css): o mais escuro do tema claro e o mais claro do escuro. */
export const FUNDOS = {
  claro: { l: 0.954, c: 0.006, h: 90 },
  painelClaro: { l: 0.993, c: 0.002, h: 90 },
  escuro: { l: 0.255, c: 0.004, h: 90 },
  painelEscuro: { l: 0.22, c: 0.004, h: 90 },
} satisfies Record<string, Oklch>

/** Tinta do texto principal de cada tema (theme.css), para a prévia da página Layout. */
export const TINTAS = {
  claro: { l: 0.21, c: 0.006, h: 280 },
  escuro: { l: 0.935, c: 0.012, h: 90 },
} satisfies Record<string, Oklch>

/** Acento padrão do sistema (theme.css), para quando a empresa não escolheu cor. */
export const ACENTO_PADRAO: Oklch = { l: 0.41, c: 0.165, h: 266 }

const CONTRASTE_MINIMO = 4.5

// ── Conversões (OKLab de Björn Ottosson; sRGB com a curva padrão) ─────────────────────────────────────────────────

function paraLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function deLinear(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

function linearParaOklch(r: number, g: number, b: number): Oklch {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const c = Math.sqrt(A * A + B * B)
  let h = (Math.atan2(B, A) * 180) / Math.PI
  if (h < 0) h += 360
  return { l: L, c, h: c < 1e-4 ? 0 : h }
}

function oklchParaLinear(o: Oklch): [number, number, number] {
  const a = o.c * Math.cos((o.h * Math.PI) / 180)
  const b = o.c * Math.sin((o.h * Math.PI) / 180)
  const l = Math.pow(o.l + 0.3963377774 * a + 0.2158037573 * b, 3)
  const m = Math.pow(o.l - 0.1055613458 * a - 0.0638541728 * b, 3)
  const s = Math.pow(o.l - 0.0894841775 * a - 1.291485548 * b, 3)
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

function noGamut(o: Oklch): boolean {
  return oklchParaLinear(o).every((v) => v >= -1e-4 && v <= 1 + 1e-4)
}

/** Maior croma (até o pedido) que ainda cabe no sRGB com essa luminosidade e esse matiz. */
function cromaQueCabe(l: number, c: number, h: number): number {
  if (noGamut({ l, c, h })) return c
  let baixo = 0
  let alto = c
  for (let i = 0; i < 24; i++) {
    const meio = (baixo + alto) / 2
    if (noGamut({ l, c: meio, h })) baixo = meio
    else alto = meio
  }
  return baixo
}

function tom(l: number, c: number, h: number): Oklch {
  const lc = Math.min(1, Math.max(0, l))
  return { l: lc, c: cromaQueCabe(lc, Math.max(0, c), h), h }
}

/** '#rrggbb' → OKLCH; null se não for uma cor nesse formato. */
export function hexParaOklch(hex: string): Oklch | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!m) return null
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => paraLinear(parseInt(x, 16) / 255))
  return linearParaOklch(r, g, b)
}

/** OKLCH → '#rrggbb' (o que não cabe no sRGB perde croma antes). */
export function oklchParaHex(o: Oklch): string {
  const t = tom(o.l, o.c, o.h)
  return (
    '#' +
    oklchParaLinear(t)
      .map((v) => Math.round(Math.min(1, Math.max(0, deLinear(Math.min(1, Math.max(0, v))))) * 255))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

/** Luminância relativa da WCAG. */
function luminancia(o: Oklch): number {
  const [r, g, b] = oklchParaLinear(o).map((v) => Math.min(1, Math.max(0, v)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razão de contraste da WCAG entre duas cores (1 a 21). */
export function contraste(a: Oklch, b: Oklch): number {
  const la = luminancia(a)
  const lb = luminancia(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function oklchCss(o: Oklch): string {
  const r = (v: number, casas: number): number => Number(v.toFixed(casas))
  return `oklch(${r(o.l * 100, 1)}% ${r(o.c, 3)} ${r(o.h, 1)})`
}

// ── Tons da marca ──────────────────────────────────────────────────────────────────────────────────────────────

function tonsClaro(base: Oklch): { tons: TonsTema; ajustada: boolean } {
  // acento claro: no máximo 62% de luminosidade e escurece até ler sobre o fundo mais escuro do tema claro
  let l = Math.min(base.l, 0.62)
  const c = Math.min(base.c, 0.2)
  let accent = tom(l, c, base.h)
  while (contraste(accent, FUNDOS.claro) < CONTRASTE_MINIMO && l > 0.05) {
    l -= 0.005
    accent = tom(l, c, base.h)
  }
  const sobreClaro = tom(0.985, 0.004, base.h)
  const sobreEscuro = tom(0.2, Math.min(0.05, base.c), base.h)
  const sobre =
    contraste(sobreClaro, accent) >= contraste(sobreEscuro, accent) ? sobreClaro : sobreEscuro
  const hover = tom(accent.l > 0.25 ? accent.l - 0.06 : accent.l + 0.08, c * 0.97, base.h)
  const grafico = tom(Math.min(accent.l + 0.07, 0.7), Math.min(base.c, 0.2), base.h)
  return { tons: { accent, hover, sobre, grafico }, ajustada: Math.abs(accent.l - base.l) > 0.02 }
}

function tonsEscuro(base: Oklch): { tons: TonsTema; ajustada: boolean } {
  // acento escuro: pelo menos 72% de luminosidade, croma contido, e clareia até ler sobre o fundo mais claro
  let l = Math.max(base.l, 0.72)
  const c = Math.min(base.c, 0.13)
  let accent = tom(l, c, base.h)
  while (contraste(accent, FUNDOS.escuro) < CONTRASTE_MINIMO && l < 0.98) {
    l += 0.005
    accent = tom(l, c, base.h)
  }
  let sobre = tom(0.2, Math.min(0.05, base.c), base.h)
  if (contraste(sobre, accent) < CONTRASTE_MINIMO) sobre = tom(0.14, Math.min(0.03, base.c), base.h)
  const hover = tom(Math.min(accent.l + 0.06, 0.95), c * 0.8, base.h)
  return {
    tons: { accent, hover, sobre, grafico: accent },
    ajustada: Math.abs(accent.l - base.l) > 0.02,
  }
}

/** Tons dos dois temas a partir de '#rrggbb'; null se a cor for inválida. */
export function tonsDaMarca(hex: string): TonsMarca | null {
  const base = hexParaOklch(hex)
  if (!base) return null
  const claro = tonsClaro(base)
  const escuro = tonsEscuro(base)
  return {
    claro: claro.tons,
    escuro: escuro.tons,
    ajustada: { claro: claro.ajustada, escuro: escuro.ajustada },
  }
}

/**
 * Folha de estilo que troca o acento nos dois temas. `html:root` ganha de `:root` (theme.css) mesmo entrando
 * antes dela no documento. --chart-1 é do web e --chart-real do app de campo; o tema escuro dos dois já usa o
 * próprio acento nos gráficos.
 */
export function cssDaMarca(t: TonsMarca): string {
  const c = t.claro
  const e = t.escuro
  return (
    `html:root{--accent:${oklchCss(c.accent)};--accent-hover:${oklchCss(c.hover)};` +
    `--on-accent:${oklchCss(c.sobre)};--chart-1:${oklchCss(c.grafico)};--chart-real:${oklchCss(c.grafico)}}` +
    `html:root[data-theme='dark']{--accent:${oklchCss(e.accent)};--accent-hover:${oklchCss(e.hover)};` +
    `--on-accent:${oklchCss(e.sobre)};--chart-1:${oklchCss(e.accent)};--chart-real:${oklchCss(e.accent)}}`
  )
}
