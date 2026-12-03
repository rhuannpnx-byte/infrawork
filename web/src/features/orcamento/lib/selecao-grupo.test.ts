import { describe, expect, it } from 'vitest'
import {
  alternarGrupo,
  estadoDoGrupo,
  idsPorGrupo,
  idsSelecionaveis,
  receitasDentro,
  type NoPlanilha
} from './selecao-grupo'

// 1 (etapa)
//   1.1 (receita)
//   1.2 (etapa)
//     1.2.1 (receita)
//     1.2.2 (receita, de aditivo)
// 2 (etapa)
//   2.1 (receita)
type No = NoPlanilha & { aditivo?: boolean }
const itens: No[] = [
  { id: '1', parent_id: null, tipo: 'etapa' },
  { id: '1.1', parent_id: '1', tipo: 'receita' },
  { id: '1.2', parent_id: '1', tipo: 'etapa' },
  { id: '1.2.1', parent_id: '1.2', tipo: 'receita' },
  { id: '1.2.2', parent_id: '1.2', tipo: 'receita', aditivo: true },
  { id: '2', parent_id: null, tipo: 'etapa' },
  { id: '2.1', parent_id: '2', tipo: 'receita' }
]
const tudo = { selecionavel: () => true, passaFiltro: null }

describe('idsPorGrupo', () => {
  it('a etapa leva a si mesma e tudo o que está dentro, em qualquer nível', () => {
    const g = idsPorGrupo(itens, tudo)
    expect(g.get('1')).toEqual(['1', '1.1', '1.2', '1.2.1', '1.2.2'])
    expect(g.get('1.2')).toEqual(['1.2', '1.2.1', '1.2.2'])
    expect(g.get('2')).toEqual(['2', '2.1'])
    expect(g.has('1.1')).toBe(false)
  })

  it('sem poder editar a planilha, leva só as receitas que o usuário pode agrupar', () => {
    const g = idsPorGrupo(itens, {
      selecionavel: (n) => n.tipo === 'receita' && !!n.aditivo,
      passaFiltro: null
    })
    expect(g.get('1')).toEqual(['1.2.2'])
    expect(g.get('2')).toEqual([])
  })

  it('com filtro, só as receitas que passam nele (sem a etapa, para Excluir não levar o resto)', () => {
    const g = idsPorGrupo(itens, { selecionavel: () => true, passaFiltro: (n) => n.id !== '1.2.1' })
    expect(g.get('1')).toEqual(['1.1', '1.2.2'])
  })
})

describe('idsSelecionaveis', () => {
  it('sem filtro, tudo; com filtro, só as receitas que passam', () => {
    expect(idsSelecionaveis(itens, tudo)).toHaveLength(7)
    expect(
      idsSelecionaveis(itens, {
        selecionavel: () => true,
        passaFiltro: (n) => n.id.startsWith('1')
      })
    ).toEqual(['1.1', '1.2.1', '1.2.2'])
  })
})

describe('marcar o grupo', () => {
  const grupo = ['1', '1.1', '1.2', '1.2.1', '1.2.2']

  it('marca tudo quando nada ou só parte está marcado, e desmarca quando já está tudo', () => {
    expect(estadoDoGrupo(grupo, new Set())).toBe('none')
    const parte = new Set(['1.1', '2.1'])
    expect(estadoDoGrupo(grupo, parte)).toBe('some')
    const cheio = alternarGrupo(grupo, parte)
    expect(estadoDoGrupo(grupo, cheio)).toBe('all')
    expect(cheio.has('2.1')).toBe(true) // o que estava marcado fora do grupo continua
    const vazio = alternarGrupo(grupo, cheio)
    expect(estadoDoGrupo(grupo, vazio)).toBe('none')
    expect([...vazio]).toEqual(['2.1'])
  })
})

describe('receitasDentro', () => {
  it('junta as receitas das etapas, sem repetir, e aceita receita solta', () => {
    expect(receitasDentro(itens, ['1', '1.2', '2.1']).sort()).toEqual([
      '1.1',
      '1.2.1',
      '1.2.2',
      '2.1'
    ])
    expect(receitasDentro(itens, ['nao-existe'])).toEqual([])
  })
})
