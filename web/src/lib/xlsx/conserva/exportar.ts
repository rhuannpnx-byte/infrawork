/**
 * Planilha de produção do contrato ("Produção diária <obra> contrato <número>.xlsx"): uma aba por frente, com as
 * colunas, a linha de totais, as fórmulas (com o valor calculado gravado), os formatos, as larguras, o cabeçalho em
 * negrito e o congelamento de cada layout (`layouts.ts`).
 *
 * Um lançamento por lado vira uma linha só quando data, executor, serviço, local, km e observação coincidem (a
 * roçada manual com três lados é uma linha). A ordem do km digitado (crescente ou decrescente) vem das estacas
 * guardadas no lançamento; o banco guarda a faixa em ordem crescente.
 *
 * Serviço por contagem numa aba de extensão (poda, sepultamento de animais numa aba de limpeza de drenagem): a
 * quantidade vai digitada (sem fórmula) na coluna de produção da linha, e a importação a lê de volta; o total da
 * aba continua em km (a soma das extensões, sem as contagens).
 *
 * `linhasDaAba` é a mesma montagem para a grade da tela. Sem React nem Supabase (o MCP usa).
 */
import ExcelJS from 'exceljs'
import type { ModoMedicao } from '@/lib/medida/calculo'
import {
  LAYOUTS,
  brDoLocal,
  colunasDoLayout,
  kmDaPosicao,
  kmDoTexto,
  sentidoDosLados,
  type ColunaLayout,
  type FrenteLayout,
  type Lado,
  type LocalPlanilha,
  type NumeracaoLocal
} from './layouts'
import { nomeDoSistema } from '@/lib/marca/local'
import {
  ESTILO_DA_ABA,
  estilizarCabecalho,
  estilizarDado,
  estilizarTotalDoDia,
  estilizarTotalSolto
} from './estilo'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Um lançamento da produção como a planilha precisa (a view `vw_acompanhamento_producao_enriquecida`). */
export interface LancamentoPlanilha {
  id: string
  /** AAAA-MM-DD */
  data: string
  frente_id: string | null
  item_orcamentario_id: string | null
  /** o nome do serviço na frente (rótulo) ou a descrição */
  servico: string
  qtd: number
  trecho_id: string | null
  posicao_inicio_m: number | null
  posicao_fim_m: number | null
  estaca_inicial?: string | null
  estaca_final?: string | null
  lado: Lado | null
  faixa?: string | null
  comprimento_m?: number | null
  largura_m?: number | null
  espessura_m?: number | null
  chuva?: boolean | null
  obs?: string | null
  /** nome da equipe */
  equipe?: string | null
  /** apelido do equipamento ("TP 03") */
  equipamento?: string | null
  /** toneladas do material do lançamento (o "Toneladas real" da correção de patologias) */
  toneladas_reais?: number | null
  /** fator do serviço (toneladas = volume × fator na correção de patologias) */
  medida_fator?: number | null
  /** forma de medir do serviço: o de contagem numa aba de extensão leva a quantidade na coluna de produção */
  modo_medicao?: ModoMedicao | null
}

export interface LocalExport extends LocalPlanilha, NumeracaoLocal {}

export interface FrenteExport {
  id: string
  nome: string
  layout: FrenteLayout
  ordem?: number | null
}

/** Uma linha da aba: um lançamento ou os lados reagrupados. */
export interface LinhaAba {
  data: string
  executor: string
  servico: string
  local: LocalExport | null
  br: number | string | null
  kmIni: number | null
  kmFim: number | null
  lados: Lado[]
  porLado: Partial<Record<Lado, LancamentoPlanilha>>
  lancamentos: LancamentoPlanilha[]
  obs: string
  /** soma das toneladas reais do dia na frente: só na primeira linha do dia */
  toneladasDia: number | null
}

const arred = (v: number, casas: number): number => {
  const f = 10 ** casas
  return Math.round(v * f) / f
}

/** O km inicial e o final como foram digitados (as estacas guardadas), ou os da faixa. */
function kmsDoLancamento(
  l: LancamentoPlanilha,
  local: LocalExport | null
): { ini: number | null; fim: number | null } {
  if (!local || l.posicao_inicio_m == null) return { ini: null, fim: null }
  const a = kmDaPosicao(Number(l.posicao_inicio_m), local)
  const b = l.posicao_fim_m == null ? a : kmDaPosicao(Number(l.posicao_fim_m), local)
  const ei = kmDoTexto(l.estaca_inicial)
  const ef = kmDoTexto(l.estaca_final)
  const perto = (x: number | null, y: number): boolean => x != null && Math.abs(x - y) < 0.0005
  // as estacas digitadas dizem a ordem: final menor que a inicial = digitado no sentido decrescente
  if (perto(ei, b) && perto(ef, a) && Math.abs(a - b) > 0.0005) return { ini: b, fim: a }
  return { ini: a, fim: b }
}

function obsDoLancamento(l: LancamentoPlanilha): string {
  const o = (l.obs ?? '').trim()
  if (l.chuva && !/chuva/i.test(o)) return o ? `${o} · CHUVA` : 'CHUVA'
  return o
}

const ORDEM_LADO: Record<Lado, number> = { LD: 0, CC: 1, LE: 2 }

/** Serviço por contagem numa aba de extensão: a quantidade vai na coluna de produção da linha. */
const contadoNaExtensao = (layout: FrenteLayout, l: LancamentoPlanilha): boolean =>
  layout === 'extensao' && l.modo_medicao === 'contagem'

/** A quantidade da linha de serviço por contagem numa aba de extensão (a mesma em cada lado); null nas demais. */
export function quantidadeContada(li: LinhaAba, layout: FrenteLayout): number | null {
  const um = li.lancamentos[0]
  return um && contadoNaExtensao(layout, um) ? Number(um.qtd) : null
}

/** A extensão da linha em km (o que a coluna de produção da aba de extensão soma). */
const extensaoKm = (li: LinhaAba): number | null =>
  li.kmIni != null && li.kmFim != null ? arred(Math.abs(li.kmFim - li.kmIni), 6) : null

/** As linhas da aba de uma frente, na ordem (data, local, km). */
export function linhasDaAba(
  frente: FrenteExport,
  lancamentos: readonly LancamentoPlanilha[],
  locais: readonly LocalExport[]
): LinhaAba[] {
  const localDe = new Map(locais.map((l) => [l.id, l]))
  const spec = LAYOUTS[frente.layout]
  const linhas: LinhaAba[] = []
  const porChave = new Map<string, LinhaAba>()
  const ordenados = [...lancamentos].sort((a, b) => {
    if (a.data !== b.data) return a.data < b.data ? -1 : 1
    const la = localDe.get(a.trecho_id ?? '')
    const lb = localDe.get(b.trecho_id ?? '')
    const oa = (la?.ordem ?? 0) - (lb?.ordem ?? 0)
    if (oa) return oa
    if ((la?.nome ?? '') !== (lb?.nome ?? '')) return (la?.nome ?? '') < (lb?.nome ?? '') ? -1 : 1
    const pa = Number(a.posicao_inicio_m ?? 0) - Number(b.posicao_inicio_m ?? 0)
    if (pa) return pa
    return (
      (ORDEM_LADO[a.lado ?? 'LD'] ?? 0) - (ORDEM_LADO[b.lado ?? 'LD'] ?? 0) ||
      (a.id < b.id ? -1 : 1)
    )
  })
  for (const l of ordenados) {
    const local = localDe.get(l.trecho_id ?? '') ?? null
    const { ini, fim } = kmsDoLancamento(l, local)
    const executor = (l.equipamento ?? l.equipe ?? '').trim()
    const obs = obsDoLancamento(l)
    // a linha de contagem leva uma quantidade só: lados com quantidades diferentes ficam em linhas separadas
    const qtd = contadoNaExtensao(frente.layout, l) ? Number(l.qtd) : ''
    const chave = [
      l.data,
      executor,
      l.servico,
      l.trecho_id ?? '',
      ini ?? '',
      fim ?? '',
      obs,
      qtd
    ].join('|')
    const existente = spec.reagrupa ? porChave.get(chave) : undefined
    if (existente && l.lado && !existente.porLado[l.lado]) {
      existente.lados.push(l.lado)
      existente.lados.sort((a, b) => ORDEM_LADO[a] - ORDEM_LADO[b])
      existente.porLado[l.lado] = l
      existente.lancamentos.push(l)
      continue
    }
    const linha: LinhaAba = {
      data: l.data,
      executor,
      servico: l.servico,
      local,
      br: local ? brDoLocal(local.nome) : null,
      kmIni: ini,
      kmFim: fim,
      lados: l.lado ? [l.lado] : [],
      porLado: l.lado ? { [l.lado]: l } : {},
      lancamentos: [l],
      obs,
      toneladasDia: null
    }
    linhas.push(linha)
    if (spec.reagrupa) porChave.set(chave, linha)
  }
  // toneladas reais: a soma do dia na primeira linha do dia
  if (frente.layout === 'dimensoes') {
    const porDia = new Map<string, number>()
    for (const l of lancamentos)
      if (l.toneladas_reais)
        porDia.set(l.data, (porDia.get(l.data) ?? 0) + Number(l.toneladas_reais))
    const visto = new Set<string>()
    for (const linha of linhas) {
      if (visto.has(linha.data)) continue
      visto.add(linha.data)
      const t = porDia.get(linha.data)
      linha.toneladasDia = t ? arred(t, 4) : null
    }
  }
  return linhas
}

// ── Valores e fórmulas de cada célula ──────────────────────────────────────────────────────────────────────

export interface ContextoAba {
  layout: FrenteLayout
  colunas: ColunaLayout[]
  /** largura do lado na linha 2 (area_lado): a mais usada nos lançamentos de cada lado */
  larguraLinha2: Partial<Record<Lado, number>>
}

/** A largura do lado na linha 2 da aba de roçada mecanizada: a mais usada (4 m sem lançamento). */
export function largurasDaLinha2(linhas: readonly LinhaAba[]): Partial<Record<Lado, number>> {
  const out: Partial<Record<Lado, number>> = {}
  for (const lado of ['LD', 'LE'] as Lado[]) {
    const conta = new Map<number, number>()
    for (const li of linhas) {
      const w = li.porLado[lado]?.largura_m
      if (w != null) conta.set(Number(w), (conta.get(Number(w)) ?? 0) + 1)
    }
    let melhor = 4
    let n = 0
    for (const [w, c] of conta) if (c > n || (c === n && w < melhor)) [melhor, n] = [w, c]
    out[lado] = melhor
  }
  return out
}

const metragemDe = (li: LinhaAba): number | null =>
  li.kmIni != null && li.kmFim != null ? arred(Math.abs(li.kmFim - li.kmIni) * 1000, 3) : null

/** O valor de cada coluna da linha (o mesmo que a fórmula calcula). */
export function valorDaColuna(
  li: LinhaAba,
  c: ColunaLayout,
  ctx: ContextoAba
): string | number | null {
  const um = li.lancamentos[0]!
  const metragem = metragemDe(li)
  switch (c.campo) {
    case 'data':
      return li.data
    case 'executor':
    case 'equipe':
      return li.executor || null
    case 'servico':
      return li.servico
    case 'br':
      return li.br
    case 'km_ini':
      return li.kmIni
    case 'km_fim':
      if (ctx.layout === 'dimensoes')
        return li.kmIni != null ? arred(li.kmIni + Number(um.comprimento_m ?? 0) / 1000, 6) : null
      return li.kmFim
    case 'km':
      return li.kmIni
    case 'metragem':
      return metragem
    case 'largura':
      if (ctx.layout === 'dimensoes') return um.largura_m ?? null
      // roçada mecanizada: a coluna Largura é a do canteiro (os lados usam a da linha 2)
      return li.porLado.CC?.largura_m ?? null
    case 'largura_lado':
      return c.lado ? (li.porLado[c.lado]?.largura_m ?? null) : null
    case 'sentido':
      return li.lados.length ? sentidoDosLados(li.lados, li.local?.lado_rotulos) : null
    case 'area_lado': {
      const l = c.lado ? li.porLado[c.lado] : undefined
      if (!l || metragem == null) return ctx.layout === 'area_tres_lados' ? 0 : null
      return arred((metragem * Number(l.largura_m ?? 0)) / 10000, 6)
    }
    case 'extensao_lado': {
      const l = c.lado ? li.porLado[c.lado] : undefined
      const nomeAqui = c.lado ? li.local?.lado_rotulos?.[c.lado] : undefined
      return l &&
        metragem != null &&
        (!c.nomeLado || !nomeAqui || nomeAqui.toLowerCase() === c.nomeLado.toLowerCase())
        ? metragem
        : 0
    }
    case 'total': {
      if (ctx.layout === 'extensao_lados') return metragem ?? 0
      let s = 0
      for (const lado of li.lados) {
        const l = li.porLado[lado]
        if (l && metragem != null) s += (metragem * Number(l.largura_m ?? 0)) / 10000
      }
      return arred(s, 6)
    }
    case 'obs':
      return li.obs || null
    case 'comprimento':
      return um.comprimento_m ?? null
    case 'espessura':
      return um.espessura_m ?? null
    case 'faixa':
      return um.faixa ?? null
    case 'volume':
      return arred(
        Number(um.comprimento_m ?? 0) * Number(um.largura_m ?? 0) * Number(um.espessura_m ?? 0),
        6
      )
    case 'toneladas':
      return arred(
        Number(um.comprimento_m ?? 0) *
          Number(um.largura_m ?? 0) *
          Number(um.espessura_m ?? 0) *
          Number(um.medida_fator ?? 2.4),
        6
      )
    case 'toneladas_real':
      return li.toneladasDia
    case 'ponto':
    case 'qtd':
      return Number(um.qtd)
    case 'producao':
      return um.comprimento_m ?? null
    case 'producao_km':
      return quantidadeContada(li, ctx.layout) ?? extensaoKm(li)
  }
}

// ── Planilha ───────────────────────────────────────────────────────────────────────────────────────────────

export interface EntradaPlanilhaConserva {
  /** código da obra (vai no nome do arquivo) */
  obraCodigo: string
  contrato: { numero: string; nome?: string | null }
  /** as frentes do contrato, na ordem das abas */
  frentes: FrenteExport[]
  lancamentos: LancamentoPlanilha[]
  locais: LocalExport[]
}

/** "Produção diária <obra> contrato <número>.xlsx", sem os caracteres que o sistema de arquivos recusa. */
export function nomeArquivoConserva(obraCodigo: string, contratoNumero: string): string {
  return `Produção diária ${obraCodigo} contrato ${contratoNumero}.xlsx`.replace(
    /[\\/:*?"<>|]+/g,
    '-'
  )
}

/** Nome da aba: o da frente, até 31 caracteres e sem os que o Excel recusa; sem repetir. */
export function nomeDaAba(nome: string, usados: Set<string>): string {
  const base =
    nome
      .replace(/[[\]:*?/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Frente'
  let n = base
  let i = 2
  while (usados.has(n.toLowerCase())) {
    const suf = ` (${i++})`
    n = base.slice(0, 31 - suf.length) + suf
  }
  usados.add(n.toLowerCase())
  return n
}

const letra = (n: number): string => {
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const dataExcel = (iso: string): Date => {
  const [a, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(a!, m! - 1, d!))
}

const numero = (v: number): number => arred(v, 6)

/** Escreve a aba de uma frente. Devolve as linhas escritas (a conferência e os testes usam). */
export function escreverAba(
  wb: ExcelJS.Workbook,
  nomeAba: string,
  frente: FrenteExport,
  lancamentos: readonly LancamentoPlanilha[],
  locais: readonly LocalExport[]
): LinhaAba[] {
  const spec = LAYOUTS[frente.layout]
  const linhas = linhasDaAba(frente, lancamentos, locais)
  const usadosNaAba = locais.filter((l) => lancamentos.some((x) => x.trecho_id === l.id))
  const colunas = colunasDoLayout(frente.layout, usadosNaAba.length ? usadosNaAba : locais)
  const ctx: ContextoAba = {
    layout: frente.layout,
    colunas,
    larguraLinha2: largurasDaLinha2(linhas)
  }
  const ws = wb.addWorksheet(nomeAba)
  const c0 = spec.colunaInicial
  const colDe = new Map<ColunaLayout, number>()
  colunas.forEach((c, i) => colDe.set(c, c0 + i))
  const ref = (c: ColunaLayout | undefined, r: number): string =>
    c ? `${letra(colDe.get(c)!)}${r}` : '0'
  const achar = (campo: ColunaLayout['campo'], lado?: Lado): ColunaLayout | undefined =>
    colunas.find((c) => c.campo === campo && (!lado || c.lado === lado))

  colunas.forEach((c, i) => {
    ws.getColumn(c0 + i).width = c.largura
  })
  const cab = ws.getRow(spec.linhaCabecalho)
  colunas.forEach((c, i) => {
    const cel = cab.getCell(c0 + i)
    cel.value = c.titulo
    cel.font = { bold: true }
    if (c.numFmt === 'mm-dd-yy') cel.numFmt = 'mm-dd-yy'
  })

  const r0 = spec.linhaDados
  const rN = r0 + Math.max(linhas.length, 1) - 1

  linhas.forEach((li, k) => {
    const r = r0 + k
    const row = ws.getRow(r)
    colunas.forEach((c) => {
      const col = colDe.get(c)!
      const cel = row.getCell(col)
      if (c.numFmt) cel.numFmt = c.numFmt
      const v = valorDaColuna(li, c, ctx)
      const f = formula(li, c, r)
      if (f) {
        cel.value = {
          formula: f,
          result: typeof v === 'number' ? numero(v) : (v ?? 0)
        } as ExcelJS.CellFormulaValue
        return
      }
      if (v == null || v === '') return
      if (c.campo === 'data' && typeof v === 'string') cel.value = dataExcel(v)
      else cel.value = typeof v === 'number' ? numero(v) : v
    })
  })

  function formula(li: LinhaAba, c: ColunaLayout, r: number): string | null {
    const kmI = ref(achar('km_ini'), r)
    const kmF = ref(achar('km_fim'), r)
    const met = ref(achar('metragem'), r)
    const desc = li.kmIni != null && li.kmFim != null && li.kmFim < li.kmIni
    switch (c.campo) {
      case 'metragem':
        return li.kmIni == null ? null : desc ? `(${kmI}-${kmF})*1000` : `(${kmF}-${kmI})*1000`
      case 'producao_km':
        // serviço por contagem: a quantidade digitada, sem fórmula
        if (quantidadeContada(li, frente.layout) != null) return null
        return li.kmIni == null ? null : desc ? `${kmI}-${kmF}` : `${kmF}-${kmI}`
      case 'km_fim':
        return frente.layout === 'dimensoes' && li.kmIni != null
          ? `${kmI}+(${ref(achar('comprimento'), r)}/1000)`
          : null
      case 'area_lado': {
        if (!c.lado) return null
        if (frente.layout === 'area_tres_lados')
          return `(${met}*${ref(achar('largura_lado', c.lado), r)})/10000`
        const l = li.porLado[c.lado]
        if (!l) return null
        if (c.lado === 'CC') return `(${met}*${ref(achar('largura'), r)})/10000`
        const w = Number(l.largura_m ?? 0)
        const linha2 = ctx.larguraLinha2[c.lado]
        if (linha2 != null && Math.abs(w - linha2) < 1e-9) {
          const colLado = letra(colDe.get(c)!)
          return `(${met}*${colLado}$${spec.linhaTotais})/10000`
        }
        return `(${met}*${String(w)})/10000`
      }
      case 'extensao_lado':
        return c.nomeLado
          ? `IF(${ref(achar('sentido'), r)}="${c.nomeLado.toUpperCase()}",${met},0)`
          : null
      case 'total': {
        const lados = colunas.filter(
          (x) => x.campo === (frente.layout === 'extensao_lados' ? 'extensao_lado' : 'area_lado')
        )
        if (!lados.length) return null
        return `SUM(${ref(lados[0], r)}:${ref(lados[lados.length - 1], r)})`
      }
      case 'volume':
        return `${ref(achar('comprimento'), r)}*${ref(achar('largura'), r)}*${ref(achar('espessura'), r)}`
      case 'toneladas':
        return `${ref(achar('volume'), r)}*${String(Number(li.lancamentos[0]!.medida_fator ?? 2.4))}`
      default:
        return null
    }
  }

  // linha de totais (ou das larguras dos lados, na roçada mecanizada)
  if (spec.linhaTotais) {
    const rowT = ws.getRow(spec.linhaTotais)
    const soma = (c: ColunaLayout): number =>
      linhas.reduce((s, li) => s + Number(valorDaColuna(li, c, ctx) ?? 0), 0)
    const marcar = (c: ColunaLayout, valor: ExcelJS.CellValue, numFmt?: string): void => {
      const cel = rowT.getCell(colDe.get(c)!)
      cel.value = valor
      cel.font = { bold: true }
      if (numFmt) cel.numFmt = numFmt
    }
    const faixa = (c: ColunaLayout): string =>
      `${letra(colDe.get(c)!)}${r0}:${letra(colDe.get(c)!)}${rN}`
    if (frente.layout === 'area_lado') {
      for (const lado of ['LD', 'LE'] as Lado[]) {
        const c = achar('area_lado', lado)
        if (c) marcar(c, ctx.larguraLinha2[lado] ?? 4, '0.00')
      }
    } else if (frente.layout === 'area_tres_lados') {
      const c = achar('total')
      if (c)
        marcar(
          c,
          { formula: `SUM(${faixa(c)})`, result: numero(soma(c)) } as ExcelJS.CellFormulaValue,
          '#,##0.00'
        )
    } else if (frente.layout === 'extensao') {
      const c = achar('producao_km')
      const ki = achar('km_ini')
      const kf = achar('km_fim')
      // com linha de contagem a coluna de produção mistura unidades: o total soma as extensões pelos km
      const comContagem = linhas.some((li) => quantidadeContada(li, frente.layout) != null)
      const km = linhas.reduce((s, li) => s + (extensaoKm(li) ?? 0), 0)
      if (c)
        marcar(
          c,
          {
            formula:
              comContagem && ki && kf
                ? `SUMPRODUCT(ABS(${faixa(kf)}-${faixa(ki)}))`
                : `SUM(${faixa(c)})`,
            result: numero(km)
          } as ExcelJS.CellFormulaValue,
          '#,##0.000'
        )
    } else if (frente.layout === 'extensao_lados') {
      for (const c of colunas.filter((x) => x.campo === 'extensao_lado' || x.campo === 'total'))
        marcar(
          c,
          {
            formula: `SUBTOTAL(9,${faixa(c)})`,
            result: numero(soma(c))
          } as ExcelJS.CellFormulaValue,
          '#,##0'
        )
    }
  }

  // o visual da planilha do cliente (estilo.ts)
  const estilo = ESTILO_DA_ABA[frente.layout]
  for (let r = spec.linhaCabecalho; r < r0; r++)
    colunas.forEach((c) =>
      estilizarCabecalho(
        ws.getRow(r).getCell(colDe.get(c)!),
        frente.layout,
        c,
        r === spec.linhaCabecalho
      )
    )
  if (spec.linhaTotais) {
    const total =
      frente.layout === 'area_tres_lados'
        ? achar('total')
        : frente.layout === 'extensao'
          ? achar('producao_km')
          : undefined
    if (total) {
      const cel = ws.getRow(spec.linhaTotais).getCell(colDe.get(total)!)
      if (frente.layout === 'area_tres_lados') estilizarTotalDoDia(cel)
      else estilizarTotalSolto(cel)
    }
  }
  linhas.forEach((_, k) => {
    const row = ws.getRow(r0 + k)
    colunas.forEach((c) => estilizarDado(row.getCell(colDe.get(c)!), frente.layout, c))
    if (estilo.alturaDados) row.height = estilo.alturaDados
  })
  for (const [r, h] of Object.entries(estilo.alturas ?? {})) ws.getRow(Number(r)).height = h

  // congelamento, zoom e filtro, como na original
  const cN = c0 + colunas.length - 1
  const zoom = estilo.zoom ? { zoomScale: estilo.zoom } : {}
  if (spec.congelar) {
    const ate = spec.congelar.xAte
      ? colunas.find((c) => c.campo === spec.congelar!.xAte)
      : undefined
    ws.views = [
      {
        state: 'frozen',
        ySplit: spec.congelar.ySplit,
        xSplit: ate ? colDe.get(ate)! : 0,
        ...zoom
      }
    ]
  } else if (estilo.zoom) ws.views = [{ state: 'normal', ...zoom }]
  ws.autoFilter = {
    from: { row: spec.linhaCabecalho, column: c0 },
    to: { row: Math.max(rN, spec.linhaCabecalho), column: cN }
  }
  return linhas
}

export interface PlanilhaConserva {
  nomeArquivo: string
  blob: Blob
  /** as linhas escritas em cada aba (para conferir) */
  abas: { nome: string; frente_id: string; linhas: LinhaAba[] }[]
}

/** O arquivo de um contrato: uma aba por frente (as que não têm lançamento saem com o cabeçalho). */
export async function gerarPlanilhaConserva(e: EntradaPlanilhaConserva): Promise<PlanilhaConserva> {
  const wb = new ExcelJS.Workbook()
  wb.creator = nomeDoSistema()
  wb.created = new Date()
  const usados = new Set<string>()
  const abas: PlanilhaConserva['abas'] = []
  const frentes = [...e.frentes].sort(
    (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome)
  )
  for (const f of frentes) {
    const nome = nomeDaAba(f.nome, usados)
    const doFrente = e.lancamentos.filter((l) => l.frente_id === f.id)
    abas.push({ nome, frente_id: f.id, linhas: escreverAba(wb, nome, f, doFrente, e.locais) })
  }
  if (frentes.length === 0) wb.addWorksheet('Sem frentes')
  const buf = await wb.xlsx.writeBuffer()
  return {
    nomeArquivo: nomeArquivoConserva(e.obraCodigo, e.contrato.numero),
    blob: new Blob([buf], { type: XLSX_MIME }),
    abas
  }
}
