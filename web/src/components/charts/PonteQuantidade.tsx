import { type ReactNode } from 'react'
import { Ajuda } from '@/components/ui/ajuda'
import { cn } from '@/lib/utils'

export interface DegrauPonte {
  id: string
  rotulo: string
  valor: number
  /** nível (barra a partir de zero), passo (barra flutuante) ou neutro (diferença de régua, não é perda) */
  tipo: 'nivel' | 'passo' | 'neutro'
  /** texto do (i) do degrau */
  ajuda?: string
}

/**
 * Ponte em quantidade, na horizontal: cada nível é uma barra a partir de zero e cada passo flutua do ponto em que o
 * anterior parou. O último nível é o real. Os números vêm prontos: a soma dos passos fecha no real.
 */
export function PonteQuantidade({
  degraus,
  formatar,
  rotulo
}: {
  degraus: DegrauPonte[]
  formatar: (v: number) => string
  /** nome da ponte para o leitor de tela */
  rotulo: string
}): ReactNode {
  // onde cada degrau começa: o nível recomeça do zero; o passo parte de onde o anterior parou
  const inicios = degraus.map((_, i) =>
    degraus.slice(0, i).reduce((acc, x) => (x.tipo === 'nivel' ? x.valor : acc + x.valor), 0)
  )
  const linhas = degraus.map((d, i) => {
    if (d.tipo === 'nivel') return { d, de: 0, ate: d.valor, ultimo: i === degraus.length - 1 }
    const de = inicios[i]
    const fim = de + d.valor
    return { d, de: Math.min(de, fim), ate: Math.max(de, fim), ultimo: false }
  })
  const escala = Math.max(1e-9, ...linhas.map((l) => l.ate))
  const pct = (v: number): string => `${(Math.max(0, v) / escala) * 100}%`

  return (
    <table className="w-full border-collapse text-md" aria-label={rotulo} data-sem-ajuste="">
      <tbody>
        {linhas.map(({ d, de, ate, ultimo }) => {
          const nivel = d.tipo === 'nivel'
          const corValor = ultimo
            ? 'text-accent font-semibold'
            : nivel
              ? 'text-text'
              : d.tipo === 'neutro' || Math.abs(d.valor) < 1e-9
                ? 'text-text-muted'
                : d.valor < 0
                  ? 'text-danger'
                  : 'text-success'
          const barra = ultimo
            ? 'bg-accent'
            : nivel
              ? d.id === 'plano'
                ? 'border border-dashed border-text-muted'
                : 'border border-text-muted'
              : d.tipo === 'neutro'
                ? 'bg-border-strong'
                : d.valor < 0
                  ? 'bg-danger'
                  : 'bg-success'
          return (
            <tr key={d.id}>
              <th
                scope="row"
                className={cn(
                  'w-[11rem] py-1 pr-3 text-left font-normal whitespace-nowrap',
                  nivel ? 'text-text' : 'pl-4 text-text-muted'
                )}
              >
                <span className="inline-flex items-center gap-1">
                  {d.rotulo}
                  {d.ajuda ? <Ajuda titulo={d.rotulo}>{d.ajuda}</Ajuda> : null}
                </span>
              </th>
              <td className="py-1" aria-hidden>
                <div className="relative h-4">
                  <div
                    className={cn('absolute inset-y-0', barra)}
                    style={{
                      left: pct(de),
                      width: `max(2px, calc(${pct(ate)} - ${pct(de)}))`
                    }}
                  />
                </div>
              </td>
              <td className={cn('w-[5.5rem] py-1 pl-3 text-right tabular', corValor)}>
                {!nivel && d.valor > 0 ? '+' : ''}
                {formatar(d.valor)}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
