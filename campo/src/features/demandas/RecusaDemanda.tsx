import { Button } from '@/core/ui/Button'
import type { OutDemanda } from '@/core/db/entities'
import { descartarRecusa, tentarDeNovo } from './demandaRepo'

/** O envio recusado: o item, o motivo do servidor, e o que fazer (abrir, tentar de novo, descartar). */
export function RecusaDemanda({ registro, onAbrir }: { registro: OutDemanda; onAbrir?: () => void }) {
  return (
    <div className="rounded-md border border-bad/50 bg-bad/10 p-3" data-testid="recusa-demanda">
      <p className="tabular text-sm font-semibold text-on-surface">{registro.rotulo}</p>
      {registro.resumo && <p className="text-xs text-on-surface-dim">{registro.resumo}</p>}
      <p className="mt-1 text-sm text-bad">
        {registro.situacao === 'atendido' ? 'Atendimento' : 'Início do atendimento'} recusado:{' '}
        {registro.failureReason ?? 'recusado pelo servidor'}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {onAbrir && (
          <Button variant="outline" size="sm" onClick={onAbrir}>
            Abrir o item
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => void tentarDeNovo(registro.id)}>
          Tentar de novo
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void descartarRecusa(registro.id)}>
          Descartar
        </Button>
      </div>
    </div>
  )
}
