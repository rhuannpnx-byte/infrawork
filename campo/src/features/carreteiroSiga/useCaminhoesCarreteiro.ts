import { useEffect, useState } from 'react'
import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { ApiError } from '@/core/api/fetchClient'
import {
  chaveCaminhoes,
  gravarCache,
  lerCache,
  lerCacheMaisRecente,
  prefixoCaminhoes,
  type Guardado,
} from './carreteiroCache'
import { falhaPassageira } from './recusa'
import type { CaminhaoSiga, CaminhoesCarreteiro, ChefeSiga } from './tipos'
import { FRESCO_MS } from './useCatalogoCarreteiro'

/**
 * Chefe da ficha e caminhões que podem lançar na obra do SIGA, na data.
 *
 * Regra do SIGA (resolvida no servidor): o chefe é o do projeto da obra NA DATA (histórico), e os caminhões são os
 * que ele recebeu por transferência vigente: os de terceiro, com contrato de carreteiro vigente, e os da frota
 * própria (contrato de locação e de produção no mês), que vêm com `proprio: true`. Obra sem chefe na data bloqueia,
 * com a mensagem do SIGA.
 *
 * Sem rede: vale a lista guardada do dia; faltando ela, a mais recente da mesma obra (a tela diz de que dia é).
 * Vínculo e contrato são conferidos de novo no envio.
 */
export interface CaminhoesCarreteiroState {
  loading: boolean
  /** live = confirmado online; cache = guardado no aparelho; null = sem rede e sem nada guardado */
  source: 'live' | 'cache' | null
  /** dia (YYYY-MM-DD) da lista guardada, quando não é a da data da ficha */
  cacheDt: string | null
  chefe: ChefeSiga | null
  caminhoes: CaminhaoSiga[]
  /** mensagem do SIGA quando a obra não tem chefe na data (bloqueia) */
  semChefe: string | null
  /** o servidor recusou a consulta (obra de outro projeto, sem permissão…) */
  recusa: string | null
  error: string | null
}

const VAZIO: CaminhoesCarreteiroState = {
  loading: false,
  source: null,
  cacheDt: null,
  chefe: null,
  caminhoes: [],
  semChefe: null,
  recusa: null,
  error: null,
}

/** Em ordem de prefixo, com a placa em maiúsculas (a busca do seletor acha a placa de qualquer jeito digitada). */
const ordenar = (lista: CaminhaoSiga[]): CaminhaoSiga[] =>
  lista
    .map((c) => ({ ...c, placa: c.placa ? c.placa.toUpperCase().trim() : null }))
    .sort((a, b) => (a.prefixo ?? '').localeCompare(b.prefixo ?? ''))

function doGuardado(
  g: Guardado<CaminhoesCarreteiro>,
  dt: string,
): Pick<CaminhoesCarreteiroState, 'source' | 'cacheDt' | 'chefe' | 'caminhoes'> {
  const dia = g.key.slice(g.key.lastIndexOf(':') + 1)
  return {
    source: 'cache',
    cacheDt: dia !== dt ? dia : null,
    chefe: g.value.chefe ?? null,
    caminhoes: ordenar(g.value.caminhoes ?? []),
  }
}

export function useCaminhoesCarreteiro(
  obraId: string | null | undefined,
  obraSigaId: number | null | undefined,
  dt: string,
): CaminhoesCarreteiroState {
  const [state, setState] = useState<CaminhoesCarreteiroState>(VAZIO)

  useEffect(() => {
    if (!obraId || obraSigaId == null) {
      setState(VAZIO)
      return
    }
    let cancelled = false
    setState({ ...VAZIO, loading: true })
    ;(async () => {
      const key = chaveCaminhoes(obraId, obraSigaId, dt)
      const previo = await lerCache<CaminhoesCarreteiro>(key)
      if (cancelled) return
      if (previo && Date.now() - previo.fetchedAt < FRESCO_MS) {
        setState({ ...VAZIO, ...doGuardado(previo, dt), source: 'live' })
        return
      }
      if (previo) setState({ ...VAZIO, ...doGuardado(previo, dt), loading: true })
      try {
        const res = await sigaCampoEndpoints.carreteiroCaminhoes(obraId, obraSigaId, dt)
        if (cancelled) return
        void gravarCache(key, res)
        setState({
          ...VAZIO,
          source: 'live',
          chefe: res.chefe,
          caminhoes: ordenar(res.caminhoes),
        })
      } catch (err) {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        if (err instanceof ApiError && err.code === 'OBRA_SEM_CHEFE') {
          setState({ ...VAZIO, source: 'live', semChefe: msg })
          return
        }
        if (!falhaPassageira(err)) {
          setState({ ...VAZIO, source: 'live', recusa: msg })
          return
        }
        const guardado =
          previo ??
          (await lerCacheMaisRecente<CaminhoesCarreteiro>(prefixoCaminhoes(obraId, obraSigaId)))
        if (cancelled) return
        setState(
          guardado
            ? { ...VAZIO, ...doGuardado(guardado, dt), error: msg }
            : { ...VAZIO, error: msg },
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [obraId, obraSigaId, dt])

  return state
}
