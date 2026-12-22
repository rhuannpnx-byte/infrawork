import { useMemo, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { fmtBRL } from '@/lib/money'
import { porServico, type MesAMesDados, type Recorte } from '@/lib/orcamento/mes-a-mes'
import { contar } from '@/lib/rotulos'
import { CabecalhoResultado, CelulasResultado, NotaForaDoPlano } from './tabela-resultado'

/**
 * Venda, custo, taxas e lucro de cada serviço do orçamento (os do cronograma) no recorte: a venda ligada ao serviço
 * contra o custo dele, sem o rateio da planilha. Marca o serviço com venda e sem custo (a margem aparece cheia) e o
 * que não está no cronograma.
 */
export function TabelaPorServico({
  dados,
  recorte
}: {
  dados: MesAMesDados
  recorte: Recorte
}): ReactNode {
  const r = useMemo(() => porServico(dados, recorte), [dados, recorte])

  if (r.linhas.length === 0 && !r.semServico)
    return (
      <p className="border-t border-border px-4 py-3 text-sm text-text-muted">
        {recorte === 'tudo'
          ? 'O orçamento ainda não tem serviços. Agrupe os itens da planilha em serviços para ver o resultado por serviço.'
          : `Nenhum serviço tem meses em ${recorte} no plano.`}
      </p>
    )

  return (
    <>
      <div
        tabIndex={0}
        role="region"
        aria-label="Tabela do resultado por serviço"
        className="overflow-x-auto border-t border-border"
      >
        <table className="w-full text-sm tabular">
          <CabecalhoResultado descricao="Serviço" aliquotas={dados.aliquotas} />
          <tbody>
            {r.linhas.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-1.5 text-text-dim whitespace-nowrap">{l.codigo}</td>
                <td className="px-3 py-1.5 text-text">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{l.descricao}</span>
                    {l.semCusto ? (
                      <Badge
                        variant="warn"
                        title="O serviço tem venda e ainda não tem custo (falta a composição): a margem aparece cheia"
                      >
                        Sem custo
                      </Badge>
                    ) : null}
                    {recorte === 'tudo' && l.foraDoCronograma ? (
                      <Badge
                        variant="outline"
                        title="O serviço não está no cronograma do plano: fica fora dos meses"
                      >
                        Fora do cronograma
                      </Badge>
                    ) : null}
                  </span>
                </td>
                <CelulasResultado v={l} />
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-border-strong">
            {r.semServico ? (
              <tr className="border-b border-border">
                <td className="px-3 py-1.5" />
                <td
                  className="px-3 py-1.5 text-text-muted"
                  title="Venda de itens da planilha que não estão ligados a nenhum serviço"
                >
                  Venda sem serviço
                </td>
                <CelulasResultado v={r.semServico} />
              </tr>
            ) : null}
            <tr className="bg-bg-elevated">
              <td className="px-3 py-2" />
              <th scope="row" className="px-3 py-2 text-left font-semibold text-text">
                {recorte === 'tudo' ? 'Total' : `Total de ${recorte}`}
              </th>
              <CelulasResultado v={r.total} forte />
            </tr>
          </tfoot>
        </table>
      </div>
      {recorte === 'tudo' && r.semCusto.quantidade > 0 ? (
        <p role="note" className="border-t border-border px-4 py-2.5 text-sm text-text-muted">
          {contar(r.semCusto.quantidade, 'serviço', 'serviços')} com {fmtBRL(r.semCusto.venda)} de
          venda ainda sem custo (falta a composição): a margem deles aparece cheia e puxa o lucro da
          obra para cima.
        </p>
      ) : null}
      {recorte !== 'tudo' ? <NotaForaDoPlano fora={r.fora} /> : null}
    </>
  )
}
