/**
 * A planilha das ordens de serviço (Fila das equipes › Exportar): a aba "Todas as equipes", uma linha por tarefa com
 * o local, o km, o lado, o prazo (data de verdade, para ordenar e filtrar) e as quantidades do trecho, com filtro; e
 * uma aba por equipe, pronta para imprimir (A4 em pé, uma página de largura, cabeçalho da tabela repetido), com a
 * coluna "Feito" e a "Observação" em branco para o campo.
 */
import type ExcelJS from 'exceljs'
import { XLSX_MIME } from '@/lib/files/download'
import { iconeDosDocumentosEmBytes } from '@/lib/marca/documentos'
import { nomeDoSistema } from '@/lib/marca/local'
import {
  emitidaTexto,
  obraTexto,
  resumoDaOrdem,
  semanaTexto,
  type CabecalhoOrdens,
  type OrdemDaEquipe
} from './ordem-servico'

const FONTE = 'Calibri'
const COR_TINTA = 'FF262626'
const COR_APOIO = 'FF6B6B6B'
const COR_CABECALHO = 'FFF2F2F0'
const COR_LINHA = 'FFD0D0CC'
const COR_VENCIDA = 'FFC00000'
const COR_CARIMBO = 'FF1F4E99'

const fina = { style: 'thin' as const, color: { argb: COR_LINHA } }
const BORDA: Partial<ExcelJS.Borders> = { top: fina, left: fina, bottom: fina, right: fina }
const fundo = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb }
})
const FMT_PRAZO = 'dd/mm/yyyy hh:mm'

/** O nome da aba: sem os caracteres que o Excel recusa, até 31, sem repetir. */
export function nomeDaAba(nome: string, usados: Set<string>): string {
  const base = (nome.replace(/[\\/?*[\]:]/g, '-').trim() || 'Equipe').slice(0, 31)
  let n = base
  for (let i = 2; usados.has(n.toLowerCase()); i++)
    n = `${base.slice(0, 31 - ` (${i})`.length)} (${i})`
  usados.add(n.toLowerCase())
  return n
}

function cabecalhoDaTabela(row: ExcelJS.Row): void {
  row.height = 18
  row.eachCell((c) => {
    c.font = { name: FONTE, bold: true, size: 9, color: { argb: COR_APOIO } }
    c.fill = fundo(COR_CABECALHO)
    c.border = BORDA
    c.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  })
}

function abaTodas(
  wb: ExcelJS.Workbook,
  ordens: readonly OrdemDaEquipe[],
  cab: CabecalhoOrdens
): void {
  const ws = wb.addWorksheet('Todas as equipes', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '4:4',
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
    }
  })
  const colunas: { titulo: string; largura: number }[] = [
    { titulo: 'Equipe', largura: 24 },
    { titulo: 'Nº', largura: 5 },
    { titulo: 'Tarefa', largura: 22 },
    { titulo: 'O que fazer', largura: 30 },
    { titulo: 'Detalhe', largura: 40 },
    { titulo: 'Local', largura: 14 },
    { titulo: 'Km', largura: 18 },
    { titulo: 'Lado', largura: 14 },
    { titulo: 'Prazo', largura: 16 },
    { titulo: 'Vencida', largura: 9 },
    { titulo: 'Dias', largura: 14 },
    { titulo: 'Previsto', largura: 10 },
    { titulo: 'Feito', largura: 10 },
    { titulo: 'Unidade', largura: 9 },
    { titulo: 'Avanço (%)', largura: 10 },
    { titulo: 'Tipo de equipe', largura: 18 },
    { titulo: 'Encarregado', largura: 18 }
  ]
  colunas.forEach((c, i) => (ws.getColumn(i + 1).width = c.largura))
  ws.getCell(1, 1).value = 'Ordens de serviço · Todas as equipes'
  ws.getCell(1, 1).font = { name: FONTE, bold: true, size: 14, color: { argb: COR_TINTA } }
  ws.getCell(2, 1).value = [
    obraTexto(cab),
    `Emitida ${emitidaTexto(cab.emitidaEm)}`,
    semanaTexto(cab),
    'Ordem da Fila das equipes (a mesma do app)'
  ]
    .filter(Boolean)
    .join('   ·   ')
  ws.getCell(2, 1).font = { name: FONTE, size: 10, color: { argb: COR_APOIO } }
  const hr = ws.getRow(4)
  colunas.forEach((c, i) => (hr.getCell(i + 1).value = c.titulo))
  cabecalhoDaTabela(hr)

  let r = 5
  for (const o of ordens) {
    for (const l of o.linhas) {
      const row = ws.getRow(r++)
      row.values = [
        o.equipe,
        l.posicao,
        l.tarefa,
        l.servico,
        l.detalhe,
        l.local,
        l.km?.replace(/^km /, '') ?? null,
        l.lado,
        l.prazoPlanilha,
        l.prazoTexto ? (l.vencida ? 'Sim' : 'Não') : null,
        l.dias,
        l.previsto,
        l.executado,
        l.unidade,
        l.avanco,
        o.tipoEquipe,
        o.encarregado
      ]
      row.eachCell({ includeEmpty: true }, (c, col) => {
        if (col > colunas.length) return
        c.font = { name: FONTE, size: 10, color: { argb: COR_TINTA } }
        c.border = BORDA
        c.alignment = { vertical: 'top', wrapText: col === 4 || col === 5 }
      })
      row.getCell(2).alignment = { vertical: 'top', horizontal: 'right' }
      row.getCell(9).numFmt = FMT_PRAZO
      row.getCell(12).numFmt = '#,##0.00'
      row.getCell(13).numFmt = '#,##0.00'
      if (l.vencida) {
        row.getCell(9).font = { name: FONTE, size: 10, bold: true, color: { argb: COR_VENCIDA } }
        row.getCell(10).font = { name: FONTE, size: 10, bold: true, color: { argb: COR_VENCIDA } }
      }
    }
  }
  ws.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, r - 1), column: colunas.length }
  }
}

function abaDaEquipe(
  wb: ExcelJS.Workbook,
  o: OrdemDaEquipe,
  cab: CabecalhoOrdens,
  usados: Set<string>,
  logoId: number | null
): void {
  const ws = wb.addWorksheet(nomeDaAba(o.equipe, usados), {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '6:6',
      horizontalCentered: true,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 }
    },
    headerFooter: {
      oddFooter: `&L&8${o.equipe.replace(/&/g, '&&')}&R&8Página &P de &N`
    }
  })
  // logotipo na coluna A (estreita): o título começa na B
  const larguras = [6, 6, 36, 28, 17, 7, 26]
  larguras.forEach((w, i) => (ws.getColumn(i + 1).width = w))
  ws.getRow(1).height = 15
  ws.getRow(2).height = 24
  if (logoId != null)
    ws.addImage(logoId, {
      tl: { col: 0.15, row: 0.2 } as ExcelJS.Anchor,
      ext: { width: 46, height: 46 }
    })
  const texto = (
    linha: number,
    valor: string,
    fonte: Partial<ExcelJS.Font>,
    col = 2,
    alinhar: ExcelJS.Alignment['horizontal'] = 'left'
  ): void => {
    const c = ws.getCell(linha, col)
    c.value = valor
    c.font = { name: FONTE, ...fonte }
    c.alignment = { vertical: 'middle', horizontal: alinhar }
  }
  texto(1, 'ORDEM DE SERVIÇO', { bold: true, size: 9, color: { argb: COR_CARIMBO } }, 3)
  texto(2, o.equipe, { bold: true, size: 16, color: { argb: COR_TINTA } }, 3)
  const quem = [o.tipoEquipe, o.encarregado ? `Encarregado: ${o.encarregado}` : null]
    .filter(Boolean)
    .join(' · ')
  if (quem) texto(3, quem, { size: 10, color: { argb: COR_APOIO } }, 3)
  texto(1, obraTexto(cab), { bold: true, size: 10, color: { argb: COR_TINTA } }, 7, 'right')
  texto(
    2,
    `Emitida ${emitidaTexto(cab.emitidaEm)}`,
    { size: 9, color: { argb: COR_APOIO } },
    7,
    'right'
  )
  const semana = semanaTexto(cab)
  if (semana) texto(3, semana, { size: 9, color: { argb: COR_APOIO } }, 7, 'right')
  texto(4, `${resumoDaOrdem(o)}   ·   Faça na ordem: é a mesma do app.`, {
    size: 9,
    color: { argb: o.vencidas ? COR_VENCIDA : COR_APOIO },
    bold: o.vencidas > 0
  })
  ws.getRow(4).height = 18
  for (let c = 1; c <= 7; c++)
    ws.getCell(4, c).border = { bottom: { style: 'medium', color: { argb: COR_CARIMBO } } }

  const hr = ws.getRow(6)
  ;['Nº', '', 'O que fazer', 'Onde', 'Prazo', 'Feito', 'Observação'].forEach(
    (t, i) => (hr.getCell(i + 1).value = t)
  )
  ws.mergeCells(6, 1, 6, 2)
  cabecalhoDaTabela(hr)
  hr.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' }
  hr.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' }

  let r = 7
  for (const l of o.linhas) {
    const row = ws.getRow(r)
    ws.mergeCells(r, 1, r, 2)
    row.getCell(1).value = l.posicao
    const oQue = [l.servico, l.tarefa, l.quantidade, l.detalhe].filter(Boolean) as string[]
    row.getCell(3).value = {
      richText: [
        {
          text: l.servico,
          font: { name: FONTE, bold: true, size: 11, color: { argb: COR_TINTA } }
        },
        ...oQue.slice(1).map((t, i) => ({
          text: `\n${t}`,
          font: {
            name: FONTE,
            size: 9,
            color: { argb: i === 0 ? COR_APOIO : COR_TINTA },
            italic: t === l.detalhe
          }
        }))
      ]
    }
    const onde = [l.local, l.km, l.lado].filter(Boolean) as string[]
    row.getCell(4).value = onde.length
      ? {
          richText: onde.map((t, i) => ({
            text: i ? `\n${t}` : t,
            font: {
              name: FONTE,
              size: t === l.km ? 11 : 10,
              bold: t !== l.lado,
              color: { argb: COR_TINTA }
            }
          }))
        }
      : '—'
    const prazo = [l.prazoTexto ?? 'sem prazo', l.vencida ? 'VENCIDA' : null, l.dias].filter(
      Boolean
    ) as string[]
    row.getCell(5).value = {
      richText: prazo.map((t, i) => ({
        text: i ? `\n${t}` : t,
        font: {
          name: FONTE,
          size: i === 0 ? 10 : 8,
          bold: l.vencida && i < 2,
          color: { argb: l.vencida && i < 2 ? COR_VENCIDA : i === 0 ? COR_TINTA : COR_APOIO }
        }
      }))
    }
    row.getCell(6).value = '☐'
    for (let c = 1; c <= 7; c++) {
      const cel = row.getCell(c)
      cel.border = BORDA
      cel.alignment = { vertical: 'top', wrapText: true }
    }
    row.getCell(1).font = { name: FONTE, bold: true, size: 14, color: { argb: COR_TINTA } }
    row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' }
    row.getCell(6).font = { name: FONTE, size: 18, color: { argb: COR_TINTA } }
    row.getCell(6).alignment = { vertical: 'top', horizontal: 'center' }
    // a altura acompanha o texto mais alto da linha (o Excel não ajusta célula com texto rico)
    const linhasTexto = Math.max(
      oQue.length + (l.detalhe && l.detalhe.length > 60 ? 1 : 0),
      onde.length,
      prazo.length,
      2
    )
    row.height = Math.max(34, linhasTexto * 13 + 6)
    r++
  }

  r += 2
  const rotulos: [number, number, string][] = [
    [1, 4, 'Recebido por (encarregado)'],
    [5, 5, 'Data'],
    [6, 7, 'Devolvido em']
  ]
  for (const [de, ate, t] of rotulos) {
    ws.mergeCells(r, de, r, ate)
    ws.mergeCells(r + 1, de, r + 1, ate)
    for (let c = de; c <= ate; c++)
      ws.getCell(r, c).border = { bottom: { style: 'thin', color: { argb: COR_TINTA } } }
    const cel = ws.getCell(r + 1, de)
    cel.value = t
    cel.font = { name: FONTE, size: 8, color: { argb: COR_APOIO } }
  }
  ws.getRow(r).height = 26
}

/** A planilha das ordens (a aba de todas e uma por equipe). */
export async function gerarXlsxOrdens(
  ordens: readonly OrdemDaEquipe[],
  cab: CabecalhoOrdens
): Promise<Blob> {
  const { default: Excel } = await import('exceljs')
  const wb = new Excel.Workbook()
  wb.creator = nomeDoSistema()
  wb.created = new Date(cab.emitidaEm)
  let logoId: number | null = null
  try {
    const buf = await iconeDosDocumentosEmBytes()
    if (buf) logoId = wb.addImage({ buffer: buf, extension: 'png' })
  } catch {
    logoId = null
  }
  if (ordens.length > 1) abaTodas(wb, ordens, cab)
  const usados = new Set<string>(['todas as equipes'])
  for (const o of ordens) abaDaEquipe(wb, o, cab, usados, logoId)
  const buf = await wb.xlsx.writeBuffer()
  return new Blob([buf], { type: XLSX_MIME })
}
