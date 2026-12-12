/**
 * Programado × executado de uma semana (abre na semana passada): por frente, cada item com o programado, o executado,
 * o percentual e os lançamentos que caíram nele (abrir mostra a lista, com o atalho para Lançamentos da conserva), e
 * os lançamentos da semana que não caíram em item nenhum.
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraAvanco, FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { useLancamentosConserva, type LancamentoConserva } from '@/features/conserva/hooks'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ProgramacaoItemExecucao } from '@/types/programacao'
import {
  avancoTexto,
  comLigacoes,
  execucaoDoItem,
  executadoTexto,
  lancamentoNoItem,
  lancamentosDoItem,
  programadoTexto
} from '../execucao'
import { useItensSemana, useLigadosAosTrechos, useSemanaProgramacao } from '../hooks'
import type { LocalCad } from '../itens'
import { momentoDaSemana, rotuloSemana, semanaPassada, somarDias, textoDosDias } from '../semana'
import { descricaoDoItem, faixaDoItem, rotaLancamentos, TabelaLancamentos } from './Execucao'
import { gruposPorFrente, resumoDaFrente } from './GradeProgramacao'
import { SeletorSemana } from './SeletorSemana'

const CAB = 'whitespace-nowrap px-2 py-2 text-left font-semibold'

export function ProgramadoExecutado({
  obraId,
  locais,
  hoje
}: {
  obraId: string
  locais: readonly LocalCad[]
  hoje: string
}): ReactNode {
  const [inicio, setInicio] = useState(() => semanaPassada(hoje))
  const fim = somarDias(inicio, 6)
  const futura = momentoDaSemana(inicio, hoje) === 'futura'
  const semana = useSemanaProgramacao(obraId, inicio)
  const itensQ = useItensSemana(semana.data?.id)
  const lancs = useLancamentosConserva(obraId, futura ? '' : inicio, futura ? '' : fim)
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const [verFora, setVerFora] = useState(false)
  const itens = useMemo(() => itensQ.data ?? [], [itensQ.data])
  const ligadosQ = useLigadosAosTrechos(obraId, futura ? '' : inicio, futura ? '' : fim)
  const lancamentos = useMemo(
    () => comLigacoes(lancs.data ?? [], ligadosQ.data),
    [lancs.data, ligadosQ.data]
  )
  const grupos = gruposPorFrente(itens)
  const fora = useMemo(
    () => lancamentos.filter((l) => !itens.some((i) => lancamentoNoItem(i, l))),
    [lancamentos, itens]
  )
  const s = semana.data
  const alternar = (id: string): void =>
    setAbertos((a) => {
      const n = new Set(a)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const carregando = semana.isLoading || (!!s && itensQ.isLoading)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-5">
      <SeletorSemana
        inicio={inicio}
        hoje={hoje}
        aoMudar={(x) => {
          setInicio(x)
          setAbertos(new Set())
        }}
        ajuda="Abre na semana passada, a última que terminou."
      />
      <FaixaIndicadores rotulo="Programado e executado na semana">
        <Indicador
          rotulo="Trechos programados"
          valor={<span className="tabular">{(s?.itens ?? 0).toLocaleString('pt-BR')}</span>}
          tamanho="sm"
          carregando={carregando}
        />
        <Indicador
          rotulo="Avanço da semana"
          valor={s?.itens ? avancoTexto(s.avanco_percentual) : '—'}
          tamanho="sm"
          carregando={carregando}
          titulo="Média do avanço dos trechos: a quantidade lançada sobre a prevista de cada um (sem quantidade, o trecho coberto ou ter lançamento)"
        >
          {s?.itens ? (
            <BarraAvanco
              valor={Number(s.avanco_percentual ?? 0) / 100}
              tom={s.itens_concluidos === s.itens ? 'success' : 'accent'}
            />
          ) : null}
        </Indicador>
        <Indicador
          rotulo="Trechos com execução"
          valor={
            <span className="tabular">
              {(s?.itens_com_execucao ?? 0).toLocaleString('pt-BR')}
              <span className="text-sm font-normal text-text-muted">
                {' '}
                de {(s?.itens ?? 0).toLocaleString('pt-BR')}
              </span>
            </span>
          }
          tamanho="sm"
          carregando={carregando}
        />
        <Indicador
          rotulo="Concluídos"
          valor={
            <span className="tabular">{(s?.itens_concluidos ?? 0).toLocaleString('pt-BR')}</span>
          }
          tom={s && s.itens && s.itens_concluidos === s.itens ? 'success' : 'neutro'}
          tamanho="sm"
          carregando={carregando}
          titulo="Trechos com o avanço a 100%: a quantidade prevista lançada, o trecho todo coberto ou concluído pela equipe no app"
        />
        <Indicador
          rotulo="Lançamentos fora da programação"
          valor={
            <span className="tabular">{futura ? '—' : fora.length.toLocaleString('pt-BR')}</span>
          }
          tom={fora.length ? 'warn' : 'neutro'}
          tamanho="sm"
          carregando={lancs.isLoading && !futura}
          titulo="Lançamentos das frentes na semana que não caíram em nenhum item"
          aoClicar={fora.length ? () => setVerFora((v) => !v) : undefined}
        />
      </FaixaIndicadores>

      {futura ? (
        <p className="text-sm text-text-muted">
          A semana de {rotuloSemana(inicio)} ainda não começou: o executado aparece a partir de
          segunda.
        </p>
      ) : null}

      <Secao titulo="Itens da semana" nota={rotuloSemana(inicio)} semRecuo>
        <EstadoConsulta
          consulta={{
            isLoading: carregando || (!futura && lancs.isLoading),
            error: semana.error ?? itensQ.error ?? lancs.error,
            refetch: () => {
              void semana.refetch()
              void itensQ.refetch()
              void lancs.refetch()
            }
          }}
          oQue="o programado e o executado"
          vazio={itens.length === 0}
          textoVazio={`Nada foi programado na semana de ${rotuloSemana(inicio)}.`}
          className="p-4"
        >
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Programado e executado por item"
          >
            <table className="w-full min-w-[900px] border-collapse text-sm" data-sem-ajuste>
              <thead className="border-b border-border bg-bg-elevated">
                <tr className="text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                  <th className={CAB}>Item</th>
                  <th className={CAB}>Dias</th>
                  <th className={cn(CAB, 'text-right')}>Programado</th>
                  <th className={cn(CAB, 'text-right')}>Executado</th>
                  <th className={CAB}>%</th>
                  <th className={CAB}>Lançamentos</th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((g) => (
                  <Fragment key={g.frente_id}>
                    <tr className="border-b border-border bg-bg-elevated">
                      <th
                        scope="colgroup"
                        colSpan={5}
                        className="px-2 py-1.5 text-left font-normal"
                      >
                        <span className="text-sm font-semibold uppercase tracking-[0.04em] text-text">
                          {g.frente_nome}
                        </span>
                        <span className="ml-2 text-xs text-text-muted tabular">
                          {resumoDaFrente(s?.frentes.find((f) => f.frente_id === g.frente_id))}
                        </span>
                      </th>
                      <td className="px-2 py-1 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => navigateActiveTab(rotaLancamentos(g.frente_id, inicio))}
                          aria-label={`Abrir os lançamentos de ${g.frente_nome} em Lançamentos da conserva`}
                        >
                          <ExternalLink size={12} /> Lançamentos
                        </Button>
                      </td>
                    </tr>
                    {g.itens.map((i) => (
                      <LinhaComparativo
                        key={i.id}
                        item={i}
                        aberto={abertos.has(i.id)}
                        aoAlternar={() => alternar(i.id)}
                        lancamentos={lancamentosDoItem(i, lancamentos)}
                        locais={locais}
                        futura={futura}
                      />
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </EstadoConsulta>
      </Secao>

      {verFora && fora.length ? (
        <Secao
          titulo="Lançamentos fora da programação"
          nota="Da semana, nas frentes da conserva, sem item que os cubra"
          acoes={
            <Button size="sm" variant="ghost" onClick={() => setVerFora(false)}>
              Esconder
            </Button>
          }
        >
          <TabelaLancamentos lancamentos={fora} locais={locais} />
        </Secao>
      ) : null}
    </div>
  )
}

function LinhaComparativo({
  item: i,
  aberto,
  aoAlternar,
  lancamentos,
  locais,
  futura
}: {
  item: ProgramacaoItemExecucao
  aberto: boolean
  aoAlternar: () => void
  lancamentos: readonly LancamentoConserva[]
  locais: readonly LocalCad[]
  futura: boolean
}): ReactNode {
  const e = execucaoDoItem(i)
  const rot = descricaoDoItem(i)
  return (
    <>
      <tr className="border-b border-border align-top hover:bg-bg-hover">
        <td className="px-2 py-1.5">
          <span className="font-medium text-text">{i.executor_nome ?? 'Frente toda'}</span>
          <span className="block text-xs text-text-muted">
            {[
              i.servico_nome,
              i.trecho_nome,
              faixaDoItem(i) === 'Área' ? 'área' : `km ${faixaDoItem(i)}`,
              i.lados_texto
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </td>
        <td className="whitespace-nowrap px-2 py-1.5">{textoDosDias(i.dias)}</td>
        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular">{programadoTexto(i)}</td>
        <td className="whitespace-nowrap px-2 py-1.5 text-right tabular">
          {futura ? '—' : executadoTexto(i)}
        </td>
        <td className="px-2 py-1.5">
          {futura ? (
            '—'
          ) : e.fracao != null ? (
            <span className="flex min-w-[8rem] items-center gap-2">
              <BarraAvanco
                valor={e.fracao}
                tom={e.tom === 'success' ? 'success' : 'accent'}
                className="flex-1"
              />
              <span className="tabular text-xs font-semibold">{e.percentual}</span>
            </span>
          ) : (
            <span className={cn('text-xs', i.concluido ? 'text-success' : 'text-text-muted')}>
              {i.concluido ? 'Com execução' : 'Sem execução'}
            </span>
          )}
          {!futura && e.pelaEquipe ? (
            <span className="block text-xs text-success">Concluído pela equipe</span>
          ) : null}
        </td>
        <td className="whitespace-nowrap px-2 py-1.5">
          <button
            type="button"
            onClick={aoAlternar}
            aria-expanded={aberto}
            aria-label={`${aberto ? 'Esconder' : 'Mostrar'} os lançamentos de ${rot}`}
            disabled={futura}
            className="inline-flex items-center gap-1 rounded px-1 text-sm text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:text-text-dim"
          >
            {aberto ? (
              <ChevronDown size={14} aria-hidden />
            ) : (
              <ChevronRight size={14} aria-hidden />
            )}
            <span className="tabular">
              {contar(lancamentos.length, 'lançamento', 'lançamentos')}
            </span>
          </button>
        </td>
      </tr>
      {aberto ? (
        <tr className="border-b border-border">
          <td colSpan={6} className="bg-bg-elevated px-3 pb-3 pt-1">
            <TabelaLancamentos lancamentos={lancamentos} locais={locais} />
            <Button
              size="sm"
              variant="link"
              className="mt-1 px-0"
              onClick={() => navigateActiveTab(rotaLancamentos(i.frente_id, i.semana_inicio))}
            >
              <ExternalLink size={12} /> Abrir em Lançamentos da conserva
            </Button>
          </td>
        </tr>
      ) : null}
    </>
  )
}
