import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import type { OutFoto, OutProducao, OutProgramacao } from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import type { ProducaoDoTrechoDto } from '@/types/programacao'
import {
  inicioDoDia,
  lancamentosSemTarefa,
  linhasDaProducao,
  resumoDosLancamentos,
  type LinhaDeProducao,
} from './regras'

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

// ─── o trecho programado ──────────────────────────────────────────────────────

/**
 * Os lançamentos de produção de um trecho programado: os que o servidor já devolveu ligados a ele e os da fila do
 * aparelho gravados pela tarefa dele (`programacaoItemId`), cada um uma vez.
 */
export function useProducaoDoTrecho(
  itemId: string | null | undefined,
  doServidor: ProducaoDoTrechoDto[] | undefined,
): ProducaoDaTarefa {
  const chave = (doServidor ?? []).map((p) => p.app_uuid ?? p.id).join(',')
  const locais = useLiveQuery(
    async () =>
      itemId
        ? (await db.out_producao.where('programacaoItemId').equals(itemId).toArray()).filter(
            (p) => !p.excluir,
          )
        : [],
    [itemId],
  )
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

/** As fotos do trecho programado neste aparelho, da mais antiga para a mais nova. */
export function useFotosDoTrecho(itemId: string | null | undefined) {
  const fotos = useLiveQuery(
    async () =>
      itemId ? db.out_foto.where('programacaoItemId').equals(itemId).sortBy('capturedAt') : [],
    [itemId],
  )
  return useMiniaturas(fotos)
}

export interface FilaDosTrechos {
  /** os lançamentos da fila do aparelho, por trecho */
  producoes: Map<string, OutProducao[]>
  /** as fotos do aparelho, por trecho: quantas ao todo e quantas já subiram */
  fotos: Map<string, { total: number; enviadas: number }>
}

/** O que o aparelho tem de cada trecho (lançamentos e fotos), para a lista dizer o avanço e o que falta. */
export function useFilaDosTrechos(itemIds: readonly string[]): FilaDosTrechos {
  const chave = itemIds.join(',')
  const fila = useLiveQuery(async () => {
    if (!itemIds.length) return { producoes: [] as OutProducao[], fotos: [] as OutFoto[] }
    const [producoes, fotos] = await Promise.all([
      db.out_producao
        .where('programacaoItemId')
        .anyOf([...itemIds])
        .toArray(),
      db.out_foto
        .where('programacaoItemId')
        .anyOf([...itemIds])
        .toArray(),
    ])
    return { producoes: producoes.filter((p) => !p.excluir), fotos }
    // a lista entra pela chave
  }, [chave])
  return useMemo(() => {
    const producoes = new Map<string, OutProducao[]>()
    const fotos = new Map<string, { total: number; enviadas: number }>()
    for (const p of fila?.producoes ?? []) {
      if (!p.programacaoItemId) continue
      producoes.set(p.programacaoItemId, [...(producoes.get(p.programacaoItemId) ?? []), p])
    }
    for (const f of fila?.fotos ?? []) {
      if (!f.programacaoItemId) continue
      const n = fotos.get(f.programacaoItemId) ?? { total: 0, enviadas: 0 }
      fotos.set(f.programacaoItemId, {
        total: n.total + 1,
        enviadas: n.enviadas + (f.syncStatus === 'SYNCED' ? 1 : 0),
      })
    }
    return { producoes, fotos }
  }, [fila])
}

/** Os "concluir" de trecho gravados neste aparelho, na obra (o que saiu da lista e o que ainda espera a internet). */
export function useTrechosConcluidos(obraId: string | null | undefined): OutProgramacao[] {
  return (
    useLiveQuery(
      async () =>
        obraId ? db.out_programacao.where('obraId').equals(obraId).sortBy('capturedAt') : [],
      [obraId],
    ) ?? []
  )
}

// ─── a produção sem tarefa ────────────────────────────────────────────────────

export interface LancamentosSemTarefa {
  /** ainda não enviados (ou recusados), do mais novo para o mais antigo: a lista que a tela mostra */
  pendentes: OutProducao[]
  /** o contador que fica no lugar dos enviados */
  resumo: { enviadosHoje: number; aguardando: number }
}

/**
 * Os lançamentos de produção da obra que não vieram de uma tarefa (os ligados a um item de demanda ou gravados por um
 * trecho programado aparecem na tarefa deles). O que já foi enviado não entra na lista: só no contador do dia.
 */
export function useLancamentosSemTarefa(obraId: string | null | undefined): LancamentosSemTarefa | undefined {
  return useLiveQuery(async () => {
    if (!obraId) return { pendentes: [], resumo: { enviadosHoje: 0, aguardando: 0 } }
    const [todos, registros] = await Promise.all([
      db.out_producao.where('obraId').equals(obraId).toArray(),
      db.out_demanda.where('obraId').equals(obraId).toArray(),
    ])
    const daTarefa = new Set(registros.map((r) => r.producaoAppUuid).filter((id): id is string => !!id))
    const semTarefa = lancamentosSemTarefa(todos, daTarefa)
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
  return useMiniaturas(fotos)
}

/** As fotos com a miniatura de cada uma (o endereço vale enquanto a tela está aberta). */
export function useMiniaturas(fotos: OutFoto[] | undefined) {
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
