import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { BarraAvanco } from '../graficos'
import { TOM_TEXTO } from '../lib'
import type { AnaliseServico, Conceito, Tom } from '../analise'
import { Ajuda } from './Ajuda'
import { ddmm, escalaDe, num, qtdEm, unidadeNaEscala } from './formato'

/**
 * Peças do painel do serviço no app, em SVG/HTML feitos à mão (sem biblioteca de gráficos, como o resto da visão
 * estratégica). Rótulo direto e botão (i) em cada conceito, sem legenda.
 */

/** Título da coluna de números de um grupo de linhas ("real | previsto", "real | meta"). */
export function CabecalhoPar({ children }: { children: ReactNode }) {
  return <p className="mt-1 text-right text-2xs text-on-surface-muted">{children}</p>
}

/**
 * Uma linha "real | referência": o rótulo com o (i) e o par de números em cima, a barra com o traço da referência
 * embaixo. Os valores da barra são frações (0–1) da mesma escala.
 */
export function LinhaPar({
  rotulo,
  conceito,
  barra,
  marca,
  real,
  referencia,
  apoio,
  tom = 'muted',
  testId,
}: {
  rotulo: string
  conceito?: Conceito
  barra: number
  marca?: number | null
  real: string
  referencia: string | null
  apoio?: ReactNode
  tom?: Tom
  testId?: string
}) {
  return (
    <div className="py-1.5" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-1 pt-0.5 text-sm text-on-surface">
          {rotulo}
          {conceito && <Ajuda conceito={conceito} />}
        </span>
        <span className="flex flex-col items-end leading-tight">
          <span className="tabular text-lg">
            <span className={cn('font-semibold', TOM_TEXTO[tom])}>{real}</span>
            <span className="mx-1 text-on-surface-muted" aria-hidden>
              |
            </span>
            <span className="sr-only"> de </span>
            <span className="text-on-surface">{referencia ?? '—'}</span>
          </span>
          {apoio && <span className="tabular text-2xs text-on-surface-dim">{apoio}</span>}
        </span>
      </div>
      <BarraAvanco
        real={barra}
        esperado={marca}
        tom={tom === 'muted' ? 'accent' : tom}
        oculta
        className="mt-1 h-2.5"
      />
    </div>
  )
}

/** A variação do atraso contra 15 dias de trabalho atrás: ▲ piorou (vermelho), ▼ melhorou (verde). */
export function VariacaoAtraso({ dias, pequena }: { dias: number | null; pequena?: boolean }) {
  if (dias == null || dias === 0) return null
  const piorou = dias > 0
  return (
    <span
      className={cn(
        'tabular font-semibold',
        pequena ? 'text-xs' : 'text-base',
        piorou ? 'text-bad' : 'text-ok',
      )}
      data-testid="servico-variacao"
    >
      <span aria-hidden>{piorou ? '▲' : '▼'}</span>
      <span className="sr-only">{piorou ? 'piorou' : 'melhorou'}</span> {num(Math.abs(dias))} d
    </span>
  )
}

const AJUDA_DEGRAU: Partial<Record<string, Conceito>> = {
  dia_parado: 'dia_parado',
  ja_concluido: 'ja_concluido',
  dia_a_mais: 'dia_a_mais',
  equipe: 'equipe',
  plano_x_meta: 'plano_x_meta',
  meta_das_equipes: 'meta_das_equipes',
  rendimento: 'rendimento',
}

/**
 * A ponte "Do plano ao real" do período, em quantidade: cada nível é uma barra a partir de zero e cada passo flutua
 * de onde o anterior parou; o último nível é o real. No celular o número fica na linha do nome e a barra embaixo.
 */
export function Ponte({ an }: { an: AnaliseServico }) {
  const passos = an.ponte.passos.filter((p) => p.mostrar)
  const e = escalaDe(...passos.map((p) => p.valor))
  const un = unidadeNaEscala(e, an.serie.unidade)
  const inicios = passos.map((_, i) =>
    passos.slice(0, i).reduce((acc, x) => (x.tipo === 'nivel' ? x.valor : acc + x.valor), 0),
  )
  const linhas = passos.map((d, i) => {
    if (d.tipo === 'nivel') return { d, de: 0, ate: d.valor, ultimo: i === passos.length - 1 }
    const de = inicios[i]!
    const fim = de + d.valor
    return { d, de: Math.min(de, fim), ate: Math.max(de, fim), ultimo: false }
  })
  const escala = Math.max(1e-9, ...linhas.map((l) => l.ate))
  const pos = (v: number) => `${(Math.max(0, v) / escala) * 100}%`
  const vazio = an.ponte.valores.plano === 0 && an.ponte.valores.real === 0
  return (
    <>
      {vazio ? (
        <p className="text-xs text-on-surface-dim">Sem previsto e sem produção no período.</p>
      ) : (
        <ul
          className="space-y-1"
          aria-label={`Do plano ao real, em ${un || 'quantidade'}`}
          data-testid="servico-ponte"
        >
          {linhas.map(({ d, de, ate, ultimo }) => {
            const nivel = d.tipo === 'nivel'
            const conceito = AJUDA_DEGRAU[d.id]
            const corValor = ultimo
              ? 'font-semibold text-accent'
              : nivel
                ? 'text-on-surface'
                : d.tipo === 'neutro' || Math.abs(d.valor) < 1e-9
                  ? 'text-on-surface-dim'
                  : d.valor < 0
                    ? 'text-bad'
                    : 'text-ok'
            const barra = ultimo
              ? 'bg-accent'
              : nivel
                ? d.id === 'plano'
                  ? 'border border-dashed border-on-surface-dim'
                  : 'border border-on-surface-dim'
                : d.tipo === 'neutro'
                  ? 'bg-border-strong'
                  : d.valor < 0
                    ? 'bg-bad'
                    : 'bg-ok'
            return (
              <li key={d.id} data-degrau={d.id}>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'flex items-center gap-1 text-sm',
                      nivel ? 'text-on-surface' : 'pl-3 text-on-surface-dim',
                    )}
                  >
                    {d.rotulo}
                    {conceito && <Ajuda conceito={conceito} />}
                  </span>
                  <span className={cn('tabular text-sm', corValor)}>
                    {!nivel && d.valor > 0 ? '+' : ''}
                    {qtdEm(d.valor, e)}
                  </span>
                </div>
                <div className="relative h-2.5" aria-hidden>
                  <div
                    className={cn('absolute inset-y-0', barra)}
                    style={{ left: pos(de), width: `max(2px, calc(${pos(ate)} - ${pos(de)}))` }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {an.ponte.semMeta && (
        <p className="mt-2 text-xs text-on-surface-dim">
          Serviço sem meta na composição: a régua é o plano por equipe.
        </p>
      )}
    </>
  )
}

export interface BlocoRitmo {
  /** equipe (ou encarregado); '' = sem */
  id: string
  q: number
}

export interface ColunaRitmo {
  /** dia (ou segunda-feira da semana) */
  d: string
  plano: number
  real: number
  /** meta × equipes que trabalharam; nulo em dia parado ou sem meta */
  alvo: number | null
  /** média de 15 dias no último dia da coluna */
  media: number | null
  /** o produzido por equipe; sem a divisão, um bloco só */
  blocos?: BlocoRitmo[]
}

/**
 * O ritmo do serviço, uma coluna por dia de trabalho (ou por semana): o contorno é a meta das equipes que
 * trabalharam, o preenchido é o produzido (um bloco por equipe), o tracejado é o plano e a linha é a média de 15 dias.
 */
export function RitmoDiario({
  colunas,
  descricao,
  destaque,
  rotuloFim,
}: {
  colunas: ColunaRitmo[]
  /** o que o gráfico mostra, para o leitor de tela */
  descricao: string
  /** a equipe (ou encarregado) em foco: os blocos dela ficam fortes e os dos outros, claros */
  destaque?: string | null
  /** rótulo do último dia ("hoje") */
  rotuloFim?: string
}) {
  const W = 320
  const H = 170
  // rótulos com 13 unidades num desenho de 320 de largura: 12 px ou mais numa tela de 360
  const m = { esq: 2, dir: 48, topo: 8, base: 20 }
  const plotW = W - m.esq - m.dir
  const plotH = H - m.topo - m.base
  const n = Math.max(1, colunas.length)
  const banda = plotW / n
  const larg = Math.max(1, Math.min(16, banda * 0.72))
  const yMax =
    Math.max(1e-9, ...colunas.map((c) => Math.max(c.plano, c.real, c.alvo ?? 0, c.media ?? 0))) *
    1.08
  const y = (v: number) => m.topo + plotH - (Math.max(0, v) / yMax) * plotH
  const x0 = (i: number) => m.esq + i * banda
  const meio = (i: number) => x0(i) + banda / 2
  const base = m.topo + plotH

  let caminhoPlano = ''
  colunas.forEach((c, i) => {
    const yy = y(c.plano).toFixed(1)
    caminhoPlano += `${i === 0 ? 'M' : 'L'}${x0(i).toFixed(1)},${yy} L${(x0(i) + banda).toFixed(1)},${yy} `
  })
  const pontosMedia = colunas
    .map((c, i) => (c.media == null ? null : ([meio(i), y(c.media)] as const)))
    .filter((p): p is readonly [number, number] => p !== null)
  const ultimaMedia = pontosMedia[pontosMedia.length - 1]
  const ultimo = colunas[colunas.length - 1]
  const yRotPlano = ultimo && ultimo.plano > 0 ? y(ultimo.plano) : null
  let yRotMedia = ultimaMedia ? ultimaMedia[1] : null
  if (yRotMedia != null && yRotPlano != null && Math.abs(yRotMedia - yRotPlano) < 15)
    yRotMedia = yRotMedia >= yRotPlano ? yRotPlano + 15 : yRotPlano - 15
  const xRot = m.esq + plotW + 5

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mx-auto h-auto w-full max-w-md"
      role="img"
      aria-label={descricao}
      data-testid="servico-ritmo"
    >
      <line x1={m.esq} x2={m.esq + plotW} y1={base} y2={base} stroke="var(--border-strong)" />
      {colunas.map((c, i) => {
        const xb = meio(i) - larg / 2
        const blocos: BlocoRitmo[] =
          c.blocos && c.blocos.length ? c.blocos : c.real > 0 ? [{ id: '', q: c.real }] : []
        let topo = base
        return (
          <g key={c.d}>
            {blocos.map((b, j) => {
              const h = base - y(b.q)
              topo -= h
              const forte = !destaque || b.id === destaque
              return (
                <rect
                  key={`${b.id}-${j}`}
                  x={xb}
                  y={topo}
                  width={larg}
                  height={Math.max(0, h)}
                  fill="var(--chart-real)"
                  fillOpacity={forte ? (destaque ? 0.85 : 0.45) : 0.15}
                  stroke="var(--bg-panel)"
                  strokeWidth={blocos.length > 1 ? 1 : 0}
                />
              )
            })}
            {c.alvo != null && c.alvo > 0 && (
              <rect
                x={xb}
                y={y(c.alvo)}
                width={larg}
                height={base - y(c.alvo)}
                fill="none"
                stroke="var(--text-muted)"
                strokeWidth={1}
              />
            )}
          </g>
        )
      })}
      {colunas.length > 0 && (
        <path
          d={caminhoPlano}
          fill="none"
          stroke="var(--text)"
          strokeWidth={1.25}
          strokeDasharray="4 3"
        />
      )}
      {pontosMedia.length > 1 && (
        <polyline
          points={pontosMedia.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}
          fill="none"
          stroke="var(--chart-real)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      )}
      {ultimaMedia && (
        <circle cx={ultimaMedia[0]} cy={ultimaMedia[1]} r={3} fill="var(--chart-real)" />
      )}
      {yRotPlano != null && (
        <text x={xRot} y={yRotPlano + 4} fontSize={13} fill="var(--text)">
          plano
        </text>
      )}
      {yRotMedia != null && (
        <text x={xRot} y={yRotMedia + 4} fontSize={13} fill="var(--chart-real)">
          média
        </text>
      )}
      {colunas.length > 0 && (
        <>
          <text x={m.esq} y={H - 4} fontSize={13} fill="var(--text-dim)">
            {ddmm(colunas[0]!.d)}
          </text>
          {colunas.length > 1 && (
            <text
              x={Math.min(meio(colunas.length - 1), m.esq + plotW)}
              y={H - 4}
              fontSize={13}
              textAnchor="end"
              fill="var(--text)"
              fontWeight={rotuloFim ? 600 : 400}
            >
              {rotuloFim ?? ddmm(colunas[colunas.length - 1]!.d)}
            </text>
          )}
        </>
      )}
    </svg>
  )
}

export interface PontoCurvaServico {
  d: string
  /** acumulados em fração do total do serviço (nulo = sem a série naquele dia) */
  p: number | null
  r: number | null
  j: number | null
}

const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

/**
 * A curva S do serviço, em % do total: o plano (tracejado), o realizado até hoje e a projeção no ritmo da média de
 * 15 dias, com o atraso previsto escrito na ponta da projeção. O eixo do tempo é proporcional às datas.
 */
export function CurvaServico({
  pontos,
  hoje,
  rotuloFim,
}: {
  pontos: PontoCurvaServico[]
  hoje: string
  /** o texto na ponta da projeção ("+12 d") e o tom */
  rotuloFim?: { texto: string; tom: Tom } | null
}) {
  const W = 320
  const H = 172
  // o respiro de cima é o lugar do rótulo da projeção quando ela termina nos 100%
  const pad = { l: 40, r: 10, t: 24, b: 22 }
  if (pontos.length < 2) return null
  const ini = t(pontos[0]!.d)
  const fim = Math.max(t(pontos[pontos.length - 1]!.d), ini + 864e5)
  const maxY = Math.max(1, ...pontos.map((p) => Math.max(p.p ?? 0, p.r ?? 0, p.j ?? 0)))
  const x = (d: string) => pad.l + ((t(d) - ini) / (fim - ini)) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - v / maxY) * (H - pad.t - pad.b)
  const linha = (k: 'p' | 'r' | 'j') =>
    pontos
      .filter((p) => p[k] != null)
      .map((p) => `${x(p.d).toFixed(1)},${y(p[k]!).toFixed(1)}`)
      .join(' ')
  const mes = (s: string) => `${s.slice(5, 7)}/${s.slice(2, 4)}`
  const comReal = pontos.filter((p) => p.r != null)
  const ultimoReal = comReal[comReal.length - 1]
  const comProj = pontos.filter((p) => p.j != null)
  const fimProj = comProj[comProj.length - 1]
  const xHoje = t(hoje) >= ini && t(hoje) <= fim ? x(hoje) : null
  const COR: Record<Tom, string> = {
    ok: 'var(--success)',
    warn: 'var(--warn)',
    bad: 'var(--danger)',
    muted: 'var(--text-muted)',
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mx-auto h-auto w-full max-w-md"
      role="img"
      aria-label="Curva S do serviço: plano, realizado e projeção acumulados, em percentual do total"
      data-testid="servico-curva"
    >
      {[0, 0.25, 0.5, 0.75, 1].map((g) => (
        <g key={g}>
          <line
            x1={pad.l}
            x2={W - pad.r}
            y1={y(g * maxY)}
            y2={y(g * maxY)}
            stroke="var(--chart-grade)"
            strokeWidth={1}
          />
          <text
            x={pad.l - 4}
            y={y(g * maxY) + 4}
            textAnchor="end"
            fontSize={13}
            fill="var(--text-dim)"
          >
            {Math.round(g * maxY * 100)}%
          </text>
        </g>
      ))}
      <text x={pad.l} y={H - 4} fontSize={13} fill="var(--text-dim)">
        {mes(pontos[0]!.d)}
      </text>
      <text x={W - pad.r} y={H - 4} fontSize={13} fill="var(--text-dim)" textAnchor="end">
        {mes(pontos[pontos.length - 1]!.d)}
      </text>
      {xHoje != null && (
        <line
          x1={xHoje}
          x2={xHoje}
          y1={pad.t}
          y2={H - pad.b}
          stroke="var(--text-dim)"
          strokeDasharray="2 3"
        />
      )}
      <polyline
        points={linha('p')}
        fill="none"
        stroke="var(--text-muted)"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      {comProj.length > 1 && (
        <polyline
          points={linha('j')}
          fill="none"
          stroke={COR[rotuloFim?.tom ?? 'muted']}
          strokeWidth={1.75}
          strokeDasharray="2 3"
        />
      )}
      <polyline points={linha('r')} fill="none" stroke="var(--chart-real)" strokeWidth={2} />
      {ultimoReal && (
        <circle cx={x(ultimoReal.d)} cy={y(ultimoReal.r!)} r={3} fill="var(--chart-real)" />
      )}
      {fimProj && rotuloFim && comProj.length > 1 && (
        <>
          <circle
            cx={x(fimProj.d)}
            cy={y(fimProj.j!)}
            r={3}
            fill="var(--bg-panel)"
            stroke={COR[rotuloFim.tom]}
            strokeWidth={1.5}
          />
          <text
            x={x(fimProj.d)}
            y={y(fimProj.j!) - 8}
            fontSize={13}
            fontWeight={600}
            textAnchor={x(fimProj.d) > W - 60 ? 'end' : 'middle'}
            fill={COR[rotuloFim.tom]}
          >
            {rotuloFim.texto}
          </text>
        </>
      )}
    </svg>
  )
}
