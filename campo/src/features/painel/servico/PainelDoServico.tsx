import { useMemo } from 'react'
import { cn } from '@/lib/cn'
import { formatBR } from '@/lib/datas'
import { Secao } from '../PainelShell'
import { statusInfo, TOM_TEXTO } from '../lib'
import {
  curva,
  leituraPrazo,
  prepararDaObra,
  tomRazao,
  type AnaliseServico,
  type LinhaDetalhe,
  type SeriesObra,
} from '../analise'
import { Ajuda } from './Ajuda'
import {
  colunasDoRitmo,
  planoPorDia,
  pontosDaCurva,
  ritmoPorSemanaNoPeriodo,
  type Por,
} from './dados'
import {
  ddmm,
  escalaDe,
  num,
  numCurto,
  pctInteiro,
  qtdEm,
  unidadeNaEscala,
  type Escala,
} from './formato'
import { CabecalhoPar, CurvaServico, LinhaPar, Ponte, RitmoDiario, VariacaoAtraso } from './pecas'

/**
 * O painel de um serviço no período (o mesmo do web): atraso previsto com a curva S e a projeção, os pares
 * real | previsto (Acumulado e Período) e real | meta (Produtividade), a ponte "Do plano ao real" e o ritmo.
 */
export function PainelDoServico({
  an,
  series,
  status,
  linhas,
  por,
  destaque,
}: {
  an: AnaliseServico
  series: SeriesObra
  /** a situação do serviço no retrato (atrasado, em risco…) */
  status: string | null
  /** a produção do serviço por dia, equipe e encarregado (do retrato) */
  linhas: LinhaDetalhe[]
  /** os blocos do ritmo: por equipe ou por encarregado */
  por: Por
  /** a equipe (ou o encarregado) em foco no ritmo; '' = sem */
  destaque: string | null
}) {
  const { atraso, pares, serie } = an
  const leitura = leituraPrazo(atraso)
  const st = statusInfo(status)
  const total = pares.total
  const pontos = useMemo(() => {
    const p = prepararDaObra(series, an.id)
    return p && total ? pontosDaCurva(curva(p), series.hoje, total) : []
  }, [series, an.id, total])
  const eQtd = escalaDe(
    total ?? 0,
    pares.acumulado.real,
    pares.acumulado.previsto ?? 0,
    pares.periodo.previsto ?? 0,
  )

  return (
    <>
      <Secao titulo="Prazo" acao={<Ajuda conceito="atraso_previsto" />}>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-2xs text-on-surface-dim">atraso previsto</p>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span
                className={cn('tabular text-3xl font-medium', TOM_TEXTO[leitura.tom])}
                data-testid="servico-atraso"
              >
                {leitura.texto}
              </span>
              <VariacaoAtraso dias={atraso.variacaoDias} />
            </p>
          </div>
          <dl className="flex-shrink-0 text-right text-xs text-on-surface-dim">
            <div>
              <dt className="inline">fim do plano </dt>
              <dd className="tabular inline text-on-surface">
                {atraso.fimPlano ? formatBR(atraso.fimPlano) : '—'}
              </dd>
            </div>
            <div>
              <dt className="inline">fim projetado </dt>
              <dd className="tabular inline text-on-surface">
                {atraso.fimProjetado ? formatBR(atraso.fimProjetado) : '—'}
              </dd>
            </div>
          </dl>
        </div>
        <p className="mt-1 flex items-center gap-1 text-xs">
          <span className="text-on-surface-dim">situação</span>
          <span className={TOM_TEXTO[st.tom]} data-testid="servico-situacao">
            {st.label}
          </span>
          <Ajuda conceito="situacao" />
        </p>
        {pontos.length > 1 && (
          <div className="mt-3">
            <CurvaServico
              pontos={pontos}
              hoje={series.hoje}
              rotuloFim={
                atraso.situacao === 'projetado' ? { texto: leitura.texto, tom: leitura.tom } : null
              }
            />
          </div>
        )}
      </Secao>

      <Secao titulo={`Avanço · ${ddmm(an.periodo.de)} a ${ddmm(an.periodo.ate)}`}>
        <CabecalhoPar>real | previsto</CabecalhoPar>
        <Acumulados an={an} e={eQtd} />
        <CabecalhoPar>real | meta</CabecalhoPar>
        <Produtividade an={an} />
      </Secao>

      <Secao
        titulo="Do plano ao real"
        acao={
          <span className="flex items-center gap-2">
            <span className="text-2xs text-on-surface-dim">
              {unidadeNaEscala(
                escalaDe(...an.ponte.passos.filter((p) => p.mostrar).map((p) => p.valor)),
                serie.unidade,
              )}
            </span>
            <Ajuda conceito="ponte" />
          </span>
        }
      >
        <Ponte an={an} />
      </Secao>

      <Secao titulo="Ritmo" acao={<Ajuda conceito="ritmo" />}>
        <Ritmo an={an} linhas={linhas} por={por} destaque={destaque} />
      </Secao>
    </>
  )
}

/** Acumulado e Período, real | previsto, em percentual do total com a quantidade embaixo. */
function Acumulados({ an, e }: { an: AnaliseServico; e: Escala }) {
  const { pares } = an
  const total = pares.total
  const un = unidadeNaEscala(e, an.serie.unidade)
  const linha = (rotulo: string, c: 'acumulado' | 'periodo') => {
    const par = pares[c]
    const tom = tomRazao(par.previsto ? par.real / par.previsto : null, 'previsto')
    if (!total)
      return (
        <LinhaPar
          rotulo={rotulo}
          conceito={c}
          barra={0}
          real={qtdEm(par.real, e)}
          referencia={par.previsto == null ? null : qtdEm(par.previsto, e)}
          apoio={un}
          tom="muted"
          testId={`servico-${c}`}
        />
      )
    return (
      <LinhaPar
        rotulo={rotulo}
        conceito={c}
        barra={par.real / total}
        marca={par.previsto == null ? null : par.previsto / total}
        real={pctInteiro(par.real / total)}
        referencia={par.previsto == null ? null : pctInteiro(par.previsto / total)}
        apoio={`${qtdEm(par.real, e)} | ${par.previsto == null ? '—' : qtdEm(par.previsto, e)} ${un}`}
        tom={tom}
        testId={`servico-${c}`}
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
function Produtividade({ an }: { an: AnaliseServico }) {
  const p = an.pares.produtividade
  const un = an.serie.unidade ? `${an.serie.unidade} por equipe por dia` : 'por equipe por dia'
  const escala = Math.max(p.real ?? 0, p.meta ?? 0) * 1.25 || 1
  return (
    <LinhaPar
      rotulo="Produtividade"
      conceito="produtividade"
      barra={(p.real ?? 0) / escala}
      marca={p.meta == null ? null : p.meta / escala}
      real={p.real == null ? '—' : numCurto(p.real)}
      referencia={p.meta == null ? null : numCurto(p.meta)}
      apoio={p.dias ? un : 'sem produção no período'}
      tom={tomRazao(p.real != null && p.meta ? p.real / p.meta : null, 'meta')}
      testId="servico-produtividade"
    />
  )
}

/** O ritmo do período: média de 15 dias | plano por dia, a variação da média e o gráfico. */
function Ritmo({
  an,
  linhas,
  por,
  destaque,
}: {
  an: AnaliseServico
  linhas: LinhaDetalhe[]
  por: Por
  destaque: string | null
}) {
  const colunas = useMemo(() => colunasDoRitmo(an, linhas, por), [an, linhas, por])
  const porSemana = ritmoPorSemanaNoPeriodo(an)
  const media = an.atraso.media
  const planoDia = planoPorDia(an)
  const anterior = an.atraso.anterior?.media.valor ?? null
  const varMedia = media.valor != null && anterior != null ? media.valor - anterior : null
  const un = an.serie.unidade ?? ''
  const descricao =
    `Ritmo de ${ddmm(an.periodo.de)} a ${ddmm(an.periodo.ate)}${porSemana ? ', por semana' : ''}: ` +
    `média de 15 dias ${media.valor == null ? 'sem dado' : `${numCurto(media.valor)} ${un} por dia`}` +
    (planoDia != null ? `; o plano pede ${numCurto(planoDia)} ${un} por dia` : '')
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-1 pt-0.5 text-xs text-on-surface-dim">
          média 15 dias | plano
          <Ajuda conceito="media" />
        </span>
        <span className="flex flex-col items-end leading-tight">
          <span className="tabular text-lg" data-testid="servico-media">
            <span
              className={cn(
                'font-semibold',
                TOM_TEXTO[
                  tomRazao(
                    media.valor != null && planoDia ? media.valor / planoDia : null,
                    'previsto',
                  )
                ],
              )}
            >
              {media.valor == null ? '—' : numCurto(media.valor)}
            </span>
            <span className="mx-1 text-on-surface-muted" aria-hidden>
              |
            </span>
            <span className="sr-only"> e o plano pede </span>
            <span className="text-on-surface">{planoDia == null ? '—' : numCurto(planoDia)}</span>
          </span>
          <span className="tabular text-2xs text-on-surface-dim">
            {un ? `${un} por dia` : 'por dia'}
            {varMedia != null && Math.abs(varMedia) >= 0.5 && (
              <span className={cn('ml-1.5 font-semibold', varMedia > 0 ? 'text-ok' : 'text-bad')}>
                <span aria-hidden>{varMedia > 0 ? '▲' : '▼'}</span>
                <span className="sr-only">{varMedia > 0 ? 'subiu' : 'caiu'}</span>{' '}
                {num(Math.abs(varMedia), Math.abs(varMedia) < 100 ? 1 : 0)}
              </span>
            )}
          </span>
        </span>
      </div>
      <div className="mt-2">
        {colunas.some((c) => c.plano > 0 || c.real > 0) ? (
          <RitmoDiario
            colunas={colunas}
            descricao={descricao}
            destaque={destaque}
            rotuloFim={an.periodo.ate === an.hoje ? 'hoje' : undefined}
          />
        ) : (
          <p className="text-xs text-on-surface-dim">
            {colunas.length
              ? 'Sem previsto e sem produção no período.'
              : 'Sem dias de trabalho no período.'}
          </p>
        )}
      </div>
    </>
  )
}
