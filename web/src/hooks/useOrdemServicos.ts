import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { lerTodas } from '@/lib/supabase/paginar'
import {
  compararPorMapa,
  montarMapaOrdem,
  type LinhaOrdemServico,
  type MapaOrdemServicos
} from '@/lib/orcamento/ordem-servicos'

const VAZIO: MapaOrdemServicos = { porItem: new Map(), porComposicao: new Map() }

type Comparador = <T>(
  id: (x: T) => string | null | undefined,
  codigo: (x: T) => string | null | undefined
) => (a: T, b: T) => number

export interface OrdemServicos extends MapaOrdemServicos {
  /** comparador pelo id do serviço (item `servico_grupo`), com o código como desempate */
  compararServico: Comparador
  /** comparador pela composição do catálogo (`servico.id`): a posição do primeiro serviço que a usa */
  compararComposicao: Comparador
}

/**
 * Ordem única dos serviços da obra (EAP ou manual, migração 0118) para as listas cujas linhas não trazem a ordem do
 * serviço — views do acompanhamento, agregados, catálogo de composições. A chave fica sob `['orcamento']`, então a
 * invalidação da cadeia do orçamento também a renova.
 */
export function useOrdemServicos(obraId: string | null | undefined): OrdemServicos {
  const { data = VAZIO } = useQuery({
    queryKey: ['orcamento', 'ordem-servicos', obraId],
    enabled: !!obraId,
    staleTime: 60_000,
    queryFn: async (): Promise<MapaOrdemServicos> => {
      const linhas = await lerTodas<LinhaOrdemServico>((de, ate) =>
        supabase
          .from('item_orcamentario')
          .select('id, servico_id, ordem')
          .eq('obra_id', obraId!)
          .eq('tipo', 'servico_grupo')
          .order('id')
          .range(de, ate)
      )
      return montarMapaOrdem(linhas)
    }
  })
  return {
    ...data,
    compararServico: (id, codigo) => compararPorMapa(data.porItem, id, codigo),
    compararComposicao: (id, codigo) => compararPorMapa(data.porComposicao, id, codigo)
  }
}
