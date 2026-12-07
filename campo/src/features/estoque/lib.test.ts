import { describe, expect, it } from 'vitest'
import {
  diferencaPct,
  lerAtivoEstoque,
  lerConsumo,
  materialParado,
  ordenarAtivos,
  saidaPorDia,
  situacaoDoEstoque,
  textoAutonomia,
  textoDiferenca,
  tomDiferenca,
} from './lib'
import type { AtivoEstoqueDto } from '@/types/estoque'

const ativo = (o: Partial<AtivoEstoqueDto>): AtivoEstoqueDto => ({
  id: 'a',
  tipo: 'tanque',
  nome: 'T',
  material: 'Diesel S10',
  unidade: 'L',
  capacidade: 1000,
  estoque_minimo: 100,
  saldo: 500,
  nivel: 0.5,
  ultimo_momento: null,
  leitura_momento: null,
  leitura_diferenca: null,
  saidas_14d: 0,
  autonomia_dias: null,
  status: 'normal',
  ...o,
})

describe('estoque no app', () => {
  it('situação: a do banco, com a faixa de atenção até 20% acima do mínimo (a mesma do web)', () => {
    expect(situacaoDoEstoque(ativo({ saldo: 120 }))).toBe('atencao')
    expect(situacaoDoEstoque(ativo({ saldo: 121 }))).toBe('normal')
    expect(situacaoDoEstoque(ativo({ saldo: 90, status: 'baixo' }))).toBe('baixo')
    // sem mínimo não há faixa de atenção
    expect(situacaoDoEstoque(ativo({ saldo: 1, estoque_minimo: 0 }))).toBe('normal')
  })

  it('ordem: pior situação primeiro, depois a menor autonomia, depois o nome', () => {
    const lista = ordenarAtivos([
      ativo({ id: '1', nome: 'B', autonomia_dias: 9 }),
      ativo({ id: '2', nome: 'A', autonomia_dias: 2 }),
      ativo({ id: '3', nome: 'C', saldo: 0, status: 'zerado' }),
      ativo({ id: '4', nome: 'D', saldo: 110 }),
      ativo({ id: '5', nome: 'E', saldo: null, status: 'sem_saldo' }),
    ])
    expect(lista.map((a) => a.id)).toEqual(['3', '4', '2', '1', '5'])
  })

  it('saída média por dia = saldo ÷ autonomia; sem saldo ou sem saída, nada', () => {
    expect(saidaPorDia({ saldo: 18600, autonomia_dias: 6 })).toBe(3100)
    expect(saidaPorDia({ saldo: 0, autonomia_dias: 6 })).toBeNull()
    expect(saidaPorDia({ saldo: 500, autonomia_dias: null })).toBeNull()
  })

  it('autonomia: menos de um dia não vira "0 dias"', () => {
    expect(textoAutonomia(0.2)).toBe('menos de 1 dia')
    expect(textoAutonomia(1.2)).toBe('≈ 1 dia')
    expect(textoAutonomia(13.8)).toBe('≈ 14 dias')
  })

  it('material parado: sem produção, sem lançamento e sem saída no período', () => {
    const base = { composicao: null, servicos: [], lancado: 0, estoque: null, outros: { composicao: 0, servicos: 0 } }
    expect(materialParado(base)).toBe(true)
    expect(materialParado({ ...base, estoque: 0 })).toBe(true)
    expect(materialParado({ ...base, lancado: 2 })).toBe(false)
    expect(materialParado({ ...base, estoque: 5 })).toBe(false)
    expect(materialParado({ ...base, outros: { composicao: 1, servicos: 1 } })).toBe(false)
  })

  it('lê a linha da view: números em texto viram número, status desconhecido vira sem saldo', () => {
    const a = lerAtivoEstoque({
      id: 'x',
      tipo: 'deposito',
      nome: 'Pilha',
      material: 'Brita',
      unidade: 'm³',
      capacidade: '300',
      estoque_minimo: null,
      saldo: '120.5',
      nivel: '0.4017',
      saidas_14d: '28',
      autonomia_dias: '8.6',
      status: 'qualquer',
    })
    expect(a).toMatchObject({
      tipo: 'deposito',
      capacidade: 300,
      estoque_minimo: 0,
      saldo: 120.5,
      autonomia_dias: 8.6,
      status: 'sem_saldo',
    })
  })

  it('consumo: diferença e tom como no dashboard do web', () => {
    expect(diferencaPct(110, 100)).toBeCloseTo(10)
    expect(diferencaPct(10, null)).toBeNull()
    expect(diferencaPct(10, 0)).toBeNull()
    expect(tomDiferenca(5)).toBe('muted')
    expect(tomDiferenca(-5.1)).toBe('warn')
    expect(tomDiferenca(10.1)).toBe('bad')
    expect(textoDiferenca(5.64)).toBe('+5,6%')
    expect(textoDiferenca(-12)).toBe('−12,0%')
    expect(textoDiferenca(null)).toBeNull()
  })

  it('lê a resposta de consumo_materiais com listas sempre presentes', () => {
    const c = lerConsumo({
      de: '2026-11-01',
      ate: '2026-11-30',
      materiais: [
        {
          recurso_id: 'r',
          nome: 'CM-30',
          unidade: 't',
          composicao: '12.4',
          lancado: '13.1',
          estoque: null,
          tem_estoque: false,
          servicos: [{ item_orcamentario_id: 'i', produzido: '6200', composicao: null }],
          ativos: [{ id: 'a', nome: 'T1', tipo: 'tanque', unidade: 'L', saida: '1000' }],
        },
      ],
      combustiveis: null,
    })
    expect(c.materiais[0]!.composicao).toBe(12.4)
    expect(c.materiais[0]!.estoque).toBeNull()
    expect(c.materiais[0]!.servicos[0]!.lancado_sem_conversao).toEqual([])
    expect(c.materiais[0]!.outros).toEqual({ composicao: 0, servicos: 0 })
    expect(c.materiais[0]!.ativos[0]!.saida).toBe(1000)
    expect(c.combustiveis).toEqual([])
  })
})
