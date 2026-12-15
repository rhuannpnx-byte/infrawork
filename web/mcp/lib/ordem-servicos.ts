import { montarMapaOrdem, type MapaOrdemServicos } from '@/lib/orcamento/ordem-servicos'
import { eq, ler } from './banco'

/** Ordem única dos serviços da obra (id do serviço → posição; composição → posição do primeiro serviço que a usa). */
export async function ordemDosServicos(obraId: string): Promise<MapaOrdemServicos> {
  const linhas = await ler<{ id: string; servico_id: string | null; ordem: number | null }>(
    'item_orcamentario',
    {
      colunas: 'id, servico_id, ordem',
      filtros: [eq('obra_id', obraId), eq('tipo', 'servico_grupo')]
    }
  )
  return montarMapaOrdem(linhas)
}
