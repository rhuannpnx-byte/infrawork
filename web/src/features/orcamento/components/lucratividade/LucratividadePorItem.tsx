import { useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { fmtBRL, fmtPct2 } from '@/lib/money'
import { descreverAliquotas } from '@/lib/orcamento/taxas'
import {
  anosDoPlano,
  porItem,
  type LinhaPorItem,
  type MesAMesDados,
  type Recorte,
  type ResultadoValores
} from '@/lib/orcamento/mes-a-mes'
import { cn } from '@/lib/utils'
import { AvisoPlanoMesAMes } from './AvisoPlanoMesAMes'

const TH =
  'px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim whitespace-nowrap'
const TD_NUM = 'px-3 py-2 text-right whitespace-nowrap'

/** PI do item: o da linha de venda, ou a soma dos filhos numa etapa. */
function piDoItem(l: LinhaPorItem, pi: Map<string, number>): number {
  if (l.tipo === 'receita') return pi.get(l.id) ?? l.venda
  return l.filhos.reduce((a, f) => a + piDoItem(f, pi), 0)
}

/**
 * Venda, custo, taxas e lucro de cada item da planilha orçamentária, no orçamento inteiro ou no recorte de um ano
 * (os meses do plano em edição; sem ele, da linha de base). O item com itens dentro abre e fecha. No ano, o que não
 * cai em mês nenhum do plano aparece embaixo, para a soma dos anos fechar com o orçamento inteiro.
 */
export function LucratividadePorItem({
  consulta,
  comPr,
  piPorReceita
}: {
  consulta: UseQueryResult<MesAMesDados>
  /** a obra tem reajuste: mostra a venda a preços iniciais e o reajuste (só no orçamento inteiro) */
  comPr: boolean
  piPorReceita: Map<string, number> | undefined
}): ReactNode {
  const dados = consulta.data
  const anos = useMemo(() => (dados ? anosDoPlano(dados) : []), [dados])
  const [escolha, setEscolha] = useState<string>('tudo')
  const recorte: Recorte =
    escolha !== 'tudo' && anos.includes(Number(escolha)) ? Number(escolha) : 'tudo'
  const r = useMemo(() => (dados ? porItem(dados, recorte) : null), [dados, recorte])
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set())

  const mostrarPr = comPr && recorte === 'tudo'
  const aliquotas = dados?.aliquotas ?? { venda: 0, custo: 0 }

  const visiveis: LinhaPorItem[] = []
  const descer = (ls: LinhaPorItem[]): void => {
    for (const l of ls) {
      visiveis.push(l)
      if (l.filhos.length && abertos.has(l.id)) descer(l.filhos)
    }
  }
  descer(r?.linhas ?? [])

  const alternar = (id: string): void =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const celulasValores = (v: ResultadoValores, pi: number | null, forte = false): ReactNode => {
    const negativo = v.lucro < -0.004
    return (
      <>
        <td className={cn(TD_NUM, 'text-text', forte && 'font-semibold')}>{fmtBRL(v.venda)}</td>
        {mostrarPr ? (
          <>
            <td className={cn(TD_NUM, 'text-text-muted')}>{pi !== null ? fmtBRL(pi) : '…'}</td>
            <td className={cn(TD_NUM, 'text-text-muted')}>
              {pi !== null ? fmtBRL(v.venda - pi) : '…'}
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
        <td
          className={cn(TD_NUM, negativo ? 'text-danger' : 'text-text', forte && 'font-semibold')}
        >
          {v.margem !== null ? fmtPct2(v.margem) : '—'}
        </td>
      </>
    )
  }

  const opcoes = [
    { valor: 'tudo', rotulo: 'Orçamento inteiro' },
    ...anos.map((a) => ({ valor: String(a), rotulo: String(a) }))
  ]
  const nota =
    recorte === 'tudo'
      ? 'Itens da planilha orçamentária; o item com itens dentro abre e fecha'
      : `Venda e custo dos meses de ${recorte} no plano`

  return (
    <Secao
      titulo="Resultado por item"
      nota={nota}
      semRecuo
      acoes={
        anos.length ? (
          <Segmentado
            rotulo="Período do resultado por item"
            tamanho="sm"
            valor={recorte === 'tudo' ? 'tudo' : String(recorte)}
            aoMudar={setEscolha}
            opcoes={opcoes}
          />
        ) : null
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="a planilha orçamentária"
        vazio={!r || r.linhas.length === 0}
        textoVazio="A planilha orçamentária ainda não tem itens. Importe ou monte a planilha para ver o resultado por item."
        className="px-4"
      >
        {recorte !== 'tudo' && dados ? (
          <div className="px-4 pb-2.5">
            <AvisoPlanoMesAMes plano={dados.plano} />
          </div>
        ) : null}
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabela do resultado por item"
          className="overflow-x-auto border-t border-border"
        >
          <table className="w-full text-sm tabular">
            <thead className="bg-bg-elevated border-b border-border-strong">
              <tr>
                <th scope="col" className={`${TH} text-left`}>
                  Código
                </th>
                <th scope="col" className={`${TH} text-left`}>
                  Descrição
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Venda
                </th>
                {mostrarPr ? (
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
            <tbody>
              {visiveis.map((l) => {
                const aberto = abertos.has(l.id)
                const pi = mostrarPr && piPorReceita ? piDoItem(l, piPorReceita) : null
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
                    {celulasValores(l, pi)}
                  </tr>
                )
              })}
            </tbody>
            {r ? (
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
                    {celulasValores(r.semItem, mostrarPr ? 0 : null)}
                  </tr>
                ) : null}
                <tr className="bg-bg-elevated">
                  <td className="px-3 py-2" />
                  <th scope="row" className="px-3 py-2 text-left font-semibold text-text">
                    {recorte === 'tudo' ? 'Total' : `Total de ${recorte}`}
                  </th>
                  {celulasValores(
                    r.total,
                    mostrarPr && piPorReceita
                      ? r.linhas.reduce((a, l) => a + piDoItem(l, piPorReceita), 0)
                      : null,
                    true
                  )}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
        {r && recorte !== 'tudo' && (r.fora.venda !== 0 || r.fora.custo !== 0) ? (
          <p className="border-t border-border px-4 py-2.5 text-sm text-text-muted">
            Fora do plano: {fmtBRL(r.fora.venda)} de venda e {fmtBRL(r.fora.custo)} de custo não
            caem em nenhum mês do plano (serviço fora do cronograma, quantidade planejada menor que
            a do orçamento ou linha da planilha sem serviço). Somados aos anos, fecham com o
            orçamento inteiro.
          </p>
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
