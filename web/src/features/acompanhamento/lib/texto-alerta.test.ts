import { describe, expect, it } from 'vitest'
import { contextoAlerta, textoAlerta } from './texto-alerta'

describe('texto do alerta', () => {
  it('o alerta de prazo não mostra dias que contradizem o atraso previsto', () => {
    expect(textoAlerta('Escavação — projeção de atraso de 42 dias')).toBe(
      'Escavação: pode terminar depois do previsto'
    )
    expect(
      textoAlerta('Mantida a produção atual, a conclusão fica depois do prazo do baseline.')
    ).toBe(
      'Mantida a produção atual, a conclusão fica depois do prazo da linha de base. O atraso previsto está no painel do serviço.'
    )
    expect(contextoAlerta({ codigo: '2.1', dias_atraso: 42 })).toEqual(['Serviço 2.1'])
  })

  it('os outros alertas seguem com a escrita da tela', () => {
    expect(textoAlerta('Aterro — avanço abaixo do esperado (55%)')).toBe(
      'Aterro: avanço abaixo do esperado (55%)'
    )
    expect(textoAlerta('3 lançamento(s) sem foto em 2026-12-01')).toBe(
      '3 lançamentos sem foto em 01/12/2026'
    )
  })
})
