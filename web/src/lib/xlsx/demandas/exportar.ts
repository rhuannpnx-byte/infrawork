/**
 * A resposta das demandas no layout da planilha do fiscal: uma aba por grupo (a equipe a quem o pedido foi
 * endereçado), as mesmas colunas da importação (RODOVIA, SENTIDO, KM INICIAL, KM FINAL quando há, ELEMENTO, AÇÃO,
 * EVIDÊNCIA, as colunas extras do pedido, CORREÇÃO, Nº do tipo, DATA LIMITE) e, no fim, SITUAÇÃO e ATENDIDO EM. As
 * fotos de evidência e de correção ficam sobre as células EVIDÊNCIA e CORREÇÃO (âncora de uma célula: acompanham a
 * célula ao ordenar e não mudam de tamanho), com a altura da linha ajustada. Roda no navegador e no Node (MCP): recebe as fotos já em bytes.
 */
import ExcelJS from 'exceljs'
import type { DemandaItemSituacao } from '@/types/demandas'
import { tamanhoDaImagem, tipoDaImagem } from './ler'
import { nomeDoSistema } from '@/lib/marca/local'

export interface FotoResposta {
  dados: Uint8Array
  largura?: number | null
  altura?: number | null
}

export interface ItemResposta {
  /** a aba (a equipe a quem o pedido foi endereçado, como veio) */
  grupo: string
  tipo: string
  numero: string
  ordem: number
  rodovia: string | null
  sentido: string | null
  km_inicial: number | null
  km_final: number | null
  /** o km em texto, quando não há o número (item sem local) */
  km_texto: string | null
  elemento: string | null
  acao: string | null
  /** as colunas extras do pedido (TIPO, DIMENSÃO…), com o título original */
  extras: Record<string, unknown> | null
  /** o detalhe em texto (vai na coluna DETALHE só quando o item não tem as colunas extras) */
  detalhe: string | null
  /** prazo efetivo (ISO) */
  prazo: string | null
  situacao: DemandaItemSituacao
  atendido_em: string | null
  evidencias: FotoResposta[]
  correcoes: FotoResposta[]
}

/** Altura da linha com foto (pt) e largura de cada foto na coluna (caracteres). */
export const ALTURA_LINHA_FOTO_PT = 100
export const LARGURA_FOTO_CH = 24

const ROTULO_SITUACAO: Record<DemandaItemSituacao, string> = {
  aberto: 'Aberto',
  em_atendimento: 'Em atendimento',
  atendido: 'Atendido',
  cancelado: 'Cancelado'
}

const FUSO_MS = -3 * 3600 * 1000

/** O momento ISO nas horas de -03:00, como data do Excel; `soData` quando é o fim do dia (prazo só com a data). */
function dataExcel(iso: string | null): { valor: Date; soData: boolean } | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return null
  const l = new Date(t + FUSO_MS)
  const fimDoDia = l.getUTCHours() === 23 && l.getUTCMinutes() === 59
  const inicioDoDia = l.getUTCHours() === 0 && l.getUTCMinutes() === 0
  if (fimDoDia || inicioDoDia)
    return {
      valor: new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate())),
      soData: true
    }
  return {
    valor: new Date(
      Date.UTC(
        l.getUTCFullYear(),
        l.getUTCMonth(),
        l.getUTCDate(),
        l.getUTCHours(),
        l.getUTCMinutes()
      )
    ),
    soData: false
  }
}

function paraBase64(b: Uint8Array): string {
  const B = (globalThis as { Buffer?: { from(x: Uint8Array): { toString(e: string): string } } })
    .Buffer
  if (B) return B.from(b).toString('base64')
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Nome de aba válido (sem []:*?/\, até 31 caracteres) e único no arquivo. */
function nomeDeAba(nome: string, usados: Set<string>): string {
  const base = (
    nome
      .replace(/[[\]:*?/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Itens'
  ).slice(0, 31)
  let n = base
  for (let i = 2; usados.has(n.toLowerCase()); i++)
    n = `${base.slice(0, 31 - String(i).length - 1)} ${i}`
  usados.add(n.toLowerCase())
  return n
}

type CampoExport =
  | 'rodovia'
  | 'sentido'
  | 'km_inicial'
  | 'km_final'
  | 'elemento'
  | 'acao'
  | 'evidencia'
  | 'extra'
  | 'detalhe'
  | 'correcao'
  | 'tipo'
  | 'numero'
  | 'prazo'
  | 'situacao'
  | 'atendido_em'

interface ColunaExport {
  titulo: string
  campo: CampoExport
  largura: number
  /** coluna extra: a chave em `extras` */
  chave?: string
}

/** As colunas da aba, na ordem da planilha do fiscal. */
export function colunasDaResposta(itens: readonly ItemResposta[]): ColunaExport[] {
  const tipos = [...new Set(itens.map((i) => i.tipo))]
  const extras: string[] = []
  for (const i of itens)
    for (const k of Object.keys(i.extras ?? {})) if (!extras.includes(k)) extras.push(k)
  const fotosEm = (p: 'evidencias' | 'correcoes'): number =>
    Math.max(1, ...itens.map((i) => i[p].length))
  const cols: ColunaExport[] = [
    { titulo: 'RODOVIA', campo: 'rodovia', largura: 16.8 },
    { titulo: 'SENTIDO', campo: 'sentido', largura: 16.4 },
    { titulo: 'KM INICIAL', campo: 'km_inicial', largura: 18.3 }
  ]
  if (itens.some((i) => i.km_final != null))
    cols.push({ titulo: 'KM FINAL', campo: 'km_final', largura: 18.3 })
  cols.push(
    { titulo: 'ELEMENTO', campo: 'elemento', largura: 18.3 },
    { titulo: 'AÇÃO', campo: 'acao', largura: 15.8 },
    { titulo: 'EVIDÊNCIA', campo: 'evidencia', largura: LARGURA_FOTO_CH * fotosEm('evidencias') }
  )
  for (const k of extras) cols.push({ titulo: k, campo: 'extra', largura: 22, chave: k })
  if (itens.some((i) => i.detalhe && !Object.keys(i.extras ?? {}).length))
    cols.push({ titulo: 'DETALHE', campo: 'detalhe', largura: 28 })
  cols.push({
    titulo: 'CORREÇÃO',
    campo: 'correcao',
    largura: LARGURA_FOTO_CH * fotosEm('correcoes')
  })
  if (tipos.length > 1) {
    cols.push({ titulo: 'TIPO DE DEMANDA', campo: 'tipo', largura: 18 })
    cols.push({ titulo: 'Nº DEMANDA', campo: 'numero', largura: 15 })
  } else
    cols.push({
      titulo: `Nº ${(tipos[0] ?? 'DEMANDA').toUpperCase()}`,
      campo: 'numero',
      largura: 14.6
    })
  cols.push(
    { titulo: 'DATA LIMITE', campo: 'prazo', largura: 19.7 },
    { titulo: 'SITUAÇÃO', campo: 'situacao', largura: 17 },
    { titulo: 'ATENDIDO EM', campo: 'atendido_em', largura: 19.7 }
  )
  return cols
}

/** O número da demanda na célula: número quando é só dígitos (como o fiscal manda), senão texto. */
const numeroNaCelula = (n: string): string | number =>
  /^\d{1,15}$/.test(n) && !/^0\d/.test(n) ? Number(n) : n

// O visual da planilha do fiscal: Aptos Narrow, cabeçalho 13 em negrito, branco sobre o verde (Destaque 6 do tema
// do Office 2023, 4EA72E), linhas 11 em negrito, tudo centralizado e com borda fina; zoom de 70%, filtro no cabeçalho
// e sem congelar. Cores em RGB: o tema que o ExcelJS grava é outro.
const FONTE_TRO = 'Aptos Narrow'
const VERDE_TRO = 'FF4EA72E'
const fina = { style: 'thin' as const }
const BORDA: Partial<ExcelJS.Borders> = { top: fina, left: fina, bottom: fina, right: fina }

/** px de uma coluna de `ch` caracteres (Calibri 11) e de uma linha de `pt` pontos. */
const pxDaColuna = (ch: number): number => Math.trunc(ch * 7 + 5)
const pxDaLinha = (pt: number): number => (pt * 96) / 72

function abaDoGrupo(wb: ExcelJS.Workbook, nome: string, itens: readonly ItemResposta[]): void {
  const ws = wb.addWorksheet(nome, { views: [{ state: 'normal', zoomScale: 70 }] })
  const cols = colunasDaResposta(itens)
  ws.columns = cols.map((c) => ({ width: c.largura }))
  const cab = ws.getRow(1)
  cols.forEach((c, i) => {
    const cel = cab.getCell(i + 1)
    cel.value = c.titulo
    cel.font = { name: FONTE_TRO, size: 13, bold: true, color: { argb: 'FFFFFFFF' } }
    cel.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      ...(c.campo === 'rodovia' ? { wrapText: true } : {})
    }
    cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE_TRO } }
    cel.border = BORDA
    if (c.campo === 'km_inicial' || c.campo === 'km_final') cel.numFmt = '0.000'
  })
  cab.height = 17.4
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, itens.length + 1), column: cols.length }
  }

  itens.forEach((it, k) => {
    const r = k + 2
    const row = ws.getRow(r)
    cols.forEach((c, i) => {
      const cel = row.getCell(i + 1)
      cel.border = BORDA
      cel.font = { name: FONTE_TRO, size: 11, bold: true }
      cel.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      switch (c.campo) {
        case 'rodovia':
          cel.value = it.rodovia
          break
        case 'sentido':
          cel.value = it.sentido
          break
        case 'km_inicial':
          if (it.km_inicial != null) {
            cel.value = it.km_inicial
            cel.numFmt = '0.000'
          } else cel.value = it.km_texto
          break
        case 'km_final':
          if (it.km_final != null) {
            cel.value = it.km_final
            cel.numFmt = '0.000'
          }
          break
        case 'elemento':
          cel.value = it.elemento
          break
        case 'acao':
          cel.value = it.acao
          break
        case 'extra': {
          const v = it.extras?.[c.chave!]
          cel.value = v == null ? null : String(v)
          break
        }
        case 'detalhe':
          cel.value = Object.keys(it.extras ?? {}).length ? null : it.detalhe
          break
        case 'tipo':
          cel.value = it.tipo
          break
        case 'numero':
          cel.value = numeroNaCelula(it.numero)
          break
        case 'prazo': {
          const d = dataExcel(it.prazo)
          if (d) {
            cel.value = d.valor
            // a data curta do Excel (a da planilha do fiscal), que segue o idioma de quem abre
            cel.numFmt = d.soData ? 'mm-dd-yy' : 'dd/mm/yyyy hh:mm'
          }
          break
        }
        case 'situacao':
          cel.value = ROTULO_SITUACAO[it.situacao] ?? it.situacao
          break
        case 'atendido_em': {
          const d = it.situacao === 'atendido' ? dataExcel(it.atendido_em) : null
          if (d) {
            cel.value = d.valor
            cel.numFmt = 'dd/mm/yyyy hh:mm'
          }
          break
        }
        default:
          break
      }
    })
    const temFoto = it.evidencias.length > 0 || it.correcoes.length > 0
    row.height = temFoto ? ALTURA_LINHA_FOTO_PT : 30
    const altPx = pxDaLinha(row.height)
    const colocar = (campo: 'evidencia' | 'correcao', fotos: FotoResposta[]): void => {
      const ci = cols.findIndex((c) => c.campo === campo)
      if (ci < 0) return
      const larguraPx = pxDaColuna(cols[ci]!.largura)
      const slot = pxDaColuna(LARGURA_FOTO_CH)
      fotos.forEach((f, j) => {
        const tipo = tipoDaImagem(f.dados)
        if (tipo !== 'jpeg' && tipo !== 'png') return
        const dim =
          f.largura && f.altura
            ? { largura: f.largura, altura: f.altura }
            : tamanhoDaImagem(f.dados)
        const w0 = dim?.largura ?? 4
        const h0 = dim?.altura ?? 3
        const escala = Math.min((slot - 8) / w0, (altPx - 8) / h0)
        const w = Math.max(8, Math.round(w0 * escala))
        const h = Math.max(8, Math.round(h0 * escala))
        const x = j * slot + (slot - w) / 2
        const y = (altPx - h) / 2
        const id = wb.addImage({ base64: paraBase64(f.dados), extension: tipo })
        ws.addImage(id, {
          tl: { col: ci + x / larguraPx, row: r - 1 + y / altPx } as ExcelJS.Anchor,
          ext: { width: w, height: h }
        })
      })
    }
    colocar('evidencia', it.evidencias)
    colocar('correcao', it.correcoes)
  })
}

/** Gera a planilha de resposta (uma aba por grupo, na ordem em que os grupos aparecem nos itens). */
export async function gerarRespostaDemandas(itens: readonly ItemResposta[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = nomeDoSistema()
  wb.created = new Date()
  const grupos = new Map<string, ItemResposta[]>()
  for (const it of itens) {
    const g = it.grupo?.trim() || 'Itens'
    const l = grupos.get(g) ?? []
    l.push(it)
    grupos.set(g, l)
  }
  const usados = new Set<string>()
  if (grupos.size === 0) {
    const ws = wb.addWorksheet('Itens')
    ws.getCell('A1').value = 'Nenhum item de demanda na seleção.'
  }
  for (const [g, l] of grupos) abaDoGrupo(wb, nomeDeAba(g, usados), l)
  const buf = await wb.xlsx.writeBuffer()
  return buf as ArrayBuffer
}

/** "TRO 23112026.xlsx" (uma demanda) ou "Demandas CO.081 01-12-2026.xlsx". */
export function nomeDaResposta(
  demandas: readonly { tipo: string; numero: string }[],
  obraCodigo: string,
  hojeISO: string
): string {
  const limpo = (s: string): string =>
    s
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
  const unicas = [...new Map(demandas.map((d) => [`${d.tipo}|${d.numero}`, d])).values()]
  if (unicas.length === 1) return `${limpo(`${unicas[0]!.tipo} ${unicas[0]!.numero}`)}.xlsx`
  const [a, m, d] = hojeISO.split('-')
  return `${limpo(`Demandas ${obraCodigo} ${d}-${m}-${a}`)}.xlsx`
}
