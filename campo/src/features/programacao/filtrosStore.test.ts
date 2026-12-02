import { describe, expect, it } from 'vitest'
import type { StateStorage } from 'zustand/middleware'
import { CHAVE_FILTROS_PROGRAMACAO, chaveDoFiltro, criarFiltrosProgramacao, filtroDe } from './filtrosStore'

/** O armazenamento do navegador, de mentira: o mesmo para os dois "app abertos". */
function armazenamento(): StateStorage & { dados: Map<string, string> } {
  const dados = new Map<string, string>()
  return {
    dados,
    getItem: (k) => dados.get(k) ?? null,
    setItem: (k, v) => void dados.set(k, v),
    removeItem: (k) => void dados.delete(k),
  }
}

describe('o filtro da programação é lembrado no aparelho', () => {
  it('o apontador escolhe o trator uma vez; o app fechado e aberto de novo volta com ele', async () => {
    const disco = armazenamento()
    const primeiro = criarFiltrosProgramacao(() => disco)
    const chave = chaveDoFiltro('u1', 'o1')
    expect(filtroDe(primeiro.getState(), chave)).toEqual({ frente: null, executor: null })
    primeiro.getState().definir(chave, { executor: 'eqp:tp03' })
    primeiro.getState().definir(chave, { frente: 'rocada' })
    expect(JSON.parse(disco.dados.get(CHAVE_FILTROS_PROGRAMACAO)!).state.porChave[chave]).toEqual({
      frente: 'rocada',
      executor: 'eqp:tp03',
    })

    // o app aberto de novo: um store novo lendo o mesmo armazenamento
    const segundo = criarFiltrosProgramacao(() => disco)
    await segundo.persist.rehydrate()
    expect(filtroDe(segundo.getState(), chave)).toEqual({ frente: 'rocada', executor: 'eqp:tp03' })
    // "Todos" de novo
    segundo.getState().definir(chave, { executor: null })
    expect(filtroDe(segundo.getState(), chave)).toEqual({ frente: 'rocada', executor: null })
  })

  it('por usuário e por obra: outro apontador no mesmo aparelho, ou outra obra, começa em "Todos"', () => {
    const s = criarFiltrosProgramacao(() => armazenamento())
    s.getState().definir(chaveDoFiltro('u1', 'o1'), { executor: 'eqp:tp03' })
    expect(filtroDe(s.getState(), chaveDoFiltro('u2', 'o1'))).toEqual({ frente: null, executor: null })
    expect(filtroDe(s.getState(), chaveDoFiltro('u1', 'o2'))).toEqual({ frente: null, executor: null })
  })
})
