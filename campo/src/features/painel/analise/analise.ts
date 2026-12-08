/**
 * A análise de um serviço: dia elegível, média de 15 dias, atraso previsto, pares "real | previsto", a ponte "Do
 * plano ao real", o ritmo por dia e o rendimento por equipe ou encarregado. Mesma conta no web, no app e no MCP.
 * Cópia idêntica no web e no app (veja tipos.ts).
 *
 * Regras:
 * - Dia elegível: o plano programa o serviço no dia; ou houve produção; ou, depois do fim previsto e com o serviço
 *   incompleto, o dia é útil no calendário padrão da obra. Quebra prevista no plano não é elegível. Hoje só conta
 *   depois do lançamento. Depois de concluído, só dia com produção.
 * - Média de 15 dias: realizado nos últimos 15 dias elegíveis ÷ esses dias (dia parado conta zero).
 * - Atraso previsto: o saldo é consumido no ritmo da média, andando pelos dias elegíveis futuros (dias do plano;
 *   depois do fim previsto, dias úteis; se o serviço começou antes do previsto, dias úteis até o início previsto).
 * - Ponte do período, por dia (P previsto, Ep equipes do plano, R realizado, Er equipes que trabalharam, M meta):
 *   dia parado −P; dia a mais +M·Er; equipe (Er − Ep)·P/Ep; plano × meta (M − P/Ep)·Er; rendimento R − M·Er.
 *   Sem meta, a régua do rendimento é o previsto por equipe. A soma sempre fecha.
 */
import { diaNum, fazUtil, numDia, segundaDaSemana } from './datas'
import type {
  AnaliseServico,
  Atraso,
  Curva,
  Degrau,
  Dia,
  DiaRitmo,
  LinhaDetalhe,
  Media,
  Pares,
  PassoPonte,
  Perda,
  Periodo,
  Ponte,
  PontoCurva,
  Ponto,
  Projecao,
  RendimentoDono,
  RendimentoPorDono,
  SemanaRitmo,
  SerieServico,
  SeriesObra,
  SinalServico,
  SituacaoPrazo,
} from './tipos'

export const JANELA = 15
/** Até onde a projeção anda antes de desistir (dez anos). */
const HORIZONTE = 3660
const EPS = 1e-6

// ── preparação ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface Indice {
  /** dias (número), crescentes */
  n: number[]
  q: number[]
  eq: number[]
  /** acumulado até o dia, inclusive */
  acc: number[]
  pos: Map<number, number>
}

function indice(pontos: Ponto[]): Indice {
  const soma = new Map<number, { q: number; eq: number }>()
  for (const [d, q, eq] of pontos) {
    const qn = Number(q)
    if (!(qn > 0)) continue
    const k = numDia(d)
    const e = Math.max(1, Math.round(Number(eq)) || 1)
    const a = soma.get(k)
    if (a) {
      a.q += qn
      a.eq = Math.max(a.eq, e)
    } else soma.set(k, { q: qn, eq: e })
  }
  const n = [...soma.keys()].sort((a, b) => a - b)
  const q: number[] = []
  const eq: number[] = []
  const acc: number[] = []
  const pos = new Map<number, number>()
  let s = 0
  n.forEach((k, i) => {
    const v = soma.get(k) as { q: number; eq: number }
    q.push(v.q)
    eq.push(v.eq)
    s += v.q
    acc.push(s)
    pos.set(k, i)
  })
  return { n, q, eq, acc, pos }
}

/** Soma até o dia k, inclusive. */
function acumulado(ix: Indice, k: number): number {
  let lo = 0
  let hi = ix.n.length - 1
  let r = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (ix.n[m] <= k) {
      r = m
      lo = m + 1
    } else hi = m - 1
  }
  return r < 0 ? 0 : ix.acc[r]
}

function qDe(ix: Indice, k: number): number {
  const i = ix.pos.get(k)
  return i === undefined ? 0 : ix.q[i]
}

function eqDe(ix: Indice, k: number): number {
  const i = ix.pos.get(k)
  return i === undefined ? 0 : ix.eq[i]
}

export interface ServicoPreparado {
  id: string
  serie: SerieServico
  hoje: number
  plano: Indice
  real: Indice
  /** nulo fora da linha de base */
  total: number | null
  meta: number | null
  inicio: number | null
  fim: number | null
  /** o dia mais antigo com plano ou produção */
  primeiro: number | null
  /** o dia em que o acumulado alcançou o total */
  conclusao: number | null
  util: (n: number) => boolean
}

export function prepararServico(
  id: string,
  serie: SerieServico,
  calendario: SeriesObra['calendario'],
  hoje: Dia,
): ServicoPreparado {
  const plano = indice(serie.plano ?? [])
  const real = indice(serie.real ?? [])
  const total = serie.total != null && Number(serie.total) > EPS ? Number(serie.total) : null
  const meta = serie.meta != null && Number(serie.meta) > EPS ? Number(serie.meta) : null
  const inicio = serie.inicio ? numDia(serie.inicio) : plano.n.length ? plano.n[0] : null
  const fim = serie.fim ? numDia(serie.fim) : plano.n.length ? plano.n[plano.n.length - 1] : null
  const candidatos = [plano.n[0], real.n[0]].filter((v): v is number => v !== undefined)
  let conclusao: number | null = null
  if (total != null) {
    const i = real.acc.findIndex((a) => a >= total - EPS)
    if (i >= 0) conclusao = real.n[i]
  }
  return {
    id,
    serie,
    hoje: numDia(hoje),
    plano,
    real,
    total: total != null && fim != null ? total : null,
    meta,
    inicio,
    fim,
    primeiro: candidatos.length ? Math.min(...candidatos) : null,
    conclusao,
    util: fazUtil(calendario),
  }
}

// ── dia elegível e média ────────────────────────────────────────────────────────────────────────────────────────

function elegivel(p: ServicoPreparado, k: number): boolean {
  if (k > p.hoje) return false
  if (p.real.pos.has(k)) return true
  if (k === p.hoje) return false
  if (p.conclusao != null && p.conclusao < k) return false
  if (p.plano.pos.has(k)) return true
  return p.total != null && p.fim != null && k > p.fim && p.util(k)
}

export function diaElegivel(p: ServicoPreparado, d: Dia): boolean {
  return elegivel(p, numDia(d))
}

function mediaEm(p: ServicoPreparado, ref: number, janela = JANELA): Media {
  let dias = 0
  let soma = 0
  let de: number | null = null
  let ate: number | null = null
  if (p.primeiro != null) {
    for (let k = Math.min(ref, p.hoje); k >= p.primeiro && dias < janela; k--) {
      if (!elegivel(p, k)) continue
      dias++
      soma += qDe(p.real, k)
      if (ate == null) ate = k
      de = k
    }
  }
  return {
    valor: dias ? soma / dias : null,
    dias,
    soma,
    de: de == null ? null : diaNum(de),
    ate: ate == null ? null : diaNum(ate),
  }
}

export function mediaMovel(p: ServicoPreparado, ref: Dia, janela = JANELA): Media {
  return mediaEm(p, numDia(ref), janela)
}

/** O n-ésimo dia elegível contando de ref para trás (ref é o primeiro, se elegível). */
function elegivelAtras(p: ServicoPreparado, ref: number, n: number): number | null {
  if (p.primeiro == null) return null
  let c = 0
  for (let k = Math.min(ref, p.hoje); k >= p.primeiro; k--) {
    if (elegivel(p, k) && ++c === n) return k
  }
  return null
}

// ── projeção e atraso ───────────────────────────────────────────────────────────────────────────────────────────

function elegivelFuturo(p: ServicoPreparado, k: number, iniciado: boolean): boolean {
  if (p.fim != null && k > p.fim) return p.util(k)
  if (p.plano.pos.has(k)) return true
  if (iniciado && p.inicio != null && k < p.inicio) return p.util(k)
  return false
}

function projetarEm(
  p: ServicoPreparado,
  ref: number,
  comPontos = false,
): { proj: Projecao; pts: PontoCurva[] } {
  const media = mediaEm(p, ref)
  const feito = acumulado(p.real, ref)
  const iniciado = feito > EPS
  const fimPlano = p.fim == null ? null : diaNum(p.fim)
  const pts: PontoCurva[] = []
  const sai = (
    situacao: SituacaoPrazo,
    extra: Partial<Pick<Projecao, 'saldo' | 'ritmo' | 'fimProjetado' | 'atrasoDias'>> = {},
  ): { proj: Projecao; pts: PontoCurva[] } => ({
    proj: {
      situacao,
      ref: diaNum(ref),
      iniciado,
      saldo: null,
      ritmo: media.valor,
      fimPlano,
      fimProjetado: null,
      atrasoDias: null,
      media,
      ...extra,
    },
    pts,
  })
  if (p.total == null || p.fim == null) return sai('sem_plano')
  if (p.conclusao != null && p.conclusao <= ref) {
    return sai('concluido', {
      saldo: 0,
      fimProjetado: diaNum(p.conclusao),
      atrasoDias: p.conclusao - p.fim,
    })
  }
  const saldo = p.total - feito
  if (media.dias === 0) return sai('nao_iniciado', { saldo, ritmo: null })
  const ritmo = media.valor ?? 0
  if (!(ritmo > EPS)) return sai('parado', { saldo, ritmo: 0 })
  // hoje ainda sem lançamento continua disponível para trabalhar
  let k = ref === p.hoje && !p.real.pos.has(ref) ? ref : ref + 1
  let falta = saldo
  if (comPontos) pts.push({ d: diaNum(ref), acumulado: feito })
  for (let i = 0; i < HORIZONTE; i++, k++) {
    if (!elegivelFuturo(p, k, iniciado)) continue
    falta -= ritmo
    if (comPontos) pts.push({ d: diaNum(k), acumulado: p.total - Math.max(0, falta) })
    if (falta <= EPS) {
      return sai('projetado', { saldo, ritmo, fimProjetado: diaNum(k), atrasoDias: k - p.fim })
    }
  }
  pts.length = 0
  return sai('alem_do_horizonte', { saldo, ritmo })
}

export function projetar(p: ServicoPreparado, ref: Dia): Projecao {
  return projetarEm(p, numDia(ref)).proj
}

/** O atraso previsto de hoje e a variação contra 15 dias elegíveis atrás. */
export function atrasoPrevisto(p: ServicoPreparado): Atraso {
  const atual = projetarEm(p, p.hoje).proj
  const k = elegivelAtras(p, p.hoje, JANELA + 1)
  const anterior = k == null ? null : projetarEm(p, k).proj
  const variacaoDias =
    atual.situacao === 'projetado' &&
    anterior?.situacao === 'projetado' &&
    atual.atrasoDias != null &&
    anterior.atrasoDias != null
      ? atual.atrasoDias - anterior.atrasoDias
      : null
  return { ...atual, anterior, variacaoDias }
}

// ── período, pares e ponte ──────────────────────────────────────────────────────────────────────────────────────

interface Faixa {
  de: number
  ate: number
}

/** O período cortado em hoje; hoje só entra depois do lançamento. Pode ficar vazio (de > ate). */
function faixaEfetiva(p: ServicoPreparado, periodo: Periodo): Faixa {
  let de = numDia(periodo.de)
  let ate = numDia(periodo.ate)
  if (de > ate) [de, ate] = [ate, de]
  ate = Math.min(ate, p.hoje)
  if (ate === p.hoje && !p.real.pos.has(p.hoje)) ate = p.hoje - 1
  return { de, ate }
}

export function periodoEfetivo(p: ServicoPreparado, periodo: Periodo): Periodo {
  const f = faixaEfetiva(p, periodo)
  return { de: diaNum(f.de), ate: diaNum(f.ate) }
}

function somaFaixa(ix: Indice, f: Faixa): number {
  return f.ate < f.de ? 0 : acumulado(ix, f.ate) - acumulado(ix, f.de - 1)
}

function paresEm(p: ServicoPreparado, f: Faixa): Pares {
  const comPlano = p.total != null
  let equipesDia = 0
  let dias = 0
  for (let i = 0; i < p.real.n.length; i++) {
    const k = p.real.n[i]
    if (k < f.de || k > f.ate) continue
    equipesDia += p.real.eq[i]
    dias++
  }
  const realPeriodo = somaFaixa(p.real, f)
  return {
    total: p.total,
    acumulado: {
      real: acumulado(p.real, f.ate),
      previsto: comPlano ? acumulado(p.plano, f.ate) : null,
    },
    periodo: { real: realPeriodo, previsto: comPlano ? somaFaixa(p.plano, f) : null },
    produtividade: {
      real: equipesDia ? realPeriodo / equipesDia : null,
      meta: p.meta,
      equipesDia,
      dias,
    },
  }
}

export function pares(p: ServicoPreparado, periodo: Periodo): Pares {
  return paresEm(p, faixaEfetiva(p, periodo))
}

/** A régua por equipe no dia: a meta; sem meta, o previsto por equipe; sem os dois, nenhuma. */
function reguaDoDia(p: ServicoPreparado, k: number): number | null {
  if (p.meta != null) return p.meta
  const P = qDe(p.plano, k)
  return P > 0 ? P / eqDe(p.plano, k) : null
}

function ponteEm(p: ServicoPreparado, f: Faixa): Ponte {
  const M = p.meta
  const v: Record<Degrau, number> = {
    plano: 0,
    dia_parado: 0,
    ja_concluido: 0,
    dia_a_mais: 0,
    equipe: 0,
    plano_x_meta: 0,
    meta_das_equipes: 0,
    rendimento: 0,
    real: 0,
  }
  for (let k = f.de; k <= f.ate; k++) {
    const P = qDe(p.plano, k)
    const R = qDe(p.real, k)
    if (P <= 0 && R <= 0) continue
    v.plano += P
    v.real += R
    if (R <= 0) {
      if (p.conclusao != null && p.conclusao < k) v.ja_concluido -= P
      else v.dia_parado -= P
      continue
    }
    const Er = eqDe(p.real, k)
    if (P <= 0) {
      const alvo = M != null ? M * Er : R
      v.dia_a_mais += alvo
      v.rendimento += R - alvo
      continue
    }
    const Ep = eqDe(p.plano, k)
    const porEquipe = P / Ep
    v.equipe += (Er - Ep) * porEquipe
    if (M != null) {
      v.plano_x_meta += (M - porEquipe) * Er
      v.rendimento += R - M * Er
    } else v.rendimento += R - porEquipe * Er
  }
  const semMeta = M == null
  const antesDoRendimento =
    v.plano + v.dia_parado + v.ja_concluido + v.dia_a_mais + v.equipe + v.plano_x_meta
  v.meta_das_equipes = semMeta ? 0 : antesDoRendimento
  const residuo = v.real - (antesDoRendimento + v.rendimento)
  const base = Math.max(1, Math.abs(v.plano), Math.abs(v.real))
  const tol = base * 1e-9
  const passo = (
    id: Degrau,
    rotulo: string,
    mostrar: boolean,
    tipo: PassoPonte['tipo'] = 'passo',
  ): PassoPonte => ({
    id,
    rotulo,
    valor: v[id],
    tipo,
    mostrar,
  })
  const passos: PassoPonte[] = [
    passo('plano', 'Plano', true, 'nivel'),
    passo('dia_parado', 'Dia parado', true),
    passo('ja_concluido', 'Já concluído', Math.abs(v.ja_concluido) > tol),
    passo('dia_a_mais', 'Dia a mais', Math.abs(v.dia_a_mais) > tol),
    passo('equipe', v.equipe > tol ? 'Equipe a mais' : 'Equipe a menos', true),
    passo(
      'plano_x_meta',
      v.plano_x_meta > 0 ? 'Plano abaixo da meta' : 'Plano acima da meta',
      !semMeta && Math.abs(v.plano_x_meta) >= base * 0.001,
      'neutro',
    ),
    passo('meta_das_equipes', 'Meta das equipes', !semMeta, 'nivel'),
    passo('rendimento', 'Rendimento', true),
    passo('real', 'Real', true, 'nivel'),
  ]
  return { passos, valores: v, semMeta, residuo }
}

export function ponte(p: ServicoPreparado, periodo: Periodo): Ponte {
  return ponteEm(p, faixaEfetiva(p, periodo))
}

// ── ritmo e curva ───────────────────────────────────────────────────────────────────────────────────────────────

function ritmoEm(p: ServicoPreparado, f: Faixa): DiaRitmo[] {
  const dias: DiaRitmo[] = []
  for (let k = f.de; k <= f.ate; k++) {
    if (!elegivel(p, k)) continue
    const real = qDe(p.real, k)
    const equipes = eqDe(p.real, k)
    dias.push({
      d: diaNum(k),
      plano: qDe(p.plano, k),
      equipesPlano: eqDe(p.plano, k),
      real,
      equipes,
      alvo: p.meta != null && real > 0 ? p.meta * equipes : null,
      media: mediaEm(p, k).valor,
    })
  }
  return dias
}

export function ritmo(p: ServicoPreparado, periodo: Periodo): DiaRitmo[] {
  return ritmoEm(p, faixaEfetiva(p, periodo))
}

/** Para períodos longos: uma coluna por semana (soma do plano, do realizado e da meta; a média do último dia). */
export function ritmoPorSemana(dias: DiaRitmo[]): SemanaRitmo[] {
  const semanas: SemanaRitmo[] = []
  let atual: SemanaRitmo | null = null
  for (const x of dias) {
    const s = diaNum(segundaDaSemana(numDia(x.d)))
    if (!atual || atual.d !== s) {
      atual = { d: s, dias: 0, plano: 0, real: 0, alvo: null, media: null }
      semanas.push(atual)
    }
    atual.dias++
    atual.plano += x.plano
    atual.real += x.real
    if (x.alvo != null) atual.alvo = (atual.alvo ?? 0) + x.alvo
    atual.media = x.media
  }
  return semanas
}

/** Acumulados: o plano inteiro, o realizado até hoje e a projeção no ritmo da média (quando há data). */
export function curva(p: ServicoPreparado): Curva {
  const serie = (ix: Indice): PontoCurva[] =>
    ix.n.length
      ? [
          { d: diaNum(ix.n[0] - 1), acumulado: 0 },
          ...ix.n.map((k, i) => ({ d: diaNum(k), acumulado: ix.acc[i] })),
        ]
      : []
  const { proj, pts } = projetarEm(p, p.hoje, true)
  return {
    plano: serie(p.plano),
    real: serie(p.real),
    projecao: proj.situacao === 'projetado' ? pts : [],
  }
}

// ── o serviço e a obra ──────────────────────────────────────────────────────────────────────────────────────────

export function prepararDaObra(series: SeriesObra, id: string): ServicoPreparado | null {
  const s = series.servicos[id]
  return s ? prepararServico(id, s, series.calendario, series.hoje) : null
}

export function analisarServico(
  series: SeriesObra,
  id: string,
  periodo: Periodo,
): AnaliseServico | null {
  const p = prepararDaObra(series, id)
  if (!p) return null
  const f = faixaEfetiva(p, periodo)
  return {
    id,
    serie: p.serie,
    hoje: series.hoje,
    periodo: { de: diaNum(f.de), ate: diaNum(f.ate) },
    atraso: atrasoPrevisto(p),
    pares: paresEm(p, f),
    ponte: ponteEm(p, f),
    ritmo: ritmoEm(p, f),
  }
}

function perdaDa(ponteDoPeriodo: Ponte): Perda {
  const v = ponteDoPeriodo.valores
  const partes = {
    dia_parado: Math.max(0, -v.dia_parado),
    equipe: Math.max(0, -v.equipe),
    rendimento: Math.max(0, -v.rendimento),
  }
  let principal: Perda['principal'] = null
  let maior = 0
  for (const [id, valor] of Object.entries(partes) as [NonNullable<Perda['principal']>, number][]) {
    if (valor > maior + EPS) {
      maior = valor
      principal = id
    }
  }
  return {
    plano: v.plano,
    diaParado: partes.dia_parado,
    equipe: partes.equipe,
    rendimento: partes.rendimento,
    principal,
  }
}

const ORDEM_PRAZO: Record<SituacaoPrazo, number> = {
  parado: 0,
  alem_do_horizonte: 1,
  projetado: 2,
  nao_iniciado: 3,
  sem_plano: 4,
  concluido: 5,
}

function compararCodigo(a: string | null, b: string | null): number {
  return (a ?? '').localeCompare(b ?? '', 'pt-BR', { numeric: true })
}

/** Os sinais curtos de cada serviço da obra, na ordem de atenção (maior atraso previsto primeiro). */
export function sinaisDaObra(series: SeriesObra, periodo: Periodo): SinalServico[] {
  const lista: SinalServico[] = []
  for (const id of Object.keys(series.servicos)) {
    const p = prepararDaObra(series, id)
    if (!p) continue
    const f = faixaEfetiva(p, periodo)
    lista.push({
      id,
      codigo: p.serie.codigo,
      descricao: p.serie.descricao,
      unidade: p.serie.unidade,
      atraso: atrasoPrevisto(p),
      pares: paresEm(p, f),
      perda: perdaDa(ponteEm(p, f)),
    })
  }
  return lista.sort(
    (a, b) =>
      ORDEM_PRAZO[a.atraso.situacao] - ORDEM_PRAZO[b.atraso.situacao] ||
      (b.atraso.atrasoDias ?? 0) - (a.atraso.atrasoDias ?? 0) ||
      compararCodigo(a.codigo, b.codigo),
  )
}

// ── rendimento por equipe ou encarregado ───────────────────────────────────────────────────────────────────────

/**
 * Abre o degrau "Rendimento" da ponte por equipe ou por encarregado. Cada equipe que trabalhou no dia tem a meta de
 * uma equipe; o encarregado leva a parte da meta da equipe proporcional ao que lançou com ela naquele dia.
 */
export function rendimentoPorDono(
  p: ServicoPreparado,
  periodo: Periodo,
  linhas: LinhaDetalhe[],
  por: 'equipe' | 'encarregado',
): RendimentoPorDono {
  const f = faixaEfetiva(p, periodo)
  // dia → equipe → encarregado → quantidade
  const dias = new Map<number, Map<string, Map<string, number>>>()
  for (const l of linhas) {
    const q = Number(l.q)
    if (!(q > 0)) continue
    const k = numDia(l.d)
    if (k < f.de || k > f.ate) continue
    const porEquipe = dias.get(k) ?? new Map<string, Map<string, number>>()
    dias.set(k, porEquipe)
    const e = l.e ?? ''
    const porEnc = porEquipe.get(e) ?? new Map<string, number>()
    porEquipe.set(e, porEnc)
    const n = l.n ?? ''
    porEnc.set(n, (porEnc.get(n) ?? 0) + q)
  }
  interface Acumulador {
    produzido: number
    meta: number
    porDia: Map<number, number>
  }
  const donos = new Map<string, Acumulador>()
  const somar = (chave: string, k: number, q: number, meta: number): void => {
    const a = donos.get(chave) ?? { produzido: 0, meta: 0, porDia: new Map<number, number>() }
    donos.set(chave, a)
    a.produzido += q
    a.meta += meta
    a.porDia.set(k, (a.porDia.get(k) ?? 0) + q)
  }
  for (const [k, porEquipe] of dias) {
    const regua = reguaDoDia(p, k)
    for (const [e, porEnc] of porEquipe) {
      let qEquipe = 0
      for (const q of porEnc.values()) qEquipe += q
      const metaEquipe = regua ?? qEquipe
      if (por === 'equipe') somar(e, k, qEquipe, metaEquipe)
      else for (const [n, q] of porEnc) somar(n, k, q, (metaEquipe * q) / qEquipe)
    }
  }
  const lista: RendimentoDono[] = [...donos.entries()].map(([chave, a]) => {
    const ks = [...a.porDia.keys()].sort((x, y) => y - x)
    const mediaDe = (sel: number[]): number | null =>
      sel.length ? sel.reduce((s, k) => s + (a.porDia.get(k) ?? 0), 0) / sel.length : null
    return {
      id: chave === '' ? null : chave,
      produzido: a.produzido,
      meta: a.meta,
      rendimento: a.produzido - a.meta,
      dias: ks.length,
      media: ks.length ? a.produzido / ks.length : 0,
      mediaRecente: mediaDe(ks.slice(0, JANELA)),
      mediaAnterior: mediaDe(ks.slice(JANELA, 2 * JANELA)),
      ultimo: diaNum(ks[0]),
    }
  })
  lista.sort((a, b) => a.rendimento - b.rendimento)
  const total = lista.reduce((s, d) => s + d.rendimento, 0)
  const esperado = ponteEm(p, f).valores.rendimento
  const diferenca = total - esperado
  return {
    donos: lista,
    total,
    esperado,
    fecha: Math.abs(diferenca) <= Math.max(1e-6, Math.abs(esperado) * 1e-6),
    diferenca,
  }
}

// ── leitura ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type Tom = 'ok' | 'warn' | 'bad' | 'muted'

/** Realizado ÷ previsto (avanço) ou ÷ meta (produtividade). */
export function tomRazao(r: number | null, contra: 'previsto' | 'meta'): Tom {
  if (r == null || !Number.isFinite(r)) return 'muted'
  if (contra === 'previsto') return r >= 0.95 ? 'ok' : r >= 0.7 ? 'warn' : 'bad'
  if (r >= 0.9 && r <= 1.1) return 'ok'
  if (r >= 0.7 && r <= 1.3) return 'warn'
  return 'bad'
}

/** O que vai no lugar do número do atraso previsto, e o tom. */
export function leituraPrazo(a: Projecao): { texto: string; tom: Tom } {
  switch (a.situacao) {
    case 'sem_plano':
      return { texto: 'fora da linha de base', tom: 'muted' }
    case 'nao_iniciado':
      return { texto: 'não iniciado', tom: 'muted' }
    case 'parado':
      return { texto: a.iniciado ? 'parado' : 'não começou', tom: 'bad' }
    case 'alem_do_horizonte':
      return { texto: 'sem previsão', tom: 'bad' }
    case 'concluido': {
      const n = a.atrasoDias ?? 0
      return { texto: 'concluído', tom: n > 0 ? 'warn' : 'ok' }
    }
    case 'projetado': {
      const n = a.atrasoDias ?? 0
      if (n === 0) return { texto: 'no prazo', tom: 'ok' }
      return { texto: n > 0 ? `+${n} d` : `−${-n} d`, tom: n <= 0 ? 'ok' : n <= 7 ? 'warn' : 'bad' }
    }
  }
}
