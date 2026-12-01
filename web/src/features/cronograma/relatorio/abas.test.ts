import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { abaIndiretoMesAMes } from './abas'
import type { DadosViabilidade } from './tipos'

const base = {
  obra: { codigo: 'IND', nome: 'Obra' },
  plano: {
    nome: 'Rev 0',
    situacao: 'Plano em edição',
    inicio: null,
    fim: null,
    prazo: null,
    calendario: null
  },
  geradoEm: new Date('2026-11-30T12:00:00Z')
} as unknown as DadosViabilidade

describe('aba "Indireto mês a mês" do relatório de viabilidade', () => {
  it('sem indireto analítico, a aba não entra', () => {
    const wb = new ExcelJS.Workbook()
    abaIndiretoMesAMes(wb, { ...base, indiretoMeses: [] })
    expect(wb.worksheets).toHaveLength(0)
  })

  it('R$ por mês do item, com "Mês k" e o mês do calendário no cabeçalho, e os insumos por mês', () => {
    const wb = new ExcelJS.Workbook()
    abaIndiretoMesAMes(wb, {
      ...base,
      indiretoMeses: [
        {
          nome: 'Administração local',
          meses: [
            { k: 1, mes: '2026-11-01', custo: 18500.01, receita: 20000 },
            { k: 2, mes: '2026-12-01', custo: 19750.01, receita: 10000 }
          ],
          insumos: [
            { codigo: 'AD-01', nome: 'Engenheiro', unidade: 'mês', preco: 18500.005, qtd: [1, 1] },
            { codigo: null, nome: 'Vigia', unidade: 'mês', preco: null, qtd: [0, 0.5] }
          ]
        }
      ]
    })
    const ws = wb.getWorksheet('Indireto mês a mês')!
    expect(ws.getCell(5, 5).value).toBe('Mês 1')
    expect(ws.getCell(6, 5).value).toBe('nov/26')
    expect(ws.getCell(6, 6).value).toBe('dez/26')
    expect(ws.getCell(7, 1).value).toBe('Administração local: custo')
    expect(ws.getCell(7, 4).value).toBe(38250.02)
    expect([ws.getCell(7, 5).value, ws.getCell(7, 6).value]).toEqual([18500.01, 19750.01])
    expect(ws.getCell(8, 4).value).toBe(30000)
    // insumos: seção, cabeçalho de duas linhas e uma linha por insumo
    const linhas: unknown[] = []
    ws.eachRow((row) => linhas.push(row.getCell(1).value))
    expect(linhas).toContain('AD-01 Engenheiro')
    const vigia = linhas.indexOf('Vigia')
    expect(vigia).toBeGreaterThan(0)
  })
})
