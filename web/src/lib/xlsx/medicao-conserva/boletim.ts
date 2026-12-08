/**
 * Boletim de medição do contrato em .xlsx (roda no navegador e no MCP): a aba "Boletim" com cada serviço (unidade,
 * preço vigente, quantidade e valor do período, anterior e acumulado, a troca de preço no período e os avisos) e
 * uma aba de memória por serviço com os lançamentos do período (data, frente, executor, local, lado, km, medidas,
 * quantidade, preço da data e valor), no padrão da planilha de medição (`lib/excel/medicao-xlsx`).
 *
 * Só valores (R$) somam entre serviços; a quantidade fica na unidade de cada serviço.
 */
import ExcelJS from 'exceljs'
import type { MedicaoItem, MedicaoTotais } from '@/types/conserva-medicao'
import { nomeDoSistema } from '@/lib/marca/local'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MOEDA = '"R$" #,##0.00'
const PRECO = '"R$" #,##0.00##'
const QTD = '#,##0.00##'
const KM = '#,##0.000'

export interface LancamentoBoletim {
  id: string
  data: string
  frente: string | null
  /** o equipamento (apelido) ou a equipe */
  executor: string | null
  local: string | null
  /** o nome do lado no local */
  lado: string | null
  km_inicial: number | null
  km_final: number | null
  comprimento_m: number | null
  largura_m: number | null
  espessura_m: number | null
  /** na unidade do serviço (quantidade × fator) */
  quantidade: number
  obs: string | null
}

export interface BoletimMedicao {
  obra: { codigo: string | null; nome: string }
  contrato: { numero: string; nome: string | null; cliente: string | null }
  /** null = prévia (medição ainda não gravada) */
  numero: number | null
  situacao: 'aberta' | 'fechada'
  periodo_inicio: string
  periodo_fim: string
  fechada_em: string | null
  fechada_por_nome: string | null
  /** quando os valores foram calculados (o retrato, na fechada) */
  calculado_em: string | null
  /** a leitura do sistema externo mudou lançamentos do período depois do fechamento */
  alterada_em: string | null
  itens: MedicaoItem[]
  totais: MedicaoTotais
  avisos: string[]
  /** os lançamentos do período por serviço (item_orcamentario_id); null = sem as abas de memória (quem não lê os
   * lançamentos do contrato) */
  lancamentos: Record<string, LancamentoBoletim[]> | null
}

/** "1 lançamento", "3 lançamentos". */
export const lancamentos = (n: number): string =>
  `${Number(n).toLocaleString('pt-BR')} ${Number(n) === 1 ? 'lançamento' : 'lançamentos'}`

const br = (iso: string | null | undefined): string =>
  iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—'
const brHora = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—'

/** "Boletim de medição 6.509 contrato 010-26 nº 3.xlsx" (sem os caracteres que o Windows recusa). */
export function nomeArquivoBoletim(
  obraCodigo: string | null,
  contratoNumero: string,
  numero: number | null,
  periodo?: { de: string; ate: string }
): string {
  const n =
    numero != null
      ? `nº ${numero}`
      : periodo
        ? `prévia ${br(periodo.de).replace(/\//g, '-')} a ${br(periodo.ate).replace(/\//g, '-')}`
        : 'prévia'
  const nome = `Boletim de medição ${obraCodigo ?? 'obra'} contrato ${contratoNumero} ${n}`
  return `${nome
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()}.xlsx`
}

/** O preço unitário do lançamento: a faixa de preço do período em que a data cai (null = sem preço vigente). */
export function precoDoLancamento(
  item: Pick<MedicaoItem, 'precos_periodo'>,
  data: string
): number | null {
  const f = item.precos_periodo.find((p) => data >= p.de && data <= p.ate)
  return f?.preco_unitario == null ? null : Number(f.preco_unitario)
}

/** "Preço de R$ 12,00 desde 01/11/2026 (01/11 a 15/11)" — o detalhe de cada preço usado no período. */
export function textoFaixasPreco(item: Pick<MedicaoItem, 'precos_periodo' | 'unidade'>): string[] {
  return item.precos_periodo.map((p) => {
    const preco =
      p.preco_unitario == null
        ? 'sem preço vigente'
        : `R$ ${Number(p.preco_unitario).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}` +
          (p.vigencia_inicio ? ` desde ${br(p.vigencia_inicio)}` : ' (sem vigência)')
    return `${preco}: ${br(p.de)} a ${br(p.ate)}, ${Number(p.quantidade).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${item.unidade ?? ''}`.trim()
  })
}

function cabecalho(
  ws: ExcelJS.Worksheet,
  b: BoletimMedicao,
  titulo: string,
  ultimaColuna: number
): number {
  const linhas: [string, Partial<ExcelJS.Font>][] = [
    [titulo, { bold: true, size: 14 }],
    [`Obra: ${b.obra.codigo ? `${b.obra.codigo} · ` : ''}${b.obra.nome}`, { bold: true, size: 11 }],
    [
      `Contrato: ${b.contrato.numero}${b.contrato.nome ? ` · ${b.contrato.nome}` : ''}${b.contrato.cliente ? ` · ${b.contrato.cliente}` : ''}`,
      { size: 11 }
    ],
    [
      `Período: ${br(b.periodo_inicio)} a ${br(b.periodo_fim)}    •    ${
        b.numero == null
          ? 'Prévia (medição não gravada)'
          : b.situacao === 'fechada'
            ? `Fechada em ${brHora(b.fechada_em)}${b.fechada_por_nome ? ` por ${b.fechada_por_nome}` : ''}`
            : 'Aberta (valores calculados agora)'
      }`,
      { italic: true, size: 10, color: { argb: 'FF555555' } }
    ]
  ]
  if (b.alterada_em)
    linhas.push([
      `Atenção: a leitura do sistema externo alterou lançamentos do período em ${brHora(b.alterada_em)}, depois do fechamento. O boletim é o do fechamento.`,
      { bold: true, size: 10, color: { argb: 'FF9A5B00' } }
    ])
  linhas.forEach(([t, f], i) => {
    ws.mergeCells(i + 1, 1, i + 1, ultimaColuna)
    const c = ws.getCell(i + 1, 1)
    c.value = t
    c.font = f
  })
  return linhas.length + 2
}

function estiloTitulos(row: ExcelJS.Row, esquerda: number): void {
  row.eachCell((c, col) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } }
    c.alignment = {
      horizontal: col <= esquerda ? 'left' : 'right',
      vertical: 'middle',
      wrapText: true
    }
  })
  row.height = 30
}

function nomeDeAba(nome: string, usados: Set<string>): string {
  const base =
    (nome || 'Serviço')
      .replace(/[\\/?*[\]:]/g, '-')
      .slice(0, 28)
      .trim() || 'Serviço'
  let n = base
  let i = 2
  while (usados.has(n.toLowerCase())) n = `${base.slice(0, 25)} (${i++})`
  usados.add(n.toLowerCase())
  return n
}

function abaBoletim(wb: ExcelJS.Workbook, b: BoletimMedicao): void {
  const ws = wb.addWorksheet('Boletim')
  ws.columns = [
    { width: 12 },
    { width: 44 },
    { width: 8 },
    { width: 15 },
    { width: 15 },
    { width: 17 },
    { width: 15 },
    { width: 17 },
    { width: 15 },
    { width: 17 },
    { width: 46 }
  ]
  const titulo =
    b.numero == null ? 'Boletim de medição (prévia)' : `Boletim de medição nº ${b.numero}`
  const ini = cabecalho(ws, b, titulo, 11)
  const tit = ws.getRow(ini)
  ;[
    'Código',
    'Serviço',
    'Unid.',
    'Preço unitário',
    'Qtd do período',
    'Valor do período',
    'Qtd anterior',
    'Valor anterior',
    'Qtd acumulada',
    'Valor acumulado',
    'Observação'
  ].forEach((t, i) => (tit.getCell(i + 1).value = t))
  estiloTitulos(tit, 3)
  tit.getCell(11).alignment = { horizontal: 'left', vertical: 'middle' }
  let r = ini + 1
  for (const it of b.itens) {
    const l = ws.getRow(r)
    l.getCell(1).value = it.codigo ?? ''
    l.getCell(2).value = it.descricao
    l.getCell(2).alignment = { wrapText: true, vertical: 'top' }
    l.getCell(3).value = it.unidade ?? ''
    const variosPrecos = it.precos_periodo.filter((p) => p.preco_unitario != null).length > 1
    if (it.preco_unitario != null) {
      l.getCell(4).value = Number(it.preco_unitario)
      l.getCell(4).numFmt = PRECO
    } else l.getCell(4).value = '—'
    const nums: [number, number, string][] = [
      [5, it.quantidade_periodo, QTD],
      [6, it.valor_periodo, MOEDA],
      [7, it.quantidade_anterior, QTD],
      [8, it.valor_anterior, MOEDA],
      [9, it.quantidade_acumulada, QTD],
      [10, it.valor_acumulado, MOEDA]
    ]
    for (const [c, v, f] of nums) {
      l.getCell(c).value = Number(v ?? 0)
      l.getCell(c).numFmt = f
    }
    const obs = [
      it.aviso === 'sem_preco'
        ? 'Sem preço no contrato: a quantidade entra, o valor não.'
        : it.aviso === 'lancamentos_sem_preco'
          ? `${lancamentos(it.lancamentos_sem_preco_periodo)} antes do primeiro preço vigente: fora do valor.`
          : '',
      variosPrecos ? 'Preço mudou no período (ver abaixo).' : '',
      `${lancamentos(it.lancamentos_periodo)} no período.`
    ].filter(Boolean)
    l.getCell(11).value = obs.join(' ')
    l.getCell(11).alignment = { wrapText: true, vertical: 'top' }
    r++
    if (variosPrecos || (it.precos_periodo.length > 1 && it.lancamentos_sem_preco_periodo > 0))
      for (const p of it.precos_periodo) {
        const s = ws.getRow(r)
        s.getCell(2).value =
          `   ${p.preco_unitario == null ? 'Sem preço vigente' : p.vigencia_inicio ? `Preço desde ${br(p.vigencia_inicio)}` : 'Preço sem vigência (desde sempre)'}: ${br(p.de)} a ${br(p.ate)} (${lancamentos(p.lancamentos)})`
        s.getCell(2).font = { italic: true, size: 9, color: { argb: 'FF555555' } }
        if (p.preco_unitario != null) {
          s.getCell(4).value = Number(p.preco_unitario)
          s.getCell(4).numFmt = PRECO
        }
        s.getCell(5).value = Number(p.quantidade)
        s.getCell(5).numFmt = QTD
        s.getCell(6).value = Number(p.valor)
        s.getCell(6).numFmt = MOEDA
        for (const c of [4, 5, 6])
          s.getCell(c).font = { italic: true, size: 9, color: { argb: 'FF555555' } }
        r++
      }
  }
  const tot = ws.getRow(r)
  ws.mergeCells(r, 1, r, 5)
  tot.getCell(1).value = 'Total (R$)'
  tot.getCell(1).alignment = { horizontal: 'right' }
  for (const [c, v] of [
    [6, b.totais.valor_periodo],
    [8, b.totais.valor_anterior],
    [10, b.totais.valor_acumulado]
  ] as const) {
    tot.getCell(c).value = Number(v ?? 0)
    tot.getCell(c).numFmt = MOEDA
  }
  tot.eachCell((c) => {
    c.font = { bold: true }
    c.border = { top: { style: 'thin' } }
  })
  r += 2
  if (b.avisos.length) {
    ws.getCell(r, 1).value = 'Avisos'
    ws.getCell(r, 1).font = { bold: true }
    r++
    for (const a of b.avisos) {
      ws.mergeCells(r, 1, r, 11)
      ws.getCell(r, 1).value = `• ${a}`
      ws.getCell(r, 1).alignment = { wrapText: true }
      r++
    }
    r++
  }
  ws.getCell(r, 1).value =
    `Calculado em ${brHora(b.calculado_em)}. Quantidade na unidade de cada serviço; cada lançamento usa o preço vigente na sua data. Só os valores (R$) somam entre serviços.`
  ws.getCell(r, 1).font = { italic: true, size: 9, color: { argb: 'FF555555' } }
  r += 3
  ws.getCell(r, 2).value = '______________________________'
  ws.getCell(r, 8).value = '______________________________'
  ws.getCell(r + 1, 2).value = 'Contratada'
  ws.getCell(r + 1, 8).value = 'Fiscalização'
  ws.views = [{ state: 'frozen', ySplit: ini }]
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9
  }
}

function abaMemoria(
  wb: ExcelJS.Workbook,
  b: BoletimMedicao,
  it: MedicaoItem,
  lancs: readonly LancamentoBoletim[],
  usados: Set<string>
): void {
  const ws = wb.addWorksheet(nomeDeAba([it.codigo, it.descricao].filter(Boolean).join(' '), usados))
  ws.columns = [
    { width: 11 },
    { width: 22 },
    { width: 16 },
    { width: 12 },
    { width: 12 },
    { width: 11 },
    { width: 11 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 14 },
    { width: 14 },
    { width: 15 },
    { width: 40 }
  ]
  const ini = cabecalho(
    ws,
    b,
    `Memória de cálculo: ${it.codigo ? `${it.codigo} · ` : ''}${it.descricao}`,
    14
  )
  ws.mergeCells(ini - 1, 1, ini - 1, 14)
  ws.getCell(ini - 1, 1).value =
    `Unidade: ${it.unidade ?? '—'}   •   Quantidade do período no boletim: ${Number(it.quantidade_periodo).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}   •   Valor do período no boletim: R$ ${Number(it.valor_periodo).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  ws.getCell(ini - 1, 1).font = { italic: true, color: { argb: 'FF555555' } }
  const tit = ws.getRow(ini)
  ;[
    'Data',
    'Frente',
    'Executor',
    'Local',
    'Lado',
    'Km inicial',
    'Km final',
    'C (m)',
    'L (m)',
    'E (m)',
    `Quantidade (${it.unidade ?? '—'})`,
    'Preço unitário',
    'Valor (R$)',
    'Observação'
  ].forEach((t, i) => (tit.getCell(i + 1).value = t))
  estiloTitulos(tit, 5)
  tit.getCell(14).alignment = { horizontal: 'left', vertical: 'middle' }
  let r = ini + 1
  let soma = 0
  let somaValor = 0
  const ord = [...lancs].sort(
    (a, c) => a.data.localeCompare(c.data) || (a.km_inicial ?? 0) - (c.km_inicial ?? 0)
  )
  for (const l of ord) {
    const preco = precoDoLancamento(it, l.data)
    const valor = preco == null ? null : l.quantidade * preco
    soma += l.quantidade
    somaValor += valor ?? 0
    const row = ws.getRow(r)
    row.getCell(1).value = br(l.data)
    row.getCell(2).value = l.frente ?? ''
    row.getCell(3).value = l.executor ?? ''
    row.getCell(4).value = l.local ?? ''
    row.getCell(5).value = l.lado ?? ''
    const num: [number, number | null, string][] = [
      [6, l.km_inicial, KM],
      [7, l.km_final, KM],
      [8, l.comprimento_m, QTD],
      [9, l.largura_m, QTD],
      [10, l.espessura_m, QTD],
      [11, l.quantidade, QTD],
      [12, preco, PRECO],
      [13, valor, MOEDA]
    ]
    for (const [c, v, f] of num)
      if (v != null) {
        row.getCell(c).value = Number(v)
        row.getCell(c).numFmt = f
      }
    if (preco == null) row.getCell(12).value = 'sem preço'
    row.getCell(14).value = l.obs ?? ''
    row.getCell(14).alignment = { wrapText: true, vertical: 'top' }
    r++
  }
  if (!ord.length) {
    ws.getCell(r, 1).value = 'Nenhum lançamento do contrato neste serviço no período.'
    ws.getCell(r, 1).font = { italic: true, color: { argb: 'FF555555' } }
    r++
  }
  const tot = ws.getRow(r)
  ws.mergeCells(r, 1, r, 10)
  tot.getCell(1).value = `Total (${lancamentos(ord.length)})`
  tot.getCell(1).alignment = { horizontal: 'right' }
  tot.getCell(11).value = Math.round(soma * 10000) / 10000
  tot.getCell(11).numFmt = QTD
  tot.getCell(13).value = Math.round(somaValor * 100) / 100
  tot.getCell(13).numFmt = MOEDA
  tot.eachCell((c) => {
    c.font = { bold: true }
    c.border = { top: { style: 'thin' } }
  })
  r += 2
  const difQtd = Math.abs(soma - Number(it.quantidade_periodo)) > 0.0005
  const notas = [
    'O valor do boletim é a quantidade de cada preço × o preço, arredondado em centavos; o total desta aba soma os lançamentos um a um.',
    difQtd
      ? `A soma dos lançamentos (${soma.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}) difere da quantidade do boletim (${Number(it.quantidade_periodo).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}): lançamentos mudaram depois do cálculo do boletim.`
      : ''
  ].filter(Boolean)
  for (const n of notas) {
    ws.mergeCells(r, 1, r, 14)
    ws.getCell(r, 1).value = n
    ws.getCell(r, 1).font = { italic: true, size: 9, color: { argb: 'FF555555' } }
    r++
  }
  ws.views = [{ state: 'frozen', ySplit: ini }]
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9
  }
}

/** O boletim em .xlsx: a aba Boletim e uma aba de memória por serviço com lançamento no período. */
export async function gerarBoletimXlsx(b: BoletimMedicao): Promise<Blob> {
  const wb = new ExcelJS.Workbook()
  wb.creator = nomeDoSistema()
  wb.created = new Date()
  abaBoletim(wb, b)
  const usados = new Set(['boletim'])
  if (b.lancamentos)
    for (const it of b.itens) {
      const lancs = b.lancamentos[it.item_orcamentario_id] ?? []
      if (!lancs.length && !(it.lancamentos_periodo > 0)) continue
      abaMemoria(wb, b, it, lancs, usados)
    }
  const buf = await wb.xlsx.writeBuffer()
  return new Blob([buf], { type: XLSX_MIME })
}
