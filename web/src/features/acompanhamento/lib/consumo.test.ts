import { describe, expect, it } from 'vitest'
import { diferencaPct, lerConsumo, tomDiferenca } from './consumo'

describe('consumo de materiais', () => {
  it('diferença sobre a composição', () => {
    expect(diferencaPct(110, 100)).toBeCloseTo(10)
    expect(diferencaPct(95, 100)).toBeCloseTo(-5)
    expect(diferencaPct(null, 100)).toBeNull()
    expect(diferencaPct(10, null)).toBeNull()
    expect(diferencaPct(10, 0)).toBeNull()
  })

  it('tom: até 5% neutro, acima atenção, acima de 10% alerta, para mais ou para menos', () => {
    expect(tomDiferenca(null)).toBe('neutro')
    expect(tomDiferenca(5)).toBe('neutro')
    expect(tomDiferenca(-5)).toBe('neutro')
    expect(tomDiferenca(5.1)).toBe('atencao')
    expect(tomDiferenca(-10)).toBe('atencao')
    expect(tomDiferenca(10.1)).toBe('alerta')
    expect(tomDiferenca(-12)).toBe('alerta')
  })

  it('lê a resposta do banco: número em texto, nulo mantido onde tem sentido, listas vazias', () => {
    const r = lerConsumo({
      de: '2026-11-01',
      ate: '2026-11-30',
      materiais: [
        {
          recurso_id: 'r1',
          nome: 'CM-30',
          unidade: 't',
          composicao: null,
          lancado: '13.1',
          estoque: null,
          tem_estoque: false,
          servicos: [
            {
              item_orcamentario_id: 'i1',
              codigo: 'S05',
              descricao: 'Imprimação',
              unidade: 'm²',
              controla: true,
              produzido: '6200',
              producoes: 3,
              producoes_sem_material: 1,
              composicao: null,
              lancado: '13.1',
              lancado_sem_conversao: [{ unidade: 'm³', quantidade: '2' }]
            }
          ],
          outros: { composicao: 0, servicos: 0 },
          ativos: [
            {
              id: 'a1',
              nome: 'T1',
              tipo: 'tanque',
              unidade: 'L',
              saida: '1000',
              convertido: 0,
              sem_conversao: '1000'
            }
          ]
        }
      ],
      combustiveis: null
    })
    const m = r.materiais[0]
    expect(m.composicao).toBeNull()
    expect(m.lancado).toBe(13.1)
    expect(m.estoque).toBeNull()
    expect(m.servicos[0].produzido).toBe(6200)
    expect(m.servicos[0].lancado_sem_conversao).toEqual([{ unidade: 'm³', quantidade: 2 }])
    expect(m.ativos[0].sem_conversao).toBe(1000)
    expect(r.combustiveis).toEqual([])
  })
})
