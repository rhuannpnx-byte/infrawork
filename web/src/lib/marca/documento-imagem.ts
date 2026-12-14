/**
 * Conta pura das imagens da marca nos documentos: a data URL em bytes (planilha do Excel) e o tamanho da imagem lido
 * do cabeçalho do arquivo (PNG ou JPEG), para a logo entrar sem deformar.
 */

export interface ImagemEmBytes {
  bytes: ArrayBuffer
  extensao: 'png' | 'jpeg'
  largura: number
  altura: number
}

/** Os bytes de uma data URL base64 (null se não for uma). */
export function bytesDaDataUrl(dataUrl: string | null | undefined): Uint8Array | null {
  const m = /^data:[^;,]*;base64,(.*)$/.exec(dataUrl ?? '')
  if (!m) return null
  const bin = atob(m[1]!)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

/** Largura e altura pelo cabeçalho do PNG (IHDR) ou do JPEG (marcador SOF). */
export function tamanhoDaImagem(
  b: Uint8Array
): { extensao: 'png' | 'jpeg'; largura: number; altura: number } | null {
  const u32 = (i: number): number =>
    ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
  const u16 = (i: number): number => (b[i]! << 8) | b[i + 1]!
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { extensao: 'png', largura: u32(16), altura: u32(20) }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null
      const marca = b[i + 1]!
      // SOF0 a SOF15, menos DHT (C4), JPG (C8) e DAC (CC)
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc)
        return { extensao: 'jpeg', largura: u16(i + 7), altura: u16(i + 5) }
      i += 2 + u16(i + 2)
    }
  }
  return null
}

export function imagemEmBytes(dataUrl: string | null | undefined): ImagemEmBytes | null {
  const b = bytesDaDataUrl(dataUrl)
  const t = b ? tamanhoDaImagem(b) : null
  if (!b || !t || !t.largura || !t.altura) return null
  return { bytes: b.slice().buffer, ...t }
}

/** '#0f766e' → 'FF0F766E' (cor do Excel). */
export function argbDaCor(hex: string): string {
  return `FF${hex.replace('#', '').toUpperCase()}`
}

/** A caixa em que a imagem cabe sem deformar (largura e altura máximas, em pixels). */
export function caberNaCaixa(
  largura: number,
  altura: number,
  maxLargura: number,
  maxAltura: number
): { largura: number; altura: number } {
  const k = Math.min(maxLargura / largura, maxAltura / altura)
  return { largura: Math.round(largura * k), altura: Math.round(altura * k) }
}
