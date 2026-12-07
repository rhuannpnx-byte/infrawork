import { describe, expect, it } from 'vitest'
import {
  FOLGA,
  HASTE,
  posicionarCartoes,
  type CartaoNoMapa,
  type PosicaoCartao
} from './cartoes-afastados'

const cartao = (id: string, x: number, y: number, largura = 150, altura = 70): CartaoNoMapa => ({
  id,
  x,
  y,
  largura,
  altura
})

interface Ret {
  id: string
  x0: number
  y0: number
  x1: number
  y1: number
}

function retangulos(cartoes: CartaoNoMapa[], pos: Map<string, PosicaoCartao>): Ret[] {
  return cartoes.map((c) => {
    const p = pos.get(c.id)!
    return {
      id: c.id,
      x0: c.x + p.esquerda,
      y0: c.y + p.topo,
      x1: c.x + p.esquerda + c.largura,
      y1: c.y + p.topo + c.altura
    }
  })
}

/** Nenhum par de cartões a menos de FOLGA um do outro. */
function semSobreposicao(cartoes: CartaoNoMapa[], pos: Map<string, PosicaoCartao>): boolean {
  const r = retangulos(cartoes, pos)
  for (let i = 0; i < r.length; i++)
    for (let j = i + 1; j < r.length; j++) {
      const [a, b] = [r[i], r[j]]
      const separados =
        a.x1 + FOLGA <= b.x0 || b.x1 + FOLGA <= a.x0 || a.y1 + FOLGA <= b.y0 || b.y1 + FOLGA <= a.y0
      if (!separados) return false
    }
  return true
}

/** A âncora fica na base ou no topo do cartão, no meio da largura. */
function ancoraNaBorda(c: CartaoNoMapa, p: PosicaoCartao): boolean {
  const meio = p.esquerda + c.largura / 2
  const naBase = Math.abs(p.ancoraY - (p.topo + c.altura)) < 1e-9
  const noTopo = Math.abs(p.ancoraY - p.topo) < 1e-9
  return Math.abs(p.ancoraX - meio) < 1e-9 && (naBase || noTopo)
}

describe('posicionarCartoes', () => {
  it('cartões longe uns dos outros ficam em cima dos seus pontos', () => {
    const cs = [cartao('a', 0, 0), cartao('b', 400, 0), cartao('c', 0, 300)]
    const pos = posicionarCartoes(cs)
    for (const c of cs) {
      expect(pos.get(c.id)).toEqual({
        esquerda: -75,
        topo: -HASTE - 70,
        ancoraX: 0,
        ancoraY: -HASTE,
        afastado: false
      })
    }
  })

  it('quatro no mesmo ponto: dois acima e dois abaixo, sem se cobrir, na ordem da lista', () => {
    const cs = ['cap', 'eai', 'rr1c', 'rr2c'].map((id) => cartao(id, 500, 500))
    const pos = posicionarCartoes(cs)
    expect(semSobreposicao(cs, pos)).toBe(true)
    for (const c of cs) {
      expect(pos.get(c.id)!.afastado).toBe(true)
      expect(ancoraNaBorda(c, pos.get(c.id)!)).toBe(true)
    }
    // os dois primeiros da lista em cima, da esquerda para a direita; os outros dois embaixo
    expect(pos.get('cap')!.ancoraY).toBeLessThan(0)
    expect(pos.get('eai')!.ancoraY).toBeLessThan(0)
    expect(pos.get('rr1c')!.ancoraY).toBeGreaterThan(0)
    expect(pos.get('rr2c')!.ancoraY).toBeGreaterThan(0)
    expect(pos.get('cap')!.esquerda).toBeLessThan(pos.get('eai')!.esquerda)
    expect(pos.get('rr1c')!.esquerda).toBeLessThan(pos.get('rr2c')!.esquerda)
  })

  it('dois vizinhos ficam lado a lado acima dos pontos, e o distante não se mexe', () => {
    const cs = [cartao('a', 100, 100), cartao('b', 160, 110), cartao('longe', 900, 900)]
    const pos = posicionarCartoes(cs)
    expect(semSobreposicao(cs, pos)).toBe(true)
    expect(pos.get('a')!.ancoraY).toBeLessThan(0)
    expect(pos.get('b')!.ancoraY).toBeLessThan(0)
    // o de x menor fica à esquerda: as linhas não se cruzam
    expect(100 + pos.get('a')!.ancoraX).toBeLessThan(160 + pos.get('b')!.ancoraX)
    expect(pos.get('longe')!.afastado).toBe(false)
  })

  it('o do norte vai para cima e o do sul para baixo', () => {
    const cs = [
      cartao('sul', 200, 230),
      cartao('n1', 200, 200),
      cartao('n2', 210, 200),
      cartao('s2', 210, 230)
    ]
    const pos = posicionarCartoes(cs)
    expect(pos.get('n1')!.ancoraY).toBeLessThan(0)
    expect(pos.get('n2')!.ancoraY).toBeLessThan(0)
    expect(pos.get('sul')!.ancoraY).toBeGreaterThan(0)
    expect(pos.get('s2')!.ancoraY).toBeGreaterThan(0)
  })

  it('grupos que se encostam depois de arrumados viram um grupo só, sem sobreposição', () => {
    const cs = [
      ...['a1', 'a2', 'a3', 'a4'].map((id) => cartao(id, 300, 300)),
      ...['b1', 'b2', 'b3', 'b4'].map((id) => cartao(id, 500, 300))
    ]
    expect(semSobreposicao(cs, posicionarCartoes(cs))).toBe(true)
  })

  it('muitos no mesmo ponto e tamanhos diferentes: ninguém se cobre', () => {
    const cs = Array.from({ length: 11 }, (_, i) =>
      cartao(`t${i}`, 0, 0, 110 + (i % 3) * 30, 60 + (i % 2) * 20)
    )
    const pos = posicionarCartoes(cs)
    expect(semSobreposicao(cs, pos)).toBe(true)
    for (const c of cs) expect(ancoraNaBorda(c, pos.get(c.id)!)).toBe(true)
  })

  it('fileira não passa da largura do mapa: o que não cabe vai para a fileira seguinte', () => {
    const cs = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => cartao(id, 300, 300, 180))
    const larguraMax = 400 // cabem 2 de 180 com a folga, não 3
    const pos = posicionarCartoes(cs, larguraMax)
    expect(semSobreposicao(cs, pos)).toBe(true)
    const r = retangulos(cs, pos)
    expect(Math.max(...r.map((x) => x.x1)) - Math.min(...r.map((x) => x.x0))).toBeLessThanOrEqual(
      larguraMax
    )
    // 3 acima (2 + 1) e 3 abaixo (2 + 1)
    expect(cs.filter((c) => pos.get(c.id)!.ancoraY < 0)).toHaveLength(3)
  })

  it('três que não cabem lado a lado se dividem entre cima e baixo', () => {
    const cs = ['a', 'b', 'c'].map((id) => cartao(id, 0, 0, 200))
    const pos = posicionarCartoes(cs, 500)
    expect(semSobreposicao(cs, pos)).toBe(true)
    expect(cs.filter((c) => pos.get(c.id)!.ancoraY < 0)).toHaveLength(2)
    expect(cs.filter((c) => pos.get(c.id)!.ancoraY > 0)).toHaveLength(1)
  })

  it('mesma entrada, mesma saída', () => {
    const cs = ['a', 'b', 'c', 'd', 'e'].map((id, i) => cartao(id, 50 + i * 3, 80))
    expect(posicionarCartoes(cs)).toEqual(posicionarCartoes(cs))
  })

  it('lista vazia não quebra', () => {
    expect(posicionarCartoes([]).size).toBe(0)
  })
})
