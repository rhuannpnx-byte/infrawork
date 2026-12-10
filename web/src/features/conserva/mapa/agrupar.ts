/**
 * Listas do diagrama da rodovia:
 *  - os pontos com mais repetição: as faixas × lados com mais lançamentos (ou mais quantidade numa unidade), a
 *    reincidência dos remendos por km;
 *  - os pontos de demanda agrupados: os itens pendentes do mesmo local em ordem ao longo da rodovia, juntos enquanto
 *    a distância até o anterior não passa do limite (ex.: 2 km), para atender vários numa ida só.
 */
import type { Lado } from '@/types/conserva'
import type { ConservaMapa, ConservaMapaCelula, ConservaMapaFaixa } from '@/types/conserva-mapa'
import { quantidadeNaUnidade } from './escala'

export interface PontoRepetido {
  faixa: ConservaMapaFaixa
  celula: ConservaMapaCelula
  lancamentos: number
  /** na unidade pedida (null quando a lista é por lançamentos) */
  quantidade: number | null
}

/** As faixas × lados com mais repetição (empate: a outra medida, depois o km). */
export function pontosMaisRepetidos(
  mapa: Pick<ConservaMapa, 'faixas'>,
  criterio: 'lancamentos' | 'quantidade',
  unidade: string | null = null,
  limite = 10
): PontoRepetido[] {
  const out: PontoRepetido[] = []
  for (const faixa of mapa.faixas)
    for (const celula of faixa.lados) {
      const q = unidade != null ? quantidadeNaUnidade(celula, unidade) : null
      if (criterio === 'lancamentos' ? celula.lancamentos > 0 : (q ?? 0) > 0)
        out.push({ faixa, celula, lancamentos: celula.lancamentos, quantidade: q })
    }
  return out
    .sort((a, b) =>
      criterio === 'lancamentos'
        ? b.lancamentos - a.lancamentos ||
          (b.quantidade ?? 0) - (a.quantidade ?? 0) ||
          a.faixa.ordem - b.faixa.ordem
        : (b.quantidade ?? 0) - (a.quantidade ?? 0) ||
          b.lancamentos - a.lancamentos ||
          a.faixa.ordem - b.faixa.ordem
    )
    .slice(0, limite)
}

/** Um item de demanda pendente com posição no local. */
export interface PontoDemanda {
  id: string
  /** metros internos do local (início; sem fim = um ponto) */
  posicao_inicio_m: number
  posicao_fim_m: number | null
  lado: Lado | null
  elemento: string | null
  acao: string | null
  tipo_nome: string
  numero: string
  prazo_efetivo: string | null
  vencido: boolean | null
}

export interface GrupoDemandas {
  inicio_m: number
  fim_m: number
  itens: PontoDemanda[]
  lados: Lado[]
  vencidos: number
  /** o menor prazo entre os itens */
  prazo: string | null
  /** o que mais aparece (elemento ou ação), com a contagem */
  oQue: [string, number][]
  /** as demandas (tipo e número) dos itens */
  demandas: string[]
}

const fimDe = (p: PontoDemanda): number =>
  Math.max(p.posicao_inicio_m, p.posicao_fim_m ?? p.posicao_inicio_m)
const iniDe = (p: PontoDemanda): number =>
  Math.min(p.posicao_inicio_m, p.posicao_fim_m ?? p.posicao_inicio_m)

/**
 * Os itens em grupos ao longo da rodovia: entram no grupo enquanto o começo do item fica a no máximo
 * `distanciaMaxM` do fim do grupo. Em ordem do número de itens (o grupo maior primeiro), depois do km.
 */
export function agruparDemandas(
  itens: readonly PontoDemanda[],
  distanciaMaxM: number
): GrupoDemandas[] {
  const ord = [...itens].sort((a, b) => iniDe(a) - iniDe(b) || fimDe(a) - fimDe(b))
  const grupos: { ini: number; fim: number; itens: PontoDemanda[] }[] = []
  for (const p of ord) {
    const g = grupos[grupos.length - 1]
    if (g && iniDe(p) - g.fim <= distanciaMaxM + 1e-6) {
      g.itens.push(p)
      g.fim = Math.max(g.fim, fimDe(p))
    } else grupos.push({ ini: iniDe(p), fim: fimDe(p), itens: [p] })
  }
  return grupos
    .map((g) => {
      const conta = new Map<string, number>()
      for (const p of g.itens) {
        const k = (p.elemento ?? p.acao ?? '').trim()
        if (k) conta.set(k, (conta.get(k) ?? 0) + 1)
      }
      const prazos = g.itens
        .map((p) => p.prazo_efetivo)
        .filter((x): x is string => !!x)
        .sort()
      return {
        inicio_m: g.ini,
        fim_m: g.fim,
        itens: g.itens,
        lados: [...new Set(g.itens.map((p) => p.lado).filter((l): l is Lado => !!l))],
        vencidos: g.itens.filter((p) => p.vencido).length,
        prazo: prazos[0] ?? null,
        oQue: [...conta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
        demandas: [...new Set(g.itens.map((p) => `${p.tipo_nome} ${p.numero}`))]
      }
    })
    .sort((a, b) => b.itens.length - a.itens.length || a.inicio_m - b.inicio_m)
}

/** A faixa do mapa em que a posição cai (a última faixa fecha no fim do local). */
export function faixaDaPosicao(
  faixas: readonly ConservaMapaFaixa[],
  posicaoM: number
): ConservaMapaFaixa | null {
  return (
    faixas.find(
      (f, i) =>
        posicaoM >= Number(f.posicao_inicio_m) &&
        (posicaoM < Number(f.posicao_fim_m) ||
          (i === faixas.length - 1 && posicaoM <= Number(f.posicao_fim_m)))
    ) ?? null
  )
}
