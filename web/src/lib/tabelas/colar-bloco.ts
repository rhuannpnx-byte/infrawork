/**
 * Colar um bloco copiado de planilha numa grade: as células vêm separadas por tabulação e as linhas por quebra de
 * linha. O bloco entra a partir da célula em foco e o que passa da última linha ou coluna da grade é ignorado.
 */
import { parseNumero } from '@/lib/format'

/** O texto colado é um bloco (mais de uma célula)? Um valor só segue o caminho normal do campo. */
export function ehBloco(texto: string): boolean {
  return /[\n\t]/.test(texto)
}

export interface OpcoesBloco {
  /**
   * Linha em branco no meio do bloco: `pular` (padrão) tira a linha e sobe as de baixo; `manter` guarda o lugar
   * dela, para o bloco continuar alinhado com as linhas da grade. As linhas em branco do fim saem nos dois casos.
   */
  linhasVazias?: 'pular' | 'manter'
}

/** Texto colado → matriz de textos (linhas × células), sem as linhas em branco. */
export function lerBloco(texto: string, opcoes: OpcoesBloco = {}): string[][] {
  const linhas = texto.split(/\r?\n/)
  if (opcoes.linhasVazias === 'manter') {
    while (linhas.length > 0 && linhas[linhas.length - 1]!.trim() === '') linhas.pop()
    return linhas.map((l) => l.split('\t'))
  }
  return linhas.filter((l) => l.trim() !== '').map((l) => l.split('\t'))
}

export interface CelulaColada {
  /** coluna da grade que recebe o valor */
  c: number
  texto: string
  /** número lido em pt-BR ou en; `null` quando a célula está vazia ou não é número */
  valor: number | null
}
export interface LinhaColada {
  /** linha da grade que recebe os valores */
  r: number
  celulas: CelulaColada[]
}

/**
 * Bloco colado na célula (`r0`, `c0`) de uma grade de `linhas` × `colunas`: as linhas da grade que recebem valor,
 * cada uma com as suas células. O que cai fora da grade não aparece.
 */
export function linhasDoBloco(
  texto: string,
  r0: number,
  c0: number,
  linhas: number,
  colunas: number,
  opcoes: OpcoesBloco = {}
): LinhaColada[] {
  const out: LinhaColada[] = []
  lerBloco(texto, opcoes).forEach((cels, i) => {
    const r = r0 + i
    if (r < 0 || r >= linhas) return
    const celulas: CelulaColada[] = []
    cels.forEach((cel, j) => {
      const c = c0 + j
      if (c < 0 || c >= colunas) return
      celulas.push({ c, texto: cel, valor: parseNumero(cel) })
    })
    out.push({ r, celulas })
  })
  return out
}
