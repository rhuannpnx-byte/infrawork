import { type ReactNode } from 'react'
import { Ajuda } from './ajuda'
import { BarraAvanco } from './indicador'
import { cn } from '@/lib/utils'

export type TomPar = 'success' | 'warn' | 'danger' | 'accent' | 'muted'

const TINTA: Record<TomPar, string> = {
  success: 'text-success',
  warn: 'text-warn',
  danger: 'text-danger',
  accent: 'text-accent',
  muted: 'text-text-muted'
}

/** Título da coluna de números de um grupo de linhas ("real | previsto", "real | meta"). */
export function CabecalhoPar({ children }: { children: ReactNode }): ReactNode {
  return <p className="text-right text-xs text-text-dim">{children}</p>
}

/**
 * Uma linha "real | referência": o rótulo com o (i), a barra com o traço da referência e o par de números, com a
 * quantidade embaixo. Os valores da barra são frações (0–1) da mesma escala; o traço é a referência.
 */
export function LinhaPar({
  rotulo,
  ajuda,
  barra,
  marca,
  rotuloMarca,
  real,
  referencia,
  apoio,
  tom = 'accent',
  className
}: {
  rotulo: string
  /** Texto do (i). */
  ajuda?: ReactNode
  /** O real na barra (0–1). */
  barra: number
  /** O traço da referência (0–1); nulo esconde. */
  marca?: number | null
  rotuloMarca?: string
  /** O número principal do real ("34%", "871"). */
  real: string
  /** O número principal da referência; nulo mostra "—". */
  referencia: string | null
  /** A linha de baixo ("43,9 | 84,0 mil m³"). */
  apoio?: ReactNode
  tom?: TomPar
  className?: string
}): ReactNode {
  return (
    <div
      className={cn(
        // estreito: rótulo e números em cima, a barra embaixo; a partir de 640 px, os três lado a lado
        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-1.5',
        'sm:grid-cols-[minmax(7.5rem,9.5rem)_minmax(4rem,1fr)_auto]',
        className
      )}
    >
      <span className="col-start-1 row-start-1 flex items-center gap-1 text-md text-text">
        {rotulo}
        {ajuda ? <Ajuda titulo={rotulo}>{ajuda}</Ajuda> : null}
      </span>
      <BarraAvanco
        valor={barra}
        marca={marca}
        rotuloMarca={rotuloMarca}
        tom={tom === 'muted' ? 'accent' : tom}
        className="col-span-2 row-start-2 h-3 sm:col-span-1 sm:col-start-2 sm:row-start-1"
      />
      <span className="col-start-2 row-start-1 flex flex-col items-end leading-tight sm:col-start-3 sm:min-w-[8.5rem]">
        <span className="tabular text-xl">
          <span className={cn('font-semibold', TINTA[tom])}>{real}</span>
          <span className="mx-1.5 text-text-dim" aria-hidden>
            |
          </span>
          <span className="sr-only"> de </span>
          <span className="text-text">{referencia ?? '—'}</span>
        </span>
        {apoio ? <span className="tabular text-sm text-text-muted">{apoio}</span> : null}
      </span>
    </div>
  )
}
