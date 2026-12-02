/**
 * Fotos das demandas no navegador: conversão para JPEG (lado maior até 1920 px), envio para a pasta da obra
 * (`<empresa>/<obra>/demanda/<uuid>.jpg` no bucket acompanhamento-fotos), endereço assinado para mostrar, download
 * para a resposta e exclusão dos arquivos pela Edge Function acompanhamento-foto-delete.
 */
import exifr from 'exifr'
import { supabase } from '@/lib/supabase/client'
import { adminApi } from '@/lib/supabase/functions'
import type { DemandaFotoEntrada } from '@/types/demandas'

export const BUCKET_FOTOS = 'acompanhamento-fotos'
const MAX_LADO = 1920
const QUALIDADE = 0.85

/** A imagem (PNG, JPEG, WebP…) como JPEG com o lado maior até `maxLado`. */
export async function paraJpeg(
  origem: Blob,
  { maxLado = MAX_LADO, qualidade = QUALIDADE }: { maxLado?: number; qualidade?: number } = {}
): Promise<{ blob: Blob; width: number; height: number }> {
  if (/heic|heif/i.test(origem.type))
    throw new Error(
      'Foto em HEIC: no iPhone, use Ajustes › Câmera › Formatos › "Mais compatível", ou converta para JPEG.'
    )
  const bitmap = await createImageBitmap(origem, {
    imageOrientation: 'from-image'
  } as ImageBitmapOptions)
  const k = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * k))
  const h = Math.max(1, Math.round(bitmap.height * k))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('O navegador não converteu a imagem')
  // fundo branco: PNG com transparência não vira preto no JPEG
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', qualidade))
  if (!blob) throw new Error('O navegador não converteu a imagem')
  return { blob, width: w, height: h }
}

/** Posição e hora da foto (EXIF), quando o arquivo traz. */
export async function exifDaFoto(
  arquivo: Blob
): Promise<{ lat: number | null; lng: number | null; captured_at: string | null }> {
  try {
    const [gps, meta] = await Promise.all([
      exifr.gps(arquivo).catch(() => null),
      exifr.parse(arquivo, ['DateTimeOriginal', 'CreateDate']).catch(() => null)
    ])
    const dt = (meta?.DateTimeOriginal ?? meta?.CreateDate) as Date | undefined
    return {
      lat: Number.isFinite(gps?.latitude) ? gps!.latitude : null,
      lng: Number.isFinite(gps?.longitude) ? gps!.longitude : null,
      captured_at: dt instanceof Date && !isNaN(dt.getTime()) ? dt.toISOString() : null
    }
  } catch {
    return { lat: null, lng: null, captured_at: null }
  }
}

/** Sobe a foto (já convertida) para a pasta das demandas da obra; devolve a entrada para as funções do banco. */
export async function subirFotoDemanda(
  obra: { id: string; empresa_id: string },
  foto: { blob: Blob; width: number; height: number },
  extra: Partial<DemandaFotoEntrada> = {}
): Promise<DemandaFotoEntrada> {
  const key = `${obra.empresa_id}/${obra.id}/demanda/${crypto.randomUUID()}.jpg`
  let erro: Error | null = null
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { error } = await supabase.storage
      .from(BUCKET_FOTOS)
      .upload(key, foto.blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
    if (!error) {
      erro = null
      break
    }
    erro = new Error(error.message)
  }
  if (erro) throw erro
  return {
    storage_key: key,
    mime: 'image/jpeg',
    size_bytes: foto.blob.size,
    width: foto.width,
    height: foto.height,
    ...extra
  }
}

/** Converte e sobe as fotos escolhidas pelo usuário (com o EXIF do original). */
export async function subirArquivos(
  obra: { id: string; empresa_id: string },
  arquivos: File[],
  aoAvancar?: (feitas: number, total: number) => void
): Promise<DemandaFotoEntrada[]> {
  const out: DemandaFotoEntrada[] = []
  for (let i = 0; i < arquivos.length; i++) {
    const a = arquivos[i]!
    const [jpeg, exif] = await Promise.all([paraJpeg(a), exifDaFoto(a)])
    out.push(await subirFotoDemanda(obra, jpeg, exif))
    aoAvancar?.(i + 1, arquivos.length)
  }
  return out
}

/** Tenta apagar arquivos enviados que não chegaram a ser registrados (só quem pode excluir no bucket consegue). */
export async function descartarArquivos(keys: string[]): Promise<void> {
  if (!keys.length) return
  try {
    await supabase.storage.from(BUCKET_FOTOS).remove(keys)
  } catch {
    /* sem permissão: o arquivo fica sem registro (não aparece em lugar nenhum) */
  }
}

/** Apaga as fotos (registro e arquivo) pela Edge Function, de 100 em 100. Devolve quantas saíram. */
export async function apagarFotos(ids: string[]): Promise<number> {
  let removidas = 0
  for (let i = 0; i < ids.length; i += 100) {
    const r = await adminApi.acompanhamentoFotoDelete({ foto_ids: ids.slice(i, i + 100) })
    removidas += r.removidas ?? 0
  }
  return removidas
}

const cacheUrl = new Map<string, { url: string; expira: number }>()

/** Endereços assinados (1 h) das fotos da pasta das demandas, com cache. */
export async function urlsDasFotos(keys: string[]): Promise<Record<string, string>> {
  const agora = Date.now()
  const out: Record<string, string> = {}
  const faltam: string[] = []
  for (const k of keys) {
    const c = cacheUrl.get(k)
    if (c && c.expira > agora) out[k] = c.url
    else faltam.push(k)
  }
  for (let i = 0; i < faltam.length; i += 100) {
    const { data, error } = await supabase.storage
      .from(BUCKET_FOTOS)
      .createSignedUrls(faltam.slice(i, i + 100), 3600)
    if (error) throw new Error(error.message)
    for (const d of data ?? [])
      if (d.signedUrl && d.path) {
        out[d.path] = d.signedUrl
        cacheUrl.set(d.path, { url: d.signedUrl, expira: agora + 55 * 60_000 })
      }
  }
  return out
}

/** Os bytes de uma foto da pasta das demandas. */
export async function baixarFoto(key: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET_FOTOS).download(key)
  if (error || !data) throw new Error(error?.message ?? 'Foto não encontrada')
  return data
}

/** Roda as tarefas com no máximo `n` ao mesmo tempo, na ordem de chegada. */
export async function emParalelo<T, R>(
  itens: readonly T[],
  n: number,
  tarefa: (x: T, i: number) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(itens.length)
  let proximo = 0
  const trabalhador = async (): Promise<void> => {
    while (proximo < itens.length) {
      const i = proximo++
      out[i] = await tarefa(itens[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador))
  return out
}
