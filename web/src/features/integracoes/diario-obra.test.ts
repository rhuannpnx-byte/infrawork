// O resumo do diagnóstico do conector do sistema de diário: o histórico guarda o que cada versão do conector gravou.
import { describe, expect, it } from 'vitest'
import { resumoDiagnosticoDiario, type DiagnosticoDiarioObra } from './diario-obra'

describe('resumoDiagnosticoDiario', () => {
  it('conta empresas, obras, cadastros e o relatório de exemplo', () => {
    const d: DiagnosticoDiarioObra = {
      empresas: [
        { id: 'e1', nome: 'A' },
        { id: 'e2', nome: 'B' }
      ],
      obras: { empresa: 'e1', total: 1, amostra: [] },
      cadastros: { equipamentos: 3, mao_de_obra: 1 },
      relatorio_exemplo: { obra_externa: 'o1', encontrados: 1, id: 'r1', esqueleto: null }
    }
    expect(resumoDiagnosticoDiario(d)).toBe(
      '2 empresas, 1 obra em andamento, 3 equipamentos e 1 função no cadastro, um relatório de exemplo lido.'
    )
  })

  it('lê o resumo gravado pela versão antiga (funcoes, sem mao_de_obra) sem quebrar a tela', () => {
    const antigo = {
      obras: { total: 2, campos: ['_id'], amostra: [] },
      empresa: { id: 'emp-teste-1', nome: 'X' },
      cadastros: { funcoes: 3, equipamentos: 2, condicoesClimaticas: 4 }
    } as unknown as DiagnosticoDiarioObra
    expect(resumoDiagnosticoDiario(antigo)).toBe(
      '2 obras em andamento, 2 equipamentos e 3 funções no cadastro.'
    )
  })

  it('campos que não são número ficam de fora', () => {
    const torto = {
      obras: {},
      cadastros: { equipamentos: 'x' }
    } as unknown as DiagnosticoDiarioObra
    expect(resumoDiagnosticoDiario(torto)).toBe('sem dados.')
  })
})
