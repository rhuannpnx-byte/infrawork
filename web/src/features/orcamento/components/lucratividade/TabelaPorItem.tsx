import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { IconButton } from '@/components/ui/IconButton'
import {
  porItem,
  type LinhaPorItem,
  type MesAMesDados,
  type Recorte
} from '@/lib/orcamento/mes-a-mes'
import { cn } from '@/lib/utils'
import { CabecalhoResultado, CelulasResultado, NotaForaDoPlano } from './tabela-resultado'

/** PI do item: o da linha de venda, ou a soma dos filhos numa etapa. */
function piDoItem(l: LinhaPorItem, pi: Map<string, number>): number {
  if (l.tipo === 'receita') return pi.get(l.id) ?? l.venda
  return l.filhos.reduce((a, f) => a + piDoItem(f, pi), 0)
}

/**
 * Venda, custo, taxas e lucro de cada item da planilha orçamentária no recorte. O item com itens dentro abre e
 * fecha. O custo de cada serviço vai para os itens pela venda alocada (o rateio da planilha).
 */
export function TabelaPorItem({
  dados,
  recorte,
  comPr,
  piPorReceita
}: {
  dados: MesAMesDados
  recorte: Recorte
  /** a obra tem reajuste: mostra a venda a preços iniciais e o reajuste (só no orçamento inteiro) */
  comPr: boolean
  piPorReceita: Map<string, number> | undefined
}): ReactNode {
  const r = useMemo(() => porItem(dados, recorte), [dados, recorte])
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set())
  const mostrarPr = comPr && recorte === 'tudo'
  const piDe = (l: LinhaPorItem): { valor: number | null } | undefined =>
    mostrarPr ? { valor: piPorReceita ? piDoItem(l, piPorReceita) : null } : undefined

  if (r.linhas.length === 0)
    return (
      <p className="border-t border-border px-4 py-3 text-sm text-text-muted">
        A planilha orçamentária ainda não tem itens. Importe ou monte a planilha para ver o
        resultado por item.
      </p>
    )

  const visiveis: LinhaPorItem[] = []
  const descer = (ls: LinhaPorItem[]): void => {
    for (const l of ls) {
      visiveis.push(l)
      if (l.filhos.length && abertos.has(l.id)) descer(l.filhos)
    }
  }
  descer(r.linhas)

  const alternar = (id: string): void =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <>
      <div
        tabIndex={0}
        role="region"
        aria-label="Tabela do resultado por item"
        className="overflow-x-auto border-t border-border"
      >
        <table className="w-full text-sm tabular">
          <CabecalhoResultado descricao="Descrição" aliquotas={dados.aliquotas} comPr={mostrarPr} />
          <tbody>
            {visiveis.map((l) => {
              const aberto = abertos.has(l.id)
              return (
                <tr key={l.id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-1.5 text-text-dim whitespace-nowrap">{l.codigo}</td>
                  <td className="py-1.5 pr-3 text-text" style={{ paddingLeft: 4 + l.nivel * 18 }}>
                    <span className="flex items-center gap-1">
                      {l.filhos.length ? (
                        <IconButton
                          size="sm"
                          aria-expanded={aberto}
                          aria-label={`${aberto ? 'Fechar' : 'Abrir'} o item ${l.codigo} ${l.descricao}`}
                          onClick={() => alternar(l.id)}
                        >
                          {aberto ? (
                            <ChevronDown size={14} aria-hidden />
                          ) : (
                            <ChevronRight size={14} aria-hidden />
                          )}
                        </IconButton>
                      ) : (
                        <span className="inline-block w-7 shrink-0" aria-hidden />
                      )}
                      <span className={cn(l.nivel === 0 && 'font-medium')}>{l.descricao}</span>
                    </span>
                  </td>
                  <CelulasResultado v={l} pi={piDe(l)} />
                </tr>
              )
            })}
          </tbody>
          <tfoot className="border-t border-border-strong">
            {r.semItem ? (
              <tr className="border-b border-border">
                <td className="px-3 py-1.5" />
                <td
                  className="px-3 py-1.5 text-text-muted"
                  title="Custo de serviços que não estão em nenhum item da planilha orçamentária (sem venda)"
                >
                  Custos sem item da planilha
                </td>
                <CelulasResultado v={r.semItem} pi={mostrarPr ? { valor: 0 } : undefined} />
              </tr>
            ) : null}
            <tr className="bg-bg-elevated">
              <td className="px-3 py-2" />
              <th scope="row" className="px-3 py-2 text-left font-semibold text-text">
                {recorte === 'tudo' ? 'Total' : `Total de ${recorte}`}
              </th>
              <CelulasResultado
                v={r.total}
                forte
                pi={
                  mostrarPr
                    ? {
                        valor: piPorReceita
                          ? r.linhas.reduce((a, l) => a + piDoItem(l, piPorReceita), 0)
                          : null
                      }
                    : undefined
                }
              />
            </tr>
          </tfoot>
        </table>
      </div>
      {recorte !== 'tudo' ? <NotaForaDoPlano fora={r.fora} /> : null}
    </>
  )
}
