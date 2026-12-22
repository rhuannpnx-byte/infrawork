import { useMemo, useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { FileDown } from 'lucide-react'
import { toast } from 'sonner'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { EstadoConsulta } from '@/components/ui/estado'
import { Button } from '@/components/ui/button'
import { XLSX_MIME, downloadBlob } from '@/lib/files/download'
import {
  gradePorServico,
  ROTULOS_MEDIDA,
  type MedidaServico,
  type MesAMesDados
} from '@/lib/orcamento/mes-a-mes'
import { AvisoPlanoMesAMes } from './AvisoPlanoMesAMes'
import { TabelaGrade } from './TabelaGrade'
import { origemDoPlano } from './tabela-comum'

const MEDIDAS: MedidaServico[] = ['faturamento', 'custo', 'resultado']

const NOTAS: Record<MedidaServico, string> = {
  faturamento: 'Venda de cada serviço em cada mês do plano, em R$',
  custo: 'Custo de cada serviço em cada mês do plano, em R$',
  resultado: 'Venda − custo − taxas de cada serviço em cada mês do plano, em R$'
}

/**
 * A obra mês a mês por serviço (os do cronograma), numa medida por vez: faturamento, custo ou resultado. O Excel
 * leva as três, uma por aba.
 */
export function MesAMesPorServico({
  consulta,
  obraNome
}: {
  consulta: UseQueryResult<MesAMesDados>
  obraNome: string
}): ReactNode {
  const dados = consulta.data
  const [medida, setMedida] = useState<MedidaServico>('faturamento')
  const grade = useMemo(() => (dados ? gradePorServico(dados, medida) : null), [dados, medida])
  const [exportando, setExportando] = useState(false)

  const exportar = async (): Promise<void> => {
    if (!dados) return
    setExportando(true)
    try {
      const { planilhaPorServico } = await import('@/lib/xlsx/mes-a-mes')
      const buf = await planilhaPorServico(
        MEDIDAS.map((m) => ({ medida: ROTULOS_MEDIDA[m], grade: gradePorServico(dados, m) })),
        { obra: obraNome, origem: origemDoPlano(dados) }
      )
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `Mês a mês por serviço ${obraNome}.xlsx`)
      toast.success('Planilha exportada.')
    } catch (e) {
      toast.error(
        `Não foi possível gerar a planilha: ${e instanceof Error ? e.message : String(e)}`
      )
    } finally {
      setExportando(false)
    }
  }

  const semDados = !dados || dados.servicos.length === 0

  return (
    <Secao
      titulo="Mês a mês por serviço"
      nota={NOTAS[medida]}
      semRecuo
      acoes={
        !semDados ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Segmentado
              rotulo="Medida do mês a mês por serviço"
              tamanho="sm"
              valor={medida}
              aoMudar={setMedida}
              opcoes={MEDIDAS.map((m) => ({ valor: m, rotulo: ROTULOS_MEDIDA[m] }))}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void exportar()}
              disabled={exportando}
            >
              <FileDown size={12} aria-hidden /> {exportando ? 'Gerando…' : 'Exportar Excel'}
            </Button>
          </div>
        ) : null
      }
    >
      <EstadoConsulta
        consulta={consulta}
        oQue="o mês a mês por serviço"
        vazio={semDados}
        textoVazio="O orçamento ainda não tem serviços. Agrupe os itens da planilha em serviços e monte o cronograma."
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
            rotuloRegiao="Tabela do mês a mês por serviço"
            primeiraColuna="Serviço"
            vermelhoSeNegativo={() => medida === 'resultado'}
          />
        ) : null}
      </EstadoConsulta>
    </Secao>
  )
}
