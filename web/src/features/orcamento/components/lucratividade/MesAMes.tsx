import { useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { FileDown } from 'lucide-react'
import { toast } from 'sonner'
import { Secao } from '@/components/ui/secao'
import { EstadoConsulta } from '@/components/ui/estado'
import { Button } from '@/components/ui/button'
import { XLSX_MIME, downloadBlob } from '@/lib/files/download'
import { gradeMesAMes, type MesAMesDados } from '@/lib/orcamento/mes-a-mes'
import { AvisoPlanoMesAMes } from './AvisoPlanoMesAMes'
import { TabelaGrade } from './TabelaGrade'
import { origemDoPlano } from './tabela-comum'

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
          <TabelaGrade
            grade={grade}
            rotuloRegiao="Tabela do mês a mês"
            primeiraColuna="Descrição"
            vermelhoSeNegativo={(l) => l.chave === 'lucro' || l.chave === 'margem'}
          />
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
