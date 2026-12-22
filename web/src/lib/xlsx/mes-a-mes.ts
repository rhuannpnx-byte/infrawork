/**
 * A grade "Mês a mês" da Lucratividade em planilha (e o mês a mês por serviço, uma aba por medida): o título da
 * obra, o plano de onde vêm os meses e a tabela (linhas como na tela; colunas por mês, total de cada ano, fora do plano e total). Valores em número, com o
 * formato de moeda e de percentual do Excel, para o usuário continuar a conta. Sem React nem Supabase.
 */
import ExcelJS from 'exceljs'
import type { GradeMesAMes } from '@/lib/orcamento/mes-a-mes'
import { COR, estiloHeader, estiloTitulo, thin } from '@/lib/xlsx/styles'

const FONTE = 'Calibri'
const FMT_VALOR = '#,##0.00;[Red]-#,##0.00'
const FMT_PCT = '0.00%;[Red]-0.00%'
const LINHA_CABECALHO = 4

export interface InfoPlanilhaMesAMes {
  obra: string
  /** "Plano em edição “Plano executivo”, calculado em 20/12/2026" */
  origem: string
}

/** Uma aba com o título, a origem dos meses e a tabela da grade. */
function adicionarAba(
  wb: ExcelJS.Workbook,
  aba: string,
  tituloAba: string,
  primeiraColuna: string,
  grade: GradeMesAMes,
  info: InfoPlanilhaMesAMes
): void {
  const ws = wb.addWorksheet(aba, {
    views: [{ state: 'frozen', xSplit: 1, ySplit: LINHA_CABECALHO }]
  })
  const nCol = grade.colunas.length + 1

  ws.mergeCells(1, 1, 1, nCol)
  const titulo = ws.getCell(1, 1)
  titulo.value = `${tituloAba} · ${info.obra}`
  estiloTitulo(titulo)
  ws.getRow(1).height = 24

  ws.mergeCells(2, 1, 2, nCol)
  const sub = ws.getCell(2, 1)
  sub.value = `${info.origem}. Valores em R$, aos preços de hoje do orçamento.`
  sub.font = { size: 10, color: { argb: COR.campoFg }, name: FONTE }

  const cab = ws.getRow(LINHA_CABECALHO)
  cab.getCell(1).value = primeiraColuna
  grade.colunas.forEach((c, i) => {
    cab.getCell(i + 2).value = c.rotulo
  })
  for (let i = 1; i <= nCol; i++) estiloHeader(cab.getCell(i))
  cab.height = 20

  ws.getColumn(1).width = 36
  grade.colunas.forEach((c, i) => {
    ws.getColumn(i + 2).width = c.tipo === 'mes' ? 14 : 16
  })

  let r = LINHA_CABECALHO + 1
  for (const l of grade.linhas) {
    const row = ws.getRow(r++)
    const desc = row.getCell(1)
    desc.value = l.tipo === 'secao' ? l.rotulo.toUpperCase() : l.rotulo
    const negrito = l.tipo !== 'valor'
    desc.font = {
      name: FONTE,
      size: 10,
      bold: negrito,
      color: { argb: l.tipo === 'secao' ? COR.campoFg : COR.texto }
    }
    desc.alignment = { indent: l.tipo === 'valor' ? 1 : 0 }
    grade.colunas.forEach((c, i) => {
      const cell = row.getCell(i + 2)
      if (l.tipo !== 'secao') {
        const v = l.valores[c.chave]
        cell.value = v === null || v === undefined ? null : v
        cell.numFmt = l.tipo === 'pct' ? FMT_PCT : FMT_VALOR
      }
      cell.font = { name: FONTE, size: 10, bold: negrito || c.tipo !== 'mes' }
      if (c.tipo === 'ano' || c.tipo === 'total')
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COR.campoBg } }
    })
    for (let i = 1; i <= nCol; i++) row.getCell(i).border = thin(COR.borda)
    if (l.tipo === 'secao')
      for (let i = 1; i <= nCol; i++)
        row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COR.zebra } }
  }
}

/** Monta a planilha da grade. */
export function montarPlanilhaMesAMes(
  grade: GradeMesAMes,
  info: InfoPlanilhaMesAMes
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  adicionarAba(wb, 'Mês a mês', 'Mês a mês', 'Descrição', grade, info)
  return wb
}

/** O mês a mês por serviço: uma aba por medida (Faturamento, Custo, Resultado). */
export function montarPlanilhaPorServico(
  abas: { medida: string; grade: GradeMesAMes }[],
  info: InfoPlanilhaMesAMes
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  for (const a of abas)
    adicionarAba(wb, a.medida, `Mês a mês por serviço · ${a.medida}`, 'Serviço', a.grade, info)
  return wb
}

/** O mês a mês por serviço pronto para baixar. */
export async function planilhaPorServico(
  abas: { medida: string; grade: GradeMesAMes }[],
  info: InfoPlanilhaMesAMes
): Promise<ArrayBuffer> {
  const buf = await montarPlanilhaPorServico(abas, info).xlsx.writeBuffer()
  return buf as ArrayBuffer
}

/** A planilha pronta para baixar. */
export async function planilhaMesAMes(
  grade: GradeMesAMes,
  info: InfoPlanilhaMesAMes
): Promise<ArrayBuffer> {
  const buf = await montarPlanilhaMesAMes(grade, info).xlsx.writeBuffer()
  return buf as ArrayBuffer
}
