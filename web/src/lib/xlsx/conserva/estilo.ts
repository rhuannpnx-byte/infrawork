/**
 * O visual da planilha de produção, igual ao da planilha do cliente: Calibri Light 12 com borda fina em toda célula;
 * cabeçalho em negrito, centralizado, no azul-claro (Destaque 1 mais claro 60%); na roçada manual, as áreas por lado,
 * o total e a observação no verde-claro (Destaque 6 mais claro 80%), com a área em vermelho e o total do dia em azul,
 * maior. A descrição da limpeza de drenagem e dos remendos fica à esquerda; a observação da roçada mecanizada e dos
 * remendos só centralizada na altura.
 *
 * As cores vão em RGB, não como cor do tema: o tema que o ExcelJS grava é o do Office 2007 e o da planilha do cliente
 * é o do Office 2013 em diante, então a mesma "cor do tema" sairia em outro tom. Pelo mesmo motivo a fonte vai pelo
 * nome, sem o esquema "títulos" (que, no tema do ExcelJS, é a Cambria).
 */
import type ExcelJS from 'exceljs'
import type { ColunaLayout, FrenteLayout } from './layouts'

export const FONTE_PLANILHA = 'Calibri Light'
/** Destaque 1 (4472C4) mais claro 60% */
export const AZUL_CABECALHO = 'FFB4C6E7'
/** Destaque 6 (70AD47) mais claro 80% */
export const VERDE_AREA = 'FFE2EFDA'
const VERMELHO = 'FFFF0000'
const AZUL_TOTAL = 'FF00B0F0'

const fina = { style: 'thin' as const }
const BORDA: Partial<ExcelJS.Borders> = { top: fina, left: fina, bottom: fina, right: fina }
const preenchimento = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb }
})

export interface EstiloDaAba {
  /** zoom da aba (%), quando a original não está em 100 */
  zoom?: number
  /** altura das linhas de dados (pt) */
  alturaDados?: number
  /** alturas de linhas do cabeçalho (pt), por número da linha */
  alturas?: Record<number, number>
}

export const ESTILO_DA_ABA: Record<FrenteLayout, EstiloDaAba> = {
  area_lado: {},
  area_tres_lados: { zoom: 85, alturas: { 2: 18 } },
  extensao: { zoom: 115, alturaDados: 15.6 },
  dimensoes: { zoom: 85 },
  ponto: { alturaDados: 15.6 },
  extensao_lados: { zoom: 85 },
  contagem: { alturaDados: 23.4, alturas: { 1: 38.4 } }
}

/** As colunas em verde (roçada manual): as áreas por lado, o total do dia e a observação. */
export const colunaVerde = (layout: FrenteLayout, c: ColunaLayout): boolean =>
  layout === 'area_tres_lados' &&
  (c.campo === 'area_lado' || c.campo === 'total' || c.campo === 'obs')

/** Uma célula do cabeçalho (`primeira` = a linha dos títulos; a outra é a de totais ou larguras, abaixo dela). */
export function estilizarCabecalho(
  cel: ExcelJS.Cell,
  layout: FrenteLayout,
  c: ColunaLayout,
  primeira: boolean
): void {
  cel.font = {
    name: FONTE_PLANILHA,
    size: layout === 'contagem' && primeira ? 14 : 12,
    bold: true
  }
  cel.fill = preenchimento(colunaVerde(layout, c) ? VERDE_AREA : AZUL_CABECALHO)
  cel.border = BORDA
  // na roçada entre as cercas só o sentido e os lados centralizam o título
  if (
    layout === 'extensao_lados' &&
    primeira &&
    c.campo !== 'sentido' &&
    c.campo !== 'extensao_lado'
  ) {
    cel.alignment = { vertical: 'middle' }
    return
  }
  const quebra = layout === 'contagem' && primeira && (c.campo === 'km' || c.campo === 'qtd')
  cel.alignment = quebra
    ? { vertical: 'middle', horizontal: 'center', wrapText: true }
    : { vertical: 'middle', horizontal: 'center' }
}

/** O total do dia da roçada manual (acima dos dados): azul, maior. */
export function estilizarTotalDoDia(cel: ExcelJS.Cell): void {
  cel.font = { name: FONTE_PLANILHA, size: 14, bold: true, color: { argb: AZUL_TOTAL } }
}

/** O total da limpeza de drenagem (acima do cabeçalho): sem destaque, como a soma que o fiscal digita. */
export function estilizarTotalSolto(cel: ExcelJS.Cell): void {
  cel.font = { name: 'Calibri', size: 11 }
}

/** Uma célula de dados. */
export function estilizarDado(cel: ExcelJS.Cell, layout: FrenteLayout, c: ColunaLayout): void {
  const dataEmCalibri = c.campo === 'data' && (layout === 'extensao_lados' || layout === 'contagem')
  const vermelho = layout === 'area_tres_lados' && (c.campo === 'area_lado' || c.campo === 'total')
  cel.font = {
    name: dataEmCalibri ? 'Calibri' : FONTE_PLANILHA,
    size: 12,
    ...(vermelho ? { color: { argb: VERMELHO } } : {})
  }
  if (colunaVerde(layout, c)) cel.fill = preenchimento(VERDE_AREA)
  cel.border = BORDA
  if (c.campo === 'servico' && (layout === 'extensao' || layout === 'dimensoes'))
    cel.alignment = { vertical: 'middle', horizontal: 'left' }
  else if (c.campo === 'obs' && (layout === 'area_lado' || layout === 'dimensoes'))
    cel.alignment = { vertical: 'middle' }
  else cel.alignment = { vertical: 'middle', horizontal: 'center' }
}
