/**
 * A programação da semana no formato que vai ao centro de operação do cliente (o cronograma semanal que a
 * sinalização usa): uma aba, o título com a semana, e uma seção por frente de serviço com o título da frente e o
 * cabeçalho RODOVIA | KM INICIAL | KM FINAL | SENTIDO | AREA | INTERDIÇÃO | OBS. (como no cronograma do cliente); à
 * esquerda da tabela, a coluna do executor (equipamento ou equipe), mesclada quando o mesmo executor tem itens
 * seguidos. O visual também é o do cronograma: Calibri 11, título da frente em 14 negrito, cabeçalho em negrito no
 * cinza, tudo centralizado e com borda fina.
 *
 * Valores: a rodovia é o número do local ("BR-060" → 60; sem número, o nome); o km na numeração do local, na ordem do
 * trabalho (km 393,6 → 385), com 3 casas; o sentido pelos nomes dos lados no local ("SUL/NORTE"); área e interdição
 * em caixa alta; a observação como foi digitada, seguida da demanda que o item atende e dos dias quando não é a
 * semana toda ("TREVO · TRO 23112026 · SEG A QUA").
 *
 * `lerPlanilhaProgramacao` faz o caminho de volta (o teste de ida e volta e uma futura importação). Sem React nem
 * Supabase: o web e o MCP usam o mesmo arquivo.
 */
import ExcelJS from 'exceljs'
import { brDoLocal, ladosDoSentido, sentidoDosLados } from '@/lib/xlsx/conserva/layouts'
import type { Lado, LadoRotulos } from '@/types/conserva'
import type { DiaSemana } from '@/types/programacao'
import { diasDoTexto, textoDosDias } from './dias'
import { nomeDoSistema } from '@/lib/marca/local'

/** Um item da semana como a planilha precisa (as colunas de `vw_programacao_item_execucao` + os lados do local). */
export interface ItemPlanilhaProgramacao {
  frente_id: string
  frente_nome: string
  frente_ordem?: number | null
  ordem: number
  /** apelido do equipamento ou nome da equipe; null = a frente toda */
  executor_nome: string | null
  trecho_nome: string
  /** os nomes dos lados no local ("Sul", "Norte") */
  lado_rotulos: LadoRotulos | null
  lados: readonly Lado[]
  km_inicial: number | null
  km_final: number | null
  dias: readonly number[]
  area: string | null
  interdicao: string | null
  obs: string | null
  /** "TRO" */
  demanda_tipo?: string | null
  demanda_numero?: string | null
}

/** Uma linha da tabela de uma frente. */
export interface LinhaProgramacao {
  executor: string | null
  rodovia: number | string | null
  km_inicial: number | null
  km_final: number | null
  sentido: string | null
  area: string | null
  interdicao: string | null
  obs: string | null
}

export interface SecaoProgramacao {
  frente: string
  linhas: LinhaProgramacao[]
}

export const COLUNAS_PROGRAMACAO = [
  'RODOVIA',
  'KM INICIAL',
  'KM FINAL',
  'SENTIDO',
  'AREA',
  'INTERDIÇÃO',
  'OBS.'
] as const

const SEP = ' · '
const alta = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim()
  return t ? t.toLocaleUpperCase('pt-BR') : null
}

/** A observação da planilha: a digitada, a demanda e os dias (quando não é a semana toda). */
export function obsDaPlanilha(
  i: Pick<ItemPlanilhaProgramacao, 'obs' | 'dias' | 'demanda_tipo' | 'demanda_numero'>
): string | null {
  const partes = [
    (i.obs ?? '').trim() || null,
    i.demanda_numero ? `${i.demanda_tipo ?? 'Demanda'} ${i.demanda_numero}` : null,
    i.dias.length > 0 && i.dias.length < 7 ? textoDosDias(i.dias, 'alta') : null
  ].filter((x): x is string => !!x)
  return partes.length ? partes.join(SEP) : null
}

/** As seções (uma por frente, na ordem da frente) e as linhas (na ordem dos itens). */
export function secoesDaProgramacao(itens: readonly ItemPlanilhaProgramacao[]): SecaoProgramacao[] {
  const ordenados = [...itens].sort(
    (a, b) =>
      (a.frente_ordem ?? 0) - (b.frente_ordem ?? 0) ||
      a.frente_nome.localeCompare(b.frente_nome, 'pt-BR') ||
      a.ordem - b.ordem
  )
  const out: SecaoProgramacao[] = []
  const porFrente = new Map<string, SecaoProgramacao>()
  for (const i of ordenados) {
    let s = porFrente.get(i.frente_id)
    if (!s) {
      s = { frente: i.frente_nome, linhas: [] }
      porFrente.set(i.frente_id, s)
      out.push(s)
    }
    const rod = brDoLocal(i.trecho_nome)
    s.linhas.push({
      executor: alta(i.executor_nome),
      rodovia: typeof rod === 'number' ? rod : alta(rod),
      km_inicial: i.km_inicial == null ? null : Number(i.km_inicial),
      km_final: i.km_final == null ? null : Number(i.km_final),
      sentido: i.lados.length ? sentidoDosLados(i.lados, i.lado_rotulos) : null,
      area: alta(i.area) ?? 'CONSERVAÇÃO',
      interdicao: alta(i.interdicao),
      obs: obsDaPlanilha(i)
    })
  }
  return out
}

const dma = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const somar = (d: string, n: number): string => {
  const x = new Date(`${d}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

/** "PROGRAMAÇÃO SEMANAL · SEMANA DE 07/12/2026 A 13/12/2026". */
export const tituloDaProgramacao = (inicio: string): string =>
  `PROGRAMAÇÃO SEMANAL${SEP}SEMANA DE ${dma(inicio)} A ${dma(somar(inicio, 6))}`

/** "Programação 6.509 semana 07-12-2026.xlsx". */
export function nomeDaProgramacao(obraCodigo: string, inicio: string): string {
  const limpo = (s: string): string =>
    s
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
  return `${limpo(`Programação ${obraCodigo} semana ${inicio.slice(8, 10)}-${inicio.slice(5, 7)}-${inicio.slice(0, 4)}`)}.xlsx`
}

// ── Estilo (o arquivo vai para fora do sistema: cores literais) ──────────────────────────────────────────────
const FONTE = 'Calibri'
const CINZA = 'FFD9D9D9'
const AZUL = 'FF1F3864'
const fino = { style: 'thin' as const, color: { argb: 'FF000000' } }
const BORDA: Partial<ExcelJS.Borders> = { top: fino, left: fino, bottom: fino, right: fino }
const CENTRO: Partial<ExcelJS.Alignment> = {
  vertical: 'middle',
  horizontal: 'center',
  wrapText: true
}
/** Colunas: A = executor; B…H = a tabela do centro de operação. */
const LARGURAS = [18, 10, 12, 12, 24, 16, 20, 46]
const PRIMEIRA = 2
const ULTIMA = PRIMEIRA + COLUNAS_PROGRAMACAO.length - 1

export interface PlanilhaProgramacaoEntrada {
  obra: { codigo: string; nome?: string | null }
  /** a segunda-feira */
  inicio: string
  itens: readonly ItemPlanilhaProgramacao[]
  /** situação da semana e quando foi gerada (linha de apoio do título) */
  situacao?: string | null
  geradaEm?: string | null
}

/** Monta a planilha (xlsx em bytes). */
export async function gerarPlanilhaProgramacao(e: PlanilhaProgramacaoEntrada): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook()
  wb.creator = nomeDoSistema()
  const ws = wb.addWorksheet('Programação', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
    }
  })
  ws.columns = LARGURAS.map((width) => ({ width }))

  // título
  ws.mergeCells(1, 1, 1, ULTIMA)
  const t = ws.getCell(1, 1)
  t.value = tituloDaProgramacao(e.inicio)
  t.font = { name: FONTE, bold: true, size: 14, color: { argb: AZUL } }
  t.alignment = { vertical: 'middle', horizontal: 'center' }
  ws.getRow(1).height = 24
  ws.mergeCells(2, 1, 2, ULTIMA)
  const sub = ws.getCell(2, 1)
  sub.value = [
    `Obra ${e.obra.codigo}${e.obra.nome ? ` ${e.obra.nome}` : ''}`,
    e.situacao ?? null,
    e.geradaEm ? `gerada em ${e.geradaEm}` : null
  ]
    .filter(Boolean)
    .join(SEP)
  sub.font = { name: FONTE, size: 10, color: { argb: 'FF595959' } }
  sub.alignment = { vertical: 'middle', horizontal: 'center' }

  let r = 4
  for (const s of secoesDaProgramacao(e.itens)) {
    // título da frente
    ws.mergeCells(r, PRIMEIRA, r, ULTIMA)
    const tf = ws.getCell(r, PRIMEIRA)
    tf.value = s.frente.toLocaleUpperCase('pt-BR')
    tf.font = { name: FONTE, bold: true, size: 14 }
    tf.alignment = CENTRO
    for (let c = PRIMEIRA; c <= ULTIMA; c++) ws.getCell(r, c).border = BORDA
    ws.getRow(r).height = 20
    r++
    // cabeçalho
    COLUNAS_PROGRAMACAO.forEach((titulo, k) => {
      const c = ws.getCell(r, PRIMEIRA + k)
      c.value = titulo
      c.font = { name: FONTE, bold: true, size: 11 }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CINZA } }
      c.alignment = CENTRO
      c.border = BORDA
    })
    r++
    // linhas; o executor mesclado nas linhas seguidas iguais
    let inicioGrupo = r
    s.linhas.forEach((l, k) => {
      const valores: (string | number | null)[] = [
        l.rodovia,
        l.km_inicial,
        l.km_final,
        l.sentido,
        l.area,
        l.interdicao,
        l.obs
      ]
      valores.forEach((v, j) => {
        const c = ws.getCell(r, PRIMEIRA + j)
        c.value = v
        c.font = { name: FONTE, size: 11 }
        c.alignment = CENTRO
        c.border = BORDA
        if (j === 1 || j === 2) c.numFmt = '#,##0.000'
      })
      const ex = ws.getCell(r, 1)
      ex.value = l.executor
      ex.font = { name: FONTE, size: 11 }
      ex.alignment = CENTRO
      ex.border = BORDA
      const proxima = s.linhas[k + 1]
      if (!proxima || proxima.executor !== l.executor || !l.executor) {
        if (r > inicioGrupo && l.executor) ws.mergeCells(inicioGrupo, 1, r, 1)
        inicioGrupo = r + 1
      }
      r++
    })
    r++
  }
  if (r === 4) {
    ws.mergeCells(4, PRIMEIRA, 4, ULTIMA)
    ws.getCell(4, PRIMEIRA).value = 'Sem itens programados na semana.'
  }
  ws.pageSetup.printArea = `A1:H${Math.max(r - 1, 4)}`
  return new Uint8Array(await wb.xlsx.writeBuffer())
}

// ── Caminho de volta ─────────────────────────────────────────────────────────────────────────────────────────

export interface LinhaLida extends LinhaProgramacao {
  /** a observação sem os dias */
  obs_texto: string | null
  /** os dias lidos do fim da observação (vazio = a semana toda) */
  dias: DiaSemana[]
  /** os lados pelo sentido (com os nomes dos lados dos locais) */
  lados: Lado[] | null
}

export interface ProgramacaoLida {
  /** a segunda-feira do título (AAAA-MM-DD) */
  inicio: string | null
  secoes: { frente: string; linhas: LinhaLida[] }[]
}

const texto = (v: ExcelJS.CellValue): string | null => {
  if (v == null) return null
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((x) => x.text).join('')
  if (typeof v === 'object' && 'result' in v) return v.result == null ? null : String(v.result)
  const s = String(v).trim()
  return s ? s : null
}
const numero = (v: ExcelJS.CellValue): number | null => {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const t = texto(v)
  if (!t) return null
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Lê a planilha gerada por `gerarPlanilhaProgramacao`: a semana do título e, por seção, as linhas. `rotulos` são os
 * nomes dos lados dos locais (para o sentido virar lados).
 */
export async function lerPlanilhaProgramacao(
  buf: ArrayBuffer | Uint8Array,
  rotulos: readonly (LadoRotulos | null)[] = []
): Promise<ProgramacaoLida> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(
    buf instanceof Uint8Array
      ? (buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer)
      : buf
  )
  const ws = wb.worksheets[0]
  if (!ws) return { inicio: null, secoes: [] }
  const tit = texto(ws.getCell(1, 1).value) ?? ''
  const m = /SEMANA DE (\d{2})\/(\d{2})\/(\d{4})/i.exec(tit)
  const inicio = m ? `${m[3]}-${m[2]}-${m[1]}` : null
  const secoes: ProgramacaoLida['secoes'] = []
  let atual: ProgramacaoLida['secoes'][number] | null = null
  const ladosDe = (sentido: string | null): Lado[] | null => {
    if (!sentido) return null
    for (const r of rotulos) {
      const l = ladosDoSentido(sentido, r)
      if (l) return l
    }
    return ladosDoSentido(sentido, null)
  }
  for (let r = 3; r <= ws.rowCount; r++) {
    const b = texto(ws.getCell(r, PRIMEIRA).value)
    if (b && b.toUpperCase() === COLUNAS_PROGRAMACAO[0]) {
      // a linha de cima é o título da frente
      const frente = texto(ws.getCell(r - 1, PRIMEIRA).value) ?? ''
      atual = { frente, linhas: [] }
      secoes.push(atual)
      continue
    }
    if (!atual) continue
    const vals = Array.from({ length: COLUNAS_PROGRAMACAO.length }, (_, k) =>
      ws.getCell(r, PRIMEIRA + k)
    )
    const vazia = vals.every((c) => texto(c.value) == null)
    if (vazia) {
      atual = null
      continue
    }
    // a linha seguinte ao fim da tabela é o título da próxima frente (mesclado): só dados se a linha de baixo não é
    // o cabeçalho
    const abaixo = texto(ws.getCell(r + 1, PRIMEIRA).value)
    if (abaixo && abaixo.toUpperCase() === COLUNAS_PROGRAMACAO[0]) continue
    const ex = ws.getCell(r, 1)
    const exec = texto(ex.isMerged ? ex.master.value : ex.value)
    const obs = texto(vals[6]!.value)
    let obsTexto = obs
    let dias: DiaSemana[] = []
    if (obs) {
      const partes = obs.split(SEP)
      const d = diasDoTexto(partes[partes.length - 1]!)
      if (d && d.length) {
        dias = d
        obsTexto = partes.slice(0, -1).join(SEP) || null
      }
    }
    const rod = vals[0]!.value
    const sentido = texto(vals[3]!.value)
    atual.linhas.push({
      executor: exec,
      rodovia: typeof rod === 'number' ? rod : texto(rod),
      km_inicial: numero(vals[1]!.value),
      km_final: numero(vals[2]!.value),
      sentido,
      area: texto(vals[4]!.value),
      interdicao: texto(vals[5]!.value),
      obs,
      obs_texto: obsTexto,
      dias,
      lados: ladosDe(sentido)
    })
  }
  return { inicio, secoes }
}
