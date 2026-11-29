import Dexie, { type EntityTable } from 'dexie'
import type {
  CacheSiga,
  CatCatalogo,
  CatObra,
  CatPainel,
  DraftCarreteiroSiga,
  DraftFicha,
  DraftParteDiariaSiga,
  OutCarreteiroSiga,
  OutFicha,
  OutFoto,
  OutParteDiariaSiga,
  OutProducao,
} from './entities'

/**
 * Banco local do app de campo (IndexedDB). Convenções:
 *  - `&id` = chave primária; `[a+b]` = índice composto
 *  - `syncStatus` indexado nas filas para o motor de envio
 *
 * Migrações: incrementar `version(N)` — nunca apagar dados das filas (o operador pode ter envios pendentes há dias).
 */
class CampoDatabase extends Dexie {
  cat_obra!: EntityTable<CatObra, 'id'>
  cat_catalogo!: EntityTable<CatCatalogo, 'obraId'>
  out_producao!: EntityTable<OutProducao, 'id'>
  out_ficha!: EntityTable<OutFicha, 'id'>
  out_foto!: EntityTable<OutFoto, 'id'>
  draft_ficha!: EntityTable<DraftFicha, 'id'>
  cat_painel!: EntityTable<CatPainel, 'obraId'>
  draft_carreteiro_siga!: EntityTable<DraftCarreteiroSiga, 'id'>
  out_carreteiro_siga!: EntityTable<OutCarreteiroSiga, 'id'>
  cache_siga!: EntityTable<CacheSiga, 'key'>
  draft_parte_diaria_siga!: EntityTable<DraftParteDiariaSiga, 'id'>
  out_parte_diaria_siga!: EntityTable<OutParteDiariaSiga, 'id'>

  constructor() {
    super('infrawork_campo')
    this.version(1).stores({
      cat_obra: '&id, codigo',
      cat_catalogo: '&obraId',
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt]',
      out_ficha: '&id, syncStatus, obraId, dt, capturedAt',
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId',
      draft_ficha: '&id, obraId, dt, lastUpdatedAt',
    })
    // v2: retrato da visão estratégica (só leitura; as filas de envio não mudam)
    this.version(2).stores({ cat_painel: '&obraId' })
    // v3: Carreteiro do SIGA (obra ligada ao SIGA): rascunhos, fila de envio e cache das listas do SIGA.
    // Só acrescenta tabelas; as que já existiam ficam como estão.
    this.version(3).stores({
      draft_carreteiro_siga: '&id, obraId, lastUpdatedAt',
      out_carreteiro_siga: '&id, syncStatus, obraId, dt, capturedAt',
      cache_siga: '&key',
    })
    // v4: Parte Diária do SIGA (obra ligada ao SIGA): rascunhos e fila de envio. As listas do SIGA dela ficam em
    // `cache_siga` (chaves `pd:…`). Só acrescenta tabelas; as que já existiam ficam como estão.
    this.version(4).stores({
      draft_parte_diaria_siga: '&id, obraId, lastUpdatedAt',
      out_parte_diaria_siga: '&id, syncStatus, obraId, mveId, dt, capturedAt',
    })
  }
}

export const db = new CampoDatabase()

/** Apaga o banco inteiro — usado no logout (depois de `sessionStore.clear()`). */
export async function deleteDatabase(): Promise<void> {
  await db.delete()
  await db.open()
}
