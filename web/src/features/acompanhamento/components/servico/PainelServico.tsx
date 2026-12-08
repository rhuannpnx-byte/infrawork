import { useMemo, type ReactNode } from 'react'
import { Ajuda } from '@/components/ui/ajuda'
import { CabecalhoPar, LinhaPar } from '@/components/ui/linha-par'
import { CurvaS, type MarcoCurvaS, type PontoCurvaS } from '@/components/charts/CurvaS'
import { PonteQuantidade, type DegrauPonte } from '@/components/charts/PonteQuantidade'
import { RitmoDiario, type ColunaRitmo } from '@/components/charts/RitmoDiario'
import {
  analisarServico,
  curva,
  leituraPrazo,
  prepararDaObra,
  ritmoPorSemana,
  tomRazao,
  type AnaliseServico,
  type Conceito,
  type Curva,
  type Periodo,
  type SeriesObra
} from '@/features/acompanhamento/lib/analise-servico'
import type { ProducaoEnriquecida } from '@/types/acompanhamento'
import { cn } from '@/lib/utils'
import {
  ajudaDe,
  ddmm,
  escalaDe,
  num,
  pct,
  qtd,
  TOM_PAR,
  TOM_TINTA,
  unidadeNaEscala,
  type Escala
} from './formato'

/** A variação do atraso contra 15 dias elegíveis atrás: ▲ piorou (vermelho), ▼ melhorou (verde). */
export function VariacaoAtraso({ dias }: { dias: number | null }): ReactNode {
  if (dias == null || dias === 0) return null
  const piorou = dias > 0
  return (
    <span
      className={cn('tabular text-lg font-semibold', piorou ? 'text-danger' : 'text-success')}
      title={`${piorou ? 'Piorou' : 'Melhorou'} ${Math.abs(dias)} dias em relação a 15 dias de trabalho atrás`}
    >
      <span aria-hidden>{piorou ? '▲' : '▼'}</span>
      <span className="sr-only">{piorou ? 'piorou' : 'melhorou'}</span> {num(Math.abs(dias))} d
    </span>
  )
}

const MAX_PONTOS = 420

/** Pontos diários (ou semanais, se o eixo for longo) com o previsto, o realizado e a projeção acumulados. */
function pontosDaCurva(c: Curva, hoje: string): PontoCurvaS[] {
  const datas = [...c.plano, ...c.real, ...c.projecao].map((p) => p.d).sort()
  if (!datas.length) return []
  const ini = datas[0]
  const fim = datas[datas.length - 1] > hoje ? datas[datas.length - 1] : hoje
  const t0 = Date.parse(ini + 'T00:00:00Z')
  const total = Math.round((Date.parse(fim + 'T00:00:00Z') - t0) / 864e5)
  const passo = Math.max(1, Math.ceil(total / MAX_PONTOS))
  const dias: string[] = []
  for (let i = 0; i <= total; i += passo)
    dias.push(new Date(t0 + i * 864e5).toISOString().slice(0, 10))
  if (dias[dias.length - 1] !== fim) dias.push(fim)
  const ate = (serie: { d: string; acumulado: number }[], d: string): number | null => {
    let v: number | null = null
    for (const p of serie) {
      if (p.d > d) break
      v = p.acumulado
    }
    return v
  }
  const fimProj = c.projecao.at(-1)?.d ?? null
  const iniProj = c.projecao[0]?.d ?? null
  return dias.map((d) => ({
    data: d,
    previsto: c.plano.length ? (ate(c.plano, d) ?? 0) : null,
    realizado: d <= hoje ? (ate(c.real, d) ?? 0) : null,
    projecao: iniProj && fimProj && d >= iniProj && d <= fimProj ? ate(c.projecao, d) : null
  }))
}

/** O produzido por equipe em cada dia (ou semana), para os blocos do gráfico de ritmo. */
function blocosPorDia(
  linhas: ProducaoEnriquecida[],
  porSemana: boolean,
  por: 'equipe' | 'encarregado' = 'equipe'
): Map<string, { id: string; nome: string; q: number }[]> {
  const chave = (d: string): string => {
    if (!porSemana) return d
    const t = new Date(d + 'T00:00:00Z')
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
    return t.toISOString().slice(0, 10)
  }
  const m = new Map<string, Map<string, { id: string; nome: string; q: number }>>()
  for (const l of linhas) {
    const q = Number(l.qtd_convertida ?? l.qtd ?? 0)
    if (!(q > 0)) continue
    const k = chave(l.data)
    const porEq = m.get(k) ?? new Map()
    m.set(k, porEq)
    const id = (por === 'equipe' ? l.equipe_id : l.encarregado_id) ?? ''
    const nome =
      por === 'equipe'
        ? (l.equipe_display_nome ?? 'Sem equipe')
        : (l.encarregado_display_nome ?? 'Sem encarregado')
    const b = porEq.get(id) ?? { id, nome, q: 0 }
    b.q += q
    porEq.set(id, b)
  }
  return new Map([...m].map(([k, v]) => [k, [...v.values()].sort((a, b) => b.q - a.q)]))
}

/**
 * O painel de um serviço no período: atraso previsto, curva S com a projeção, os pares real | previsto (Acumulado e
 * Período) e real | meta (Produtividade), a ponte "Do plano ao real" e o ritmo.
 */
export function PainelServico({
  series,
  servicoId,
  periodo,
  linhas = []
}: {
  series: SeriesObra
  servicoId: string
  periodo: Periodo
  /** produção do período deste serviço, para os blocos por equipe */
  linhas?: ProducaoEnriquecida[]
}): ReactNode {
  const an = useMemo(
    () => analisarServico(series, servicoId, periodo),
    [series, servicoId, periodo]
  )
  const pontos = useMemo(() => {
    const p = prepararDaObra(series, servicoId)
    return p ? pontosDaCurva(curva(p), series.hoje) : []
  }, [series, servicoId])
  if (!an) {
    return (
      <p className="rounded border border-border bg-bg-panel p-5 text-sm text-text-muted">
        Este serviço não está na linha de base e ainda não teve produção.
      </p>
    )
  }
  return <Painel an={an} pontos={pontos} linhas={linhas} />
}

function Painel({
  an,
  pontos,
  linhas
}: {
  an: AnaliseServico
  pontos: PontoCurvaS[]
  linhas: ProducaoEnriquecida[]
}): ReactNode {
  const { serie, pares, atraso } = an
  const unidade = serie.unidade
  const leitura = leituraPrazo(atraso)
  const total = pares.total
  const eQtd = escalaDe(
    total ?? 0,
    pares.acumulado.real,
    pares.acumulado.previsto ?? 0,
    pares.periodo.previsto ?? 0
  )
  const marcos: MarcoCurvaS[] = []
  if (atraso.fimPlano) marcos.push({ data: atraso.fimPlano, rotulo: 'fim do plano' })
  if (atraso.fimProjetado && atraso.fimProjetado !== atraso.fimPlano)
    marcos.push({
      data: atraso.fimProjetado,
      rotulo: leitura.texto,
      // no prazo ou adiantado, o rótulo fica neutro (o vermelho diria atraso)
      tom: leitura.tom === 'warn' || leitura.tom === 'bad' ? 'danger' : 'texto'
    })

  return (
    <section
      aria-label={`${serie.codigo ?? ''} ${serie.descricao ?? ''}`}
      className="rounded border border-border bg-bg-panel p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-text">
            {[serie.codigo, serie.descricao].filter(Boolean).join(' · ')}
          </h2>
          <p className="text-sm text-text-muted">
            {ddmm(an.periodo.de)} a {ddmm(an.periodo.ate)}
            {unidade ? ` · ${unidade}` : ''}
          </p>
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-1 text-sm text-text-muted">
            atraso previsto
            <Ajuda titulo="Atraso previsto">{ajudaDe('atraso_previsto')}</Ajuda>
          </p>
          <p className="flex items-baseline justify-end gap-3">
            <span className={cn('tabular text-3xl font-semibold', TOM_TINTA[leitura.tom])}>
              {leitura.texto}
            </span>
            <VariacaoAtraso dias={atraso.variacaoDias} />
          </p>
        </div>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-6 xl:grid-cols-2">
        <div className="min-w-0">
          {pontos.length > 1 ? (
            <CurvaS
              pontos={pontos}
              formatar={(v) => `${qtd(v, eQtd)} ${unidadeNaEscala(eQtd, unidade)}`}
              formatarEixo={(v) => qtd(v, eQtd)}
              hoje={an.hoje}
              faixa={an.periodo}
              marcos={marcos}
              altura={240}
            />
          ) : null}
          <div className="mt-4">
            <CabecalhoPar>real | previsto</CabecalhoPar>
            <Acumulados an={an} e={eQtd} />
            <CabecalhoPar>real | meta</CabecalhoPar>
            <Produtividade an={an} />
          </div>
        </div>
        <div className="min-w-0">
          <Ponte an={an} />
          <div className="my-4 h-px bg-border" />
          <Ritmo an={an} linhas={linhas} />
        </div>
      </div>
    </section>
  )
}

/** Acumulado e Período, real | previsto, em percentual do total com a quantidade embaixo. */
export function Acumulados({ an, e }: { an: AnaliseServico; e: Escala }): ReactNode {
  const { pares } = an
  const total = pares.total
  const un = unidadeNaEscala(e, an.serie.unidade)
  const linha = (rotulo: string, c: 'acumulado' | 'periodo'): ReactNode => {
    const par = pares[c]
    const tom = TOM_PAR[tomRazao(par.previsto ? par.real / par.previsto : null, 'previsto')]
    const apoio = `${qtd(par.real, e)} | ${par.previsto == null ? '—' : qtd(par.previsto, e)} ${un}`
    if (!total) {
      return (
        <LinhaPar
          rotulo={rotulo}
          ajuda={ajudaDe(c)}
          barra={0}
          real={qtd(par.real, e)}
          referencia={par.previsto == null ? null : qtd(par.previsto, e)}
          apoio={un}
          tom="muted"
        />
      )
    }
    return (
      <LinhaPar
        rotulo={rotulo}
        ajuda={ajudaDe(c)}
        barra={par.real / total}
        marca={par.previsto == null ? null : par.previsto / total}
        rotuloMarca={`O traço marca o previsto: ${apoio.split(' | ')[1]}`}
        real={pct(par.real / total)}
        referencia={par.previsto == null ? null : pct(par.previsto / total)}
        apoio={apoio}
        tom={tom}
      />
    )
  }
  return (
    <>
      {linha('Acumulado', 'acumulado')}
      {linha('Período', 'periodo')}
    </>
  )
}

/** Produtividade do período: realizado ÷ equipes-dia, contra a meta da composição. */
export function Produtividade({ an }: { an: AnaliseServico }): ReactNode {
  const p = an.pares.produtividade
  const un = an.serie.unidade ? `${an.serie.unidade} por equipe por dia` : 'por equipe por dia'
  const escala = Math.max(p.real ?? 0, p.meta ?? 0) * 1.25 || 1
  return (
    <LinhaPar
      rotulo="Produtividade"
      ajuda={ajudaDe('produtividade')}
      barra={(p.real ?? 0) / escala}
      marca={p.meta == null ? null : p.meta / escala}
      rotuloMarca={p.meta == null ? undefined : `O traço marca a meta: ${num(p.meta)}`}
      real={p.real == null ? '—' : num(p.real, p.real < 100 ? 1 : 0)}
      referencia={p.meta == null ? null : num(p.meta, p.meta < 100 ? 1 : 0)}
      apoio={p.dias ? un : 'sem produção no período'}
      tom={TOM_PAR[tomRazao(p.real != null && p.meta ? p.real / p.meta : null, 'meta')]}
    />
  )
}

const AJUDA_DEGRAU: Partial<Record<string, Conceito>> = {
  dia_parado: 'dia_parado',
  ja_concluido: 'ja_concluido',
  dia_a_mais: 'dia_a_mais',
  equipe: 'equipe',
  plano_x_meta: 'plano_x_meta',
  meta_das_equipes: 'meta_das_equipes',
  rendimento: 'rendimento'
}

/** A ponte "Do plano ao real" do período. */
export function Ponte({ an }: { an: AnaliseServico }): ReactNode {
  const passos = an.ponte.passos.filter((p) => p.mostrar)
  const e = escalaDe(...passos.map((p) => p.valor))
  const degraus: DegrauPonte[] = passos.map((p) => ({
    id: p.id,
    rotulo: p.rotulo,
    valor: p.valor,
    tipo: p.tipo,
    ajuda: AJUDA_DEGRAU[p.id] ? ajudaDe(AJUDA_DEGRAU[p.id]!) : undefined
  }))
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-md text-text">
          Do plano ao real
          <Ajuda titulo="Do plano ao real">{ajudaDe('ponte')}</Ajuda>
        </h3>
        <span className="text-sm text-text-muted">{unidadeNaEscala(e, an.serie.unidade)}</span>
      </div>
      {an.ponte.valores.plano === 0 && an.ponte.valores.real === 0 ? (
        <p className="text-sm text-text-muted">Sem previsto e sem produção no período.</p>
      ) : (
        <PonteQuantidade
          degraus={degraus}
          formatar={(v) => qtd(v, e)}
          rotulo={`Do plano ao real, em ${unidadeNaEscala(e, an.serie.unidade) || 'quantidade'}`}
        />
      )}
      {an.ponte.semMeta ? (
        <p className="mt-2 text-sm text-text-muted">
          Serviço sem meta na composição: a régua é o plano por equipe.
        </p>
      ) : null}
    </div>
  )
}

/** O ritmo do período: média de 15 dias | plano por dia, a variação da média e o gráfico. */
export function Ritmo({
  an,
  linhas,
  destaque,
  por = 'equipe'
}: {
  an: AnaliseServico
  linhas: ProducaoEnriquecida[]
  /** a equipe (ou o encarregado) em foco; '' é "sem equipe" */
  destaque?: string | null
  /** os blocos de cada dia: por equipe ou por encarregado */
  por?: 'equipe' | 'encarregado'
}): ReactNode {
  const porSemana = an.ritmo.length > 60
  const colunas: ColunaRitmo[] = useMemo(() => {
    const blocos = blocosPorDia(linhas, porSemana, por)
    const base = porSemana ? ritmoPorSemana(an.ritmo) : an.ritmo
    return base.map((c) => {
      const b = blocos.get(c.d)
      const soma = b?.reduce((s, x) => s + x.q, 0) ?? 0
      return {
        d: c.d,
        plano: c.plano,
        real: c.real,
        alvo: c.alvo,
        media: porSemana && c.media != null ? c.media * ('dias' in c ? c.dias : 1) : c.media,
        blocos: b && Math.abs(soma - c.real) <= Math.max(1e-6, c.real * 1e-6) ? b : undefined
      }
    })
  }, [an.ritmo, linhas, porSemana, por])
  const media = an.atraso.media
  const diasPlano = an.ritmo.filter((d) => d.plano > 0)
  const planoDia = diasPlano.length
    ? diasPlano.reduce((s, d) => s + d.plano, 0) / diasPlano.length
    : null
  const anterior = an.atraso.anterior?.media.valor ?? null
  const varMedia = media.valor != null && anterior != null ? media.valor - anterior : null
  const fmt = (v: number): string => num(v, v < 100 ? 1 : 0)
  const un = an.serie.unidade ?? ''
  const descricao =
    `Ritmo de ${ddmm(an.periodo.de)} a ${ddmm(an.periodo.ate)}${porSemana ? ', por semana' : ''}: ` +
    `média de 15 dias ${media.valor == null ? 'sem dado' : `${fmt(media.valor)} ${un} por dia`}` +
    (planoDia != null ? `; o plano pede ${fmt(planoDia)} ${un} por dia` : '')
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-1 text-md text-text">
          Ritmo
          <Ajuda titulo="Ritmo">{ajudaDe('ritmo')}</Ajuda>
        </h3>
        <span className="flex items-baseline gap-3">
          <span className="text-xs text-text-dim">
            média 15 dias | plano
            <Ajuda titulo="Média de 15 dias" className="ml-0.5">
              {ajudaDe('media')}
            </Ajuda>
          </span>
          <span className="tabular text-xl">
            <span
              className={cn(
                'font-semibold',
                TOM_TINTA[
                  tomRazao(
                    media.valor != null && planoDia ? media.valor / planoDia : null,
                    'previsto'
                  )
                ]
              )}
            >
              {media.valor == null ? '—' : fmt(media.valor)}
            </span>
            <span className="mx-1.5 text-text-dim" aria-hidden>
              |
            </span>
            <span className="text-text">{planoDia == null ? '—' : fmt(planoDia)}</span>
          </span>
          {varMedia != null && Math.abs(varMedia) >= 0.5 ? (
            <span
              className={cn('tabular font-semibold', varMedia > 0 ? 'text-success' : 'text-danger')}
              title="Variação da média em relação a 15 dias de trabalho atrás"
            >
              <span aria-hidden>{varMedia > 0 ? '▲' : '▼'}</span>
              <span className="sr-only">{varMedia > 0 ? 'subiu' : 'caiu'}</span>{' '}
              {fmt(Math.abs(varMedia))}
            </span>
          ) : null}
        </span>
      </div>
      {colunas.some((c) => c.plano > 0 || c.real > 0) ? (
        <RitmoDiario
          colunas={colunas}
          formatar={(v) => `${fmt(v)} ${un}`.trim()}
          descricao={descricao}
          destaque={destaque}
          porSemana={porSemana}
          rotuloFim={an.periodo.ate === an.hoje ? 'hoje' : undefined}
        />
      ) : (
        <p className="text-sm text-text-muted">
          {colunas.length
            ? 'Sem previsto e sem produção no período.'
            : 'Sem dias de trabalho no período.'}
        </p>
      )}
    </div>
  )
}
