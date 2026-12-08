import { type ReactNode } from 'react'
import { useLargura } from '@/hooks/useLargura'

export interface BlocoRitmo {
  /** equipe (ou encarregado) */
  id: string
  nome: string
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

const ddmm = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/**
 * O ritmo do serviço, uma coluna por dia (ou por semana): o contorno é a meta das equipes que trabalharam, o
 * preenchido é o produzido (um bloco por equipe), o tracejado é o plano e a linha é a média de 15 dias. Rótulo direto,
 * sem legenda; a dica de cada coluna traz os números.
 */
export function RitmoDiario({
  colunas,
  formatar,
  descricao,
  destaque,
  rotuloFim,
  porSemana = false,
  altura = 200
}: {
  colunas: ColunaRitmo[]
  formatar: (v: number) => string
  /** o que o gráfico mostra, para o leitor de tela */
  descricao: string
  /** a equipe em foco: os blocos dela ficam fortes e os dos outros, claros */
  destaque?: string | null
  /** rótulo do último dia ("hoje") */
  rotuloFim?: string
  porSemana?: boolean
  altura?: number
}): ReactNode {
  const [ref, largura] = useLargura<HTMLDivElement>()
  const margem = { esq: 4, dir: 112, topo: 10, base: 22 }
  const w = Math.max(160, largura)
  const plotW = Math.max(40, w - margem.esq - margem.dir)
  const plotH = Math.max(40, altura - margem.topo - margem.base)
  const n = Math.max(1, colunas.length)
  const banda = plotW / n
  const larg = Math.max(1, Math.min(28, banda * 0.72))
  const yMax =
    Math.max(1e-9, ...colunas.map((c) => Math.max(c.plano, c.real, c.alvo ?? 0, c.media ?? 0))) *
    1.08
  const y = (v: number): number => margem.topo + plotH - (Math.max(0, v) / yMax) * plotH
  const x0 = (i: number): number => margem.esq + i * banda
  const meio = (i: number): number => x0(i) + banda / 2
  const base = margem.topo + plotH

  // plano em degraus, de borda a borda de cada coluna
  let caminhoPlano = ''
  colunas.forEach((c, i) => {
    const yy = y(c.plano)
    caminhoPlano += `${i === 0 ? 'M' : 'L'}${x0(i)},${yy} L${x0(i) + banda},${yy} `
  })
  const pontosMedia = colunas
    .map((c, i) => (c.media == null ? null : ([meio(i), y(c.media)] as const)))
    .filter((p): p is readonly [number, number] => p !== null)
  const ultimaMedia = pontosMedia.at(-1)
  const ultimoPlano = colunas.at(-1)
  const yRotPlano = ultimoPlano ? y(ultimoPlano.plano) : null
  let yRotMedia = ultimaMedia ? ultimaMedia[1] : null
  if (yRotMedia != null && yRotPlano != null && Math.abs(yRotMedia - yRotPlano) < 16)
    yRotMedia = yRotMedia >= yRotPlano ? yRotPlano + 16 : yRotPlano - 16
  const xRot = margem.esq + plotW + 8

  return (
    <div ref={ref} className="w-full">
      <svg width={w} height={altura} role="img" aria-label={descricao} className="block">
        <line
          x1={margem.esq}
          x2={margem.esq + plotW}
          y1={base}
          y2={base}
          stroke="var(--border-strong)"
        />
        {colunas.map((c, i) => {
          const xb = meio(i) - larg / 2
          const blocos: BlocoRitmo[] =
            c.blocos && c.blocos.length
              ? c.blocos
              : c.real > 0
                ? [{ id: '', nome: '', q: c.real }]
                : []
          let topo = base
          const dica =
            `${porSemana ? 'Semana de ' : ''}${ddmm(c.d)}: produzido ${formatar(c.real)}` +
            (c.alvo != null ? `, meta das equipes ${formatar(c.alvo)}` : '') +
            `, plano ${formatar(c.plano)}` +
            (c.media != null ? `, média de 15 dias ${formatar(c.media)}` : '') +
            (blocos.length > 1 || (blocos[0]?.nome ?? '') !== ''
              ? ` (${blocos.map((b) => `${b.nome || 'sem equipe'} ${formatar(b.q)}`).join('; ')})`
              : '')
          return (
            <g key={c.d}>
              <title>{dica}</title>
              <rect x={x0(i)} y={margem.topo} width={banda} height={plotH} fill="transparent" />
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
                    fill="var(--accent)"
                    fillOpacity={forte ? (destaque ? 0.85 : 0.4) : 0.15}
                    stroke="var(--bg-panel)"
                    strokeWidth={blocos.length > 1 ? 1 : 0}
                  />
                )
              })}
              {c.alvo != null && c.alvo > 0 ? (
                <rect
                  x={xb}
                  y={y(c.alvo)}
                  width={larg}
                  height={base - y(c.alvo)}
                  fill="none"
                  stroke="var(--text-muted)"
                  strokeWidth={1}
                />
              ) : null}
            </g>
          )
        })}
        {colunas.length ? (
          <path
            d={caminhoPlano}
            fill="none"
            stroke="var(--text)"
            strokeWidth={1.25}
            strokeDasharray="4 3"
          />
        ) : null}
        {pontosMedia.length > 1 ? (
          <polyline
            points={pontosMedia.map((p) => p.join(',')).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ) : null}
        {ultimaMedia ? (
          <circle cx={ultimaMedia[0]} cy={ultimaMedia[1]} r={3.5} fill="var(--accent)" />
        ) : null}
        {yRotPlano != null && ultimoPlano && ultimoPlano.plano > 0 ? (
          <text x={xRot} y={yRotPlano + 4} fontSize={12} fill="var(--text)">
            plano
          </text>
        ) : null}
        {yRotMedia != null ? (
          <text x={xRot} y={yRotMedia + 4} fontSize={12} fill="var(--accent)">
            média 15 dias
          </text>
        ) : null}
        {colunas.length ? (
          <>
            <text x={margem.esq} y={altura - 5} fontSize={12} fill="var(--text-muted)">
              {ddmm(colunas[0].d)}
            </text>
            {colunas.length > 1 ? (
              <text
                x={meio(colunas.length - 1)}
                y={altura - 5}
                fontSize={12}
                textAnchor="middle"
                fill="var(--text)"
                fontWeight={rotuloFim ? 600 : 400}
              >
                {rotuloFim ?? ddmm(colunas[colunas.length - 1].d)}
              </text>
            ) : null}
          </>
        ) : null}
      </svg>
    </div>
  )
}
