/**
 * Indireto × planilha orçamentária: só o indireto ligado a um serviço da planilha (agrupador com indireto_id) entra
 * no custo e no lucro da obra (migração 0090, a mesma regra da vw_orcamento_consolidado e do recalcular_orcamento).
 * As respostas do MCP marcam o vínculo item a item, para a IA não somar o indireto solto ao custo.
 */
import { compararCodigo } from '@/lib/ordenar-codigo'
import { eq, ler } from './banco'

export const REGRA_LUCRO =
  'Lucro = venda − custo da planilha − taxas, com taxas = venda × % sobre a venda + custo da planilha × % sobre o ' +
  'custo (da taxa vigente). O custo da planilha é o custo dos serviços (agrupadores) e já ' +
  'inclui o indireto ligado a um serviço (agrupador com indireto_id). O indireto lançado sem ligação com a planilha ' +
  'não entra no custo nem no lucro: não some nem subtraia esse valor, ele só aparece como aviso.'

/** Arredonda para centavos. */
export const reais = (v: unknown): number => Math.round(Number(v ?? 0) * 100) / 100

interface ItemIndireto {
  id: string
  codigo: string | null
  descricao: string | null
  valor_total: number | string | null
  distribuicao_perc: number | string | null
}

interface ServicoComIndireto {
  indireto_id: string
  codigo: string | null
  descricao: string | null
  custo_total_calc: number | string | null
}

/** Serviços da planilha ligados a um item de indireto. */
export function servicosComIndireto(obraId: string): Promise<ServicoComIndireto[]> {
  return ler<ServicoComIndireto>('item_orcamentario', {
    colunas: 'indireto_id, codigo, descricao, custo_total_calc',
    filtros: [eq('obra_id', obraId), { coluna: 'indireto_id', op: 'not_is', valor: null }]
  })
}

/**
 * Marca cada item de indireto: ligado à planilha (com os serviços e o custo que eles levam ao orçamento) ou solto
 * (valor na obra = valor total × distribuição, que não entra no lucro). Devolve também os dois totais.
 */
export function marcarVinculo<T extends ItemIndireto>(itens: T[], servicos: ServicoComIndireto[]) {
  const porIndireto = new Map<string, ServicoComIndireto[]>()
  for (const s of servicos)
    porIndireto.set(s.indireto_id, [...(porIndireto.get(s.indireto_id) ?? []), s])
  const marcados = [...itens]
    .sort((x, y) => compararCodigo(x.codigo ?? '', y.codigo ?? ''))
    .map((i) => {
      const ligados = porIndireto.get(i.id) ?? []
      const ligado = ligados.length > 0
      return {
        ...i,
        ligado_a_planilha: ligado,
        entra_no_lucro: ligado,
        servicos_da_planilha: ligados.map((s) => s.codigo ?? s.descricao ?? ''),
        custo_na_planilha: ligado
          ? reais(ligados.reduce((t, s) => t + Number(s.custo_total_calc ?? 0), 0))
          : 0,
        valor_na_obra: reais(Number(i.valor_total ?? 0) * Number(i.distribuicao_perc ?? 1))
      }
    })
  return {
    regra: REGRA_LUCRO,
    totais: {
      ligado_a_planilha: reais(servicos.reduce((t, s) => t + Number(s.custo_total_calc ?? 0), 0)),
      sem_ligacao_fora_do_lucro: reais(
        marcados.filter((i) => !i.ligado_a_planilha).reduce((t, i) => t + i.valor_na_obra, 0)
      )
    },
    itens: marcados
  }
}
