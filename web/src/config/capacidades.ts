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
      'A produção e as fotos da empresa vêm do SIGA e o que é lançado no sistema é gravado lá.',
    padrao: false
  },
  conserva: {
    rotulo: 'Conserva rodoviária',
    descricao:
      'A empresa pode ter obras de conserva (contrato recorrente): frentes de serviço, lançamento por medida e por lado da rodovia, equipamentos com apelido.',
    padrao: false
  },
  diario_obra: {
    rotulo: 'Sistema de diário de obra',
    descricao:
      'Os diários de obra aprovados no sistema podem ser enviados ao sistema externo de diário de obra (diariodeobra.app), com o token da empresa guardado no servidor. O diário em si vale para todas as empresas.',
    padrao: false
  },
  posicao_aparelhos: {
    rotulo: 'Posição dos aparelhos',
    descricao:
      'Nas obras de conserva, o app de campo registra a posição do aparelho enquanto está aberto (a cada minuto ou a cada 100 m; sem rede, guarda e envia depois) e o Acompanhamento ganha a página Posições, com as equipes, as demandas e a programação no mapa e na linha do tempo.',
    padrao: false
  },
  jornada_equipes: {
    rotulo: 'Abertura de jornada das equipes',
    descricao:
      'Nas obras de conserva, o app de campo pede a cada equipe, todo dia, a abertura da jornada: o efetivo do dia (o padrão do tipo de equipe, com a quantidade editável) e a selfie da equipe, que pode ser compartilhada. O Acompanhamento ganha a página Jornada das equipes, e o diário passa a usar o efetivo lançado pela equipe.',
    padrao: false
  },
  equipes_em_grupo: {
    rotulo: 'Equipes em grupo',
    descricao:
      'No organograma da conserva, a equipe pode fazer parte de um grupo (cada trator com o seu login dentro da "Roçada mecanizada 01", por exemplo). O que for programado ou distribuído para o grupo aparece também no app de cada equipe dele, que lança por ela mesma; o avanço do trecho do grupo soma o que todas lançaram, e a conta do grupo lança com o trator de qualquer equipe dele.',
    padrao: false
  },
  execucao_tarefas: {
    rotulo: 'Tarefa em andamento e tempo de execução',
    descricao:
      'Nas obras de conserva, a equipe inicia a tarefa no app informando só o km inicial; ela fica em andamento até ser finalizada, com "Pausar" e "Retomar". A produção e as fotos entram ao longo do serviço, as fotos podem ser compartilhadas sem texto e o Acompanhamento ganha a página "Tempo de execução" (tempo efetivo, pausas e produção por equipe e por serviço).',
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
