import { type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { formatDateTimeShort } from '@/lib/format/date'
import type { PlanoMesAMes } from '@/lib/orcamento/mes-a-mes'

/**
 * De onde vem a distribuição no tempo (o plano em edição ou, sem ele, a linha de base) e o aviso quando ela não
 * acompanha o plano: obra sem plano, plano nunca calculado ou plano que mudou depois do último cálculo.
 */
export function AvisoPlanoMesAMes({ plano }: { plano: PlanoMesAMes | null }): ReactNode {
  if (!plano)
    return (
      <p role="status" className="text-sm text-text-muted">
        <Badge variant="warn" className="mr-2">
          Sem plano
        </Badge>
        A obra ainda não tem plano: venda e custo ficam todos fora do plano. Monte o cronograma para
        distribuí-los nos meses.
      </p>
    )
  const doPlano = plano.linhaDeBase ? 'da linha de base' : 'do plano em edição'
  const oPlano = plano.linhaDeBase ? 'A linha de base' : 'O plano em edição'
  if (!plano.calculadoEm)
    return (
      <p role="status" className="text-sm text-text-muted">
        <Badge variant="warn" className="mr-2">
          Plano sem cálculo
        </Badge>
        {oPlano} “{plano.nome}” ainda não tem cálculo. Abra o cronograma para calcular e distribuir
        a venda e o custo nos meses.
      </p>
    )
  return (
    <p role="status" className="text-sm text-text-muted">
      {plano.desatualizado ? (
        <Badge variant="warn" className="mr-2">
          Plano mudou
        </Badge>
      ) : null}
      Meses {doPlano} “{plano.nome}”, com o cálculo de {formatDateTimeShort(plano.calculadoEm)}, aos
      preços de hoje do orçamento.
      {plano.desatualizado
        ? ' O plano mudou depois desse cálculo: abra o cronograma para recalcular.'
        : ''}
    </p>
  )
}
