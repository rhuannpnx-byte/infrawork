/**
 * Largura das gavetas (painéis laterais) escolhida pelo usuário arrastando a borda. Fica guardada no navegador, por
 * gaveta, e volta ao abrir de novo. Sem largura guardada vale a largura padrão de cada gaveta (a do CSS).
 */
import { useCallback, useState } from 'react'
import { storageKey } from '@/lib/storage-keys'

const CHAVE = storageKey('gavetas.larguras.v1')
export const LARGURA_MINIMA_GAVETA = 280

/** Largura dentro dos limites; o máximo nunca fica abaixo do mínimo (tela estreita). */
export function limitarLargura(largura: number, minimo: number, maximo: number): number {
  return Math.round(Math.min(Math.max(largura, minimo), Math.max(minimo, maximo)))
}

/** Nova largura ao arrastar: gaveta presa à direita cresce quando a borda vai para a esquerda, e vice-versa. */
export function larguraArrastada(
  inicial: number,
  deslocamentoX: number,
  lado: 'direita' | 'esquerda'
): number {
  return inicial + (lado === 'direita' ? -deslocamentoX : deslocamentoX)
}

function lerTodas(): Record<string, number> {
  try {
    const bruto = localStorage.getItem(CHAVE)
    const v = bruto ? (JSON.parse(bruto) as unknown) : null
    return v && typeof v === 'object' ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function lerLarguraGaveta(chave: string): number | null {
  const v = lerTodas()[chave]
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

export function gravarLarguraGaveta(chave: string, largura: number | null): void {
  try {
    const todas = lerTodas()
    if (largura === null) delete todas[chave]
    else todas[chave] = Math.round(largura)
    localStorage.setItem(CHAVE, JSON.stringify(todas))
  } catch {
    // sem armazenamento (navegação privada, bloqueio): a largura vale até recarregar a tela
  }
}

/** Largura guardada da gaveta (null = a padrão) e como mudá-la; `null` volta à padrão. */
export function useLarguraGaveta(chave: string): {
  largura: number | null
  definir: (largura: number | null) => void
} {
  const [estado, setEstado] = useState(() => ({ chave, largura: lerLarguraGaveta(chave) }))
  // a mesma gaveta em outra tela (outra chave): lê a largura de lá
  if (estado.chave !== chave) setEstado({ chave, largura: lerLarguraGaveta(chave) })
  const definir = useCallback(
    (largura: number | null) => {
      gravarLarguraGaveta(chave, largura)
      setEstado({ chave, largura })
    },
    [chave]
  )
  return { largura: estado.chave === chave ? estado.largura : lerLarguraGaveta(chave), definir }
}
