/**
 * Lucratividade no tempo: o recorte de cada ano por serviço (os do cronograma) e por item da planilha, a grade
 * "Mês a mês" (faturamento, custo direto por natureza, custo indireto por grupo, taxas, custo total e lucro) e a
 * grade mês a mês por serviço, a partir de `orcamento_mes_a_mes`.
 *
 * O banco devolve a venda e o custo de cada serviço em cada mês do plano em edição (sem ele, a linha de base), aos
 * preços de hoje. Aqui:
 *   * a linha da planilha recebe de cada serviço a parte dela (peso = venda da linha × fração ÷ venda do serviço, a
 *     regra de `recalcular_orcamento`) e as etapas somam os filhos;
 *   * o que não cai em mês nenhum do plano é o "fora do plano" (total − soma dos meses), para a soma dos anos fechar
 *     com a Lucratividade do orçamento inteiro;
 *   * as taxas de cada período são a taxa vigente sobre a venda e o custo do período (`valorDasTaxas`).
 *
 * Sem React nem Supabase: a tela e o assistente usam o mesmo arquivo.
 */
import { compararCodigo } from '@/lib/ordenar-codigo'
import { valorDasTaxas, type AliquotasTaxa } from '@/lib/orcamento/taxas'

export type TipoServicoMes = 'direto' | 'mes_a_mes' | 'valor_fechado'

/** Parcelas da composição de um serviço direto (frações que somam 1). */
export interface NaturezaCusto {
  mo: number
  eq: number
  comb: number
  mat: number
}

export interface ValoresMes {
  venda: number
  custo: number
}

export interface ServicoMes {
  id: string
  codigo: string
  descricao: string
  tipo: TipoServicoMes
  /** nome do item de indireto ligado ao serviço */
  indireto: string | null
  venda: number
  custo: number
  natureza: NaturezaCusto | null
  /** venda e custo por mês ("aaaa-mm") */
  meses: Map<string, ValoresMes>
}

export interface GrupoIndiretoMes {
  servico: string
  grupo: string
  ordem: number
  mes: string
  custo: number
}

export interface ItemVendaMes {
  id: string
  parentId: string | null
  codigo: string
  descricao: string
  tipo: string
  ordem: number
  venda: number
  custo: number
}

export interface PlanoMesAMes {
  id: string
  nome: string
  linhaDeBase: boolean
  inicio: string | null
  calculadoEm: string | null
  /** o plano mudou depois do último cálculo */
  desatualizado: boolean
}

export interface MesAMesDados {
  plano: PlanoMesAMes | null
  aliquotas: AliquotasTaxa
  servicos: ServicoMes[]
  grupos: GrupoIndiretoMes[]
  itens: ItemVendaMes[]
  alocacoes: { servico: string; item: string; peso: number }[]
  /** meses com algum valor, em ordem ("aaaa-mm") */
  meses: string[]
}

/** Período da Lucratividade: o orçamento inteiro ou um ano do calendário. */
export type Recorte = 'tudo' | number

const ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** Abaixo disto (meio centavo) a diferença é arredondamento, não valor fora do plano. */
const TOLERANCIA = 0.005

function n(v: unknown): number {
  const x = typeof v === 'number' ? v : Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}

function s(v: unknown): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v)
}

function lista(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : []
}

const limpar = (x: number): number => (Math.abs(x) < TOLERANCIA ? 0 : x)

/** "2026-11" → "nov/26". */
export function rotuloDoMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(mes)
  if (!m) return mes
  return `${ABREV[Number(m[2]) - 1] ?? m[2]}/${m[1].slice(2)}`
}

export const anoDoMes = (mes: string): number => Number(mes.slice(0, 4))

/** Parcelas da composição divididas pela soma, para fecharem em 1 (o banco manda com 8 casas). */
function lerNatureza(v: unknown): NaturezaCusto | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const p = {
    mo: Math.max(0, n(o.mo)),
    eq: Math.max(0, n(o.eq)),
    comb: Math.max(0, n(o.comb)),
    mat: Math.max(0, n(o.mat))
  }
  const tot = p.mo + p.eq + p.comb + p.mat
  if (!(tot > 0)) return null
  return { mo: p.mo / tot, eq: p.eq / tot, comb: p.comb / tot, mat: p.mat / tot }
}

/** O retorno de `orcamento_mes_a_mes` em números e mapas. */
export function lerMesAMes(raw: unknown): MesAMesDados {
  const r = (raw ?? {}) as Record<string, unknown>
  const p = r.plano as Record<string, unknown> | null | undefined
  const al = (r.aliquotas ?? {}) as Record<string, unknown>
  const porServico = new Map<string, Map<string, ValoresMes>>()
  const meses = new Set<string>()
  for (const m of lista(r.meses)) {
    const id = s(m.s)
    const mes = s(m.m)
    if (!id || !mes) continue
    const mapa = porServico.get(id) ?? new Map<string, ValoresMes>()
    const atual = mapa.get(mes) ?? { venda: 0, custo: 0 }
    mapa.set(mes, { venda: atual.venda + n(m.v), custo: atual.custo + n(m.c) })
    porServico.set(id, mapa)
    meses.add(mes)
  }
  const grupos: GrupoIndiretoMes[] = lista(r.grupos_indireto).map((g) => ({
    servico: s(g.s),
    grupo: s(g.grupo) || 'Sem grupo',
    ordem: n(g.ordem),
    mes: s(g.m),
    custo: n(g.c)
  }))
  for (const g of grupos) if (g.mes) meses.add(g.mes)
  const servicos: ServicoMes[] = lista(r.servicos).map((x) => {
    const nat = lerNatureza(x.natureza)
    const tipo = s(x.tipo)
    return {
      id: s(x.id),
      codigo: s(x.codigo),
      descricao: s(x.descricao),
      tipo: tipo === 'mes_a_mes' || tipo === 'valor_fechado' ? tipo : 'direto',
      indireto: x.indireto ? s(x.indireto) : null,
      venda: n(x.venda),
      custo: n(x.custo),
      natureza: nat,
      meses: porServico.get(s(x.id)) ?? new Map()
    }
  })
  return {
    plano: p
      ? {
          id: s(p.id),
          nome: s(p.nome),
          linhaDeBase: p.linha_de_base === true,
          inicio: p.inicio ? s(p.inicio) : null,
          calculadoEm: p.calculado_em ? s(p.calculado_em) : null,
          desatualizado: p.desatualizado === true
        }
      : null,
    aliquotas: { venda: n(al.venda), custo: n(al.custo) },
    servicos,
    grupos,
    itens: lista(r.itens).map((i) => ({
      id: s(i.id),
      parentId: i.parent_id ? s(i.parent_id) : null,
      codigo: s(i.codigo),
      descricao: s(i.descricao),
      tipo: s(i.tipo),
      ordem: n(i.ordem),
      venda: n(i.venda),
      custo: n(i.custo)
    })),
    alocacoes: lista(r.alocacoes).map((a) => ({
      servico: s(a.s),
      item: s(a.r),
      peso: n(a.peso)
    })),
    meses: [...meses].sort()
  }
}

/** Os anos do calendário que têm algum mês no plano. */
export function anosDoPlano(d: Pick<MesAMesDados, 'meses'>): number[] {
  return [...new Set(d.meses.map(anoDoMes))].sort((a, b) => a - b)
}

/** Venda e custo do serviço no recorte (no orçamento inteiro, os totais). */
export function valoresDoServico(sv: ServicoMes, recorte: Recorte): ValoresMes {
  if (recorte === 'tudo') return { venda: sv.venda, custo: sv.custo }
  let venda = 0
  let custo = 0
  for (const [mes, v] of sv.meses) {
    if (anoDoMes(mes) !== recorte) continue
    venda += v.venda
    custo += v.custo
  }
  return { venda, custo }
}

/** Venda e custo com as taxas e o lucro. */
export interface ResultadoValores extends ValoresMes {
  taxas: number
  lucro: number
  /** lucro ÷ venda; null sem venda */
  margem: number | null
}

export function resultado(v: ValoresMes, aliquotas: AliquotasTaxa): ResultadoValores {
  const taxas = valorDasTaxas(v.venda, v.custo, aliquotas)
  const lucro = v.venda - v.custo - taxas
  return { ...v, taxas, lucro, margem: v.venda > 0 ? lucro / v.venda : null }
}

export interface LinhaPorItem extends ResultadoValores {
  id: string
  codigo: string
  descricao: string
  tipo: string
  nivel: number
  filhos: LinhaPorItem[]
}

export interface PorItem {
  /** itens de primeiro nível da planilha, com os filhos */
  linhas: LinhaPorItem[]
  /** custo dos serviços que não estão em nenhum item da planilha (sem venda); null sem esse custo */
  semItem: ResultadoValores | null
  /** a obra no recorte */
  total: ResultadoValores
  /** venda e custo da obra que não têm mês no plano (só nos anos; zero no orçamento inteiro) */
  fora: ValoresMes
}

/** A venda da obra: a soma dos itens de primeiro nível da planilha orçamentária. */
export function vendaDaObra(d: Pick<MesAMesDados, 'itens'>): number {
  return d.itens.filter((i) => !i.parentId).reduce((a, i) => a + i.venda, 0)
}

/** Venda e custo da obra fora de qualquer mês do plano. */
export function foraDoPlano(d: MesAMesDados): ValoresMes {
  let venda = vendaDaObra(d)
  let custo = 0
  for (const sv of d.servicos) {
    custo += sv.custo
    for (const v of sv.meses.values()) {
      venda -= v.venda
      custo -= v.custo
    }
  }
  return { venda: limpar(venda), custo: limpar(custo) }
}

/** A tabela por item da planilha no recorte (orçamento inteiro ou um ano). */
export function porItem(d: MesAMesDados, recorte: Recorte): PorItem {
  const tx = d.aliquotas
  // parte de cada linha da planilha no recorte (só nos anos; no orçamento inteiro valem os totais gravados)
  const daLinha = new Map<string, ValoresMes>()
  if (recorte !== 'tudo') {
    const porServico = new Map(d.servicos.map((sv) => [sv.id, valoresDoServico(sv, recorte)]))
    for (const a of d.alocacoes) {
      const v = porServico.get(a.servico)
      if (!v) continue
      const atual = daLinha.get(a.item) ?? { venda: 0, custo: 0 }
      daLinha.set(a.item, {
        venda: atual.venda + v.venda * a.peso,
        custo: atual.custo + v.custo * a.peso
      })
    }
  }

  const filhosDe = new Map<string | null, ItemVendaMes[]>()
  const ids = new Set(d.itens.map((i) => i.id))
  for (const it of d.itens) {
    const pai = it.parentId && ids.has(it.parentId) ? it.parentId : null
    const arr = filhosDe.get(pai) ?? []
    arr.push(it)
    filhosDe.set(pai, arr)
  }
  const ordenar = (arr: ItemVendaMes[]): ItemVendaMes[] =>
    [...arr].sort((a, b) => a.ordem - b.ordem || compararCodigo(a.codigo, b.codigo))

  const montar = (it: ItemVendaMes, nivel: number): LinhaPorItem => {
    const filhos = ordenar(filhosDe.get(it.id) ?? []).map((f) => montar(f, nivel + 1))
    let v: ValoresMes
    if (recorte === 'tudo') v = { venda: it.venda, custo: it.custo }
    else {
      const proprio = daLinha.get(it.id) ?? { venda: 0, custo: 0 }
      v = filhos.reduce(
        (acc, f) => ({ venda: acc.venda + f.venda, custo: acc.custo + f.custo }),
        proprio
      )
    }
    return {
      id: it.id,
      codigo: it.codigo,
      descricao: it.descricao,
      tipo: it.tipo,
      nivel,
      filhos,
      ...resultado(v, tx)
    }
  }
  const linhas = ordenar(filhosDe.get(null) ?? []).map((it) => montar(it, 0))

  let custoSemItem = 0
  const total: ValoresMes = { venda: 0, custo: 0 }
  for (const sv of d.servicos) {
    const v = valoresDoServico(sv, recorte)
    if (!(sv.venda > 0)) custoSemItem += v.custo
    total.custo += v.custo
    if (recorte !== 'tudo') total.venda += v.venda
  }
  if (recorte === 'tudo') total.venda = linhas.reduce((a, l) => a + l.venda, 0)

  return {
    linhas,
    semItem:
      Math.abs(custoSemItem) >= TOLERANCIA
        ? resultado({ venda: 0, custo: custoSemItem }, tx)
        : null,
    total: resultado(total, tx),
    fora: recorte === 'tudo' ? { venda: 0, custo: 0 } : foraDoPlano(d)
  }
}

// ── Resultado por serviço (os serviços do orçamento, que são os do cronograma) ───────────────────────────────

export interface LinhaPorServico extends ResultadoValores {
  id: string
  codigo: string
  descricao: string
  tipo: TipoServicoMes
  /** venda sem custo no orçamento (serviço ainda sem composição): a margem aparece 100% */
  semCusto: boolean
  /** nenhum mês no plano: o serviço não está no cronograma */
  foraDoCronograma: boolean
}

export interface PorServico {
  /** os serviços com venda ou custo no recorte, na ordem do orçamento */
  linhas: LinhaPorServico[]
  /** venda de itens da planilha que não estão ligados a nenhum serviço (só no orçamento inteiro) */
  semServico: ResultadoValores | null
  /** a obra no recorte (no orçamento inteiro, igual aos cartões da Lucratividade) */
  total: ResultadoValores
  /** venda e custo da obra que não têm mês no plano (só nos anos; zero no orçamento inteiro) */
  fora: ValoresMes
  /** serviços com venda e sem custo no orçamento */
  semCusto: { quantidade: number; venda: number }
}

const temValores = (v: ValoresMes): boolean =>
  Math.abs(v.venda) >= TOLERANCIA || Math.abs(v.custo) >= TOLERANCIA

/**
 * A tabela por serviço no recorte. Cada serviço mostra a venda ligada a ele (os itens da planilha alocados, com a
 * fração) contra o custo dele: é o resultado de cada frente do cronograma, sem o rateio que a visão por item da
 * planilha faz quando um serviço recebe venda de vários itens.
 */
export function porServico(d: MesAMesDados, recorte: Recorte): PorServico {
  const tx = d.aliquotas
  const linhas: LinhaPorServico[] = []
  const total: ValoresMes = { venda: 0, custo: 0 }
  const semCusto = { quantidade: 0, venda: 0 }
  for (const sv of d.servicos) {
    const v = valoresDoServico(sv, recorte)
    total.venda += v.venda
    total.custo += v.custo
    const sem = sv.venda >= TOLERANCIA && Math.abs(sv.custo) < TOLERANCIA
    if (sem) {
      semCusto.quantidade += 1
      semCusto.venda += sv.venda
    }
    if (!temValores(v)) continue
    linhas.push({
      id: sv.id,
      codigo: sv.codigo,
      descricao: sv.descricao,
      tipo: sv.tipo,
      semCusto: sem,
      foraDoCronograma: sv.meses.size === 0,
      ...resultado(v, tx)
    })
  }
  let semServico: ResultadoValores | null = null
  if (recorte === 'tudo') {
    const resto = limpar(vendaDaObra(d) - total.venda)
    if (resto !== 0) {
      semServico = resultado({ venda: resto, custo: 0 }, tx)
      total.venda += resto
    }
  }
  return {
    linhas,
    semServico,
    total: resultado(total, tx),
    fora: recorte === 'tudo' ? { venda: 0, custo: 0 } : foraDoPlano(d),
    semCusto
  }
}

// ── Grade "Mês a mês" ────────────────────────────────────────────────────────────────────────────────────────

export type TipoColunaGrade = 'mes' | 'ano' | 'fora' | 'total'

export interface ColunaGrade {
  chave: string
  rotulo: string
  tipo: TipoColunaGrade
  ano: number | null
}

/** valor: linha comum; secao: título sem valores; subtotal e destaque: somas; pct: percentual (fração). */
export type TipoLinhaGrade = 'valor' | 'secao' | 'subtotal' | 'destaque' | 'pct'

export interface LinhaGrade {
  chave: string
  rotulo: string
  tipo: TipoLinhaGrade
  /** valor por coluna (chave da coluna); null = sem valor (seção, ou % sem faturamento) */
  valores: Record<string, number | null>
}

export interface GradeMesAMes {
  colunas: ColunaGrade[]
  linhas: LinhaGrade[]
}

/** Série de uma linha: o valor de cada mês e o total da obra. */
interface Serie {
  meses: Map<string, number>
  total: number
}

const novaSerie = (): Serie => ({ meses: new Map(), total: 0 })

function somarMes(sr: Serie, mes: string, v: number): void {
  if (v === 0) return
  sr.meses.set(mes, (sr.meses.get(mes) ?? 0) + v)
}

export const ROTULOS_NATUREZA: Record<keyof NaturezaCusto, string> = {
  mo: 'Mão de obra',
  eq: 'Equipamentos',
  comb: 'Combustível',
  mat: 'Materiais'
}

/** As colunas: os meses de cada ano seguidos do total do ano; no fim, fora do plano e total. */
export function colunasDaGrade(d: Pick<MesAMesDados, 'meses'>): ColunaGrade[] {
  const cols: ColunaGrade[] = []
  for (const ano of anosDoPlano(d)) {
    for (const mes of d.meses.filter((m) => anoDoMes(m) === ano))
      cols.push({ chave: mes, rotulo: rotuloDoMes(mes), tipo: 'mes', ano })
    cols.push({ chave: `ano:${ano}`, rotulo: `Total ${ano}`, tipo: 'ano', ano })
  }
  cols.push({ chave: 'fora', rotulo: 'Fora do plano', tipo: 'fora', ano: null })
  cols.push({ chave: 'total', rotulo: 'Total', tipo: 'total', ano: null })
  return cols
}

function valoresDaSerie(sr: Serie, colunas: ColunaGrade[]): Record<string, number> {
  const out: Record<string, number> = {}
  const porAno = new Map<number, number>()
  let noPlano = 0
  for (const [mes, v] of sr.meses) {
    const ano = anoDoMes(mes)
    porAno.set(ano, (porAno.get(ano) ?? 0) + v)
    noPlano += v
  }
  for (const c of colunas) {
    if (c.tipo === 'mes') out[c.chave] = sr.meses.get(c.chave) ?? 0
    else if (c.tipo === 'ano') out[c.chave] = porAno.get(c.ano ?? 0) ?? 0
    else if (c.tipo === 'fora') out[c.chave] = limpar(sr.total - noPlano)
    else out[c.chave] = sr.total
  }
  return out
}

/** A grade mês a mês da obra (linhas como na planilha de planejamento, colunas por mês do plano). */
export function gradeMesAMes(d: MesAMesDados): GradeMesAMes {
  const colunas = colunasDaGrade(d)

  const faturamento = novaSerie()
  faturamento.total = vendaDaObra(d)

  const natureza = {
    mo: novaSerie(),
    eq: novaSerie(),
    comb: novaSerie(),
    mat: novaSerie()
  }
  const outros = novaSerie()

  // indireto: um por grupo (o mesmo nome em dois itens mês a mês soma) e um por serviço sem grupos
  const grupos = new Map<string, Serie & { ordem: number }>()
  const avulsos: { chave: string; rotulo: string; serie: Serie }[] = []
  const gruposPorServico = new Map<string, GrupoIndiretoMes[]>()
  for (const g of d.grupos) {
    const arr = gruposPorServico.get(g.servico) ?? []
    arr.push(g)
    gruposPorServico.set(g.servico, arr)
  }

  for (const sv of d.servicos) {
    for (const [mes, v] of sv.meses) somarMes(faturamento, mes, v.venda)
    if (sv.tipo === 'direto') {
      const nat = sv.natureza
      if (nat) {
        for (const k of Object.keys(natureza) as (keyof NaturezaCusto)[]) {
          const sr = natureza[k]
          sr.total += sv.custo * nat[k]
          for (const [mes, v] of sv.meses) somarMes(sr, mes, v.custo * nat[k])
        }
      } else {
        outros.total += sv.custo
        for (const [mes, v] of sv.meses) somarMes(outros, mes, v.custo)
      }
      continue
    }
    const nome = sv.indireto || sv.descricao || sv.codigo
    const dosGrupos = sv.tipo === 'mes_a_mes' ? (gruposPorServico.get(sv.id) ?? []) : []
    let distribuido = 0
    for (const g of dosGrupos) {
      const sr = grupos.get(g.grupo) ?? { ...novaSerie(), ordem: g.ordem }
      sr.ordem = Math.min(sr.ordem, g.ordem)
      sr.total += g.custo
      somarMes(sr, g.mes, g.custo)
      grupos.set(g.grupo, sr)
      distribuido += g.custo
    }
    const resto = dosGrupos.length ? sv.custo - distribuido : sv.custo
    if (dosGrupos.length && Math.abs(resto) < TOLERANCIA) continue
    const sr = novaSerie()
    sr.total = resto
    if (!dosGrupos.length) for (const [mes, v] of sv.meses) somarMes(sr, mes, v.custo)
    avulsos.push({ chave: `srv:${sv.id}`, rotulo: nome, serie: sr })
  }

  const soma = (series: Serie[]): Serie => {
    const out = novaSerie()
    for (const sr of series) {
      out.total += sr.total
      for (const [mes, v] of sr.meses) somarMes(out, mes, v)
    }
    return out
  }

  const linhaDe = (chave: string, rotulo: string, tipo: TipoLinhaGrade, sr: Serie): LinhaGrade => ({
    chave,
    rotulo,
    tipo,
    valores: valoresDaSerie(sr, colunas)
  })
  const temValor = (sr: Serie): boolean =>
    Math.abs(sr.total) >= TOLERANCIA ||
    [...sr.meses.values()].some((v) => Math.abs(v) >= TOLERANCIA)

  const seriesDiretas = [...Object.values(natureza), outros]
  const direto = soma(seriesDiretas)
  const gruposOrdenados = [...grupos.entries()].sort(
    (a, b) => a[1].ordem - b[1].ordem || a[0].localeCompare(b[0], 'pt-BR')
  )
  const indireto = soma([...gruposOrdenados.map(([, sr]) => sr), ...avulsos.map((a) => a.serie)])
  const custoSemTaxas = soma([direto, indireto])

  const linhas: LinhaGrade[] = []
  linhas.push(linhaDe('faturamento', 'Faturamento', 'destaque', faturamento))
  linhas.push({ chave: 'secao:direto', rotulo: 'Custo direto', tipo: 'secao', valores: {} })
  for (const k of Object.keys(natureza) as (keyof NaturezaCusto)[])
    linhas.push(linhaDe(`direto:${k}`, ROTULOS_NATUREZA[k], 'valor', natureza[k]))
  if (temValor(outros))
    linhas.push(linhaDe('direto:outros', 'Outros custos diretos', 'valor', outros))
  linhas.push(linhaDe('direto', 'Subtotal custo direto', 'subtotal', direto))
  linhas.push({ chave: 'secao:indireto', rotulo: 'Custo indireto', tipo: 'secao', valores: {} })
  for (const [nome, sr] of gruposOrdenados) linhas.push(linhaDe(`grupo:${nome}`, nome, 'valor', sr))
  for (const a of avulsos) linhas.push(linhaDe(a.chave, a.rotulo, 'valor', a.serie))
  linhas.push(linhaDe('indireto', 'Subtotal custo indireto', 'subtotal', indireto))

  // taxas, custo total e lucro coluna a coluna (as taxas são lineares: a soma dos meses fecha com o total)
  const vFat = valoresDaSerie(faturamento, colunas)
  const vCusto = valoresDaSerie(custoSemTaxas, colunas)
  const taxas: Record<string, number> = {}
  const custoTotal: Record<string, number> = {}
  const lucro: Record<string, number> = {}
  const margem: Record<string, number | null> = {}
  for (const c of colunas) {
    const venda = vFat[c.chave] ?? 0
    const custo = vCusto[c.chave] ?? 0
    const t = valorDasTaxas(venda, custo, d.aliquotas)
    taxas[c.chave] = c.tipo === 'fora' ? limpar(t) : t
    custoTotal[c.chave] = custo + taxas[c.chave]
    lucro[c.chave] = venda - custoTotal[c.chave]
    margem[c.chave] = Math.abs(venda) >= TOLERANCIA ? lucro[c.chave] / venda : null
  }
  linhas.push({ chave: 'taxas', rotulo: 'Taxas', tipo: 'subtotal', valores: taxas })
  linhas.push({
    chave: 'custo_total',
    rotulo: 'Custo total',
    tipo: 'destaque',
    valores: custoTotal
  })
  linhas.push({ chave: 'lucro', rotulo: 'Lucro (R$)', tipo: 'destaque', valores: lucro })
  linhas.push({ chave: 'margem', rotulo: 'Lucro (%)', tipo: 'pct', valores: margem })

  return { colunas, linhas }
}

// ── Mês a mês por serviço ────────────────────────────────────────────────────────────────────────────────────

export type MedidaServico = 'faturamento' | 'custo' | 'resultado'

export const ROTULOS_MEDIDA: Record<MedidaServico, string> = {
  faturamento: 'Faturamento',
  custo: 'Custo',
  resultado: 'Resultado'
}

/**
 * A grade mês a mês com uma linha por serviço, na medida escolhida: faturamento, custo ou resultado (venda − custo
 * − taxas, coluna a coluna). As colunas são as do mês a mês da obra; a venda da planilha sem serviço entra numa
 * linha própria (toda fora do plano), para o total fechar com a Lucratividade.
 */
export function gradePorServico(d: MesAMesDados, medida: MedidaServico): GradeMesAMes {
  const colunas = colunasDaGrade(d)
  const doServico = (sv: ServicoMes, campo: keyof ValoresMes): Serie => {
    const sr = novaSerie()
    sr.total = sv[campo]
    for (const [mes, v] of sv.meses) somarMes(sr, mes, v[campo])
    return sr
  }
  const naMedida = (venda: Serie, custo: Serie): Record<string, number> => {
    const vv = valoresDaSerie(venda, colunas)
    const vc = valoresDaSerie(custo, colunas)
    if (medida === 'faturamento') return vv
    if (medida === 'custo') return vc
    const out: Record<string, number> = {}
    for (const c of colunas) {
      const v = vv[c.chave] ?? 0
      const k = vc[c.chave] ?? 0
      out[c.chave] = limpar(v - k - valorDasTaxas(v, k, d.aliquotas))
    }
    return out
  }
  const somar = (alvo: Serie, sr: Serie): void => {
    alvo.total += sr.total
    for (const [mes, v] of sr.meses) somarMes(alvo, mes, v)
  }

  const linhas: LinhaGrade[] = []
  const totVenda = novaSerie()
  const totCusto = novaSerie()
  for (const sv of d.servicos) {
    if (!temValores(sv)) continue
    const venda = doServico(sv, 'venda')
    const custo = doServico(sv, 'custo')
    somar(totVenda, venda)
    somar(totCusto, custo)
    linhas.push({
      chave: `srv:${sv.id}`,
      rotulo: [sv.codigo, sv.descricao].filter(Boolean).join(' '),
      tipo: 'valor',
      valores: naMedida(venda, custo)
    })
  }
  const resto = limpar(vendaDaObra(d) - totVenda.total)
  if (resto !== 0) {
    const venda = novaSerie()
    venda.total = resto
    totVenda.total += resto
    if (medida !== 'custo')
      linhas.push({
        chave: 'sem_servico',
        rotulo: 'Venda sem serviço',
        tipo: 'valor',
        valores: naMedida(venda, novaSerie())
      })
  }
  linhas.push({
    chave: 'total',
    rotulo: 'Total',
    tipo: 'destaque',
    valores: naMedida(totVenda, totCusto)
  })
  if (medida === 'resultado') {
    const vv = valoresDaSerie(totVenda, colunas)
    const res = linhas[linhas.length - 1].valores
    const margem: Record<string, number | null> = {}
    for (const c of colunas) {
      const v = vv[c.chave] ?? 0
      margem[c.chave] = Math.abs(v) >= TOLERANCIA ? (res[c.chave] ?? 0) / v : null
    }
    linhas.push({ chave: 'margem', rotulo: 'Resultado (%)', tipo: 'pct', valores: margem })
  }
  return { colunas, linhas }
}

/** Resumo de um ano (ou do orçamento inteiro) para cartões e para o assistente. */
export function resumoDoRecorte(d: MesAMesDados, recorte: Recorte): ResultadoValores {
  return porItem(d, recorte).total
}
