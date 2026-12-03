// Catálogo das capacidades: o que pode ser ligado ou desligado por empresa. É assim que o mesmo sistema atende
// empresas com soluções diferentes — nunca com um "se a empresa for X" no código.
//
// A tabela `empresa_capacidade` só guarda o que foge do padrão daqui; empresa sem linha nenhuma usa os padrões.
// Capacidade nova: entra aqui (chave, rótulo, descrição, padrão) e, se o banco precisar conferir, usa
// `empresa_tem(empresa, chave, padrão)` com o mesmo padrão.

export interface DefinicaoCapacidade {
  rotulo: string
  /** o que muda para a empresa quando está ligada */
  descricao: string
  /** valor de quem não tem linha na tabela */
  padrao: boolean
}

export const CAPACIDADES = {
  integracao_siga: {
    rotulo: 'Integração com o SIGA',
    descricao:
      'A produção e as fotos da empresa vêm do SIGA e o que é lançado no InfraWork é gravado lá.',
    padrao: false
  },
  conserva: {
    rotulo: 'Conserva rodoviária',
    descricao:
      'A empresa pode ter obras de conserva (contrato recorrente): frentes de serviço, lançamento por medida e por lado da rodovia, equipamentos com apelido.',
    padrao: false
  },
  conserva_disponibilidade: {
    rotulo: 'Conserva medida por disponibilidade',
    descricao:
      'O contrato de conserva pode ser medido pela presença diária das equipes (boletim no desenho do cliente, extras, materiais e rateios). A obra de conserva ganha o painel do contrato no Dashboard e o medido do contrato no Início, e as telas do plano saem do menu dela.',
    padrao: false
  },
  diario_obra: {
    rotulo: 'Sistema de diário de obra',
    descricao:
      'Os diários de obra aprovados no InfraWork podem ser enviados ao sistema externo de diário de obra (diariodeobra.app), com o token da empresa guardado no servidor. O diário em si vale para todas as empresas.',
    padrao: false
  }
} as const satisfies Record<string, DefinicaoCapacidade>

export type Capacidade = keyof typeof CAPACIDADES

export const CHAVES_CAPACIDADE = Object.keys(CAPACIDADES) as Capacidade[]

/** O valor gravado (ou a falta dele) como ligado/desligado: mesma regra de `empresa_tem` no banco. */
export function capacidadeLigada(chave: Capacidade, valor: unknown): boolean {
  if (valor === undefined) return CAPACIDADES[chave].padrao
  if (valor === null) return false
  return typeof valor === 'boolean' ? valor : true
}
