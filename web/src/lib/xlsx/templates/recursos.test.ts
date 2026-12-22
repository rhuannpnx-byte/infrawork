import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { linhaRecursoComSalario, parseRecursos, recursosToPayload, RECURSOS_SPEC } from './recursos'

const CABECALHO = RECURSOS_SPEC.sheets[0].columns.map((c) => c.header)

function planilha(linhas: Record<string, unknown>[]): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Recursos')
  ws.addRow(CABECALHO)
  const chaves = RECURSOS_SPEC.sheets[0].columns.map((c) => c.key)
  for (const l of linhas) ws.addRow(chaves.map((k) => l[k] ?? null))
  return wb
}

describe('importação de recursos com o preço pelo salário', () => {
  it('mão de obra por hora: o preço sai da conta do salário e a memória vai junto', () => {
    const r = parseRecursos(
      planilha([
        {
          grupo: 'Mão de obra',
          codigo: 'MO-003',
          nome: 'Pedreiro',
          unidade: 'h',
          preco: 10,
          salario: 2800,
          horas_normais: 220,
          he50: 20,
          he100: 8,
          encargos_perc: 85
        }
      ]),
      { recursos: [] }
    )
    const [l] = r.rows
    expect(l.erros).toEqual([])
    // (2800 + 20 × 12,7273 × 1,5 + 8 × 12,7273 × 2) × 1,85 = 6.263,09 por mês ÷ 248 h
    expect(l.data.preco).toBe(25.2544)
    expect(l.data.memoria).toEqual({
      tipo: 'salario',
      salario: 2800,
      horas_normais: 220,
      he50: 20,
      he100: 8,
      encargos_perc: 85
    })
    expect(l.avisos.map((a) => a.code)).toEqual(['PRECO_PELO_SALARIO'])
    expect(recursosToPayload(r.rows)[0]).toMatchObject({
      preco: 25.2544,
      memoria: { tipo: 'salario' }
    })
  })

  it('por mês vale o custo mensal; horas normais e extras em branco usam 220 e zero', () => {
    const r = parseRecursos(
      planilha([
        {
          grupo: 'Mão de obra',
          nome: 'Encarregado',
          unidade: 'mês',
          salario: 5000,
          encargos_perc: 80
        }
      ]),
      { recursos: [] }
    )
    const [l] = r.rows
    expect(l.erros).toEqual([])
    expect(l.data.preco).toBe(9000)
    expect(l.data.memoria).toMatchObject({ horas_normais: 220, he50: 0, he100: 0 })
    expect(l.avisos.map((a) => a.code)).toEqual(['HORAS_NORMAIS_PADRAO'])
  })

  it('recusa salário fora da mão de obra, unidade que não é hora nem mês e encargos em branco', () => {
    const r = parseRecursos(
      planilha([
        { grupo: 'Equipamento', nome: 'Rolo', unidade: 'h', salario: 3000, encargos_perc: 80 },
        {
          grupo: 'Mão de obra',
          nome: 'Servente',
          unidade: 'dia',
          salario: 2000,
          encargos_perc: 80
        },
        { grupo: 'Mão de obra', nome: 'Ajudante', unidade: 'h', salario: 2000 }
      ]),
      { recursos: [] }
    )
    expect(r.rows.map((x) => x.erros.map((e) => e.code))).toEqual([
      ['SALARIO_SO_MO'],
      ['SALARIO_UNIDADE'],
      ['SALARIO_INVALIDO']
    ])
    expect(r.rows.every((x) => x.acao === 'erro' && x.data.memoria === null)).toBe(true)
  })

  it('linha sem salário continua como antes (preço digitado, sem memória)', () => {
    const r = parseRecursos(
      planilha([{ grupo: 'Material', nome: 'Brita', unidade: 'm³', preco: 85 }]),
      { recursos: [] }
    )
    expect(r.rows[0].data).toMatchObject({ preco: 85, memoria: null })
    expect(r.rows[0].erros).toEqual([])
  })

  it('linha em JSON com salario recebe o preço e a memória; erros viram mensagem', () => {
    const l = linhaRecursoComSalario({
      row: 3,
      grupo: 'MO',
      nome: 'Pedreiro',
      unidade: 'h',
      salario: { salario: 2800, horas_normais: 220, he50: 20, he100: 8, encargos_perc: 85 }
    })
    expect(l).toMatchObject({ preco: 25.2544, memoria: { tipo: 'salario', salario: 2800 } })
    expect('salario' in l).toBe(false)
    expect(() =>
      linhaRecursoComSalario({ row: 4, grupo: 'MVE', unidade: 'h', salario: { salario: 1 } })
    ).toThrow(/Mão de obra/)
    expect(linhaRecursoComSalario({ grupo: 'MATERIAL', preco: 5 })).toEqual({
      grupo: 'MATERIAL',
      preco: 5
    })
  })
})

describe('importação de recursos com a classe gerencial', () => {
  const classes = [
    {
      id: 'c1',
      empresa_id: 'e',
      nome: 'Agregados',
      ordem: 4,
      ativo: true,
      grupo_padrao: null
    },
    {
      id: 'c2',
      empresa_id: 'e',
      nome: 'Material de topografia',
      ordem: 40,
      ativo: false,
      grupo_padrao: null
    }
  ]

  it('casa pelo nome sem acento e maiúscula e grava o nome da lista', () => {
    const r = parseRecursos(
      planilha([
        { grupo: 'Material', nome: 'Brita 1', unidade: 'm³', preco: 85, classe: '  AGREGADOS ' }
      ]),
      { recursos: [], classes }
    )
    expect(r.rows[0].erros).toEqual([])
    expect(r.rows[0].avisos).toEqual([])
    expect(r.rows[0].data.classe).toBe('Agregados')
    expect(recursosToPayload(r.rows)[0]).toMatchObject({ classe: 'Agregados' })
  })

  it('classe fora da lista avisa que será criada; desativada avisa que volta a ficar ativa', () => {
    const r = parseRecursos(
      planilha([
        { grupo: 'Material', nome: 'CAP 50/70', unidade: 't', classe: 'Betuminoso' },
        { grupo: 'Material', nome: 'Piquete', unidade: 'un', classe: 'material de topografia' }
      ]),
      { recursos: [], classes }
    )
    expect(r.rows[0].avisos.map((a) => a.code)).toEqual(['CLASSE_NOVA'])
    expect(r.rows[0].data.classe).toBe('Betuminoso')
    expect(r.rows[1].avisos.map((a) => a.code)).toEqual(['CLASSE_REATIVADA'])
    expect(r.rows[1].data.classe).toBe('Material de topografia')
    expect(r.rows.every((x) => x.acao === 'criar')).toBe(true)
  })

  it('em branco fica sem classe na linha (o recurso que existe mantém a dele)', () => {
    const r = parseRecursos(
      planilha([{ grupo: 'Material', nome: 'Areia', unidade: 'm³', classe: '   ' }]),
      { recursos: [], classes }
    )
    expect(r.rows[0].data.classe).toBeNull()
    expect(r.rows[0].avisos).toEqual([])
  })

  it('cabeçalho "Classe" também é aceito', () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Recursos')
    ws.addRow(['Grupo', 'Nome', 'Unidade', 'Classe'])
    ws.addRow(['Material', 'Brita 2', 'm³', 'Agregados'])
    const r = parseRecursos(wb, { recursos: [], classes })
    expect(r.rows[0].data.classe).toBe('Agregados')
  })
})
