import type { CatalogoDto, EquipamentoDto, EquipeDto, FrenteDto } from '@/types/dtos'

/**
 * Equipes que aparecem depois de escolher o encarregado: as dele. Sem encarregado, ou com um encarregado que ainda
 * não tem equipe vinculada, ficam as equipes sem encarregado.
 */
export function equipesDoEncarregado(
  equipes: EquipeDto[],
  encarregadoId: string | null,
): EquipeDto[] {
  const dele = encarregadoId ? equipes.filter((e) => e.encarregado_id === encarregadoId) : []
  return dele.length ? dele : equipes.filter((e) => !e.encarregado_id)
}

/**
 * O que serve ao lançamento de PRODUÇÃO. Em obra cuja produção mora em outro sistema (o SIGA), só o que tem
 * correspondente lá: o resto seria recusado ao enviar. As fichas de viagens usam a lista inteira.
 */
export function paraProducao<T extends { externa?: boolean }>(
  catalogo: CatalogoDto | null | undefined,
  itens: T[],
): T[] {
  return catalogo?.obra?.producao_externa ? itens.filter((i) => i.externa) : itens
}

/** A produção desta obra é lançada no outro sistema, não no app? */
export function producaoLancadaFora(catalogo: CatalogoDto | null | undefined): boolean {
  return !!catalogo?.obra?.producao_externa && catalogo.obra.gravacao_externa === 'desligada'
}

/** O encarregado tem equipes vinculadas a ele? */
export function temEquipesVinculadas(equipes: EquipeDto[], encarregadoId: string | null): boolean {
  return !!encarregadoId && equipes.some((e) => e.encarregado_id === encarregadoId)
}

/**
 * A obra pede o encarregado no lançamento? (Opção de Equipes e encarregados, no web.) Sem catálogo, ou com um catálogo
 * baixado antes de a opção existir, pede — é o comportamento de sempre.
 */
export function apontaEncarregado(catalogo: CatalogoDto | null | undefined): boolean {
  return catalogo?.obra?.aponta_encarregado !== false
}

/**
 * O encarregado da equipe. Na obra que não aponta o encarregado ele entra no lançamento junto com a equipe escolhida
 * (o banco faz o mesmo ao gravar), para a tela, a foto e o filtro continuarem sabendo quem responde.
 */
export function encarregadoDaEquipe(
  catalogo: CatalogoDto | null | undefined,
  equipeId: string | null,
): { id: string; nome: string } | null {
  const equipe = equipeId ? catalogo?.equipes.find((e) => e.id === equipeId) : null
  const enc = equipe?.encarregado_id
    ? catalogo?.encarregados.find((e) => e.id === equipe.encarregado_id)
    : null
  return enc ? { id: enc.id, nome: enc.nome } : null
}

/**
 * A obra é montada pelo organograma (a conserva: encarregado ▸ equipes ▸ fiscais)? Então o lançamento pede só a
 * equipe: o tipo (a frente), o encarregado e o contrato vêm dela.
 */
export function obraComOrganograma(catalogo: CatalogoDto | null | undefined): boolean {
  if (!catalogo) return false
  const comFrentes = catalogo.obra?.modalidade === 'conserva' || (catalogo.frentes?.length ?? 0) > 0
  return (
    comFrentes &&
    (catalogo.obra?.organograma === true || (catalogo.equipes ?? []).some((e) => !!e.frente_id))
  )
}

/** O tipo da equipe (a frente de serviço), quando ele está ativo no app. */
export function tipoDaEquipe(
  catalogo: CatalogoDto | null | undefined,
  equipeId: string | null,
): FrenteDto | null {
  const equipe = equipeId ? catalogo?.equipes.find((e) => e.id === equipeId) : null
  return equipe?.frente_id
    ? ((catalogo?.frentes ?? []).find((f) => f.id === equipe.frente_id) ?? null)
    : null
}

/**
 * Os equipamentos da equipe (o tipo que lança por equipamento oferece só os dela). Na equipe que é grupo de outras
 * (equipes em grupo), também os das equipes dele: a conta do grupo lança com o trator de qualquer uma.
 */
export function equipamentosDaEquipe(
  catalogo: CatalogoDto | null | undefined,
  equipeId: string | null,
): EquipamentoDto[] {
  return equipeId
    ? (catalogo?.equipamentos ?? []).filter(
        (e) => e.equipe_id === equipeId || (!!e.grupo_id && e.grupo_id === equipeId),
      )
    : []
}

/**
 * A equipe deste aparelho que faz a tarefa da equipe `equipeId`: ela mesma, quando está no catálogo; quando a tarefa é
 * de um grupo (equipes em grupo), a equipe do aparelho que faz parte dele — o trator do grupo atende o trecho do grupo
 * e lança pela equipe dele. Sem nenhuma das duas, devolve a do item.
 */
export function equipeQueLanca(
  catalogo: Pick<CatalogoDto, 'equipes'> | null | undefined,
  equipeId: string | null,
): string | null {
  if (!equipeId) return null
  const equipes = catalogo?.equipes ?? []
  if (equipes.some((e) => e.id === equipeId)) return equipeId
  return equipes.find((e) => e.grupo_id === equipeId)?.id ?? equipeId
}

/**
 * A equipe que o lançamento ganha ao escolher o equipamento: a dele, quando ela está entre as do aparelho; senão o
 * grupo dela (a conta do grupo escolhe o trator de uma equipe do grupo e lança pelo grupo).
 */
export function equipePeloEquipamento<T extends { id: string }>(
  equipes: T[],
  e: Pick<EquipamentoDto, 'equipe_id' | 'grupo_id'>,
): T | null {
  return (
    (e.equipe_id ? equipes.find((q) => q.id === e.equipe_id) : null) ??
    (e.grupo_id ? equipes.find((q) => q.id === e.grupo_id) : null) ??
    null
  )
}

/** "Roçada mecanizada · Contrato 10 · Diego" para a equipe no organograma. */
export function resumoDaEquipe(
  catalogo: CatalogoDto | null | undefined,
  equipeId: string | null,
): string {
  const equipe = equipeId ? catalogo?.equipes.find((e) => e.id === equipeId) : null
  if (!equipe) return ''
  return [
    tipoDaEquipe(catalogo, equipe.id)?.nome ?? null,
    equipe.contrato ? `Contrato ${equipe.contrato.numero}` : null,
    encarregadoDaEquipe(catalogo, equipe.id)?.nome ?? null,
  ]
    .filter(Boolean)
    .join(' · ')
}
