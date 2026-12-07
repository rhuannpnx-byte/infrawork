// Cartões de um mapa que nunca se cobrem. Cada cartão nasce em cima do seu ponto; quando dois se encostariam, o
// grupo todo é arrumado em fileiras em volta dos pontos (acima e abaixo), e cada cartão fica ligado ao seu ponto por
// uma linha-guia. A conta é em pixels da tela e se refaz a cada zoom: aproximando, os pontos se separam e os cartões
// voltam para cima deles.

/** Um cartão a posicionar: o ponto no mapa (px da camada) e o tamanho do cartão (px). */
export interface CartaoNoMapa {
  id: string
  x: number
  y: number
  largura: number
  altura: number
}

/** Onde o cartão fica, relativo ao seu ponto (px). */
export interface PosicaoCartao {
  /** canto superior esquerdo do cartão */
  esquerda: number
  topo: number
  /** onde a linha-guia encosta no cartão (meio da base, ou do topo quando o cartão fica abaixo dos pontos) */
  ancoraX: number
  ancoraY: number
  /** saiu de cima do ponto para não cobrir outro cartão */
  afastado: boolean
}

/** Do ponto à base do cartão, quando ele está em cima do ponto. */
export const HASTE = 16
/** Espaço mínimo entre dois cartões. */
export const FOLGA = 8
/** Dos pontos à fileira mais próxima, quando o grupo é arrumado em volta deles. */
export const RECUO = 24
/** Até quantos cartões o grupo fica numa fileira só, acima dos pontos (se couber na largura). */
const SO_ACIMA = 3

type Membro = { c: CartaoNoMapa; ordem: number }

interface Retangulo {
  x0: number
  y0: number
  x1: number
  y1: number
}

const sobrepoe = (a: Retangulo, b: Retangulo): boolean =>
  a.x0 < b.x1 + FOLGA && b.x0 < a.x1 + FOLGA && a.y0 < b.y1 + FOLGA && b.y0 < a.y1 + FOLGA

function emCimaDoPonto(c: CartaoNoMapa): PosicaoCartao {
  return {
    esquerda: -c.largura / 2,
    topo: -HASTE - c.altura,
    ancoraX: 0,
    ancoraY: -HASTE,
    afastado: false
  }
}

function retangulo(c: CartaoNoMapa, p: PosicaoCartao): Retangulo {
  const x0 = c.x + p.esquerda
  const y0 = c.y + p.topo
  return { x0, y0, x1: x0 + c.largura, y1: y0 + c.altura }
}

const larguraDaFileira = (fileira: Membro[]): number =>
  fileira.reduce((s, m) => s + m.c.largura, 0) + FOLGA * Math.max(0, fileira.length - 1)

/** Quebra a lista em fileiras que cabem em `larguraMax` (sempre ao menos um cartão por fileira). */
function emFileiras(lista: Membro[], larguraMax: number): Membro[][] {
  const out: Membro[][] = []
  for (const m of lista) {
    const atual = out[out.length - 1]
    if (atual && larguraDaFileira([...atual, m]) <= larguraMax) atual.push(m)
    else out.push([m])
  }
  return out
}

/**
 * Arruma um grupo em fileiras centradas nos pontos: os do norte vão para cima, os do sul para baixo, e em cada
 * fileira a ordem segue o x do ponto (e a ordem da lista no empate), para as linhas não se cruzarem. Uma fileira
 * não passa de `larguraMax`: o que não cabe desce (ou sobe) para a fileira seguinte.
 */
function arrumarGrupo(membros: Membro[], larguraMax: number): Map<string, PosicaoCartao> {
  const n = membros.length
  const pelaOrdem = (a: Membro, b: Membro): number => a.ordem - b.ordem
  const doNorte = [...membros].sort((a, b) => a.c.y - b.c.y || pelaOrdem(a, b))
  const porX = (lista: Membro[]): Membro[] => lista.sort((a, b) => a.c.x - b.c.x || pelaOrdem(a, b))
  const soAcima = n <= SO_ACIMA && larguraDaFileira(membros) <= larguraMax
  const quantosAcima = soAcima ? n : Math.ceil(n / 2)
  const acima = emFileiras(porX(doNorte.slice(0, quantosAcima)), larguraMax)
  const abaixo = emFileiras(porX(doNorte.slice(quantosAcima)), larguraMax)

  const xs = membros.map((m) => m.c.x)
  const ys = membros.map((m) => m.c.y)
  const centroX = (Math.min(...xs) + Math.max(...xs)) / 2
  const norte = Math.min(...ys)
  const sul = Math.max(...ys)
  const out = new Map<string, PosicaoCartao>()

  const colocar = (fileira: Membro[], borda: number, deCima: boolean): number => {
    const largura = larguraDaFileira(fileira)
    const altura = Math.max(...fileira.map((m) => m.c.altura))
    let x = centroX - largura / 2
    for (const { c } of fileira) {
      const topo = deCima ? borda - c.altura : borda
      out.set(c.id, {
        esquerda: x - c.x,
        topo: topo - c.y,
        ancoraX: x + c.largura / 2 - c.x,
        ancoraY: borda - c.y,
        afastado: true
      })
      x += c.largura + FOLGA
    }
    return altura
  }

  let borda = norte - RECUO
  for (const f of acima) borda -= colocar(f, borda, true) + FOLGA
  borda = sul + RECUO
  for (const f of abaixo) borda += colocar(f, borda, false) + FOLGA
  return out
}

/**
 * Posição de cada cartão. Começa com todos em cima dos seus pontos; enquanto houver cartões de grupos diferentes
 * se encostando, junta os dois grupos e arruma o grupo novo. `larguraMax` é o limite de uma fileira (a largura do
 * mapa, para o grupo caber na tela). Mesma entrada, mesma saída.
 */
export function posicionarCartoes(
  cartoes: CartaoNoMapa[],
  larguraMax = Infinity
): Map<string, PosicaoCartao> {
  const ordem = new Map(cartoes.map((c, i) => [c.id, i]))
  const grupoDe = new Map(cartoes.map((c) => [c.id, c.id]))
  const pos = new Map(cartoes.map((c) => [c.id, emCimaDoPonto(c)]))

  for (let volta = 0; volta < cartoes.length; volta++) {
    let juntou = false
    const rets = cartoes.map((c) => retangulo(c, pos.get(c.id)!))
    for (let i = 0; i < cartoes.length && !juntou; i++)
      for (let j = i + 1; j < cartoes.length && !juntou; j++) {
        const gi = grupoDe.get(cartoes[i].id)!
        const gj = grupoDe.get(cartoes[j].id)!
        if (gi === gj || !sobrepoe(rets[i], rets[j])) continue
        for (const c of cartoes) if (grupoDe.get(c.id) === gj) grupoDe.set(c.id, gi)
        const membros = cartoes
          .filter((c) => grupoDe.get(c.id) === gi)
          .map((c) => ({ c, ordem: ordem.get(c.id)! }))
        for (const [id, p] of arrumarGrupo(membros, larguraMax)) pos.set(id, p)
        juntou = true
      }
    if (!juntou) break
  }
  return pos
}
