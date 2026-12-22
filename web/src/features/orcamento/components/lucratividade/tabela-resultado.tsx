import { type ReactNode } from 'react'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { descreverAliquotas, type AliquotasTaxa } from '@/lib/orcamento/taxas'
import type { ResultadoValores } from '@/lib/orcamento/mes-a-mes'
import { cn } from '@/lib/utils'
import { TD_NUM, TH } from './tabela-comum'

/** Cabeçalho das tabelas de resultado: código, descrição, venda (com PI e PR), custo, taxas e lucro. */
export function CabecalhoResultado({
  descricao,
  aliquotas,
  comPr = false
}: {
  descricao: string
  aliquotas: AliquotasTaxa
  comPr?: boolean
}): ReactNode {
  return (
    <thead className="bg-bg-elevated border-b border-border-strong">
      <tr>
        <th scope="col" className={`${TH} text-left`}>
          Código
        </th>
        <th scope="col" className={`${TH} text-left`}>
          {descricao}
        </th>
        <th scope="col" className={`${TH} text-right`}>
          Venda
        </th>
        {comPr ? (
          <>
            <th
              scope="col"
              className={`${TH} text-right`}
              title="Venda a preços iniciais, antes dos reajustes"
            >
              Venda PI
            </th>
            <th
              scope="col"
              className={`${TH} text-right`}
              title="Parcela da venda que vem dos reajustes"
            >
              PR
            </th>
          </>
        ) : null}
        <th scope="col" className={`${TH} text-right`}>
          Custo
        </th>
        <th
          scope="col"
          className={`${TH} text-right`}
          title={`Taxa aplicada: ${descreverAliquotas(aliquotas)}`}
        >
          Taxas
        </th>
        <th scope="col" className={`${TH} text-right`}>
          Lucro (R$)
        </th>
        <th scope="col" className={`${TH} text-right`}>
          Lucro (%)
        </th>
      </tr>
    </thead>
  )
}

/**
 * As células de valor de uma linha. Com `pi` (só na visão por item, com reajuste), mostra a venda a preços iniciais
 * e o reajuste; `null` ainda carregando.
 */
export function CelulasResultado({
  v,
  forte = false,
  pi
}: {
  v: ResultadoValores
  forte?: boolean
  pi?: { valor: number | null }
}): ReactNode {
  const negativo = v.lucro < -0.004
  return (
    <>
      <td className={cn(TD_NUM, 'text-text', forte && 'font-semibold')}>{fmtBRL(v.venda)}</td>
      {pi ? (
        <>
          <td className={cn(TD_NUM, 'text-text-muted')}>
            {pi.valor !== null ? fmtBRL(pi.valor) : '…'}
          </td>
          <td className={cn(TD_NUM, 'text-text-muted')}>
            {pi.valor !== null ? fmtBRL(v.venda - pi.valor) : '…'}
          </td>
        </>
      ) : null}
      <td className={cn(TD_NUM, 'text-text-muted', forte && 'font-semibold text-text')}>
        {fmtBRL(v.custo)}
      </td>
      <td className={cn(TD_NUM, 'text-text-muted', forte && 'font-semibold text-text')}>
        {fmtBRL(v.taxas)}
      </td>
      <td className={cn(TD_NUM, 'font-semibold', negativo ? 'text-danger' : 'text-text')}>
        {fmtBRL(v.lucro)}
      </td>
      <td className={cn(TD_NUM, negativo ? 'text-danger' : 'text-text', forte && 'font-semibold')}>
        {v.margem !== null ? fmtPct2(v.margem) : '—'}
      </td>
    </>
  )
}

/** O aviso embaixo da tabela do ano: o que não cai em mês nenhum do plano. */
export function NotaForaDoPlano({ fora }: { fora: { venda: number; custo: number } }): ReactNode {
  if (fora.venda === 0 && fora.custo === 0) return null
  return (
    <p className="border-t border-border px-4 py-2.5 text-sm text-text-muted">
      Fora do plano: {fmtBRL(fora.venda)} de venda e {fmtBRL(fora.custo)} de custo não caem em
      nenhum mês do plano (serviço fora do cronograma, quantidade planejada menor que a do orçamento
      ou linha da planilha sem serviço). Somados aos anos, fecham com o orçamento inteiro.
    </p>
  )
}
