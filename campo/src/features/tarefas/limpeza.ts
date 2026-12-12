import { db } from '@/core/db/dexie'
import { obraComOrganograma } from '@/lib/equipes'
import { hojeLocal } from '@/lib/datas'
import { DIAS_DA_PRODUCAO_ENVIADA, enviadosQuePodemSair, inicioDoDia, producaoQuePodeSair } from './regras'

/**
 * Na obra montada pelo organograma, o que já foi enviado sai do aparelho: os registros do atendimento e as fotos da
 * correção das tarefas que não estão mais por fazer (concluídas, canceladas ou fora da lista). Sai só o que é de antes
 * de hoje (o de hoje ainda conta no "Enviados hoje"), depois que a lista guardada já foi pedida de novo ao servidor.
 * A tarefa que ainda tem algo esperando a internet, ou recusado, fica inteira. Nas outras obras não mexe em nada.
 *
 * Os lançamentos de produção enviados saem por `limparProducaoEnviada`, com prazo maior.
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

/**
 * Na obra montada pelo organograma, o trecho programado que saiu da lista (concluído, ou tirado pelo escritório) leva
 * junto o que o aparelho guardava dele: o "concluir" enviado e as fotos enviadas. Sai só o que é de antes de hoje,
 * depois que a programação guardada já foi conferida de novo com o servidor. O trecho que ainda tem algo esperando a
 * internet fica inteiro. A conclusão recusada de um trecho que não está mais na lista também sai: não há mais onde
 * corrigir. Nas outras obras não mexe em nada.
 */
export async function limparEnviadosDosTrechos(
  obraId: string,
  agora: Date = new Date(),
): Promise<{ registros: number; fotos: number }> {
  const nada = { registros: 0, fotos: 0 }
  const [catalogo, guardada] = await Promise.all([
    db.cat_catalogo.get(obraId),
    db.cat_programacao.get(obraId),
  ])
  if (!obraComOrganograma(catalogo) || !guardada || guardada.semSuporte) return nada

  const naLista = new Set(guardada.semanas.flatMap((s) => s.itens.map((i) => i.id)))
  const hoje = inicioDoDia(agora)
  const registros = await db.out_programacao.where('obraId').equals(obraId).toArray()
  const fotos = await db.out_foto
    .where('obraId')
    .equals(obraId)
    .filter((f) => !!f.programacaoItemId)
    .toArray()
  const naFila = (s: string) => s === 'PENDING' || s === 'SYNCING' || s === 'FAILED'
  const comPendencia = new Set<string>()
  for (const r of registros) if (naFila(r.syncStatus)) comPendencia.add(r.itemId)
  for (const f of fotos) if (f.syncStatus !== 'SYNCED') comPendencia.add(f.programacaoItemId!)
  const encerrado = (itemId: string) => !naLista.has(itemId) && !comPendencia.has(itemId)

  const registrosQueSaem = [
    ...enviadosQuePodemSair(
      registros.filter((r) => encerrado(r.itemId)),
      hoje,
      guardada.fetchedAt,
    ),
    ...registros.filter(
      (r) => r.syncStatus === 'REJEITADA' && encerrado(r.itemId) && r.capturedAt < hoje,
    ),
  ]
  const fotosQueSaem = enviadosQuePodemSair(
    fotos.filter((f) => encerrado(f.programacaoItemId!)),
    hoje,
    guardada.fetchedAt,
  )
  if (!registrosQueSaem.length && !fotosQueSaem.length) return nada
  await db.transaction('rw', db.out_programacao, db.out_foto, async () => {
    await db.out_programacao.bulkDelete(registrosQueSaem.map((r) => r.id))
    await db.out_foto.bulkDelete(fotosQueSaem.map((f) => f.id))
  })
  return { registros: registrosQueSaem.length, fotos: fotosQueSaem.length }
}

/**
 * Na obra montada pelo organograma, o lançamento de produção enviado não fica em lista nenhuma do app, e sai do
 * aparelho depois de 14 dias (até lá, a programação da semana e o aviso de lançamento repetido leem dele). Sai junto a
 * foto dele que também já subiu. Não sai o lançamento que ainda segura alguma coisa: uma foto por enviar, ou a ligação
 * com um item de demanda que ainda não chegou ao servidor. Nas outras obras não mexe em nada.
 */
export async function limparProducaoEnviada(
  obraId: string,
  agora: Date = new Date(),
): Promise<{ producoes: number; fotos: number }> {
  const nada = { producoes: 0, fotos: 0 }
  const catalogo = await db.cat_catalogo.get(obraId)
  if (!obraComOrganograma(catalogo)) return nada

  const limite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - DIAS_DA_PRODUCAO_ENVIADA)
  const enviados = await db.out_producao
    .where('obraId')
    .equals(obraId)
    .filter((p) => p.syncStatus === 'SYNCED')
    .toArray()
  if (!enviados.length) return nada
  const [fotos, registros] = await Promise.all([
    db.out_foto
      .where('obraId')
      .equals(obraId)
      .filter((f) => !!f.producaoId)
      .toArray(),
    db.out_demanda
      .where('obraId')
      .equals(obraId)
      .filter((r) => !!r.producaoAppUuid && r.syncStatus !== 'SYNCED')
      .toArray(),
  ])
  const seguros = new Set<string>()
  for (const f of fotos) if (f.syncStatus !== 'SYNCED') seguros.add(f.producaoId!)
  for (const r of registros) seguros.add(r.producaoAppUuid!)

  const saem = producaoQuePodeSair(enviados, hojeLocal(limite), limite.toISOString(), seguros)
  if (!saem.length) return nada
  const ids = new Set(saem.map((p) => p.id))
  const fotosQueSaem = fotos.filter((f) => ids.has(f.producaoId!) && !f.demandaItemId).map((f) => f.id)
  await db.transaction('rw', db.out_producao, db.out_foto, async () => {
    await db.out_producao.bulkDelete([...ids])
    await db.out_foto.bulkDelete(fotosQueSaem)
  })
  return { producoes: ids.size, fotos: fotosQueSaem.length }
}
