// A regra da senha na tela: o mínimo, a confirmação e em que campo aparece o erro do servidor (trocar-senha).
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn() } } }))

const { campoDoErro, conferirSenhaNova, SENHA_MINIMA } = await import('./senha')

describe('senha do próprio usuário', () => {
  it('pede ao menos 10 caracteres, a mesma regra do servidor', () => {
    expect(SENHA_MINIMA).toBe(10)
    expect(conferirSenhaNova('curta', 'curta').nova).toMatch(/10 caracteres/)
    expect(conferirSenhaNova('Minha-senha-1', 'Minha-senha-1')).toEqual({})
  })

  it('a confirmação precisa ser igual', () => {
    expect(conferirSenhaNova('Minha-senha-1', 'Minha-senha-2').confirmacao).toMatch(/não coincidem/)
  })

  it('o erro do servidor vai para o campo certo', () => {
    expect(campoDoErro('senha_atual_errada')).toBe('atual')
    expect(campoDoErro('senha_atual_faltando')).toBe('atual')
    for (const c of ['senha_curta', 'senha_longa', 'senha_fraca', 'senha_igual']) expect(campoDoErro(c)).toBe('nova')
    expect(campoDoErro('senha_externa')).toBeNull()
    expect(campoDoErro('falha')).toBeNull()
  })
})
