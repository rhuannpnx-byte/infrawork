/**
 * Equipes da obra nos formulários de demanda e de programação.
 *
 * Na obra com organograma (alguma equipe tem tipo), a equipe já diz o tipo: o formulário pede só a equipe e mostra
 * "Nome · Tipo"; o tipo do item (frente) sai dela no banco. Sem organograma, equipe e frente continuam separadas.
 */

export interface EquipeDaObra {
  id: string
  nome: string
  frente_id?: string | null
}

export interface OpcaoEquipe {
  id: string
  rotulo: string
}

export function obraTemOrganograma(equipes: readonly EquipeDaObra[]): boolean {
  return equipes.some((e) => !!e.frente_id)
}

export function opcoesDeEquipe(
  equipes: readonly EquipeDaObra[],
  frentes: readonly { id: string; nome: string }[]
): OpcaoEquipe[] {
  if (!obraTemOrganograma(equipes)) return equipes.map((e) => ({ id: e.id, rotulo: e.nome }))
  const nomeTipo = new Map(frentes.map((f) => [f.id, f.nome]))
  return equipes.map((e) => {
    const tipo = e.frente_id ? nomeTipo.get(e.frente_id) : null
    const jaDiz =
      tipo && e.nome.toLocaleLowerCase('pt-BR').startsWith(tipo.toLocaleLowerCase('pt-BR'))
    return { id: e.id, rotulo: tipo && !jaDiz ? `${e.nome} · ${tipo}` : e.nome }
  })
}
