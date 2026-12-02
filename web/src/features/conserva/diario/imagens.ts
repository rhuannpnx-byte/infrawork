/**
 * As fotos do diário no navegador: o endereço assinado de cada arquivo (pela regra do bucket, que já deixa quem vê o
 * acompanhamento da obra ler a pasta dela) e a versão reduzida para o PDF.
 *
 * O endereço é pedido com a transformação de imagem (miniatura para a grade; até 1.400 px para o PDF): onde o
 * armazenamento redimensiona, a foto já vem pequena; onde não redimensiona (o stack local), vem o arquivo inteiro e a
 * redução acontece aqui, no canvas, antes de entrar no PDF.
 */
import { supabase } from '@/lib/supabase/client'
import { BUCKET_FOTOS, emParalelo } from '@/features/conserva/demandas/fotos'

export interface ArquivoFoto {
  storage_bucket: string | null
  storage_key: string | null
}

type Variante = 'miniatura' | 'grande' | 'impressao'

const TRANSFORMACAO: Record<
  Variante,
  { width: number; height: number; resize: 'cover' | 'contain'; quality: number }
> = {
  miniatura: { width: 360, height: 270, resize: 'cover', quality: 70 },
  grande: { width: 1600, height: 1600, resize: 'contain', quality: 85 },
  impressao: { width: 1400, height: 1400, resize: 'contain', quality: 80 }
}

const TTL = 3600
const cache = new Map<string, { url: string; expira: number }>()

/** O endereço assinado (1 h) de uma foto, na variante pedida; null se o arquivo não pôde ser assinado. */
export async function urlAssinada(f: ArquivoFoto, variante: Variante): Promise<string | null> {
  if (!f.storage_key) return null
  const bucket = f.storage_bucket || BUCKET_FOTOS
  const chave = `${variante}:${bucket}:${f.storage_key}`
  const agora = Date.now()
  const c = cache.get(chave)
  if (c && c.expira > agora) return c.url
  let r = await supabase.storage
    .from(bucket)
    .createSignedUrl(f.storage_key, TTL, { transform: TRANSFORMACAO[variante] })
  // sem a transformação de imagem no armazenamento: o arquivo inteiro (a redução fica com o navegador)
  if (r.error || !r.data?.signedUrl)
    r = await supabase.storage.from(bucket).createSignedUrl(f.storage_key, TTL)
  if (r.error || !r.data?.signedUrl) return null
  cache.set(chave, { url: r.data.signedUrl, expira: agora + (TTL - 300) * 1000 })
  return r.data.signedUrl
}

/** Os endereços de várias fotos (por storage_key), oito de cada vez. */
export async function urlsAssinadas(
  fotos: readonly ArquivoFoto[],
  variante: Variante
): Promise<Record<string, string>> {
  const unicas = [
    ...new Map(fotos.filter((f) => f.storage_key).map((f) => [f.storage_key!, f])).values()
  ]
  const urls = await emParalelo(unicas, 8, (f) => urlAssinada(f, variante))
  const out: Record<string, string> = {}
  unicas.forEach((f, i) => {
    if (urls[i]) out[f.storage_key!] = urls[i]!
  })
  return out
}

/** O tamanho final (lado maior até `maxLado`), mantendo a proporção. */
export function tamanhoReduzido(
  largura: number,
  altura: number,
  maxLado: number
): { largura: number; altura: number } {
  const k = Math.min(1, maxLado / Math.max(largura, altura, 1))
  return {
    largura: Math.max(1, Math.round(largura * k)),
    altura: Math.max(1, Math.round(altura * k))
  }
}

async function bytesDaFoto(f: ArquivoFoto): Promise<Blob | null> {
  const url = await urlAssinada(f, 'impressao')
  if (url) {
    try {
      const r = await fetch(url)
      if (r.ok) return await r.blob()
    } catch {
      /* tenta pelo download direto */
    }
  }
  const { data } = await supabase.storage
    .from(f.storage_bucket || BUCKET_FOTOS)
    .download(f.storage_key!)
  return data ?? null
}

/**
 * A foto reduzida para impressão, em data URL JPEG (lado maior até `maxLado`). null quando o arquivo não existe mais
 * ou não pôde ser lido (o PDF mostra "Foto indisponível").
 */
export async function fotoParaImpressao(
  f: ArquivoFoto,
  { maxLado = 1100, qualidade = 0.72 }: { maxLado?: number; qualidade?: number } = {}
): Promise<string | null> {
  if (!f.storage_key) return null
  try {
    const blob = await bytesDaFoto(f)
    if (!blob) return null
    const bitmap = await createImageBitmap(blob, {
      imageOrientation: 'from-image'
    } as ImageBitmapOptions)
    const t = tamanhoReduzido(bitmap.width, bitmap.height, maxLado)
    const canvas = document.createElement('canvas')
    canvas.width = t.largura
    canvas.height = t.altura
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, t.largura, t.altura)
    ctx.drawImage(bitmap, 0, 0, t.largura, t.altura)
    bitmap.close?.()
    return canvas.toDataURL('image/jpeg', qualidade)
  } catch {
    return null
  }
}
