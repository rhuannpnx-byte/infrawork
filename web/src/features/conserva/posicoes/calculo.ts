/**
 * As contas da página Posições: onde cada aparelho estava num instante, o estado de cada demanda e o avanço de cada
 * trecho programado nesse instante, o filtro e o passo da linha do tempo. Tudo puro: o instante é sempre em segundos
 * (época), como vem de `posicoes_mapa`.
 */

/** Um ponto da trilha: instante (s), latitude, longitude. */
export type Ponto = [t: number, lat: number, lng: number]

export interface Aparelho {
  /** conta + aparelho: a mesma conta de equipe pode estar em mais de um celular */
  id: string
  tipo: 'equipe' | 'encarregado' | 'usuario'
  equipe_id: string | null
  encarregado_id: string | null
  nome: string
  /** a última posição conhecida (até 7 dias atrás), fora do período também: instante, lat, lng, precisão (m) */
  ultima: [t: number, lat: number, lng: number, precisao: number | null]
  pontos: Ponto[]
}

export interface DemandaMapa {
  id: string
  numero: string | null
  tipo: string | null
  ordem: number
  titulo: string | null
  servico: string | null
  unidade: string | null
  equipe_id: string | null
  equipe: string | null
  encarregado_id: string | null
  trecho_id: string | null
  trecho: string | null
  /** posição no local, em metros internos (null = sem lugar no mapa) */
  pi: number | null
  pf: number | null
  km_ini: number | null
  km_fim: number | null
  lados: string | null
  recebida: number
  prazo: number | null
  atendido: number | null
  /** lançamentos ligados ao item: instante e quantidade */
  lancamentos: [t: number, quantidade: number][]
}

export interface TrechoMapa {
  id: string
  /** segunda-feira da semana (AAAA-MM-DD) */
  semana: string
  servico: string | null
  unidade: string | null
  equipe_id: string | null
  executor: string | null
  encarregado_id: string | null
  trecho_id: string | null
  trecho: string | null
  pi: number | null
  pf: number | null
  km_ini: number | null
  km_fim: number | null
  lados: string | null
  n_lados: number
  medida: 'extensao' | 'contagem'
  previsto: number | null
  /** quando a equipe concluiu o trecho pelo app */
  concluido: number | null
  demanda_item_id: string | null
  /** lançamentos que contam para o trecho: instante, quantidade que conta, de e até (m), lado */
  lancamentos: [t: number, q: number, a: number | null, b: number | null, lado: string | null][]
}

export interface MapaPosicoes {
  de: number
  ate: number
  agora: number
  passo_s: number
  aparelhos: Aparelho[]
  demandas: DemandaMapa[]
  programacao: TrechoMapa[]
}

/** Depois de 5 minutos sem posição nova, o aparelho está sem sinal (app fechado, tela apagada ou sem GPS). */
export const SEM_SINAL_S = 300
/** Entre dois pontos a até 5 minutos um do outro, a posição é interpolada; acima disso o aparelho fica parado. */
export const INTERPOLA_ATE_S = 300

/** Índice do último ponto até o instante (-1 se o aparelho ainda não tinha posição). */
export function indiceAte(pontos: Ponto[], t: number): number {
  let lo = 0
  let hi = pontos.length - 1
  let r = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (pontos[m]![0] <= t) {
      r = m
      lo = m + 1
    } else hi = m - 1
  }
  return r
}

export interface PosicaoNoInstante {
  lat: number
  lng: number
  /** instante do último ponto registrado até ali */
  em: number
  /** há quantos segundos o aparelho não registra posição */
  idade: number
}

/** Onde o aparelho estava no instante (null se ainda não tinha aparecido no período). */
export function posicaoEm(pontos: Ponto[], t: number): PosicaoNoInstante | null {
  const i = indiceAte(pontos, t)
  if (i < 0) return null
  const a = pontos[i]!
  const b = pontos[i + 1]
  if (b && b[0] > a[0] && b[0] - a[0] <= INTERPOLA_ATE_S) {
    const f = (t - a[0]) / (b[0] - a[0])
    return {
      lat: a[1] + (b[1] - a[1]) * f,
      lng: a[2] + (b[2] - a[2]) * f,
      em: a[0],
      idade: t - a[0]
    }
  }
  return { lat: a[1], lng: a[2], em: a[0], idade: t - a[0] }
}

/** O caminho do aparelho até o instante (a partir de `desde`), terminando onde ele estava. */
export function trilhaAte(pontos: Ponto[], t: number, desde = -Infinity): [number, number][] {
  const fim = indiceAte(pontos, t)
  if (fim < 0) return []
  const out: [number, number][] = []
  for (let i = Math.max(0, indiceAte(pontos, desde) + 1); i <= fim; i++)
    out.push([pontos[i]![1], pontos[i]![2]])
  const p = posicaoEm(pontos, t)
  const ult = out[out.length - 1]
  if (p && (!ult || ult[0] !== p.lat || ult[1] !== p.lng)) out.push([p.lat, p.lng])
  return out
}

export type EstadoDemanda = 'futura' | 'aberta' | 'vencida' | 'em_atendimento' | 'atendida'

/** O estado do item de demanda no instante. */
export function estadoDaDemanda(d: DemandaMapa, t: number): EstadoDemanda {
  if (t < d.recebida) return 'futura'
  if (d.atendido != null && t >= d.atendido) return 'atendida'
  if (d.lancamentos.some((l) => l[0] <= t)) return 'em_atendimento'
  if (d.prazo != null && t > d.prazo) return 'vencida'
  return 'aberta'
}

/** União de intervalos [a, b], ordenada. */
export function unirIntervalos(intervalos: [number, number][]): [number, number][] {
  const ord = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const [a, b] of ord) {
    const ult = out[out.length - 1]
    if (ult && a <= ult[1]) ult[1] = Math.max(ult[1], b)
    else out.push([a, b])
  }
  return out
}

/** A semana do trecho, em instantes: da segunda 00:00 ao domingo 24:00 (horário de Brasília, sem horário de verão). */
export function semanaDoTrecho(p: Pick<TrechoMapa, 'semana'>): [inicio: number, fim: number] {
  const inicio = Date.parse(`${p.semana}T00:00:00-03:00`) / 1000
  return [inicio, inicio + 7 * 86_400]
}

/** O trecho está na programação da semana que contém o instante? */
export function trechoVigenteEm(p: Pick<TrechoMapa, 'semana'>, t: number): boolean {
  const [a, b] = semanaDoTrecho(p)
  return t >= a && t < b
}

export interface AvancoDoTrecho {
  /** quantidade lançada até o instante (na unidade do serviço) */
  executado: number
  percentual: number
  concluido: boolean
  /** o que já foi feito, em metros do local, para pintar sobre o trecho */
  segmentos: [number, number][]
  lancamentos: number
}

/**
 * O avanço do trecho programado no instante, pela mesma ordem de `vw_programacao_item_execucao`: concluído pela
 * equipe; quantidade sobre a prevista; extensão coberta; ou, sem nada disso, "teve lançamento".
 */
export function avancoDoTrecho(p: TrechoMapa, t: number): AvancoDoTrecho {
  const feitos = p.lancamentos.filter((l) => l[0] <= t)
  const executado = feitos.reduce((s, l) => s + l[1], 0)
  const lo = p.pi == null ? null : Math.min(p.pi, p.pf ?? p.pi)
  const hi = p.pi == null ? null : Math.max(p.pi, p.pf ?? p.pi)
  const segmentos =
    lo == null || hi == null || hi <= lo
      ? []
      : unirIntervalos(
          feitos
            .filter((l) => l[2] != null && l[3] != null)
            .map((l): [number, number] => [Math.max(l[2]!, lo), Math.min(l[3]!, hi)])
        )
  let percentual: number
  if (p.concluido != null && t >= p.concluido) percentual = 100
  else if (p.previsto != null && p.previsto > 0)
    percentual = Math.min(100, (100 * executado) / p.previsto)
  else if (p.medida === 'extensao' && lo != null && hi != null && hi > lo)
    percentual = Math.min(100, (100 * segmentos.reduce((s, [a, b]) => s + (b - a), 0)) / (hi - lo))
  else percentual = feitos.length ? 100 : 0
  return {
    executado,
    percentual,
    concluido: percentual >= 99.95,
    segmentos,
    lancamentos: feitos.length
  }
}

// ── Filtro ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface FiltroPosicoes {
  encarregados: string[]
  equipes: string[]
  servicos: string[]
  tiposDemanda: string[]
  locais: string[]
}

export const filtroPosicoesVazio = (): FiltroPosicoes => ({
  encarregados: [],
  equipes: [],
  servicos: [],
  tiposDemanda: [],
  locais: []
})

const passa = (marcados: string[], valor: string | null): boolean =>
  !marcados.length || (valor != null && marcados.includes(valor))

/** O que sobra com o filtro. O aparelho só tem equipe e encarregado; o resto do filtro não o esconde. */
export function filtrarPosicoes(d: MapaPosicoes, f: FiltroPosicoes): MapaPosicoes {
  return {
    ...d,
    aparelhos: d.aparelhos.filter(
      (a) => passa(f.encarregados, a.encarregado_id) && passa(f.equipes, a.equipe_id)
    ),
    demandas: d.demandas.filter(
      (x) =>
        passa(f.encarregados, x.encarregado_id) &&
        passa(f.equipes, x.equipe_id) &&
        passa(f.servicos, x.servico) &&
        passa(f.tiposDemanda, x.tipo) &&
        passa(f.locais, x.trecho_id)
    ),
    programacao: d.programacao.filter(
      (x) =>
        passa(f.encarregados, x.encarregado_id) &&
        passa(f.equipes, x.equipe_id) &&
        passa(f.servicos, x.servico) &&
        !f.tiposDemanda.length &&
        passa(f.locais, x.trecho_id)
    )
  }
}

export interface OpcaoPosicoes {
  valor: string
  rotulo: string
}

const ordenar = (o: OpcaoPosicoes[]): OpcaoPosicoes[] =>
  o.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true }))

/** As opções do filtro que os dados do período oferecem (equipes, serviços, tipos de demanda e locais). */
export function opcoesDoFiltro(
  d: MapaPosicoes
): Omit<Record<keyof FiltroPosicoes, OpcaoPosicoes[]>, 'encarregados'> {
  const equipes = new Map<string, string>()
  const servicos = new Set<string>()
  const tipos = new Set<string>()
  const locais = new Map<string, string>()
  for (const a of d.aparelhos)
    if (a.tipo === 'equipe' && a.equipe_id) equipes.set(a.equipe_id, a.nome)
  for (const x of d.demandas) {
    if (x.equipe_id && x.equipe) equipes.set(x.equipe_id, x.equipe)
    if (x.servico) servicos.add(x.servico)
    if (x.tipo) tipos.add(x.tipo)
    if (x.trecho_id && x.trecho) locais.set(x.trecho_id, x.trecho)
  }
  for (const x of d.programacao) {
    if (x.equipe_id && x.executor) equipes.set(x.equipe_id, x.executor)
    if (x.servico) servicos.add(x.servico)
    if (x.trecho_id && x.trecho) locais.set(x.trecho_id, x.trecho)
  }
  const pares = (m: Map<string, string>): OpcaoPosicoes[] =>
    ordenar([...m].map(([valor, rotulo]) => ({ valor, rotulo })))
  const nomes = (s: Set<string>): OpcaoPosicoes[] =>
    ordenar([...s].map((v) => ({ valor: v, rotulo: v })))
  return {
    equipes: pares(equipes),
    servicos: nomes(servicos),
    tiposDemanda: nomes(tipos),
    locais: pares(locais)
  }
}

// ── Linha do tempo ─────────────────────────────────────────────────────────────────────────────────────────

/** Os instantes em que alguma coisa muda além da posição: demanda recebida ou atendida, lançamento, trecho concluído. */
export function instantesDosEventos(d: MapaPosicoes): number[] {
  const s = new Set<number>()
  for (const x of d.demandas) {
    s.add(x.recebida)
    if (x.atendido != null) s.add(x.atendido)
    for (const l of x.lancamentos) s.add(l[0])
  }
  for (const x of d.programacao) {
    if (x.concluido != null) s.add(x.concluido)
    for (const l of x.lancamentos) s.add(l[0])
  }
  return [...s].filter((t) => t >= d.de && t <= d.ate).sort((a, b) => a - b)
}

/** O primeiro instante depois de `t` em que algum aparelho tem ponto ou acontece um evento (null se não há mais). */
export function proximoMovimento(d: MapaPosicoes, eventos: number[], t: number): number | null {
  let prox: number | null = null
  for (const a of d.aparelhos) {
    const p = a.pontos[indiceAte(a.pontos, t) + 1]
    if (p && (prox == null || p[0] < prox)) prox = p[0]
  }
  let lo = 0
  let hi = eventos.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (eventos[m]! > t) hi = m
    else lo = m + 1
  }
  const e = eventos[lo]
  if (e != null && (prox == null || e < prox)) prox = e
  return prox
}

/** Quanto tempo sem nada acontecendo a linha do tempo atravessa antes de pular para o próximo movimento. */
export const PULA_PARADO_S = 20 * 60

/**
 * O próximo instante da reprodução: anda `passo` segundos; se nada acontece nos próximos 20 minutos (a noite, o
 * almoço com o app fechado), pula para um minuto antes do próximo movimento. Para no fim do período.
 */
export function avancarLinhaDoTempo(
  d: MapaPosicoes,
  eventos: number[],
  t: number,
  passo: number
): number {
  const prox = proximoMovimento(d, eventos, t)
  if (prox == null) return Math.min(d.ate, t + passo)
  if (prox - t > Math.max(passo, PULA_PARADO_S)) return Math.min(d.ate, prox - 60)
  return Math.min(d.ate, t + passo)
}

/** Onde a reprodução começa: um minuto antes do primeiro movimento do período (ou o começo, sem movimento). */
export function inicioDaLinhaDoTempo(d: MapaPosicoes, eventos: number[]): number {
  const prox = proximoMovimento(d, eventos, d.de - 1)
  return prox == null ? d.de : Math.max(d.de, Math.min(d.ate, prox - 60))
}

// ── Período ────────────────────────────────────────────────────────────────────────────────────────────────

const somarDias = (data: string, dias: number): string => {
  const d = new Date(`${data}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Quantos dias o período cobre, contando o primeiro e o último. */
export function diasDoPeriodo(de: string, ate: string): number {
  return (
    Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000) + 1
  )
}

/** O servidor devolve até 31 dias de trilha por consulta. */
export const MAX_DIAS_PERIODO = 31

/** Os atalhos de período da página: hoje, ontem, a semana corrente (de segunda a hoje) e os últimos 7 dias. */
export function atalhosPosicoes(hoje: string): { rotulo: string; de: string; ate: string }[] {
  const diaDaSemana = (new Date(`${hoje}T12:00:00Z`).getUTCDay() + 6) % 7
  const ontem = somarDias(hoje, -1)
  return [
    { rotulo: 'Hoje', de: hoje, ate: hoje },
    { rotulo: 'Ontem', de: ontem, ate: ontem },
    { rotulo: 'Esta semana', de: somarDias(hoje, -diaDaSemana), ate: hoje },
    { rotulo: 'Últimos 7 dias', de: somarDias(hoje, -6), ate: hoje }
  ]
}

// ── Resumo do instante ─────────────────────────────────────────────────────────────────────────────────────

export interface ResumoDoInstante {
  aparelhos: number
  comSinal: number
  demandas: Record<Exclude<EstadoDemanda, 'futura'>, number>
  trechos: number
  trechosConcluidos: number
  /** média do avanço dos trechos da semana, em % (null sem trecho) */
  avancoMedio: number | null
}

export function resumoDoInstante(d: MapaPosicoes, t: number): ResumoDoInstante {
  const demandas = { aberta: 0, vencida: 0, em_atendimento: 0, atendida: 0 }
  for (const x of d.demandas) {
    const e = estadoDaDemanda(x, t)
    if (e !== 'futura') demandas[e]++
  }
  const vigentes = d.programacao.filter((p) => trechoVigenteEm(p, t))
  const avancos = vigentes.map((p) => avancoDoTrecho(p, t))
  let aparelhos = 0
  let comSinal = 0
  for (const a of d.aparelhos) {
    const p = posicaoEm(a.pontos, t)
    if (!p) continue
    aparelhos++
    if (p.idade <= SEM_SINAL_S) comSinal++
  }
  return {
    aparelhos,
    comSinal,
    demandas,
    trechos: vigentes.length,
    trechosConcluidos: avancos.filter((a) => a.concluido).length,
    avancoMedio: avancos.length
      ? avancos.reduce((s, a) => s + a.percentual, 0) / avancos.length
      : null
  }
}

// ── Textos ─────────────────────────────────────────────────────────────────────────────────────────────────

/** "agora", "há 3 min", "há 2 h", "há 4 dias". */
export function haQuanto(segundos: number): string {
  if (segundos < 90) return 'agora'
  if (segundos < 3600) return `há ${Math.round(segundos / 60)} min`
  if (segundos < 86_400) return `há ${Math.round(segundos / 3600)} h`
  const dias = Math.round(segundos / 86_400)
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`
}

const PARTES_DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

/** O instante no horário da obra: "qua 09/12 · 14:35". */
export function dataHoraDoInstante(t: number): string {
  const p: Record<string, string> = {}
  for (const x of PARTES_DATA_HORA.formatToParts(new Date(t * 1000))) p[x.type] = x.value
  return `${(p.weekday ?? '').replace('.', '')} ${p.day}/${p.month} · ${p.hour}:${p.minute}`
}

/**
 * Quando o aparelho registrou a posição, para o marcador: só a hora quando foi no dia da referência ("14:35"); em
 * outro dia, com a data ("09/12 14:35"). O dia é o do horário da obra.
 */
export function horaDoRegistro(t: number, referencia: number): string {
  const partes = (x: number): Record<string, string> => {
    const p: Record<string, string> = {}
    for (const y of PARTES_DATA_HORA.formatToParts(new Date(x * 1000))) p[y.type] = y.value
    return p
  }
  const a = partes(t)
  const b = partes(referencia)
  const hora = `${a.hour}:${a.minute}`
  return a.day === b.day && a.month === b.month && Math.abs(referencia - t) < 86_400
    ? hora
    : `${a.day}/${a.month} ${hora}`
}

/** Rótulo curto do marcador: as iniciais e o número ("ROÇADA MANUAL 01" → "RM 01"; "José Lima" → "JL"). */
export function rotuloCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  const numero = partes.length > 1 && /^\d+$/.test(partes[partes.length - 1]!) ? partes.pop()! : ''
  const letras = partes
    .filter((p) => p.length > 2 || partes.length === 1)
    .slice(0, 3)
    .map((p) => p[0]!.toLocaleUpperCase('pt-BR'))
    .join('')
  return [letras || nome.slice(0, 2).toLocaleUpperCase('pt-BR'), numero].filter(Boolean).join(' ')
}

/** "km 249,7" ou "km 249,7 → 250,2". */
export function kmTexto(ini: number | null, fim: number | null): string {
  const f = (v: number): string =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })
  if (ini == null) return ''
  return fim != null && fim !== ini ? `km ${f(ini)} → ${f(fim)}` : `km ${f(ini)}`
}
