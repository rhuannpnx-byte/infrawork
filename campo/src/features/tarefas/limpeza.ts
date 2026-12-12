import { db } from '@/core/db/dexie'
import { obraComOrganograma } from '@/lib/equipes'
import { enviadosQuePodemSair, inicioDoDia } from './regras'

/**
 * Na obra montada pelo organograma, o que já foi enviado sai do aparelho: os registros do atendimento e as fotos da
 * correção das tarefas que não estão mais por fazer (concluídas, canceladas ou fora da lista). Sai só o que é de antes
 * de hoje (o de hoje ainda conta no "Enviados hoje"), depois que a lista guardada já foi pedida de novo ao servidor.
 * A tarefa que ainda tem algo esperando a internet, ou recusado, fica inteira. Nas outras obras não mexe em nada.
 *
 * Os lançamentos de produção enviados ficam: a programação e a produção do período ainda leem deles.
 */
export async function limparEnviadosDasTarefas(
  obraId: string,
  agora: Date = new Date(),
): Promise<{ registros: number; fotos: number }> {
  const nada = { registros: 0, fotos: 0 }
  const [catalogo, lista] = await Promise.all([db.cat_catalogo.get(obraId), db.cat_demandas.get(obraId)])
  if (!obraComOrganograma(catalogo) || !lista || lista.semSuporte || !lista.pedidoEm) return nada

  const porFazer = new Set(
    lista.itens.filter((i) => i.situacao === 'aberto' || i.situacao === 'em_atendimento').map((i) => i.id),
  )
  const hoje = inicioDoDia(agora)
  const registros = await db.out_demanda.where('obraId').equals(obraId).toArray()
  const fotos = await db.out_foto
    .where('obraId')
    .equals(obraId)
    .filter((f) => !!f.demandaItemId)
    .toArray()
  // a tarefa com algo ainda por enviar (ou recusado) não perde nada: a tela dela precisa do que está no aparelho
  const comPendencia = new Set<string>()
  for (const r of registros) if (r.syncStatus !== 'SYNCED') comPendencia.add(r.itemId)
  for (const f of fotos) if (f.syncStatus !== 'SYNCED') comPendencia.add(f.demandaItemId!)
  const encerrada = (itemId: string) => !porFazer.has(itemId) && !comPendencia.has(itemId)

  const registrosQueSaem = enviadosQuePodemSair(
    registros.filter((r) => encerrada(r.itemId)),
    hoje,
    lista.pedidoEm,
  )
  const fotosQueSaem = enviadosQuePodemSair(
    fotos.filter((f) => encerrada(f.demandaItemId!)),
    hoje,
    lista.pedidoEm,
  )
  if (!registrosQueSaem.length && !fotosQueSaem.length) return nada
  await db.transaction('rw', db.out_demanda, db.out_foto, async () => {
    await db.out_demanda.bulkDelete(registrosQueSaem.map((r) => r.id))
    await db.out_foto.bulkDelete(fotosQueSaem.map((f) => f.id))
  })
  return { registros: registrosQueSaem.length, fotos: fotosQueSaem.length }
}
