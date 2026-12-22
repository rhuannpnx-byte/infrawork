import ExcelJS from 'exceljs'
import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import type { GradeIndireto } from '@/lib/indireto/grade'
import { headerLabel } from '../template-builder'
import {
  ABA_INDIRETO,
  exportarGradeIndireto,
  gerarModeloGradeIndireto,
  gradeIndiretoParaEnvio,
  parseGradeIndireto,
  specGradeIndireto,
  type ContextoGradeIndireto,
  type EnvioImportacao
} from './indireto-grade'

const ctxModelo = { empresaNome: 'Empresa', obraCodigo: 'OB.01', obraNome: 'Obra de teste' }
const ancora = { ano: 2026, mes: 11 }

const recursos: ContextoGradeIndireto['recursos'] = [
  {
    id: 'r1',
    codigo: 'ADM-001',
    grupo: 'ADM',
    nome: 'Engenheiro residente',
    unidade: 'mês',
    preco_vigente: 28000
  },
  {
    id: 'r2',
    codigo: null,
    grupo: 'MVE',
    nome: 'Caminhonete 4x4',
    unidade: 'mês',
    preco_vigente: 9500
  },
  {
    id: 'r3',
    codigo: 'CB-001',
    grupo: 'COMBUSTIVEL',
    nome: 'Óleo diesel S10',
    unidade: 'L',
    preco_vigente: null
  },
  {
    id: 'r4',
    codigo: 'MO-020',
    grupo: 'MO',
    nome: 'Engenheiro Civil - B',
    unidade: 'mês',
    preco_vigente: 19000
  }
]

/** Grade com grupo, subgrupo, linha sem grupo, linha avulsa e o mesmo recurso em dois grupos. */
const grade: GradeIndireto = {
  meses: 3,
  grupos: [
    { id: 'g1', parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
    { id: 'g1a', parent_id: 'g1', nome: 'Topografia', ordem: 0 },
    { id: 'g2', parent_id: null, nome: 'Aluguéis', ordem: 1 }
  ],
  insumos: [
    {
      insumo_id: 'i0',
      recurso_id: null,
      avulsa: true,
      grupo_id: null,
      codigo: null,
      nome: 'Seguro da obra',
      grupo: null,
      unidade: 'vb',
      preco: 5000,
      ordem: 0,
      observacao: null,
      qtd: { '1': 1 }
    },
    {
      insumo_id: 'i1',
      recurso_id: 'r1',
      grupo_id: 'g1',
      codigo: 'ADM-001',
      nome: 'Engenheiro residente',
      grupo: 'ADM',
      unidade: 'mês',
      preco: 28000,
      ordem: 0,
      observacao: null,
      qtd: { '1': 1, '2': 1, '3': 0.5 }
    },
    {
      insumo_id: 'i2',
      recurso_id: 'r2',
      grupo_id: 'g1a',
      codigo: null,
      nome: 'Caminhonete 4x4',
      grupo: 'MVE',
      unidade: 'mês',
      preco: 9500,
      ordem: 0,
      observacao: null,
      qtd: { '2': 2, '3': 1.234567 }
    },
    {
      insumo_id: 'i3',
      recurso_id: 'r2',
      grupo_id: 'g2',
      codigo: null,
      nome: 'Caminhonete 4x4',
      grupo: 'MVE',
      unidade: 'mês',
      preco: 9500,
      ordem: 0,
      observacao: null,
      qtd: { '1': 1 }
    },
    {
      insumo_id: 'i4',
      recurso_id: null,
      avulsa: true,
      grupo_id: 'g2',
      codigo: null,
      nome: 'Alojamento',
      grupo: null,
      unidade: 'mês',
      preco: 1200,
      ordem: 1,
      observacao: null,
      qtd: { '1': 5, '2': 10, '3': 10 }
    }
  ]
}

async function abrir(blob: Blob): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await blob.arrayBuffer())
  return wb
}

/** Planilha "à mão" com o cabeçalho do modelo de `meses` meses (sem as colunas de fórmula). */
function planilha(meses: number, linhas: unknown[][], extras: string[] = []): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(ABA_INDIRETO)
  const spec = specGradeIndireto(meses, ancora).sheets[0]!
  // as colunas extras (meses além da grade) ficam logo depois dos meses, antes das da regra
  const cols = spec.columns.filter((c) => !c.calculada)
  const fimMeses = cols.findIndex((c) => c.key === 'regra')
  ws.addRow([
    ...cols.slice(0, fimMeses).map(headerLabel),
    ...extras,
    ...cols.slice(fimMeses).map(headerLabel)
  ])
  for (const l of linhas) ws.addRow(l)
  return wb
}

let seq = 0
const idSeq = (): string => `novo-${++seq}`

/** Custo exato de cada grupo do envio (Σ quantidade × preço), em centavos no fim. */
function custoPorGrupo(envio: EnvioImportacao): Map<string, number> {
  const nome = new Map(envio.grupos.map((g) => [g.id, g]))
  const raiz = (id: string | null): string => {
    const g = id ? nome.get(id) : undefined
    if (!g) return '(sem grupo)'
    return g.parent_id ? nome.get(g.parent_id)!.nome : g.nome
  }
  const soma = new Map<string, Decimal>()
  for (const i of envio.insumos) {
    const preco = i.preco ?? 0
    const t = Object.values(i.qtd).reduce(
      (s: Decimal, q) => s.plus(new Decimal(q ?? 0).times(preco)),
      new Decimal(0)
    )
    const k = raiz(i.grupo_id)
    soma.set(k, (soma.get(k) ?? new Decimal(0)).plus(t))
  }
  return new Map([...soma].map(([k, v]) => [k, v.toDecimalPlaces(2).toNumber()]))
}

describe('planilha do indireto mês a mês', () => {
  it('monta as colunas no formato da planilha de planejamento, com o mês do calendário', () => {
    const spec = specGradeIndireto(14, ancora, { codigo: 'IND.01', descricao: 'Administração' })
    const cab = spec.sheets[0]!.columns.map((c) => c.header)
    expect(cab.slice(0, 10)).toEqual([
      'Item',
      'Descrição',
      'Origem',
      'Código do recurso',
      'Grupo do recurso',
      'Und',
      'Quant.',
      'Preço unitário (R$)',
      'Total (R$)',
      'Mês 1 (nov/26)'
    ])
    expect(cab).toContain('Mês 14 (dez/27)')
    expect(spec.fileName).toBe('indireto-IND.01-mes-a-mes.xlsx')
  })

  it('exportar e importar fecha o ciclo: os mesmos grupos, linhas e ids', async () => {
    const wb = await abrir(
      await exportarGradeIndireto(ctxModelo, grade, ancora, {
        codigo: 'IND.01',
        descricao: 'Administração local'
      })
    )
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Listas',
      'Instruções',
      ABA_INDIRETO,
      'Exemplo'
    ])
    // linha de título com o subtotal em fórmula; linha de TOTAL no fim
    const ws = wb.getWorksheet(ABA_INDIRETO)!
    const descricoes = Array.from({ length: 9 }, (_, i) =>
      String(ws.getRow(i + 2).getCell(2).value)
    )
    expect(descricoes).toEqual([
      'Seguro da obra',
      'Mão de obra indireta',
      'Engenheiro residente',
      'Topografia',
      'Caminhonete 4x4',
      'Aluguéis',
      'Caminhonete 4x4',
      'Alojamento',
      'TOTAL'
    ])
    const formula = (r: number, c: number): string =>
      (ws.getRow(r).getCell(c).value as { formula?: string } | null)?.formula ?? ''
    expect(formula(3, 9)).toBe('SUM(I4:I4,I6:I6)')
    expect(formula(5, 9)).toBe('SUM(I6:I6)')
    expect(formula(10, 9)).toBe('SUM(I2:I2,I4:I4,I6:I6,I8:I9)')
    expect(formula(3, 10)).toBe('SUMPRODUCT(J4:J4,H4:H4)+SUMPRODUCT(J6:J6,H6:H6)')

    const r = parseGradeIndireto(wb, { meses: 3, recursos, grade })
    expect(r.formato).toBe('modelo')
    expect(r.errosGerais).toEqual([])
    expect(r.rows.flatMap((x) => [...x.erros, ...x.avisos])).toEqual([])
    expect(
      r.rows.map((x) => [x.acao, x.data.tipo, x.data.grupo, x.data.subgrupo, x.data.descricao])
    ).toEqual([
      ['atualizar', 'linha', null, null, 'Seguro da obra'],
      ['atualizar', 'grupo', 'Mão de obra indireta', null, 'Mão de obra indireta'],
      ['atualizar', 'linha', 'Mão de obra indireta', null, 'Engenheiro residente'],
      ['atualizar', 'grupo', 'Mão de obra indireta', 'Topografia', 'Topografia'],
      ['atualizar', 'linha', 'Mão de obra indireta', 'Topografia', 'Caminhonete 4x4'],
      ['atualizar', 'grupo', 'Aluguéis', null, 'Aluguéis'],
      ['atualizar', 'linha', 'Aluguéis', null, 'Caminhonete 4x4'],
      ['atualizar', 'linha', 'Aluguéis', null, 'Alojamento']
    ])

    const envio = gradeIndiretoParaEnvio(r.rows, 3, grade, { novoId: idSeq })
    expect(envio.grupos).toEqual([
      { id: 'g1', parent_id: null, nome: 'Mão de obra indireta', ordem: 0 },
      { id: 'g1a', parent_id: 'g1', nome: 'Topografia', ordem: 1 },
      { id: 'g2', parent_id: null, nome: 'Aluguéis', ordem: 2 }
    ])
    expect(
      envio.insumos.map((i) => [i.insumo_id, i.grupo_id, i.recurso_id ?? i.descricao])
    ).toEqual([
      ['i0', null, 'Seguro da obra'],
      ['i1', 'g1', 'r1'],
      ['i2', 'g1a', 'r2'],
      ['i3', 'g2', 'r2'],
      ['i4', 'g2', 'Alojamento']
    ])
    expect(envio.insumos[2]!.qtd).toEqual({ '1': null, '2': 2, '3': 1.234567 })
    expect(envio.insumos[4]).toMatchObject({ unidade: 'mês', preco: 1200 })
    expect(envio.ficamDeFora).toEqual([])
  })

  it('o modelo em branco é lido sem linhas, e o exemplo não é importado', async () => {
    const wb = await abrir(await gerarModeloGradeIndireto(ctxModelo, 6, ancora))
    const r = parseGradeIndireto(wb, { meses: 6, recursos })
    expect(r.errosGerais).toEqual([])
    expect(r.rows).toEqual([])
  })

  it('modelo preenchido à mão: título, subgrupo pela numeração, avulsa, cadastro e recurso novo', () => {
    // Item, Descrição, Origem, Código, Grupo do recurso, Und, Preço, Mês 1, Mês 2
    const wb = planilha(2, [
      ['1', 'Mão de obra indireta'],
      ['1.1', 'Engenheiro', 'Cadastro', 'ADM-001', '', '', '', 1, 1],
      ['1.2', 'Topografia'],
      ['1.2.1', 'Caminhonete 4x4', 'Cadastro', '', 'Equipamento', '', '', '', 2],
      ['2', 'Água e luz'],
      ['2.1', 'Água', '', '', '', 'mês', 2200, 1, 1],
      ['2.2', 'Internet', 'Avulsa', '', '', '', 1100, 1, ''],
      ['2.3', 'Gasolina', 'Cadastro', '', 'Combustível', 'L', 6.1, 100, ''],
      ['', 'SUB-TOTAL 2']
    ])
    const r = parseGradeIndireto(wb, { meses: 2, recursos })
    expect(r.rows.map((x) => [x.acao, x.data.tipo, x.data.subgrupo, x.data.recurso_id])).toEqual([
      ['criar', 'grupo', null, null],
      ['criar', 'linha', null, 'r1'],
      ['criar', 'grupo', 'Topografia', null],
      ['criar', 'linha', 'Topografia', 'r2'],
      ['criar', 'grupo', null, null],
      ['criar', 'linha', null, null],
      ['erro', 'linha', null, null],
      ['criar', 'linha', null, null]
    ])
    expect(r.rows[5]!.data).toMatchObject({ avulsa: true, unidade: 'mês', preco: 2200 })
    expect(r.rows[6]!.erros.map((e) => e.code)).toEqual(['CAMPO_OBRIGATORIO'])
    expect(r.rows[7]!.motivo).toBe('recurso novo no cadastro')
    const envio = gradeIndiretoParaEnvio([r.rows[4]!, r.rows[7]!], 2, undefined, { novoId: idSeq })
    expect(envio.insumos[0]).toMatchObject({
      recurso: { grupo: 'COMBUSTIVEL', codigo: null, nome: 'Gasolina', unidade: 'L', preco: 6.1 },
      qtd: { '1': 100, '2': null }
    })
  })

  it('preço e unidade diferentes do cadastro viram aviso; mês além do limite é erro', () => {
    const wb = planilha(
      1,
      [
        ['', 'Engenheiro residente', 'Cadastro', '', '', 'h', 30000, 1, 3],
        ['', 'Diesel', '', 'CB-001', '', 'L', 6.4, 500]
      ],
      ['Mês 2 (dez/26)']
    )
    const r = parseGradeIndireto(wb, { meses: 1, recursos })
    expect(r.rows.map((x) => [x.acao, x.data.recurso_id])).toEqual([
      ['erro', 'r1'],
      ['criar', 'r3']
    ])
    expect(r.rows[0]!.erros.map((e) => e.code)).toEqual(['MES_ALEM_DO_LIMITE'])
    expect(r.rows[0]!.avisos.map((a) => a.code)).toEqual(['PRECO_DIFERENTE', 'UNIDADE_DIFERENTE'])
    expect(r.rows[1]!.avisos.map((a) => a.code)).toEqual(['PRECO_DIFERENTE'])
  })

  it('lê o modelo anterior (uma linha por recurso, sem grupos)', () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(ABA_INDIRETO)
    ws.addRow([
      'Grupo*',
      'Código',
      'Insumo*',
      'Unidade*',
      'Custo unitário (R$)',
      'Mês 1 (nov/26)',
      'Mês 2 (dez/26)',
      'Total (qtd)'
    ])
    ws.addRow(['Administrativo', 'ADM-001', 'Engenheiro residente', 'mês', '', 1, 1])
    ws.addRow(['Equipamento', '', 'Caminhonete 4x4', 'mês', '', '', 2])
    ws.addRow(['Administrativo', '', 'Engenheiro residente', 'mês', '', 1, ''])
    const r = parseGradeIndireto(wb, { meses: 2, recursos })
    expect(r.formato).toBe('modelo-anterior')
    expect(r.rows.map((x) => [x.acao, x.data.recurso_id, x.data.grupo, x.data.qtd])).toEqual([
      ['criar', 'r1', null, { '1': 1, '2': 1 }],
      ['criar', 'r2', null, { '2': 2 }],
      ['erro', 'r1', null, { '1': 1 }]
    ])
    expect(r.rows[2]!.erros[0]!.code).toBe('LINHA_REPETIDA')
  })
})

/**
 * A aba do indireto de uma planilha de planejamento, no formato da planilha do Lote 14: cabeçalho em duas linhas
 * (ITEM, DESCRIÇÃO, UND, QUANT, VALOR R$ › UNITÁRIO, TOTAL, Total da distribuição e os meses em data), taxas no
 * topo, grupos com total, subgrupos sem total, SUB-TOTAL e a distribuição em fração.
 */
function planilhaDePlanejamento(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Folha')
  const ws = wb.addWorksheet('Indireto')
  // colunas: O=15 ITEM, P=16 DESCRIÇÃO, Q=17 UND, R=18 QUANT, S=19 UNIT, T=20 TOTAL, U=21 dist, V=22.. meses
  const cel = (r: number, c: number, v: ExcelJS.CellValue): void => {
    ws.getRow(r).getCell(c).value = v
  }
  cel(9, 16, 'ADM / APOIO')
  cel(10, 15, 'ITEM')
  cel(10, 16, 'DESCRIÇÃO')
  cel(10, 17, 'UND')
  cel(10, 18, 'QUANT')
  cel(10, 19, 'VALOR R$')
  cel(11, 19, 'UNITÁRIO')
  cel(11, 20, 'TOTAL')
  cel(11, 21, 'Total')
  // jan/25 a jun/26 (18 meses); os valores começam em abr/25 (coluna Y = 25) e vão por 12 meses
  for (let m = 0; m < 18; m++) {
    const c = ws.getRow(11).getCell(22 + m)
    c.value = new Date(Date.UTC(2025, m, 1))
    c.numFmt = 'mmm/yy'
  }
  let r = 13
  const linha = (
    item: string | number | null,
    desc: string,
    und: string | number | null,
    quant: number | null,
    unit: number | null,
    total: number | null,
    meses = 12
  ): void => {
    cel(r, 15, item)
    cel(r, 16, desc)
    cel(r, 17, und)
    cel(r, 18, quant)
    cel(r, 19, unit)
    cel(r, 20, total)
    if (meses > 0) {
      cel(r, 21, 1)
      for (let k = 0; k < 3; k++) cel(r, 22 + k, 0)
      for (let k = 0; k < meses; k++) cel(r, 25 + k, 1 / meses)
    }
    r++
  }
  const titulo = (item: string | number, desc: string, total: number | null): void => {
    cel(r, 15, item)
    cel(r, 16, desc)
    cel(r, 20, total)
    r++
  }
  titulo('', 'TOTAL CUSTO INDIRETO', null)
  cel(r, 15, 1)
  cel(r, 16, 'TAXA DE ADM')
  cel(r, 17, 'Tx %')
  cel(r, 18, 0.075)
  cel(r, 20, 2346341.6)
  r++
  cel(r, 15, 2)
  cel(r, 16, 'IMPOSTO SOBRE FATURAMENTO')
  cel(r, 18, 0.1023)
  r++
  cel(r, 16, 'FUNDO DE RESERVA')
  r += 2
  titulo(4, 'MÃO DE OBRA', 272880)
  titulo(1, 'ADM / APOIO', null)
  linha('1.1', 'Engenheiro Civil - A', null, null, null, 0)
  linha('1.2', 'Engenheiro Civil - B', null, 1, null, 212240)
  linha('1.4', 'Encarregado Geral - B', null, 1, null, 60640)
  titulo(1, 'SUB-TOTAL 1', 272880)
  titulo(6, 'COMBUSTÍVEL E LUBRIFICANTES', 200940)
  titulo(1, 'ADM / APOIO', null)
  linha('1.1', 'Carro Engenheiro', 1, null, null, 23640)
  linha('1.3', 'Carro Encarregado', 3, null, null, 177300)
  titulo(8, 'ALUGUÉIS', 280800)
  linha('8.1', 'Canteiro / Escritorio', 'mês', 12, 6500, 78000)
  linha('8.2', 'Casa Adm', 'mês', 12, 1600, 19200)
  linha('8.3', 'Alojamento 1', 'mês', 12, 12000, 144000)
  linha('8.4', 'Alojamento 2', 'mês', 12, 1100, 13200)
  linha('8.5', 'Alojamento 3', 'mês', 12, 2200, 26400)
  // alimentação: 458,066667 pessoas-mês × 26 dias = 11.909,733333 refeições
  const almoco = 11909.733333
  const jantar = 9527.786667
  titulo(13, 'ALIMENTAÇÃO ', 590903.31)
  linha('13.1', 'ALIMENTAÇÃO - Almoço', 'und', almoco, 22, almoco * 22)
  linha('13.2', 'ALIMENTAÇÃO - Jantar', 'und', jantar, 22, jantar * 22)
  linha('13.3', 'ALIMENTAÇÃO - Café da Manhã', 'und', almoco, 8, almoco * 8)
  linha('13.4', 'ALIMENTAÇÃO - Supermercado', 'mês', 12, 1000, 12000)
  linha('13.5', 'ALIMENTAÇÃO - Integração', 'mês', 12, 1000, 12000)
  titulo(15, 'SEGURANÇA DO TRABALHO', 10000)
  linha('15.1', 'Placas de Segurança', 'vb', 1, 10000, 10000, 0)
  titulo(16, 'CURSOS E TREINAMENTOS', 0)
  cel(r, 15, 'TOTAL')
  cel(r, 20, 1355543.31)
  return wb
}

describe('aba do indireto de uma planilha de planejamento', () => {
  const ctx = (meses: number): ContextoGradeIndireto => ({ meses, recursos })

  it('lê grupos, subgrupos e linhas; total, subtotal e taxas ficam de fora', () => {
    const r = parseGradeIndireto(planilhaDePlanejamento(), ctx(12))
    expect(r.formato).toBe('planejamento')
    expect(r.meses).toBe(12)
    expect(r.errosGerais.map((e) => e.code)).toEqual(['TAXAS_FORA'])
    expect(r.rows.filter((x) => x.data.tipo === 'grupo').map((x) => x.data.descricao)).toEqual([
      'MÃO DE OBRA',
      'ADM / APOIO',
      'COMBUSTÍVEL E LUBRIFICANTES',
      'ADM / APOIO',
      'ALUGUÉIS',
      'ALIMENTAÇÃO',
      'SEGURANÇA DO TRABALHO',
      'CURSOS E TREINAMENTOS'
    ])
    const sub = r.rows.find((x) => x.data.descricao === 'Engenheiro Civil - B')!
    expect(sub.data).toMatchObject({
      grupo: 'MÃO DE OBRA',
      subgrupo: 'ADM / APOIO',
      avulsa: true,
      unidade: 'mês',
      preco: 17686.6667
    })
    // Mês 1 = abr/25, o primeiro mês com valor: 1 pessoa em cada um dos 12 meses
    expect(sub.data.qtd).toEqual(
      Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), 1]))
    )
    // a quantidade na coluna da unidade (combustível): 3 carros
    const carro = r.rows.find((x) => x.data.descricao === 'Carro Encarregado')!
    expect(carro.data).toMatchObject({ unidade: 'mês', preco: 4925 })
    expect(carro.data.qtd['1']).toBe(3)
    // linha zerada é ignorada; linha sem distribuição vai para o Mês 1
    expect(r.rows.find((x) => x.data.descricao === 'Engenheiro Civil - A')!.acao).toBe('pular')
    const placas = r.rows.find((x) => x.data.descricao === 'Placas de Segurança')!
    expect(placas.data.qtd).toEqual({ '1': 1 })
    expect(placas.avisos.map((a) => a.code)).toEqual(['SEM_DISTRIBUICAO'])
  })

  it('os grupos fecham com a planilha: Alimentação R$ 590.903,31', () => {
    const r = parseGradeIndireto(planilhaDePlanejamento(), ctx(12))
    const validas = r.rows.filter((x) => x.acao !== 'erro' && x.motivo !== 'linha zerada')
    const envio = gradeIndiretoParaEnvio(validas, 12, undefined, { novoId: idSeq })
    const custo = custoPorGrupo(envio)
    expect(custo.get('ALIMENTAÇÃO')).toBe(590903.31)
    expect(custo.get('ALUGUÉIS')).toBe(280800)
    expect(custo.get('COMBUSTÍVEL E LUBRIFICANTES')).toBe(200940)
    expect(custo.get('MÃO DE OBRA')).toBe(272880)
    expect(custo.get('SEGURANÇA DO TRABALHO')).toBe(10000)
    // o subgrupo de mesmo nome em dois grupos são dois subgrupos
    expect(
      envio.grupos.filter((g) => g.nome === 'ADM / APOIO').map((g) => g.parent_id)
    ).toHaveLength(2)
  })

  it('a grade aumenta quando a planilha tem mais meses', () => {
    const r = parseGradeIndireto(planilhaDePlanejamento(), ctx(6))
    expect(r.meses).toBe(12)
    expect(r.errosGerais.map((e) => e.code)).toEqual(['TAXAS_FORA', 'GRADE_AUMENTA'])
  })

  it('mão de obra com o mesmo nome no cadastro pode entrar ao preço do cadastro', () => {
    const r = parseGradeIndireto(planilhaDePlanejamento(), ctx(12))
    const eng = r.rows.find((x) => x.data.descricao === 'Engenheiro Civil - B')!
    expect(eng.data.sugerido).toMatchObject({ id: 'r4', rotulo: 'MO-020 Engenheiro Civil - B' })
    const sem = gradeIndiretoParaEnvio([eng], 12, undefined, { novoId: idSeq })
    expect(sem.insumos[0]).toMatchObject({ descricao: 'Engenheiro Civil - B', preco: 17686.6667 })
    const com = gradeIndiretoParaEnvio([eng], 12, undefined, { novoId: idSeq, ligarCadastro: true })
    expect(com.insumos[0]).toMatchObject({ recurso_id: 'r4' })
    expect(com.insumos[0]!.descricao).toBeUndefined()
  })
})

describe('planilha do indireto: linhas pelo efetivo', () => {
  const comRegras: GradeIndireto = {
    meses: 3,
    grupos: [{ id: 'ga', parent_id: null, nome: 'Alimentação', ordem: 0 }],
    insumos: [
      {
        insumo_id: 'a1',
        recurso_id: null,
        avulsa: true,
        grupo_id: 'ga',
        codigo: null,
        nome: 'Jantar',
        grupo: null,
        unidade: 'refeição',
        preco: 22,
        ordem: 0,
        observacao: null,
        regra: 'refeicao',
        regra_param: { dias_mes: 26, percentual: 80 },
        qtd: { '1': 41.6, '2': 62.4 }
      },
      {
        insumo_id: 'a2',
        recurso_id: null,
        avulsa: true,
        grupo_id: 'ga',
        codigo: null,
        nome: 'Alojamento',
        grupo: null,
        unidade: 'mês',
        preco: 1200,
        ordem: 1,
        observacao: null,
        regra: 'por_unidade',
        regra_param: { pessoas_por_unidade: 10, percentual: 100, minimo: 1 },
        qtd: { '1': 1, '2': 1 }
      },
      {
        insumo_id: 'a3',
        recurso_id: null,
        avulsa: true,
        grupo_id: 'ga',
        codigo: null,
        nome: 'Cozinheira',
        grupo: null,
        unidade: 'mês',
        preco: 3000,
        ordem: 2,
        observacao: null,
        conta_efetivo: true,
        come_na_obra: false,
        qtd: { '1': 1, '2': 1, '3': 1 }
      }
    ]
  }

  it('exportar e importar mantém a regra, os parâmetros e as marcas; a linha calculada vai sem quantidade', async () => {
    const wb = await abrir(
      await exportarGradeIndireto(ctxModelo, comRegras, ancora, {
        codigo: 'IND.02',
        descricao: 'Alimentação'
      })
    )
    const r = parseGradeIndireto(wb, { meses: 3, recursos, grade: comRegras })
    expect(r.rows.flatMap((x) => [...x.erros, ...x.avisos])).toEqual([])
    const linhas = r.rows.filter((x) => x.data.tipo === 'linha').map((x) => x.data)
    expect(
      linhas.map((l) => [l.descricao, l.regra, l.regra_param, l.conta_efetivo, l.come_na_obra])
    ).toEqual([
      ['Jantar', 'refeicao', { dias_mes: 26, percentual: 80 }, null, true],
      [
        'Alojamento',
        'por_unidade',
        { pessoas_por_unidade: 10, percentual: 100, minimo: 1 },
        null,
        true
      ],
      ['Cozinheira', null, null, true, false]
    ])
    const envio = gradeIndiretoParaEnvio(r.rows, 3, comRegras, { novoId: idSeq })
    expect(envio.insumos.map((i) => [i.insumo_id, i.regra, i.qtd])).toEqual([
      ['a1', 'refeicao', {}],
      ['a2', 'por_unidade', {}],
      ['a3', null, { '1': 1, '2': 1, '3': 1 }]
    ])
    expect(envio.insumos[2]).toMatchObject({ conta_efetivo: true, come_na_obra: false })
  })

  it('parâmetro fora do limite é erro na linha; em branco fica com o padrão', () => {
    const wb = planilha(2, [
      ['1', 'Alimentação'],
      ['1.1', 'Almoço', 'Avulsa', '', '', 'refeição', 22, '', '', 'Refeição', 40],
      ['1.2', 'Ônibus', 'Avulsa', '', '', 'mês', 9000, '', '', 'Por unidade', '', '', 0],
      ['1.3', 'Café', 'Avulsa', '', '', 'refeição', 8, '', '', 'Refeição']
    ])
    const r = parseGradeIndireto(wb, { meses: 2, recursos })
    const [, almoco, onibus, cafe] = r.rows
    expect(almoco!.erros.map((e) => [e.code, e.msg])).toEqual([
      ['REGRA_INVALIDA', 'Os dias por mês ficam entre 1 e 31.']
    ])
    expect(onibus!.erros.map((e) => e.code)).toEqual(['REGRA_INVALIDA'])
    expect(cafe!.erros).toEqual([])
    expect(cafe!.data.regra_param).toEqual({ dias_mes: 26, percentual: 100 })
  })

  it('arquivo sem as colunas da regra não mexe na regra das linhas', () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(ABA_INDIRETO)
    ws.addRow([
      'Item',
      'Descrição',
      'Origem',
      'Código do recurso',
      'Und',
      'Preço unitário (R$)',
      'Mês 1'
    ])
    ws.addRow(['1', 'Jantar', 'Avulsa', '', 'refeição', 22, 10])
    const r = parseGradeIndireto(wb, { meses: 1, recursos })
    expect(r.rows[0]!.data.regra).toBeUndefined()
    expect(r.rows[0]!.data.conta_efetivo).toBeUndefined()
    const envio = gradeIndiretoParaEnvio(r.rows, 1, undefined, { novoId: idSeq })
    expect(envio.insumos[0]).not.toHaveProperty('regra')
    expect(envio.insumos[0]!.qtd).toEqual({ '1': 10 })
  })

  it('planilha de planejamento: a mão de obra lida como pessoas entra no efetivo; o carro não', () => {
    const r = parseGradeIndireto(planilhaDePlanejamento(), { meses: 12, recursos })
    const eng = r.rows.find((x) => x.data.descricao === 'Engenheiro Civil - B')!
    expect(eng.data.conta_efetivo).toBe(true)
    const carro = r.rows.find((x) => x.data.descricao === 'Carro Encarregado')!
    expect(carro.data.conta_efetivo).toBeUndefined()
    const envio = gradeIndiretoParaEnvio([eng], 12, undefined, { novoId: idSeq })
    expect(envio.insumos[0]).toMatchObject({ conta_efetivo: true })
  })
})
