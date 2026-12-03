/**
 * Lê o boletim de medição (BMS) de um contrato medido por disponibilidade, no desenho das planilhas do cliente:
 *
 * - "Planilha": cabeçalho (contrato, vigência, período, nº do BMS) e os grupos e itens do contrato com unidade,
 *   quantidade contratada, preço, acumulado anterior e quantidade do período. A quantidade do período aponta a
 *   linha da memória (`Memoria!AJ9*Memoria!C9` ou `Memoria!AJ10`), e é por ela que cada item acha a sua presença;
 * - "Memoria": a presença dia a dia de cada item. Célula `=q*w` é q presentes com peso w (sábado 1,5, domingo e
 *   feriado 2); número solto é a quantidade com peso 1. A quantidade do mês é a soma ponderada ÷ dias úteis; o
 *   item pago por quantidade (km, un) soma os dias sem peso;
 * - "Memoria Equipes EXTRAS" / "Memoria extras": as equipes fora do contrato, em blocos com o mesmo desenho;
 * - "MATERIAIS": os materiais fornecidos (custo × (1 + BDI));
 * - "RATEIO PROJETOS", "RATEIO MUNICIPIOS" / "DIV MUNICIPIOS" e o bloco "Rateio de centro de custos" da Planilha.
 *
 * O resultado vai para `contrato_bm_importar` (pelo `payloadImportacao`) e traz os totais do arquivo para conferir
 * com o cálculo do sistema. Roda no navegador e no MCP.
 */
import type ExcelJS from 'exceljs'
import { abrirPlanilhaConserva } from '../conserva/abrir'

export type ModoItemBm = 'disponibilidade' | 'quantidade'

export interface BmPresenca {
  /** AAAA-MM-DD */
  dia: string
  quantidade: number
  /** o peso escrito na célula (`=q*w`); 1 no número solto; null no item por quantidade */
  peso: number | null
}

export interface BmItem {
  /** número do item no contrato ("1.1"); null nos extras */
  codigo: string | null
  descricao: string
  unidade: string
  /** null nos extras */
  quantidade_contratada: number | null
  preco_unitario: number
  /** quantidade mobilizada (coluna C da memória) */
  mobilizada: number | null
  modo: ModoItemBm
  /** acumulado dos boletins anteriores (quantidade); null nos extras */
  acumulado_anterior: number | null
  /** a quantidade do período escrita no boletim, para conferir com a presença */
  periodo_boletim: number | null
  presenca: BmPresenca[]
  /** calculado da presença: soma ponderada ÷ dias úteis (ou a soma, por quantidade) */
  periodo: number
}

export interface BmGrupo {
  /** número do grupo no contrato ("1"); null nos extras */
  codigo: string | null
  nome: string
  extra: boolean
  /** projeto (apropriação) da aba RATEIO PROJETOS */
  apropriacao: string | null
  itens: BmItem[]
}

export interface BmMaterial {
  data: string | null
  descricao: string
  unidade: string | null
  quantidade: number
  custo_unitario: number
  documento: string | null
  fornecedor: string | null
}

export interface BmRateioLinha {
  municipio: string
  rodovia: string | null
  centro_custo: string | null
  percentual: number | null
  km_inicial?: number | null
  km_final?: number | null
}

export interface BoletimBm {
  contrato: {
    /** "010/2026" */
    numero: string | null
    objeto: string | null
    vigencia_inicio: string | null
    vigencia_fim: string | null
    centro_custo: string | null
    bdi_materiais: number | null
  }
  periodo: {
    inicio: string
    fim: string
    /** "07/2026" → 7 */
    numero: number | null
    dias_uteis: number | null
    emissao: string | null
  }
  grupos: BmGrupo[]
  materiais: BmMaterial[]
  /** a regra fixa do contrato: percentuais por município e centro de custo, ou trechos de km (por produção) */
  rateio: { modo: 'percentual' | 'producao'; linhas: BmRateioLinha[] } | null
  /** o rateio escrito neste boletim (bloco "Rateio de centro de custos" da Planilha), quando há percentuais */
  rateio_medicao: BmRateioLinha[]
  /** calculados da leitura (preço × quantidade, sem arredondar por item) */
  totais: {
    contratado: number
    anterior: number
    periodo: number
    acumulado: number
    extras_equipes: number
    materiais_custo: number
    materiais_total: number
    /** extras + materiais com BDI */
    extra: number
  }
  /** os mesmos totais como o arquivo mostra (null quando não achou a célula) */
  totais_boletim: {
    contratado: number | null
    periodo: number | null
    acumulado: number | null
    extras_equipes: number | null
    materiais_total: number | null
  }
  avisos: string[]
}

// ── células ─────────────────────────────────────────────────────────────────────────────────────────────────────

const EXCEL_EPOCH = Date.UTC(1899, 11, 30)

function bruto(cell: ExcelJS.Cell): unknown {
  const v = cell.value as unknown
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>
    if ('result' in o || 'formula' in o || 'sharedFormula' in o) return o.result ?? null
    if ('richText' in o && Array.isArray(o.richText)) {
      return (o.richText as { text: string }[]).map((t) => t.text).join('')
    }
    if ('text' in o) return o.text
    if ('error' in o) return null
  }
  return v ?? null
}

/** a fórmula da célula (a compartilhada vem traduzida para a célula pelo ExcelJS) */
function formula(cell: ExcelJS.Cell): string | null {
  try {
    const f = (cell as unknown as { formula?: unknown }).formula
    return typeof f === 'string' && f ? f : null
  } catch {
    return null
  }
}

function texto(cell: ExcelJS.Cell): string {
  const v = bruto(cell)
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).replace(/\s+/g, ' ').trim()
}

/** número da célula; a data volta ao número de série (os dias úteis vêm formatados como data) */
function numero(cell: ExcelJS.Cell): number | null {
  const v = bruto(cell)
  // o ExcelJS não guarda o resultado 0 de uma fórmula: fórmula sem resultado é 0
  if (v == null && formula(cell)) return 0
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (v instanceof Date) return Math.round((v.getTime() - EXCEL_EPOCH) / 86400000)
  if (typeof v === 'string') {
    const s = v.trim()
    if (!s) return null
    const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function data(cell: ExcelJS.Cell): string | null {
  const v = bruto(cell)
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'string') return dataBr(v)
  return null
}

function dataBr(s: string): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
  if (!m) return null
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

const norm = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

function colunaParaNumero(c: string): number {
  let n = 0
  for (const ch of c.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

/** as referências a outra aba numa fórmula: Memoria!AJ9, 'Memoria Equipes EXTRAS'!AG2 */
function referencias(f: string): { aba: string; col: number; linha: number }[] {
  const out: { aba: string; col: number; linha: number }[] = []
  const re = /(?:'((?:[^']|'')+)'|([A-Za-zÀ-ú_][\wÀ-ú.]*))!\$?([A-Z]{1,3})\$?(\d+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(f))) {
    out.push({
      aba: (m[1] ?? m[2]).replace(/''/g, "'"),
      col: colunaParaNumero(m[3]),
      linha: Number(m[4])
    })
  }
  return out
}

function acharAba(
  wb: ExcelJS.Workbook,
  teste: (nome: string) => boolean
): ExcelJS.Worksheet | undefined {
  return wb.worksheets.find((ws) => teste(norm(ws.name)))
}

/** a primeira célula com o texto (normalizado) nas linhas de..até */
function acharTexto(
  ws: ExcelJS.Worksheet,
  teste: (t: string) => boolean,
  de = 1,
  ate = Math.min(ws.rowCount, 400)
): { linha: number; col: number } | null {
  for (let r = de; r <= ate; r++) {
    const row = ws.getRow(r)
    for (let c = 1; c <= Math.min(row.cellCount, 60); c++) {
      const v = bruto(row.getCell(c))
      if (typeof v === 'string' && teste(norm(v))) return { linha: r, col: c }
    }
  }
  return null
}

const arred = (v: number, casas: number): number => {
  const f = 10 ** casas
  return Math.round(v * f) / f
}

// ── presença na memória ──────────────────────────────────────────────────────────────────────────────────────────

interface MapaDias {
  linha: number
  dias: Map<number, string>
  /** a coluna dos dias úteis (rótulo "DIAS UTEIS" acima) e o valor */
  colDiasUteis: number | null
  diasUteis: number | null
}

/** as linhas de datas da aba (≥ 20 datas seguidas), em ordem */
function mapasDeDias(ws: ExcelJS.Worksheet): MapaDias[] {
  const out: MapaDias[] = []
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const dias = new Map<number, string>()
    for (let c = 3; c <= Math.min(row.cellCount, 60); c++) {
      const v = bruto(row.getCell(c))
      if (v instanceof Date && v.getUTCFullYear() > 1950) dias.set(c, v.toISOString().slice(0, 10))
    }
    if (dias.size < 20) continue
    let colDu: number | null = null
    let du: number | null = null
    const acima = ws.getRow(r - 1)
    for (let c = 3; c <= Math.min(Math.max(acima.cellCount, row.cellCount), 60); c++) {
      if (norm(texto(acima.getCell(c))).startsWith('dias uteis')) {
        colDu = c
        du = numero(row.getCell(c))
        break
      }
    }
    // sem o rótulo: a primeira célula preenchida depois do último dia (=NETWORKDAYS(...) ou =$AJ$8)
    if (colDu == null) {
      const ultimo = Math.max(...dias.keys())
      for (let c = ultimo + 1; c <= Math.min(row.cellCount, ultimo + 4); c++) {
        const n = numero(row.getCell(c))
        if (n != null && n > 0 && n < 32) {
          colDu = c
          du = n
          break
        }
      }
    }
    out.push({ linha: r, dias, colDiasUteis: colDu, diasUteis: du })
  }
  return out
}

function mapaDaLinha(mapas: MapaDias[], linha: number): MapaDias | null {
  let m: MapaDias | null = null
  for (const x of mapas) if (x.linha < linha) m = x
  return m
}

const RE_PESO = /^\s*=?\s*(-?[0-9]+(?:[.,][0-9]+)?)\s*\*\s*([0-9]+(?:[.,][0-9]+)?)\s*$/

function lerPresenca(
  ws: ExcelJS.Worksheet,
  linha: number,
  mapa: MapaDias,
  modo: ModoItemBm
): BmPresenca[] {
  const row = ws.getRow(linha)
  const out: BmPresenca[] = []
  for (const [col, dia] of mapa.dias) {
    const cell = row.getCell(col)
    const f = formula(cell)
    let q: number | null = null
    let w: number | null = modo === 'quantidade' ? null : 1
    const m = f ? RE_PESO.exec(f) : null
    if (m && modo === 'disponibilidade') {
      q = Number(m[1].replace(',', '.'))
      w = Number(m[2].replace(',', '.'))
    } else {
      q = numero(cell)
    }
    if (q == null || q === 0) continue
    out.push({ dia, quantidade: q, peso: w })
  }
  return out.sort((a, b) => a.dia.localeCompare(b.dia))
}

function quantidadePeriodo(
  presenca: BmPresenca[],
  modo: ModoItemBm,
  diasUteis: number | null
): number {
  if (modo === 'quantidade') return presenca.reduce((s, p) => s + p.quantidade, 0)
  if (!diasUteis) return 0
  return presenca.reduce((s, p) => s + p.quantidade * (p.peso ?? 1), 0) / diasUteis
}

/** o item é pago por quantidade quando a memória só soma os dias (sem dividir pelos dias úteis) */
function modoDaLinha(
  ws: ExcelJS.Worksheet,
  linha: number,
  mapa: MapaDias,
  unidade: string
): ModoItemBm {
  const col = mapa.colDiasUteis
  if (col) {
    const f = formula(ws.getRow(linha).getCell(col))
    if (f && /sum\s*\(/i.test(f)) return f.includes('/') ? 'disponibilidade' : 'quantidade'
  }
  return /m[eê]s/i.test(unidade) ? 'disponibilidade' : 'quantidade'
}

// ── leitura ──────────────────────────────────────────────────────────────────────────────────────────────────────

export async function lerBoletimBm(buf: ArrayBuffer | Uint8Array): Promise<BoletimBm> {
  const wb = await abrirPlanilhaConserva(buf)
  return lerBoletimBmDoWorkbook(wb)
}

export function lerBoletimBmDoWorkbook(wb: ExcelJS.Workbook): BoletimBm {
  const avisos: string[] = []
  const pl = acharAba(wb, (n) => n === 'planilha') ?? acharAba(wb, (n) => n.startsWith('planilha'))
  if (!pl) throw new Error('A planilha não tem a aba "Planilha" do boletim')

  // cabeçalho dos itens: "Item" e, na linha de baixo, unid. / Qtde / Preço Unitário…
  const hItem = acharTexto(pl, (t) => t === 'item', 1, 40)
  if (!hItem) throw new Error('A aba "Planilha" não tem o cabeçalho "Item"')
  const colItem = hItem.col
  const colDesc = colItem + 1
  const sub = pl.getRow(hItem.linha + 1)
  const top = pl.getRow(hItem.linha)
  let colUn = 0
  let colQtd = 0
  let colPreco = 0
  let colAnt = 0
  let colPer = 0
  let colAtual = 0
  let colTotal = 0
  for (let c = colItem; c <= Math.min(Math.max(sub.cellCount, top.cellCount), 60); c++) {
    const t = norm(texto(sub.getCell(c)))
    if (!colUn && t.startsWith('unid')) colUn = c
    else if (colUn && !colQtd && t === 'qtde') colQtd = c
    else if (!colPreco && t.startsWith('preco unit')) colPreco = c
    else if (!colTotal && t.startsWith('valor total')) colTotal = c
    else if (!colAnt && t.startsWith('acumulado anterior')) colAnt = c
    else if (!colPer && t === 'periodo') colPer = c
    else if (!colAtual && t.startsWith('acumulado atual')) colAtual = c
  }
  if (!colUn || !colQtd || !colPreco || !colPer) {
    throw new Error('O cabeçalho da aba "Planilha" não tem unid., Qtde, Preço Unitário e Período')
  }

  // contrato, vigência, período e número
  const abaixo = (rotulo: (t: string) => boolean): ExcelJS.Cell | null => {
    const p = acharTexto(pl, rotulo, 1, hItem.linha)
    return p ? pl.getRow(p.linha + 1).getCell(p.col) : null
  }
  const aoLado = (rotulo: (t: string) => boolean): ExcelJS.Cell | null => {
    const p = acharTexto(pl, rotulo, 1, hItem.linha)
    return p ? pl.getRow(p.linha).getCell(p.col + 1) : null
  }
  const cContrato = abaixo((t) => t === 'contrato')
  const cVig = abaixo((t) => t === 'vigencia')
  const cObjeto = abaixo((t) => t.startsWith('objeto'))
  const cNum = abaixo(
    (t) => t.startsWith('no do bms') || t.startsWith('n° do bms') || t.startsWith('nº do bms')
  )
  const cEmissao = abaixo((t) => t.startsWith('data de emissao'))
  const cCc = abaixo((t) => t === 'centro de custo')
  const cIni = aoLado((t) => t.startsWith('inicio'))
  const cFim = aoLado((t) => t.startsWith('final'))
  const vig = cVig ? texto(cVig) : ''
  const vigDatas = [...vig.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map(
    (m) => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  )
  const inicio = cIni ? data(cIni) : null
  const fim = cFim ? data(cFim) : null
  if (!inicio || !fim)
    throw new Error('A aba "Planilha" não tem o período de medição (Início e Final)')
  const numBms = cNum ? /(\d+)/.exec(texto(cNum)) : null

  // grupos e itens
  const grupos: BmGrupo[] = []
  const linhaGrupo = new Map<number, BmGrupo>()
  let linhaTotalContrato: number | null = null
  const itensLinha: { item: BmItem; linha: number; ref: { aba: string; linha: number } | null }[] =
    []
  for (let r = hItem.linha + 2; r <= pl.rowCount; r++) {
    const row = pl.getRow(r)
    const cod = row.getCell(colItem)
    const desc = texto(row.getCell(colDesc))
    const vCod = bruto(cod)
    const t = norm(desc)
    if (t.startsWith('valor total')) {
      linhaTotalContrato ??= r
      break
    }
    if (vCod == null || vCod === '' || !desc) continue
    let codigo = typeof vCod === 'number' ? String(vCod) : String(vCod).trim()
    if (!/^\d+(\.\d+)*$/.test(codigo)) continue
    if (!codigo.includes('.')) {
      const g: BmGrupo = { codigo, nome: desc, extra: false, apropriacao: null, itens: [] }
      grupos.push(g)
      linhaGrupo.set(r, g)
      continue
    }
    const g = grupos[grupos.length - 1]
    if (!g) continue
    if (typeof vCod === 'number') {
      avisos.push(`Item ${codigo} (${desc}) veio como número na planilha; confira o número do item`)
      codigo = String(vCod)
    }
    const preco = numero(row.getCell(colPreco))
    const fPer = formula(row.getCell(colPer))
    const ref = fPer ? (referencias(fPer)[0] ?? null) : null
    itensLinha.push({
      linha: r,
      ref: ref ? { aba: ref.aba, linha: ref.linha } : null,
      item: {
        codigo,
        descricao: desc,
        unidade: texto(row.getCell(colUn)),
        quantidade_contratada: numero(row.getCell(colQtd)),
        preco_unitario: preco ?? 0,
        mobilizada: null,
        modo: 'disponibilidade',
        acumulado_anterior: colAnt ? (numero(row.getCell(colAnt)) ?? 0) : 0,
        periodo_boletim: numero(row.getCell(colPer)),
        presenca: [],
        periodo: 0
      }
    })
    g.itens.push(itensLinha[itensLinha.length - 1].item)
  }
  if (!grupos.length || !itensLinha.length)
    throw new Error('A aba "Planilha" não tem grupos com itens')

  // unidade que faltou: a mais comum do grupo
  for (const g of grupos) {
    const freq = new Map<string, number>()
    for (const it of g.itens) if (it.unidade) freq.set(it.unidade, (freq.get(it.unidade) ?? 0) + 1)
    const comum = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'vb/mês'
    for (const it of g.itens) {
      if (!it.unidade) {
        it.unidade = comum
        avisos.push(
          `Item ${it.codigo} (${it.descricao}) sem unidade na planilha; ficou "${comum}", como o grupo`
        )
      }
    }
  }

  // memória de cada item
  const mapasPorAba = new Map<string, MapaDias[]>()
  const mapasDe = (ws: ExcelJS.Worksheet): ReturnType<typeof mapasDeDias> => {
    let m = mapasPorAba.get(ws.name)
    if (!m) {
      m = mapasDeDias(ws)
      mapasPorAba.set(ws.name, m)
    }
    return m
  }
  let diasUteis: number | null = null
  for (const { item, ref } of itensLinha) {
    if (!ref) {
      avisos.push(
        `Item ${item.codigo} (${item.descricao}): a quantidade do período não aponta a memória; ficou sem presença`
      )
      continue
    }
    const ws = wb.getWorksheet(ref.aba) ?? acharAba(wb, (n) => n === norm(ref.aba))
    if (!ws) {
      avisos.push(`Item ${item.codigo}: a aba "${ref.aba}" da memória não está no arquivo`)
      continue
    }
    const mapa = mapaDaLinha(mapasDe(ws), ref.linha)
    if (!mapa) {
      avisos.push(
        `Item ${item.codigo}: a memória (aba ${ws.name}, linha ${ref.linha}) não tem a linha dos dias`
      )
      continue
    }
    diasUteis ??= mapa.diasUteis
    item.modo = modoDaLinha(ws, ref.linha, mapa, item.unidade)
    item.mobilizada = item.modo === 'quantidade' ? null : numero(ws.getRow(ref.linha).getCell(3))
    item.presenca = lerPresenca(ws, ref.linha, mapa, item.modo)
  }

  // extras: blocos "NOME | Quantidade | DIA SEMANA" com os itens embaixo
  const abaExtras = acharAba(wb, (n) => n.startsWith('memoria') && n.includes('extra'))
  if (abaExtras) {
    const mapas = mapasDe(abaExtras)
    let atual: BmGrupo | null = null
    for (let r = 1; r <= abaExtras.rowCount; r++) {
      const row = abaExtras.getRow(r)
      const b = texto(row.getCell(2))
      const c = norm(texto(row.getCell(3)))
      if (b && c === 'quantidade') {
        atual = { codigo: null, nome: b, extra: true, apropriacao: null, itens: [] }
        grupos.push(atual)
        continue
      }
      if (norm(b).startsWith('observac')) break
      if (!atual || !b) continue
      const mob = numero(row.getCell(3))
      const preco = numero(row.getCell(4))
      if (mob == null || preco == null || preco <= 0) continue
      const mapa = mapaDaLinha(mapas, r)
      if (!mapa) continue
      diasUteis ??= mapa.diasUteis
      const modo = modoDaLinha(abaExtras, r, mapa, 'vb/mês')
      atual.itens.push({
        codigo: null,
        descricao: b,
        unidade: modo === 'quantidade' ? 'un' : 'vb/mês',
        quantidade_contratada: null,
        preco_unitario: preco,
        mobilizada: modo === 'quantidade' ? null : mob,
        modo,
        acumulado_anterior: null,
        periodo_boletim: numero(row.getCell(mapa.colDiasUteis ?? 36)),
        presenca: lerPresenca(abaExtras, r, mapa, modo),
        periodo: 0
      })
    }
  }
  for (let i = grupos.length - 1; i >= 0; i--)
    if (grupos[i].extra && !grupos[i].itens.length) grupos.splice(i, 1)
  if (diasUteis == null) avisos.push('A memória não tem os dias úteis do mês (coluna "DIAS UTEIS")')

  // período de cada item e conferência com o boletim
  for (const g of grupos) {
    for (const it of g.itens) {
      it.periodo = quantidadePeriodo(it.presenca, it.modo, diasUteis)
      // na memória de extras a coluna "DIAS UTEIS" guarda o fator por mobilizado (soma ÷ (dias × C))
      const esperado =
        it.periodo_boletim == null
          ? null
          : g.extra && it.modo === 'disponibilidade'
            ? it.periodo_boletim * (it.mobilizada ?? 1)
            : it.periodo_boletim
      if (esperado != null && Math.abs(esperado - it.periodo) > 1e-6) {
        avisos.push(
          `${g.extra ? `Extra ${g.nome}` : `Item ${it.codigo}`} (${it.descricao}): a presença dá ${arred(it.periodo, 6)} e o boletim ${arred(esperado, 6)}`
        )
      }
      if (g.extra) it.periodo_boletim = esperado
    }
  }

  // apropriação (RATEIO PROJETOS): a fórmula do projeto soma as linhas dos grupos na Planilha
  const abaProj = acharAba(wb, (n) => n.startsWith('rateio projeto'))
  if (abaProj) {
    for (let r = 1; r <= abaProj.rowCount; r++) {
      const row = abaProj.getRow(r)
      const nome = texto(row.getCell(2))
      const f = formula(row.getCell(3))
      if (!nome || !f || norm(nome) === 'projeto') continue
      for (const ref of referencias(f)) {
        if (norm(ref.aba) !== norm(pl.name)) continue
        const g = linhaGrupo.get(ref.linha)
        if (g) g.apropriacao ??= nome
        else if (linhaTotalContrato != null && ref.linha >= linhaTotalContrato) {
          for (const x of grupos) if (!x.extra) x.apropriacao ??= nome
        }
      }
    }
  }

  // materiais (NF, emissão e fornecedor valem para as linhas de baixo até o próximo)
  const materiais: BmMaterial[] = []
  let bdi: number | null = null
  let matTotalBoletim: number | null = null
  const abaMat = acharAba(wb, (n) => n.startsWith('materia'))
  if (abaMat) {
    const h = acharTexto(abaMat, (t) => t === 'produto', 1, 20)
    if (h) {
      const cols: Record<string, number> = {}
      const hr = abaMat.getRow(h.linha)
      for (let c = h.col; c <= Math.min(hr.cellCount, 30); c++) {
        const t = norm(texto(hr.getCell(c)))
        if (t.startsWith('qntd') || t.startsWith('qtd') || t.startsWith('quant')) cols.qtd = c
        else if (t.startsWith('r$ unt') || t.startsWith('r$ unit') || t.startsWith('valor unit'))
          cols.unit = c
        else if (t === 'nf' || t.startsWith('nota')) cols.nf = c
        else if (t.startsWith('emissao') || t === 'data') cols.data = c
        else if (t.startsWith('fornecedor')) cols.forn = c
        else if (t.startsWith('unid')) cols.un = c
      }
      let nf: string | null = null
      let dt: string | null = null
      let forn: string | null = null
      for (let r = h.linha + 1; r <= abaMat.rowCount; r++) {
        const row = abaMat.getRow(r)
        const rotulo = norm(texto(row.getCell(h.col + 2)))
        if (rotulo === 'bdi') bdi = numero(row.getCell(h.col + 3))
        if (rotulo === 'total') matTotalBoletim = numero(row.getCell(h.col + 3))
        const desc = texto(row.getCell(h.col))
        const q = cols.qtd ? numero(row.getCell(cols.qtd)) : null
        const u = cols.unit ? numero(row.getCell(cols.unit)) : null
        if (!desc || q == null || u == null || q <= 0) continue
        if (cols.nf && texto(row.getCell(cols.nf))) nf = texto(row.getCell(cols.nf))
        if (cols.data && data(row.getCell(cols.data))) dt = data(row.getCell(cols.data))
        if (cols.forn && texto(row.getCell(cols.forn))) forn = texto(row.getCell(cols.forn))
        materiais.push({
          data: dt && dt >= inicio && dt <= fim ? dt : null,
          descricao: desc,
          unidade: cols.un ? texto(row.getCell(cols.un)) || null : null,
          quantidade: q,
          custo_unitario: u,
          documento: nf && nf !== '-' ? nf : null,
          fornecedor: forn
        })
      }
    }
  }

  // rateio fixo por município (RATEIO MUNICIPIOS: rodovia, município, centro de custo e %)
  let rateio: BoletimBm['rateio'] = null
  const abaRm = acharAba(wb, (n) => n.startsWith('rateio municip'))
  if (abaRm) {
    const h = acharTexto(abaRm, (t) => t === 'rodovia', 1, 10)
    if (h) {
      const linhas: BmRateioLinha[] = []
      let rod: string | null = null
      let mun: string | null = null
      for (let r = h.linha + 1; r <= abaRm.rowCount; r++) {
        const row = abaRm.getRow(r)
        const a = texto(row.getCell(h.col))
        if (norm(a).startsWith('valor da medicao')) break
        if (a) rod = a
        const b = texto(row.getCell(h.col + 1))
        if (b) mun = b
        const cc = texto(row.getCell(h.col + 3))
        const pct = numero(row.getCell(h.col + 5))
        if (!mun || !cc || pct == null) continue
        linhas.push({ municipio: mun, rodovia: rod, centro_custo: cc, percentual: pct })
      }
      if (linhas.length) rateio = { modo: 'percentual', linhas }
    }
  }
  // rateio por produção (DIV MUNICIPIOS: cidade, BR e km inicial e final)
  const abaDiv = acharAba(wb, (n) => n.startsWith('div municip'))
  if (!rateio && abaDiv) {
    const h = acharTexto(abaDiv, (t) => t === 'cidade', 1, 15)
    if (h) {
      const linhas: BmRateioLinha[] = []
      for (let r = h.linha + 1; r <= abaDiv.rowCount; r++) {
        const row = abaDiv.getRow(r)
        const mun = texto(row.getCell(h.col))
        const br = texto(row.getCell(h.col + 1))
        const ki = numero(row.getCell(h.col + 2))
        const kf = numero(row.getCell(h.col + 3))
        if (!mun || ki == null || kf == null) continue
        linhas.push({
          municipio: mun,
          rodovia: br ? (/^\d+$/.test(br) ? `BR-${br.padStart(3, '0')}` : br) : null,
          centro_custo: null,
          percentual: null,
          km_inicial: ki,
          km_final: kf
        })
      }
      if (linhas.length) rateio = { modo: 'producao', linhas }
    }
  }

  // o rateio deste boletim (bloco "Rateio de centro de custos" da Planilha)
  const rateioMedicao: BmRateioLinha[] = []
  const hRat = acharTexto(pl, (t) => t.startsWith('rateio de centro'), hItem.linha, pl.rowCount)
  if (hRat) {
    const hs = acharTexto(pl, (t) => t === 'setor', hRat.linha, hRat.linha + 2)
    if (hs) {
      const hr = pl.getRow(hs.linha)
      let colCc = 0
      let colPct = 0
      for (let c = hs.col; c <= hs.col + 10; c++) {
        const t = norm(texto(hr.getCell(c)))
        if (!colCc && t.startsWith('centro de custo')) colCc = c
        else if (!colPct && t === '%') colPct = c
      }
      for (let r = hs.linha + 1; r <= hs.linha + 40 && colPct; r++) {
        const row = pl.getRow(r)
        const mun = texto(row.getCell(hs.col))
        const pct = numero(row.getCell(colPct))
        if (!mun) {
          if (rateioMedicao.length) break
          continue
        }
        if (pct == null) continue
        rateioMedicao.push({
          municipio: mun,
          rodovia: null,
          centro_custo: colCc ? texto(row.getCell(colCc)) || null : null,
          percentual: pct
        })
      }
    }
  }
  const somaRateio = rateioMedicao.reduce((s, l) => s + (l.percentual ?? 0), 0)
  if (rateioMedicao.length && Math.abs(somaRateio - 1) > 1e-4) {
    avisos.push(`O rateio por município do boletim soma ${arred(somaRateio * 100, 2)}%`)
  }

  // totais
  const totais = {
    contratado: 0,
    anterior: 0,
    periodo: 0,
    acumulado: 0,
    extras_equipes: 0,
    materiais_custo: 0,
    materiais_total: 0,
    extra: 0
  }
  for (const g of grupos) {
    for (const it of g.itens) {
      if (g.extra) {
        totais.extras_equipes += it.periodo * it.preco_unitario
        continue
      }
      totais.contratado += (it.quantidade_contratada ?? 0) * it.preco_unitario
      totais.anterior += (it.acumulado_anterior ?? 0) * it.preco_unitario
      totais.periodo += it.periodo * it.preco_unitario
    }
  }
  totais.acumulado = totais.anterior + totais.periodo
  totais.materiais_custo = materiais.reduce((s, m) => s + m.quantidade * m.custo_unitario, 0)
  totais.materiais_total = totais.materiais_custo * (1 + (bdi ?? 0))
  totais.extra = totais.extras_equipes + totais.materiais_total

  const linhaFaturado = acharTexto(pl, (t) => t.startsWith('valor total faturado'), hItem.linha)
  const celTot = (col: number): number | null =>
    linhaFaturado && col ? numero(pl.getRow(linhaFaturado.linha).getCell(col)) : null
  const colValor = (colQ: number): number => (colQ ? colQ + 1 : 0)
  let extrasBoletim: number | null = null
  if (abaExtras) {
    const p = acharTexto(abaExtras, (t) => t === 'total', 1, 6)
    if (p) {
      const row = abaExtras.getRow(p.linha)
      for (let c = p.col + 1; c <= Math.min(row.cellCount, 60); c++) {
        const n = numero(row.getCell(c))
        if (n != null) {
          extrasBoletim = n
          break
        }
      }
    }
  }
  const totaisBoletim = {
    contratado: celTot(colTotal),
    periodo: celTot(colValor(colPer)),
    acumulado: celTot(colValor(colAtual)),
    extras_equipes: extrasBoletim,
    materiais_total: matTotalBoletim
  }
  const conf = (rotulo: string, calc: number, bol: number | null): void => {
    if (bol != null && Math.abs(arred(calc, 2) - arred(bol, 2)) > 0.011) {
      avisos.push(`${rotulo}: a leitura dá ${calc.toFixed(2)} e o boletim mostra ${bol.toFixed(2)}`)
    }
  }
  conf('Valor do contrato', totais.contratado, totaisBoletim.contratado)
  conf('Valor do período', totais.periodo, totaisBoletim.periodo)
  conf('Acumulado', totais.acumulado, totaisBoletim.acumulado)
  conf('Equipes extras', totais.extras_equipes, totaisBoletim.extras_equipes)
  conf('Materiais', totais.materiais_total, totaisBoletim.materiais_total)

  return {
    contrato: {
      numero: cContrato ? texto(cContrato) || null : null,
      objeto: cObjeto ? texto(cObjeto) || null : null,
      vigencia_inicio: vigDatas[0] ?? null,
      vigencia_fim: vigDatas[1] ?? null,
      centro_custo: cCc ? texto(cCc) || null : null,
      bdi_materiais: bdi
    },
    periodo: {
      inicio,
      fim,
      numero: numBms ? Number(numBms[1]) : null,
      dias_uteis: diasUteis,
      emissao: cEmissao ? data(cEmissao) : null
    },
    grupos,
    materiais,
    rateio,
    rateio_medicao: rateioMedicao,
    totais,
    totais_boletim: totaisBoletim,
    avisos
  }
}

// ── para o banco ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface OpcoesImportacaoBm {
  /** grava o acumulado anterior do boletim como saldo inicial de cada item (primeiro boletim lançado no sistema) */
  acumuladoInicial: boolean
  /** cria a etapa e as receitas do contrato no orçamento (padrão: sim) */
  orcamento?: boolean
  /** nome do contrato (sem ele, o nome fica) */
  nome?: string | null
  /** grava as datas da vigência do boletim no contrato (padrão: sim) */
  vigencia?: boolean
}

/** o `_dados` de `contrato_bm_importar` */
export function payloadImportacao(b: BoletimBm, o: OpcoesImportacaoBm): Record<string, unknown> {
  const vig = o.vigencia !== false
  return {
    orcamento: o.orcamento !== false,
    contrato: {
      nome: o.nome ?? null,
      vigencia_inicio: vig ? b.contrato.vigencia_inicio : null,
      vigencia_fim: vig ? b.contrato.vigencia_fim : null,
      bdi_materiais: b.contrato.bdi_materiais
    },
    periodo: {
      inicio: b.periodo.inicio,
      fim: b.periodo.fim,
      numero: b.periodo.numero,
      dias_uteis: b.periodo.dias_uteis
    },
    grupos: b.grupos.map((g) => ({
      codigo: g.codigo,
      nome: g.nome,
      extra: g.extra,
      apropriacao: g.apropriacao,
      itens: g.itens.map((it) => ({
        codigo: it.codigo,
        descricao: it.descricao,
        unidade: it.unidade,
        quantidade_contratada: it.quantidade_contratada,
        preco_unitario: arred(it.preco_unitario, 6),
        mobilizada: it.mobilizada,
        modo: it.modo,
        ...(o.acumuladoInicial && !g.extra
          ? { acumulado_inicial: arred(it.acumulado_anterior ?? 0, 10) }
          : {}),
        presenca: it.presenca
      }))
    })),
    materiais: b.materiais,
    rateio_municipios: b.rateio_medicao.length ? b.rateio_medicao : null
  }
}
