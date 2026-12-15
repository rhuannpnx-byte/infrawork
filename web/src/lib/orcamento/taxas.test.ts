import { describe, expect, it } from 'vitest'
import {
  aliquotasDaTaxa,
  componentesDaTaxa,
  descreverAliquotas,
  erroDosComponentes,
  lucroComTaxas,
  margemComTaxas,
  somarComponentes,
  taxaVigente,
  valorDasTaxas
} from './taxas'

describe('taxas do orçamento', () => {
  it('taxa antiga: as colunas fixas viram componentes sobre a venda e o resultado não muda', () => {
    const antiga = {
      iss_perc: 0.05,
      pis_perc: 0.0065,
      cofins_perc: 0.03,
      csll_perc: 0,
      outros_perc: 0
    }
    expect(componentesDaTaxa(antiga).map((c) => `${c.nome}:${c.base}`)).toEqual([
      'ISS:venda',
      'PIS:venda',
      'COFINS:venda'
    ])
    const a = aliquotasDaTaxa(antiga)
    expect(a.venda).toBeCloseTo(0.0865, 10)
    expect(a.custo).toBe(0)
    // mesma conta de antes: venda − custo − venda × total
    expect(lucroComTaxas(1000, 700, a)).toBeCloseTo(1000 - 700 - 1000 * 0.0865, 8)
  })

  it('componentes livres: parte sobre a venda e parte sobre o custo', () => {
    const t = {
      componentes: [
        { nome: 'ISS', perc: 0.05, base: 'venda' },
        { nome: 'PIS', perc: 0.0065, base: 'venda' },
        { nome: 'COFINS', perc: 0.03, base: 'venda' },
        { nome: 'Administração central', perc: 0.04, base: 'custo' }
      ]
    }
    const a = aliquotasDaTaxa(t)
    expect(a.venda).toBeCloseTo(0.0865, 10)
    expect(a.custo).toBeCloseTo(0.04, 10)
    // taxas = 4.210.000 × 8,65% + 2.980.000 × 4% = 364.165 + 119.200
    expect(valorDasTaxas(4_210_000, 2_980_000, a)).toBeCloseTo(483_365, 4)
    expect(margemComTaxas(4_210_000, 2_980_000, a)).toBeCloseTo(
      (4_210_000 - 2_980_000 - 483_365) / 4_210_000,
      10
    )
    expect(margemComTaxas(0, 10, a)).toBeNull()
    expect(descreverAliquotas(a)).toBe('8,65% da venda + 4,00% do custo')
  })

  it('os totais gravados pelo banco têm preferência', () => {
    expect(
      aliquotasDaTaxa({ total_perc_calc: '0.1', total_custo_perc_calc: null, componentes: [] })
    ).toEqual({
      venda: 0.1,
      custo: 0
    })
    expect(aliquotasDaTaxa(null)).toEqual({ venda: 0, custo: 0 })
    expect(somarComponentes([])).toEqual({ venda: 0, custo: 0 })
    expect(descreverAliquotas({ venda: 0, custo: 0 })).toBe('sem taxas')
  })

  it('vigência: ativa, dentro do período, a de início mais recente; sem início por último', () => {
    const t = (
      id: string,
      inicio: string | null,
      fim: string | null = null,
      ativo = true
    ): {
      id: string
      ativo: boolean
      vigencia_inicio: string | null
      vigencia_fim: string | null
    } => ({
      id,
      ativo,
      vigencia_inicio: inicio,
      vigencia_fim: fim
    })
    const lista = [
      t('sem', null),
      t('2026', '2026-01-01'),
      t('2027', '2027-01-01'),
      t('off', '2026-06-01', null, false)
    ]
    expect(taxaVigente(lista, '2026-12-31')?.id).toBe('2026')
    expect(taxaVigente(lista, '2027-03-01')?.id).toBe('2027')
    expect(taxaVigente(lista, '2025-01-01')?.id).toBe('sem')
    expect(taxaVigente([t('fim', '2026-01-01', '2026-02-01')], '2026-03-01')).toBeNull()
  })

  it('no empate da vigência, vale a criada por último (como no banco)', () => {
    const lista = [
      {
        id: 'a',
        ativo: true,
        vigencia_inicio: '2026-01-01',
        vigencia_fim: null,
        created_at: '2026-01-02T10:00:00Z'
      },
      {
        id: 'b',
        ativo: true,
        vigencia_inicio: '2026-01-01',
        vigencia_fim: null,
        created_at: '2026-03-05T10:00:00Z'
      },
      {
        id: 'c',
        ativo: true,
        vigencia_inicio: null,
        vigencia_fim: null,
        created_at: '2026-12-01T10:00:00Z'
      }
    ]
    expect(taxaVigente(lista, '2026-06-01')?.id).toBe('b')
    expect(taxaVigente(lista.slice(2), '2026-06-01')?.id).toBe('c')
  })

  it('valida a lista do formulário', () => {
    expect(erroDosComponentes([{ nome: 'ISS', perc: 0.05, base: 'venda' }])).toBeNull()
    expect(erroDosComponentes([{ nome: ' ', perc: 0.05, base: 'venda' }])).toMatch(/nome/)
    expect(
      erroDosComponentes([
        { nome: 'ISS', perc: 0.05, base: 'venda' },
        { nome: 'iss', perc: 0.02, base: 'venda' }
      ])
    ).toMatch(/duas vezes/)
    // o mesmo nome em bases diferentes vale
    expect(
      erroDosComponentes([
        { nome: 'Outros', perc: 0.01, base: 'venda' },
        { nome: 'Outros', perc: 0.01, base: 'custo' }
      ])
    ).toBeNull()
    expect(erroDosComponentes([{ nome: 'X', perc: 1.5, base: 'custo' }])).toMatch(/entre 0% e 100%/)
  })
})
