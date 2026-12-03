/** O mês do diário: em calendário (segunda a domingo) ou em lista, com a situação de cada dia. */
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, CloudRain, Send } from 'lucide-react'
import { IconButton } from '@/components/ui/IconButton'
import { cn } from '@/lib/utils'
import {
  dataBR,
  descricaoDoDia,
  diaSemanaIso,
  mesDoDia,
  nomeDiaSemana,
  nomeMes,
  ROTULO_SITUACAO_DIA,
  semanasDoMes,
  type Dia
} from '../regras'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** O mês em uso, com as setas para o anterior e o seguinte (até o mês de hoje). */
export function NavegacaoMes({
  mes,
  hoje,
  aoIr
}: {
  mes: string
  hoje: string
  aoIr: (n: number) => void
}): ReactNode {
  const noMesDeHoje = mes >= mesDoDia(hoje)
  return (
    <div className="flex items-center gap-1">
      <IconButton aria-label="Mês anterior" onClick={() => aoIr(-1)}>
        <ChevronLeft size={16} />
      </IconButton>
      <h2
        className="min-w-[10.5rem] text-center text-base font-semibold text-text"
        aria-live="polite"
      >
        {maiuscula(nomeMes(mes))}
      </h2>
      <IconButton
        aria-label="Próximo mês"
        onClick={() => aoIr(1)}
        disabled={noMesDeHoje}
        title={noMesDeHoje ? 'Os próximos meses ainda não têm diário' : undefined}
      >
        <ChevronRight size={16} />
      </IconButton>
    </div>
  )
}

const DIAS_CURTOS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

/** A cor do marcador de cada situação (o pendente sem diário fica em atenção). */
function corMarcador(d: Dia): string {
  if (d.situacao === 'aprovado' || d.situacao === 'enviado') return 'bg-success'
  if (d.situacao === 'rascunho') return 'bg-accent'
  if (d.pendente) return 'bg-warn'
  return 'bg-transparent'
}

function textoSituacao(d: Dia): string {
  if (d.situacao === 'sem_diario') return d.pendente ? 'Pendente' : ''
  return ROTULO_SITUACAO_DIA[d.situacao]
}

export function CalendarioMes({
  mes,
  dias,
  selecionado,
  comLancamentos,
  aoEscolher
}: {
  mes: string
  dias: readonly Dia[]
  selecionado: string | null
  /** a equipe vê o número de lançamentos (o cliente, não) */
  comLancamentos: boolean
  aoEscolher: (data: string) => void
}): ReactNode {
  const porData = new Map(dias.map((d) => [d.data, d]))
  return (
    <table
      className="w-full table-fixed border-separate border-spacing-1"
      aria-label="Dias do mês com a situação do diário"
      data-sem-ajuste
    >
      <thead>
        <tr>
          {DIAS_CURTOS.map((d) => (
            <th key={d} scope="col" className={cn(CAB, 'pb-0.5 text-center font-semibold')}>
              {d}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {semanasDoMes(mes).map((semana, i) => (
          <tr key={i}>
            {semana.map((data, j) => {
              const d = data ? porData.get(data) : undefined
              if (!data || !d) return <td key={j} aria-hidden />
              const sel = selecionado === data
              return (
                <td key={j} className="p-0">
                  <button
                    type="button"
                    disabled={d.futuro}
                    title={d.futuro ? 'Dia futuro: o diário ainda não pode ser feito' : undefined}
                    aria-label={descricaoDoDia(d, comLancamentos)}
                    aria-pressed={sel}
                    aria-current={d.hoje ? 'date' : undefined}
                    onClick={() => aoEscolher(data)}
                    className={cn(
                      'flex h-14 w-full flex-col justify-between rounded border px-1.5 py-1 text-left transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      'disabled:cursor-not-allowed disabled:opacity-50',
                      d.pendente
                        ? 'border-warn/60 bg-warn/10 hover:bg-warn/20'
                        : 'border-border bg-bg-panel hover:bg-bg-hover',
                      sel && 'ring-2 ring-accent'
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-0.5">
                      <span
                        className={cn(
                          'tabular text-sm font-semibold',
                          d.hoje ? 'text-accent underline underline-offset-2' : 'text-text'
                        )}
                      >
                        {Number(data.slice(8))}
                      </span>
                      {d.chuva ? (
                        <CloudRain size={13} className="shrink-0 text-accent" aria-hidden />
                      ) : null}
                    </span>
                    <span className="flex min-w-0 items-center gap-1">
                      <span
                        className={cn('h-2 w-2 shrink-0 rounded-full', corMarcador(d))}
                        aria-hidden
                      />
                      {d.situacao === 'enviado' ? (
                        <Send size={11} className="shrink-0 text-success" aria-hidden />
                      ) : null}
                      {comLancamentos && d.lancamentos > 0 ? (
                        <span className="tabular text-2xs text-text-muted">{d.lancamentos}</span>
                      ) : null}
                    </span>
                  </button>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ListaMes({
  dias,
  selecionado,
  comLancamentos,
  aoEscolher
}: {
  dias: readonly Dia[]
  selecionado: string | null
  comLancamentos: boolean
  aoEscolher: (data: string) => void
}): ReactNode {
  return (
    <div
      className="overflow-x-auto rounded border border-border"
      tabIndex={0}
      role="region"
      aria-label="Dias do mês em lista"
    >
      <table className="w-full text-sm" data-sem-ajuste>
        <thead className="border-b border-border bg-bg-elevated">
          <tr className={CAB}>
            <th scope="col" className="px-2 py-1.5 text-left font-semibold">
              Dia
            </th>
            <th scope="col" className="px-2 py-1.5 text-left font-semibold">
              Situação
            </th>
            {comLancamentos ? (
              <th scope="col" className="px-2 py-1.5 text-right font-semibold">
                Lanç.
              </th>
            ) : null}
            <th scope="col" className="px-2 py-1.5 text-right font-semibold">
              Ativ.
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-semibold">
              Fotos
            </th>
          </tr>
        </thead>
        <tbody>
          {dias.map((d) => (
            <tr
              key={d.data}
              className={cn(
                'border-b border-border last:border-0',
                d.pendente && 'bg-warn/10',
                selecionado === d.data && 'bg-bg-active'
              )}
            >
              <td className="px-2 py-1">
                <button
                  type="button"
                  disabled={d.futuro}
                  title={d.futuro ? 'Dia futuro: o diário ainda não pode ser feito' : undefined}
                  onClick={() => aoEscolher(d.data)}
                  aria-label={descricaoDoDia(d, comLancamentos)}
                  aria-pressed={selecionado === d.data}
                  className="flex items-center gap-1.5 rounded text-left text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="tabular font-medium">{dataBR(d.data).slice(0, 5)}</span>
                  <span className="text-text-muted">
                    {nomeDiaSemana(diaSemanaIso(d.data)).slice(0, 3)}
                  </span>
                  {d.chuva ? <CloudRain size={13} className="text-accent" aria-hidden /> : null}
                </button>
              </td>
              <td className="px-2 py-1">
                <span className="flex items-center gap-1.5">
                  <span className={cn('h-2 w-2 rounded-full', corMarcador(d))} aria-hidden />
                  <span className={cn(d.pendente ? 'text-warn' : 'text-text-muted')}>
                    {textoSituacao(d) || '—'}
                  </span>
                </span>
              </td>
              {comLancamentos ? (
                <td className="tabular px-2 py-1 text-right">{d.lancamentos || '—'}</td>
              ) : null}
              <td className="tabular px-2 py-1 text-right">
                {d.diario ? d.diario.atividades_total : '—'}
              </td>
              <td className="tabular px-2 py-1 text-right">
                {d.diario ? d.diario.fotos_total : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function LegendaMes({
  comLancamentos,
  comEnviados
}: {
  comLancamentos: boolean
  /** algum dia do mês já foi enviado ao sistema de diário */
  comEnviados: boolean
}): ReactNode {
  const item = (cor: string, texto: string): ReactNode => (
    <span className="flex items-center gap-1.5">
      <span className={cn('h-2 w-2 rounded-full', cor)} aria-hidden />
      {texto}
    </span>
  )
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
      {item('bg-success', 'Aprovado')}
      {comEnviados ? (
        <span className="flex items-center gap-1.5">
          <Send size={11} className="text-success" aria-hidden /> Enviado ao sistema de diário
        </span>
      ) : null}
      {comLancamentos ? item('bg-accent', 'Rascunho') : null}
      {comLancamentos ? item('bg-warn', 'Pendente: com lançamento e sem diário aprovado') : null}
      {comLancamentos ? (
        <span className="flex items-center gap-1.5">
          <span className="tabular font-semibold text-text-muted">12</span> Lançamentos do dia
        </span>
      ) : null}
      <span className="flex items-center gap-1.5">
        <CloudRain size={13} className="text-accent" aria-hidden /> Chuva
      </span>
    </div>
  )
}
