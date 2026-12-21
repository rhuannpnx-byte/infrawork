import { useEffect, useRef } from 'react'
import { historicoDasFolhas } from './folhaHistorico'
import { AVISO_FALTA_MS, mensagemDoInvalido, textoDaFalta } from './avisoDeFalta'
import { showToast } from './toastBus'

// Folhas abertas, da mais antiga para a de cima (o seletor abre por cima do formulário).
const pilha: symbol[] = []

const FOCAVEIS =
  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Folha que sobe de baixo (seletor, formulário). O Esc fecha só a de cima, o Tab fica dentro dela e o foco volta
 * para onde estava ao fechar. O foco vai para a própria folha (não para um campo: no celular abriria o teclado).
 *
 * O voltar do aparelho também fecha a folha de cima (`folhaHistorico`). `historico: false` é para a tela cheia em
 * que o voltar deve sair da tela de baixo (a de "Concluído"): ela não ganha entrada no histórico.
 */
export function useFolha<T extends HTMLElement = HTMLDivElement>(
  aberta: boolean,
  aoFechar: () => void,
  { historico = true }: { historico?: boolean } = {},
) {
  const ref = useRef<T>(null)
  const fechar = useRef(aoFechar)
  fechar.current = aoFechar

  useEffect(() => {
    if (!aberta) return
    const id = Symbol('folha')
    pilha.push(id)
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.focus({ preventScroll: true })
    const soltar = historico ? historicoDasFolhas()?.abrir(() => fechar.current()) : undefined

    function onKey(e: KeyboardEvent) {
      if (pilha[pilha.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        fechar.current()
        return
      }
      const folha = ref.current
      if (e.key !== 'Tab' || !folha) return
      const itens = [...folha.querySelectorAll<HTMLElement>(FOCAVEIS)].filter(
        (el) => el.offsetParent !== null,
      )
      if (itens.length === 0) {
        e.preventDefault()
        return
      }
      const primeiro = itens[0]!
      const ultimo = itens[itens.length - 1]!
      const ativo = document.activeElement
      if (!folha.contains(ativo)) {
        e.preventDefault()
        primeiro.focus()
      } else if (e.shiftKey && (ativo === primeiro || ativo === folha)) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && ativo === ultimo) {
        e.preventDefault()
        primeiro.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      soltar?.()
      const i = pilha.indexOf(id)
      if (i !== -1) pilha.splice(i, 1)
      if (anterior && document.contains(anterior)) anterior.focus({ preventScroll: true })
    }
  }, [aberta, historico])

  return ref
}

const DIGITAVEL =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea'

/**
 * Leva ao primeiro campo com erro dentro de `raiz` e avisa, perto do botão de salvar, o que falta (some em poucos
 * segundos). Chame depois de a tela já ter desenhado os erros (`flushSync(() => setErros(...))`).
 *
 * No celular, o campo de digitar não recebe o foco: a tela só rola até ele (com a borda de erro). O teclado abriria
 * sozinho e cobriria o aviso e o botão.
 */
export function focarPrimeiroInvalido(raiz: HTMLElement | null): void {
  if (!raiz) return
  const invalidos = [
    ...raiz.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-invalido="true"]'),
  ]
  const alvo = invalidos[0]
  if (!alvo) return
  const toque = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
  if (!(toque && alvo.matches(DIGITAVEL))) alvo.focus({ preventScroll: true })
  alvo.scrollIntoView({ block: 'center' })
  const botao =
    raiz.querySelector<HTMLElement>('button[type="submit"]') ??
    raiz.closest('form')?.querySelector<HTMLElement>('button[type="submit"]') ??
    null
  showToast('warn', textoDaFalta(invalidos.map(mensagemDoInvalido)), {
    ms: AVISO_FALTA_MS,
    acimaDe: botao,
  })
}
