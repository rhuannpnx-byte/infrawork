/**
 * As contas do dashboard da conserva, sem React (testadas em `calculo.test.ts`).
 *
 *  - Programação: cada semana é medida sozinha. O item conta pelo que foi executado dentro dele (extensão: a fração
 *    da faixa programada, até 100%; contagem: feito se teve lançamento). O que a semana não fez vai para a seguinte
 *    ("Trazer o que faltou") e conta lá, como item da semana seguinte: não há saldo acumulado.
 *  - Demandas: o tempo de atendimento vai do recebimento ao atendimento; o serviço da demanda é o do lançamento que a
 *    atendeu.
 *  - Deslocamento: no dia, por equipe, a distância mínima entre os pontos trabalhados (do menor ao maior km de cada
 *    rodovia). Não depende da ordem dos lançamentos, que o app não garante.
 *  - Rendimento do dia: a produção do dia em dias de meta (a meta por dia do serviço, por lado ou no total). Junta
 *    serviços sem somar unidades.
 *  - Visitas que poderiam ser juntadas: no mesmo km (faixa de 1 km da rodovia), um serviço feito numa data e outro
 *    serviço, diferente, feito em outra data dentro da janela.
 */

// ── Entradas ─────────────────────────────────────────────────────────────────────────────────────────────────

export type LadoPainel = 'LD' | 'CC' | 'LE'

export interface LancPainel {
  id: string
  data: string
  item_orcamentario_id: string | null
  servico_nome: string
  unidade: string | null
  qtd: number
  equipe_id: string | null
  encarregado_id: string | null
  frente_id: string | null
  contrato_id: string | null
  trecho_id: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  lado: LadoPainel | null
  demanda_item_id: string | null
}

export interface DemandaPainel {
  id: string
  tipo_id: string
  tipo_nome: string
  numero: string
  ordem: number
  equipe_id: string | null
  frente_id: string | null
  trecho_id: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  recebida_em: string
  prazo_efetivo: string | null
  situacao: string
  atendido_em: string | null
  atendido_fora_do_prazo: boolean | null
}

export interface ItemProgPainel {
  id: string
  semana_inicio: string
  frente_id: string
  equipe_id: string | null
  trecho_id: string
  medida: 'extensao' | 'contagem' | string
  extensao_programada_m: number | null
  extensao_executada_m: number | null
  percentual_executado: number | null
  lancamentos: number
  absorvido_de: string | null
  /** o avanço do item pela regra única do banco (0 a 100): quantidade lançada sobre a prevista, trecho coberto… */
  avanco_percentual?: number | null
  /** o item a 100% por essa regra (ou concluído pela equipe no app) */
  concluido?: boolean | null
}

export interface EquipePainel {
  id: string
  nome: string
  frente_id: string | null
  encarregado_id: string | null
  contrato_id: string | null
}

/** A meta por dia do serviço, por lado ou no total, na unidade do serviço. */
export type MetaServico = Partial<Record<LadoPainel | 'total', number>>

export interface FiltroPainel {
  de: string
  ate: string
  contratos: string[]
  encarregados: string[]
  tipos: string[]
  equipes: string[]
  servicos: string[]
  tiposDemanda: string[]
  locais: string[]
}

export const filtroVazio = (de: string, ate: string): FiltroPainel => ({
  de,
  ate,
  contratos: [],
  encarregados: [],
  tipos: [],
  equipes: [],
  servicos: [],
  tiposDemanda: [],
  locais: []
})

// ── Filtro ───────────────────────────────────────────────────────────────────────────────────────────────────

const temAlgum = (a: readonly string[]): boolean => a.length > 0

/**
 * O que passa no filtro de equipe (contrato, encarregado, tipo e equipe). O registro sem equipe passa pelo que ele
 * mesmo diz (tipo, contrato, encarregado); com equipe, pelo cadastro dela.
 */
export function criarFiltroEquipe(
  f: FiltroPainel,
  equipes: readonly EquipePainel[]
): (r: {
  equipe_id: string | null
  frente_id?: string | null
  contrato_id?: string | null
  encarregado_id?: string | null
}) => boolean {
  const porId = new Map(equipes.map((e) => [e.id, e]))
  const ativo =
    temAlgum(f.contratos) || temAlgum(f.encarregados) || temAlgum(f.tipos) || temAlgum(f.equipes)
  return (r) => {
    if (!ativo) return true
    const e = r.equipe_id ? porId.get(r.equipe_id) : undefined
    if (temAlgum(f.equipes) && !(r.equipe_id && f.equipes.includes(r.equipe_id))) return false
    const contrato = e?.contrato_id ?? r.contrato_id ?? null
    if (temAlgum(f.contratos) && !(contrato && f.contratos.includes(contrato))) return false
    const enc = e?.encarregado_id ?? r.encarregado_id ?? null
    if (temAlgum(f.encarregados) && !(enc && f.encarregados.includes(enc))) return false
    const tipo = e?.frente_id ?? r.frente_id ?? null
    if (temAlgum(f.tipos) && !(tipo && f.tipos.includes(tipo))) return false
    return true
  }
}

const noLocal = (f: FiltroPainel, trecho: string | null): boolean =>
  !temAlgum(f.locais) || (!!trecho && f.locais.includes(trecho))

/** Os lançamentos do período que passam no filtro. */
export function filtrarLancamentos(
  ls: readonly LancPainel[],
  f: FiltroPainel,
  equipes: readonly EquipePainel[]
): LancPainel[] {
  const eq = criarFiltroEquipe(f, equipes)
  return ls.filter(
    (l) =>
      l.data >= f.de &&
      l.data <= f.ate &&
      eq(l) &&
      noLocal(f, l.trecho_id) &&
      (!temAlgum(f.servicos) ||
        (!!l.item_orcamentario_id && f.servicos.includes(l.item_orcamentario_id)))
  )
}

/** Os itens de demanda que passam no filtro (o período é aplicado em cada conta: recebimento ou atendimento). */
export function filtrarDemandas(
  ds: readonly DemandaPainel[],
  f: FiltroPainel,
  equipes: readonly EquipePainel[],
  servicoDaDemanda: ReadonlyMap<string, string>
): DemandaPainel[] {
  const eq = criarFiltroEquipe(f, equipes)
  return ds.filter(
    (d) =>
      eq(d) &&
      noLocal(f, d.trecho_id) &&
      (!temAlgum(f.tiposDemanda) || f.tiposDemanda.includes(d.tipo_id)) &&
      (!temAlgum(f.servicos) ||
        (servicoDaDemanda.has(d.id) && f.servicos.includes(servicoDaDemanda.get(d.id)!)))
  )
}

export function filtrarItensProgramacao(
  is: readonly ItemProgPainel[],
  f: FiltroPainel,
  equipes: readonly EquipePainel[]
): ItemProgPainel[] {
  const eq = criarFiltroEquipe(f, equipes)
  return is.filter((i) => eq(i) && noLocal(f, i.trecho_id))
}

// ── Datas ────────────────────────────────────────────────────────────────────────────────────────────────────

const DIA_MS = 86_400_000

/** A segunda-feira da semana de uma data 'AAAA-MM-DD'. */
export function segundaDaData(data: string): string {
  const d = new Date(`${data}T12:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7
  return new Date(d.getTime() - dow * DIA_MS).toISOString().slice(0, 10)
}

const somar = (data: string, dias: number): string =>
  new Date(new Date(`${data}T12:00:00Z`).getTime() + dias * DIA_MS).toISOString().slice(0, 10)

/** A data local (São Paulo, -03:00) de um instante ISO. */
export const dataLocal = (iso: string): string =>
  new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10)

// ── Programação ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Quanto do item foi feito (0 a 1). Vale o avanço que o banco calcula (`vw_programacao_item_execucao`): a quantidade
 * lançada sobre a prevista, o trecho coberto ou ter lançamento, e 1 quando a equipe concluiu. Sem ele: extensão = a
 * fração executada; contagem = 1 se teve lançamento.
 */
export function cumprimentoDoItem(i: ItemProgPainel): number {
  if (i.avanco_percentual != null)
    return Math.min(1, Math.max(0, Number(i.avanco_percentual) / 100))
  if (i.medida === 'extensao' && Number(i.extensao_programada_m ?? 0) > 0)
    return Math.min(1, Math.max(0, Number(i.percentual_executado ?? 0) / 100))
  return i.lancamentos > 0 ? 1 : 0
}

/** O item foi cumprido: o `concluido` do banco (a regra única); sem ele, o cumprimento a 99,95%. */
export const itemCumprido = (i: ItemProgPainel): boolean =>
  i.concluido != null ? i.concluido : cumprimentoDoItem(i) >= 0.9995

export type MomentoSemanaPainel = 'fechada' | 'em_andamento' | 'futura'

export interface SemanaPainel {
  inicio: string
  momento: MomentoSemanaPainel
  itens: number
  cumpridos: number
  /** média do cumprimento dos itens (0..1); null sem itens */
  atendimento: number | null
  /** itens que vieram da semana anterior */
  trazidos: number
  /** itens desta semana que não foram cumpridos (vão para a seguinte) */
  naoCumpridos: number
  extensaoProgramadaM: number
  extensaoExecutadaM: number
}

export function momentoDaSemanaPainel(inicio: string, hoje: string): MomentoSemanaPainel {
  const seg = segundaDaData(hoje)
  return inicio < seg ? 'fechada' : inicio === seg ? 'em_andamento' : 'futura'
}

function resumirItens(itens: readonly ItemProgPainel[]): Omit<SemanaPainel, 'inicio' | 'momento'> {
  let soma = 0
  let cumpridos = 0
  let trazidos = 0
  let prog = 0
  let exec = 0
  for (const i of itens) {
    const c = cumprimentoDoItem(i)
    soma += c
    if (itemCumprido(i)) cumpridos++
    if (i.absorvido_de) trazidos++
    if (i.medida === 'extensao') {
      prog += Number(i.extensao_programada_m ?? 0)
      exec += Number(i.extensao_executada_m ?? 0)
    }
  }
  return {
    itens: itens.length,
    cumpridos,
    atendimento: itens.length ? soma / itens.length : null,
    trazidos,
    naoCumpridos: itens.length - cumpridos,
    extensaoProgramadaM: prog,
    extensaoExecutadaM: exec
  }
}

/** As semanas do período (segunda a domingo que tocam o período), da mais antiga para a mais nova. */
export function semanasProgramacao(
  itens: readonly ItemProgPainel[],
  de: string,
  ate: string,
  hoje: string
): SemanaPainel[] {
  const porSemana = new Map<string, ItemProgPainel[]>()
  for (const i of itens) {
    if (i.semana_inicio < segundaDaData(de) || i.semana_inicio > ate) continue
    const l = porSemana.get(i.semana_inicio) ?? []
    l.push(i)
    porSemana.set(i.semana_inicio, l)
  }
  return [...porSemana.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([inicio, l]) => ({
      inicio,
      momento: momentoDaSemanaPainel(inicio, hoje),
      ...resumirItens(l)
    }))
}

/** O atendimento das semanas fechadas (cada item pesa igual); null sem semana fechada. */
export function atendimentoFechado(semanas: readonly SemanaPainel[]): {
  atendimento: number | null
  itens: number
  cumpridos: number
} {
  const f = semanas.filter((s) => s.momento === 'fechada')
  const itens = f.reduce((a, s) => a + s.itens, 0)
  const soma = f.reduce((a, s) => a + (s.atendimento ?? 0) * s.itens, 0)
  return {
    atendimento: itens ? soma / itens : null,
    itens,
    cumpridos: f.reduce((a, s) => a + s.cumpridos, 0)
  }
}

/** O atendimento da programação por equipe (só semanas fechadas; o item sem equipe fica de fora). */
export function programacaoPorEquipe(
  itens: readonly ItemProgPainel[],
  hoje: string
): Map<string, { itens: number; cumpridos: number; atendimento: number | null; trazidos: number }> {
  const seg = segundaDaData(hoje)
  const g = new Map<string, ItemProgPainel[]>()
  for (const i of itens) {
    if (!i.equipe_id || i.semana_inicio >= seg) continue
    g.set(i.equipe_id, [...(g.get(i.equipe_id) ?? []), i])
  }
  return new Map(
    [...g.entries()].map(([k, l]) => {
      const r = resumirItens(l)
      return [
        k,
        { itens: r.itens, cumpridos: r.cumpridos, atendimento: r.atendimento, trazidos: r.trazidos }
      ]
    })
  )
}

// ── Demandas ─────────────────────────────────────────────────────────────────────────────────────────────────

/** O serviço de cada item de demanda: o do primeiro lançamento que o atendeu. */
export function servicoDasDemandas(ls: readonly LancPainel[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const l of [...ls].sort((a, b) => a.data.localeCompare(b.data)))
    if (l.demanda_item_id && l.item_orcamentario_id && !m.has(l.demanda_item_id))
      m.set(l.demanda_item_id, l.item_orcamentario_id)
  return m
}

/** Dias (com fração) do recebimento ao atendimento. */
export const diasDeAtendimento = (
  d: Pick<DemandaPainel, 'recebida_em' | 'atendido_em'>
): number | null =>
  d.atendido_em
    ? Math.max(0, (Date.parse(d.atendido_em) - Date.parse(d.recebida_em)) / DIA_MS)
    : null

export interface TempoAtendimento {
  chave: string
  rotulo: string
  atendidas: number
  /** média em dias */
  media: number
  /** mediana em dias */
  mediana: number
  noPrazo: number
}

const mediana = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** As demandas atendidas no período (pela data local do atendimento). */
export const atendidasNoPeriodo = (
  ds: readonly DemandaPainel[],
  de: string,
  ate: string
): DemandaPainel[] =>
  ds.filter(
    (d) => d.atendido_em && dataLocal(d.atendido_em) >= de && dataLocal(d.atendido_em) <= ate
  )

/** O tempo de atendimento agrupado (por tipo, serviço ou equipe), do mais lento para o mais rápido. */
export function tempoDeAtendimento(
  atendidas: readonly DemandaPainel[],
  chave: (d: DemandaPainel) => { chave: string; rotulo: string }
): TempoAtendimento[] {
  const g = new Map<string, { rotulo: string; dias: number[]; noPrazo: number }>()
  for (const d of atendidas) {
    const dias = diasDeAtendimento(d)
    if (dias == null) continue
    const k = chave(d)
    const x = g.get(k.chave) ?? { rotulo: k.rotulo, dias: [], noPrazo: 0 }
    x.dias.push(dias)
    if (d.atendido_fora_do_prazo === false) x.noPrazo++
    g.set(k.chave, x)
  }
  return [...g.entries()]
    .map(([k, x]) => ({
      chave: k,
      rotulo: x.rotulo,
      atendidas: x.dias.length,
      media: x.dias.reduce((a, b) => a + b, 0) / x.dias.length,
      mediana: mediana(x.dias),
      noPrazo: x.noPrazo
    }))
    .sort((a, b) => b.media - a.media)
}

/** O meio do trecho (em metros) de uma faixa de posição. */
const meio = (a: number | null, b: number | null): number | null =>
  a == null ? null : (a + (b ?? a)) / 2

/**
 * A distância (km) de cada demanda à vizinha mais próxima na mesma rodovia; a demanda sozinha na rodovia fica de
 * fora. A média mostra o quanto as demandas estão espalhadas.
 */
export function distanciaAoVizinho(ds: readonly DemandaPainel[]): {
  mediaKm: number | null
  medianaKm: number | null
  demandas: number
} {
  const porRodovia = new Map<string, number[]>()
  for (const d of ds) {
    const m = meio(d.posicao_inicio_m, d.posicao_fim_m)
    if (!d.trecho_id || m == null) continue
    porRodovia.set(d.trecho_id, [...(porRodovia.get(d.trecho_id) ?? []), m])
  }
  const dist: number[] = []
  for (const l of porRodovia.values()) {
    if (l.length < 2) continue
    const s = [...l].sort((a, b) => a - b)
    s.forEach((v, k) => {
      const ant = k > 0 ? v - s[k - 1]! : Infinity
      const prox = k < s.length - 1 ? s[k + 1]! - v : Infinity
      dist.push(Math.min(ant, prox) / 1000)
    })
  }
  return {
    mediaKm: dist.length ? dist.reduce((a, b) => a + b, 0) / dist.length : null,
    medianaKm: dist.length ? mediana(dist) : null,
    demandas: dist.length
  }
}

// ── Deslocamento e rendimento ────────────────────────────────────────────────────────────────────────────────

/** A extensão mínima (km) que cobre os pontos, somada por rodovia. */
export function amplitudeKm(
  pontos: readonly {
    trecho_id: string | null
    posicao_inicio_m: number | null
    posicao_fim_m: number | null
  }[]
): { km: number; rodovias: number } {
  const lim = new Map<string, [number, number]>()
  for (const p of pontos) {
    if (!p.trecho_id || p.posicao_inicio_m == null) continue
    const a = Math.min(p.posicao_inicio_m, p.posicao_fim_m ?? p.posicao_inicio_m)
    const b = Math.max(p.posicao_inicio_m, p.posicao_fim_m ?? p.posicao_inicio_m)
    const x = lim.get(p.trecho_id)
    lim.set(p.trecho_id, x ? [Math.min(x[0], a), Math.max(x[1], b)] : [a, b])
  }
  let m = 0
  for (const [a, b] of lim.values()) m += b - a
  return { km: m / 1000, rodovias: lim.size }
}

/** A fração de um dia de meta que o lançamento produziu (null sem meta para o lado dele). */
export function diasDeMeta(l: LancPainel, meta: MetaServico | null | undefined): number | null {
  if (!meta) return null
  const m = (l.lado ? meta[l.lado] : undefined) ?? meta.total
  return m && m > 0 ? Number(l.qtd) / m : null
}

export interface DiaDeEquipe {
  equipe_id: string
  data: string
  lancamentos: number
  /** km mínimos entre os pontos trabalhados */
  km: number
  rodovias: number
  /** produção do dia em dias de meta (1 = a meta de um dia); null sem meta em nenhum lançamento */
  rendimento: number | null
  /** itens de demanda atendidos pelos lançamentos do dia */
  demandas: number
  servicos: string[]
}

/** Um registro por equipe e dia trabalhado. */
export function diasDeEquipe(
  ls: readonly LancPainel[],
  metas: ReadonlyMap<string, MetaServico>
): DiaDeEquipe[] {
  const g = new Map<string, LancPainel[]>()
  for (const l of ls) {
    if (!l.equipe_id) continue
    const k = `${l.equipe_id}|${l.data}`
    g.set(k, [...(g.get(k) ?? []), l])
  }
  return [...g.entries()].map(([k, l]) => {
    const [equipe_id, data] = k.split('|') as [string, string]
    const amp = amplitudeKm(l)
    let rend: number | null = null
    for (const x of l) {
      const r = diasDeMeta(x, x.item_orcamentario_id ? metas.get(x.item_orcamentario_id) : null)
      if (r != null) rend = (rend ?? 0) + r
    }
    return {
      equipe_id,
      data,
      lancamentos: l.length,
      km: amp.km,
      rodovias: amp.rodovias,
      rendimento: rend,
      demandas: new Set(l.map((x) => x.demanda_item_id).filter(Boolean)).size,
      servicos: [...new Set(l.map((x) => x.servico_nome))]
    }
  })
}

export interface FaixaDeslocamento {
  rotulo: string
  dias: number
  /** média dos dias com meta (1 = a meta) */
  rendimento: number | null
  demandasPorDia: number
  lancamentosPorDia: number
}

export const FAIXAS_KM: readonly { ate: number; rotulo: string }[] = [
  { ate: 5, rotulo: 'Até 5 km' },
  { ate: 20, rotulo: '5 a 20 km' },
  { ate: 50, rotulo: '20 a 50 km' },
  { ate: Infinity, rotulo: 'Mais de 50 km' }
]

/** O impacto do deslocamento: os dias de equipe agrupados pela distância, com o rendimento e as demandas. */
export function impactoDoDeslocamento(dias: readonly DiaDeEquipe[]): FaixaDeslocamento[] {
  return FAIXAS_KM.map((f, k) => {
    const de = k ? FAIXAS_KM[k - 1]!.ate : -Infinity
    const l = dias.filter((d) => d.km > de && d.km <= f.ate)
    const comMeta = l.filter((d) => d.rendimento != null)
    return {
      rotulo: f.rotulo,
      dias: l.length,
      rendimento: comMeta.length
        ? comMeta.reduce((a, d) => a + d.rendimento!, 0) / comMeta.length
        : null,
      demandasPorDia: l.length ? l.reduce((a, d) => a + d.demandas, 0) / l.length : 0,
      lancamentosPorDia: l.length ? l.reduce((a, d) => a + d.lancamentos, 0) / l.length : 0
    }
  })
}

// ── Visitas que poderiam ser juntadas ────────────────────────────────────────────────────────────────────────

export interface VisitaJuntavel {
  trecho_id: string
  /** início da faixa de 1 km, em metros da rodovia */
  faixaM: number
  data: string
  servicos: string[]
  equipes: string[]
  /** a visita anterior, com outro serviço, dentro da janela */
  antes: { data: string; servicos: string[]; equipes: string[] }
}

export interface LocalJuntavel {
  trecho_id: string
  faixaM: number
  visitas: number
  juntaveis: VisitaJuntavel[]
  servicos: string[]
}

/**
 * As visitas que poderiam ter sido feitas junto com outra: no mesmo km (faixa de 1 km), outro serviço feito em outra
 * data dentro da janela (dias). A visita só conta uma vez, mesmo com várias anteriores.
 */
export function visitasJuntaveis(
  ls: readonly LancPainel[],
  janelaDias: number
): { visitas: number; juntaveis: number; locais: LocalJuntavel[] } {
  type Visita = { data: string; servicos: Set<string>; nomes: Set<string>; equipes: Set<string> }
  const faixas = new Map<string, Map<string, Visita>>()
  for (const l of ls) {
    const m = meio(l.posicao_inicio_m, l.posicao_fim_m)
    if (!l.trecho_id || m == null || !l.item_orcamentario_id) continue
    const fx = Math.floor(m / 1000) * 1000
    const k = `${l.trecho_id}|${fx}`
    const porData = faixas.get(k) ?? new Map<string, Visita>()
    const v = porData.get(l.data) ?? {
      data: l.data,
      servicos: new Set(),
      nomes: new Set(),
      equipes: new Set()
    }
    v.servicos.add(l.item_orcamentario_id)
    v.nomes.add(l.servico_nome)
    if (l.equipe_id) v.equipes.add(l.equipe_id)
    porData.set(l.data, v)
    faixas.set(k, porData)
  }
  let visitas = 0
  let juntaveis = 0
  const locais: LocalJuntavel[] = []
  for (const [k, porData] of faixas) {
    const [trecho_id, fx] = k.split('|') as [string, string]
    const vs = [...porData.values()].sort((a, b) => a.data.localeCompare(b.data))
    visitas += vs.length
    const js: VisitaJuntavel[] = []
    vs.forEach((v, n) => {
      for (let p = n - 1; p >= 0; p--) {
        const u = vs[p]!
        const dias = (Date.parse(v.data) - Date.parse(u.data)) / DIA_MS
        if (dias > janelaDias) break
        if ([...v.servicos].some((s) => u.servicos.has(s))) continue
        js.push({
          trecho_id,
          faixaM: Number(fx),
          data: v.data,
          servicos: [...v.nomes],
          equipes: [...v.equipes],
          antes: { data: u.data, servicos: [...u.nomes], equipes: [...u.equipes] }
        })
        break
      }
    })
    juntaveis += js.length
    if (js.length)
      locais.push({
        trecho_id,
        faixaM: Number(fx),
        visitas: vs.length,
        juntaveis: js,
        servicos: [...new Set(vs.flatMap((v) => [...v.nomes]))]
      })
  }
  locais.sort((a, b) => b.juntaveis.length - a.juntaveis.length || a.faixaM - b.faixaM)
  return { visitas, juntaveis, locais }
}

// ── Equipes ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface ResumoEquipe {
  equipe_id: string
  diasTrabalhados: number
  lancamentos: number
  /** por serviço, na unidade dele */
  producao: { servico: string; unidade: string | null; qtd: number }[]
  /** média dos dias com meta (1 = a meta) */
  rendimento: number | null
  /** km por dia (média dos dias trabalhados) */
  kmPorDia: number | null
  demandasAtendidas: number
  tempoMedioDias: number | null
  noPrazo: number
  programacao: { itens: number; cumpridos: number; atendimento: number | null } | null
  /** onde trabalhou: a faixa de posição por rodovia, em metros */
  onde: { trecho_id: string; de: number; ate: number; lancamentos: number }[]
}

export function resumoDasEquipes(
  ls: readonly LancPainel[],
  dias: readonly DiaDeEquipe[],
  atendidas: readonly DemandaPainel[],
  prog: ReadonlyMap<string, { itens: number; cumpridos: number; atendimento: number | null }>
): ResumoEquipe[] {
  const ids = new Set<string>()
  for (const l of ls) if (l.equipe_id) ids.add(l.equipe_id)
  for (const d of atendidas) if (d.equipe_id) ids.add(d.equipe_id)
  for (const k of prog.keys()) ids.add(k)
  return [...ids].map((id) => {
    const lsE = ls.filter((l) => l.equipe_id === id)
    const dE = dias.filter((d) => d.equipe_id === id)
    const aE = atendidas.filter((d) => d.equipe_id === id)
    const prod = new Map<string, { servico: string; unidade: string | null; qtd: number }>()
    for (const l of lsE) {
      const k = `${l.servico_nome}|${l.unidade ?? ''}`
      const x = prod.get(k) ?? { servico: l.servico_nome, unidade: l.unidade, qtd: 0 }
      x.qtd += Number(l.qtd)
      prod.set(k, x)
    }
    const onde = new Map<
      string,
      { trecho_id: string; de: number; ate: number; lancamentos: number }
    >()
    for (const l of lsE) {
      if (!l.trecho_id || l.posicao_inicio_m == null) continue
      const a = Math.min(l.posicao_inicio_m, l.posicao_fim_m ?? l.posicao_inicio_m)
      const b = Math.max(l.posicao_inicio_m, l.posicao_fim_m ?? l.posicao_inicio_m)
      const x = onde.get(l.trecho_id)
      onde.set(
        l.trecho_id,
        x
          ? { ...x, de: Math.min(x.de, a), ate: Math.max(x.ate, b), lancamentos: x.lancamentos + 1 }
          : { trecho_id: l.trecho_id, de: a, ate: b, lancamentos: 1 }
      )
    }
    const comMeta = dE.filter((d) => d.rendimento != null)
    const tempos = aE.map(diasDeAtendimento).filter((x): x is number => x != null)
    return {
      equipe_id: id,
      diasTrabalhados: dE.length,
      lancamentos: lsE.length,
      producao: [...prod.values()].sort((a, b) => b.qtd - a.qtd),
      rendimento: comMeta.length
        ? comMeta.reduce((a, d) => a + d.rendimento!, 0) / comMeta.length
        : null,
      kmPorDia: dE.length ? dE.reduce((a, d) => a + d.km, 0) / dE.length : null,
      demandasAtendidas: aE.length,
      tempoMedioDias: tempos.length ? tempos.reduce((a, b) => a + b, 0) / tempos.length : null,
      noPrazo: aE.filter((d) => d.atendido_fora_do_prazo === false).length,
      programacao: prog.get(id) ?? null,
      onde: [...onde.values()].sort((a, b) => b.lancamentos - a.lancamentos)
    }
  })
}

/** Os dias do período, para a série diária. */
export function diasDoPeriodo(de: string, ate: string): string[] {
  const out: string[] = []
  for (let d = de; d <= ate && out.length < 400; d = somar(d, 1)) out.push(d)
  return out
}
