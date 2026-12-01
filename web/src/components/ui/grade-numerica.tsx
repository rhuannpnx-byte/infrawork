/**
 * Peças das grades numéricas editáveis (linhas × colunas de números): a célula com máscara que grava ao sair, o foco
 * e a navegação entre células e a virtualização das linhas. O cabeçalho, a primeira coluna fixa e o rodapé de totais
 * são de cada tela; a referência de montagem é a `GradeQuantidades` (quantidades por local). O colar de um bloco
 * copiado de planilha fica em `lib/tabelas/colar-bloco`.
 *
 * Cada célula é um `<input data-r data-c>`: é por esses dois números que o foco anda (`focarCelula`).
 */
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { useVirtualizer, type VirtualItem, type Virtualizer } from '@tanstack/react-virtual'
import { parseNumero } from '@/lib/format'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { InputMascara } from '@/components/ui/input-mascara'
import { cn } from '@/lib/utils'

/** Campo de uma célula da grade (24 px, sem contorno fora do foco). */
export const CLASSE_CAMPO_GRADE =
  'h-6 w-full bg-transparent px-1 text-xs tabular outline-none rounded-sm focus:bg-accent-glow focus:ring-1 focus:ring-accent disabled:text-text-muted'
/** Rótulo de coluna e de linha de total. */
export const CLASSE_ROTULO_GRADE =
  'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
/** Altura de uma linha (campo de 24 px + recuo + borda); a medida real corrige ao desenhar. */
export const ALTURA_LINHA_GRADE = 29
/** Linhas a mais acima e abaixo da tela: cobre o cabeçalho e o rodapé fixos e a navegação por ↑ e ↓. */
export const FOLGA_LINHAS_GRADE = 14

/**
 * Só as linhas que aparecem na tela são desenhadas. `antes` e `depois` são as alturas das linhas de fora, que a
 * `LinhaEspaco` ocupa para a barra de rolagem ter o tamanho da grade inteira.
 */
export function useLinhasVirtuais<E extends HTMLElement>(
  total: number,
  raiz: RefObject<E | null>,
  opcoes: { altura?: number; folga?: number } = {}
): { virt: Virtualizer<E, Element>; visiveis: VirtualItem[]; antes: number; depois: number } {
  const altura = opcoes.altura ?? ALTURA_LINHA_GRADE
  const virt = useVirtualizer<E, Element>({
    count: total,
    getScrollElement: () => raiz.current,
    estimateSize: () => altura,
    overscan: opcoes.folga ?? FOLGA_LINHAS_GRADE
  })
  const visiveis = virt.getVirtualItems()
  const antes = visiveis.length ? visiveis[0]!.start : 0
  const depois = visiveis.length ? virt.getTotalSize() - visiveis[visiveis.length - 1]!.end : 0
  return { virt, visiveis, antes, depois }
}

/** Ocupa o lugar das linhas que estão fora da tela, para a barra de rolagem ter o tamanho da grade inteira. */
export function LinhaEspaco({ altura, colunas }: { altura: number; colunas: number }): ReactNode {
  return (
    <tr aria-hidden="true">
      <td colSpan={colunas} style={{ height: altura, padding: 0, border: 0 }} />
    </tr>
  )
}

/**
 * Leva o foco à célula (`r`, `c`) e seleciona o texto dela. Quando a linha ainda não está desenhada (grade
 * virtualizada), `rolarPara` rola até ela e o foco entra no quadro seguinte. Quem chama confere os limites.
 */
export function focarCelula(
  raiz: RefObject<HTMLElement | null>,
  r: number,
  c: number,
  rolarPara?: (r: number) => void
): void {
  const campo = (): HTMLInputElement | null =>
    raiz.current?.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`) ?? null
  const ir = (el: HTMLInputElement): void => {
    el.focus()
    el.select()
  }
  const el = campo()
  if (el) return ir(el)
  if (!rolarPara) return
  // a linha ainda não está desenhada: rola até ela e foca no quadro seguinte
  rolarPara(r)
  requestAnimationFrame(() => {
    const depoisDeRolar = campo()
    if (depoisDeRolar) ir(depoisDeRolar)
  })
}

export interface CelulaNumericaProps {
  r: number
  c: number
  /** Nome da célula para leitor de tela (o que é, a unidade, a linha). */
  rotulo: string
  /** Zero aparece como célula vazia. */
  valor: number
  editavel: boolean
  /** Casas decimais aceitas (a precisão da coluna no banco; padrão 4). */
  casas?: number
  /** Valor confirmado ao sair, no Enter ou ao navegar; `null` quando a célula foi apagada. */
  onCommit: (v: number | null) => void
  /** Enter e ↓ pedem (1, 0); ↑ pede (−1, 0); com `setasLaterais`, ← pede (0, −1) e → pede (0, 1). */
  onNav: (dr: number, dc: number) => void
  /** Colar: a grade trata o bloco (`lib/tabelas/colar-bloco`); um valor só segue para o campo. */
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void
  /**
   * ← e → passam para a célula vizinha quando o cursor está na borda do texto ou o texto está todo selecionado
   * (como chega pelo Tab e pelas setas). No meio do texto, andam dentro do campo.
   */
  setasLaterais?: boolean
  /**
   * Ctrl+R: recebe o valor digitado na célula para a grade gravar nela e nas seguintes da linha, numa mudança só
   * (a célula não chama `onCommit` nesse caso). `null` = célula vazia.
   */
  aoPreencherDireita?: (v: number | null) => void
  /** A célula ganhou o foco (para a grade saber onde agir a partir de um botão). */
  aoFocar?: () => void
  /** Dica do campo; em célula desabilitada, o motivo. */
  title?: string
  className?: string
}

/**
 * Célula numérica com máscara. Grava ao sair do campo; Enter e ↓ gravam e descem, ↑ grava e sobe, Esc desfaz o que
 * foi digitado. O texto inicial vem de `numeroParaCampo`.
 */
export function CelulaNumerica({
  r,
  c,
  rotulo,
  valor,
  editavel,
  casas = 4,
  onCommit,
  onNav,
  onPaste,
  setasLaterais = false,
  aoPreencherDireita,
  aoFocar,
  title,
  className
}: CelulaNumericaProps): ReactNode {
  const texto = (): string => (valor ? numeroParaCampo(valor, casas) : '')
  const [txt, setTxt] = useState(texto)
  const [erro, setErro] = useState(false)
  // digitou e ainda não confirmou: a linha pode sair da tela (rolagem) antes de o campo perder o foco
  const pendente = useRef(false)
  const ultimo = useRef({ txt, valor, onCommit })
  ultimo.current = { txt, valor, onCommit }
  useEffect(() => {
    setTxt(texto())
    setErro(false)
    pendente.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor])
  useEffect(
    () => () => {
      if (!pendente.current) return
      const u = ultimo.current
      if (u.txt.trim() === '') {
        if (u.valor) u.onCommit(null)
        return
      }
      const v = parseNumero(u.txt)
      if (v !== null && v >= 0 && Math.abs(v - u.valor) > 1e-9) u.onCommit(v)
    },
    []
  )
  const commit = (): void => {
    pendente.current = false
    if (txt.trim() === '') {
      if (valor) onCommit(null)
      setErro(false)
      return
    }
    const v = parseNumero(txt)
    if (v === null || v < 0) {
      setErro(true)
      return
    }
    setErro(false)
    if (Math.abs(v - valor) > 1e-9) onCommit(v)
    else setTxt(texto())
  }
  const preencherDireita = (): void => {
    if (!aoPreencherDireita) return
    const vazio = txt.trim() === ''
    const v = vazio ? null : parseNumero(txt)
    if (!vazio && (v === null || v < 0)) {
      setErro(true)
      return
    }
    pendente.current = false
    setErro(false)
    aoPreencherDireita(v)
    if (Math.abs((v ?? 0) - valor) <= 1e-9) setTxt(texto())
  }
  const teclas = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault()
      commit()
      onNav(1, 0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      commit()
      onNav(-1, 0)
    } else if (e.key === 'Escape') {
      setTxt(texto())
      setErro(false)
      pendente.current = false
    } else if (
      setasLaterais &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey
    ) {
      // o teclado recebe o campo de verdade: a seleção vale para o texto exibido (com ponto de milhar)
      const campo = e.currentTarget
      const fimTexto = campo.value.length
      const ini = campo.selectionStart ?? 0
      const fim = campo.selectionEnd ?? ini
      const tudo = ini === 0 && fim === fimTexto
      const naBorda = e.key === 'ArrowLeft' ? fim === 0 : ini === fimTexto
      if (!tudo && !naBorda) return
      e.preventDefault()
      commit()
      onNav(0, e.key === 'ArrowLeft' ? -1 : 1)
    } else if (
      aoPreencherDireita &&
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === 'r'
    ) {
      // sem isto o navegador recarrega a página
      e.preventDefault()
      preencherDireita()
    }
  }
  return (
    <InputMascara
      mascara="decimal"
      casas={casas}
      data-r={r}
      data-c={c}
      aria-label={rotulo}
      title={title}
      value={txt}
      disabled={!editavel}
      onChange={(e) => {
        setTxt(e.target.value)
        pendente.current = true
      }}
      onBlur={commit}
      onKeyDown={teclas}
      onPaste={onPaste}
      onFocus={(e) => {
        e.target.select()
        aoFocar?.()
      }}
      className={cn(
        CLASSE_CAMPO_GRADE,
        'text-right',
        erro && 'ring-1 ring-danger text-danger',
        className
      )}
      aria-invalid={erro || undefined}
    />
  )
}
