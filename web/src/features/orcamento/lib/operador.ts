// Equipamento traz o operador (0117): o equipamento com "operador ou motorista" no cadastro põe a linha de mão de
// obra na composição, com as mesmas horas por dia e a quantidade × operadores por equipamento. A linha nascida
// assim segue o equipamento (troca, quantidade, horas, exclusão) até a pessoa mexer nela; depois é uma linha comum.

import { parseBR } from '@/lib/money'

/** Erro da quantidade de operadores por equipamento (vazio vale 1). */
export function erroOperadorQuantidade(texto: string): string | undefined {
  if (!texto.trim()) return undefined
  const n = parseBR(texto).toNumber()
  if (!Number.isFinite(n) || n <= 0 || n > 99) return 'Use um número maior que zero e até 99.'
  return undefined
}

export function quantidadeOperador(texto: string): number {
  return texto.trim() ? parseBR(texto).toNumber() : 1
}

export interface LinhaComOperador {
  key: string
  grupo: string
  recurso_id: string
  quantidade: string
  horas_dia: string
  /** Linha de mão de obra que o equipamento desta chave pôs na composição (some quando a pessoa mexe nela). */
  doEquipamento?: string
}

export interface RecursoComOperador {
  id: string
  nome: string
  operador_recurso_id?: string | null
  operador_quantidade?: number | string | null
}

function numero(s: string): number {
  const n = Number(
    String(s ?? '')
      .trim()
      .replace(/\./g, '')
      .replace(',', '.')
  )
  return Number.isFinite(n) ? n : 0
}

function campo(n: number): string {
  const r = Math.round(n * 10_000) / 10_000
  return String(r).replace('.', ',')
}

/**
 * Ajusta a linha do operador do equipamento `chave`. Devolve a lista nova e o nome do operador quando uma linha
 * entrou agora (para avisar a pessoa).
 */
export function sincronizarOperador<T extends LinhaComOperador>(
  lista: readonly T[],
  chave: string,
  recursosPorId: ReadonlyMap<string, RecursoComOperador>,
  criar: (
    campos: Pick<T, 'recurso_id' | 'quantidade' | 'horas_dia'> & { doEquipamento: string }
  ) => T
): { lista: T[]; entrou: string | null } {
  const equip = lista.find((it) => it.key === chave)
  const auto = lista.find((it) => it.doEquipamento === chave)
  const semAuto = auto ? lista.filter((it) => it !== auto) : [...lista]
  if (!equip || equip.grupo !== 'EQUIPAMENTO') return { lista: semAuto, entrou: null }
  const r = recursosPorId.get(equip.recurso_id)
  const op = r?.operador_recurso_id ? recursosPorId.get(r.operador_recurso_id) : undefined
  if (!r || !op) return { lista: semAuto, entrou: null }
  const qtdEquip = equip.quantidade.trim() ? numero(equip.quantidade) : 1
  const quantidade = campo(qtdEquip * Number(r.operador_quantidade ?? 1))
  if (auto && auto.recurso_id === op.id) {
    return {
      lista: lista.map((it) =>
        it === auto ? { ...it, quantidade, horas_dia: equip.horas_dia } : it
      ),
      entrou: null
    }
  }
  // o operador já está na composição (de outro equipamento ou posto à mão): não repete
  if (semAuto.some((it) => it.grupo === 'MO' && it.recurso_id === op.id)) {
    return { lista: semAuto, entrou: null }
  }
  const nova = criar({
    recurso_id: op.id,
    quantidade,
    horas_dia: equip.horas_dia,
    doEquipamento: chave
  })
  return { lista: [...semAuto, nova], entrou: op.nome }
}
