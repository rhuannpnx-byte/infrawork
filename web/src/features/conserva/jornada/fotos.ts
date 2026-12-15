/**
 * A foto da jornada enviada pelo escritório: convertida para JPEG (lado maior até 1920 px), com a hora e a posição do
 * EXIF do original, na pasta da jornada da obra (`<empresa>/<obra>/jornada/<uuid>.jpg` no bucket das fotos). Quem
 * registra a foto na jornada é `jornada_salvar`.
 */
import { supabase } from '@/lib/supabase/client'
import { BUCKET_FOTOS, exifDaFoto, paraJpeg } from '../demandas/fotos'

export interface FotoEnviada {
  storage_key: string
  size_bytes: number
  width: number
  height: number
  captured_at: string | null
  lat: number | null
  lng: number | null
}

export async function subirFotoJornada(
  obra: { id: string; empresa_id: string },
  arquivo: File
): Promise<FotoEnviada> {
  const [jpeg, exif] = await Promise.all([paraJpeg(arquivo), exifDaFoto(arquivo)])
  const key = `${obra.empresa_id}/${obra.id}/jornada/${crypto.randomUUID()}.jpg`
  let erro: Error | null = null
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const { error } = await supabase.storage
      .from(BUCKET_FOTOS)
      .upload(key, jpeg.blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' })
    if (!error) {
      erro = null
      break
    }
    erro = new Error(error.message)
  }
  if (erro) throw erro
  return {
    storage_key: key,
    size_bytes: jpeg.blob.size,
    width: jpeg.width,
    height: jpeg.height,
    ...exif
  }
}
