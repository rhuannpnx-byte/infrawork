/**
 * Regras da tarefa do app na obra montada pelo organograma: cada item de demanda (e cada trecho programado) se
 * resolve em três passos — produção, fotos, concluir. Aqui fica o que não depende de tela.
 */

export interface FeitoNaTarefa {
  /** lançamentos de produção ligados à tarefa (os do servidor e os do aparelho) */
  producoes: number
  /** fotos da tarefa (as do servidor e as do aparelho) */
  fotos: number
  /** a produção desta obra é lançada pelo app? (na obra lançada em outro sistema a tarefa não pede a produção) */
  lancaProducao: boolean
}

/**
 * O que falta para concluir a tarefa: pelo menos uma produção lançada e uma foto. Devolve o texto que acompanha o
 * botão desabilitado, ou null quando já pode concluir.
 */
export function oQueFaltaParaConcluir(f: FeitoNaTarefa): string | null {
  const faltaProducao = f.lancaProducao && f.producoes === 0
  const faltaFoto = f.fotos === 0
  if (faltaProducao && faltaFoto) return 'Falta lançar a produção e tirar a foto'
  if (faltaProducao) return 'Falta lançar a produção'
  if (faltaFoto) return 'Falta tirar a foto'
  return null
}

/** Como o que foi gravado está em relação ao servidor, para a tela "Concluído". */
export type EnvioDaTarefa = 'enviado' | 'enviando' | 'guardado'

export function envioDaTarefa(aguardando: number, online: boolean): EnvioDaTarefa {
  if (aguardando === 0) return 'enviado'
  return online ? 'enviando' : 'guardado'
}

export const TEXTO_DO_ENVIO: Record<EnvioDaTarefa, string> = {
  enviado: 'Enviado.',
  enviando: 'Enviando agora.',
  guardado: 'Guardado no aparelho. Vai sozinho quando tiver internet.',
}
