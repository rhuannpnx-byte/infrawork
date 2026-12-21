import type { CatCatalogo, CatObra } from '@/core/db/entities'
import {
  useProducaoStore,
  type ApontamentoDraft,
  type ProducaoSessionState,
  type ProgramacaoDaSessao,
} from '@/features/producao/producaoStore'
import type { SugestaoDoLancamento } from '@/features/producao/ServicoFormSheet'
import {
  apontaEncarregado,
  encarregadoDaEquipe,
  equipeQueLanca,
  paraProducao,
  producaoLancadaFora,
} from '@/lib/equipes'
import { rotuloLocal, textoDaPosicao } from '@/lib/estaca'
import {
  equipamentosDaObra,
  nomeDoLado,
  obraComFrentes,
  rotuloDoEquipamento,
} from '@/lib/frentes'
import type { LadoChave, LocalDto } from '@/types/dtos'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'
import {
  nomeDoExecutor,
  ondeFica,
  pontoDePartida,
  segundaDaSemana,
  type LancamentoDoAparelho,
} from './regras'

/**
 * "Lançar aqui" num item da programação semanal: abre a sessão de produção com a frente e o executor do item (o
 * equipamento, com a equipe e o encarregado dele; ou a equipe, com o encarregado), marca a sessão como do item e o
 * formulário do serviço vem com o local, o lado (o primeiro do item; trocar o lado no formulário troca o km) e o km
 * onde a execução parou (`sugestaoDaProgramacao`). Ao finalizar, a tela volta para a semana.
 */

/** Por que o item não pode ser lançado agora (null = pode). */
export function motivoSemLancar(
  item: ItemProgramadoDto,
  semana: Pick<SemanaProgramadaDto, 'inicio'>,
  catalogo: CatCatalogo | null | undefined,
  hoje: string,
): string | null {
  if (!catalogo) return 'Os dados da obra ainda não foram baixados'
  if (producaoLancadaFora(catalogo)) return 'A produção desta obra é lançada no SIGA'
  if (semana.inicio > segundaDaSemana(hoje)) return 'A semana ainda não começou'
  if (semana.inicio < segundaDaSemana(hoje)) return 'A semana já terminou'
  if (obraComFrentes(catalogo) && !(catalogo.frentes ?? []).some((f) => f.id === item.frente_id))
    return `A frente ${item.frente_nome} não está ativa no app`
  return null
}

/** "Roçada mecanizada · TP 03" */
export const rotuloDoItemProgramado = (item: ItemProgramadoDto): string =>
  `${item.frente_nome} · ${nomeDoExecutor(item)}`

export function abrirSessaoDaProgramacao(
  obra: Pick<CatObra, 'id' | 'codigo'>,
  semana: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>,
  item: ItemProgramadoDto,
  catalogo: CatCatalogo | null | undefined,
): void {
  const store = useProducaoStore.getState()
  store.reset()
  store.setObra(obra.id, obra.codigo)
  const frente = obraComFrentes(catalogo)
    ? (catalogo?.frentes ?? []).find((f) => f.id === item.frente_id)
    : null
  if (frente) store.setFrente(frente.id, frente.nome)
  const equipes = paraProducao(catalogo, catalogo?.equipes ?? [])
  const aponta = apontaEncarregado(catalogo)
  /** a equipe e o encarregado dela (na obra que aponta o encarregado, só quando a equipe tem um) */
  const comEquipe = (equipeId: string | null) => {
    const equipe = equipeId ? equipes.find((q) => q.id === equipeId) : null
    store.setEquipe(equipe?.id ?? null, equipe?.nome ?? null)
    const enc = equipe ? encarregadoDaEquipe(catalogo, equipe.id) : null
    if (enc || !aponta) store.setEncarregado(enc?.id ?? null, enc?.nome ?? null)
  }
  if (frente?.executor === 'equipamento') {
    // a frente por equipamento: o equipamento do item, e a equipe vem dele (como no setup)
    const eq = item.equipamento_id
      ? equipamentosDaObra(catalogo).find((e) => e.id === item.equipamento_id)
      : null
    if (eq) {
      store.setEquipamento(eq.id, rotuloDoEquipamento(eq))
      comEquipe(eq.equipe_id)
    }
  } else {
    // no trecho de um grupo, a equipe deste aparelho que faz parte dele
    const equipeId = equipeQueLanca(catalogo, item.equipe_id)
    if (equipeId && equipes.some((q) => q.id === equipeId)) comEquipe(equipeId)
  }
  store.setProgramacao({
    itemId: item.id,
    obraId: obra.id,
    semanaInicio: semana.inicio,
    semanaFim: semana.fim,
    rotulo: rotuloDoItemProgramado(item),
    resumo: ondeFica(item),
    item,
    lado: item.lados[0]?.lado ?? null,
  })
}

/** Os lançamentos da sessão em construção como a programação os lê (o dia, a frente e o executor são os da sessão). */
export function lancamentosDaSessao(
  s: Pick<ProducaoSessionState, 'dt' | 'frenteId' | 'equipamentoId' | 'equipeId'>,
  itens: ApontamentoDraft[],
): LancamentoDoAparelho[] {
  return itens.map((i) => ({
    id: i.id,
    dt: s.dt,
    frenteId: s.frenteId,
    equipamentoId: s.equipamentoId,
    equipeId: s.equipeId,
    localId: i.localId,
    lado: i.lado ?? null,
    posicaoInicioM: i.posicaoInicioM,
    posicaoFimM: i.posicaoFimM,
    syncStatus: i.syncStatus ?? 'PENDING',
  }))
}

/** Junta os lançamentos da fila com os da sessão (o da sessão vale: pode ter sido editado agora). */
export function juntarLancamentos(
  daFila: LancamentoDoAparelho[],
  daSessao: LancamentoDoAparelho[],
): LancamentoDoAparelho[] {
  const ids = new Set(daSessao.map((l) => l.id))
  return [...daFila.filter((l) => !ids.has(l.id)), ...daSessao]
}

/**
 * O que o lançamento novo da sessão traz preenchido: o local do item, o lado escolhido (o primeiro do item que o
 * local tem) e o km onde a execução parou nesse lado; com mais de um lado, o km de cada um (trocar o lado no
 * formulário troca o km). O km final fica em branco: é até onde o apontador chegou hoje.
 */
export function sugestaoDaProgramacao(
  p: Pick<ProgramacaoDaSessao, 'lado' | 'semanaInicio' | 'semanaFim'>,
  item: ItemProgramadoDto,
  locais: LocalDto[],
  lancamentos: LancamentoDoAparelho[],
): SugestaoDoLancamento | null {
  const local = locais.find((l) => l.id === item.trecho_id)
  if (!local) return null
  const semana = { inicio: p.semanaInicio, fim: p.semanaFim }
  const lados = item.lados.map((x) => x.lado).filter((x) => !!local.lado_rotulos?.[x])
  const lado: LadoChave | null = p.lado && lados.includes(p.lado) ? p.lado : (lados[0] ?? null)
  const kmDe = (ld: LadoChave | null): string => {
    if (local.tipo !== 'eixo') return ''
    const m = pontoDePartida(item, semana, lancamentos, ld)
    return m == null ? '' : (textoDaPosicao(local, m) ?? '')
  }
  return {
    localId: local.id,
    localNome: rotuloLocal(local),
    estacaInicial: kmDe(lado),
    estacaFinal: '',
    lado,
    ladoNome: lado ? nomeDoLado(local, lado) : null,
    kmPorLado:
      lados.length > 1 ? Object.fromEntries(lados.map((l) => [l, kmDe(l)])) : undefined,
  }
}
