import ExcelJS from 'exceljs'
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
  type ContextoGradeIndireto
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
  }
]

const grade: GradeIndireto = {
  meses: 4,
  insumos: [
    {
      insumo_id: 'i1',
      recurso_id: 'r1',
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
      codigo: null,
      nome: 'Caminhonete 4x4',
      grupo: 'MVE',
      unidade: 'mês',
      preco: 9500,
      ordem: 1,
      observacao: null,
      qtd: { '2': 2, '4': 1.2345 }
    },
    {
      insumo_id: 'i3',
      recurso_id: 'r3',
      codigo: 'CB-001',
      nome: 'Óleo diesel S10',
      grupo: 'COMBUSTIVEL',
      unidade: 'L',
      preco: null,
      ordem: 2,
      observacao: null,
      qtd: { '1': 800 }
    }
  ]
}

async function abrir(blob: Blob): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await blob.arrayBuffer())
  return wb
}

/** Planilha "à mão" com o cabeçalho do modelo de `meses` meses (e colunas extras, se pedir). */
function planilha(meses: number, linhas: unknown[][], extras: string[] = []): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(ABA_INDIRETO)
  const spec = specGradeIndireto(meses, ancora).sheets[0]!
  ws.addRow([...spec.columns.filter((c) => !c.calculada).map(headerLabel), ...extras])
  for (const l of linhas) ws.addRow(l)
  return wb
}

describe('planilha do indireto mês a mês', () => {
  it('monta as colunas para os meses da grade, com o mês do calendário', () => {
    const spec = specGradeIndireto(14, ancora, { codigo: 'IND.01', descricao: 'Administração' })
    const cab = spec.sheets[0]!.columns.map((c) => c.header)
    expect(cab.slice(0, 6)).toEqual([
      'Grupo',
      'Código',
      'Insumo',
      'Unidade',
      'Custo unitário (R$)',
      'Mês 1 (nov/26)'
    ])
    expect(cab).toContain('Mês 14 (dez/27)')
    expect(cab.slice(-2)).toEqual(['Total (qtd)', 'Total (R$)'])
    expect(spec.fileName).toBe('indireto-IND.01-mes-a-mes.xlsx')
  })

  it('exportar e importar a grade fecha o ciclo: o arquivo lido é a mesma grade', async () => {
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
    expect(wb.getWorksheet('Listas')!.state).toBe('veryHidden')
    const r = parseGradeIndireto(wb, { meses: 4, recursos, insumosNaGrade: grade.insumos })
    expect(r.errosGerais).toEqual([])
    expect(r.rows.map((x) => [x.acao, x.data.recurso_id, x.data.qtd])).toEqual([
      ['atualizar', 'r1', { '1': 1, '2': 1, '3': 0.5 }],
      ['atualizar', 'r2', { '2': 2, '4': 1.2345 }],
      ['atualizar', 'r3', { '1': 800 }]
    ])
    // sem aviso: o custo exportado é o do cadastro
    expect(r.rows.flatMap((x) => x.avisos)).toEqual([])
    const envio = gradeIndiretoParaEnvio(r.rows, 4)
    expect(envio[1]).toEqual({
      recurso_id: 'r2',
      qtd: { '1': null, '2': 2, '3': null, '4': 1.2345 }
    })
  })

  it('o modelo em branco é lido sem linhas, e o exemplo não é importado', async () => {
    const wb = await abrir(await gerarModeloGradeIndireto(ctxModelo, 6, ancora))
    const r = parseGradeIndireto(wb, { meses: 6, recursos })
    expect(r.errosGerais).toEqual([])
    expect(r.rows).toEqual([])
  })

  it('linha repetida, mês além do limite e número inválido são erros da linha', () => {
    const wb = planilha(
      2,
      [
        ['Administrativo', 'ADM-001', 'Engenheiro residente', 'mês', '', 1, 1, 3],
        ['Administrativo', 'ADM-001', 'Engenheiro', 'mês', '', 1, '', ''],
        ['Equipamento', '', 'Caminhonete 4x4', 'mês', '', 'dois', -1, ''],
        ['Combustível', '', 'Gasolina', 'L', 6.1, 100, '', '']
      ],
      ['Mês 3 (jan/27)']
    )
    const r = parseGradeIndireto(wb, { meses: 2, recursos })
    expect(r.rows.map((x) => x.acao)).toEqual(['erro', 'erro', 'erro', 'criar'])
    expect(r.rows[0]!.erros.map((e) => e.code)).toEqual(['MES_ALEM_DO_LIMITE'])
    expect(r.rows[1]!.erros.map((e) => e.code)).toEqual(['LINHA_REPETIDA'])
    expect(r.rows[2]!.erros.map((e) => e.code)).toEqual(['NUMERO_INVALIDO', 'NUMERO_INVALIDO'])
    // recurso que não está no cadastro: vai pelo grupo, nome, unidade e custo da planilha
    expect(r.rows[3]!.motivo).toBe('recurso novo no cadastro')
    expect(gradeIndiretoParaEnvio([r.rows[3]!], 2)).toEqual([
      {
        recurso: { grupo: 'COMBUSTIVEL', codigo: null, nome: 'Gasolina', unidade: 'L', preco: 6.1 },
        qtd: { '1': 100, '2': null }
      }
    ])
  })

  it('recurso existente usa o cadastro: custo, unidade e grupo diferentes viram aviso', () => {
    const wb = planilha(1, [
      ['Administrativo', '', 'engenheiro RESIDENTE', 'h', 30000, 1],
      ['Combustível', 'CB-001', 'Diesel', 'L', 6.4, 500]
    ])
    const r = parseGradeIndireto(wb, { meses: 1, recursos })
    expect(r.rows.map((x) => [x.acao, x.data.recurso_id])).toEqual([
      ['criar', 'r1'],
      ['criar', 'r3']
    ])
    expect(r.rows[0]!.avisos.map((a) => a.code)).toEqual(['PRECO_DIFERENTE', 'UNIDADE_DIFERENTE'])
    expect(r.rows[1]!.avisos.map((a) => a.code)).toEqual(['PRECO_DIFERENTE'])
  })

  it('o mesmo recurso por código e por nome em duas linhas é repetido', () => {
    const wb = planilha(1, [
      ['Administrativo', 'ADM-001', 'Engenheiro residente', 'mês', '', 1],
      ['Administrativo', '', 'Engenheiro residente', 'mês', '', 2]
    ])
    const r = parseGradeIndireto(wb, { meses: 1, recursos })
    expect(r.rows.map((x) => x.acao)).toEqual(['criar', 'erro'])
    expect(r.rows[1]!.erros[0]!.msg).toMatch(/linha 2/)
  })
})
