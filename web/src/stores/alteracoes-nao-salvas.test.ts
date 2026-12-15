import { beforeEach, describe, expect, it, vi } from 'vitest'

const confirmar = vi.fn<(o: unknown) => Promise<boolean>>()
vi.mock('@/components/modals/ConfirmDialog', () => ({ confirmar: (o: unknown) => confirmar(o) }))

const m = await import('./alteracoes-nao-salvas')

describe('alterações não salvas', () => {
  beforeEach(() => {
    m._limparRegistro()
    confirmar.mockReset()
  })

  it('junta os rótulos por aba e no app todo, sem repetir', () => {
    m.marcarAlteracao('a', 'aba1', 'a composição')
    m.marcarAlteracao('b', 'aba1', 'a composição')
    m.marcarAlteracao('c', 'aba2', 'o diário')
    m.marcarAlteracao('d', null, 'as permissões')
    expect(m.alteracoesDaAba('aba1')).toEqual(['a composição'])
    expect(m.todasAlteracoes()).toEqual(['a composição', 'o diário', 'as permissões'])
    m.desmarcarAlteracao('c')
    expect(m.alteracoesDaAba('aba2')).toEqual([])
  })

  it('monta a frase com vírgula e "e"', () => {
    expect(m.juntarRotulos(['a composição'])).toBe('a composição')
    expect(m.juntarRotulos(['a composição', 'o diário'])).toBe('a composição e o diário')
    expect(m.juntarRotulos(['a', 'b', 'c'])).toBe('a, b e c')
    expect(m.emRotulos(['a composição', 'o diário', 'as permissões'])).toBe(
      'na composição, no diário e nas permissões'
    )
    expect(m.emRotulos(['este formulário'])).toBe('neste formulário')
  })

  it('sem nada pendente não pergunta', async () => {
    expect(await m.podeDescartarAba('aba1')).toBe(true)
    expect(await m.podeDescartarTudo()).toBe(true)
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('pergunta antes de fechar a aba e libera a aba ao confirmar', async () => {
    m.marcarAlteracao('a', 'aba1', 'a composição')
    confirmar.mockResolvedValueOnce(false)
    expect(await m.podeDescartarAba('aba1')).toBe(false)
    expect(m.abaLiberada('aba1')).toBe(false)
    confirmar.mockResolvedValueOnce(true)
    expect(await m.podeDescartarAba('aba1')).toBe(true)
    expect(m.abaLiberada('aba1')).toBe(true)
    expect(confirmar).toHaveBeenCalledTimes(2)
  })

  it('trocar de obra pergunta pelo que estiver pendente em qualquer aba', async () => {
    m.marcarAlteracao('a', 'aba1', 'a composição')
    m.marcarAlteracao('b', 'aba2', 'o diário')
    confirmar.mockResolvedValueOnce(true)
    expect(await m.podeDescartarTudo()).toBe(true)
    const pergunta = confirmar.mock.calls[0][0] as { description: string }
    expect(pergunta.description).toContain('não salvas na composição e no diário')
    expect(m.abaLiberada('aba2')).toBe(true)
  })
})
