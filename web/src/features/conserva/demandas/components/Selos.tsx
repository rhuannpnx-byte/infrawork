/** Selos da situação (item e demanda) e o prazo com a contagem regressiva. */
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { rotuloDemandaItemSituacao, rotuloDemandaSituacao } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { DemandaItemSituacao, DemandaSituacao } from '@/types/demandas'
import { contagemRegressiva, estadoPrazo, pendente, prazoBR } from '../prazo'

const VARIANTE_ITEM: Record<DemandaItemSituacao, 'default' | 'accent' | 'success' | 'outline'> = {
  aberto: 'default',
  em_atendimento: 'accent',
  atendido: 'success',
  cancelado: 'outline'
}
const VARIANTE_DEMANDA: Record<DemandaSituacao, 'default' | 'accent' | 'success' | 'outline'> = {
  aberta: 'default',
  em_atendimento: 'accent',
  atendida: 'success',
  cancelada: 'outline'
}

export function SeloItem({ situacao }: { situacao: DemandaItemSituacao }): ReactNode {
  return <Badge variant={VARIANTE_ITEM[situacao]}>{rotuloDemandaItemSituacao(situacao)}</Badge>
}

export function SeloDemanda({ situacao }: { situacao: DemandaSituacao }): ReactNode {
  return <Badge variant={VARIANTE_DEMANDA[situacao]}>{rotuloDemandaSituacao(situacao)}</Badge>
}

/** O prazo ("30/10/2026") e, no pendente, a contagem regressiva colorida; no atendido, se foi fora do prazo. */
export function Prazo({
  item,
  agora,
  className
}: {
  item: {
    situacao: DemandaItemSituacao
    prazo_efetivo: string | null
    atendido_em: string | null
    fotos_correcao: number
  }
  agora: number
  className?: string
}): ReactNode {
  if (!item.prazo_efetivo) return <span className="text-text-dim">Sem prazo</span>
  const e = estadoPrazo(item, agora)
  const cont = pendente(item.situacao) ? contagemRegressiva(item.prazo_efetivo, agora) : null
  return (
    <span className={cn('flex flex-col', className)}>
      <span className="tabular text-text">{prazoBR(item.prazo_efetivo)}</span>
      {cont ? (
        <span
          className={cn(
            'text-xs font-medium',
            e === 'vencido' ? 'text-danger' : e === 'vencendo' ? 'text-warn' : 'text-text-muted'
          )}
        >
          {cont}
        </span>
      ) : e === 'atendido_fora' ? (
        <span className="text-xs font-medium text-warn">atendido fora do prazo</span>
      ) : null}
    </span>
  )
}
