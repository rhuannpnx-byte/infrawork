import { useMemo } from 'react'
import { useParteDoPacote } from '@/core/offline/usePacotes'
import {
  PARTE_BASE,
  PARTE_CAMINHOES,
  caminhoesDaObra,
  type BaseDoPacoteCarreteiro,
  type CaminhaoDoPacote,
} from './pacoteCarreteiro'
import type { ChefeSiga } from './tipos'

/**
 * Chefe da ficha e caminhões que podem lançar na obra do SIGA.
 *
 * Regra do SIGA (resolvida no servidor ao montar o pacote): o chefe é o do projeto da obra NA DATA (histórico), e os
 * caminhões são os que ele recebeu por transferência vigente: os de terceiro, com contrato de carreteiro vigente, e
 * os da frota própria (contrato de locação e de produção no mês), que vêm com `proprio: true`. Obra sem chefe na
 * data bloqueia, com a mensagem do SIGA.
 *
 * Aqui a lista é a do pacote guardado no aparelho, seja qual for a data da ficha: `cacheDt` diz de que dia ela é
 * quando não é o da ficha. Vínculo e contrato são conferidos de novo no envio.
 */
export interface CaminhoesCarreteiroState {
  loading: boolean
  /** há lista guardada para esta obra */
  tem: boolean
  /** dia (YYYY-MM-DD) a que a lista guardada se refere, quando não é o da ficha */
  cacheDt: string | null
  chefe: ChefeSiga | null
  caminhoes: CaminhaoDoPacote[]
  /** mensagem do SIGA quando a obra não tem chefe na data (bloqueia) */
  semChefe: string | null
  /** o servidor não deixa o usuário lançar nesta obra */
  recusa: string | null
}

const VAZIO: CaminhoesCarreteiroState = {
  loading: false,
  tem: false,
  cacheDt: null,
  chefe: null,
  caminhoes: [],
  semChefe: null,
  recusa: null,
}

export function useCaminhoesCarreteiro(
  obraId: string | null | undefined,
  obraSigaId: number | null | undefined,
  dt: string,
): CaminhoesCarreteiroState {
  const ativo = !!obraId && obraSigaId != null
  const base = useParteDoPacote<BaseDoPacoteCarreteiro>(obraId, 'carreteiro', PARTE_BASE, ativo)
  const caminhoes = useParteDoPacote<CaminhaoDoPacote[]>(
    obraId,
    'carreteiro',
    PARTE_CAMINHOES,
    ativo,
  )
  return useMemo(() => {
    if (!ativo || obraSigaId == null) return VAZIO
    if (base === undefined || caminhoes === undefined) return { ...VAZIO, loading: true }
    if (!base) return VAZIO
    const r = caminhoesDaObra(base, caminhoes ?? [], obraSigaId, dt)
    return {
      loading: false,
      tem: r.naLista,
      cacheDt: r.naLista && base.dt !== dt ? base.dt : null,
      chefe: r.chefe,
      caminhoes: r.caminhoes,
      semChefe: r.semChefe,
      recusa: r.recusa,
    }
  }, [ativo, base, caminhoes, obraSigaId, dt])
}

/** O caminhão da ficha, do pacote guardado. `undefined` enquanto lê; `null` = não está nele. */
export function useCaminhaoDoPacote(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
): CaminhaoDoPacote | null | undefined {
  const caminhoes = useParteDoPacote<CaminhaoDoPacote[]>(
    obraId,
    'carreteiro',
    PARTE_CAMINHOES,
    mveId != null,
  )
  return useMemo(
    () =>
      caminhoes === undefined ? undefined : ((caminhoes ?? []).find((c) => c.id === mveId) ?? null),
    [caminhoes, mveId],
  )
}
