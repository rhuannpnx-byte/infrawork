import { toast } from 'sonner'

/** Aviso de rotina ("salvo", "criado"): some rápido para não cobrir a tela. */
export const AVISO_MS = 2500
/** Erro e alerta: precisa dar tempo de ler; tem botão de fechar. */
export const AVISO_ERRO_MS = 6000

let ajustado = false

/**
 * Os avisos de sucesso usam o tempo padrão do `<Toaster>` (`AVISO_MS`). Erro e alerta ficam mais tempo, sem cada
 * chamada precisar dizer: quem passar `duration` continua mandando.
 */
export function ajustarTemposDosAvisos(): void {
  if (ajustado) return
  ajustado = true
  const erro = toast.error
  const alerta = toast.warning
  toast.error = (mensagem, dados) => erro(mensagem, { duration: AVISO_ERRO_MS, ...dados })
  toast.warning = (mensagem, dados) => alerta(mensagem, { duration: AVISO_ERRO_MS, ...dados })
}

/** O aviso de "falta preencher" ao tentar salvar: some rápido (o erro continua embaixo de cada campo). */
export const AVISO_FALTA_MS = 3000

/** O texto do aviso de falta: o primeiro erro e quantos campos mais faltam. */
export function textoDaFalta(mensagens: readonly string[]): string {
  const unicas = [...new Set(mensagens.map((m) => m.trim()).filter(Boolean))]
  if (unicas.length === 0) return 'Preencha os campos marcados.'
  const primeira = /[.!?]$/.test(unicas[0]) ? unicas[0] : `${unicas[0]}.`
  const resto = unicas.length - 1
  if (resto === 0) return primeira
  return `${primeira} Falta${resto === 1 ? '' : 'm'} mais ${resto} ${resto === 1 ? 'campo' : 'campos'}.`
}

/**
 * Avisa, no canto dos avisos (o mesmo lado do botão de salvar), o que falta preencher. Tocar em salvar de novo troca
 * o aviso em vez de empilhar.
 */
export function avisarFalta(mensagens: readonly string[]): void {
  toast.warning(textoDaFalta(mensagens), { id: 'falta-preencher', duration: AVISO_FALTA_MS })
}
