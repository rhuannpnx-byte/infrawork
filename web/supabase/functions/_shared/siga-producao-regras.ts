// O que a linha de pnj_controle_producao leva do cadastro do SIGA, e não do lançamento: o encarregado (o da equipe
// naquele projeto), a prioridade (a do serviço no projeto) e o material (o do serviço). É o que o SIGA web grava ao
// incluir e ao alterar. Aqui só a regra, sem banco: quem lê o cadastro é siga-saida.ts.

/** O que o conector usa do cadastro de um serviço do SIGA. */
export interface ServicoDoCatalogo {
  unidade_id: number | null
  unidade: string | null
  material_id: number | null
  material: string | null
  material_unidade_id: number | null
  material_unidade: string | null
}

export interface CodigoENome {
  id: number
  nome: string | null
}

const arred2 = (n: number): number => Math.round(n * 100) / 100

/**
 * O encarregado gravado é sempre o da equipe naquele projeto (cdt_projeto_tem_equipe): o SIGA não guarda um
 * encarregado escolhido à parte. Só quando esse vínculo não existe lá vai o encarregado do lançamento.
 */
export function encarregadoDaLinha(
  daEquipe: CodigoENome | null,
  doLancamento: CodigoENome | null
): { id: number | null; nome: string | null; daEquipe: boolean } {
  if (daEquipe) return { id: daEquipe.id, nome: daEquipe.nome, daEquipe: true }
  return { id: doLancamento?.id ?? null, nome: doLancamento?.nome ?? null, daEquipe: false }
}

/** A prioridade é a do serviço no projeto (cdt_projeto_tem_servico_executado); sem esse vínculo, 'N'. */
export const prioridadeDaLinha = (doProjeto: unknown): 'S' | 'N' =>
  String(doProjeto ?? '').trim().toUpperCase() === 'S' ? 'S' : 'N'

export interface MaterialDaLinha {
  material_id: number | null
  material_nome: string | null
  material_qtd: number
  material_unidade_id: number | null
  material_unidade_nome: string | null
}

/**
 * O material é o do serviço (código, nome e unidade), sempre que o serviço tem material, com a quantidade lançada
 * ou 0,00. Serviço sem material no SIGA não leva material: nome sem código não é gravado.
 */
export function materialDaLinha(servico: ServicoDoCatalogo, quantidadeLancada: number | null): MaterialDaLinha {
  if (servico.material_id == null)
    return { material_id: null, material_nome: null, material_qtd: 0, material_unidade_id: null, material_unidade_nome: null }
  const qtd = Number(quantidadeLancada ?? 0)
  return {
    material_id: servico.material_id,
    material_nome: servico.material,
    material_qtd: Number.isFinite(qtd) ? arred2(qtd) : 0,
    material_unidade_id: servico.material_unidade_id,
    material_unidade_nome: servico.material_unidade
  }
}

/** Compara o que está no SIGA com o que iria: número com número (duas casas), texto sem as pontas, vazio = nulo. */
export function igual(a: unknown, b: unknown): boolean {
  const x = a == null || String(a).trim() === '' ? null : String(a).trim()
  const y = b == null || String(b).trim() === '' ? null : String(b).trim()
  if (x == null || y == null) return x === y
  const numero = /^-?\d+(\.\d+)?$/
  if (numero.test(x) && numero.test(y)) return Math.abs(Number(x) - Number(y)) < 0.005
  return x === y
}

/**
 * Lançamento que nasceu no SIGA: as colunas (sem o prefixo) que a alteração feita aqui reescreve. Só o que mudou;
 * o que o usuário não mexeu (texto da estaca, material, quem cadastrou) fica como está lá.
 *   - o nome, a unidade e a prioridade acompanham o código do serviço: só mudam quando ele muda;
 *   - o encarregado acompanha a equipe: quando ela muda, vai o encarregado dela no projeto. Com a equipe igual, o
 *     encarregado da equipe que já está lá não é reescrito; só o escolhido no lançamento, quando o SIGA não tem
 *     encarregado para a equipe;
 *   - a quantidade de material só muda quando o lançamento tem material.
 */
export function colunasQueMudam(
  atual: (coluna: string) => unknown,
  linha: Record<string, unknown>,
  o: { estacaMudou: boolean; encarregadoDaEquipe: boolean; temMaterial: boolean }
): string[] {
  const difere = (c: string): boolean => !igual(atual(c), linha[c])
  const mudar: string[] = []
  for (const c of ['dt', 'servico_executado_qtd', 'obs']) if (difere(c)) mudar.push(c)
  if (difere('servico_executado_id'))
    mudar.push(
      'servico_executado_id',
      'servico_executado_unidade_id',
      'servico_executado_unidade_nome',
      'servico_executado_prioridade'
    )
  if (difere('equipe_id')) mudar.push('equipe_id', 'equipe_nome', 'encarregado_id', 'encarregado_nome')
  else if (!o.encarregadoDaEquipe && difere('encarregado_id')) mudar.push('encarregado_id', 'encarregado_nome')
  if (difere('trecho_id')) mudar.push('trecho_id', 'trecho_nome')
  if (o.estacaMudou) mudar.push('estaca', 'estaca_inicial', 'estaca_final')
  if (o.temMaterial && difere('material_qtd')) {
    mudar.push('material_qtd')
    if (atual('material_id') == null && atual('material_nome') == null)
      mudar.push('material_id', 'material_nome', 'material_unidade_id', 'material_unidade_nome')
  }
  return mudar
}
