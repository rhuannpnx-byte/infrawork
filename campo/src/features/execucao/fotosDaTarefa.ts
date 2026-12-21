import { db } from '@/core/db/dexie'
import type { OutFoto } from '@/core/db/entities'
import type { TarefaRef } from './regras'

/** As fotos da tarefa que ainda estão no aparelho, como arquivos, da mais antiga para a mais nova. */
export async function arquivosDaTarefa(tarefa: TarefaRef): Promise<File[]> {
  const indice =
    tarefa.origem === 'demanda' ? 'demandaItemId' : tarefa.origem === 'programacao' ? 'programacaoItemId' : 'execucaoId'
  const fotos: OutFoto[] = await db.out_foto.where(indice).equals(tarefa.id).sortBy('capturedAt')
  return fotos.flatMap((f, i) => {
    const blob = f.fileData ? new Blob([f.fileData], { type: f.mime || 'image/jpeg' }) : (f.fileBlob ?? null)
    return blob ? [new File([blob], `foto-${String(i + 1).padStart(2, '0')}.jpg`, { type: blob.type || 'image/jpeg' })] : []
  })
}

/** O aparelho compartilha arquivos pelo compartilhamento dele (Web Share com arquivos)? */
export function compartilhaArquivos(
  nav: Pick<Navigator, 'share' | 'canShare'> | undefined,
  arquivos: File[],
): boolean {
  if (!nav || typeof nav.share !== 'function' || arquivos.length === 0) return false
  if (typeof nav.canShare !== 'function') return false
  try {
    return nav.canShare({ files: arquivos })
  } catch {
    return false
  }
}
