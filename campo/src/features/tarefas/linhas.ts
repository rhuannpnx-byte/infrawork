import { formatBR } from '@/lib/datas'
import { formatarQuantidade } from '@/lib/medida'
import type { LinhaDeProducao } from './regras'

type Lado = NonNullable<LinhaDeProducao['lado']>

/** "0,25 ha" */
export const quantidadeDaLinha = (l: Pick<LinhaDeProducao, 'quantidade' | 'unidade'>): string =>
  l.quantidade == null ? '' : `${formatarQuantidade(l.quantidade)} ${l.unidade ?? ''}`.trim()

/** O que identifica o lançamento na linha: o lado, o trator ou, sem eles, o dia. */
export function rotuloDaLinha(
  l: Pick<LinhaDeProducao, 'lado' | 'equipamento' | 'dia'>,
  nomeDoLado: (lado: Lado) => string,
): string {
  const partes = [l.lado ? nomeDoLado(l.lado) : null, l.equipamento].filter((x): x is string => !!x)
  return partes.length ? partes.join(' · ') : formatBR(l.dia).slice(0, 5)
}
