import { useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { FileDown } from 'lucide-react'
import { toast } from 'sonner'
import { Secao } from '@/components/ui/secao'
import { EstadoConsulta } from '@/components/ui/estado'
import { Button } from '@/components/ui/button'
import { XLSX_MIME, downloadBlob } from '@/lib/files/download'
import { formatDateTimeShort } from '@/lib/format/date'
import { formatNumber } from '@/lib/format/number'
import { fmtPct2 } from '@/lib/money'
import {
  gradeMesAMes,
  type ColunaGrade,
  type LinhaGrade,
  type MesAMesDados
} from '@/lib/orcamento/mes-a-mes'
import { cn } from '@/lib/utils'
import { AvisoPlanoMesAMes } from './AvisoPlanoMesAMes'

const TH =
  'px-3 py-2 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim whitespace-nowrap'

/** "Plano em edição “Plano executivo”, calculado em 20/12/2026 10:00" (cabeçalho da planilha). */
function origemDoPlano(d: MesAMesDados): string {
  const p = d.plano
  if (!p) return 'Obra sem plano: tudo fora do plano'
  const qual = `${p.linhaDeBase ? 'Linha de base' : 'Plano em edição'} “${p.nome}”`
  if (!p.calculadoEm) return `${qual}, ainda sem cálculo`
  return `${qual}, calculado em ${formatDateTimeShort(p.calculadoEm)}${p.desatualizado ? ' (o plano mudou depois)' : ''}`
}

function fundoDaColuna(c: ColunaGrade): string | false {
  return (c.tipo === 'ano' || c.tipo === 'total') && 'bg-bg-elevated'
}

function Celula({ l, c }: { l: LinhaGrade; c: ColunaGrade }): ReactNode {
  const v = l.valores[c.chave]
  const negativo =
    typeof v === 'number' && v < -0.004 && (l.chave === 'lucro' || l.chave === 'margem')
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
 * A obra mês a mês, como a aba de planejamento das planilhas de obra: faturamento, custo direto por natureza (mão de
 * obra, equipamentos, combustível, materiais), custo indireto por grupo, taxas, custo total e lucro, com os meses do
 * plano, o total de cada ano, o que fica fora do plano e o total do orçamento.
 */
export function MesAMes({
  consulta,
  obraNome
}: {
  consulta: UseQueryResult<MesAMesDados>
  obraNome: string
}): ReactNode {
  const dados = consulta.data
  const grade = useMemo(() => (dados ? gradeMesAMes(dados) : null), [dados])
  const [exportando, setExportando] = useState(false)

  const exportar = async (): Promise<void> => {
    if (!grade || !dados) return
    setExportando(true)
    try {
      const { planilhaMesAMes } = await import('@/lib/xlsx/mes-a-mes')
      const buf = await planilhaMesAMes(grade, { obra: obraNome, origem: origemDoPlano(dados) })
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `Mês a mês ${obraNome}.xlsx`)
      toast.success('Planilha exportada.')
    } catch (e) {
      toast.error(
        `Não foi possível gerar a planilha: ${e instanceof Error ? e.message : String(e)}`
      )
    } finally {
      setExportando(false)
    }
  }

  const semDados = !dados || (dados.servicos.length === 0 && dados.itens.length === 0)

  return (
    <Secao
      titulo="Mês a mês"
      nota="Valores em R$, aos preços de hoje do orçamento"
      semRecuo
      acoes={
        grade && !semDados ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void exportar()}
            disabled={exportando}
          >
            <FileDown size={12} aria-hidden /> {exportando ? 'Gerando…' : 'Exportar Excel'}
          </Button>
        ) : null
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="o mês a mês"
        vazio={semDados}
        textoVazio="Ainda não há orçamento para distribuir nos meses. Monte a planilha orçamentária e o cronograma."
        className="px-4"
      >
        {dados ? (
          <div className="px-4 pb-2.5">
            <AvisoPlanoMesAMes plano={dados.plano} />
          </div>
        ) : null}
        {grade ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabela do mês a mês"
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
                    Descrição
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
                      <td
                        colSpan={grade.colunas.length}
                        className="border-b border-border bg-bg-panel"
                      />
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
                        <Celula key={c.chave} l={l} c={c} />
                      ))}
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
