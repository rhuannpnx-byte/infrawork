import { type ReactNode } from 'react'
import { formatNumber } from '@/lib/format/number'
import { fmtPct2 } from '@/lib/money'
import type { ColunaGrade, GradeMesAMes, LinhaGrade } from '@/lib/orcamento/mes-a-mes'
import { cn } from '@/lib/utils'
import { TH } from './tabela-comum'

function fundoDaColuna(c: ColunaGrade): string | false {
  return (c.tipo === 'ano' || c.tipo === 'total') && 'bg-bg-elevated'
}

function Celula({
  l,
  c,
  vermelhoSeNegativo
}: {
  l: LinhaGrade
  c: ColunaGrade
  vermelhoSeNegativo: boolean
}): ReactNode {
  const v = l.valores[c.chave]
  const negativo = vermelhoSeNegativo && typeof v === 'number' && v < -0.004
  const vazio = v === null || v === undefined || Math.abs(v) < 0.005
  const texto =
    v === null || v === undefined
      ? '—'
      : l.tipo === 'pct'
        ? fmtPct2(v)
        : vazio
          ? '—'
          : formatNumber(v, 2)
  return (
    <td
      className={cn(
        'border-b border-border px-3 py-1.5 text-right whitespace-nowrap',
        fundoDaColuna(c),
        vazio
          ? 'text-text-dim'
          : negativo
            ? 'text-danger'
            : c.tipo === 'fora'
              ? 'text-text-muted'
              : 'text-text',
        (l.tipo !== 'valor' || c.tipo === 'ano' || c.tipo === 'total') && 'font-semibold'
      )}
    >
      {texto}
    </td>
  )
}

/**
 * A grade mês a mês: primeira coluna e cabeçalho fixos, os meses, o total de cada ano, o fora do plano e o total.
 * Linha de seção sem valores; subtotal e destaque em negrito com a borda de cima.
 */
export function TabelaGrade({
  grade,
  rotuloRegiao,
  primeiraColuna,
  vermelhoSeNegativo
}: {
  grade: GradeMesAMes
  rotuloRegiao: string
  primeiraColuna: string
  /** as linhas em que o valor negativo sai em vermelho (lucro, resultado) */
  vermelhoSeNegativo: (l: LinhaGrade) => boolean
}): ReactNode {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={rotuloRegiao}
      className="max-h-[70vh] overflow-auto border-t border-border"
    >
      <table className="min-w-full border-separate border-spacing-0 text-sm tabular">
        <thead className="sticky top-0 z-20">
          <tr>
            <th
              scope="col"
              className={cn(
                TH,
                'sticky left-0 z-30 min-w-56 border-b border-border-strong bg-bg-elevated text-left'
              )}
            >
              {primeiraColuna}
            </th>
            {grade.colunas.map((c) => (
              <th
                key={c.chave}
                scope="col"
                className={cn(
                  TH,
                  'border-b border-border-strong bg-bg-elevated text-right',
                  c.tipo !== 'mes' && 'text-text-muted'
                )}
              >
                {c.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grade.linhas.map((l) =>
            l.tipo === 'secao' ? (
              <tr key={l.chave}>
                <th
                  scope="rowgroup"
                  className="sticky left-0 z-10 border-b border-border bg-bg-panel px-3 pb-1 pt-3 text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim"
                >
                  {l.rotulo}
                </th>
                <td colSpan={grade.colunas.length} className="border-b border-border bg-bg-panel" />
              </tr>
            ) : (
              <tr
                key={l.chave}
                className={cn(
                  (l.tipo === 'subtotal' || l.tipo === 'destaque') &&
                    '[&>*]:border-t [&>*]:border-border-strong'
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    'sticky left-0 z-10 whitespace-nowrap border-b border-border bg-bg-panel py-1.5 pr-3 text-left',
                    l.tipo === 'valor'
                      ? 'pl-6 font-normal text-text'
                      : 'pl-3 font-semibold text-text'
                  )}
                >
                  {l.rotulo}
                </th>
                {grade.colunas.map((c) => (
                  <Celula key={c.chave} l={l} c={c} vermelhoSeNegativo={vermelhoSeNegativo(l)} />
                ))}
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  )
}
