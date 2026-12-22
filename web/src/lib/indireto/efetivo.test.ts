import { describe, expect, it } from 'vitest'
import {
  descreverRegra,
  efetivoMudou,
  erroDoParam,
  linhaContaNoEfetivo,
  paramCompleto,
  pessoasDaLinha,
  quantidadeDaRegra,
  quantidadesDaRegra,
  type EfetivoDoMes
} from './efetivo'
import { subtotalDoGrupo, totalDaGrade, type GradeIndireto, type InsumoIndireto } from './grade'

const ef = (xs: number[], comem?: number[]): Record<string, EfetivoDoMes> =>
  Object.fromEntries(xs.map((t, i) => [String(i + 1), { todos: t, comem: comem?.[i] ?? t }]))

describe('regra de refeição', () => {
  it('pessoas que comem × dias × percentual, com 6 casas', () => {
    expect(
      quantidadeDaRegra('refeicao', { dias_mes: 26, percentual: 100 }, { todos: 47, comem: 47 })
    ).toBe(1222)
    expect(
      quantidadeDaRegra('refeicao', { dias_mes: 26, percentual: 80 }, { todos: 47, comem: 47 })
    ).toBe(977.6)
    expect(quantidadeDaRegra('refeicao', null, { todos: 12.345678, comem: 12.345678 })).toBe(
      320.987628
    )
  })

  it('quem não come na obra fica de fora', () => {
    expect(quantidadeDaRegra('refeicao', null, { todos: 50, comem: 40 })).toBe(1040)
  })

  it('mês sem gente não tem refeição', () => {
    expect(quantidadeDaRegra('refeicao', null, undefined)).toBe(0)
    expect(quantidadesDaRegra('refeicao', null, ef([10, 0, 5]), 4)).toEqual({ '1': 260, '3': 130 })
  })
})

describe('regra por unidade', () => {
  it('1 a cada 10, sempre para cima: 47 pessoas = 5 alojamentos', () => {
    expect(
      quantidadeDaRegra('por_unidade', { pessoas_por_unidade: 10 }, { todos: 47, comem: 47 })
    ).toBe(5)
    expect(
      quantidadeDaRegra('por_unidade', { pessoas_por_unidade: 10 }, { todos: 50, comem: 50 })
    ).toBe(5)
    expect(
      quantidadeDaRegra('por_unidade', { pessoas_por_unidade: 10 }, { todos: 50.00001, comem: 0 })
    ).toBe(6)
  })

  it('percentual alojado e mínimo só nos meses com gente', () => {
    const p = { pessoas_por_unidade: 10, percentual: 60, minimo: 2 }
    expect(quantidadeDaRegra('por_unidade', p, { todos: 47, comem: 47 })).toBe(3) // 28,2 → 3
    expect(quantidadeDaRegra('por_unidade', p, { todos: 5, comem: 5 })).toBe(2) // 0,3 → 1, mínimo 2
    expect(quantidadeDaRegra('por_unidade', p, { todos: 0, comem: 0 })).toBe(0)
  })

  it('usa todas as pessoas, não só as que comem', () => {
    expect(
      quantidadeDaRegra('por_unidade', { pessoas_por_unidade: 1 }, { todos: 12.4, comem: 3 })
    ).toBe(13)
  })

  it('a média do mês que chega fracionada não sobe um a mais por arredondamento', () => {
    // 0,1 × 3 = 0,30000000000000004 em ponto flutuante
    expect(
      quantidadeDaRegra('por_unidade', { pessoas_por_unidade: 0.1 }, { todos: 0.3, comem: 0 })
    ).toBe(3)
  })
})

describe('parâmetros', () => {
  it('completa com os padrões', () => {
    expect(paramCompleto('refeicao', {})).toEqual({ dias_mes: 26, percentual: 100 })
    expect(paramCompleto('por_unidade', { minimo: 1 })).toEqual({
      pessoas_por_unidade: 10,
      percentual: 100,
      minimo: 1
    })
  })

  it('recusa o que o banco recusa', () => {
    expect(erroDoParam('refeicao', { dias_mes: 0 })).toMatch(/dias/)
    expect(erroDoParam('refeicao', { dias_mes: 32 })).toMatch(/dias/)
    expect(erroDoParam('por_unidade', { pessoas_por_unidade: 0 })).toMatch(/pessoas/)
    expect(erroDoParam('por_unidade', { minimo: 1.5 })).toMatch(/inteiro/)
    expect(erroDoParam('por_unidade', { percentual: -1 })).toMatch(/percentual/)
    expect(erroDoParam('por_unidade', { pessoas_por_unidade: 10, minimo: 1 })).toBeNull()
  })

  it('descreve a regra numa frase', () => {
    expect(descreverRegra('refeicao', { dias_mes: 26, percentual: 80 })).toBe(
      'Pessoas que comem na obra × 26 dias por mês × 80%'
    )
    expect(
      descreverRegra('por_unidade', { pessoas_por_unidade: 10, percentual: 100, minimo: 1 })
    ).toBe('1 a cada 10 pessoas, mínimo de 1, arredondado para cima')
  })
})

describe('efetivo das linhas', () => {
  it('linha em horas vira pessoas por 220 h', () => {
    expect(pessoasDaLinha('h', 440)).toBe(2)
    expect(pessoasDaLinha('mês', 3)).toBe(3)
  })

  it('a linha do cadastro de mão de obra conta sozinha; a marca da linha manda', () => {
    expect(linhaContaNoEfetivo({ grupo: 'MO' })).toBe(true)
    expect(linhaContaNoEfetivo({ grupo: 'ADM' })).toBe(false)
    expect(linhaContaNoEfetivo({ grupo: 'ADM', conta_efetivo: true })).toBe(true)
    expect(linhaContaNoEfetivo({ grupo: 'MO', conta_efetivo: false })).toBe(false)
    expect(linhaContaNoEfetivo({ grupo: null, conta_efetivo: true, regra: 'refeicao' })).toBe(false)
  })

  it('acusa quando o efetivo de agora é outro que o usado', () => {
    expect(efetivoMudou(ef([10, 12]), ef([10, 12]))).toBe(false)
    expect(efetivoMudou(ef([10, 12]), ef([10, 13]))).toBe(true)
    expect(efetivoMudou(ef([10, 12], [10, 11]), ef([10, 12]))).toBe(true)
    expect(efetivoMudou(ef([10, 12, 0]), ef([10, 12]))).toBe(false)
    expect(efetivoMudou(ef([10]), null)).toBe(false)
  })
})

describe('alimentação do Lote 14', () => {
  // Efetivo do Lote 14: 458,0667 pessoas-mês (diretos + indiretos da aba Folha), aqui distribuído em 12 meses.
  // Planilha: almoço = pessoas × 26 dias a R$ 22; jantar 80% a R$ 22; café a R$ 8; supermercado e integração
  // R$ 12 mil cada. A alimentação fecha R$ 590.903,31.
  const pessoas = [20, 30, 38, 42, 45, 45, 45, 45, 44, 40, 35, 29.066667]
  const efetivo = ef(pessoas)
  const meses = 12
  const linha = (
    id: string,
    nome: string,
    preco: number,
    qtd: Record<string, number>,
    extra: Partial<InsumoIndireto> = {}
  ): InsumoIndireto => ({
    insumo_id: id,
    recurso_id: null,
    grupo_id: 'alim',
    avulsa: true,
    codigo: null,
    nome,
    grupo: null,
    unidade: 'refeição',
    preco,
    ordem: 0,
    observacao: null,
    qtd,
    ...extra
  })

  it('soma 458,0667 pessoas-mês', () => {
    expect(pessoas.reduce((a, b) => a + b, 0)).toBeCloseTo(458.066667, 6)
  })

  it('fecha R$ 590.903,31 no subtotal do grupo e no total do item', () => {
    const cafe = { regra: 'refeicao' as const, regra_param: { dias_mes: 26, percentual: 100 } }
    const almoco = { regra: 'refeicao' as const, regra_param: { dias_mes: 26, percentual: 100 } }
    const jantar = { regra: 'refeicao' as const, regra_param: { dias_mes: 26, percentual: 80 } }
    const grade: GradeIndireto = {
      meses,
      grupos: [{ id: 'alim', parent_id: null, nome: 'Alimentação', ordem: 0 }],
      insumos: [
        linha(
          'cafe',
          'Café da manhã',
          8,
          quantidadesDaRegra('refeicao', cafe.regra_param, efetivo, meses),
          cafe
        ),
        linha(
          'almoco',
          'Almoço',
          22,
          quantidadesDaRegra('refeicao', almoco.regra_param, efetivo, meses),
          almoco
        ),
        linha(
          'jantar',
          'Jantar',
          22,
          quantidadesDaRegra('refeicao', jantar.regra_param, efetivo, meses),
          jantar
        ),
        linha('super', 'Supermercado', 12000, { '1': 1 }, { unidade: 'vb' }),
        linha('integra', 'Integração', 12000, { '1': 1 }, { unidade: 'vb' })
      ]
    }
    const almocoTotal = Object.values(grade.insumos[1]!.qtd).reduce((a, b) => a + b, 0)
    expect(almocoTotal).toBeCloseTo(11909.733342, 6) // 458,0667 × 26
    expect(subtotalDoGrupo(grade, 'alim').total).toBe(590903.31)
    expect(totalDaGrade(grade)).toBe(590903.31)
  })
})
