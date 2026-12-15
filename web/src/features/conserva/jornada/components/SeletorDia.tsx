/** Seletor de um dia: anterior, próximo (até hoje), ir para uma data e o atalho de hoje. */
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { addDiasISO } from '@/lib/format/local-date'
import { rotuloDoDia } from '../calculo'

export function SeletorDia({
  dia,
  hoje,
  aoMudar
}: {
  dia: string
  hoje: string
  aoMudar: (dia: string) => void
}): ReactNode {
  const ehHoje = dia === hoje
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dia">
      <IconButton
        aria-label="Dia anterior"
        variant="ghost"
        onClick={() => aoMudar(addDiasISO(dia, -1))}
      >
        <ChevronLeft size={16} />
      </IconButton>
      <span
        className="tabular min-w-[9.5rem] text-center text-md font-semibold text-text"
        aria-live="polite"
      >
        {rotuloDoDia(dia)}
      </span>
      <IconButton
        aria-label="Próximo dia"
        variant="ghost"
        disabled={dia >= hoje}
        title={dia >= hoje ? 'A jornada de amanhã ainda não foi aberta' : undefined}
        onClick={() => aoMudar(addDiasISO(dia, 1))}
      >
        <ChevronRight size={16} />
      </IconButton>
      {ehHoje ? <Badge variant="accent">Hoje</Badge> : null}
      <Input
        type="date"
        aria-label="Ir para um dia"
        title="Ir para um dia"
        value={dia}
        max={hoje}
        onChange={(e) => e.target.value && aoMudar(e.target.value > hoje ? hoje : e.target.value)}
        className="h-7 w-36"
      />
      {!ehHoje ? (
        <Button size="sm" variant="ghost" onClick={() => aoMudar(hoje)}>
          Ir para hoje
        </Button>
      ) : null}
    </div>
  )
}
