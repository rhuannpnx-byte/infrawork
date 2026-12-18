import { describe, expect, it, vi } from 'vitest'
import { compartilharNoAparelho, copiarTexto } from './compartilhar'

const foto = [new File(['x'], 'selfie.jpg', { type: 'image/jpeg' })]

describe('compartilhar pelo aparelho', () => {
  it('com a foto, copia o texto antes de abrir o compartilhar', async () => {
    const ordem: string[] = []
    const writeText = vi.fn(async () => {
      ordem.push('copiou')
    })
    const share = vi.fn(async () => {
      ordem.push('compartilhou')
    })
    const r = await compartilharNoAparelho({ share, clipboard: { writeText } }, 'arquivos', foto, 'Abertura')
    expect(r.copiado).toBe(true)
    expect(ordem).toEqual(['copiou', 'compartilhou'])
    expect(writeText).toHaveBeenCalledWith('Abertura')
    expect(share).toHaveBeenCalledWith({ files: foto, text: 'Abertura' })
  })

  it('só o texto: não copia', async () => {
    const writeText = vi.fn(async () => {})
    const share = vi.fn(async () => {})
    const r = await compartilharNoAparelho({ share, clipboard: { writeText } }, 'texto', [], 'Abertura')
    expect(r.copiado).toBe(false)
    expect(writeText).not.toHaveBeenCalled()
    expect(share).toHaveBeenCalledWith({ text: 'Abertura' })
  })

  it('a área de transferência que recusa ou não responde não segura o compartilhar', async () => {
    const share = vi.fn(async () => {})
    const recusa = { writeText: vi.fn(async () => Promise.reject(new Error('sem foco'))) }
    expect((await compartilharNoAparelho({ share, clipboard: recusa }, 'arquivos', foto, 't')).copiado).toBe(false)
    const parada = { writeText: vi.fn(() => new Promise<void>(() => {})) }
    expect(await copiarTexto({ clipboard: parada }, 't', 10)).toBe(false)
    expect(await copiarTexto({}, 't')).toBe(false)
    expect(share).toHaveBeenCalledTimes(1)
  })

  it('cancelar o compartilhamento sobe para a tela', async () => {
    const share = vi.fn(async () => Promise.reject(new DOMException('cancelado', 'AbortError')))
    await expect(compartilharNoAparelho({ share }, 'arquivos', foto, 't')).rejects.toMatchObject({ name: 'AbortError' })
  })
})
