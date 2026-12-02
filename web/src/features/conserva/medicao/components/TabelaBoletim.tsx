/**
 * A tabela do boletim: por serviço, a unidade, o preço vigente (com o detalhe quando o preço troca no período),
 * a quantidade e o valor do período, o anterior e o acumulado, e o aviso de serviço sem preço. O total soma só os
 * valores (R$); a quantidade fica na unidade de cada serviço.
 */
import { Fragment, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { IconButton } from '@/components/ui/IconButton'
import { formatNumber } from '@/lib/format'
import { dataBR } from '@/lib/format/local-date'
import { fmtBRL } from '@/lib/money'
import { contar, rotuloMedicaoAviso } from '@/lib/rotulos'
import type { MedicaoItem, MedicaoTotais } from '@/types/conserva-medicao'

const q = (v: number | null | undefined): string => formatNumber(Number(v ?? 0), 2)
const preco = (v: number | null | undefined): string =>
  v == null
    ? '—'
    : Number(v).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        minimumFractionDigits: 2,
        maximumFractionDigits: 4
      })

export function TabelaBoletim({
  itens,
  totais
}: {
  itens: MedicaoItem[]
  totais: MedicaoTotais
}): ReactNode {
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternar = (id: string): void =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const th = 'px-2 py-2 font-semibold'
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Boletim por serviço">
      <table className="w-full min-w-[1080px] text-sm">
        <thead>
          <tr className="border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
            <th className="w-8 px-2 py-2" aria-label="Detalhe dos preços" />
            <th className={`${th} min-w-[280px]`}>Serviço</th>
            <th className={th}>Unid.</th>
            <th className={`${th} text-right`}>Preço unitário</th>
            <th className={`${th} text-right`}>Qtd do período</th>
            <th className={`${th} text-right`}>Valor do período</th>
            <th className={`${th} text-right`}>Qtd anterior</th>
            <th className={`${th} text-right`}>Valor anterior</th>
            <th className={`${th} text-right`}>Qtd acumulada</th>
            <th className={`${th} text-right`}>Valor acumulado</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((it) => {
            const precos = it.precos_periodo.filter((p) => p.preco_unitario != null)
            const temDetalhe =
              precos.length > 1 ||
              (it.precos_periodo.length > 1 && it.lancamentos_sem_preco_periodo > 0)
            const aberto = abertos.has(it.item_orcamentario_id)
            return (
              <Fragment key={it.item_orcamentario_id}>
                <tr className="border-b border-border align-top">
                  <td className="px-2 py-1.5">
                    {temDetalhe ? (
                      <IconButton
                        size="sm"
                        aria-expanded={aberto}
                        aria-label={`${aberto ? 'Esconder' : 'Ver'} os preços de ${it.descricao} no período`}
                        onClick={() => alternar(it.item_orcamentario_id)}
                      >
                        {aberto ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </IconButton>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-text">
                    <span className="flex flex-wrap items-center gap-2">
                      {it.codigo ? (
                        <span className="tabular text-text-dim">{it.codigo}</span>
                      ) : null}
                      <span>{it.descricao}</span>
                      {it.aviso ? (
                        <Badge
                          variant="warn"
                          title={
                            it.aviso === 'sem_preco'
                              ? 'Sem preço ativo no contrato: a quantidade entra, o valor não'
                              : `${contar(it.lancamentos_sem_preco_periodo, 'lançamento', 'lançamentos')} antes do primeiro preço vigente: ${q(it.quantidade_sem_preco_periodo)} ${it.unidade ?? ''} fora do valor`
                          }
                        >
                          {rotuloMedicaoAviso(it.aviso)}
                        </Badge>
                      ) : null}
                      {temDetalhe ? (
                        <Badge variant="accent">{precos.length} preços no período</Badge>
                      ) : null}
                    </span>
                    <span className="block text-xs text-text-muted">
                      {contar(it.lancamentos_periodo, 'lançamento', 'lançamentos')} no período
                      {it.frentes.length ? ` · ${it.frentes.map((f) => f.nome).join(', ')}` : ''}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-text-muted">{it.unidade ?? '—'}</td>
                  <td className="px-2 py-1.5 text-right tabular">
                    {preco(it.preco_unitario)}
                    {it.preco_vigencia_inicio ? (
                      <span className="block text-xs text-text-muted">
                        desde {dataBR(it.preco_vigencia_inicio)}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{q(it.quantidade_periodo)}</td>
                  <td className="px-2 py-1.5 text-right tabular font-medium">
                    {fmtBRL(it.valor_periodo)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular text-text-muted">
                    {q(it.quantidade_anterior)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular text-text-muted">
                    {fmtBRL(it.valor_anterior)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular">{q(it.quantidade_acumulada)}</td>
                  <td className="px-2 py-1.5 text-right tabular">{fmtBRL(it.valor_acumulado)}</td>
                </tr>
                {aberto
                  ? it.precos_periodo.map((p, i) => (
                      <tr
                        key={i}
                        className="border-b border-border bg-bg-elevated text-xs text-text-muted"
                      >
                        <td />
                        <td className="px-2 py-1" colSpan={2}>
                          {p.preco_unitario == null
                            ? 'Sem preço vigente'
                            : p.vigencia_inicio
                              ? `Preço desde ${dataBR(p.vigencia_inicio)}`
                              : 'Preço sem vigência (desde sempre)'}
                          : {dataBR(p.de)} a {dataBR(p.ate)},{' '}
                          {contar(p.lancamentos, 'lançamento', 'lançamentos')}
                        </td>
                        <td className="px-2 py-1 text-right tabular">{preco(p.preco_unitario)}</td>
                        <td className="px-2 py-1 text-right tabular">{q(p.quantidade)}</td>
                        <td className="px-2 py-1 text-right tabular">{fmtBRL(p.valor)}</td>
                        <td colSpan={4} />
                      </tr>
                    ))
                  : null}
              </Fragment>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border-strong font-semibold">
            <td />
            <td className="px-2 py-2 text-text" colSpan={4}>
              Total em R$
            </td>
            <td className="px-2 py-2 text-right tabular">{fmtBRL(totais.valor_periodo)}</td>
            <td />
            <td className="px-2 py-2 text-right tabular">{fmtBRL(totais.valor_anterior)}</td>
            <td />
            <td className="px-2 py-2 text-right tabular">{fmtBRL(totais.valor_acumulado)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
