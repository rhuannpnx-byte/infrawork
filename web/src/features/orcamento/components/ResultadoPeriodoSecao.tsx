import { type ReactNode, useState } from 'react'
import { Secao } from '@/components/ui/secao'
import { EstadoConsulta } from '@/components/ui/estado'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { useResultadoPeriodo } from '@/features/acompanhamento/hooks/valor-agregado'
import { janelaEfetiva } from '@/features/acompanhamento/stores/valor-agregado-filtros'
import type { ResultadoValores } from '@/features/acompanhamento/lib/valor-agregado-calc'
import { fmtDataBR } from '@/features/planejamento/lib/dates'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import type { AliquotasTaxa } from '@/lib/orcamento/taxas'
import { cn } from '@/lib/utils'

const TH = 'px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

interface Linha {
  chave: keyof Omit<ResultadoValores, 'margem'>
  rotulo: string
  destaque?: boolean
}

const LINHAS: Linha[] = [
  { chave: 'venda', rotulo: 'Venda' },
  { chave: 'custo_direto', rotulo: 'Custo direto' },
  { chave: 'custo_indireto', rotulo: 'Custo indireto' },
  { chave: 'taxas', rotulo: 'Taxas' },
  { chave: 'lucro', rotulo: 'Lucro', destaque: true }
]

/**
 * Lucratividade de um intervalo de datas: o previsto pela linha de base vigente e o executado pela produção
 * lançada, ambos a preço de venda, com os custos, as taxas e o lucro do período.
 */
export function ResultadoPeriodoSecao({
  obraId,
  aliquotas
}: {
  obraId: string
  aliquotas: AliquotasTaxa
}): ReactNode {
  const [rawDe, setRawDe] = useState<string | null>(null)
  const [rawAte, setRawAte] = useState<string | null>(null)
  const { de, ate } = janelaEfetiva(rawDe, rawAte)
  const consulta = useResultadoPeriodo(obraId, { de, ate, aliquotas })
  const r = consulta.resultado
  const parcial = r ? r.executado_ate < ate : false

  return (
    <Secao
      titulo="Resultado por período"
      nota="Previsto pela linha de base vigente e executado pela produção lançada"
      semRecuo
      acoes={
        <DateRangePopover
          from={rawDe}
          to={rawAte}
          onChange={(d, a) => {
            setRawDe(d)
            setRawAte(a)
          }}
          placeholder="Mês atual"
        />
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="o resultado do período"
        vazio={consulta.semBaseline || !r}
        textoVazio="Sem linha de base vigente. Trave um plano como linha de base e torne-o vigente para ver o previsto e o executado do período."
        className="px-4"
      >
        {r ? (
          <>
            <p className="px-4 pb-2 text-xs text-text-muted">
              {fmtDataBR(de)} a {fmtDataBR(ate)}
              {parcial
                ? ` · o executado conta até ${fmtDataBR(r.executado_ate)}, o previsto até o fim do período`
                : ''}
              {consulta.referenciaProvisoria
                ? ' · replanejamento em andamento: o previsto usa a última linha de base vigente'
                : ''}
            </p>
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabela do resultado por período"
              className="overflow-x-auto border-t border-border"
            >
              <table className="w-full text-sm tabular">
                <thead className="bg-bg-elevated border-b border-border-strong">
                  <tr>
                    <th scope="col" className={`${TH} text-left`}>
                      Período
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Previsto
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Executado
                    </th>
                    <th scope="col" className={`${TH} text-right`}>
                      Diferença
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {LINHAS.map((l) => {
                    const prev = r.previsto[l.chave]
                    const exec = r.executado[l.chave]
                    const dif = exec - prev
                    return (
                      <tr key={l.chave} className="border-b border-border">
                        <th
                          scope="row"
                          className={cn(
                            'px-3 py-2 text-left font-normal text-text',
                            l.destaque && 'font-semibold'
                          )}
                        >
                          {l.rotulo}
                        </th>
                        <td
                          className={cn(
                            'px-3 py-2 text-right whitespace-nowrap',
                            l.destaque && prev < 0 ? 'text-danger font-semibold' : 'text-text',
                            l.destaque && 'font-semibold'
                          )}
                        >
                          {fmtBRL(prev)}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2 text-right whitespace-nowrap',
                            l.destaque && exec < 0 ? 'text-danger' : 'text-text',
                            l.destaque && 'font-semibold'
                          )}
                        >
                          {fmtBRL(exec)}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2 text-right whitespace-nowrap',
                            l.destaque && dif < 0 ? 'text-danger' : 'text-text-muted'
                          )}
                        >
                          {fmtBRL(dif)}
                        </td>
                      </tr>
                    )
                  })}
                  <tr>
                    <th scope="row" className="px-3 py-2 text-left font-normal text-text">
                      Margem
                    </th>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-text">
                      {r.previsto.margem !== null ? fmtPct2(r.previsto.margem) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-text">
                      {r.executado.margem !== null ? fmtPct2(r.executado.margem) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-text-muted">
                      {r.previsto.margem !== null && r.executado.margem !== null
                        ? fmtPct2(r.executado.margem - r.previsto.margem).replace('%', ' p.p.')
                        : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
