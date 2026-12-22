import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { gradeMesAMes, gradePorServico, lerMesAMes } from '@/lib/orcamento/mes-a-mes'
import { planilhaMesAMes, planilhaPorServico } from './mes-a-mes'

const dados = lerMesAMes({
  plano: {
    id: 'p',
    nome: 'Plano executivo',
    linha_de_base: false,
    calculado_em: '2026-12-20T10:00:00Z'
  },
  aliquotas: { venda: 0.1, custo: 0 },
  taxa: { componentes: [{ nome: 'Imposto sobre faturamento', perc: 0.1, base: 'venda' }] },
  lista_classes: [{ id: 'K1', nome: 'Mão de obra', ordem: 1, ativo: true }],
  servicos: [
    {
      id: 'A',
      codigo: 'S01',
      tipo: 'direto',
      venda: 1000,
      custo: 800,
      classes: [{ c: 'K1', f: 1 }]
    }
  ],
  meses: [
    { s: 'A', m: '2026-11', v: 400, c: 320 },
    { s: 'A', m: '2027-01', v: 600, c: 480 }
  ],
  itens: [
    {
      id: 'R',
      parent_id: null,
      codigo: '1',
      descricao: 'Item',
      tipo: 'receita',
      ordem: 0,
      venda: 1000,
      custo: 800
    }
  ],
  alocacoes: [{ s: 'A', r: 'R', peso: 1 }]
})

describe('planilhaMesAMes', () => {
  it('grava o título, o cabeçalho das colunas e os valores em número, com o percentual do resultado', async () => {
    const grade = gradeMesAMes(dados)
    const buf = await planilhaMesAMes(grade, {
      obra: 'OB-1',
      origem: 'Plano em edição “Plano executivo”'
    })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    const ws = wb.getWorksheet('Mês a mês')!
    expect(String(ws.getCell(1, 1).value)).toBe('Mês a mês · OB-1')
    expect(String(ws.getCell(2, 1).value)).toContain('Plano executivo')
    const cab = ws.getRow(4)
    expect(cab.getCell(1).value).toBe('Descrição')
    expect(cab.getCell(2).value).toBe('nov/26')
    expect(cab.getCell(3).value).toBe('Total 2026')
    expect(cab.getCell(grade.colunas.length + 1).value).toBe('Total')

    const linhaDe = (rotulo: string): ExcelJS.Row => {
      for (let r = 5; r <= ws.rowCount; r++)
        if (ws.getRow(r).getCell(1).value === rotulo) return ws.getRow(r)
      throw new Error(`sem a linha ${rotulo}`)
    }
    const rec = linhaDe('Receitas')
    expect(rec.getCell(2).value).toBe(400)
    expect(rec.getCell(grade.colunas.length + 1).value).toBe(1000)
    expect(linhaDe('Mão de obra').getCell(2).value).toBe(320)
    expect(linhaDe('Imposto sobre faturamento').getCell(2).value).toBeCloseTo(40)
    expect(linhaDe('Despesas').getCell(2).value).toBeCloseTo(360)
    const margem = linhaDe('Resultado (%)').getCell(2)
    expect(margem.value).toBeCloseTo((400 - 320 - 40) / 400)
    expect(margem.numFmt).toContain('%')
    expect(linhaDe('CUSTO DIRETO').getCell(2).value).toBeNull()
  })
})

describe('planilhaPorServico', () => {
  it('uma aba por medida, com o serviço na primeira coluna e o total da obra', async () => {
    const buf = await planilhaPorServico(
      (['faturamento', 'custo', 'resultado'] as const).map((m) => ({
        medida: m === 'faturamento' ? 'Faturamento' : m === 'custo' ? 'Custo' : 'Resultado',
        grade: gradePorServico(dados, m)
      })),
      { obra: 'OB-1', origem: 'Plano em edição “Plano executivo”' }
    )
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Faturamento', 'Custo', 'Resultado'])
    const fat = wb.getWorksheet('Faturamento')!
    expect(String(fat.getCell(1, 1).value)).toBe('Mês a mês por serviço · Faturamento · OB-1')
    expect(fat.getRow(4).getCell(1).value).toBe('Serviço')
    expect(fat.getRow(5).getCell(1).value).toBe('S01')
    const nCol = gradePorServico(dados, 'faturamento').colunas.length + 1
    expect(fat.getRow(6).getCell(1).value).toBe('Total')
    expect(fat.getRow(6).getCell(nCol).value).toBe(1000)
    const res = wb.getWorksheet('Resultado')!
    expect(res.getRow(6).getCell(nCol).value).toBeCloseTo(100) // 1.000 − 800 − 10%
    expect(res.getRow(7).getCell(1).value).toBe('Resultado (%)')
  })
})
