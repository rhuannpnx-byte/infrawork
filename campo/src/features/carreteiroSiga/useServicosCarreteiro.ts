import { useEffect, useState } from 'react'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import {
  chaveServicos,
  gravarCache,
  lerCache,
  lerCacheMaisRecente,
  prefixoServicos,
} from './carreteiroCache'
import { falhaPassageira } from './recusa'
import type { ServicoCarreteiro } from './tipos'
import { FRESCO_MS } from './useCatalogoCarreteiro'

/**
 * Serviços que o caminhão pode lançar na data: os dos itens de contrato de carreteiro vigentes (a mesma consulta com
 * que o SIGA aceita a viagem). Cada serviço vem com o item de contrato, a garantia, o preço e as datas: a prévia de
 * produção e de valor funciona sem sinal, e o servidor recalcula no envio.
 *
 * Sem rede: os serviços guardados do caminhão (do dia ou, na falta, os mais recentes), só os vigentes na data da
 * ficha. Sem nada guardado não há lista (não oferece serviço que o servidor recusaria). Serviço inativo nunca
 * aparece.
 */
export interface ServicosCarreteiroState {
  servicos: ServicoCarreteiro[]
  loading: boolean
  source: 'live' | 'cache' | null
  /** o servidor recusou a consulta */
  recusa: string | null
  error: string | null
}

const VAZIO: ServicosCarreteiroState = {
  servicos: [],
  loading: false,
  source: null,
  recusa: null,
  error: null,
}

/** Só os ativos com contrato vigente na data, em ordem de nome. */
export function servicosNaData(items: ServicoCarreteiro[], dt: string): ServicoCarreteiro[] {
  return items
    .filter((s) => !s.inativo)
    .filter(
      (s) =>
        (s.contratoDtInicio == null || s.contratoDtInicio.slice(0, 10) <= dt) &&
        (s.contratoDtFinal == null || s.contratoDtFinal.slice(0, 10) >= dt),
    )
    .sort((a, b) => a.nome.localeCompare(b.nome))
}

export function useServicosCarreteiro(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  dt: string,
): ServicosCarreteiroState {
  const [state, setState] = useState<ServicosCarreteiroState>(VAZIO)

  useEffect(() => {
    if (!obraId || mveId == null) {
      setState(VAZIO)
      return
    }
    let cancelled = false
    setState({ ...VAZIO, loading: true })
    ;(async () => {
      const key = chaveServicos(mveId, dt)
      const previo = await lerCache<ServicoCarreteiro[]>(key)
      if (cancelled) return
      if (previo && Date.now() - previo.fetchedAt < FRESCO_MS) {
        setState({ ...VAZIO, servicos: servicosNaData(previo.value, dt), source: 'live' })
        return
      }
      if (previo) {
        setState({
          ...VAZIO,
          servicos: servicosNaData(previo.value, dt),
          loading: true,
          source: 'cache',
        })
      }
      try {
        const items = await sigaCampoEndpoints.carreteiroServicos(obraId, mveId, dt)
        if (cancelled) return
        void gravarCache(key, items)
        setState({ ...VAZIO, servicos: servicosNaData(items, dt), source: 'live' })
      } catch (err) {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        if (!falhaPassageira(err)) {
          setState({ ...VAZIO, source: 'live', recusa: msg })
          return
        }
        const guardado =
          previo ?? (await lerCacheMaisRecente<ServicoCarreteiro[]>(prefixoServicos(mveId)))
        if (cancelled) return
        setState(
          guardado
            ? {
                ...VAZIO,
                servicos: servicosNaData(guardado.value, dt),
                source: 'cache',
                error: msg,
              }
            : { ...VAZIO, error: msg },
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [obraId, mveId, dt])

  return state
}
