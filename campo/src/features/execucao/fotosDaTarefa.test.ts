import { describe, expect, it, vi } from 'vitest'

vi.mock('@/core/db/dexie', () => ({ db: {} }))

import { compartilhaArquivos } from './fotosDaTarefa'

const foto = () => new File([new Uint8Array([1, 2, 3])], 'foto-01.jpg', { type: 'image/jpeg' })

describe('compartilhar só as fotos da tarefa', () => {
  it('o aparelho que compartilha arquivos manda as fotos', () => {
    const nav = { share: async () => undefined, canShare: () => true }
    expect(compartilhaArquivos(nav, [foto()])).toBe(true)
  })
  it('sem foto marcada não há o que compartilhar', () => {
    const nav = { share: async () => undefined, canShare: () => true }
    expect(compartilhaArquivos(nav, [])).toBe(false)
  })
  it('o aparelho antigo (sem compartilhar, ou que não aceita arquivo) oferece baixar', () => {
    expect(compartilhaArquivos(undefined, [foto()])).toBe(false)
    expect(compartilhaArquivos({ share: async () => undefined } as never, [foto()])).toBe(false)
    expect(compartilhaArquivos({ share: async () => undefined, canShare: () => false }, [foto()])).toBe(false)
    expect(
      compartilhaArquivos(
        {
          share: async () => undefined,
          canShare: () => {
            throw new Error('não suportado')
          },
        },
        [foto()],
      ),
    ).toBe(false)
  })
})
