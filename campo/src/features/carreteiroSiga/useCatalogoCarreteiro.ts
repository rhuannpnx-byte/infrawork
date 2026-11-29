import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { db } from '@/core/db/dexie'
import { chaveCatalogo, gravarCache, lerCache } from './carreteiroCache'
import { falhaPassageira } from './recusa'
import type { CatalogoCarreteiro, ModoCarreteiro } from './tipos'

/**
 * Catálogo do Carreteiro da obra: as obras do SIGA dentro do projeto ligado, os locais de carga, os destinos e o
 * modo do módulo (desligada, simulação ou ligada).
 *
 * Mostra primeiro o que está guardado (com sinal fraco a busca demora a desistir) e renova online. Sem rede fica o
 * guardado, e a tela diz que é ele. Lido há menos de dois minutos não é buscado de novo: cada consulta abre uma
 * conexão com o SIGA, e as telas da ficha abrem uma atrás da outra.
 */
export const FRESCO_MS = 2 * 60_000

export interface CatalogoCarreteiroState {
  catalogo: CatalogoCarreteiro | null
  loading: boolean
  /** live = lido do servidor agora há pouco; cache = o guardado no aparelho (sem rede); null = nada ainda */
  source: 'live' | 'cache' | null
  fetchedAt: number | null
  /** o servidor recusou (sem permissão, usuário sem vínculo com o SIGA…): não é falta de rede */
  recusa: string | null
  /** falha passageira (rede ou servidor) */
  error: string | null
}

const VAZIO: CatalogoCarreteiroState = {
  catalogo: null,
  loading: false,
  source: null,
  fetchedAt: null,
  recusa: null,
  error: null,
}

export function useCatalogoCarreteiro(obraId: string | null | undefined): CatalogoCarreteiroState {
  const [state, setState] = useState<CatalogoCarreteiroState>(VAZIO)

  useEffect(() => {
    if (!obraId) {
      setState(VAZIO)
      return
    }
    let cancelled = false
    setState({ ...VAZIO, loading: true })
    ;(async () => {
      const key = chaveCatalogo(obraId)
      const previo = await lerCache<CatalogoCarreteiro>(key)
      if (cancelled) return
      if (previo && Date.now() - previo.fetchedAt < FRESCO_MS) {
        setState({ ...VAZIO, catalogo: previo.value, source: 'live', fetchedAt: previo.fetchedAt })
        return
      }
      if (previo) {
        setState({
          ...VAZIO,
          catalogo: previo.value,
          loading: true,
          source: 'cache',
          fetchedAt: previo.fetchedAt,
        })
      }
      try {
        const catalogo = await sigaCampoEndpoints.carreteiroCatalogo(obraId)
        if (cancelled) return
        void gravarCache(key, catalogo)
        setState({ ...VAZIO, catalogo, source: 'live', fetchedAt: Date.now() })
      } catch (err) {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        const guardado = previo
          ? { catalogo: previo.value, source: 'cache' as const, fetchedAt: previo.fetchedAt }
          : {}
        setState(
          falhaPassageira(err)
            ? { ...VAZIO, ...guardado, error: msg }
            : { ...VAZIO, ...guardado, recusa: msg },
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [obraId])

  return state
}

/**
 * Modo do Carreteiro na obra, lido do aparelho (sem chamar o servidor): o do catálogo da obra (`campo_catalogo`,
 * renovado a cada ciclo de envio) ou o do catálogo do SIGA guardado, o que for mais novo. `undefined` enquanto lê;
 * `null` quando nenhum dos dois diz.
 */
export function useModoCarreteiro(
  obraId: string | null | undefined,
): ModoCarreteiro | null | undefined {
  return useLiveQuery(async (): Promise<ModoCarreteiro | null> => {
    if (!obraId) return null
    const [obra, siga] = await Promise.all([
      db.cat_catalogo.get(obraId),
      db.cache_siga.get(chaveCatalogo(obraId)),
    ])
    const daObra = obra?.obra?.carreteiro_externo ?? null
    const doSiga = (siga?.value as CatalogoCarreteiro | undefined)?.modo ?? null
    if (obra && siga && daObra && doSiga) return siga.fetchedAt >= obra.fetchedAt ? doSiga : daObra
    return doSiga ?? daObra
  }, [obraId])
}
