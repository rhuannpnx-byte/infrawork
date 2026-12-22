import { useState, type ReactNode } from 'react'
import { useSearch } from '@tanstack/react-router'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireObra } from '@/components/layout/RequireObra'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useLucratividade, useVendaPi } from '@/features/orcamento/hooks/lucratividade'
import { useMesAMes } from '@/features/orcamento/hooks/mes-a-mes'
import { LucratividadeCards } from '@/features/orcamento/components/LucratividadeCards'
import { ResultadoPeriodoSecao } from '@/features/orcamento/components/ResultadoPeriodoSecao'
import { ResultadoLucratividade } from '@/features/orcamento/components/lucratividade/ResultadoLucratividade'
import { MesAMes } from '@/features/orcamento/components/lucratividade/MesAMes'
import { MesAMesPorServico } from '@/features/orcamento/components/lucratividade/MesAMesPorServico'
import { temReajuste } from '@/features/orcamento/lib/pi-pr'
import { type AliquotasTaxa } from '@/lib/orcamento/taxas'
import { EstadoConsulta } from '@/components/ui/estado'
import { TabPill } from '@/components/ui/TabPill'

type Aba = 'resultado' | 'mes' | 'servicos'

const abaDaBusca = (a: string | undefined): Aba =>
  a === 'mes' ? 'mes' : a === 'servicos' ? 'servicos' : 'resultado'

export function LucratividadePage(): ReactNode {
  return (
    <RequireObra pageTitle="Lucratividade">
      <Lucratividade />
    </RequireObra>
  )
}

function Lucratividade(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!
  const busca = useSearch({ strict: false }) as { aba?: string }
  const [aba, setAba] = useState<Aba>(abaDaBusca(busca.aba))
  const consulta = useLucratividade(obraId)
  const lucr = consulta.data
  const mesAMes = useMesAMes(obraId)
  const aliquotas: AliquotasTaxa = {
    venda: lucr?.aliquota_total_perc ?? 0,
    custo: lucr?.aliquota_custo_perc ?? 0
  }
  const comPr = !!lucr && temReajuste(lucr.venda_pr)
  const piConsulta = useVendaPi(obraId, comPr)
  const obraNome = scope.obra?.nome ?? scope.obra?.codigo ?? 'Obra'

  return (
    <div className="flex flex-col h-full">
      <PageHeader title="Lucratividade" subtitle="Venda, custos, taxas e lucro do orçamento" />
      <div
        role="tablist"
        aria-label="Visões da lucratividade"
        className="flex h-9 shrink-0 items-center gap-4 border-b border-border px-5"
      >
        <TabPill
          active={aba === 'resultado'}
          onClick={() => setAba('resultado')}
          className="h-9 py-0 text-sm"
        >
          Resultado
        </TabPill>
        <TabPill active={aba === 'mes'} onClick={() => setAba('mes')} className="h-9 py-0 text-sm">
          Mês a mês
        </TabPill>
        <TabPill
          active={aba === 'servicos'}
          onClick={() => setAba('servicos')}
          className="h-9 py-0 text-sm"
        >
          Mês a mês por serviço
        </TabPill>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Lucratividade do orçamento"
        className="flex-1 overflow-auto p-5 space-y-4"
      >
        {!lucr ? (
          <EstadoConsulta
            consulta={consulta}
            oQue="a lucratividade"
            vazio
            textoVazio="Ainda não há valores para calcular a lucratividade. Monte a planilha orçamentária e vincule as composições aos serviços."
          >
            {null}
          </EstadoConsulta>
        ) : aba === 'resultado' ? (
          <>
            <LucratividadeCards data={lucr} />
            <ResultadoLucratividade
              consulta={mesAMes}
              comPr={comPr}
              piPorReceita={piConsulta.data}
            />
            <ResultadoPeriodoSecao obraId={obraId} aliquotas={aliquotas} />
          </>
        ) : aba === 'mes' ? (
          <MesAMes consulta={mesAMes} obraNome={obraNome} />
        ) : (
          <MesAMesPorServico consulta={mesAMes} obraNome={obraNome} />
        )}
      </div>
    </div>
  )
}
