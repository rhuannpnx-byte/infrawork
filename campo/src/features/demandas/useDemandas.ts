import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import {
  useAtendimentosDaObra,
  useFotosDaCorrecao,
  useListaDemandas,
} from '@/core/db/daos'
import type { CatDemandas, OutDemanda } from '@/core/db/entities'
import { sincronizarDemandas } from '@/core/sync/demandaListaSync'
import { itemNoAparelho, type ItemNoAparelho } from './regras'

/** A hora de agora, renovada a cada `ms` (a contagem regressiva do prazo anda sozinha). */
export function useAgora(ms = 30_000): number {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return agora
}

export interface DemandasDaObra {
  lista: CatDemandas | null | undefined
  itens: ItemNoAparelho[]
  /** a fila de atendimentos da obra (recusas de itens que saíram da lista inclusive) */
  registros: OutDemanda[]
  lendo: boolean
}

/** Os itens da obra com o que o aparelho fez neles (`itemNoAparelho`). */
export function useDemandasDaObra(obraId: string | null | undefined): DemandasDaObra {
  const lista = useListaDemandas(obraId)
  const registros = useAtendimentosDaObra(obraId)
  const fotos = useFotosDaCorrecao(obraId)
  const itens = useMemo(
    () =>
      (lista?.itens ?? []).map((i) =>
        itemNoAparelho(i, registros ?? [], fotos ?? [], lista?.pedidoEm ?? 0),
      ),
    [lista, registros, fotos],
  )
  return {
    lista,
    itens,
    registros: registros ?? [],
    lendo: lista === undefined || registros === undefined || fotos === undefined,
  }
}

/**
 * Com a tela das demandas aberta: confere a lista ao entrar e a cada 3 min com o app visível e com rede (a versão
 * guardada faz o servidor responder "sem mudança" quando nada mudou).
 */
export function useRenovarDemandas(obraId: string | null | undefined): void {
  useEffect(() => {
    if (!obraId) return
    const renovar = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      void sincronizarDemandas(obraId).catch(() => undefined)
    }
    renovar()
    const t = setInterval(renovar, 3 * 60_000)
    return () => clearInterval(t)
  }, [obraId])
}

/** URL da foto de evidência guardada no aparelho (`null` = ainda não está; `undefined` = lendo). */
export function useFotoDeEvidencia(id: string | null | undefined): string | null | undefined {
  const foto = useLiveQuery(
    async () => (id ? ((await db.cat_demanda_foto.get(id)) ?? null) : null),
    [id],
  )
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (foto === undefined) return setUrl(undefined)
    if (!foto) return setUrl(null)
    const u = URL.createObjectURL(new Blob([foto.fileData], { type: foto.mime || 'image/jpeg' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [foto])
  return url
}

/** As fotos da correção do item no aparelho, com a URL para a miniatura (as já apagadas do aparelho ficam sem). */
export function useFotosDaCorrecaoDoItem(itemId: string | null | undefined) {
  const fotos = useLiveQuery(
    async () => (itemId ? db.out_foto.where('demandaItemId').equals(itemId).sortBy('capturedAt') : []),
    [itemId],
  )
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    const criadas: Record<string, string> = {}
    for (const f of fotos ?? []) {
      const blob = f.fileData
        ? new Blob([f.fileData], { type: f.mime || 'image/jpeg' })
        : (f.fileBlob ?? null)
      if (blob) criadas[f.id] = URL.createObjectURL(blob)
    }
    setUrls(criadas)
    return () => Object.values(criadas).forEach((u) => URL.revokeObjectURL(u))
  }, [fotos])
  return (fotos ?? []).map((f) => ({
    id: f.id,
    syncStatus: f.syncStatus,
    capturedAt: f.capturedAt,
    failureReason: f.failureReason ?? null,
    url: urls[f.id] ?? null,
  }))
}
