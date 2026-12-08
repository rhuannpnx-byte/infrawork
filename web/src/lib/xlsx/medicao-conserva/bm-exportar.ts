/**
 * O boletim de medição por disponibilidade em .xlsx, no desenho do boletim do cliente (BMS), com fórmulas vivas:
 *
 * - "Planilha": cabeçalho, os grupos e itens do contrato (contratado, preço, anterior, período, acumulado, saldo) e
 *   os totais; o período de cada item aponta a memória (`Memoria!AJn*Memoria!Cn`) quando ela vai junto;
 * - "Memoria" e "Memoria Equipes EXTRAS": a presença dia a dia (`=q*w` no dia com peso diferente de 1);
 * - "MATERIAIS", "RATEIO PROJETOS" e "RATEIO MUNICIPIOS" (percentuais) ou "DIV MUNICIPIOS" (faixas de km).
 *
 * `lerBoletimBm` lê o arquivo de volta (o teste confere a ida e a volta). Roda no navegador e no MCP.
 */
import ExcelJS from 'exceljs'
import type {
  ContratoPresenca,
  ContratoRateioLinha,
  MedicaoDispItem,
  MedicaoDisponibilidade
} from '@/types/conserva-medicao'
import { nomeDoSistema } from '@/lib/marca/local'

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MOEDA = '"R$" #,##0.00'
const PRECO = '#,##0.00####'
const QTD = '#,##0.00####'
const PCT = '0.00%'
const DATA = 'dd/mm/yyyy'
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
/** colunas dos dias na memória: E (5) até AI (35); AJ = dias úteis/quantidade; AK = valor */
const COL_DIA = 5
const COL_AJ = 36
const COL_AK = 37

export interface CabecalhoBm {
  obra: { codigo: string | null; nome: string }
  /** número da medição */
  numero: number | null
  situacao: 'aberta' | 'fechada'
  /** data de emissão (padrão: hoje) */
  emissao?: string
}

export interface OpcoesBm {
  /** a presença do período: sem ela, a planilha sai sem as abas de memória e o período vai como número */
  presenca?: ContratoPresenca[] | null
  /** as faixas de km do rateio por produção (DIV MUNICIPIOS) */
  rateio?: ContratoRateioLinha[] | null
}

const letra = (c: number): string => {
  let s = ''
  let n = c
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}
const dataUtc = (iso: string): Date => {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d))
}
const br = (iso: string | null | undefined): string =>
  iso ? iso.slice(0, 10).split('-').reverse().join('/') : ''
const f = (formula: string, result: number | string | null): ExcelJS.CellFormulaValue =>
  ({
    formula,
    result: result ?? undefined
  }) as ExcelJS.CellFormulaValue
const negrito = (c: ExcelJS.Cell): void => {
  c.font = { ...(c.font ?? {}), bold: true }
}
const aspas = (aba: string): string =>
  /^[A-Za-z_][\w]*$/.test(aba) ? aba : `'${aba.replace(/'/g, "''")}'`

interface LinhaMemoria {
  linha: number
}

/** Escreve um bloco de memória (cabeçalho, datas, itens e subtotal); devolve a linha seguinte e a linha de cada item. */
function blocoMemoria(
  ws: ExcelJS.Worksheet,
  inicio: number,
  titulo: string,
  itens: MedicaoDispItem[],
  m: MedicaoDisponibilidade,
  presenca: Map<string, ContratoPresenca>,
  refDiasUteis: string | null
): { proxima: number; linhas: Map<string, LinhaMemoria>; subtotal: number; refDu: string } {
  let r = inicio
  const cab = ws.getRow(r)
  cab.getCell(2).value = titulo
  cab.getCell(3).value = 'Quantidade'
  cab.getCell(4).value = 'DIA SEMANA'
  cab.getCell(COL_AJ).value = 'DIAS UTEIS'
  m.dias.forEach((d, i) => {
    cab.getCell(COL_DIA + i).value = SEMANA[dataUtc(d.dia).getUTCDay()]
  })
  ;[2, 3, 4, COL_AJ].forEach((c) => negrito(cab.getCell(c)))
  r++
  const datas = ws.getRow(r)
  datas.getCell(4).value = 'DIA MÊS'
  m.dias.forEach((d, i) => {
    const c = datas.getCell(COL_DIA + i)
    c.value = dataUtc(d.dia)
    c.numFmt = 'dd'
  })
  const celDu = datas.getCell(COL_AJ)
  if (refDiasUteis) celDu.value = f(refDiasUteis, m.dias_uteis)
  else celDu.value = m.dias_uteis
  const refDu = `$${letra(COL_AJ)}$${r}`
  r++
  const linhas = new Map<string, LinhaMemoria>()
  const primeira = r
  const ultimaCol = letra(COL_DIA + 30)
  for (const it of itens) {
    const row = ws.getRow(r)
    row.getCell(2).value = it.descricao
    // por quantidade, a coluna C repete a quantidade do período (=AJ), como no boletim do cliente
    row.getCell(3).value = it.modo === 'quantidade' ? null : it.mobilizada
    row.getCell(4).value = it.preco_unitario
    row.getCell(4).numFmt = PRECO
    let soma = 0
    m.dias.forEach((d, i) => {
      const p = presenca.get(`${it.item_id}|${d.dia}`)
      const c = row.getCell(COL_DIA + i)
      if (!p || !p.quantidade) return
      if (it.modo === 'quantidade') {
        c.value = p.quantidade
        soma += p.quantidade
        return
      }
      const w = p.peso ?? d.peso
      soma += p.quantidade * w
      c.value = w === 1 ? p.quantidade : f(`${p.quantidade}*${w}`, p.quantidade * w)
    })
    const somaRef = `SUM(${letra(COL_DIA)}${r}:${ultimaCol}${r})`
    if (it.modo === 'quantidade') {
      row.getCell(3).value = f(`${letra(COL_AJ)}${r}`, soma)
      row.getCell(COL_AJ).value = f(somaRef, soma)
      row.getCell(COL_AK).value = f(`${letra(COL_AJ)}${r}*D${r}`, soma * it.preco_unitario)
    } else {
      const fator =
        m.dias_uteis > 0 && it.mobilizada > 0 ? soma / (m.dias_uteis * it.mobilizada) : 0
      row.getCell(COL_AJ).value = f(`${somaRef}/(${refDu}*C${r})`, fator)
      row.getCell(COL_AK).value = f(
        `${letra(COL_AJ)}${r}*D${r}*C${r}`,
        fator * it.preco_unitario * it.mobilizada
      )
    }
    row.getCell(COL_AJ).numFmt = QTD
    row.getCell(COL_AK).numFmt = MOEDA
    linhas.set(it.item_id, { linha: r })
    r++
  }
  const sub = ws.getRow(r)
  const totalBloco = itens.reduce((s, it) => s + it.valor_periodo, 0)
  sub.getCell(COL_AK).value = itens.length
    ? f(`SUM(${letra(COL_AK)}${primeira}:${letra(COL_AK)}${r - 1})`, totalBloco)
    : 0
  sub.getCell(COL_AK).numFmt = MOEDA
  negrito(sub.getCell(COL_AK))
  return { proxima: r + 2, linhas, subtotal: r, refDu }
}

/** O boletim em .xlsx (Blob). */
export async function gerarBmXlsx(
  m: MedicaoDisponibilidade,
  cab: CabecalhoBm,
  o: OpcoesBm = {}
): Promise<Blob> {
  const buf = await gerarBmBuffer(m, cab, o)
  return new Blob([buf], { type: XLSX_MIME })
}

export async function gerarBmBuffer(
  m: MedicaoDisponibilidade,
  cab: CabecalhoBm,
  o: OpcoesBm = {}
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = nomeDoSistema()
  const pl = wb.addWorksheet('Planilha', { views: [{ state: 'frozen', ySplit: 12 }] })
  const temMemoria = !!o.presenca
  const presenca = new Map((o.presenca ?? []).map((p) => [`${p.item_id}|${p.dia}`, p]))
  const doContrato = m.grupos.filter((g) => !g.extra)
  const extras = m.grupos.filter((g) => g.extra)
  const itensDo = (gid: string): MedicaoDispItem[] => m.itens.filter((i) => i.grupo_id === gid)

  // memória (antes da Planilha, que aponta as linhas dela)
  const linhaMem = new Map<string, number>()
  let refTotalExtras: string | null = null
  if (temMemoria) {
    const mem = wb.addWorksheet('Memoria')
    mem.getCell('AB2').value = 'TOTAL'
    mem.getCell('AB4').value = 'MEDIÇÃO:'
    mem.getCell('AG4').value = cab.numero ? `BM${String(cab.numero).padStart(2, '0')}` : 'PRÉVIA'
    mem.getCell('B6').value = 'QUADRO DE EQUIPES'
    let r = 7
    let refDu: string | null = null
    const subtotais: number[] = []
    for (const g of doContrato) {
      const b = blocoMemoria(mem, r, g.nome, itensDo(g.grupo_id), m, presenca, refDu)
      refDu ??= b.refDu
      for (const [id, l] of b.linhas) linhaMem.set(id, l.linha)
      subtotais.push(b.subtotal)
      r = b.proxima
    }
    mem.getCell('AG2').value = f(
      subtotais.map((s) => `${letra(COL_AK)}${s}`).join('+') || '0',
      m.totais.valor_periodo
    )
    mem.getCell('AG2').numFmt = MOEDA
    mem.getColumn(2).width = 48
    for (let c = COL_DIA; c < COL_AJ; c++) mem.getColumn(c).width = 5
    mem.getColumn(COL_AJ).width = 11
    mem.getColumn(COL_AK).width = 15

    if (extras.length) {
      const ex = wb.addWorksheet('Memoria Equipes EXTRAS')
      ex.getCell('AB2').value = 'TOTAL'
      ex.getCell('B6').value = 'FORNECIMENTOS EXTRAS'
      let re = 7
      let refDuE: string | null = null
      const subE: number[] = []
      for (const g of extras) {
        const b = blocoMemoria(ex, re, g.nome, itensDo(g.grupo_id), m, presenca, refDuE)
        refDuE ??= b.refDu
        subE.push(b.subtotal)
        re = b.proxima
      }
      ex.getCell('AG2').value = f(
        subE.map((s) => `${letra(COL_AK)}${s}`).join('+') || '0',
        m.totais.extras_periodo
      )
      ex.getCell('AG2').numFmt = MOEDA
      refTotalExtras = `${aspas('Memoria Equipes EXTRAS')}!AG2`
      ex.getColumn(2).width = 48
      for (let c = COL_DIA; c < COL_AJ; c++) ex.getColumn(c).width = 5
      ex.getColumn(COL_AJ).width = 11
      ex.getColumn(COL_AK).width = 15
    }
  }

  // cabeçalho da Planilha
  const c = m.contrato
  const ano = m.ate.slice(0, 4)
  pl.getCell('B2').value = 'BOLETIM DE MEDIÇÃO DE SERVIÇOS - BMS'
  negrito(pl.getCell('B2'))
  pl.getCell('I2').value = 'Contrato'
  pl.getCell('L2').value = 'Período de medição'
  pl.getCell('P2').value = 'Nº do BMS'
  pl.getCell('I3').value = c.nome ? `${c.numero} · ${c.nome}` : c.numero
  pl.getCell('P3').value = cab.numero ? `${String(cab.numero).padStart(2, '0')}/${ano}` : 'prévia'
  pl.getCell('I4').value = 'Vigência'
  pl.getCell('L4').value = 'Início:'
  pl.getCell('M4').value = dataUtc(m.de)
  pl.getCell('M4').numFmt = DATA
  pl.getCell('P4').value = 'Data de emissão do BMS'
  pl.getCell('I5').value = c.vigencia_inicio
    ? `${br(c.vigencia_inicio)} A ${br(c.vigencia_fim)}`
    : ''
  pl.getCell('L5').value = 'Final:'
  pl.getCell('M5').value = dataUtc(m.ate)
  pl.getCell('M5').numFmt = DATA
  pl.getCell('P5').value = dataUtc(cab.emissao ?? new Date().toISOString().slice(0, 10))
  pl.getCell('P5').numFmt = DATA
  pl.getCell('B6').value = 'Obra:'
  pl.getCell('C6').value = cab.obra.nome
  pl.getCell('I6').value = 'Objeto Contratual'
  pl.getCell('I7').value = c.cliente ?? ''
  pl.getCell('P6').value = 'Centro de Custo'
  pl.getCell('P7').value = cab.obra.codigo ?? ''
  pl.getCell('B8').value = 'Situação:'
  pl.getCell('C8').value =
    cab.situacao === 'fechada' ? 'Medição fechada' : 'Medição aberta (calculada agora)'
  const h1 = pl.getRow(10)
  h1.getCell(2).value = 'Item'
  h1.getCell(3).value = 'Descrição'
  h1.getCell(4).value = 'Centro de custo do item'
  h1.getCell(5).value = 'Bases Contratuais'
  h1.getCell(9).value = 'Realizado'
  h1.getCell(16).value = 'A Realizar'
  const h2 = pl.getRow(11)
  ;[
    'unid.',
    'Qtde',
    'Preço Unitário',
    'Valor Total (R$)',
    'Acumulado Anterior',
    null,
    'Período',
    null,
    'Acumulado Atual',
    null,
    null,
    'Saldo'
  ].forEach((t, i) => {
    if (t) h2.getCell(5 + i).value = t
  })
  const h3 = pl.getRow(12)
  ;[
    null,
    null,
    '(R$)',
    null,
    'Qtde',
    'Valor (R$)',
    'Qtde',
    'Valor (R$)',
    'Qtde',
    'Valor (R$)',
    '%',
    'Qtde',
    'Valor (R$)',
    '%'
  ].forEach((t, i) => {
    if (t) h3.getCell(5 + i).value = t
  })
  for (const row of [h1, h2, h3]) row.eachCell((cell) => negrito(cell))

  // grupos e itens
  let r = 13
  const linhaGrupo = new Map<string, number>()
  for (const g of doContrato) {
    const itens = itensDo(g.grupo_id)
    const gr = r
    linhaGrupo.set(g.grupo_id, gr)
    const row = pl.getRow(gr)
    row.getCell(2).value = Number(g.codigo) || g.codigo
    row.getCell(3).value = g.nome
    row.font = { bold: true }
    r++
    const ini = r
    for (const it of itens) {
      const x = pl.getRow(r)
      const lm = linhaMem.get(it.item_id)
      x.getCell(2).value = it.codigo
      x.getCell(3).value = it.descricao
      x.getCell(5).value = it.unidade
      x.getCell(6).value = it.quantidade_contratada
      x.getCell(7).value = lm ? f(`Memoria!$D${lm}`, it.preco_unitario) : it.preco_unitario
      x.getCell(8).value = f(`F${r}*G${r}`, it.valor_contratado ?? 0)
      x.getCell(9).value = it.quantidade_anterior
      x.getCell(10).value = f(`I${r}*G${r}`, it.valor_anterior)
      x.getCell(11).value = lm
        ? f(
            it.modo === 'quantidade' ? `Memoria!AJ${lm}` : `Memoria!AJ${lm}*Memoria!C${lm}`,
            it.quantidade_periodo
          )
        : it.quantidade_periodo
      x.getCell(12).value = f(`G${r}*K${r}`, it.valor_periodo)
      x.getCell(13).value = f(`I${r}+K${r}`, it.quantidade_acumulada)
      x.getCell(14).value = f(`M${r}*G${r}`, it.valor_acumulado)
      x.getCell(15).value = f(`IF(H${r}=0,"",N${r}/H${r})`, it.percentual ?? '')
      x.getCell(16).value = f(`F${r}-M${r}`, it.quantidade_saldo ?? 0)
      x.getCell(17).value = f(`P${r}*G${r}`, it.valor_saldo ?? 0)
      x.getCell(18).value = f(
        `IF(H${r}=0,"",Q${r}/H${r})`,
        it.percentual == null ? '' : 1 - it.percentual
      )
      ;[6, 9, 11, 13, 16].forEach((k) => (x.getCell(k).numFmt = QTD))
      x.getCell(7).numFmt = PRECO
      ;[8, 10, 12, 14, 17].forEach((k) => (x.getCell(k).numFmt = MOEDA))
      ;[15, 18].forEach((k) => (x.getCell(k).numFmt = PCT))
      r++
    }
    const fim = r - 1
    for (const [col, v] of [
      [8, g.valor_contratado],
      [10, g.valor_anterior],
      [12, g.valor_periodo],
      [14, g.valor_acumulado],
      [17, g.valor_saldo]
    ] as const) {
      const L = letra(col)
      row.getCell(col).value = itens.length ? f(`SUM(${L}${ini}:${L}${fim})`, v) : 0
      row.getCell(col).numFmt = MOEDA
    }
    row.getCell(15).value = f(`IF(H${gr}=0,"",N${gr}/H${gr})`, g.percentual ?? '')
    row.getCell(15).numFmt = PCT
    r++
  }
  const somaGrupos = (col: number): string =>
    [...linhaGrupo.values()].map((l) => `${letra(col)}${l}`).join('+') || '0'
  const t = m.totais
  const rTot = r + 1
  const tot = pl.getRow(rTot)
  tot.getCell(3).value = 'Valor total do contrato'
  tot.getCell(8).value = f(somaGrupos(8), t.valor_contratado)
  tot.getCell(10).value = f(somaGrupos(10), t.valor_anterior)
  tot.getCell(12).value = f(somaGrupos(12), t.valor_periodo)
  tot.getCell(14).value = f(somaGrupos(14), t.valor_acumulado)
  tot.getCell(15).value = f(`IF(H${rTot}=0,0,N${rTot}/H${rTot})`, t.percentual ?? 0)
  tot.getCell(17).value = f(somaGrupos(17), t.valor_saldo)
  tot.font = { bold: true }
  const rFat = rTot + 3
  const fat = pl.getRow(rFat)
  fat.getCell(3).value = 'Valor total faturado'
  fat.getCell(8).value = f(`H${rTot}`, t.valor_contratado)
  fat.getCell(10).value = f(`J${rTot}`, t.valor_anterior)
  fat.getCell(12).value = f(`L${rTot}`, t.valor_periodo)
  fat.getCell(14).value = f(`N${rTot}`, t.valor_acumulado)
  fat.getCell(15).value = f(`IF(H${rFat}=0,0,N${rFat}/H${rFat})`, t.percentual ?? 0)
  fat.getCell(17).value = f(`Q${rTot}`, t.valor_saldo)
  fat.font = { bold: true }
  for (const row of [tot, fat]) {
    ;[8, 10, 12, 14, 17].forEach((k) => (row.getCell(k).numFmt = MOEDA))
    row.getCell(15).numFmt = PCT
  }

  // materiais
  let refMat: string | null = null
  if (m.materiais.length || t.materiais_bdi) {
    const mat = wb.addWorksheet('MATERIAIS')
    mat.getCell('B2').value = 'CONTROLE DE MATERIAIS FORNECIDOS'
    negrito(mat.getCell('B2'))
    ;['PRODUTO', 'QNTD', 'R$ UNT', 'R$ TOTAL', 'NF', 'EMISSÃO', 'FORNECEDOR', 'UNID.'].forEach(
      (x, i) => {
        mat.getRow(3).getCell(2 + i).value = x
        negrito(mat.getRow(3).getCell(2 + i))
      }
    )
    let rm = 4
    for (const x of m.materiais) {
      const row = mat.getRow(rm)
      row.getCell(2).value = x.descricao
      row.getCell(3).value = x.quantidade
      row.getCell(4).value = x.custo_unitario
      row.getCell(5).value = f(`C${rm}*D${rm}`, x.custo_total)
      row.getCell(6).value = x.documento
      row.getCell(7).value = dataUtc(x.data)
      row.getCell(7).numFmt = DATA
      row.getCell(8).value = x.fornecedor
      row.getCell(9).value = x.unidade
      ;[4, 5].forEach((k) => (row.getCell(k).numFmt = MOEDA))
      rm++
    }
    const rc = rm
    mat.getCell(`D${rc}`).value = 'TOTAL CUSTO'
    mat.getCell(`E${rc}`).value = f(
      m.materiais.length ? `SUM(E4:E${rm - 1})` : '0',
      t.materiais_custo
    )
    mat.getCell(`D${rc + 1}`).value = 'BDI'
    mat.getCell(`E${rc + 1}`).value = t.materiais_bdi
    mat.getCell(`E${rc + 1}`).numFmt = PCT
    mat.getCell(`D${rc + 2}`).value = 'TOTAL'
    mat.getCell(`E${rc + 2}`).value = f(`(E${rc}*E${rc + 1})+E${rc}`, t.materiais_periodo)
    ;[rc, rc + 2].forEach((k) => (mat.getCell(`E${k}`).numFmt = MOEDA))
    mat.getColumn(2).width = 40
    mat.getColumn(8).width = 30
    refMat = `MATERIAIS!E${rc + 2}`
  }

  // EXTRA (equipes extras + materiais)
  const rEx = rFat + 5
  pl.getCell(`K${rEx}`).value = 'EXTRA'
  pl.getCell(`L${rEx}`).value = f(
    [refTotalExtras, refMat].filter(Boolean).join('+') || '0',
    t.extra_periodo
  )
  pl.getCell(`L${rEx}`).numFmt = MOEDA
  negrito(pl.getCell(`K${rEx}`))
  if (!refTotalExtras && t.extras_periodo) pl.getCell(`L${rEx}`).value = t.extra_periodo

  // rateio de centros de custo (o informado ou por produção vai na Planilha; o percentual, na aba)
  const origem = m.rateio_municipios[0]?.origem ?? null
  const rRat = rEx + 2
  pl.getCell(`B${rRat}`).value = 'Rateio de centro de custos'
  negrito(pl.getCell(`B${rRat}`))
  pl.getCell(`B${rRat + 1}`).value = 'Setor'
  pl.getCell(`D${rRat + 1}`).value = 'Centro de Custos'
  pl.getCell(`G${rRat + 1}`).value = '%'
  pl.getCell(`H${rRat + 1}`).value = 'Valor (R$)'
  if (origem === 'percentual') {
    pl.getCell(`B${rRat + 2}`).value = 'Conforme planilha em anexo.'
  } else {
    m.rateio_municipios.forEach((x, i) => {
      const k = rRat + 2 + i
      pl.getCell(`B${k}`).value = x.municipio
      pl.getCell(`D${k}`).value = x.centro_custo
      pl.getCell(`G${k}`).value = x.percentual ?? 0
      pl.getCell(`G${k}`).numFmt = PCT
      pl.getCell(`H${k}`).value = f(`G${k}*$L$${rFat}`, x.valor ?? 0)
      pl.getCell(`H${k}`).numFmt = MOEDA
    })
  }
  pl.getColumn(2).width = 8
  pl.getColumn(3).width = 52
  for (let k = 5; k <= 18; k++) pl.getColumn(k).width = 15

  // rateio por projeto
  const projetos = new Map<string, string[]>()
  for (const g of doContrato) {
    if (!g.apropriacao) continue
    projetos.set(g.apropriacao, [
      ...(projetos.get(g.apropriacao) ?? []),
      `Planilha!L${linhaGrupo.get(g.grupo_id)}`
    ])
  }
  if (projetos.size) {
    const rp = wb.addWorksheet('RATEIO PROJETOS')
    rp.getCell('B2').value = 'PROJETO'
    rp.getCell('C2').value = 'VALOR'
    let k = 3
    for (const [nome, refs] of projetos) {
      rp.getCell(`B${k}`).value = nome
      const v = m.rateio_projetos.find((x) => x.apropriacao === nome)?.valor ?? 0
      rp.getCell(`C${k}`).value = f(refs.join('+'), v)
      rp.getCell(`C${k}`).numFmt = MOEDA
      k++
    }
    rp.getCell(`C${k}`).value = f(
      `SUM(C3:C${k - 1})`,
      m.rateio_projetos.reduce((s, x) => s + x.valor, 0)
    )
    rp.getCell(`C${k}`).numFmt = MOEDA
    rp.getColumn(2).width = 30
    rp.getColumn(3).width = 18
  }

  // rateio por município
  if (origem === 'percentual' && m.rateio_municipios.length) {
    const rm = wb.addWorksheet('RATEIO MUNICIPIOS')
    rm.getCell('A1').value = 'Rodovia'
    rm.getCell('B1').value = 'Municipio'
    rm.getCell('C1').value = 'Valor (R$)'
    rm.getCell('D2').value = 'Centro de Custo'
    rm.getCell('E2').value = 'R$/ CC'
    rm.getCell('F2').value = '%'
    const linhas = m.rateio_municipios
    const rTotal = 3 + linhas.length
    linhas.forEach((x, i) => {
      const k = 3 + i
      rm.getCell(`A${k}`).value = x.rodovia
      rm.getCell(`B${k}`).value = x.municipio
      rm.getCell(`D${k}`).value = x.centro_custo
      rm.getCell(`E${k}`).value = f(`$E$${rTotal}*F${k}`, x.valor ?? 0)
      rm.getCell(`E${k}`).numFmt = MOEDA
      rm.getCell(`F${k}`).value = x.percentual ?? 0
      rm.getCell(`F${k}`).numFmt = PCT
    })
    rm.getCell(`A${rTotal}`).value = 'VALOR DA MEDIÇÃO (R$)'
    rm.getCell(`E${rTotal}`).value = f(`Planilha!L${rFat}`, t.valor_periodo)
    rm.getCell(`E${rTotal}`).numFmt = MOEDA
    rm.getColumn(2).width = 24
    rm.getColumn(4).width = 18
    rm.getColumn(5).width = 16
  } else if (o.rateio?.some((x) => x.km_inicial != null)) {
    const dv = wb.addWorksheet('DIV MUNICIPIOS')
    dv.getCell('B2').value = 'RATEIO POR MUNICÍPIOS'
    ;['Cidade', 'BR', 'KM INICIAL', 'KM FINAL', 'EXTENSÃO', 'Lançamentos', '%', 'Faturado'].forEach(
      (x, i) => {
        dv.getRow(6).getCell(2 + i).value = x
      }
    )
    o.rateio
      .filter((x) => x.km_inicial != null && x.km_final != null)
      .forEach((x, i) => {
        const k = 7 + i
        const calc = m.rateio_municipios.find((y) => y.municipio === x.municipio)
        dv.getCell(`B${k}`).value = x.municipio
        dv.getCell(`C${k}`).value = (x.rodovia ?? '').replace(/^BR-?0*/i, '') || x.rodovia
        dv.getCell(`D${k}`).value = x.km_inicial
        dv.getCell(`E${k}`).value = x.km_final
        dv.getCell(`F${k}`).value = f(`E${k}-D${k}`, Number(x.km_final) - Number(x.km_inicial))
        dv.getCell(`G${k}`).value = calc?.lancamentos ?? null
        dv.getCell(`H${k}`).value = calc?.percentual ?? null
        dv.getCell(`H${k}`).numFmt = PCT
        dv.getCell(`I${k}`).value = calc?.valor ?? null
        dv.getCell(`I${k}`).numFmt = MOEDA
      })
    dv.getColumn(2).width = 24
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

export function nomeArquivoBm(m: MedicaoDisponibilidade, numero: number | null): string {
  const c = m.contrato.numero.replace(/[^\w.-]+/g, '-')
  return `Boletim ${numero ? `nº ${numero}` : 'prévia'} - contrato ${c} - ${m.de.slice(0, 7)}.xlsx`
}
