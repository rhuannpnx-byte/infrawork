/** A entrada do dashboard: os números da obra no período, a programação por semana, o tempo por tipo, as equipes e o diagrama. */
import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { MapaRodovia } from '@/features/conserva/mapa/components/MapaRodovia'
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { tempoDeAtendimento, type FiltroPainel } from '../calculo'
import type { DadosPainel } from '../usePainel'
import {
  CAB,
  CAB_NUM,
  CABECALHO,
  CEL,
  CEL_NUM,
  GraficoSemanas,
  LINHA,
  Tabela,
  TabelaTempo,
  fmtDias,
  fmtKm,
  pct,
  tomDe
} from './pecas'

export type AbaPainel = 'geral' | 'programacao' | 'demandas' | 'equipes'

function VerMais({ rotulo, aoClicar }: { rotulo: string; aoClicar: () => void }): ReactNode {
  return (
    <Button size="sm" variant="link" onClick={aoClicar}>
      {rotulo} <ArrowRight size={12} />
    </Button>
  )
}

export function AbaGeral({
  d,
  filtro,
  janela,
  aoIr
}: {
  d: DadosPainel
  filtro: FiltroPainel
  janela: number
  aoIr: (aba: AbaPainel) => void
}): ReactNode {
  const porTipo = tempoDeAtendimento(d.atendidas, (x) => ({
    chave: x.tipo_id,
    rotulo: x.tipo_nome
  }))
  const noPrazo = d.noPrazo.comPrazo ? d.noPrazo.sim / d.noPrazo.comPrazo : null
  const equipes = [...d.equipes].sort((a, b) => b.diasTrabalhados - a.diasTrabalhados).slice(0, 10)

  return (
    <div className="space-y-4">
      <FaixaIndicadores rotulo="Resumo do período">
        <Indicador
          rotulo="Programação cumprida"
          valor={pct(d.fechado.atendimento)}
          tom={tomDe(d.fechado.atendimento)}
          aoClicar={() => aoIr('programacao')}
          titulo="Média do que foi feito em cada item das semanas fechadas"
        >
          <span>
            {d.fechado.itens
              ? `${formatNumber(d.fechado.cumpridos, 0)} de ${contar(d.fechado.itens, 'item', 'itens')} nas semanas fechadas`
              : 'Nenhuma semana fechada no período'}
          </span>
          {d.semanaAtual ? (
            <span>Semana atual: {pct(d.semanaAtual.atendimento)} até agora</span>
          ) : null}
        </Indicador>
        <Indicador
          rotulo="Demandas no prazo"
          valor={pct(noPrazo)}
          tom={tomDe(noPrazo)}
          aoClicar={() => aoIr('demandas')}
        >
          <span>{contar(d.atendidas.length, 'atendida', 'atendidas')} no período</span>
          <span className={cn(d.vencidas.length && 'text-danger')}>
            {contar(d.pendentes.length, 'pendente', 'pendentes')}
            {d.vencidas.length ? `, ${formatNumber(d.vencidas.length, 0)} com prazo vencido` : ''}
          </span>
        </Indicador>
        <Indicador
          rotulo="Tempo de atendimento"
          valor={fmtDias(d.tempoMedio)}
          aoClicar={() => aoIr('demandas')}
          titulo="Do recebimento ao atendimento, em média"
        >
          <span>Mediana {fmtDias(d.tempoMediana)}</span>
        </Indicador>
        <Indicador
          rotulo="Rendimento"
          valor={pct(d.rendimento.medio)}
          tom={tomDe(d.rendimento.medio)}
          aoClicar={() => aoIr('equipes')}
          titulo="Produção do dia dividida pela meta por dia do serviço, na média dos dias de equipe com meta"
        >
          <span>
            {d.rendimento.dias
              ? `da meta, em ${contar(d.rendimento.dias, 'dia de equipe', 'dias de equipe')}`
              : 'Nenhum serviço lançado tem meta por dia'}
          </span>
        </Indicador>
        <Indicador
          rotulo="Deslocamento por dia"
          valor={fmtKm(d.kmPorDia)}
          aoClicar={() => aoIr('demandas')}
          titulo="Por equipe e dia: do menor ao maior km trabalhado em cada rodovia"
        >
          <span>
            {d.vizinho.mediaKm != null
              ? `Demandas a ${fmtKm(d.vizinho.mediaKm)} da mais próxima, em média`
              : 'Por equipe, entre os pontos trabalhados'}
          </span>
        </Indicador>
        <Indicador
          rotulo="Visitas a juntar"
          valor={formatNumber(d.juntaveis.juntaveis, 0)}
          tom={d.juntaveis.juntaveis ? 'warn' : 'neutro'}
          aoClicar={() => aoIr('demandas')}
          titulo={`Visitas ao mesmo km com outro serviço feito até ${janela} dias antes: poderiam ter sido uma só`}
        >
          <span>
            de {contar(d.juntaveis.visitas, 'visita', 'visitas')} ao mesmo km, em {janela} dias
          </span>
        </Indicador>
      </FaixaIndicadores>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Secao
          titulo="Programação por semana"
          nota="o que cada semana cumpriu do que programou"
          acoes={<VerMais rotulo="Detalhar" aoClicar={() => aoIr('programacao')} />}
        >
          <GraficoSemanas semanas={d.semanas} />
        </Secao>
        <Secao
          titulo="Tempo de atendimento por tipo"
          nota="do recebimento ao atendimento"
          acoes={<VerMais rotulo="Por serviço e equipe" aoClicar={() => aoIr('demandas')} />}
          semRecuo
        >
          <TabelaTempo
            linhas={porTipo}
            rotulo="Tempo de atendimento por tipo"
            coluna="Tipo"
            limite={8}
          />
        </Secao>
      </div>

      <Secao
        titulo="Equipes"
        nota={equipes.length < d.equipes.length ? 'as 10 com mais dias trabalhados' : undefined}
        acoes={<VerMais rotulo="Ver todas" aoClicar={() => aoIr('equipes')} />}
        semRecuo
      >
        {equipes.length ? (
          <Tabela rotulo="Equipes no período" minimo="min-w-[760px]">
            <thead className={CABECALHO}>
              <tr>
                <th className={CAB}>Equipe</th>
                <th className={CAB}>Encarregado</th>
                <th className={CAB_NUM}>Dias</th>
                <th className={CAB_NUM}>Rendimento</th>
                <th className={CAB_NUM}>Km por dia</th>
                <th className={CAB_NUM}>Demandas</th>
                <th className={CAB_NUM}>Programação</th>
              </tr>
            </thead>
            <tbody>
              {equipes.map((e) => {
                const cad = d.nomes.equipeCadastro(e.equipe_id)
                return (
                  <tr key={e.equipe_id} className={LINHA}>
                    <td className={CEL}>{d.nomes.equipe(e.equipe_id)}</td>
                    <td className={CEL}>{d.nomes.encarregado(cad?.encarregado_id ?? null)}</td>
                    <td className={CEL_NUM}>{formatNumber(e.diasTrabalhados, 0)}</td>
                    <td className={CEL_NUM}>{pct(e.rendimento)}</td>
                    <td className={CEL_NUM}>{fmtKm(e.kmPorDia)}</td>
                    <td className={CEL_NUM}>{formatNumber(e.demandasAtendidas, 0)}</td>
                    <td className={CEL_NUM}>{pct(e.programacao?.atendimento)}</td>
                  </tr>
                )
              })}
            </tbody>
          </Tabela>
        ) : (
          <p className="px-4 pb-4 text-sm text-text-muted">Nenhuma equipe lançou no período.</p>
        )}
      </Secao>

      <Secao titulo="Diagrama da rodovia" nota="o período e os filtros do dashboard" semRecuo>
        <MapaRodovia
          embutido={{
            de: filtro.de,
            ate: filtro.ate,
            frentes: filtro.tipos,
            servicos: filtro.servicos,
            locais: filtro.locais
          }}
        />
      </Secao>
    </div>
  )
}
