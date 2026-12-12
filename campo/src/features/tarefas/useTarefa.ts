import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import type { OutProducao } from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import { inicioDoDia, linhasDaProducao, resumoDosLancamentos, type LinhaDeProducao } from './regras'

export interface ProducaoDaTarefa {
  linhas: LinhaDeProducao[]
  /** os lançamentos que estão na fila do aparelho, pelo id (para abrir e corrigir o que ainda não foi enviado) */
  doAparelho: Map<string, OutProducao>
  /** quantos ainda não chegaram ao servidor */
  aguardando: number
}

/**
 * Os lançamentos de produção de um item de demanda: os que o servidor já devolveu e os da fila do aparelho ligados ao
 * item (pelo registro de ligação da fila de atendimentos), cada um uma vez.
 */
export function useProducaoDoItem(item: DemandaItemDto | null | undefined): ProducaoDaTarefa {
  const itemId = item?.id ?? null
  const doServidor = item?.producoes
  const chave = (doServidor ?? []).map((p) => p.app_uuid ?? p.id).join(',')
  const locais = useLiveQuery(async () => {
    if (!itemId) return []
    const registros = await db.out_demanda.where('itemId').equals(itemId).toArray()
    const ids = new Set<string>()
    for (const r of registros)
      if (r.producaoAppUuid && r.syncStatus !== 'REJEITADA') ids.add(r.producaoAppUuid)
    for (const p of doServidor ?? []) if (p.app_uuid) ids.add(p.app_uuid)
    if (ids.size === 0) return []
    return (await db.out_producao.bulkGet([...ids])).filter(
      (p): p is OutProducao => !!p && !p.excluir,
    )
    // a lista do servidor entra pela chave (os ids dos lançamentos)
  }, [itemId, chave])

  return useMemo(() => {
    const fila = locais ?? []
    const linhas = linhasDaProducao(doServidor ?? [], fila)
    return {
      linhas,
      doAparelho: new Map(fila.map((p) => [p.id, p])),
      aguardando: linhas.filter((l) => l.envio === 'aguardando').length,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locais, chave])
}

// ─── a produção sem tarefa ────────────────────────────────────────────────────

export interface LancamentosSemTarefa {
  /** ainda não enviados (ou recusados), do mais novo para o mais antigo: a lista que a tela mostra */
  pendentes: OutProducao[]
  /** o contador que fica no lugar dos enviados */
  resumo: { enviadosHoje: number; aguardando: number }
}

/**
 * Os lançamentos de produção da obra que não vieram de uma tarefa (os ligados a um item de demanda aparecem na tarefa
 * dele). O que já foi enviado não entra na lista: só no contador do dia.
 */
export function useLancamentosSemTarefa(obraId: string | null | undefined): LancamentosSemTarefa | undefined {
  return useLiveQuery(async () => {
    if (!obraId) return { pendentes: [], resumo: { enviadosHoje: 0, aguardando: 0 } }
    const [todos, registros] = await Promise.all([
      db.out_producao.where('obraId').equals(obraId).toArray(),
      db.out_demanda.where('obraId').equals(obraId).toArray(),
    ])
    const daTarefa = new Set(registros.map((r) => r.producaoAppUuid).filter((id): id is string => !!id))
    const semTarefa = todos.filter((p) => !daTarefa.has(p.id))
    return {
      pendentes: semTarefa
        .filter((p) => !p.excluir && p.syncStatus !== 'SYNCED')
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt)),
      resumo: resumoDosLancamentos(semTarefa, inicioDoDia()),
    }
  }, [obraId])
}

/** Os lançamentos pelo id, na ordem pedida (o que já saiu do aparelho, ou foi excluído, fica de fora). */
export function useLancamentos(ids: readonly string[]): OutProducao[] | undefined {
  const chave = ids.join(',')
  return useLiveQuery(
    async () =>
      (await db.out_producao.bulkGet([...ids])).filter((p): p is OutProducao => !!p && !p.excluir),
    // a lista entra pela chave
    [chave],
  )
}

/** As fotos tiradas para estes lançamentos, da mais antiga para a mais nova, com a miniatura enquanto o arquivo existe. */
export function useFotosDosLancamentos(ids: readonly string[]) {
  const chave = ids.join(',')
  const fotos = useLiveQuery(
    async () => (ids.length ? db.out_foto.where('producaoId').anyOf([...ids]).sortBy('capturedAt') : []),
    [chave],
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
    url: urls[f.id] ?? null,
  }))
}
