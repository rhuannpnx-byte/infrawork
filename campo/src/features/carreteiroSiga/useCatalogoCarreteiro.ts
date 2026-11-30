import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import {
  useParteDoPacote,
  useSituacaoDasListas,
  type SituacaoDasListas,
} from '@/core/offline/usePacotes'
import { PARTE_BASE, type BaseDoPacoteCarreteiro } from './pacoteCarreteiro'
import type { ModoCarreteiro } from './tipos'

/**
 * Catálogo do Carreteiro da obra: as obras do SIGA dentro do projeto ligado, os locais de carga, os destinos, quem
 * lança e o chefe e os caminhões de cada obra. É a parte `base` do pacote guardado no aparelho (`core/offline`):
 * a tela não consulta o SIGA para abrir. O pacote é baixado e renovado sozinho; `listas` diz de quando ele é.
 */
export interface CatalogoCarreteiroState {
  catalogo: BaseDoPacoteCarreteiro | null
  /** lendo do aparelho, ou baixando pela primeira vez */
  loading: boolean
  listas: SituacaoDasListas
  /** o SIGA não liberou o Carreteiro ao usuário (sem vínculo, sem permissão, apoio sem chefe…) */
  recusa: string | null
}

export function useCatalogoCarreteiro(obraId: string | null | undefined): CatalogoCarreteiroState {
  const base = useParteDoPacote<BaseDoPacoteCarreteiro>(obraId, 'carreteiro', PARTE_BASE)
  const listas = useSituacaoDasListas(obraId, 'carreteiro')
  const catalogo = base ?? null
  return {
    catalogo,
    loading: !!obraId && (base === undefined || listas.lendo || (!catalogo && listas.baixando)),
    listas,
    recusa: listas.recusa ?? catalogo?.semAcesso ?? null,
  }
}

/**
 * Modo do Carreteiro na obra, lido do aparelho (sem chamar o servidor): o do catálogo da obra (`campo_catalogo`,
 * renovado a cada ciclo de envio) ou o que o SIGA disse no último pacote, o que for mais novo. `undefined` enquanto
 * lê; `null` quando nenhum dos dois diz.
 */
export function useModoCarreteiro(
  obraId: string | null | undefined,
): ModoCarreteiro | null | undefined {
  return useLiveQuery(async (): Promise<ModoCarreteiro | null> => {
    if (!obraId) return null
    const [obra, pacote] = await Promise.all([
      db.cat_catalogo.get(obraId),
      db.pacote_estado.get([obraId, 'carreteiro']),
    ])
    const daObra = obra?.obra?.carreteiro_externo ?? null
    const doSiga = pacote?.modo ?? null
    const quando = pacote?.baixadoEm ?? pacote?.tentativaEm ?? 0
    if (obra && daObra && doSiga) return quando >= obra.fetchedAt ? doSiga : daObra
    return doSiga ?? daObra
  }, [obraId])
}
