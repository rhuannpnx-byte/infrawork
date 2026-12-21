/**
 * A página "Tempo de execução" da obra de conserva: as tarefas que as equipes iniciaram no app num período, com o
 * tempo efetivo (o tempo corrido sem as pausas), o tempo parado, as pausas e a produção lançada. Em cima, o resumo
 * por equipe e serviço, com a produtividade por hora efetiva; embaixo, cada tarefa. Quem gere o acompanhamento abre a
 * tarefa e acerta os horários.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/badge'
import { DateRangePopover } from '@/components/ui/DateRangePopover'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraFiltros, FiltroUnico } from '@/components/ui/filtros'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { addDiasISO, diaMesBR, hojeLocalISO } from '@/lib/format/local-date'
import { fmtQtd } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  FILTRO_VAZIO,
  OPCOES_SITUACAO,
  ROTULO_SITUACAO,
  duracao,
  efetivoS,
  filtrar,
  horaLocal,
  opcoesDosFiltros,
  paradoS,
  porEquipeEServico,
  resumoDoPeriodo,
  situacao,
  type ExecucaoDoPeriodo,
  type FiltroExecucoes,
  type SituacaoExecucao,
  produtividadeTexto
} from '../calculo'
import { useExecucoesDoPeriodo } from '../hooks'
import { ExecucaoDialog } from './ExecucaoDialog'

const CAB = 'text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
/** o período que a consulta aceita de uma vez */
const DIAS_MAX = 92

const TOM: Record<SituacaoExecucao, 'success' | 'warn' | 'default'> = {
  andamento: 'success',
  pausada: 'warn',
  finalizada: 'default'
}

export function PaginaTempoExecucao(): ReactNode {
  const { obraId } = useCurrentScope()
  const [hoje] = useState(hojeLocalISO)
  const [periodo, setPeriodo] = useState<{ de: string; ate: string }>(() => ({
    de: addDiasISO(hoje, -6),
    ate: hoje
  }))
  const [filtro, setFiltro] = useState<FiltroExecucoes>(FILTRO_VAZIO)
  const [aberta, setAberta] = useState<string | null>(null)
  const consulta = useExecucoesDoPeriodo(obraId, periodo.de, periodo.ate, periodo.ate >= hoje)
  const todas = useMemo(() => consulta.data?.execucoes ?? [], [consulta.data])
  const opcoes = useMemo(() => opcoesDosFiltros(todas), [todas])
  const visiveis = useMemo(() => filtrar(todas, filtro), [todas, filtro])
  const resumo = useMemo(() => resumoDoPeriodo(visiveis), [visiveis])
  const porEquipe = useMemo(() => porEquipeEServico(visiveis), [visiveis])
  const filtrando = !!(filtro.tipo || filtro.equipe || filtro.servico || filtro.situacao)
  const emFoco = aberta ? todas.find((e) => e.id === aberta) : undefined

  const mudarPeriodo = (de: string | null, ate: string | null): void => {
    // limpar o período volta aos últimos 7 dias
    if (!de && !ate) {
      setPeriodo({ de: addDiasISO(hoje, -6), ate: hoje })
      return
    }
    const fim = ate ?? de ?? hoje
    const inicio = de ?? fim
    // a consulta vai até 93 dias: o começo acompanha o fim
    const limite = addDiasISO(fim, -DIAS_MAX)
    setPeriodo({ de: inicio < limite ? limite : inicio, ate: fim })
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Tempo de execução"
        subtitle="As tarefas iniciadas pelas equipes no app: o tempo efetivo (sem as pausas), o tempo parado e a produção de cada uma."
        actions={
          <DateRangePopover
            from={periodo.de}
            to={periodo.ate}
            onChange={mudarPeriodo}
            placeholder="Período"
          />
        }
      />
      <BarraFiltros aoLimpar={filtrando ? () => setFiltro(FILTRO_VAZIO) : null}>
        <FiltroUnico
          rotulo="Tipo de equipe"
          largura={220}
          opcoes={opcoes.tipos}
          valor={filtro.tipo}
          aoMudar={(v) => setFiltro((f) => ({ ...f, tipo: v }))}
        />
        <FiltroUnico
          rotulo="Equipe"
          largura={240}
          opcoes={opcoes.equipes}
          valor={filtro.equipe}
          todos="Todas"
          aoMudar={(v) => setFiltro((f) => ({ ...f, equipe: v }))}
        />
        <FiltroUnico
          rotulo="Serviço"
          largura={280}
          opcoes={opcoes.servicos}
          valor={filtro.servico}
          aoMudar={(v) => setFiltro((f) => ({ ...f, servico: v }))}
        />
        <FiltroUnico
          rotulo="Situação"
          largura={200}
          opcoes={OPCOES_SITUACAO}
          valor={filtro.situacao}
          todos="Todas"
          aoMudar={(v) => setFiltro((f) => ({ ...f, situacao: v as SituacaoExecucao | null }))}
        />
      </BarraFiltros>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
        <EstadoConsulta
          consulta={consulta}
          oQue="o tempo de execução"
          vazio={!visiveis.length}
          textoVazio={
            todas.length
              ? 'Nenhuma tarefa com esses filtros.'
              : 'Nenhuma tarefa iniciada no app neste período. A equipe toca em Iniciar ao começar o serviço.'
          }
        >
          <FaixaIndicadores rotulo="Resumo do período">
            <Indicador rotulo="Tarefas" valor={resumo.tarefas}>
              {resumo.ajustadas ? (
                <span>{contar(resumo.ajustadas, 'ajustada', 'ajustadas')} pelo escritório</span>
              ) : null}
            </Indicador>
            <Indicador rotulo="Tempo efetivo" valor={duracao(resumo.efetivoS)}>
              <span>sem as pausas</span>
            </Indicador>
            <Indicador
              rotulo="Tempo parado"
              valor={duracao(resumo.paradoS)}
              tom={resumo.paradoS > resumo.efetivoS ? 'warn' : 'neutro'}
            >
              <span>em {contar(resumo.pausas, 'pausa', 'pausas')}</span>
            </Indicador>
            <Indicador
              rotulo="Em andamento agora"
              valor={resumo.emAndamento}
              tom={resumo.emAndamento ? 'success' : 'neutro'}
            >
              {resumo.pausadas ? (
                <span>{contar(resumo.pausadas, 'pausada', 'pausadas')}</span>
              ) : null}
            </Indicador>
          </FaixaIndicadores>

          <Secao
            titulo="Por equipe e serviço"
            nota="A produtividade é a produção lançada dividida pelas horas efetivas."
            semRecuo
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className={CAB}>
                    <th scope="col" className="px-4 py-2">
                      Equipe
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Serviço
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Tarefas
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Tempo efetivo
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Parado
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Pausas
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Produção
                    </th>
                    <th scope="col" className="py-2 pl-2 pr-4 text-right">
                      Produtividade
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border border-t border-border">
                  {porEquipe.map((l) => (
                    <tr key={l.chave}>
                      <td className="px-4 py-2">
                        <span className="font-medium text-text">{l.equipe}</span>
                        <span className="block text-xs text-text-muted">{l.tipo}</span>
                      </td>
                      <td className="px-2 py-2 text-text">{l.servico}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{l.tarefas}</td>
                      <td className="px-2 py-2 text-right tabular-nums font-medium text-text">
                        {duracao(l.efetivoS)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-text-muted">
                        {duracao(l.paradoS)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-text-muted">
                        {l.pausas}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {l.quantidade != null
                          ? `${fmtQtd(l.quantidade)} ${l.unidade ?? ''}`.trim()
                          : '—'}
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right tabular-nums">
                        {l.produtividade != null
                          ? produtividadeTexto(l.produtividade, l.unidade)
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Secao>

          <Secao
            titulo="Tarefas"
            nota={contar(visiveis.length, 'tarefa no período', 'tarefas no período')}
            semRecuo
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className={CAB}>
                    <th scope="col" className="px-4 py-2">
                      Dia
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Equipe
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Tarefa e serviço
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Início e fim
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Tempo efetivo
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Parado
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Produção
                    </th>
                    <th scope="col" className="py-2 pl-2 pr-4">
                      Situação
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border border-t border-border">
                  {visiveis.map((e) => (
                    <LinhaDaTarefa key={e.id} execucao={e} aoAbrir={() => setAberta(e.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </Secao>
        </EstadoConsulta>
      </div>

      {emFoco ? (
        <ExecucaoDialog
          key={emFoco.id}
          execucao={emFoco}
          podeAjustar={!!consulta.data?.pode_ajustar}
          aoFechar={() => setAberta(null)}
        />
      ) : null}
    </div>
  )
}

function LinhaDaTarefa({
  execucao: e,
  aoAbrir
}: {
  execucao: ExecucaoDoPeriodo
  aoAbrir: () => void
}): ReactNode {
  const s = situacao(e)
  const outroDia =
    !!e.finalizada_em &&
    horaLocal(e.finalizada_em, true).slice(0, 5) !== horaLocal(e.iniciada_em, true).slice(0, 5)
  return (
    <tr className={cn('hover:bg-bg-hover', s !== 'finalizada' && 'bg-success/5')}>
      <td className="px-4 py-2 tabular-nums text-text-muted">{diaMesBR(e.data)}</td>
      <td className="px-2 py-2">
        <button
          type="button"
          onClick={aoAbrir}
          aria-label={`Ver o tempo de ${e.equipe_nome ?? 'a equipe'} em ${e.tarefa}, dia ${diaMesBR(e.data)}, às ${horaLocal(e.iniciada_em)}`}
          className="rounded text-left font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {e.equipe_nome ?? 'Equipe'}
        </button>
        {e.equipamento_nome ? (
          <span className="block text-xs text-text-muted">{e.equipamento_nome}</span>
        ) : null}
      </td>
      <td className="px-2 py-2">
        <span className="text-text">{e.servico_nome ?? 'Sem serviço definido'}</span>
        <span className="block text-xs text-text-muted">
          {[e.tarefa === 'Sem tarefa' ? null : e.tarefa, e.local_texto]
            .filter(Boolean)
            .join(' · ') || 'Sem tarefa'}
        </span>
      </td>
      <td className="px-2 py-2 tabular-nums text-text">
        {horaLocal(e.iniciada_em)} –{' '}
        {e.finalizada_em ? horaLocal(e.finalizada_em, outroDia) : 'agora'}
      </td>
      <td className="px-2 py-2 text-right tabular-nums font-medium text-text">
        {duracao(efetivoS(e))}
      </td>
      <td className="px-2 py-2 text-right tabular-nums text-text-muted">
        {duracao(paradoS(e))}
        {e.n_pausas ? (
          <span className="block text-xs">{contar(e.n_pausas, 'pausa', 'pausas')}</span>
        ) : null}
      </td>
      <td className="px-2 py-2 text-right tabular-nums">
        {e.quantidade != null ? `${fmtQtd(e.quantidade)} ${e.servico_unidade ?? ''}`.trim() : '—'}
      </td>
      <td className="py-2 pl-2 pr-4">
        <Badge variant={TOM[s]}>{ROTULO_SITUACAO[s]}</Badge>
        {e.ajustada_em ? <span className="block text-xs text-text-muted">ajustada</span> : null}
      </td>
    </tr>
  )
}
