import { describe, expect, it } from 'vitest'
import { criarHistoricoDasFolhas, type JanelaDoHistorico } from './folhaHistorico'

/**
 * Um navegador de mentira: a pilha do histórico, o `back()` que só acontece depois (como no navegador de verdade) e
 * o `popstate`. `ciclo()` roda o que ficou para "depois do ciclo" e, em seguida, as voltas pendentes.
 */
function navegador() {
  const pilha: unknown[] = [{ key: 'tela', idx: 0 }]
  let i = 0
  const ouvintes: Array<() => void> = []
  const voltas: Array<() => void> = []
  const micro: Array<() => void> = []
  const tarde: Array<() => void> = []
  const win: JanelaDoHistorico = {
    history: {
      get state() {
        return pilha[i]
      },
      pushState(dados) {
        pilha.splice(i + 1)
        pilha.push(dados)
        i = pilha.length - 1
      },
      back() {
        voltas.push(() => {
          if (i === 0) return
          i--
          ouvintes.forEach((f) => f())
        })
      },
    },
    addEventListener: (_t, f) => void ouvintes.push(f),
  }
  const depois = (f: () => void) => void micro.push(f)
  const maisTarde = (f: () => void) => void tarde.push(f)
  const rodarMicro = () => {
    while (micro.length) micro.shift()!()
  }
  return {
    win,
    depois,
    maisTarde,
    /** o que ficou para depois do ciclo, sem as voltas pendentes */
    rodarMicro,
    ciclo() {
      rodarMicro()
      while (voltas.length || tarde.length) {
        while (voltas.length) {
          voltas.shift()!()
          rodarMicro()
        }
        while (tarde.length) {
          tarde.shift()!()
          rodarMicro()
        }
      }
    },
    /** o voltar do aparelho */
    voltarDoAparelho() {
      win.history.back()
    },
    /** o roteador abre outra tela */
    navegar(key: string) {
      win.history.pushState({ key, idx: i + 1 }, '')
    },
    get tamanho() {
      return pilha.length
    },
    get indice() {
      return i
    },
    get estado() {
      return pilha[i] as { key?: string; __folha?: string }
    },
  }
}

/** Uma folha: `fechar` é o que a tela faz quando a folha pede para fechar (aqui, soltar o registro). */
function folha(h: ReturnType<typeof criarHistoricoDasFolhas>) {
  const f = { aberta: true, fechadaPeloVoltar: 0, soltar: () => {} }
  f.soltar = h.abrir(() => {
    f.fechadaPeloVoltar++
    f.aberta = false
    f.soltar()
  })
  return {
    f,
    fecharPeloBotao() {
      f.aberta = false
      f.soltar()
    },
  }
}

describe('histórico das folhas', () => {
  it('o voltar do aparelho fecha a folha e a pessoa fica na tela', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const a = folha(h)
    expect(n.indice).toBe(1)
    expect(n.estado.key).toBe('tela')
    n.voltarDoAparelho()
    n.ciclo()
    expect(a.f.aberta).toBe(false)
    expect(a.f.fechadaPeloVoltar).toBe(1)
    expect(n.indice).toBe(0)
  })

  it('fechada pelo botão, a entrada sai e ninguém é fechado de novo', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const a = folha(h)
    a.fecharPeloBotao()
    n.ciclo()
    expect(n.indice).toBe(0)
    expect(a.f.fechadaPeloVoltar).toBe(0)
  })

  it('duas folhas: cada voltar fecha a de cima', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const formulario = folha(h)
    const seletor = folha(h)
    expect(n.indice).toBe(1)
    n.voltarDoAparelho()
    n.ciclo()
    expect(seletor.f.aberta).toBe(false)
    expect(formulario.f.aberta).toBe(true)
    expect(n.estado.__folha).toBeTruthy()
    n.voltarDoAparelho()
    n.ciclo()
    expect(formulario.f.aberta).toBe(false)
    expect(n.estado.__folha).toBeUndefined()
    expect(n.indice).toBe(0)
  })

  it('duas folhas: a de cima fechada pelo botão não tira a entrada da de baixo', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const formulario = folha(h)
    const seletor = folha(h)
    seletor.fecharPeloBotao()
    n.ciclo()
    expect(n.indice).toBe(1)
    n.voltarDoAparelho()
    n.ciclo()
    expect(formulario.f.aberta).toBe(false)
    expect(n.indice).toBe(0)
  })

  it('a folha que fecha para outra abrir no mesmo ciclo reaproveita a entrada', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const seletor = folha(h)
    seletor.fecharPeloBotao()
    const formulario = folha(h)
    n.ciclo()
    expect(n.indice).toBe(1)
    expect(n.tamanho).toBe(2)
    n.voltarDoAparelho()
    n.ciclo()
    expect(formulario.f.aberta).toBe(false)
    expect(n.indice).toBe(0)
  })

  it('a folha que abre enquanto a volta da anterior está a caminho ganha a entrada depois', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const seletor = folha(h)
    seletor.fecharPeloBotao()
    n.rodarMicro() // a volta que tira a entrada foi pedida, mas ainda não aconteceu
    const formulario = folha(h)
    n.ciclo()
    expect(n.indice).toBe(1)
    expect(n.estado.__folha).toBeTruthy()
    n.voltarDoAparelho()
    n.ciclo()
    expect(formulario.f.aberta).toBe(false)
    expect(n.indice).toBe(0)
  })

  it('fechou a folha e navegou para outra tela: ao voltar, a entrada solta é pulada', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    const a = folha(h)
    a.fecharPeloBotao()
    n.navegar('camera') // a tela abriu a câmera no mesmo toque
    n.ciclo()
    expect(n.estado.key).toBe('camera')
    expect(n.indice).toBe(2)
    n.voltarDoAparelho() // a câmera volta
    n.ciclo()
    expect(n.indice).toBe(0)
    expect(n.estado.key).toBe('tela')
    expect(n.estado.__folha).toBeUndefined()
    expect(a.f.fechadaPeloVoltar).toBe(0)
  })

  it('a folha que não fecha quando pedem não recebe o pedido duas vezes', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois)
    let pedidos = 0
    h.abrir(() => void pedidos++)
    n.voltarDoAparelho()
    n.ciclo()
    expect(pedidos).toBe(1)
    expect(n.indice).toBe(0)
  })

  it('sem folha aberta, quem pede a vez para navegar é atendido na hora', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois, n.maisTarde)
    h.quandoLivre(() => n.navegar('lancado'))
    expect(n.estado.key).toBe('lancado')
    expect(n.indice).toBe(1)
  })

  it('salvou na folha e vai para outra tela: navega depois de a entrada da folha sair, e ela não fica na pilha', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois, n.maisTarde)
    const a = folha(h)
    h.quandoLivre(() => n.navegar('lancado'))
    expect(n.estado.key).toBe('tela') // ainda em cima da entrada da folha
    a.fecharPeloBotao()
    n.ciclo()
    expect(n.estado.key).toBe('lancado')
    expect(n.estado.__folha).toBeUndefined()
    expect(n.indice).toBe(1)
    expect(n.tamanho).toBe(2)
    n.voltarDoAparelho()
    n.ciclo()
    expect(n.estado.key).toBe('tela')
    expect(n.indice).toBe(0)
  })

  it('com duas folhas, a vez só chega quando a última fecha', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois, n.maisTarde)
    const formulario = folha(h)
    const aviso = folha(h)
    let vezes = 0
    h.quandoLivre(() => void vezes++)
    aviso.fecharPeloBotao()
    n.ciclo()
    expect(vezes).toBe(0)
    formulario.fecharPeloBotao()
    n.ciclo()
    expect(vezes).toBe(1)
    expect(n.indice).toBe(0)
  })

  it('a folha fechada pelo voltar do aparelho também libera quem esperava', () => {
    const n = navegador()
    const h = criarHistoricoDasFolhas(n.win, n.depois, n.maisTarde)
    const a = folha(h)
    let vezes = 0
    h.quandoLivre(() => void vezes++)
    n.voltarDoAparelho()
    n.ciclo()
    expect(a.f.aberta).toBe(false)
    expect(vezes).toBe(1)
    expect(n.indice).toBe(0)
  })
})
