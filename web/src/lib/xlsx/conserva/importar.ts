/**
 * Importação da planilha de produção do contrato, com prévia. Em duas etapas:
 *
 *   1. `lerPlanilhaConserva(wb)`: lê cada aba pelo cabeçalho (não pela posição), reconhece o layout e devolve as
 *      linhas cruas, com os problemas de leitura (data só na primeira linha do dia, km em texto com vírgula, totais
 *      na linha 2, cabeçalho em várias linhas). As abas de memória de quantidades ficam de fora (etapa 5).
 *   2. `montarImportacao(abas, cadastro, mapeamento)`: com a associação aba → frente, BR → local, descrição →
 *      serviço e nome → equipe ou equipamento (sugerida por `sugerirMapeamento`, confirmada na prévia), monta um
 *      lançamento por lado, recalcula a quantidade como o banco e compara com a planilha.
 *
 * Os lançamentos vão ao banco por `producao_salvar` com origem `importacao` (desfaz pela importação). Sentido →
 * lado: os nomes dos lados do local e, sem eles, Sul/Leste = LD, Norte/Oeste = LE, Canteiro = CC. "CHUVA" na
 * observação marca a chuva. Serviço por contagem numa aba de extensão: a quantidade digitada (sem fórmula) na coluna
 * de produção, como a exportação escreve; sem ela (a fórmula do km), uma ocorrência por linha. Sem React nem
 * Supabase: o MCP usa este arquivo.
 */
import type ExcelJS from 'exceljs'
import { calcularMedida, type ModoMedicao } from '@/lib/medida/calculo'
import type { Lado, LadoRotulos } from '@/types/conserva'
import {
  LAYOUTS,
  UNIDADE_DO_TOTAL,
  brDoLocal,
  kmDaPosicao,
  ladosDoSentido,
  posicaoDoKm,
  textoDoKm,
  type FrenteLayout,
  type NumeracaoLocal
} from './layouts'

// ── Texto ──────────────────────────────────────────────────────────────────────────────────────────────────

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Texto normalizado: sem acento, minúsculo, pontuação vira espaço. */
export const normalizar = (s: string | null | undefined): string =>
  semAcento(String(s ?? ''))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Chave de nome de equipe ou equipamento, para casar grafias diferentes: "EQ. 05", "EQ.05" e "EQ 5" → "eq 5";
 * "TP03" e "TP 03" → "tp 3"; "ROÇADA MEC. 01" → "rocada mec 1".
 */
export function chaveNome(s: string | null | undefined): string {
  const t = semAcento(String(s ?? ''))
  const partes = t.match(/[a-z]+|\d+/g) ?? []
  return partes.map((p) => (/^\d+$/.test(p) ? String(Number(p)) : p)).join(' ')
}

const fmt = (v: number, casas = 2): string =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas })

const dataBR = (iso: string): string => iso.split('-').reverse().join('/')

// ── Células ────────────────────────────────────────────────────────────────────────────────────────────────

function valorCru(cell: ExcelJS.Cell | undefined): unknown {
  if (!cell) return null
  const v = cell.value
  if (v == null) return null
  if (v instanceof Date) return v
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>
    if ('result' in o) return o.result instanceof Date ? o.result : (o.result ?? null)
    if ('formula' in o || 'sharedFormula' in o) return null
    if ('richText' in o && Array.isArray(o.richText))
      return (o.richText as { text: string }[]).map((t) => t.text).join('')
    if ('text' in o) return o.text
    if ('error' in o) return null
  }
  return v
}

const texto = (cell: ExcelJS.Cell | undefined): string | null => {
  const v = valorCru(cell)
  if (v == null) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const s = String(v).trim()
  return s === '' ? null : s
}

/** Número da célula: número, ou texto em pt-BR ("257,000" = 257; "1.234,5"; "80 M" = 80). */
function numeroCel(cell: ExcelJS.Cell | undefined): { v: number | null; texto: string | null } {
  const v = valorCru(cell)
  if (v == null || v === '') return { v: null, texto: null }
  if (typeof v === 'number') return { v: Number.isFinite(v) ? v : null, texto: null }
  if (v instanceof Date || typeof v === 'boolean') return { v: null, texto: String(v) }
  const s = String(v).trim()
  const m = /^[-+]?[\d.,]+/.exec(s.replace(/\s+/g, ''))
  if (!m) return { v: null, texto: s }
  let n = m[0]
  if (n.includes(',')) n = n.replace(/\./g, '').replace(',', '.')
  else if ((n.match(/\./g) ?? []).length > 1) n = n.replace(/\./g, '')
  const x = Number(n)
  return { v: Number.isFinite(x) ? x : null, texto: s }
}

/** A célula tem fórmula (própria ou compartilhada). */
function ehFormula(cell: ExcelJS.Cell): boolean {
  const v = cell.value
  return v != null && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)
}

/** A célula faz parte de uma mesclagem e não é a primeira (o ExcelJS devolve nela o valor da primeira). */
const mescladaComACima = (cell: ExcelJS.Cell | undefined): boolean =>
  !!cell?.isMerged && !!cell.master && cell.master.address !== cell.address

const DIA_MS = 86400000
function dataCel(cell: ExcelJS.Cell | undefined): { iso: string | null; texto: string | null } {
  const v = valorCru(cell)
  if (v == null || v === '') return { iso: null, texto: null }
  const iso = (d: Date): string =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  if (v instanceof Date)
    return Number.isNaN(v.getTime())
      ? { iso: null, texto: String(v) }
      : { iso: iso(v), texto: null }
  if (typeof v === 'number' && v > 20000 && v < 80000)
    return { iso: iso(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * DIA_MS)), texto: null }
  const s = String(v).trim()
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s)
  if (m) {
    const ano = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3])
    const d = new Date(Date.UTC(ano, Number(m[2]) - 1, Number(m[1])))
    if (d.getUTCDate() === Number(m[1])) return { iso: iso(d), texto: s }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { iso: s, texto: s }
  return { iso: null, texto: s }
}

// ── Etapa 1: leitura ───────────────────────────────────────────────────────────────────────────────────────

type CampoLido =
  | 'data'
  | 'descricao'
  | 'executor'
  | 'servico'
  | 'br'
  | 'km_ini'
  | 'km_fim'
  | 'km'
  | 'metragem'
  | 'largura'
  | 'largura_cc'
  | 'sentido'
  | 'total'
  | 'obs'
  | 'comprimento'
  | 'espessura'
  | 'faixa'
  | 'volume'
  | 'toneladas'
  | 'toneladas_real'
  | 'ponto'
  | 'producao'
  | 'producao_km'
  | 'qtd'

interface ColunaLado {
  col: number
  lado: Lado
  titulo: string
}

/** O valor original de cada lado na planilha (área, largura, extensão), para comparar com o recalculado. */
export interface LinhaLida {
  linha: number
  data: string | null
  /** a data veio da linha de cima (a planilha só põe a data na primeira linha do dia) */
  dataDeCima: boolean
  dataTexto: string | null
  executor: string | null
  servico: string | null
  br: string | null
  kmIni: number | null
  kmFim: number | null
  /** o km estava em texto ("257,000") */
  kmTexto: string[]
  sentido: string | null
  largura: number | null
  larguraLado: Partial<Record<Lado, number>>
  areaLado: Partial<Record<Lado, number | null>>
  extensaoLado: { lado: Lado; titulo: string; valor: number | null }[]
  comprimento: number | null
  espessura: number | null
  faixa: string | null
  ponto: number | null
  producao: number | null
  producaoTexto: string | null
  /** o número digitado (sem fórmula) na coluna de produção da aba de extensão: a quantidade do serviço por contagem */
  producaoDigitada: number | null
  qtd: number | null
  obs: string | null
  toneladasReal: number | null
  /** o total da linha na planilha (área, km, toneladas, metros ou quantidade), como ela calculou */
  totalOriginal: number | null
  metragemOriginal: number | null
}

export interface AbaLida {
  nome: string
  layout: FrenteLayout | null
  /** por que a aba fica de fora (sem layout reconhecido, memória de roçada) */
  ignorada: string | null
  linhaCabecalho: number
  /** cabeçalho em mais de uma linha (ex.: "ROC. MAN EQ.04") */
  cabecalhoEmLinhas: number
  /** largura de cada lado na linha 2 (roçada mecanizada): a área do lado é a metragem × essa largura */
  larguraLinha2: Partial<Record<Lado, number>>
  /** a linha de totais ou larguras acima dos dados, quando houver */
  linhaDeTotais: number | null
  linhas: LinhaLida[]
  avisos: string[]
  /** a aba tem coluna de equipe (ou de trator) */
  temExecutor: boolean
  /** o ano da maior parte das datas e o período desse ano (para achar ano digitado errado) */
  anoComum: number
  periodo: { min: string; max: string } | null
}

function classificar(titulo: string): CampoLido | 'lado' | null {
  const h = normalizar(titulo)
  if (!h) return null
  if (h === 'data') return 'data'
  if (/\btoneladas real\b/.test(h)) return 'toneladas_real'
  if (/^toneladas\b/.test(h)) return 'toneladas'
  if (/\bdescricao\b|^desc\b/.test(h)) return 'descricao'
  if (/tipo dispositivo|\bdispositivo\b|^servico\b/.test(h)) return 'servico'
  if (/\bequipe\b/.test(h)) return 'executor'
  if (h === 'br' || /\brodovia\b/.test(h)) return 'br'
  if (/\bkm inicial\b|\bkm ini\b/.test(h)) return 'km_ini'
  if (/\bkm final\b|\bkm fim\b/.test(h)) return 'km_fim'
  if (/\bkm total\b/.test(h)) return null
  if (h === 'km') return 'km'
  if (/^metragem\b/.test(h)) return 'metragem'
  if (/^largura (do )?canteiro|^largura c c\b|^largura cc\b/.test(h)) return 'largura_cc'
  if (h === 'largura') return 'largura'
  if (/^sentido\b/.test(h)) return 'sentido'
  if (/^producao km\b/.test(h)) return 'producao_km'
  if (/^producao\b/.test(h)) return 'producao'
  if (/^total\b|\barea$|^area\b/.test(h)) return 'total'
  if (/^obs\b|observacao/.test(h)) return 'obs'
  if (/^comprimento\b/.test(h)) return 'comprimento'
  if (/^espessura\b/.test(h)) return 'espessura'
  if (/^faixa\b/.test(h)) return 'faixa'
  if (/^volume\b/.test(h)) return 'volume'
  if (h === 'ponto') return 'ponto'
  if (/^qtd\b|^quantidade\b/.test(h)) return 'qtd'
  if (ladosDoSentido(titulo)?.length === 1 && h.split(' ').length <= 4) return 'lado'
  return null
}

function detectarLayout(
  campos: Set<CampoLido>,
  lados: ColunaLado[],
  titulos: string[]
): FrenteLayout | null {
  const tem = (c: CampoLido): boolean => campos.has(c)
  if (tem('comprimento') && tem('espessura')) return 'dimensoes'
  if (tem('ponto')) return 'ponto'
  if (tem('qtd') && (tem('km') || !tem('km_ini'))) return 'contagem'
  if (tem('producao_km')) return 'extensao'
  if (lados.length) {
    if (tem('largura')) return 'area_lado'
    if (tem('largura_cc')) return 'area_tres_lados'
    if (tem('metragem') && tem('sentido')) return 'extensao_lados'
    const repetidos = new Set(lados.map((l) => l.lado)).size < lados.length
    if (repetidos || (tem('total') && titulos.some((t) => /localiza/i.test(t))))
      return 'area_tres_lados'
  }
  return null
}

/** Lê as abas da planilha de produção (etapa 1). */
export function lerPlanilhaConserva(wb: ExcelJS.Workbook): AbaLida[] {
  const out: AbaLida[] = []
  wb.eachSheet((ws) => out.push(lerAba(ws)))
  return out
}

function lerAba(ws: ExcelJS.Worksheet): AbaLida {
  const base: AbaLida = {
    nome: ws.name,
    layout: null,
    ignorada: null,
    linhaCabecalho: 0,
    cabecalhoEmLinhas: 0,
    larguraLinha2: {},
    linhaDeTotais: null,
    linhas: [],
    avisos: [],
    temExecutor: false,
    anoComum: 0,
    periodo: null
  }
  // aba de memória de quantidades ("Memória de quantidades", "Mem. roçada 2")
  if (/^mem(oria|roc)/.test(normalizar(ws.name).replace(/\s+/g, ''))) {
    base.ignorada = 'Memória de quantidades da roçada: fica para a etapa do diagrama da rodovia.'
    return base
  }
  // só as linhas que existem (getRow cria a linha que falta: numa aba formatada até o fim, estoura a memória)
  const existentes: number[] = []
  ws.eachRow((_row, n) => existentes.push(n))
  const ultimaLinha = existentes.length ? existentes[existentes.length - 1]! : 0
  const ultimaCol = Math.min(40, Math.max(ws.actualColumnCount ? ws.columnCount : 1, 1))
  // cabeçalho: a primeira linha com uma célula "Data"
  let hr = 0
  let colData = 0
  for (let r = 1; r <= Math.min(8, ultimaLinha) && !hr; r++)
    for (let c = 1; c <= ultimaCol; c++)
      if (normalizar(texto(ws.getRow(r).getCell(c))) === 'data') {
        hr = r
        colData = c
        break
      }
  if (!hr) {
    base.ignorada = 'Não achei o cabeçalho (a coluna "Data").'
    return base
  }
  // cabeçalho em várias linhas: as de baixo sem data e só com texto
  let hFim = hr
  for (let r = hr + 1; r <= Math.min(hr + 3, ultimaLinha); r++) {
    const row = ws.getRow(r)
    if (dataCel(row.getCell(colData)).iso) break
    let textos = 0
    let numeros = 0
    for (let c = 1; c <= ultimaCol; c++) {
      const v = valorCru(row.getCell(c))
      if (typeof v === 'string' && v.trim()) textos++
      else if (typeof v === 'number') numeros++
    }
    if (textos === 0 || numeros > 0) break
    hFim = r
  }
  const titulos: string[] = []
  for (let c = 1; c <= ultimaCol; c++) {
    const partes: string[] = []
    for (let r = hr; r <= hFim; r++) {
      const t = texto(ws.getRow(r).getCell(c))
      if (t && partes[partes.length - 1] !== t) partes.push(t)
    }
    titulos[c] = partes.join(' ')
  }
  base.linhaCabecalho = hr
  base.cabecalhoEmLinhas = hFim - hr + 1
  const campos = new Map<CampoLido, number>()
  const lados: ColunaLado[] = []
  for (let c = 1; c <= ultimaCol; c++) {
    const t = titulos[c] ?? ''
    const k = classificar(t)
    if (k === 'lado') {
      const l = ladosDoSentido(t)
      if (l?.length === 1) lados.push({ col: c, lado: l[0]!, titulo: t.trim() })
    } else if (k && !campos.has(k)) campos.set(k, c)
  }
  const layout = detectarLayout(new Set(campos.keys()), lados, titulos.filter(Boolean))
  if (!layout) {
    base.ignorada = 'As colunas não correspondem a nenhum layout de frente.'
    return base
  }
  base.layout = layout
  if (base.cabecalhoEmLinhas > 1)
    base.avisos.push(
      `Cabeçalho em ${base.cabecalhoEmLinhas} linhas (${hr} a ${hFim}): lido pelos títulos.`
    )

  // a descrição é o executor na roçada mecanizada e o serviço nas demais
  const desc = campos.get('descricao')
  if (desc) {
    if (layout === 'area_lado' && !campos.has('executor')) campos.set('executor', desc)
    else if (!campos.has('servico')) campos.set('servico', desc)
    else if (!campos.has('executor')) campos.set('executor', desc)
  }
  // coluna sem título entre a data e a BR (a roçada manual guarda a equipe ali)
  if (!campos.has('executor') && campos.get('br')) {
    for (let c = colData + 1; c < campos.get('br')!; c++)
      if (!titulos[c]) {
        campos.set('executor', c)
        base.avisos.push(`A coluna ${letra(c)} não tem título: lida como a equipe.`)
        break
      }
  }
  base.temExecutor = campos.has('executor')
  if (!base.temExecutor)
    base.avisos.push(
      'A aba não tem coluna de equipe: vale a equipe escolhida para a aba (ou nenhuma).'
    )
  // colunas de lado: largura ou área (ou extensão, na cerca a cerca)
  const larguraLado: ColunaLado[] = []
  const areaLado: ColunaLado[] = []
  if (layout === 'area_lado') areaLado.push(...lados)
  else if (layout === 'area_tres_lados') {
    const visto = new Set<Lado>()
    for (const l of lados) {
      if (l.lado === 'CC' && campos.has('largura_cc')) areaLado.push(l)
      else if (visto.has(l.lado)) areaLado.push(l)
      else {
        larguraLado.push(l)
        visto.add(l.lado)
      }
    }
  }
  let rowAtual: ExcelJS.Row = ws.getRow(1)
  const col = (k: CampoLido): ExcelJS.Cell | undefined =>
    campos.has(k) ? rowAtual.getCell(campos.get(k)!) : undefined

  // linha de totais (ou larguras) logo abaixo do cabeçalho: sem data e sem km, com números
  const r0 = hFim + 1
  let anterior: string | null = null
  const anosContados = new Map<number, number>()
  const datasDoAno = new Map<number, { min: string; max: string }>()
  // totais acima do cabeçalho (ex.: o total da HERBICIDA na linha 1)
  for (let r = 1; r < hr; r++) {
    const row = ws.getRow(r)
    for (let c = 1; c <= ultimaCol; c++)
      if (typeof valorCru(row.getCell(c)) === 'number')
        base.avisos.push(
          `Linha ${r}: total acima do cabeçalho (${letra(c)}${r}); não é lançamento.`
        )
  }
  for (const r of existentes) {
    if (r < r0) continue
    rowAtual = ws.getRow(r)
    const d = dataCel(col('data'))
    const kmI = numeroCel(col('km_ini') ?? col('km'))
    const kmF = numeroCel(col('km_fim'))
    const comp = numeroCel(col('comprimento'))
    const temMedida = kmI.v != null || comp.v != null
    const servico = texto(col('servico'))
    const executor = texto(col('executor'))
    if (!d.iso && !temMedida && !servico) {
      // linha de totais/larguras acima dos dados
      if (r <= r0 + 1 && base.linhas.length === 0 && base.linhaDeTotais == null) {
        let numeros = 0
        for (let c = 1; c <= ultimaCol; c++)
          if (typeof valorCru(rowAtual.getCell(c)) === 'number') numeros++
        if (numeros > 0) {
          base.linhaDeTotais = r
          if (layout === 'area_lado')
            for (const l of areaLado) {
              const w = numeroCel(rowAtual.getCell(l.col)).v
              if (w != null && w > 0 && l.lado !== 'CC') base.larguraLinha2[l.lado] = w
            }
          base.avisos.push(
            layout === 'area_lado'
              ? `Linha ${r}: larguras dos lados acima dos dados (${Object.entries(
                  base.larguraLinha2
                )
                  .map(([k, v]) => `${k} ${fmt(v)} m`)
                  .join(', ')}); não é lançamento.`
              : `Linha ${r}: totais acima dos dados; não é lançamento.`
          )
        }
      }
      continue
    }
    if (!temMedida && !d.iso && !executor && !texto(col('sentido'))) continue
    const kmTexto: string[] = []
    if (kmI.texto) kmTexto.push(kmI.texto)
    if (kmF.texto) kmTexto.push(kmF.texto)
    let data = d.iso
    let dataDeCima = false
    // célula mesclada com a de cima (a data do dia só na primeira linha): vale a de cima
    const cData = col('data')
    if (cData?.isMerged && cData.master && cData.master.address !== cData.address) dataDeCima = true
    if (!data && !d.texto && anterior) {
      data = anterior
      dataDeCima = true
    }
    if (d.iso) anterior = d.iso
    if (data && !dataDeCima) {
      const ano = Number(data.slice(0, 4))
      anosContados.set(ano, (anosContados.get(ano) ?? 0) + 1)
      const f = datasDoAno.get(ano)
      datasDoAno.set(
        ano,
        f
          ? { min: data < f.min ? data : f.min, max: data > f.max ? data : f.max }
          : { min: data, max: data }
      )
    }
    const totalCol = campos.get('total')
    const prod = numeroCel(col('producao'))
    const celProdKm = col('producao_km')
    const linha: LinhaLida = {
      linha: r,
      data,
      dataDeCima,
      dataTexto: d.texto,
      executor,
      servico,
      br: texto(col('br')),
      kmIni: kmI.v,
      kmFim: kmF.v,
      kmTexto,
      sentido: texto(col('sentido')),
      largura: numeroCel(col('largura')).v,
      larguraLado: {},
      areaLado: {},
      extensaoLado: [],
      comprimento: comp.v,
      espessura: numeroCel(col('espessura')).v,
      faixa: texto(col('faixa')),
      ponto: numeroCel(col('ponto')).v,
      producao: prod.v,
      producaoTexto: prod.texto,
      producaoDigitada: celProdKm && !ehFormula(celProdKm) ? numeroCel(celProdKm).v : null,
      qtd: numeroCel(col('qtd')).v,
      obs: texto(col('obs')),
      // célula mesclada com a de cima (as toneladas de um grupo de remendos): conta uma vez, na primeira linha
      toneladasReal: mescladaComACima(col('toneladas_real'))
        ? null
        : numeroCel(col('toneladas_real')).v,
      totalOriginal: null,
      metragemOriginal: numeroCel(col('metragem')).v
    }
    const lcc = campos.get('largura_cc')
    if (lcc) {
      const w = numeroCel(rowAtual.getCell(lcc)).v
      if (w != null) linha.larguraLado.CC = w
    }
    for (const l of larguraLado) {
      const w = numeroCel(rowAtual.getCell(l.col)).v
      if (w != null) linha.larguraLado[l.lado] = w
    }
    for (const l of areaLado) linha.areaLado[l.lado] = numeroCel(rowAtual.getCell(l.col)).v
    if (layout === 'extensao_lados')
      for (const l of lados)
        linha.extensaoLado.push({
          lado: l.lado,
          titulo: l.titulo,
          valor: numeroCel(rowAtual.getCell(l.col)).v
        })
    // o total da linha como a planilha calculou
    // fórmula sem valor gravado (a planilha não recalculou) conta como zero
    const celTot = totalCol ? rowAtual.getCell(totalCol) : null
    const tot = celTot ? (numeroCel(celTot).v ?? (celTot.formula ? 0 : null)) : null
    linha.totalOriginal =
      layout === 'extensao'
        ? numeroCel(col('producao_km')).v
        : layout === 'dimensoes'
          ? numeroCel(col('toneladas')).v
          : layout === 'ponto'
            ? linha.ponto
            : layout === 'contagem'
              ? linha.qtd
              : tot
    base.linhas.push(linha)
  }
  // o ano da maior parte das datas da aba (para achar ano digitado errado)
  let anoComum = 0
  let n = 0
  for (const [a, c] of anosContados) if (c > n) [anoComum, n] = [a, c]
  base.anoComum = anoComum
  base.periodo = datasDoAno.get(anoComum) ?? null
  // total que não alcança os dados (SUM/SUBTOTAL até uma linha antes da última)
  const ultimaDados = base.linhas.length ? base.linhas[base.linhas.length - 1]!.linha : 0
  const totaisDe = [base.linhaDeTotais, ...Array.from({ length: hr - 1 }, (_, i) => i + 1)].filter(
    (x): x is number => !!x
  )
  for (const r of totaisDe)
    for (let c = 1; c <= ultimaCol; c++) {
      const f = ws.getRow(r).getCell(c).formula
      const m = f ? /(?:SUM|SUBTOTAL)\([^)]*?[A-Z]+\d+:[A-Z]+(\d+)\)/i.exec(f) : null
      if (m && Number(m[1]) < ultimaDados)
        base.avisos.push(
          `O total em ${letra(c)}${r} (=${f}) soma só até a linha ${m[1]}, mas os dados vão até a ${ultimaDados}.`
        )
    }
  return base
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

// ── Etapa 2: associação e montagem ─────────────────────────────────────────────────────────────────────────

export interface ServicoCadastro {
  item_orcamentario_id: string
  descricao: string
  /** o nome do serviço na frente, quando a planilha usa outro */
  rotulo?: string | null
  unidade?: string | null
  modo_medicao: ModoMedicao
  medida_fator: number
  controla_material?: boolean
  material_recurso_id?: string | null
  material_unidade?: string | null
}

export interface FrenteCadastro {
  id: string
  nome: string
  layout: FrenteLayout
  executor: 'equipe' | 'equipamento'
  servicos: ServicoCadastro[]
}

export interface LocalCadastro extends NumeracaoLocal {
  id: string
  nome: string
  tipo: 'eixo' | 'area'
  comprimento_m: number | null
  lado_rotulos: LadoRotulos | null
}

export interface CadastroImportacao {
  frentes: FrenteCadastro[]
  locais: LocalCadastro[]
  equipes: { id: string; nome: string }[]
  equipamentos: { id: string; apelido: string; equipe_id?: string | null }[]
}

/** Associações confirmadas na prévia. */
export interface Mapeamento {
  /** nome da aba → frente (null = a aba não entra) */
  abas: Record<string, string | null>
  /** texto da BR → local */
  locais: Record<string, string | null>
  /** `${frente_id}::${chave da descrição}` → serviço (null = as linhas não entram) */
  servicos: Record<string, string | null>
  /** chave do nome (chaveNome) → 'equipe:<id>' | 'equipamento:<id>' | null (sem executor) */
  executores: Record<string, string | null>
  /** nome da aba → a equipe ou o equipamento das linhas que não dizem ('equipe:<id>' | 'equipamento:<id>') */
  executorPadrao?: Record<string, string | null>
}

export const chaveServico = (frenteId: string, textoServico: string | null): string =>
  `${frenteId}::${normalizar(textoServico)}`

const abasValidas = (abas: readonly AbaLida[]): AbaLida[] =>
  abas.filter((a) => a.layout && !a.ignorada)

/** Sugestão de associações: pelo nome da aba, o número da BR, a descrição e o nome do executor. */
export function sugerirMapeamento(abas: readonly AbaLida[], cad: CadastroImportacao): Mapeamento {
  const m: Mapeamento = { abas: {}, locais: {}, servicos: {}, executores: {} }
  for (const a of abasValidas(abas)) {
    const n = normalizar(a.nome)
    const f =
      cad.frentes.find((x) => normalizar(x.nome) === n) ??
      cad.frentes.find(
        (x) => n.length >= 4 && (normalizar(x.nome).includes(n) || n.includes(normalizar(x.nome)))
      )
    m.abas[a.nome] = f?.id ?? null
  }
  for (const a of abasValidas(abas))
    for (const l of a.linhas) {
      if (l.br != null && !(l.br in m.locais))
        m.locais[l.br] = localDaBr(l.br, cad.locais)?.id ?? null
      if (l.executor) {
        const k = chaveNome(l.executor)
        if (!(k in m.executores)) m.executores[k] = executorDoNome(l.executor, cad)
      }
      const fId = m.abas[a.nome]
      const f = cad.frentes.find((x) => x.id === fId)
      if (f) {
        const k = chaveServico(f.id, l.servico)
        if (!(k in m.servicos))
          m.servicos[k] = servicoDaDescricao(l.servico, f)?.item_orcamentario_id ?? null
      }
    }
  return m
}

/** Completa o mapeamento de serviços depois que a prévia troca a frente de uma aba. */
export function completarServicos(
  abas: readonly AbaLida[],
  cad: CadastroImportacao,
  m: Mapeamento
): Mapeamento {
  const servicos = { ...m.servicos }
  for (const a of abasValidas(abas)) {
    const f = cad.frentes.find((x) => x.id === m.abas[a.nome])
    if (!f) continue
    for (const l of a.linhas) {
      const k = chaveServico(f.id, l.servico)
      if (!(k in servicos))
        servicos[k] = servicoDaDescricao(l.servico, f)?.item_orcamentario_id ?? null
    }
  }
  return { ...m, servicos }
}

export function localDaBr(br: string, locais: readonly LocalCadastro[]): LocalCadastro | null {
  const eixos = locais.filter((l) => l.tipo === 'eixo')
  const n = Number(String(br).replace(/\D+/g, ''))
  if (Number.isFinite(n) && /\d/.test(br)) return eixos.find((l) => brDoLocal(l.nome) === n) ?? null
  return eixos.find((l) => normalizar(l.nome) === normalizar(br)) ?? null
}

export function executorDoNome(nome: string, cad: CadastroImportacao): string | null {
  const k = chaveNome(nome)
  if (!k) return null
  const eq = cad.equipamentos.find((e) => chaveNome(e.apelido) === k)
  if (eq) return `equipamento:${eq.id}`
  const equipe = cad.equipes.find((e) => chaveNome(e.nome) === k)
  return equipe ? `equipe:${equipe.id}` : null
}

export function servicoDaDescricao(desc: string | null, f: FrenteCadastro): ServicoCadastro | null {
  if (f.servicos.length === 0) return null
  const n = normalizar(desc)
  if (!n) return f.servicos[0]!
  const nomes = (s: ServicoCadastro): string[] =>
    [normalizar(s.rotulo), normalizar(s.descricao)].filter(Boolean)
  return (
    f.servicos.find((s) => nomes(s).includes(n)) ??
    f.servicos.find((s) => nomes(s).some((x) => x.startsWith(n) || n.startsWith(x))) ??
    (f.servicos.length === 1 && f.layout === 'area_lado' ? f.servicos[0]! : null)
  )
}

/** Um lançamento que a importação monta (um por lado da linha). */
export interface LancamentoImportado {
  aba: string
  linha: number
  frente_id: string | null
  lado: Lado | null
  data: string | null
  servico: string | null
  executor: string | null
  local: string | null
  kmIni: number | null
  kmFim: number | null
  /** a medida em texto, para a prévia ("1.000 m × 4,00 m") */
  medida: string
  /** na unidade do serviço, como o banco calcula; null quando a linha tem erro */
  quantidade: number | null
  unidade: string | null
  /** na unidade do total da aba (ha, km, t, m, un), para conferir com a planilha */
  quantidadeAba: number | null
  /** o que a planilha calculou para este lado (ou a linha, quando ela não separa por lado) */
  original: number | null
  erros: string[]
  avisos: string[]
  /** linha que não entra, sem ser erro (serviço marcado para não importar) */
  pular: boolean
  /** o registro de `producao_salvar` (sem obra_id) */
  registro: Record<string, unknown> | null
}

export interface TotalAba {
  aba: string
  frente_id: string | null
  layout: FrenteLayout
  unidade: string
  linhas: number
  lancamentos: number
  recusados: number
  /** a soma da coluna de total da planilha, como ela calculou */
  totalPlanilha: number
  /** a soma recalculada dos lançamentos que entram */
  totalInfraWork: number
  /** o que a planilha soma nas linhas recusadas ou fora da importação */
  totalRecusado: number
}

export interface ResultadoImportacao {
  lancamentos: LancamentoImportado[]
  totais: TotalAba[]
  avisosGerais: string[]
}

export interface OpcoesMontagem {
  /** AAAA-MM-DD de hoje: data depois dela é recusada */
  hojeISO: string
}

const arred = (v: number, casas: number): number => {
  const f = 10 ** casas
  return Math.round(v * f) / f
}

/** Data a mais de 60 dias do período das demais datas da aba. */
function foraDoPeriodo(iso: string, periodo: { min: string; max: string } | null): boolean {
  if (!periodo) return false
  const t = Date.parse(iso)
  return t < Date.parse(periodo.min) - 60 * DIA_MS || t > Date.parse(periodo.max) + 60 * DIA_MS
}

const UNID_LAYOUT_TXT: Record<string, string> = { ha: 'ha', km: 'km', m: 'm', t: 't', un: 'un' }

/** Monta os lançamentos (etapa 2). */
export function montarImportacao(
  abas: readonly AbaLida[],
  cad: CadastroImportacao,
  mapa: Mapeamento,
  opcoes: OpcoesMontagem
): ResultadoImportacao {
  const lancamentos: LancamentoImportado[] = []
  const totais: TotalAba[] = []
  const avisosGerais: string[] = []
  for (const a of abas) {
    if (a.ignorada || !a.layout) {
      avisosGerais.push(
        `Aba "${a.nome}" fora da importação: ${a.ignorada ?? 'layout não reconhecido.'}`
      )
      continue
    }
    const frente = cad.frentes.find((f) => f.id === mapa.abas[a.nome]) ?? null
    const unidadeAba = UNIDADE_DO_TOTAL[a.layout]
    const total: TotalAba = {
      aba: a.nome,
      frente_id: frente?.id ?? null,
      layout: a.layout,
      unidade: UNID_LAYOUT_TXT[unidadeAba] ?? unidadeAba,
      linhas: a.linhas.length,
      lancamentos: 0,
      recusados: 0,
      totalPlanilha: 0,
      totalInfraWork: 0,
      totalRecusado: 0
    }
    totais.push(total)
    if (!frente) {
      avisosGerais.push(`Aba "${a.nome}" sem frente associada: não entra.`)
      for (const l of a.linhas) total.totalPlanilha += Number(l.totalOriginal ?? 0)
      total.totalRecusado = total.totalPlanilha
      continue
    }
    if (frente.layout !== a.layout)
      avisosGerais.push(
        `Aba "${a.nome}": o layout da planilha (${LAYOUTS[a.layout].exemplo}) é diferente do da frente "${frente.nome}" (${LAYOUTS[frente.layout].exemplo}).`
      )
    for (const aviso of a.avisos) avisosGerais.push(`Aba "${a.nome}": ${aviso}`)
    // aba com nome de uma equipe e lançamentos de outra
    const eqNome = /\bEQ\.?\s*\d+/i.exec(a.nome)?.[0]
    if (eqNome) {
      const k = chaveNome(eqNome)
      const outros = [
        ...new Set(
          a.linhas.map((l) => l.executor).filter((x): x is string => !!x && chaveNome(x) !== k)
        )
      ]
      if (outros.length)
        avisosGerais.push(
          `Aba "${a.nome}": o nome fala em ${eqNome}, mas os lançamentos são de ${outros.join(', ')}; vale a equipe de cada linha.`
        )
    }
    for (const l of a.linhas) {
      const { lancamentos: doLinha, totalLinha } = montarLinha(a, l, frente, cad, mapa, opcoes)
      total.totalPlanilha += Number(totalLinha ?? 0)
      let recusada = doLinha.length === 0
      if (recusada) total.totalRecusado += Number(totalLinha ?? 0)
      for (const x of doLinha) {
        lancamentos.push(x)
        if (x.erros.length || x.pular) {
          recusada = true
          // o que a planilha conta no lado (ou na linha) que não entra
          total.totalRecusado += Number(x.original ?? 0)
        } else {
          total.lancamentos++
          total.totalInfraWork += Number(x.quantidadeAba ?? 0)
        }
      }
      if (recusada) total.recusados++
    }
    total.totalPlanilha = arred(total.totalPlanilha, 6)
    total.totalInfraWork = arred(total.totalInfraWork, 6)
    total.totalRecusado = arred(total.totalRecusado, 6)
  }
  return { lancamentos, totais, avisosGerais }
}

/** Os lançamentos de uma linha da planilha e o total dela na unidade da aba (o que a planilha conta na linha). */
function montarLinha(
  a: AbaLida,
  l: LinhaLida,
  frente: FrenteCadastro,
  cad: CadastroImportacao,
  mapa: Mapeamento,
  opcoes: OpcoesMontagem
): { lancamentos: LancamentoImportado[]; totalLinha: number | null } {
  const layout = a.layout!
  const erros: string[] = []
  const avisos: string[] = []
  let pular = false

  // data
  if (!l.data) erros.push(l.dataTexto ? `Data "${l.dataTexto}" não reconhecida.` : 'Sem data.')
  else {
    if (l.dataDeCima) avisos.push(`Data em branco: vale a da linha de cima (${dataBR(l.data)}).`)
    const ano = Number(l.data.slice(0, 4))
    if (a.anoComum && ano !== a.anoComum && foraDoPeriodo(l.data, a.periodo))
      erros.push(
        `Ano ${ano} diferente do resto da aba (${a.anoComum}): confira a data (${dataBR(l.data)}).`
      )
    else if (l.data > opcoes.hojeISO) erros.push(`Data ${dataBR(l.data)} no futuro.`)
  }
  // serviço
  const kServ = chaveServico(frente.id, l.servico)
  const servId =
    kServ in mapa.servicos
      ? mapa.servicos[kServ]
      : servicoDaDescricao(l.servico, frente)?.item_orcamentario_id
  const servico = frente.servicos.find((s) => s.item_orcamentario_id === servId) ?? null
  if (!servico) {
    if (kServ in mapa.servicos && mapa.servicos[kServ] === null && l.servico) pular = true
    else
      erros.push(
        l.servico ? `Serviço "${l.servico}" sem associação na frente.` : 'A frente não tem serviço.'
      )
  }
  // executor
  let equipe_id: string | null = null
  let equipamento_id: string | null = null
  let executorNome: string | null = null
  if (l.executor) {
    const k = chaveNome(l.executor)
    const alvo = k in mapa.executores ? mapa.executores[k] : executorDoNome(l.executor, cad)
    if (alvo?.startsWith('equipamento:')) {
      equipamento_id = alvo.slice(12)
      const e = cad.equipamentos.find((x) => x.id === equipamento_id)
      executorNome = e?.apelido ?? null
    } else if (alvo?.startsWith('equipe:')) {
      equipe_id = alvo.slice(7)
      executorNome = cad.equipes.find((x) => x.id === equipe_id)?.nome ?? null
    }
    if (!executorNome)
      avisos.push(`"${l.executor}" não está cadastrado: o lançamento fica sem equipe.`)
    else if (executorNome.trim() !== l.executor.trim())
      avisos.push(`Nome fora do padrão: "${l.executor}" lido como "${executorNome}".`)
  } else {
    const padrao = mapa.executorPadrao?.[a.nome] ?? null
    if (padrao?.startsWith('equipamento:')) {
      equipamento_id = padrao.slice(12)
      executorNome = cad.equipamentos.find((x) => x.id === equipamento_id)?.apelido ?? null
    } else if (padrao?.startsWith('equipe:')) {
      equipe_id = padrao.slice(7)
      executorNome = cad.equipes.find((x) => x.id === equipe_id)?.nome ?? null
    } else if (a.temExecutor) avisos.push('Sem equipe.')
  }
  if (frente.executor === 'equipamento' && !equipamento_id && !equipe_id)
    erros.push(
      `A frente "${frente.nome}" lança por equipamento: a linha não tem trator nem equipe.`
    )

  // local
  const localId =
    l.br != null
      ? l.br in mapa.locais
        ? mapa.locais[l.br]
        : localDaBr(l.br, cad.locais)?.id
      : null
  const local = cad.locais.find((x) => x.id === localId) ?? null
  if (!l.br) erros.push('Sem a rodovia (BR).')
  else if (!local) erros.push(`Rodovia "${l.br}" sem local associado.`)
  // km
  for (const t of l.kmTexto)
    avisos.push(
      `Km em texto ("${t}"): lido como ${fmt(Number(t.replace(/\./g, '').replace(',', '.')) || 0, 3)}.`
    )
  // faixa (km inicial ≠ final) só no serviço medido por extensão; o de contagem aceita o ponto
  const precisaFaixa =
    layout !== 'dimensoes' &&
    layout !== 'contagem' &&
    layout !== 'ponto' &&
    (servico?.modo_medicao ?? 'extensao') !== 'contagem'
  if (l.kmIni == null) erros.push('Sem o km inicial.')
  else if (precisaFaixa && l.kmFim == null) erros.push('Sem o km final.')
  if (l.kmIni != null && l.kmFim != null && l.kmFim < l.kmIni && precisaFaixa)
    avisos.push('Km final menor que o inicial: a extensão é a diferença (sentido decrescente).')
  let posIni: number | null = null
  let posFim: number | null = null
  if (local && l.kmIni != null) {
    const comp = Number(local.comprimento_m ?? 0)
    const dentro = (p: number): boolean => p >= -0.005 && p <= comp + 0.005
    const kmA = kmDaPosicao(0, local)
    const kmB = kmDaPosicao(comp, local)
    const faixaTxt = `km ${fmt(Math.min(kmA, kmB), 3)} a ${fmt(Math.max(kmA, kmB), 3)}`
    posIni = posicaoDoKm(l.kmIni, local)
    if (!dentro(posIni))
      erros.push(`Km ${fmt(l.kmIni, 3)} fora do local ${local.nome} (${faixaTxt}).`)
    if (l.kmFim != null && layout !== 'dimensoes') {
      posFim = posicaoDoKm(l.kmFim, local)
      if (!dentro(posFim))
        erros.push(`Km ${fmt(l.kmFim, 3)} fora do local ${local.nome} (${faixaTxt}).`)
      if (precisaFaixa && Math.abs(posFim - posIni) < 0.0005)
        erros.push('Km inicial igual ao final: extensão zero.')
    }
    posIni = Math.min(Math.max(posIni, 0), comp)
    if (posFim != null) posFim = Math.min(Math.max(posFim, 0), comp)
  }

  // lados
  let lados: Lado[] = []
  if (layout === 'area_tres_lados') {
    lados = (['LD', 'CC', 'LE'] as Lado[]).filter((x) => Number(l.larguraLado[x] ?? 0) > 0)
    const doSentido = ladosDoSentido(l.sentido, local?.lado_rotulos)
    if (doSentido && lados.length && doSentido.join() !== lados.join())
      avisos.push(
        `Sentido "${l.sentido}", mas a largura está em outro lado: vale a coluna da largura.`
      )
    if (!lados.length) erros.push('Sem largura em nenhum lado.')
  } else {
    const ls = ladosDoSentido(l.sentido, local?.lado_rotulos)
    if (!l.sentido) erros.push('Sem o sentido (lado).')
    else if (!ls) erros.push(`Sentido "${l.sentido}" não reconhecido.`)
    else lados = ls
    if (lados.length > 1 && layout === 'dimensoes') {
      avisos.push(`Sentido "${l.sentido}" com mais de um lado: vale o primeiro.`)
      lados = [lados[0]!]
    }
    if (lados.length > 1 && (layout === 'extensao' || layout === 'extensao_lados'))
      avisos.push(
        `Sentido "${l.sentido}": um lançamento por lado; a planilha conta a extensão uma vez, o sistema conta em cada lado.`
      )
    // área num lado que o sentido não diz (a fórmula do lado ficou na linha): vale o sentido
    if (layout === 'area_lado' && lados.length)
      for (const x of ['LD', 'CC', 'LE'] as Lado[])
        if (!lados.includes(x) && Number(l.areaLado[x] ?? 0) > 0)
          avisos.push(
            `A planilha soma ${fmt(Number(l.areaLado[x]), 4)} ha no lado ${x}, que o sentido "${l.sentido}" não diz: vale o sentido.`
          )
  }
  if (local && lados.length && local.lado_rotulos)
    for (const x of lados)
      if (!local.lado_rotulos[x]) erros.push(`O local ${local.nome} não tem o lado ${x}.`)

  // chuva e material
  const chuva = /chuva/i.test(l.obs ?? '')
  const obs = l.obs
  if (
    l.producaoTexto &&
    layout === 'ponto' &&
    l.producao != null &&
    !/^\d+([.,]\d+)?$/.test(l.producaoTexto)
  )
    avisos.push(`Produção em texto ("${l.producaoTexto}"): lida como ${fmt(l.producao)} m.`)

  const base = {
    aba: a.nome,
    linha: l.linha,
    frente_id: frente.id,
    data: l.data,
    servico: servico ? (servico.rotulo ?? servico.descricao) : l.servico,
    executor: executorNome ?? l.executor,
    local: local?.nome ?? l.br,
    kmIni: l.kmIni,
    kmFim: l.kmFim,
    unidade: servico?.unidade ?? null
  }
  const ladosParaMontar: (Lado | null)[] = lados.length ? lados : [null]
  const modo: ModoMedicao = servico?.modo_medicao ?? 'quantidade'
  // serviço por contagem numa aba de extensão com a quantidade digitada na coluna de produção (a exportação do
  // InfraWork escreve assim): a quantidade vem dali e o total da linha, em km, é a extensão dos km
  const contagemNaProducao =
    layout === 'extensao' &&
    modo === 'contagem' &&
    l.producaoDigitada != null &&
    l.producaoDigitada > 0
  const totalLinha = contagemNaProducao
    ? l.kmIni != null && l.kmFim != null
      ? arred(Math.abs(l.kmFim - l.kmIni), 6)
      : 0
    : l.totalOriginal
  const res = ladosParaMontar.map((lado, i) => {
    const errosLado = [...erros]
    const avisosLado =
      i === 0
        ? [...avisos]
        : avisos.filter((x) => !/^Km em texto|^Data em branco|^Nome fora/.test(x))
    let largura: number | null = null
    if (layout === 'area_lado') {
      if (lado === 'CC') largura = l.largura
      else if (lado) {
        largura = a.larguraLinha2[lado] ?? l.largura
        if (
          l.largura != null &&
          a.larguraLinha2[lado] != null &&
          Math.abs(l.largura - a.larguraLinha2[lado]!) > 1e-9 &&
          lados.length === 1
        )
          avisosLado.push(
            `Largura ${fmt(l.largura)} m na coluna Largura não entra no lado: a planilha mede o lado com ${fmt(a.larguraLinha2[lado]!)} m (linha 2).`
          )
      }
      if (largura == null || largura <= 0)
        errosLado.push(lado === 'CC' ? 'Sem a largura do canteiro.' : 'Sem a largura do lado.')
    } else if (layout === 'area_tres_lados') largura = lado ? (l.larguraLado[lado] ?? null) : null
    else if (layout === 'dimensoes') largura = l.largura

    // medida e quantidade
    let quantidadeDigitada: number | null = null
    if (layout === 'contagem') quantidadeDigitada = l.qtd
    else if (layout === 'ponto') quantidadeDigitada = l.ponto ?? 1
    else if (contagemNaProducao) quantidadeDigitada = l.producaoDigitada
    else if (modo === 'contagem') {
      // serviço por contagem numa aba de extensão (poda, sepultamento) sem a quantidade: uma ocorrência por linha
      quantidadeDigitada = 1
      if (i === 0) avisosLado.push('Serviço por contagem: uma ocorrência por linha (1 un).')
    }
    if ((layout === 'contagem' || layout === 'ponto') && quantidadeDigitada == null)
      errosLado.push('Sem a quantidade.')
    if (
      layout === 'dimensoes' &&
      (l.comprimento == null || l.largura == null || l.espessura == null)
    )
      errosLado.push('Falta comprimento, largura ou espessura.')
    if (servico && modo === 'quantidade')
      errosLado.push(
        `O serviço "${servico.descricao}" não tem forma de medir: ajuste na Parametrização.`
      )
    const r = servico
      ? calcularMedida({
          modo,
          fator: servico.medida_fator,
          posicao_inicio_m: posIni,
          posicao_fim_m: layout === 'dimensoes' ? null : (posFim ?? posIni),
          comprimento_m: layout === 'dimensoes' ? l.comprimento : null,
          largura_m: largura,
          espessura_m: l.espessura,
          quantidade: quantidadeDigitada
        })
      : null
    const quantidade = r?.quantidade ?? null
    // na unidade da aba
    const metragem = posIni != null && posFim != null ? Math.abs(posFim - posIni) : null
    let quantidadeAba: number | null = null
    // o que a planilha calculou para este lado (quando ela separa por lado); senão vale a linha inteira
    let originalLado: number | null | undefined
    switch (layout) {
      case 'area_lado':
      case 'area_tres_lados':
        quantidadeAba = metragem != null && largura ? arred((metragem * largura) / 10000, 6) : null
        if (lado && lado in l.areaLado) originalLado = l.areaLado[lado] ?? 0
        break
      case 'extensao':
        quantidadeAba = metragem != null ? arred(metragem / 1000, 6) : null
        break
      case 'extensao_lados': {
        quantidadeAba = metragem
        const nome = lado ? local?.lado_rotulos?.[lado] : null
        const col = l.extensaoLado.find((x) => nome && normalizar(x.titulo) === normalizar(nome))
        if (col) originalLado = col.valor ?? 0
        break
      }
      case 'dimensoes':
        quantidadeAba =
          l.comprimento != null && l.largura != null && l.espessura != null
            ? arred(
                l.comprimento * l.largura * l.espessura * Number(servico?.medida_fator ?? 2.4),
                6
              )
            : null
        break
      case 'ponto':
      case 'contagem':
        quantidadeAba = quantidadeDigitada
        break
    }
    const original = originalLado !== undefined ? originalLado : i === 0 ? totalLinha : 0
    if (!errosLado.length && !pular && originalLado != null && quantidadeAba != null)
      compararComPlanilha(avisosLado, a, l, lado, originalLado, quantidadeAba)
    if (!errosLado.length && !pular && l.toneladasReal != null && l.toneladasReal > 200)
      avisosLado.push(
        `Toneladas real ${fmt(l.toneladasReal)} fora de escala: confira a unidade na planilha.`
      )

    const medida =
      layout === 'dimensoes'
        ? `${fmt(l.comprimento ?? 0)} × ${fmt(l.largura ?? 0)} × ${fmt(l.espessura ?? 0, 3)} m`
        : layout === 'contagem' || layout === 'ponto'
          ? `${fmt(quantidadeDigitada ?? 0)}${l.producao != null ? ` · ${fmt(l.producao)} m` : ''}`
          : contagemNaProducao
            ? `${fmt(quantidadeDigitada ?? 0)} ${servico?.unidade ?? 'un'}${metragem ? ` · ${fmt(metragem, 1)} m` : ''}`
            : `${metragem != null ? fmt(metragem, 1) : '—'} m${largura ? ` × ${fmt(largura)} m` : ''}`

    const ok = !errosLado.length && !pular && servico && local && l.data && posIni != null
    const registro: Record<string, unknown> | null = ok
      ? {
          data: l.data,
          item_orcamentario_id: servico.item_orcamentario_id,
          equipe_id,
          equipamento_id,
          encarregado_id: null,
          quantidade: quantidadeDigitada ?? quantidade ?? 0,
          trecho_id: local.id,
          posicao_inicio_m: posIni,
          posicao_fim_m: layout === 'dimensoes' ? null : (posFim ?? posIni),
          estaca_inicial: l.kmIni != null ? textoDoKm(l.kmIni) : null,
          estaca_final: l.kmFim != null && layout !== 'dimensoes' ? textoDoKm(l.kmFim) : null,
          frente_id: frente.id,
          lado,
          faixa: layout === 'dimensoes' ? (l.faixa?.slice(0, 20) ?? null) : null,
          comprimento_m:
            layout === 'dimensoes' ? l.comprimento : layout === 'ponto' ? l.producao : null,
          largura_m:
            layout === 'area_lado' || layout === 'area_tres_lados' || layout === 'dimensoes'
              ? largura
              : null,
          espessura_m: layout === 'dimensoes' ? l.espessura : null,
          chuva,
          obs,
          ...(layout === 'dimensoes' && l.toneladasReal != null && i === 0
            ? {
                materiais: [
                  {
                    nome: servico.controla_material ? '' : 'Toneladas reais',
                    quantidade: l.toneladasReal,
                    unidade: servico.controla_material ? (servico.material_unidade ?? 't') : 't',
                    recurso_id: servico.controla_material
                      ? (servico.material_recurso_id ?? null)
                      : null
                  }
                ]
              }
            : {})
        }
      : null
    return {
      ...base,
      lado,
      medida,
      quantidade: ok ? quantidade : null,
      quantidadeAba: ok ? quantidadeAba : null,
      original,
      erros: errosLado,
      avisos: avisosLado,
      pular,
      registro,
      porLado: originalLado !== undefined
    }
  })
  // planilha que não separa por lado: compara a linha inteira (a soma dos lados) com o total da linha
  const todosOk =
    res.length > 0 && res.every((x) => !x.erros.length && !x.pular && x.quantidadeAba != null)
  if (
    todosOk &&
    !res.some((x) => x.porLado) &&
    totalLinha != null &&
    !(layout === 'extensao' && res.length > 1)
  )
    compararComPlanilha(
      res[0]!.avisos,
      a,
      l,
      null,
      totalLinha,
      res.reduce((s0, x) => s0 + Number(x.quantidadeAba ?? 0), 0)
    )
  return { lancamentos: res.map(({ porLado: _porLado, ...x }) => x), totalLinha }
}

function compararComPlanilha(
  avisos: string[],
  a: AbaLida,
  l: LinhaLida,
  lado: Lado | null,
  original: number,
  calc: number
): void {
  const u = UNIDADE_DO_TOTAL[a.layout!]
  const tol = u === 'ha' ? 0.0001 : u === 'm' ? 0.01 : 0.0005
  if (Math.abs(original - calc) > tol)
    avisos.push(
      `A planilha dá ${fmt(original, 4)} ${u}; o sistema calcula ${fmt(calc, 4)} ${u}${motivoDiferenca(a, l, lado, original, calc)}.`
    )
}

/** O motivo provável de a planilha dar outro número (para a prévia dizer). */
function motivoDiferenca(
  a: AbaLida,
  l: LinhaLida,
  lado: Lado | null,
  original: number,
  calc: number
): string {
  if (original === 0 && calc > 0) return ' (a fórmula da planilha aponta para uma célula vazia)'
  if (
    a.layout === 'area_tres_lados' &&
    a.cabecalhoEmLinhas > 1 &&
    Math.abs(original * 1000 - calc) < 0.001 * Math.max(1, calc)
  )
    return ' (a fórmula da planilha usa o km sem converter em metros)'
  if (l.metragemOriginal != null && l.kmIni != null && l.kmFim != null) {
    const certa = Math.abs(l.kmFim - l.kmIni) * 1000
    if (Math.abs(l.metragemOriginal - certa) > 0.01)
      return ` (a metragem da planilha é ${fmt(l.metragemOriginal, 2)} m, a diferença dos km dá ${fmt(certa, 2)} m)`
  }
  if (lado && a.layout === 'area_lado') return ' (a fórmula da planilha usa outra largura)'
  return ''
}

/** Os registros de `producao_salvar` dos lançamentos válidos. */
export function registrosDaImportacao(
  r: ResultadoImportacao,
  obraId: string
): Record<string, unknown>[] {
  return r.lancamentos
    .filter((x) => x.registro && !x.erros.length && !x.pular)
    .map((x) => ({ obra_id: obraId, ...x.registro! }))
}

export { LAYOUTS }
