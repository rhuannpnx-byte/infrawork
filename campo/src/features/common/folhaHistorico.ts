/**
 * O voltar do aparelho fecha a folha aberta, em vez de tirar a pessoa da tela.
 *
 * Enquanto há folha aberta, fica UMA entrada a mais no histórico do navegador, no mesmo endereço (`__folha` no
 * estado, junto do que o roteador guardou). O voltar do aparelho consome essa entrada e a folha de cima fecha; se
 * sobrou folha por baixo, a entrada volta para o próximo voltar fechar a seguinte. A folha fechada de outro jeito
 * (botão, escolha, Esc) tira a entrada — depois do ciclo atual, para a folha que fecha e dá lugar a outra (o seletor
 * que abre o formulário) reaproveitar a mesma. A entrada que não deu para tirar (a tela navegou para outra ao fechar
 * a folha) é pulada quando o histórico passa por ela.
 *
 * A tela que navega ou troca de endereço ao fechar a folha (salvou o lançamento e vai para a tela dele) pede a vez
 * com `quandoLivre`: feito com a entrada da folha ali, ela ficaria no meio da pilha, e a troca de endereço cairia
 * sobre ela, deixando o endereço antigo para o voltar do aparelho.
 *
 * Fica separado do gancho para ter teste: a ordem dos eventos do histórico é o que quebra.
 */

export interface JanelaDoHistorico {
  history: { readonly state: unknown; pushState(dados: unknown, sem: string): void; back(): void }
  addEventListener(tipo: 'popstate', f: () => void): void
}

interface Registro {
  fechar: () => void
  /** o voltar do aparelho já pediu para fechar: não conta mais como aberta */
  fechando: boolean
}

export interface HistoricoDasFolhas {
  /** Registra a folha que abriu. Devolve a função a chamar quando ela fechar (por qualquer caminho). */
  abrir(fechar: () => void): () => void
  /** Roda `f` quando o histórico não está em cima da entrada de uma folha: na hora, ou depois de ela sair. */
  quandoLivre(f: () => void): void
}

export function criarHistoricoDasFolhas(
  win: JanelaDoHistorico,
  depois: (f: () => void) => void = (f) => queueMicrotask(f),
  // depois de todos os ouvintes do `popstate` (o roteador também escuta): navegar no meio deles o confundiria
  maisTarde: (f: () => void) => void = (f) => setTimeout(f, 0),
): HistoricoDasFolhas {
  const abertas: Registro[] = []
  // voltas pedidas por este módulo que ainda não chegaram (não são o voltar do aparelho)
  let voltasNossas = 0
  let seq = 0
  // quem espera o histórico sair de cima da entrada de uma folha, na ordem em que pediu
  const esperando: Array<() => void> = []

  const vivas = () => abertas.filter((r) => !r.fechando)
  const marca = () => (win.history.state as { __folha?: string } | null)?.__folha ?? null
  const livre = () => voltasNossas === 0 && !marca()

  function atenderEspera() {
    while (esperando.length > 0 && livre()) esperando.shift()!()
  }

  function garantirEntrada() {
    // uma volta nossa a caminho: a entrada entra quando ela chegar (antes disso ficaria "à frente" no histórico)
    if (voltasNossas > 0 || marca()) return
    const estado = (win.history.state ?? {}) as Record<string, unknown>
    win.history.pushState({ ...estado, __folha: `f${++seq}` }, '')
  }

  function tirarEntrada() {
    if (voltasNossas > 0 || !marca()) return
    voltasNossas++
    win.history.back()
  }

  win.addEventListener('popstate', () => {
    if (voltasNossas > 0) {
      voltasNossas--
    } else {
      const v = vivas()
      const topo = v[v.length - 1]
      if (topo) {
        topo.fechando = true
        topo.fechar()
      }
    }
    if (vivas().length > 0) garantirEntrada()
    // caiu na entrada de uma folha que já fechou: segue voltando
    else tirarEntrada()
    if (esperando.length > 0) maisTarde(atenderEspera)
  })

  return {
    abrir(fechar) {
      const r: Registro = { fechar, fechando: false }
      abertas.push(r)
      garantirEntrada()
      return () => {
        const i = abertas.indexOf(r)
        if (i !== -1) abertas.splice(i, 1)
        depois(() => {
          if (vivas().length === 0) tirarEntrada()
        })
      }
    },
    quandoLivre(f) {
      if (esperando.length === 0 && livre()) f()
      else esperando.push(f)
    },
  }
}

let doNavegador: HistoricoDasFolhas | null = null

/** O histórico das folhas do navegador (um só para o app). Sem `window` (teste), não há o que registrar. */
export function historicoDasFolhas(): HistoricoDasFolhas | null {
  if (typeof window === 'undefined') return null
  doNavegador ??= criarHistoricoDasFolhas(window)
  return doNavegador
}

/**
 * Navega (ou troca o endereço) depois que a folha aberta sair do histórico. Quem chama fecha a folha no mesmo passo.
 * Sem `window` (teste), roda na hora.
 */
export function depoisDasFolhas(f: () => void): void {
  const h = historicoDasFolhas()
  if (h) h.quandoLivre(f)
  else f()
}
