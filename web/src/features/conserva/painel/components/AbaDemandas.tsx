/**
 * As demandas a fundo: o tempo de atendimento (por tipo, serviço ou equipe), o quanto estão espalhadas e o que o
 * deslocamento custa às equipes, e as visitas ao mesmo km que poderiam ter sido feitas juntas.
 */
import { useState, type ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { Button } from '@/components/ui/button'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { formatNumber } from '@/lib/format'
import { diaMesBR } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { tempoDeAtendimento, type DemandaPainel } from '../calculo'
import type { DadosPainel } from '../usePainel'
import {
  CAB,
  CAB_NUM,
  CABECALHO,
  CEL,
  CEL_NUM,
  LINHA,
  Tabela,
  TabelaTempo,
  fmtDias,
  fmtKm,
  pct,
  tomDe
} from './pecas'

type Agrupar = 'tipo' | 'servico' | 'equipe'

const JANELAS = [7, 15, 30] as const

export function AbaDemandas({
  d,
  janela,
  aoMudarJanela
}: {
  d: DadosPainel
  janela: number
  aoMudarJanela: (dias: number) => void
}): ReactNode {
  const [agrupar, setAgrupar] = useState<Agrupar>('tipo')
  const chave = (x: DemandaPainel): { chave: string; rotulo: string } => {
    if (agrupar === 'tipo') return { chave: x.tipo_id, rotulo: x.tipo_nome }
    if (agrupar === 'equipe')
      return { chave: x.equipe_id ?? '-', rotulo: d.nomes.equipe(x.equipe_id) }
    const s = d.servicoDaDemanda.get(x.id)
    return s
      ? { chave: s, rotulo: d.nomes.servico(s) }
      : { chave: '-', rotulo: 'Sem lançamento ligado' }
  }
  const tempos = tempoDeAtendimento(d.atendidas, chave)
  const noPrazo = d.noPrazo.comPrazo ? d.noPrazo.sim / d.noPrazo.comPrazo : null

  const perto = d.impacto[0]!
  const longe = d.impacto.slice(2).filter((f) => f.dias && f.rendimento != null)
  const longeDias = longe.reduce((a, f) => a + f.dias, 0)
  const longeRend = longeDias
    ? longe.reduce((a, f) => a + f.rendimento! * f.dias, 0) / longeDias
    : null
  const frase =
    perto.rendimento != null && longeRend != null
      ? `Nos dias com mais de 20 km entre os pontos de trabalho, o rendimento médio foi ${pct(longeRend)} da meta; nos dias até 5 km, ${pct(perto.rendimento)}.`
      : null

  return (
    <div className="space-y-4">
      <FaixaIndicadores rotulo="Resumo das demandas">
        <Indicador rotulo="Recebidas" valor={formatNumber(d.recebidas.length, 0)}>
          <span>itens de demanda no período</span>
        </Indicador>
        <Indicador rotulo="Atendidas" valor={formatNumber(d.atendidas.length, 0)}>
          <span>no período, recebidas antes ou durante</span>
        </Indicador>
        <Indicador rotulo="No prazo" valor={pct(noPrazo)} tom={tomDe(noPrazo)}>
          <span>
            {d.noPrazo.comPrazo
              ? `${formatNumber(d.noPrazo.sim, 0)} de ${contar(d.noPrazo.comPrazo, 'atendida com prazo', 'atendidas com prazo')}`
              : 'Nenhuma atendida com prazo'}
          </span>
        </Indicador>
        <Indicador rotulo="Tempo médio" valor={fmtDias(d.tempoMedio)}>
          <span>Mediana {fmtDias(d.tempoMediana)}</span>
        </Indicador>
        <Indicador
          rotulo="Pendentes"
          valor={formatNumber(d.pendentes.length, 0)}
          tom={d.vencidas.length ? 'danger' : 'neutro'}
        >
          <span>
            {d.vencidas.length
              ? `${formatNumber(d.vencidas.length, 0)} com prazo vencido`
              : 'Nenhuma com prazo vencido'}
          </span>
        </Indicador>
      </FaixaIndicadores>

      <Secao
        titulo="Tempo de atendimento"
        nota="do recebimento ao atendimento, do mais lento para o mais rápido"
        acoes={
          <>
            <Segmentado<Agrupar>
              rotulo="Agrupar o tempo por"
              tamanho="sm"
              valor={agrupar}
              aoMudar={setAgrupar}
              opcoes={[
                { valor: 'tipo', rotulo: 'Tipo' },
                { valor: 'servico', rotulo: 'Serviço' },
                { valor: 'equipe', rotulo: 'Equipe' }
              ]}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigateActiveTab('/planejamento/rotinas/demandas')}
            >
              <ClipboardList size={12} /> Abrir as demandas
            </Button>
          </>
        }
        semRecuo
      >
        <TabelaTempo
          linhas={tempos}
          rotulo="Tempo de atendimento"
          coluna={agrupar === 'tipo' ? 'Tipo' : agrupar === 'servico' ? 'Serviço' : 'Equipe'}
        />
      </Secao>

      <Secao
        titulo="Deslocamento"
        nota="o quanto as demandas estão espalhadas e o que a distância custa à equipe"
        semRecuo
      >
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 pb-3 text-sm text-text sm:grid-cols-3">
          <p>
            <span className="block text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Distância à demanda mais próxima
            </span>
            <span className="text-xl font-semibold tabular">{fmtKm(d.vizinho.mediaKm)}</span>
            <span className="ml-1 text-text-muted">
              em média (mediana {fmtKm(d.vizinho.medianaKm)}),{' '}
              {contar(d.vizinho.demandas, 'demanda', 'demandas')}
            </span>
          </p>
          <p>
            <span className="block text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
              Deslocamento por dia de equipe
            </span>
            <span className="text-xl font-semibold tabular">{fmtKm(d.kmPorDia)}</span>
            <span className="ml-1 text-text-muted">
              entre os pontos trabalhados, em {contar(d.dias.length, 'dia', 'dias')}
            </span>
          </p>
          {frase ? <p className="self-center text-text-muted">{frase}</p> : null}
        </div>
        <Tabela rotulo="Rendimento pela distância do dia" minimo="min-w-[640px]">
          <thead className={CABECALHO}>
            <tr>
              <th className={CAB}>Distância no dia</th>
              <th className={CAB_NUM}>Dias de equipe</th>
              <th className={CAB_NUM}>Rendimento</th>
              <th className={CAB_NUM}>Demandas por dia</th>
              <th className={CAB_NUM}>Lançamentos por dia</th>
            </tr>
          </thead>
          <tbody>
            {d.impacto.map((f) => (
              <tr key={f.rotulo} className={cn(LINHA, !f.dias && 'text-text-muted')}>
                <td className={CEL}>{f.rotulo}</td>
                <td className={CEL_NUM}>{formatNumber(f.dias, 0)}</td>
                <td className={CEL_NUM}>{pct(f.rendimento)}</td>
                <td className={CEL_NUM}>{f.dias ? formatNumber(f.demandasPorDia, 1) : '—'}</td>
                <td className={CEL_NUM}>{f.dias ? formatNumber(f.lancamentosPorDia, 1) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </Tabela>
      </Secao>

      <Secao
        titulo="Visitas que poderiam ser juntadas"
        nota={`no mesmo km, outro serviço feito até ${janela} dias antes: ${formatNumber(d.juntaveis.juntaveis, 0)} de ${contar(d.juntaveis.visitas, 'visita', 'visitas')}`}
        acoes={
          <Segmentado<string>
            rotulo="Janela entre as visitas"
            tamanho="sm"
            valor={String(janela)}
            aoMudar={(v) => aoMudarJanela(Number(v))}
            opcoes={JANELAS.map((j) => ({ valor: String(j), rotulo: `${j} dias` }))}
          />
        }
        semRecuo
      >
        {d.juntaveis.locais.length ? (
          <Tabela rotulo="Locais com visitas que poderiam ser juntadas" minimo="min-w-[820px]">
            <thead className={CABECALHO}>
              <tr>
                <th className={CAB}>Local</th>
                <th className={CAB_NUM}>Visitas</th>
                <th className={CAB_NUM}>Poderiam ser juntadas</th>
                <th className={CAB}>Exemplo</th>
              </tr>
            </thead>
            <tbody>
              {d.juntaveis.locais.slice(0, 30).map((l) => {
                const ex = l.juntaveis[0]!
                return (
                  <tr key={`${l.trecho_id}|${l.faixaM}`} className={LINHA}>
                    <td className={cn(CEL, 'whitespace-nowrap')}>
                      {d.nomes.trecho(l.trecho_id, l.faixaM, l.faixaM + 1000)}
                    </td>
                    <td className={CEL_NUM}>{formatNumber(l.visitas, 0)}</td>
                    <td className={CEL_NUM}>{formatNumber(l.juntaveis.length, 0)}</td>
                    <td className={CEL}>
                      <span className="tabular">{diaMesBR(ex.antes.data)}</span>{' '}
                      {ex.antes.servicos.join(', ')}
                      <span className="text-text-muted"> e </span>
                      <span className="tabular">{diaMesBR(ex.data)}</span> {ex.servicos.join(', ')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Tabela>
        ) : (
          <p className="px-4 pb-4 text-sm text-text-muted">
            Nenhum km recebeu serviços diferentes em datas próximas no período.
          </p>
        )}
        {d.juntaveis.locais.length > 30 ? (
          <p className="px-4 py-2 text-xs text-text-muted">
            Os 30 locais com mais visitas que poderiam ser juntadas, de{' '}
            {formatNumber(d.juntaveis.locais.length, 0)}.
          </p>
        ) : null}
      </Secao>
    </div>
  )
}
