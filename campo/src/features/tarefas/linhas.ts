import { formatBR } from '@/lib/datas'
import { formatarQuantidade } from '@/lib/medida'
import type { LinhaDeProducao } from './regras'

type Lado = NonNullable<LinhaDeProducao['lado']>

/** "0,25 ha" */
export const quantidadeDaLinha = (l: Pick<LinhaDeProducao, 'quantidade' | 'unidade'>): string =>
  l.quantidade == null ? '' : `${formatarQuantidade(l.quantidade)} ${l.unidade ?? ''}`.trim()

const DIA_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/** "seg" (o dia da semana de uma data AAAA-MM-DD). */
export const diaCurto = (dia: string): string =>
  DIA_CURTO[new Date(`${dia}T00:00:00Z`).getUTCDay()] ?? ''

/**
 * O que identifica o lançamento na linha: o lado, o trator ou, sem eles, o dia. No trecho programado, que recebe
 * lançamentos em vários dias, o dia da semana vem na frente (`comDia`): "seg · Sul".
 */
export function rotuloDaLinha(
  l: Pick<LinhaDeProducao, 'lado' | 'equipamento' | 'dia'>,
  nomeDoLado: (lado: Lado) => string,
  comDia = false,
): string {
  const partes = [l.lado ? nomeDoLado(l.lado) : null, l.equipamento].filter((x): x is string => !!x)
  if (comDia) return [diaCurto(l.dia), ...partes].filter(Boolean).join(' · ')
  return partes.length ? partes.join(' · ') : formatBR(l.dia).slice(0, 5)
}

/** O avanço do trecho em texto: "1,5 de 3,4 ha", ou "1,5 ha" quando o trecho não tem quantidade prevista. */
export function textoDoAvanco(a: {
  previsto: number | null
  executado: number
  unidade: string | null
}): string {
  const un = a.unidade ? ` ${a.unidade}` : ''
  return a.previsto != null
    ? `${formatarQuantidade(a.executado)} de ${formatarQuantidade(a.previsto)}${un}`
    : `${formatarQuantidade(a.executado)}${un}`
}
