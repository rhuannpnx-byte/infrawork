/** Peças repetidas nas abas do dashboard da conserva: formatos, o gráfico das semanas e a tabela de tempos. */
import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import { CHART_THEME, axisStyle, tooltipProps } from '@/components/charts/theme'
import { formatNumber } from '@/lib/format'
import { diaMesBR } from '@/lib/format/local-date'
import { cn } from '@/lib/utils'
import type { SemanaPainel, TempoAtendimento } from '../calculo'

export const CAB = 'whitespace-nowrap px-3 py-2 text-left font-semibold'
export const CAB_NUM = 'whitespace-nowrap px-3 py-2 text-right font-semibold'
export const CEL = 'px-3 py-1.5 align-top'
export const CEL_NUM = 'px-3 py-1.5 text-right tabular align-top whitespace-nowrap'
export const LINHA = 'border-b border-border last:border-b-0'
export const CABECALHO =
  'border-b border-border bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

/** 0,87 → "87%" */
export const pct = (v: number | null | undefined, casas = 0): string =>
  v == null ? '—' : `${formatNumber(v * 100, casas)}%`

/** Dias com fração → "9 h" abaixo de um dia, "2,4 dias" a partir dele. */
export const fmtDias = (d: number | null | undefined): string =>
  d == null
    ? '—'
    : d < 1
      ? `${formatNumber(d * 24, 0)} h`
      : `${formatNumber(d, 1)} ${d < 1.05 ? 'dia' : 'dias'}`

export const fmtKm = (km: number | null | undefined, casas = 1): string =>
  km == null ? '—' : `${formatNumber(km, casas)} km`

/** O tom de um atendimento (programação cumprida, demandas no prazo). */
export const tomDe = (v: number | null): 'neutro' | 'success' | 'warn' | 'danger' =>
  v == null ? 'neutro' : v >= 0.9 ? 'success' : v >= 0.7 ? 'warn' : 'danger'

/** Tabela que rola na horizontal quando a tela é estreita. */
export function Tabela({
  rotulo,
  minimo,
  children
}: {
  rotulo: string
  minimo?: string
  children: ReactNode
}): ReactNode {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={rotulo}>
      <table className={cn('w-full border-collapse text-sm', minimo)}>{children}</table>
    </div>
  )
}

/** O % cumprido de cada semana: a semana em andamento fica clara; a futura não entra. */
export function GraficoSemanas({
  semanas,
  altura = 220
}: {
  semanas: readonly SemanaPainel[]
  altura?: number
}): ReactNode {
  const dados = semanas
    .filter((s) => s.momento !== 'futura' && s.atendimento != null)
    .map((s) => ({
      semana: diaMesBR(s.inicio),
      valor: Math.round((s.atendimento ?? 0) * 1000) / 10,
      momento: s.momento,
      itens: s.itens,
      cumpridos: s.cumpridos
    }))
  if (!dados.length)
    return <p className="py-6 text-sm text-text-muted">Sem programação no período.</p>
  const resumo = dados
    .map(
      (d) =>
        `semana de ${d.semana}: ${formatNumber(d.valor, 0)}%${d.momento === 'em_andamento' ? ' até agora' : ''}`
    )
    .join('; ')
  return (
    <figure aria-label={`Programação cumprida por semana: ${resumo}.`} className="m-0">
      <div style={{ height: altura }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dados} margin={{ top: 18, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={CHART_THEME.gridStroke} strokeDasharray="2 3" vertical={false} />
            <XAxis dataKey="semana" tick={axisStyle} stroke={CHART_THEME.axisStroke} />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              tick={axisStyle}
              stroke={CHART_THEME.axisStroke}
              tickFormatter={(v: number) => `${v}%`}
            />
            <Tooltip
              {...tooltipProps}
              cursor={{ fill: 'var(--bg-hover)' }}
              labelFormatter={(l) => `Semana de ${l}`}
              formatter={(v, _n, p) => {
                const d = (p as { payload?: (typeof dados)[number] }).payload
                return [
                  `${formatNumber(Number(v), 0)}% (${d?.cumpridos ?? 0} de ${d?.itens ?? 0} itens)${d?.momento === 'em_andamento' ? ', em andamento' : ''}`,
                  'Cumprido'
                ]
              }}
            />
            <Bar
              dataKey="valor"
              minPointSize={2}
              maxBarSize={34}
              isAnimationActive={false}
              radius={[2, 2, 0, 0]}
            >
              {dados.map((d) => (
                <Cell
                  key={d.semana}
                  fill={
                    d.valor >= 90
                      ? 'var(--success)'
                      : d.valor >= 70
                        ? 'var(--warn)'
                        : 'var(--danger)'
                  }
                  fillOpacity={d.momento === 'em_andamento' ? 0.4 : 0.9}
                />
              ))}
              <LabelList
                dataKey="valor"
                position="top"
                formatter={(v) => `${formatNumber(Number(v), 0)}%`}
                style={{ fontSize: 11, fill: 'var(--text)' }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {dados.some((d) => d.momento === 'em_andamento') ? (
        <figcaption className="mt-1 text-xs text-text-muted">
          A barra clara é a semana em andamento: ainda pode subir.
        </figcaption>
      ) : null}
    </figure>
  )
}

/** O tempo de atendimento por grupo, com a barra da média proporcional ao mais lento. */
export function TabelaTempo({
  linhas,
  rotulo,
  coluna,
  limite
}: {
  linhas: readonly TempoAtendimento[]
  rotulo: string
  coluna: string
  limite?: number
}): ReactNode {
  if (!linhas.length)
    return <p className="py-6 text-sm text-text-muted">Nenhuma demanda atendida no período.</p>
  const max = Math.max(...linhas.map((l) => l.media), 1e-9)
  const vis = limite ? linhas.slice(0, limite) : linhas
  return (
    <Tabela rotulo={rotulo}>
      <thead className={CABECALHO}>
        <tr>
          <th className={CAB}>{coluna}</th>
          <th className={cn(CAB, 'w-[38%]')}>Tempo médio</th>
          <th className={CAB_NUM}>Mediana</th>
          <th className={CAB_NUM}>Atendidas</th>
          <th className={CAB_NUM}>No prazo</th>
        </tr>
      </thead>
      <tbody>
        {vis.map((l) => (
          <tr key={l.chave} className={LINHA}>
            <td className={cn(CEL, 'max-w-[16rem] truncate')} title={l.rotulo}>
              {l.rotulo}
            </td>
            <td className={CEL}>
              <div className="flex items-center gap-2">
                <div className="h-2 min-w-0 flex-1 bg-bg-elevated">
                  <div
                    className="h-full bg-accent"
                    style={{ width: `${(l.media / max) * 100}%` }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right tabular">{fmtDias(l.media)}</span>
              </div>
            </td>
            <td className={CEL_NUM}>{fmtDias(l.mediana)}</td>
            <td className={CEL_NUM}>{formatNumber(l.atendidas, 0)}</td>
            <td className={CEL_NUM}>{pct(l.atendidas ? l.noPrazo / l.atendidas : null)}</td>
          </tr>
        ))}
      </tbody>
    </Tabela>
  )
}
