import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import type { CatJornada, OutFoto, OutJornada } from '@/core/db/entities'
import { sincronizarJornada } from '@/core/sync/jornadaSync'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import { useMiniaturas } from '@/features/tarefas/useTarefa'
import { hojeLocal } from '@/lib/datas'
import type { LinhaEfetivo } from '@/types/jornada'
import { jornadasDoDia, type JornadaDoDia } from './regras'

/**
 * A abertura de jornada da obra no aparelho: a lista que o servidor mandou (`cat_jornada`) e a fila (`out_jornada`),
 * juntas em `jornadasDoDia`. `undefined` enquanto lê o aparelho.
 */
export function useJornadaDaObra(
  obraId: string | null | undefined,
): { cat: CatJornada | undefined; lista: JornadaDoDia[]; hoje: string } | undefined {
  const hoje = hojeLocal()
  return useLiveQuery(async () => {
    if (!obraId) return { cat: undefined, lista: [], hoje }
    const [cat, fila] = await Promise.all([
      db.cat_jornada.get(obraId),
      db.out_jornada.where('obraId').equals(obraId).toArray(),
    ])
    return { cat, lista: jornadasDoDia(cat, fila, hoje), hoje }
  }, [obraId, hoje])
}

/** Confere a jornada no servidor ao abrir a tela (com rede; sem ela fica o que está guardado). */
export function useRenovarJornada(obraId: string | null | undefined): void {
  useEffect(() => {
    if (obraId && navigator.onLine) void sincronizarJornada(obraId).catch(() => undefined)
  }, [obraId])
}

/** As selfies da jornada neste aparelho, da mais antiga para a mais nova, com a miniatura. */
export function useSelfies(jornadaId: string | null | undefined) {
  const fotos = useLiveQuery(
    async () => (jornadaId ? db.out_foto.where('jornadaId').equals(jornadaId).sortBy('capturedAt') : []),
    [jornadaId],
  )
  return { fotos, miniaturas: useMiniaturas(fotos) }
}

/** O arquivo da selfie para compartilhar (null = já saiu do aparelho: vai só o texto). */
export async function arquivoDaSelfie(fotoId: string | null, nome: string): Promise<File[]> {
  if (!fotoId) return []
  const f: OutFoto | undefined = await db.out_foto.get(fotoId)
  const blob = f?.fileData
    ? new Blob([f.fileData], { type: f.mime || 'image/jpeg' })
    : (f?.fileBlob ?? null)
  if (!blob) return []
  const base = `jornada-${nome}`.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '')
  return [new File([blob], `${base}.jpg`, { type: blob.type || 'image/jpeg' })]
}

/**
 * Grava a abertura (ou a correção) na fila e tenta enviar. A selfie escolhida é a mais nova; as outras desta jornada
 * que ainda não subiram saem do aparelho (a refeita não vai para o servidor).
 */
export async function salvarJornada(input: {
  id: string
  obraId: string
  equipeId: string
  equipeNome: string
  encarregadoNome: string | null
  data: string
  /** a hora da primeira abertura (a correção mantém a dela) */
  abertaEm: string
  efetivo: LinhaEfetivo[]
  fotoId: string | null
  lat: number | null
  lng: number | null
  trechoId: string | null
  posicaoM: number | null
  localTexto: string | null
}): Promise<OutJornada> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  const registro: OutJornada = {
    ...input,
    capturedAt: new Date().toISOString(),
    cadastradorNome: user.userNome,
    syncStatus: 'PENDING',
    failureReason: null,
    retryCount: 0,
  }
  await db.transaction('rw', [db.out_jornada, db.out_foto], async () => {
    await db.out_jornada.put(registro)
    const sobras = await db.out_foto
      .where('jornadaId')
      .equals(input.id)
      .filter((f) => f.id !== input.fotoId && (f.syncStatus === 'PENDING' || f.syncStatus === 'FAILED'))
      .primaryKeys()
    if (sobras.length) await db.out_foto.bulkDelete(sobras)
  })
  void triggerForegroundSync('post-save-jornada', { ignoreCooldown: true })
  return registro
}
