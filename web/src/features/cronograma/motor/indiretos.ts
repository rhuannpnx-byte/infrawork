/**
 * Tarefas de indireto (InfraWork; o ApeX não tem): ficam fora do motor e cobrem a janela das tarefas diretas,
 * estendida pelas folgas "antes" e "depois" em dias úteis do calendário padrão do plano. Custo e receita por
 * período (dia útil, mês ou ano, fracionados); a receita é própria por período ou a orçada do item repartida pelo
 * faturamento das diretas (a parte delas que cai na janela); taxas sobre o faturamento total da janela.
 *
 * Parcela (canteiro, mobilização/desmobilização): o percentual do valor total orçado do item (custo e receita) nos
 * primeiros ou nos últimos N dias úteis da janela das diretas (sem as folgas), repartido por igual no tempo.
 *
 * Mês a mês (indireto analítico: composição de insumos com a quantidade de cada mês da obra, no orçamento):
 *   - Mês 1 = mês do calendário da data de início do plano (`mes-da-obra.ts`, a única âncora); o mês k vai do dia 1
 *     (ou do início do plano, no Mês 1) ao dia 1 do mês seguinte.
 *   - custo do mês = round(Σ quantidade × preço, 2), a regra do banco (`fn_indireto_recalc`, em TS
 *     `lib/indireto/grade.ts`): o total da tarefa é o `valor_total` do item ao centavo. Insumo sem preço conta zero.
 *   - a barra vai do primeiro ao último mês com quantidade; períodos = meses da barra. Calcula mesmo sem tarefa
 *     direta (a grade já diz quando é cada custo).
 *   - receita "mesma lógica do custo": a venda orçada do item repartida pelo custo de cada mês; "no ritmo dos
 *     serviços": o total como no contínuo (a fração do faturamento das diretas dentro da barra), repartido pelo
 *     faturamento das diretas de cada mês. Taxas como no contínuo, sobre (faturamento das diretas na barra + receita).
 *   - semanas: o custo e a receita de cada mês repartidos pelos dias do mês com peso = tempo de trabalho do calendário
 *     padrão do plano em cada dia (`AS2WS`); mês sem expediente cai para dias corridos. Os centavos são arredondados
 *     pelo acumulado (cada semana a menos de um centavo do valor exato, nenhuma negativa, e a soma fecha o mês; o
 *     resto fica na última semana).
 *   - avisos: meses com serviço direto depois do último mês com quantidade, insumo sem preço, grade vazia (sem barra,
 *     custo zero) e, na linha de base, tarefa sem a composição congelada.
 *   - obra atrasada (controle): o atraso da obra (do término planejado ao previsto) custa, por mês, o último mês
 *     com custo antes do mês do término planejado ("indireto a mais"; o mês do término é parcial e de encerramento).
 *
 * Correções em relação ao motor antigo (avaliação do cronograma): a folga "antes" era ignorada (somava dias úteis
 * negativos como zero) e a contagem de dias úteis ficava um dia curta; aqui a janela recua e avança pelo
 * `addWorkDays` do calendário do ApeX e os dias úteis vêm de `getWorkDaysBetween` sobre o intervalo [início, fim).
 */
import { getWorkDaysBetween, type Calendar } from '@apex/calendar'
import { custoPorMes } from '@/lib/indireto/grade'
import { inicioDoMesDaObra, mesDaObraDe, mesDaObraIso } from './mes-da-obra'
import { DIA, isoParaSeg, segParaData, segundaDaSemana } from './tempo'
import type { IndiretoConfig, PlanoEntrada } from './tipos'

/** Um mês da obra do indireto mês a mês. */
export interface MesIndireto {
  /** número do mês da obra (1 = mês do início do plano) */
  k: number
  /** primeiro dia do mês do calendário ("AAAA-MM-01") */
  mes: string
  custo: number
  receita: number
}

/** Custo e receita de uma semana (segunda-feira "AAAA-MM-DD") do indireto mês a mês. */
export interface SemanaIndireto {
  semana: string
  custo: number
  receita: number
}

export interface ResultadoIndireto {
  tarefa_id: string
  inicio: number
  fim: number
  dias_uteis: number
  periodos: number
  custo_total: number
  receita_total: number
  custo_taxas: number
  /** só no mês a mês: todos os meses da grade (1..N), com o custo e a receita de cada um */
  meses?: MesIndireto[]
  /** só no mês a mês: o perfil semanal gravado em planejamento_tarefa_indireto_semana */
  semanas?: SemanaIndireto[]
  /** só no mês a mês: o que merece atenção (meses de serviço sem indireto, insumo sem preço, grade vazia) */
  avisos?: string[]
}

interface DiretaDatada {
  inicio: number
  fim: number
}

/** Meses fracionados entre dois instantes (como o motor antigo: meses inteiros + fração do mês final). */
function meses(de: number, ate: number): number {
  if (ate <= de) return 0
  const a = new Date(de * 1000),
    b = new Date(ate * 1000)
  const inteiros =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth())
  const diasMesB = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate()
  const frac =
    (b.getUTCDate() - a.getUTCDate() + (b.getUTCHours() - a.getUTCHours()) / 24) / diasMesB
  return inteiros + frac
}

/** Anos fracionados (dias corridos ÷ dias do ano final), como o motor antigo. */
function anos(de: number, ate: number): number {
  if (ate <= de) return 0
  const ano = new Date(ate * 1000).getUTCFullYear()
  const dias = (Date.UTC(ano + 1, 0, 1) - Date.UTC(ano, 0, 1)) / 86400000
  return (ate - de) / DIA / dias
}

/** Períodos de uma janela na periodicidade do item: dias úteis, meses ou anos (fracionados). */
export function periodosDaJanela(
  periodicidade: 'dia' | 'mes' | 'ano',
  inicio: number,
  fim: number,
  cal: Calendar
): number {
  if (!(fim > inicio)) return 0
  return periodicidade === 'dia'
    ? Math.max(0, getWorkDaysBetween(cal, inicio, fim))
    : periodicidade === 'mes'
      ? meses(inicio, fim)
      : anos(inicio, fim)
}

export interface PrevisaoIndireto {
  tarefa_id: string
  /** término do indireto se a obra terminar no término previsto (com a folga "depois") */
  fim_previsto: number
  periodicidade: 'dia' | 'mes' | 'ano'
  /** períodos a mais em relação ao planejado */
  periodos_extra: number
  /** custo a mais: custo unitário × períodos a mais (no mês a mês, o custo do mês de referência × meses de atraso) */
  custo_extra: number
  /** mês a mês: o mês de referência, cujo custo vale para cada mês de atraso (`mesDeReferencia`) */
  mes_repetido?: number
}

const r2 = (x: number): number => Math.round(x * 100) / 100

/**
 * Mês da grade que representa um mês de operação, para o indireto a mais: o último mês com custo antes do mês do
 * término planejado das diretas (`kFim`). O mês do término costuma ser parcial e concentrar o encerramento
 * (desmobilização, rescisões), e o depois dele é o que se planejou para depois da obra. Sem mês com custo antes dele
 * (obra curta), vale o último com custo até o do término e, por fim, o último com custo da grade.
 */
export function mesDeReferencia(meses: readonly MesIndireto[], kFim: number): MesIndireto | null {
  const comCusto = meses.filter((m) => m.custo > 0)
  const ultimo = (xs: MesIndireto[]): MesIndireto | null => xs[xs.length - 1] ?? null
  return (
    ultimo(comCusto.filter((m) => m.k < kFim)) ??
    ultimo(comCusto.filter((m) => m.k <= kFim)) ??
    ultimo(comCusto)
  )
}

/**
 * Obra atrasada (modo controle): o indireto contínuo (administração: custo por período) segue correndo até o novo
 * término. Projeta, para cada um, os períodos e o custo a mais. No mês a mês, o atraso da obra (do término planejado
 * ao previsto, em meses) custa o mês de referência da grade (`mesDeReferencia`: o último mês cheio antes do mês do
 * término planejado). O pontual e o parcelado têm valor fechado: não mudam com o atraso.
 */
export function projetarIndiretos(
  e: PlanoEntrada,
  planejados: readonly ResultadoIndireto[],
  fimPlanejadoDiretas: number,
  fimPrevistoDiretas: number,
  cal: Calendar
): PrevisaoIndireto[] {
  // menos de uma hora de diferença não é atraso
  if (!(fimPrevistoDiretas > fimPlanejadoDiretas + 3600)) return []
  const porId = new Map(e.tarefas.map((t) => [t.id, t]))
  const out: PrevisaoIndireto[] = []
  for (const r of planejados) {
    const t = porId.get(r.tarefa_id)
    const cfg = t?.indireto
    if (!t || !cfg || cfg.distribuicao === 'parcela') continue
    if (cfg.distribuicao === 'analitico') {
      if (!(r.periodos > 0) || !(r.fim > r.inicio)) continue
      // O atraso é o da obra: do término planejado ao previsto das diretas, em meses como no contínuo. O fim da grade
      // não entra: ela vai até o fim do mês do calendário, mas os dias depois do término planejado já estão pagos
      // pelo que foi planejado para eles (meio mês de equipe, encerramento), não são folga para o atraso.
      const atraso = periodosDaJanela('mes', fimPlanejadoDiretas, fimPrevistoDiretas, cal)
      if (!(atraso > 0)) continue
      const ref = mesDeReferencia(
        r.meses ?? [],
        mesDaObraDe(e.plano.inicio, fimPlanejadoDiretas - 1)
      )
      out.push({
        tarefa_id: r.tarefa_id,
        // a barra do indireto se estende pelo atraso da obra
        fim_previsto: r.fim + (fimPrevistoDiretas - fimPlanejadoDiretas),
        periodicidade: 'mes',
        periodos_extra: Math.round(atraso * 1e6) / 1e6,
        custo_extra: r2((ref?.custo ?? 0) * atraso),
        mes_repetido: ref?.k ?? mesDaObraDe(e.plano.inicio, r.fim - 1)
      })
      continue
    }
    const fim =
      cfg.offset_dias_depois > 0
        ? cal.addWorkDays(fimPrevistoDiretas, cfg.offset_dias_depois, false)
        : fimPrevistoDiretas
    const extra = periodosDaJanela(cfg.custo_periodicidade, r.inicio, fim, cal) - r.periodos
    if (!(extra > 0)) continue
    const custoUnit = cfg.custo_unitario ?? Number(t.custo_unitario_item ?? 0)
    out.push({
      tarefa_id: r.tarefa_id,
      fim_previsto: fim,
      periodicidade: cfg.custo_periodicidade,
      periodos_extra: Math.round(extra * 1e6) / 1e6,
      custo_extra: Math.round(custoUnit * extra * 100) / 100
    })
  }
  return out
}

/** Valor de uma grandeza das diretas dentro de [a, b) (faturamento, custo). */
type ValorNaJanela = (inicio: number, fim: number) => number

/**
 * Taxas do indireto (o regime escolhido, a mesma conta de `lib/orcamento/taxas`): faturamento da janela × parte sobre
 * a venda + custo da janela × parte sobre o custo.
 */
function taxasDoIndireto(cfg: IndiretoConfig, venda: number, custo: number): number {
  if (!cfg.aplica_taxas) return 0
  return venda * Number(cfg.taxa_percentual ?? 0) + custo * Number(cfg.taxa_custo_percentual ?? 0)
}

export function calcularIndiretos(
  e: PlanoEntrada,
  diretas: ReadonlyMap<string, DiretaDatada & { id?: string }>,
  cal: Calendar
): ResultadoIndireto[] {
  const indiretas = e.tarefas.filter((t) => t.tipo_no === 'tarefa' && t.is_indireto && t.indireto)
  if (indiretas.length === 0) return []
  const lista = [...diretas.values()]
  const inicioGlobal = lista.length ? Math.min(...lista.map((d) => d.inicio)) : NaN
  const fimGlobal = lista.length ? Math.max(...lista.map((d) => d.fim)) : NaN
  const porId = new Map(e.tarefas.map((t) => [t.id, t]))
  const vendaDe = (id: string): number => {
    const td = porId.get(id)
    return Number(td?.quantidade ?? 0) * Number(td?.venda_unitaria ?? 0)
  }
  const custoDe = (id: string): number => {
    const td = porId.get(id)
    return Number(td?.quantidade ?? 0) * Number(td?.custo_unitario_item ?? 0)
  }
  let vendaTotal = 0
  for (const id of diretas.keys()) vendaTotal += vendaDe(id)
  /** valor das diretas dentro de [a, b), pela fração do tempo de cada uma que cai nele */
  const naJanela =
    (valorDe: (id: string) => number): ValorNaJanela =>
    (inicio, fim) => {
      let v = 0
      for (const [id, d] of diretas) {
        const a = Math.max(d.inicio, inicio),
          b = Math.min(d.fim, fim)
        const tot = d.fim - d.inicio
        const frac = tot > 0 ? Math.max(0, b - a) / tot : a <= b ? 1 : 0
        if (frac > 0) v += valorDe(id) * frac
      }
      return v
    }
  const vendaNaJanela = naJanela(vendaDe)
  const custoNaJanela = naJanela(custoDe)
  const out: ResultadoIndireto[] = []
  for (const t of indiretas) {
    const cfg = t.indireto!
    if (cfg.distribuicao === 'analitico') {
      out.push(
        analitico(
          e,
          t,
          cfg,
          cal,
          vendaNaJanela,
          custoNaJanela,
          vendaTotal,
          lista.length ? fimGlobal : null
        )
      )
      continue
    }
    // contínuo e parcela vivem na janela das diretas
    if (lista.length === 0) continue
    if (cfg.distribuicao === 'parcela') {
      out.push(parcela(t, cfg, inicioGlobal, fimGlobal, cal, vendaNaJanela, custoNaJanela))
      continue
    }
    const inicio =
      cfg.offset_dias_antes > 0
        ? cal.addWorkDays(inicioGlobal, -cfg.offset_dias_antes, true)
        : inicioGlobal
    const fim =
      cfg.offset_dias_depois > 0
        ? cal.addWorkDays(fimGlobal, cfg.offset_dias_depois, false)
        : fimGlobal
    const diasUteis = fim > inicio ? Math.max(0, getWorkDaysBetween(cal, inicio, fim)) : 0
    const periodos =
      cfg.custo_periodicidade === 'dia'
        ? diasUteis
        : periodosDaJanela(cfg.custo_periodicidade, inicio, fim, cal)
    const custoUnit = cfg.custo_unitario ?? Number(t.custo_unitario_item ?? 0)
    const custoTotal = custoUnit * periodos
    const vendaDiretas = vendaNaJanela(inicio, fim)
    let receita: number
    if (cfg.receita_modo === 'mesma_logica_custo') {
      const unit =
        cfg.receita_unitaria ??
        (Number(t.quantidade_referencia ?? 0) > 0
          ? Number(t.venda_total_item ?? 0) / Number(t.quantidade_referencia)
          : 0)
      receita = unit * periodos
    } else {
      // receita orçada × (faturamento das diretas na janela ÷ faturamento total das diretas)
      const orcada = Number(t.venda_total_item ?? 0)
      receita = vendaTotal > 0 ? (orcada * vendaDiretas) / vendaTotal : 0
    }
    if (!cfg.receita_extrapola) {
      const orcada = Number(t.venda_total_item ?? 0)
      if (orcada > 0 && receita > orcada) receita = orcada
    }
    const taxas = taxasDoIndireto(
      cfg,
      vendaDiretas + receita,
      custoNaJanela(inicio, fim) + custoTotal
    )
    out.push({
      tarefa_id: t.id,
      inicio,
      fim,
      dias_uteis: diasUteis,
      periodos: Math.round(periodos * 1e6) / 1e6,
      custo_total: Math.round(custoTotal * 100) / 100,
      receita_total: Math.round(receita * 100) / 100,
      custo_taxas: Math.round(taxas * 100) / 100
    })
  }
  return out
}

type TarefaIndireta = PlanoEntrada['tarefas'][number]

function parcela(
  t: TarefaIndireta,
  cfg: NonNullable<TarefaIndireta['indireto']>,
  inicioGlobal: number,
  fimGlobal: number,
  cal: Calendar,
  vendaNaJanela: ValorNaJanela,
  custoNaJanela: ValorNaJanela
): ResultadoIndireto {
  const pct = Math.max(0, Math.min(1, Number(cfg.parcela_percentual ?? 0)))
  const dias = Math.max(1, Math.round(Number(cfg.parcela_dias ?? 1)))
  // a parcela não sai da janela das diretas: N maior que a obra = a obra inteira
  let inicio: number, fim: number
  if (cfg.parcela_ancora === 'fim') {
    fim = fimGlobal
    inicio = Math.max(inicioGlobal, cal.addWorkDays(fimGlobal, -dias, true))
  } else {
    inicio = inicioGlobal
    fim = Math.min(fimGlobal, cal.addWorkDays(inicioGlobal, dias, false))
  }
  const diasUteis = fim > inicio ? Math.max(0, getWorkDaysBetween(cal, inicio, fim)) : 0
  const custoItem =
    Number(cfg.custo_unitario ?? t.custo_unitario_item ?? 0) * Number(t.quantidade_referencia ?? 0)
  const receita = Number(t.venda_total_item ?? 0) * pct
  const vendaDiretas = vendaNaJanela(inicio, fim)
  const taxas = taxasDoIndireto(
    cfg,
    vendaDiretas + receita,
    custoNaJanela(inicio, fim) + custoItem * pct
  )
  return {
    tarefa_id: t.id,
    inicio,
    fim,
    dias_uteis: diasUteis,
    periodos: Math.round(diasUteis * 1e6) / 1e6,
    custo_total: Math.round(custoItem * pct * 100) / 100,
    receita_total: Math.round(receita * 100) / 100,
    custo_taxas: Math.round(taxas * 100) / 100
  }
}

/**
 * Reparte `total` centavos (inteiro) na proporção dos pesos, arredondando o acumulado: a soma fecha o total, cada parte
 * fica a menos de um centavo do valor exato e nenhuma é negativa. Sem peso, tudo vai para a última posição.
 */
export function repartirCentavos(total: number, pesos: readonly number[]): number[] {
  const out = pesos.map(() => 0)
  if (out.length === 0 || total === 0) return out
  const soma = pesos.reduce((a, p) => a + Math.max(0, p), 0)
  if (!(soma > 0)) {
    out[out.length - 1] = total
    return out
  }
  let acum = 0
  let antes = 0
  pesos.forEach((p, i) => {
    acum += Math.max(0, p)
    const ate = i === pesos.length - 1 ? total : Math.round((total * acum) / soma)
    out[i] = ate - antes
    antes = ate
  })
  return out
}

const centavos = (x: number): number => Math.round(x * 100)

function analitico(
  e: PlanoEntrada,
  t: TarefaIndireta,
  cfg: IndiretoConfig,
  cal: Calendar,
  vendaNaJanela: ValorNaJanela,
  custoNaJanela: ValorNaJanela,
  vendaTotal: number,
  fimDiretas: number | null
): ResultadoIndireto {
  const avisos: string[] = []
  const g = cfg.analitico
  const inicioPlano = e.plano.inicio
  const ancora = isoParaSeg(inicioPlano)
  const n = g ? Math.max(0, Math.floor(g.meses)) : 0
  if (!g)
    avisos.push(
      e.plano.is_baseline
        ? 'A linha de base não guardou a composição mês a mês deste indireto: custo zero.'
        : 'O item não tem composição mês a mês no orçamento: custo zero.'
    )
  const insumos = g?.insumos ?? []
  // custo de cada mês pela regra do banco (centavos por mês)
  const custoMes = custoPorMes({
    meses: n,
    insumos: insumos.map((x, i) => ({
      insumo_id: String(i),
      recurso_id: x.recurso_id,
      codigo: x.codigo,
      nome: x.nome,
      grupo: x.grupo,
      unidade: x.unidade,
      preco: x.preco,
      ordem: i,
      observacao: null,
      qtd: Object.fromEntries(
        x.qtd.flatMap((q, j): [string, number][] =>
          Number(q) > 0 ? [[String(j + 1), Number(q)]] : []
        )
      )
    }))
  }).map(centavos)
  const temQtd = (j: number): boolean => insumos.some((x) => Number(x.qtd[j] ?? 0) > 0)
  let a = -1,
    u = -1
  for (let j = 0; j < n; j++)
    if (temQtd(j)) {
      if (a < 0) a = j
      u = j
    }
  const semPreco = insumos.filter((x) => x.preco === null && x.qtd.some((q) => Number(q) > 0))
  if (semPreco.length)
    avisos.push(
      `${semPreco.length === 1 ? 'Insumo' : `${semPreco.length} insumos`} sem preço no cadastro de recursos (conta zero): ${semPreco
        .map((x) => (x.codigo ? `${x.codigo} ${x.nome}` : x.nome))
        .join(', ')}.`
    )
  const ini = (k: number): number => Math.max(inicioDoMesDaObra(inicioPlano, k), ancora)
  const fimMes = (k: number): number => inicioDoMesDaObra(inicioPlano, k + 1)
  const receitaMes = custoMes.map(() => 0)
  const mesesOut = (): MesIndireto[] =>
    custoMes.map((c, j) => ({
      k: j + 1,
      mes: mesDaObraIso(inicioPlano, j + 1),
      custo: c / 100,
      receita: receitaMes[j]! / 100
    }))

  if (a < 0) {
    if (g) avisos.push('A composição mês a mês está vazia: sem barra e custo zero.')
    return {
      tarefa_id: t.id,
      inicio: ancora,
      fim: ancora,
      dias_uteis: 0,
      periodos: 0,
      custo_total: 0,
      receita_total: 0,
      custo_taxas: 0,
      meses: mesesOut(),
      semanas: [],
      avisos
    }
  }

  const inicio = ini(a + 1)
  const fim = fimMes(u + 1)
  const custoTotal = custoMes.reduce((s, c) => s + c, 0)
  const vendaDiretas = vendaNaJanela(inicio, fim)
  const venda = Number(t.venda_total_item ?? 0)
  // receita de cada mês (centavos), só nos meses da barra
  const naBarra = (j: number): boolean => j >= a && j <= u
  if (cfg.receita_modo === 'percentual_dos_servicos') {
    const total = vendaTotal > 0 ? centavos((venda * vendaDiretas) / vendaTotal) : 0
    const pesos = custoMes.map((_, j) =>
      naBarra(j) ? vendaNaJanela(ini(j + 1), fimMes(j + 1)) : 0
    )
    repartirCentavos(total, pesos).forEach((c, j) => (receitaMes[j] = c))
  } else if (custoTotal > 0) {
    repartirCentavos(centavos(venda), custoMes).forEach((c, j) => (receitaMes[j] = c))
  }
  const receitaTotal = receitaMes.reduce((s, c) => s + c, 0) / 100
  const taxas = taxasDoIndireto(
    cfg,
    vendaDiretas + receitaTotal,
    custoNaJanela(inicio, fim) + custoTotal / 100
  )

  // semanas: cada mês repartido pelos dias com o tempo de trabalho do calendário padrão
  const porSemana = new Map<string, { custo: number; receita: number }>()
  for (let j = a; j <= u; j++) {
    if (custoMes[j] === 0 && receitaMes[j] === 0) continue
    const de = ini(j + 1),
      ate = fimMes(j + 1)
    const dias: { semana: string; peso: number }[] = []
    for (let d = de; d < ate; d += DIA) {
      const fimDia = Math.min(d + DIA, ate)
      dias.push({
        semana: segParaData(segundaDaSemana(d)),
        peso: Math.max(0, cal.AS2WS(fimDia) - cal.AS2WS(d))
      })
    }
    // mês sem expediente: dias corridos
    if (!dias.some((x) => x.peso > 0)) for (const x of dias) x.peso = 1
    const semanas: string[] = []
    const pesos: number[] = []
    for (const x of dias) {
      if (semanas[semanas.length - 1] !== x.semana) {
        semanas.push(x.semana)
        pesos.push(0)
      }
      pesos[pesos.length - 1] += x.peso
    }
    const c = repartirCentavos(custoMes[j]!, pesos)
    const r = repartirCentavos(receitaMes[j]!, pesos)
    semanas.forEach((s, i) => {
      const cur = porSemana.get(s) ?? { custo: 0, receita: 0 }
      cur.custo += c[i]!
      cur.receita += r[i]!
      porSemana.set(s, cur)
    })
  }

  if (fimDiretas !== null) {
    const kFim = mesDaObraDe(inicioPlano, fimDiretas - 1)
    const falta = kFim - (u + 1)
    if (falta > 0)
      avisos.push(
        `${falta === 1 ? '1 mês' : `${falta} meses`} de serviço sem indireto planejado: a composição termina no Mês ${u + 1} e os serviços diretos vão até o Mês ${kFim}.`
      )
  }

  return {
    tarefa_id: t.id,
    inicio,
    fim,
    dias_uteis: fim > inicio ? Math.max(0, getWorkDaysBetween(cal, inicio, fim)) : 0,
    periodos: u - a + 1,
    custo_total: custoTotal / 100,
    receita_total: receitaTotal,
    custo_taxas: r2(taxas),
    meses: mesesOut(),
    semanas: [...porSemana]
      .filter(([, x]) => x.custo !== 0 || x.receita !== 0)
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
      .map(([semana, x]) => ({ semana, custo: x.custo / 100, receita: x.receita / 100 })),
    avisos
  }
}
