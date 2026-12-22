import { normalizar } from '@/lib/texto/busca'
import type { Recurso, RecursoClasse } from '@/types/orcamento'

/**
 * Classe gerencial do recurso (0133): a linha do custo direto no mês a mês da Lucratividade.
 *   - própria: a classe escolhida para o recurso;
 *   - pelo grupo: sem classe escolhida, a classe padrão do grupo (Mão de obra, Locação…, Combustível…);
 *   - sem classe: material ou administrativo sem classe escolhida, à vista para ser classificado.
 */
export type ClasseDoRecurso =
  | { tipo: 'propria'; classe: RecursoClasse }
  | { tipo: 'grupo'; classe: RecursoClasse }
  | { tipo: 'sem' }

export function classeDoRecurso(
  r: Pick<Recurso, 'grupo' | 'classe_id'>,
  classes: RecursoClasse[]
): ClasseDoRecurso {
  if (r.classe_id) {
    const c = classes.find((x) => x.id === r.classe_id)
    if (c) return { tipo: 'propria', classe: c }
  }
  const padrao = classes.find((x) => x.grupo_padrao === r.grupo)
  return padrao ? { tipo: 'grupo', classe: padrao } : { tipo: 'sem' }
}

/** Texto da classe na lista e na planilha exportada. */
export function rotuloClasse(c: ClasseDoRecurso): string {
  if (c.tipo === 'sem') return 'Sem classe'
  return c.tipo === 'grupo' ? `${c.classe.nome} (pelo grupo)` : c.classe.nome
}

/** Valor do filtro "sem classe" (as demais opções são os ids das classes). */
export const FILTRO_SEM_CLASSE = 'sem'

/** O recurso entra no filtro? Sem nada marcado, todos entram. A classe pelo grupo conta como a classe. */
export function casaFiltroClasse(c: ClasseDoRecurso, marcados: string[]): boolean {
  if (marcados.length === 0) return true
  return c.tipo === 'sem' ? marcados.includes(FILTRO_SEM_CLASSE) : marcados.includes(c.classe.id)
}

/**
 * Sugestão de classe pela descrição do recurso, para os materiais e administrativos sem classe. A ordem importa: a
 * regra mais específica vem antes (usinagem de CBUQ é serviço de usinagem, não betuminoso; tubo de concreto é rede
 * GAP, não concreto). Só sugere classe que está ativa na lista da empresa (casando o nome sem acento e maiúscula).
 */
const REGRAS: Array<{ classe: string; casa: RegExp }> = [
  { classe: 'Serviços de usinagem', casa: /\businagem\b/ },
  { classe: 'Serviços de fresagem', casa: /\bfresagem\b/ },
  { classe: 'Transporte de material de jazida', casa: /\btransporte\b.*\bjazida\b/ },
  {
    classe: 'Transporte de agregados',
    casa: /\btransporte\b.*\b(brita|areia|agregados?|pedra|bgs|rachao)\b/
  },
  { classe: 'Serviços de sinalização', casa: /\b(sinalizacao|tachas?|tachoes?|termoplastico)\b/ },
  { classe: 'Serviços de drenagem', casa: /\bservicos? de drenagem\b/ },
  { classe: 'Serviços de terraplenagem', casa: /\bservicos? de terraplenagem\b/ },
  {
    classe: 'Material da rede GAP',
    casa: /\b(tubo de concreto|manilhas?|aduelas?|boca de lobo|bocas de lobo|grelhas?)\b/
  },
  {
    classe: 'Betuminoso',
    casa: /\b(cap|cbuq|emulsao|asfalto|asfaltica?o?|betume|betuminos[ao]|rr-?[12]c|rm-?1c|cm-?30|pmf|dope)\b/
  },
  {
    classe: 'Agregados',
    casa: /\b(areia|brita|britas|pedrisco|po de pedra|rachao|bgs|bgtc|cascalho|seixo|pedra de mao|pedra britada)\b/
  },
  { classe: 'Cimento', casa: /\bcimento\b/ },
  { classe: 'Aço', casa: /\b(aco|ferro|vergalhao|arame|tela soldada|ca-?50|ca-?60)\b/ },
  {
    classe: 'Material de topografia',
    casa: /\b(piquetes?|estacas? de madeira|marcos? de concreto)\b/
  },
  { classe: 'Concreto', casa: /\b(concreto|fck)\b/ },
  {
    classe: 'Material elétrico',
    casa: /\b(cabos? eletricos?|fio eletrico|eletrodutos?|disjuntor(es)?|luminarias?|lampadas?|reator(es)?)\b/
  },
  {
    classe: 'Material de desgaste',
    casa: /\b(dentes?|laminas?|bits|bit|ponteiras?|pneus?|camaras? de ar|faca|facas|porta-?bits)\b/
  },
  {
    classe: 'Material de paisagismo',
    casa: /\b(grama|mudas?|adubo|sementes?|calcario|hidrossemeadura|terra vegetal)\b/
  },
  { classe: 'Material da rede de água', casa: /\b(pead|pba|hidrometros?|registro de gaveta)\b/ }
]

export function sugerirClasse(nome: string, classes: RecursoClasse[]): RecursoClasse | null {
  const texto = normalizar(nome)
  const porNome = new Map(classes.filter((c) => c.ativo).map((c) => [normalizar(c.nome), c]))
  for (const r of REGRAS) {
    if (!r.casa.test(texto)) continue
    const c = porNome.get(normalizar(r.classe))
    if (c) return c
  }
  return null
}

/** Pode receber sugestão: material ou administrativo, sem classe escolhida. */
export function pedeSugestao(r: Pick<Recurso, 'grupo' | 'classe_id'>): boolean {
  return !r.classe_id && (r.grupo === 'MATERIAL' || r.grupo === 'ADM')
}
