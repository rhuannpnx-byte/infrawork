/** Seletor da semana (segunda a domingo): anterior, próxima, ir para a semana de uma data e o atalho da atual. */
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { momentoDaSemana, rotuloSemana, segundaDe, somarDias } from '../semana'

const ROTULO_MOMENTO = { passada: null, atual: 'Esta semana', futura: null } as const

export function SeletorSemana({
  inicio,
  hoje,
  aoMudar,
  ajuda
}: {
  inicio: string
  hoje: string
  aoMudar: (inicio: string) => void
  /** frase curta sobre a semana que a tela abre */
  ajuda?: string
}): ReactNode {
  const momento = momentoDaSemana(inicio, hoje)
  const proxima = somarDias(segundaDe(hoje), 7)
  const selo =
    ROTULO_MOMENTO[momento] ??
    (inicio === proxima ? 'Próxima semana' : momento === 'passada' ? 'Encerrada' : null)
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Semana">
      <IconButton
        aria-label="Semana anterior"
        variant="ghost"
        onClick={() => aoMudar(somarDias(inicio, -7))}
      >
        <ChevronLeft size={16} />
      </IconButton>
      <div className="min-w-[13rem] text-center">
        <span className="block text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
          Semana
        </span>
        <span className="tabular text-md font-semibold text-text" aria-live="polite">
          {rotuloSemana(inicio)}
        </span>
      </div>
      <IconButton
        aria-label="Próxima semana"
        variant="ghost"
        onClick={() => aoMudar(somarDias(inicio, 7))}
      >
        <ChevronRight size={16} />
      </IconButton>
      {selo ? <Badge variant={momento === 'atual' ? 'accent' : 'default'}>{selo}</Badge> : null}
      <Input
        type="date"
        aria-label="Ir para a semana de uma data"
        title="Ir para a semana de uma data"
        value={inicio}
        onChange={(e) => e.target.value && aoMudar(segundaDe(e.target.value))}
        className="h-7 w-36"
      />
      {momento !== 'atual' ? (
        <Button size="sm" variant="ghost" onClick={() => aoMudar(segundaDe(hoje))}>
          Ir para esta semana
        </Button>
      ) : null}
      {inicio !== proxima ? (
        <Button size="sm" variant="ghost" onClick={() => aoMudar(proxima)}>
          Ir para a próxima
        </Button>
      ) : null}
      {ajuda ? <span className="text-xs text-text-muted">{ajuda}</span> : null}
    </div>
  )
}
