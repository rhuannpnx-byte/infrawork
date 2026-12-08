// Imagens da identidade visual (Gerencial › Layout), feitas no navegador a partir do que o administrador enviou:
// a logo vira PNG de tamanho contido e o ícone sai nos tamanhos do celular (Android e iPhone) e da aba.
//
// Sem ícone enviado, ele sai da logo; sem logo, das iniciais do nome sobre a cor da empresa. Fundo do ícone: papel
// claro (o iPhone pinta de preto o que for transparente).
import { FUNDOS, oklchParaHex, tonsDaMarca } from '@/lib/marca/cores'

export const TIPOS_ACEITOS = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
export const TAMANHO_MAXIMO = 5 * 1024 * 1024

/** Arquivos de cada versão, na pasta <empresa_id>/<versao>/ do bucket marca. */
export const ARQUIVOS = {
  logo: 'logo.png',
  logoEscuro: 'logo-escuro.png',
  icone: 'icone.png',
  icone512: 'icone-512.png',
  icone192: 'icone-192.png',
  iconeMascara: 'icone-mascara-512.png',
  icone180: 'icone-180.png',
  icone64: 'icone-64.png'
} as const

export function conferirArquivo(f: File): string | null {
  if (!TIPOS_ACEITOS.includes(f.type)) return 'Use uma imagem PNG, JPG, WebP ou SVG.'
  if (f.size > TAMANHO_MAXIMO) return 'A imagem passa de 5 MB. Use uma menor.'
  return null
}

export async function carregarImagem(fonte: Blob | string): Promise<HTMLImageElement> {
  const url = typeof fonte === 'string' ? fonte : URL.createObjectURL(fonte)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.crossOrigin = 'anonymous'
    img.src = url
    await img.decode()
    return img
  } finally {
    if (typeof fonte !== 'string') setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

function tela(l: number, a: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = l
  c.height = a
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('O navegador não deixou desenhar a imagem.')
  ctx.imageSmoothingQuality = 'high'
  return [c, ctx]
}

function paraPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, falha) =>
    c.toBlob((b) => (b ? ok(b) : falha(new Error('Falha ao gerar a imagem.'))), 'image/png')
  )
}

function dimensoes(img: HTMLImageElement): [number, number] {
  return [img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1]
}

/**
 * Logo: cabe em 800 × 270 px, mantém a transparência. Imagem comum só diminui; desenho vetorial (SVG) é desenhado
 * no maior tamanho que cabe, porque o tamanho que o navegador informa para ele é pequeno (300 px de largura) e a
 * logo sairia borrada.
 */
export async function prepararLogo(img: HTMLImageElement, vetorial = false): Promise<Blob> {
  const [w, h] = dimensoes(img)
  const escala = Math.min(vetorial ? Infinity : 1, 800 / w, 270 / h)
  const [c, ctx] = tela(Math.max(1, Math.round(w * escala)), Math.max(1, Math.round(h * escala)))
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return paraPng(c)
}

/** Ícone enviado: quadrado de 512 px, a imagem contida e centrada, transparência mantida. */
export async function prepararIcone(img: HTMLImageElement): Promise<Blob> {
  const [c, ctx] = tela(512, 512)
  desenharContido(ctx, img, 512, 0)
  return paraPng(c)
}

function desenharContido(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  lado: number,
  margem: number
): void {
  const [w, h] = dimensoes(img)
  const util = lado - 2 * margem
  const escala = Math.min(util / w, util / h)
  const dw = w * escala
  const dh = h * escala
  ctx.drawImage(img, (lado - dw) / 2, (lado - dh) / 2, dw, dh)
}

function iniciais(nome: string): string {
  const palavras = nome
    .trim()
    .split(/\s+/)
    .filter((p) => /[\p{L}\p{N}]/u.test(p))
  if (palavras.length === 0) return '?'
  if (palavras.length === 1) return palavras[0].slice(0, 2).toUpperCase()
  return (palavras[0][0] + palavras[1][0]).toUpperCase()
}

/**
 * Desenha o ícone num quadrado. `fonte` é o ícone enviado ou a logo; null = iniciais. `seguro` é a fração do lado
 * onde o desenho cabe (o ícone "maskable" do Android recorta as bordas: 0,6).
 */
function desenharIcone(
  lado: number,
  fonte: HTMLImageElement | null,
  cor: string,
  nome: string,
  seguro: number
): HTMLCanvasElement {
  const [c, ctx] = tela(lado, lado)
  const tons = tonsDaMarca(cor)
  if (fonte) {
    ctx.fillStyle = oklchParaHex(FUNDOS.painelClaro)
    ctx.fillRect(0, 0, lado, lado)
    desenharContido(ctx, fonte, lado, (lado * (1 - seguro)) / 2)
  } else {
    ctx.fillStyle = tons ? oklchParaHex(tons.claro.accent) : cor
    ctx.fillRect(0, 0, lado, lado)
    const texto = iniciais(nome)
    ctx.fillStyle = tons ? oklchParaHex(tons.claro.sobre) : oklchParaHex(FUNDOS.painelClaro)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tamanho = (lado * seguro * (texto.length > 1 ? 0.62 : 0.8)) | 0
    ctx.font = `700 ${tamanho}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
    ctx.fillText(texto, lado / 2, lado / 2 + tamanho * 0.04)
  }
  return c
}

export interface IconesGerados {
  icone512: Blob
  icone192: Blob
  iconeMascara: Blob
  icone180: Blob
  icone64: Blob
}

export async function gerarIcones(
  fonte: HTMLImageElement | null,
  cor: string,
  nome: string
): Promise<IconesGerados> {
  const [icone512, icone192, iconeMascara, icone180, icone64] = await Promise.all([
    paraPng(desenharIcone(512, fonte, cor, nome, 0.84)),
    paraPng(desenharIcone(192, fonte, cor, nome, 0.84)),
    paraPng(desenharIcone(512, fonte, cor, nome, 0.6)),
    paraPng(desenharIcone(180, fonte, cor, nome, 0.84)),
    paraPng(desenharIcone(64, fonte, cor, nome, 0.9))
  ])
  return { icone512, icone192, iconeMascara, icone180, icone64 }
}

/** Prévia do ícone (data URL de 192 px) para a página, sem enviar nada. */
export function previaDoIcone(fonte: HTMLImageElement | null, cor: string, nome: string): string {
  return desenharIcone(192, fonte, cor, nome, 0.84).toDataURL('image/png')
}

/** Versão nova das imagens: pasta nova no bucket, então o aparelho nunca mostra imagem velha com nome novo. */
export function novaVersao(): string {
  const aleatorio = Math.floor(Math.random() * 36 ** 6)
    .toString(36)
    .padStart(6, '0')
  return `${Date.now().toString(36)}${aleatorio}`
}
