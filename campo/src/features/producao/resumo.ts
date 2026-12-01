import type { ApontamentoDraft } from './producaoStore'
import type { LocalDto } from '@/types/dtos'
import { formatNumero } from '@/lib/datas'
import { kmParaLer } from '@/lib/estaca'
import { nomeDaFaixa } from '@/lib/frentes'

/** "BR-060 · km 190,020 → km 190,260 · Norte · 4 m · 1ª faixa": onde e como foi o lançamento. */
export function resumoDoLancamento(
  item: Pick<
    ApontamentoDraft,
    | 'localNome'
    | 'estacaInicial'
    | 'estacaFinal'
    | 'posicaoInicioM'
    | 'posicaoFimM'
    | 'ladoNome'
    | 'faixa'
    | 'larguraM'
    | 'comprimentoM'
    | 'espessuraM'
  >,
  local: LocalDto | null,
): string[] {
  const km =
    local?.tipo === 'eixo' && item.posicaoInicioM != null
      ? item.posicaoFimM != null && item.posicaoFimM !== item.posicaoInicioM
        ? `${kmParaLer(local, item.posicaoInicioM)} → ${kmParaLer(local, item.posicaoFimM)}`
        : kmParaLer(local, item.posicaoInicioM)
      : item.estacaInicial && item.estacaFinal
        ? `${item.estacaInicial} – ${item.estacaFinal}`
        : null
  const n = (v: number) => formatNumero(v, 4)
  const dimensoes =
    item.comprimentoM != null && item.larguraM != null && item.espessuraM != null
      ? `${n(item.comprimentoM)} × ${n(item.larguraM)} × ${n(item.espessuraM)} m`
      : item.larguraM != null
        ? `largura ${n(item.larguraM)} m`
        : null
  return [
    local?.nome ?? item.localNome,
    km,
    item.ladoNome ?? null,
    nomeDaFaixa(item.faixa),
    dimensoes,
  ].filter((x): x is string => !!x)
}
