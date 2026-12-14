import { uuidv7 } from '@/lib/uuidv7'

/**
 * O identificador desta instalação do app. A mesma conta de equipe pode estar em mais de um celular: a posição leva
 * a conta e o aparelho. Fica no armazenamento do navegador e não muda ao sair e entrar de novo.
 */
const CHAVE = 'campo.aparelhoId'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let memoria: string | null = null

export function aparelhoId(): string {
  if (memoria) return memoria
  try {
    const guardado = localStorage.getItem(CHAVE)
    if (guardado && UUID.test(guardado)) return (memoria = guardado)
  } catch {
    /* modo privado: vale só para esta abertura do app */
  }
  memoria = uuidv7()
  try {
    localStorage.setItem(CHAVE, memoria)
  } catch {
    /* armazenamento cheio ou modo privado */
  }
  return memoria
}

/** Só para teste. */
export function esquecerAparelho(): void {
  memoria = null
}
