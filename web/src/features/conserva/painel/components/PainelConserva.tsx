/**
 * O dashboard da obra de conserva: um filtro só (período, contrato, encarregado, tipo, equipe, serviço, tipo de
 * demanda e rodovia) e a aba Geral, que leva às abas Programação, Demandas e Equipes.
 */
import { useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { TabPill } from '@/components/ui/TabPill'
import { EstadoConsulta } from '@/components/ui/estado'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { addDiasISO, hojeLocalISO } from '@/lib/format/local-date'
import { filtroVazio, type FiltroPainel } from '../calculo'
import { usePainelConserva } from '../usePainel'
import { AbaDemandas } from './AbaDemandas'
import { AbaEquipes } from './AbaEquipes'
import { AbaGeral, type AbaPainel } from './AbaGeral'
import { AbaProgramacao } from './AbaProgramacao'
import { FiltrosPainel } from './FiltrosPainel'

const ABAS: { valor: AbaPainel; rotulo: string }[] = [
  { valor: 'geral', rotulo: 'Geral' },
  { valor: 'programacao', rotulo: 'Programação' },
  { valor: 'demandas', rotulo: 'Demandas' },
  { valor: 'equipes', rotulo: 'Equipes' }
]

export function PainelConserva(): ReactNode {
  const { obraId } = useCurrentScope()
  const [hoje] = useState(hojeLocalISO)
  const [filtro, setFiltro] = useState<FiltroPainel>(() => filtroVazio(addDiasISO(hoje, -27), hoje))
  const [aba, setAba] = useState<AbaPainel>('geral')
  const [janela, setJanela] = useState(15)
  const d = usePainelConserva(obraId, filtro, hoje, janela)

  const ir = (a: AbaPainel): void => {
    setAba(a)
    document.getElementById('painel-conserva-corpo')?.scrollTo({ top: 0 })
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Dashboard"
        subtitle="A programação cumprida, o atendimento das demandas, o deslocamento e as equipes da obra."
      />
      <div className="shrink-0 border-b border-border bg-bg-panel px-5 py-2">
        <FiltrosPainel filtro={filtro} aoMudar={setFiltro} opcoes={d.opcoes} hoje={hoje} />
      </div>
      <div
        role="tablist"
        aria-label="Dashboard"
        className="flex h-9 shrink-0 items-center gap-4 overflow-x-auto border-b border-border px-5"
      >
        {ABAS.map((a) => (
          <TabPill
            key={a.valor}
            id={`painel-aba-${a.valor}`}
            aria-controls="painel-conserva-corpo"
            active={aba === a.valor}
            onClick={() => ir(a.valor)}
            className="h-9 shrink-0 py-0 text-sm"
          >
            {a.rotulo}
          </TabPill>
        ))}
      </div>
      <div
        id="painel-conserva-corpo"
        role="tabpanel"
        aria-labelledby={`painel-aba-${aba}`}
        className="flex-1 overflow-auto p-5"
      >
        <EstadoConsulta consulta={d.consultas} oQue="o dashboard">
          {aba === 'geral' ? (
            <AbaGeral d={d} filtro={filtro} janela={janela} aoIr={ir} />
          ) : aba === 'programacao' ? (
            <AbaProgramacao d={d} hoje={hoje} />
          ) : aba === 'demandas' ? (
            <AbaDemandas d={d} janela={janela} aoMudarJanela={setJanela} />
          ) : (
            <AbaEquipes d={d} />
          )}
        </EstadoConsulta>
      </div>
    </div>
  )
}
