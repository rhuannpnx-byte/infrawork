import { describe, expect, it } from 'vitest'
import type { StateStorage } from 'zustand/middleware'
import { chaveDoFiltro } from '@/features/programacao/filtrosStore'
import { CHAVE_EQUIPE_DA_ENTRADA, criarEquipeDaEntrada } from './equipeDaEntrada'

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

describe('a equipe escolhida na entrada é lembrada no aparelho', () => {
  it('o encarregado escolhe a equipe uma vez; o app fechado e aberto de novo volta com ela', async () => {
    const disco = armazenamento()
    const chave = chaveDoFiltro('u1', 'o1')
    const primeiro = criarEquipeDaEntrada(() => disco)
    expect(primeiro.getState().porChave[chave] ?? null).toBeNull()
    primeiro.getState().definir(chave, { id: 'eq-2', nome: 'Roçada manual 02' })
    expect(JSON.parse(disco.dados.get(CHAVE_EQUIPE_DA_ENTRADA)!).state.porChave[chave]).toEqual({
      id: 'eq-2',
      nome: 'Roçada manual 02',
    })

    const segundo = criarEquipeDaEntrada(() => disco)
    await segundo.persist.rehydrate()
    expect(segundo.getState().porChave[chave]).toEqual({ id: 'eq-2', nome: 'Roçada manual 02' })
    // "Todas" de novo
    segundo.getState().definir(chave, null)
    expect(segundo.getState().porChave[chave]).toBeNull()
  })

  it('por usuário e por obra: outra conta no mesmo aparelho, ou outra obra, começa em "Todas"', () => {
    const s = criarEquipeDaEntrada(() => armazenamento())
    s.getState().definir(chaveDoFiltro('u1', 'o1'), { id: 'eq-2', nome: 'Roçada manual 02' })
    expect(s.getState().porChave[chaveDoFiltro('u2', 'o1')] ?? null).toBeNull()
    expect(s.getState().porChave[chaveDoFiltro('u1', 'o2')] ?? null).toBeNull()
  })
})
