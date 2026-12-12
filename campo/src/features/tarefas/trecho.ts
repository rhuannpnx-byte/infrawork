import { db } from '@/core/db/dexie'
import { sessionStore } from '@/core/auth/SessionStore'
import type { OutProducao, OutProgramacao } from '@/core/db/entities'
import { triggerForegroundSync } from '@/core/sync/foregroundSync'
import { kmTexto, periodoDaSemana } from '@/features/programacao/regras'
import { uuidv7 } from '@/lib/uuidv7'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'
import { textoDoAvanco } from './linhas'
import { avancoDoTrecho, linhasDaProducao, type AvancoDoTrecho } from './regras'

/**
 * A tarefa de um trecho programado (obra montada pelo organograma): os textos do trecho, o "concluir" gravado no
 * aparelho e as fotos para compartilhar.
 */

/** O que é o trecho: o serviço; no trecho antigo, sem serviço, o tipo da equipe. */
export const servicoDoTrecho = (item: Pick<ItemProgramadoDto, 'servico' | 'frente_nome'>): string =>
  item.servico?.nome ?? item.frente_nome

/** "BR-060 · km 393,6 → 385" */
export const lugarDoTrecho = (
  item: Pick<ItemProgramadoDto, 'trecho_nome' | 'km_inicial' | 'km_final' | 'trecho_unidade'>,
): string => [item.trecho_nome, kmTexto(item)].filter(Boolean).join(' · ')

/** "Roçada manual · BR-060 · km 393,6 → 385": o nome do trecho nas telas que não mostram o resto. */
export const rotuloDoTrecho = (item: ItemProgramadoDto): string =>
  [servicoDoTrecho(item), lugarDoTrecho(item)].filter(Boolean).join(' · ')

/**
 * O avanço do trecho com o que está na fila do aparelho: só os lançamentos do serviço do trecho contam (a regra do
 * servidor), e o que o servidor já devolveu conta uma vez.
 */
export function avancoDoTrechoNoAparelho(
  item: Pick<
    ItemProgramadoDto,
    'servico' | 'quantidade_prevista' | 'quantidade_executada' | 'producoes'
  >,
  fila: readonly OutProducao[],
): AvancoDoTrecho {
  const doServico = fila.filter(
    (p) => !p.excluir && (!item.servico || p.servicoId === item.servico.id),
  )
  return avancoDoTrecho(item, linhasDaProducao(item.producoes ?? [], doServico))
}

const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

/** O texto que acompanha as fotos ao compartilhar o trecho concluído. */
export function textoDoTrechoConcluido(
  item: ItemProgramadoDto,
  semana: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>,
  avanco: AvancoDoTrecho,
  concluidoEm: string,
): string {
  return [
    `Programação ${periodoDaSemana(semana)}`,
    servicoDoTrecho(item),
    [lugarDoTrecho(item), item.lados_texto].filter(Boolean).join(' · '),
    avanco.executado > 0 ? `executado: ${textoDoAvanco(avanco)}` : null,
    `concluído em ${dataHora(concluidoEm)}`,
  ]
    .filter((x): x is string => !!x)
    .join('\n')
}

/**
 * "Concluir" no trecho programado: um toque, sem observação. Grava no aparelho e pede o envio (vai depois dos
 * lançamentos e das fotos do trecho). Concluir de novo o mesmo trecho devolve o que já está gravado; a conclusão que o
 * servidor recusou é trocada por uma nova.
 */
export async function concluirTrecho(
  obraId: string,
  itemId: string,
  rotulo: string,
  texto: string | null,
): Promise<OutProgramacao> {
  const user = sessionStore.current()
  if (!user) throw new Error('Sem sessão de usuário')
  const agora = new Date().toISOString()
  const registro = await db.transaction('rw', db.out_programacao, async () => {
    const doTrecho = await db.out_programacao.where('itemId').equals(itemId).toArray()
    const valido = doTrecho.find((r) => r.syncStatus !== 'REJEITADA')
    if (valido) return valido
    await db.out_programacao.bulkDelete(doTrecho.map((r) => r.id))
    const novo: OutProgramacao = {
      id: uuidv7(),
      obraId,
      itemId,
      concluidoEm: agora,
      rotulo,
      texto,
      capturedAt: agora,
      cadastradorNome: user.userNome,
      syncStatus: 'PENDING',
    }
    await db.out_programacao.add(novo)
    return novo
  })
  void triggerForegroundSync('post-save-trecho', { ignoreCooldown: true })
  return registro
}

/** As fotos do trecho que ainda estão neste aparelho, como arquivos para compartilhar. */
export async function arquivosDoTrecho(itemId: string, nome: string): Promise<File[]> {
  const fotos = await db.out_foto.where('programacaoItemId').equals(itemId).sortBy('capturedAt')
  const blobs = fotos.flatMap((f) => {
    const blob = f.fileData
      ? new Blob([f.fileData], { type: f.mime || 'image/jpeg' })
      : (f.fileBlob ?? null)
    return blob ? [blob] : []
  })
  const base = nome.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '') || 'trecho'
  return blobs.map(
    (b, i) =>
      new File([b], `${base}${blobs.length > 1 ? `-${i + 1}` : ''}.jpg`, {
        type: b.type || 'image/jpeg',
      }),
  )
}
