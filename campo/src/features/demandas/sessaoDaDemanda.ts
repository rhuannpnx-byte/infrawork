import type { CatCatalogo, CatObra } from '@/core/db/entities'
import type { DemandaDaSessao } from '@/features/producao/producaoStore'
import { useProducaoStore } from '@/features/producao/producaoStore'
import type { SugestaoDoLancamento } from '@/features/producao/ServicoFormSheet'
import {
  apontaEncarregado,
  encarregadoDaEquipe,
  equipamentosDaEquipe,
  equipeQueLanca,
  obraComOrganograma,
  paraProducao,
  tipoDaEquipe,
} from '@/lib/equipes'
import { rotuloLocal, textoDaPosicao } from '@/lib/estaca'
import { nomeDoLado, obraComFrentes, rotuloDoEquipamento } from '@/lib/frentes'
import type { LocalDto } from '@/types/dtos'
import type { DemandaItemDto } from '@/types/demandas'
import { oQueFazer, rotuloDoItem } from './regras'

/**
 * "Lançar a produção" de um item de demanda: abre a sessão de produção já com o que o item diz (a frente e a equipe,
 * quando o item tem e o catálogo conhece) e marca a sessão como da demanda. O formulário do serviço vem com o local,
 * o km e o lado do item (`sugestaoDaDemanda`), e os lançamentos feitos nela são ligados ao item ao finalizar
 * (`ligarProducoesAoItem`).
 *
 * O item que pede um serviço já abre o formulário dele (a tela da sessão faz isso uma vez).
 *
 * Obra montada pelo organograma: a equipe do item manda. O tipo dela é a frente (quando o item não diz outra), o
 * encarregado vem dela e, no tipo que lança por equipamento, o equipamento da equipe entra sozinho quando ela tem um.
 */
export function abrirSessaoDaDemanda(
  obra: Pick<CatObra, 'id' | 'codigo'>,
  item: DemandaItemDto,
  catalogo: CatCatalogo | null | undefined,
): void {
  const store = useProducaoStore.getState()
  store.reset()
  store.setObra(obra.id, obra.codigo)
  const demanda: DemandaDaSessao = {
    itemId: item.id,
    obraId: obra.id,
    rotulo: rotuloDoItem(item),
    resumo: oQueFazer(item),
    trechoId: item.trecho_id,
    posicaoInicioM: item.posicao_inicio_m,
    posicaoFimM: item.posicao_fim_m,
    lado: item.lado,
    servicoId: item.item_orcamentario_id ?? null,
    producaoIds: [],
  }
  // no item de um grupo, a equipe deste aparelho que faz parte dele
  const equipeDoItem = equipeQueLanca(catalogo, item.equipe_id)
  if (obraComOrganograma(catalogo) && equipeDoItem) {
    const equipe = paraProducao(catalogo, catalogo?.equipes ?? []).find(
      (e) => e.id === equipeDoItem,
    )
    if (equipe) {
      const frente =
        (item.frente_id ? (catalogo?.frentes ?? []).find((f) => f.id === item.frente_id) : null) ??
        tipoDaEquipe(catalogo, equipe.id)
      if (frente) store.setFrente(frente.id, frente.nome)
      store.setEquipe(equipe.id, equipe.nome)
      const enc = encarregadoDaEquipe(catalogo, equipe.id)
      store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
      const daEquipe = equipamentosDaEquipe(catalogo, equipe.id)
      if (frente?.executor === 'equipamento' && daEquipe.length === 1)
        store.setEquipamento(daEquipe[0]!.id, rotuloDoEquipamento(daEquipe[0]!))
      store.setDemanda(demanda)
      return
    }
  }
  const frente =
    obraComFrentes(catalogo) && item.frente_id
      ? (catalogo?.frentes ?? []).find((f) => f.id === item.frente_id)
      : null
  if (frente) store.setFrente(frente.id, frente.nome)
  const equipe = equipeDoItem
    ? paraProducao(catalogo, catalogo?.equipes ?? []).find((e) => e.id === equipeDoItem)
    : null
  // a frente por equipamento escolhe o equipamento (e a equipe vem dele): a equipe do item só vale na por equipe
  if (equipe && frente?.executor !== 'equipamento') {
    store.setEquipe(equipe.id, equipe.nome)
    const enc = encarregadoDaEquipe(catalogo, equipe.id)
    if (enc || !apontaEncarregado(catalogo))
      store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
  }
  store.setDemanda(demanda)
}

/** O local, o km (o texto que o campo aceita) e o lado do item, para o lançamento novo da sessão da demanda. */
export function sugestaoDaDemanda(
  d: Pick<DemandaDaSessao, 'trechoId' | 'posicaoInicioM' | 'posicaoFimM' | 'lado'> | null,
  locais: LocalDto[],
): SugestaoDoLancamento | null {
  if (!d?.trechoId) return null
  const local = locais.find((l) => l.id === d.trechoId)
  if (!local) return null
  const noEixo = local.tipo === 'eixo'
  const ini = noEixo && d.posicaoInicioM != null ? textoDaPosicao(local, d.posicaoInicioM) : null
  const fim = noEixo && d.posicaoFimM != null ? textoDaPosicao(local, d.posicaoFimM) : null
  const temLado = !!d.lado && !!local.lado_rotulos?.[d.lado]
  return {
    localId: local.id,
    localNome: rotuloLocal(local),
    estacaInicial: ini ?? '',
    estacaFinal: fim ?? '',
    lado: temLado ? d.lado : null,
    ladoNome: temLado && d.lado ? nomeDoLado(local, d.lado) : null,
  }
}
