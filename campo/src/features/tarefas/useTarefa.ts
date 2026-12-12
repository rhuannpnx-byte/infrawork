import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import type { OutProducao } from '@/core/db/entities'
import type { DemandaItemDto } from '@/types/demandas'
import { linhasDaProducao, type LinhaDeProducao } from './regras'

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
