import { useMemo } from 'react'
import { servicosDoCaminhaoNaData, servicosNaData } from './pacoteCarreteiro'
import type { ServicoCarreteiro } from './tipos'
import { useCaminhaoDoPacote } from './useCaminhoesCarreteiro'

/**
 * Serviços que o caminhão pode lançar na data: os dos itens de contrato de carreteiro vigentes nela (a mesma regra
 * com que o SIGA aceita a viagem). Cada serviço vem com o item de contrato, a garantia, o preço e as datas: a prévia
 * de produção e de valor funciona sem sinal, e o servidor recalcula no envio.
 *
 * A lista é montada no aparelho, dos itens de contrato do caminhão guardados no pacote (com a vigência): vale para
 * a data da ficha, mesmo que o pacote seja de outro dia. Serviço inativo nunca aparece. Caminhão que não está no
 * pacote não tem lista (não oferece serviço que o servidor recusaria).
 */
export interface ServicosCarreteiroState {
  servicos: ServicoCarreteiro[]
  loading: boolean
  /** o caminhão está no pacote guardado */
  tem: boolean
}

export function useServicosCarreteiro(
  obraId: string | null | undefined,
  mveId: number | null | undefined,
  dt: string,
): ServicosCarreteiroState {
  const caminhao = useCaminhaoDoPacote(obraId, mveId)
  return useMemo(() => {
    if (!obraId || mveId == null) return { servicos: [], loading: false, tem: false }
    if (caminhao === undefined) return { servicos: [], loading: true, tem: false }
    if (!caminhao) return { servicos: [], loading: false, tem: false }
    return {
      servicos: servicosNaData(servicosDoCaminhaoNaData(caminhao, dt), dt),
      loading: false,
      tem: true,
    }
  }, [obraId, mveId, caminhao, dt])
}
