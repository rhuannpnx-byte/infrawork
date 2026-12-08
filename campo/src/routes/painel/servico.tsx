import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'
import { usePainelSeries } from '@/core/db/daos'
import type { CatPainel } from '@/core/db/entities'
import type { PainelProducaoDto } from '@/types/dtos'
import { PickerField } from '@/features/common/fields'
import { PickerSheet } from '@/features/common/PickerSheet'
import { Kpi, PainelShell, Secao } from '@/features/painel/PainelShell'
import { BarraAvanco, MapaCalor } from '@/features/painel/graficos'
import { moeda, pct, qtd, TOM_TEXTO, tomMeta } from '@/features/painel/lib'
import { SeletorPeriodo } from '@/features/painel/SeletorPeriodo'
import { diasDoMes, mesesDoPeriodo, nomeDoMes, usePeriodo } from '@/features/painel/periodo'
import {
  detalheDoDia,
  equipesPorDia,
  producaoPorDia,
  SEM,
  servicosComProducao,
  type FiltroProducao,
} from '@/features/painel/producao'
import {
  analisarServico,
  prepararDaObra,
  rendimentoPorDono,
  tomRazao,
  type RendimentoDono,
  type SeriesObra,
} from '@/features/painel/analise'
import { Ajuda } from '@/features/painel/servico/Ajuda'
import { linhasDoServico, type Por } from '@/features/painel/servico/dados'
import { escalaDe, num, numCurto, qtdEm, unidadeNaEscala } from '@/features/painel/servico/formato'
import { PainelDoServico } from '@/features/painel/servico/PainelDoServico'

/**
 * Visão estratégica › Serviço (pela lista de serviços) e › Produção (pela aba): a mesma tela. O painel do serviço no
 * período (o mesmo do web, calculado no aparelho pelas séries guardadas), quem produziu, com o rendimento de cada
 * equipe ou encarregado, o mapa de calor e o valor agregado.
 */
export function PainelServicoRoute() {
  const { id } = useParams()
  return (
    <PainelShell titulo="Serviço" voltarPara="/painel/servicos" semAbas>
      {(p) => <TelaServico p={p} idFixo={id ?? null} />}
    </PainelShell>
  )
}

export function PainelProducaoRoute() {
  return <PainelShell titulo="Produção">{(p) => <TelaServico p={p} idFixo={null} />}</PainelShell>
}

interface OpcaoServico {
  id: string
  codigo: string | null
  descricao: string | null
  unidade: string | null
  /** produzido no período (0 = sem produção) */
  total: number
  ultimo: string | null
}

const fmtDia = (iso: string) => iso.split('-').reverse().join('/').slice(0, 5)
const nomeServico = (s: Pick<OpcaoServico, 'codigo' | 'descricao'>) =>
  [s.codigo, s.descricao].filter(Boolean).join(' · ') || 'Serviço removido'
/** "+12,3%" / "−4.843 m³": sinal explícito, com o menos tipográfico. */
const comSinal = (v: number, fmt: (abs: number) => string) =>
  `${v < 0 ? '−' : '+'}${fmt(Math.abs(v))}`

/** Todos os serviços que a tela conhece: os do retrato, os com produção e os das séries. */
function opcoesDeServico(
  p: CatPainel,
  prod: PainelProducaoDto | null,
  series: SeriesObra | null,
  noPeriodo: PainelProducaoDto | null,
): OpcaoServico[] {
  const m = new Map<string, OpcaoServico>()
  const por = (id: string, o: Omit<OpcaoServico, 'id' | 'total' | 'ultimo'>) => {
    if (!m.has(id)) m.set(id, { id, ...o, total: 0, ultimo: null })
  }
  for (const s of p.servicos ?? [])
    por(s.id, { codigo: s.codigo, descricao: s.descricao, unidade: s.unidade })
  for (const [id, s] of Object.entries(prod?.servicos ?? {})) por(id, s)
  for (const [id, s] of Object.entries(series?.servicos ?? {})) por(id, s)
  if (noPeriodo)
    for (const s of servicosComProducao(noPeriodo)) {
      const o = m.get(s.id)
      if (o) {
        o.total = s.total
        o.ultimo = s.ultimo
      }
    }
  return [...m.values()].sort(
    (a, b) =>
      (b.ultimo ?? '').localeCompare(a.ultimo ?? '') ||
      (a.codigo ?? '').localeCompare(b.codigo ?? '', 'pt-BR', { numeric: true }),
  )
}

function TelaServico({ p, idFixo }: { p: CatPainel; idFixo: string | null }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const guardadas = usePainelSeries(p.obraId)
  const series = guardadas ?? null
  const prod = p.producao ?? null
  const periodo = usePeriodo(p.hoje, prod?.desde ?? p.hoje)
  const noPeriodo = useMemo(
    () =>
      prod
        ? { ...prod, dias: prod.dias.filter((l) => l.d >= periodo.de && l.d <= periodo.ate) }
        : null,
    [prod, periodo.de, periodo.ate],
  )

  // quem produziu: por equipe ou por encarregado; o foco vem da lista (ou do link da tela Equipes)
  const por: Por =
    params.get('por') === 'encarregado' || (params.has('encarregado') && !params.has('equipe'))
      ? 'n'
      : 'e'
  const foco = params.get(por === 'e' ? 'equipe' : 'encarregado')

  const opcoes = useMemo(
    () => opcoesDeServico(p, prod, series, noPeriodo),
    [p, prod, series, noPeriodo],
  )
  // sem serviço escolhido: o de produção mais recente de quem está em foco (ou de todos)
  const padrao = useMemo(() => {
    if (!noPeriodo) return opcoes[0]?.id ?? null
    const doFoco = foco
      ? servicosComProducao(noPeriodo, {
          equipe: por === 'e' ? foco : null,
          encarregado: por === 'n' ? foco : null,
        })
      : []
    return doFoco[0]?.id ?? opcoes[0]?.id ?? null
  }, [noPeriodo, opcoes, foco, por])
  const servicoId = idFixo ?? params.get('servico') ?? padrao
  const servico = opcoes.find((o) => o.id === servicoId) ?? null
  const doRetrato = (p.servicos ?? []).find((s) => s.id === servicoId) ?? null

  const mudar = (novo: Record<string, string | null>) => {
    const q = new URLSearchParams(params)
    for (const [k, v] of Object.entries(novo)) {
      if (v) q.set(k, v)
      else q.delete(k)
    }
    setParams(q, { replace: true })
  }
  const escolherServico = (id: string) => {
    if (idFixo) navigate(`/painel/servicos/${id}`, { replace: true })
    else mudar({ servico: id, equipe: null, encarregado: null })
  }

  const an = useMemo(
    () => (series && servicoId ? analisarServico(series, servicoId, periodo) : null),
    [series, servicoId, periodo],
  )
  const linhas = useMemo(
    () => (servicoId ? linhasDoServico(prod, servicoId) : []),
    [prod, servicoId],
  )
  const [picker, setPicker] = useState(false)

  if (!servico || !servicoId)
    return (
      <p className="mt-10 text-center text-sm text-on-surface-dim">
        {idFixo
          ? 'Serviço não encontrado nesta obra (pode ter saído do orçamento). Volte e atualize.'
          : 'Nenhum serviço na linha de base e nenhuma produção lançada ainda.'}
      </p>
    )

  const un = servico.unidade

  return (
    <div className="space-y-3">
      <div className="space-y-3">
        <PickerField
          label="Serviço"
          value={`${nomeServico(servico)}${un ? ` (${un})` : ''}`}
          onClick={() => setPicker(true)}
        />
        {prod && <SeletorPeriodo hoje={p.hoje} desde={prod.desde} />}
      </div>

      {an && series ? (
        <PainelDoServico
          an={an}
          series={series}
          status={doRetrato?.status ?? null}
          linhas={linhas}
          por={por}
          destaque={foco == null ? null : foco === SEM ? '' : foco}
        />
      ) : (
        <p
          className="rounded-lg border border-border bg-bg-panel p-4 text-sm text-on-surface-dim"
          data-testid="servico-sem-series"
        >
          {guardadas === undefined
            ? 'Abrindo o painel do serviço…'
            : series
              ? 'Este serviço não está na linha de base e ainda não teve produção.'
              : 'O painel do serviço chega na próxima atualização com internet. Toque em atualizar.'}
        </p>
      )}

      <QuemProduziu
        p={p}
        prod={prod}
        series={series}
        servicoId={servicoId}
        periodo={periodo}
        linhas={linhas}
        por={por}
        foco={foco}
        unidade={un}
        aoMudarPor={(novo) =>
          mudar({ por: novo === 'n' ? 'encarregado' : null, equipe: null, encarregado: null })
        }
        aoFocar={(id) =>
          mudar(por === 'e' ? { equipe: id, encarregado: null } : { encarregado: id, equipe: null })
        }
      />

      {noPeriodo && (
        <MapaDoServico
          noPeriodo={noPeriodo}
          hoje={p.hoje}
          periodo={periodo}
          filtro={{
            servico: servicoId,
            equipe: por === 'e' ? foco : null,
            encarregado: por === 'n' ? foco : null,
          }}
          meta={an?.serie.meta ?? prod?.servicos[servicoId]?.meta ?? null}
          unidade={un}
        />
      )}

      {doRetrato && (
        <Secao titulo="Valor agregado">
          <div className="grid grid-cols-2 gap-3">
            <Kpi
              valor={moeda(doRetrato.valor_executado)}
              legenda="executado"
              testId="servico-valor"
            />
            <Kpi
              valor={p.referencia ? moeda(doRetrato.valor_previsto) : '—'}
              legenda="previsto até hoje"
            />
          </div>
          {doRetrato.excedente_qtd != null && Number(doRetrato.excedente_qtd) > 0 && (
            <p className="mt-3 text-xs text-warn">
              Produziu {qtd(doRetrato.excedente_qtd, doRetrato.unidade)} além do contrato. O
              excedente não agrega valor.
            </p>
          )}
        </Secao>
      )}

      <PickerSheet
        open={picker}
        title="Serviço"
        items={opcoes}
        label={nomeServico}
        sublabel={(s) =>
          s.total > 0
            ? `${qtd(s.total, s.unidade)} no período · último ${fmtDia(s.ultimo!)}`
            : 'sem produção no período'
        }
        onPick={(s) => {
          escolherServico(s.id)
          setPicker(false)
        }}
        onDismiss={() => setPicker(false)}
      />
    </div>
  )
}

/**
 * Quem produziu o serviço no período, por equipe ou por encarregado: a média por dia trabalhado contra a meta, os
 * dias e a parte de cada um no Rendimento da ponte. Tocar num nome destaca a produção dele no ritmo e no mapa.
 */
function QuemProduziu({
  p,
  prod,
  series,
  servicoId,
  periodo,
  linhas,
  por,
  foco,
  unidade,
  aoMudarPor,
  aoFocar,
}: {
  p: CatPainel
  prod: PainelProducaoDto | null
  series: SeriesObra | null
  servicoId: string
  periodo: { de: string; ate: string }
  linhas: ReturnType<typeof linhasDoServico>
  por: Por
  foco: string | null
  unidade: string | null
  aoMudarPor: (por: Por) => void
  aoFocar: (id: string | null) => void
}) {
  const r = useMemo(() => {
    const prep = series ? prepararDaObra(series, servicoId) : null
    return prep
      ? rendimentoPorDono(prep, periodo, linhas, por === 'e' ? 'equipe' : 'encarregado')
      : null
  }, [series, servicoId, periodo, linhas, por])
  const nomes = por === 'e' ? (prod?.equipes ?? {}) : (prod?.encarregados ?? {})
  const nomeDe = (id: string | null) =>
    id == null ? (por === 'e' ? 'Sem equipe' : 'Sem encarregado') : (nomes[id] ?? '(removido)')
  const donos = r ? [...r.donos].sort((a, b) => b.produzido - a.produzido) : []
  const e = escalaDe(...donos.map((d) => d.produzido))
  const unEsc = unidadeNaEscala(e, unidade)

  return (
    <Secao titulo="Quem produziu" acao={<Ajuda conceito="rendimento_por_dono" />}>
      <div
        role="group"
        aria-label="Ver por"
        className="grid grid-cols-2 rounded-md border border-border-strong bg-bg-panel p-0.5"
      >
        {(['e', 'n'] as const).map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={por === o}
            onClick={() => aoMudarPor(o)}
            className={cn(
              'min-h-touch rounded-sm px-2 text-sm',
              por === o ? 'bg-accent font-semibold text-accent-fg' : 'text-on-surface-dim',
            )}
          >
            {o === 'e' ? 'Equipes' : 'Encarregados'}
          </button>
        ))}
      </div>
      {!prod ? (
        <p className="mt-3 text-xs text-on-surface-dim">
          A produção diária ainda não veio do servidor. Toque em atualizar.
        </p>
      ) : !r ? (
        <p className="mt-3 text-xs text-on-surface-dim">
          O rendimento de cada {por === 'e' ? 'equipe' : 'encarregado'} chega na próxima atualização
          com internet.
        </p>
      ) : donos.length === 0 ? (
        <p className="mt-3 text-xs text-on-surface-dim">Sem produção deste serviço no período.</p>
      ) : (
        <>
          <p className="mt-3 text-right text-2xs text-on-surface-muted">média | meta por dia</p>
          <ul className="divide-y divide-border" data-testid="servico-quem">
            {donos.map((d) => (
              <LinhaDono
                key={d.id ?? SEM}
                d={d}
                nome={nomeDe(d.id)}
                e={e}
                unEsc={unEsc}
                ativo={foco != null && foco === (d.id ?? SEM)}
                aoTocar={() => aoFocar(foco === (d.id ?? SEM) ? null : (d.id ?? SEM))}
              />
            ))}
          </ul>
          {!r.fecha && (
            <p className="mt-2 text-2xs text-on-surface-muted">
              A soma por {por === 'e' ? 'equipe' : 'encarregado'} difere do Rendimento da ponte em{' '}
              {qtdEm(r.diferenca, e)} {unEsc}: a produção do retrato e a das séries foram lidas em
              momentos diferentes. Toque em atualizar.
            </p>
          )}
          {p.referencia == null && (
            <p className="mt-2 text-2xs text-on-surface-muted">
              Sem linha de base vigente: a meta vem só da composição.
            </p>
          )}
        </>
      )}
    </Secao>
  )
}

function LinhaDono({
  d,
  nome,
  e,
  unEsc,
  ativo,
  aoTocar,
}: {
  d: RendimentoDono
  nome: string
  e: ReturnType<typeof escalaDe>
  unEsc: string
  ativo: boolean
  aoTocar: () => void
}) {
  const metaDia = d.dias ? d.meta / d.dias : 0
  const escala = Math.max(d.media, metaDia) * 1.25 || 1
  const tom = tomRazao(metaDia > 0 ? d.media / metaDia : null, 'meta')
  const variacao =
    d.mediaRecente != null && d.mediaAnterior != null ? d.mediaRecente - d.mediaAnterior : null
  return (
    <li>
      <button
        type="button"
        aria-pressed={ativo}
        onClick={aoTocar}
        className={cn(
          '-mx-1 block w-[calc(100%+0.5rem)] rounded px-1 py-2 text-left',
          ativo && 'bg-accent/10 ring-1 ring-accent',
        )}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 pt-0.5">
            <span className="block truncate text-sm text-on-surface">{nome}</span>
            <span className="tabular block text-2xs text-on-surface-dim">
              {d.dias} {d.dias === 1 ? 'dia' : 'dias'} · {qtdEm(d.produzido, e)} {unEsc}
            </span>
          </span>
          <span className="flex flex-shrink-0 flex-col items-end leading-tight">
            <span className="tabular text-base">
              <span className={cn('font-semibold', TOM_TEXTO[tom])}>{numCurto(d.media)}</span>
              <span className="mx-1 text-on-surface-muted" aria-hidden>
                |
              </span>
              <span className="sr-only"> por dia, meta </span>
              <span className="text-on-surface">{metaDia > 0 ? numCurto(metaDia) : '—'}</span>
            </span>
            <span className="tabular text-2xs text-on-surface-dim">
              rendimento{' '}
              <span className={d.rendimento < 0 ? 'text-bad' : 'text-ok'}>
                {comSinal(d.rendimento, (v) => qtdEm(v, e))}
              </span>
              {variacao != null && Math.abs(variacao) >= 0.5 && (
                <span className={cn('ml-1.5', variacao > 0 ? 'text-ok' : 'text-bad')}>
                  <span aria-hidden>{variacao > 0 ? '▲' : '▼'}</span>
                  <span className="sr-only">
                    {variacao > 0 ? 'subiu' : 'caiu'} nos últimos 15 dias
                  </span>{' '}
                  {num(Math.abs(variacao), Math.abs(variacao) < 100 ? 1 : 0)}
                </span>
              )}
            </span>
          </span>
        </span>
        <BarraAvanco
          real={d.media / escala}
          esperado={metaDia > 0 ? metaDia / escala : null}
          tom={tom === 'muted' ? 'accent' : tom}
          oculta
          className="mt-1.5"
        />
      </button>
    </li>
  )
}

/** O mapa de calor do serviço (de quem está em foco), um mês por vez, e quem produziu no dia tocado. */
function MapaDoServico({
  noPeriodo,
  hoje,
  periodo,
  filtro,
  meta,
  unidade,
}: {
  noPeriodo: PainelProducaoDto
  hoje: string
  periodo: { de: string; ate: string }
  filtro: FiltroProducao
  meta: number | null
  unidade: string | null
}) {
  const porDia = useMemo(() => producaoPorDia(noPeriodo, filtro), [noPeriodo, filtro])
  const equipesDia = useMemo(() => equipesPorDia(noPeriodo, filtro), [noPeriodo, filtro])
  const max = Math.max(0, ...porDia.values())
  const meses = useMemo(() => mesesDoPeriodo(periodo), [periodo])
  // abre no mês mais recente com produção; o mês e o dia tocado valem para o período e o filtro em que foram
  // escolhidos (guardar a chave junto evita mostrar por um instante o mês da escolha anterior)
  const chave = `${periodo.de}|${periodo.ate}|${filtro.servico}|${filtro.equipe}|${filtro.encarregado}`
  const recuoInicial = useMemo(() => {
    const ultimo = [...porDia.keys()].sort().pop()
    const i = ultimo ? meses.indexOf(ultimo.slice(0, 7)) : -1
    return i < 0 ? 0 : meses.length - 1 - i
  }, [porDia, meses])
  const [nav, setNav] = useState<{ chave: string; recuo: number; dia: string | null }>({
    chave,
    recuo: recuoInicial,
    dia: null,
  })
  const recuo = nav.chave === chave ? nav.recuo : recuoInicial
  const diaSel = nav.chave === chave ? nav.dia : null
  const setRecuo = (f: (atual: number) => number) => setNav({ chave, recuo: f(recuo), dia: null })
  const mes = meses[Math.max(0, meses.length - 1 - recuo)] ?? hoje.slice(0, 7)
  const diasMes = useMemo(() => diasDoMes(mes), [mes])
  const detalhe = diaSel ? detalheDoDia(noPeriodo, filtro, diaSel) : []
  const qDia = diaSel ? (porDia.get(diaSel) ?? 0) : 0
  const metaDia =
    diaSel && qDia > 0 && Number(meta) > 0
      ? Number(meta) * Math.max(1, equipesDia.get(diaSel) ?? 1)
      : null

  return (
    <Secao
      titulo="Mapa de calor"
      acao={
        <div className="flex items-center gap-1">
          <span
            className="mr-1 text-xs text-on-surface first-letter:uppercase"
            data-testid="mapa-calor-mes"
          >
            {nomeDoMes(mes)}
          </span>
          <BotaoJanela
            rotulo="Mês anterior"
            motivo="O período escolhido começa neste mês"
            disabled={recuo >= meses.length - 1}
            onClick={() => setRecuo((o) => o + 1)}
          >
            <ChevronLeft className="h-5 w-5" />
          </BotaoJanela>
          <BotaoJanela
            rotulo="Mês seguinte"
            motivo="Este já é o último mês do período"
            disabled={recuo === 0}
            onClick={() => setRecuo((o) => Math.max(0, o - 1))}
          >
            <ChevronRight className="h-5 w-5" />
          </BotaoJanela>
        </div>
      }
    >
      <MapaCalor
        porDia={porDia}
        dias={diasMes}
        max={max}
        noPeriodo={(d) => d >= periodo.de && d <= periodo.ate}
        selecionado={diaSel}
        onSelecionar={(d) => setNav({ chave, recuo, dia: diaSel === d ? null : d })}
      />
      <div className="mt-3 border-t border-border pt-3 text-xs" data-testid="producao-detalhe">
        {!diaSel ? (
          <p className="text-on-surface-dim">Toque num dia para ver quem produziu.</p>
        ) : qDia <= 0 ? (
          <p className="text-on-surface-dim">{fmtDia(diaSel)}: sem produção.</p>
        ) : (
          <>
            <p className="text-on-surface">
              {fmtDia(diaSel)}: <span className="tabular font-semibold">{qtd(qDia, unidade)}</span>
              {metaDia != null && (
                <span className="text-on-surface-dim">
                  {' '}
                  · meta das equipes {qtd(metaDia, unidade)} (
                  <span className={cn('tabular', TOM_TEXTO[tomMeta(qDia / metaDia)])}>
                    {comSinal(qDia / metaDia - 1, (v) => pct(v, 1))}
                  </span>
                  )
                </span>
              )}
            </p>
            <ul className="mt-1.5 space-y-1">
              {detalhe.map((o) => (
                <li key={o.id} className="flex justify-between gap-2">
                  <span className="truncate text-on-surface-dim">{o.nome}</span>
                  <span className="tabular flex-shrink-0 text-on-surface">
                    {qtd(o.total, unidade)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Secao>
  )
}

function BotaoJanela({
  rotulo,
  motivo,
  disabled,
  onClick,
  children,
}: {
  rotulo: string
  /** por que está desabilitado */
  motivo: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={rotulo}
      title={disabled ? motivo : rotulo}
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded border border-border-strong',
        disabled ? 'opacity-40' : 'text-on-surface hover:border-accent',
      )}
    >
      {children}
    </button>
  )
}
