/** Imagens da marca nos documentos: tamanho pelo cabeçalho, bytes da data URL, cor do Excel e a caixa. */
import { describe, expect, it } from 'vitest'
import {
  argbDaCor,
  bytesDaDataUrl,
  caberNaCaixa,
  imagemEmBytes,
  tamanhoDaImagem
} from './documento-imagem'

const png = (w: number, h: number): Uint8Array => {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, w)
  new DataView(b.buffer).setUint32(20, h)
  return b
}

// JPEG: SOI, um APP0 curto e o SOF0 com altura 300 e largura 400
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01,
  0x90, 0x03, 0x01, 0x22, 0x00
])

const dataUrl = (b: Uint8Array, tipo = 'image/png'): string =>
  `data:${tipo};base64,${btoa(String.fromCharCode(...b))}`

describe('imagem da marca no documento', () => {
  it('tamanho pelo cabeçalho do PNG e do JPEG', () => {
    expect(tamanhoDaImagem(png(800, 220))).toEqual({ extensao: 'png', largura: 800, altura: 220 })
    expect(tamanhoDaImagem(JPEG)).toEqual({ extensao: 'jpeg', largura: 400, altura: 300 })
    expect(tamanhoDaImagem(new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('bytes da data URL; o que não é data URL fica de fora', () => {
    expect([...bytesDaDataUrl(dataUrl(new Uint8Array([1, 2, 255])))!]).toEqual([1, 2, 255])
    expect(bytesDaDataUrl('https://exemplo/logo.png')).toBeNull()
    expect(bytesDaDataUrl(null)).toBeNull()
    expect(imagemEmBytes(dataUrl(png(512, 512)))).toMatchObject({
      extensao: 'png',
      largura: 512,
      altura: 512
    })
    expect(imagemEmBytes(dataUrl(new Uint8Array([1, 2, 3])))).toBeNull()
  })

  it('cor do Excel e a caixa que mantém a proporção', () => {
    expect(argbDaCor('#0f766e')).toBe('FF0F766E')
    expect(caberNaCaixa(800, 200, 200, 62)).toEqual({ largura: 200, altura: 50 })
    expect(caberNaCaixa(512, 512, 200, 62)).toEqual({ largura: 62, altura: 62 })
  })
})
