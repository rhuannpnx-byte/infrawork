// A matriz de permissões da tela: rascunho, diferenças e padrão.
import { describe, expect, it } from 'vitest'
import {
  celulasParaSalvar,
  chaveCelula,
  descreverMudanca,
  foraDoPadrao,
  mudancas,
  rascunhoDaMatriz,
  rascunhoPadrao,
  type CelulaPermissao,
  type MatrizPermissoes
} from './matriz'
import { lerPermissoes, permissaoPadrao, permissoesPadrao } from '@/lib/permissoes'

function c(
  p: Partial<CelulaPermissao> & Pick<CelulaPermissao, 'perfil' | 'modulo'>
): CelulaPermissao {
  return {
    nivel: 'editar',
    padrao: 'editar',
    editavel: p.perfil !== 'adm',
    alterado_por: null,
    alterado_em: null,
    ...p
  }
}

const MATRIZ: MatrizPermissoes = {
  empresa_id: 'e1',
  niveis: {
    orcamento: ['nenhum', 'ver', 'editar'],
    planejamento: ['nenhum', 'ver', 'editar'],
    acompanhamento: ['nenhum', 'ver', 'lancar', 'editar'],
    gerencial: ['nenhum', 'equipe']
  },
  celulas: [
    c({ perfil: 'adm', modulo: 'orcamento' }),
    c({ perfil: 'engenheiro', modulo: 'orcamento', nivel: 'ver' }),
    c({ perfil: 'engenheiro', modulo: 'gerencial', nivel: 'equipe', padrao: 'equipe' }),
    c({ perfil: 'apoio', modulo: 'acompanhamento', nivel: 'lancar', padrao: 'lancar' }),
    c({ perfil: 'apoio', modulo: 'gerencial', nivel: 'nenhum', padrao: 'nenhum', editavel: false })
  ]
}

describe('matriz de permissões', () => {
  it('o rascunho só tem as células editáveis', () => {
    expect(rascunhoDaMatriz(MATRIZ)).toEqual({
      'engenheiro:orcamento': 'ver',
      'engenheiro:gerencial': 'equipe',
      'apoio:acompanhamento': 'lancar'
    })
  })

  it('lista o que muda, na ordem da tela, e manda só isso para gravar', () => {
    const r = {
      ...rascunhoDaMatriz(MATRIZ),
      [chaveCelula('engenheiro', 'gerencial')]: 'nenhum' as const,
      [chaveCelula('apoio', 'acompanhamento')]: 'ver' as const
    }
    const m = mudancas(MATRIZ, r)
    expect(m.map(descreverMudanca)).toEqual([
      'Engenheiro › Gerencial: Só a própria equipe → Sem acesso',
      'Apoio › Acompanhamento: Lançador → Visualizador'
    ])
    expect(celulasParaSalvar(m)).toEqual([
      { perfil: 'engenheiro', modulo: 'gerencial', nivel: 'nenhum' },
      { perfil: 'apoio', modulo: 'acompanhamento', nivel: 'ver' }
    ])
  })

  it('restaurar o padrão desfaz o que estava mudado e conta o que fica fora dele', () => {
    expect(foraDoPadrao(MATRIZ, rascunhoDaMatriz(MATRIZ))).toBe(1)
    const padrao = rascunhoPadrao(MATRIZ)
    expect(foraDoPadrao(MATRIZ, padrao)).toBe(0)
    expect(mudancas(MATRIZ, padrao).map(descreverMudanca)).toEqual([
      'Engenheiro › Orçamento: Visualizador → Editor'
    ])
  })
})

describe('níveis de quem está logado', () => {
  it('o padrão de cada perfil é o comportamento de antes da matriz', () => {
    expect(permissoesPadrao('engenheiro')).toEqual({
      orcamento: 'editar',
      planejamento: 'editar',
      acompanhamento: 'editar',
      gerencial: 'equipe'
    })
    expect(permissoesPadrao('apoio')).toEqual({
      orcamento: 'ver',
      planejamento: 'ver',
      acompanhamento: 'lancar',
      gerencial: 'nenhum'
    })
    expect(permissaoPadrao('cliente', 'orcamento')).toBe('nenhum')
    expect(permissaoPadrao('cliente', 'acompanhamento')).toBe('ver')
    expect(permissaoPadrao('adm', 'gerencial')).toBe('total')
  })

  it('a resposta do banco vence o padrão; o que vier torto fica no padrão', () => {
    expect(lerPermissoes({ orcamento: 'ver', planejamento: 'xpto' }, 'engenheiro')).toEqual({
      orcamento: 'ver',
      planejamento: 'editar',
      acompanhamento: 'editar',
      gerencial: 'equipe'
    })
    expect(lerPermissoes(null, 'apoio').acompanhamento).toBe('lancar')
  })
})
