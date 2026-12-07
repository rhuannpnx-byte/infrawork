/**
 * Permissões por perfil, configuráveis por empresa (Gerencial › Configurações › Permissões; migração 0089).
 *
 * O banco decide: `minhas_permissoes()` devolve o nível de quem está logado em cada módulo, e as regras de acesso e as
 * funções do banco usam o mesmo nível. Aqui ficam os rótulos, o padrão de cada perfil (o mesmo de
 * `permissao_padrao` no banco, usado enquanto o `/me` não traz os níveis) e as perguntas que as telas fazem.
 */
import type { Role } from '@/types/auth'

export type ModuloPermissao = 'orcamento' | 'planejamento' | 'acompanhamento' | 'gerencial'

/**
 * - `nenhum`: o módulo some do menu e a rota mostra "Sem permissão";
 * - `ver`: abre as telas só para consulta;
 * - `lancar` (Acompanhamento): lança e altera só o que lançou;
 * - `editar`: altera tudo do módulo;
 * - `equipe` (Gerencial do engenheiro): cuida do apoio e dos apontadores dele;
 * - `total` (Gerencial do administrador).
 */
export type NivelPermissao = 'nenhum' | 'ver' | 'lancar' | 'editar' | 'equipe' | 'total'

export type Permissoes = Record<ModuloPermissao, NivelPermissao>

export const MODULOS_PERMISSAO: ModuloPermissao[] = [
  'orcamento',
  'planejamento',
  'acompanhamento',
  'gerencial'
]

export const ROTULO_MODULO: Record<ModuloPermissao, string> = {
  orcamento: 'Orçamento',
  planejamento: 'Planejamento',
  acompanhamento: 'Acompanhamento',
  gerencial: 'Gerencial'
}

export const ROTULO_NIVEL: Record<NivelPermissao, string> = {
  nenhum: 'Sem acesso',
  ver: 'Visualizador',
  lancar: 'Lançador',
  editar: 'Editor',
  equipe: 'Só a própria equipe',
  total: 'Administrador'
}

/** O que cada nível permite, por módulo (texto curto das opções da tela de permissões). */
export const DESCRICAO_NIVEL: Record<ModuloPermissao, Partial<Record<NivelPermissao, string>>> = {
  orcamento: {
    nenhum: 'O módulo some do menu.',
    ver: 'Consulta a planilha, as composições e os recursos, sem alterar.',
    editar: 'Monta e altera o orçamento da obra.'
  },
  planejamento: {
    nenhum: 'O módulo some do menu.',
    ver: 'Consulta o cronograma, os locais e os calendários, sem alterar.',
    editar: 'Monta e altera o plano, os locais, os calendários e a parametrização.'
  },
  acompanhamento: {
    nenhum: 'O módulo some do menu e o app de campo não mostra a obra.',
    ver: 'Consulta a produção, as viagens, o diário e a medição, sem lançar.',
    lancar: 'Lança produção, viagens e fotos, e altera só o que lançou.',
    editar:
      'Lança e corrige tudo, programa a semana, cadastra demandas, aprova o diário e mede a conserva.'
  },
  gerencial: {
    nenhum: 'O módulo some do menu.',
    equipe: 'Cria o apoio e os apontadores dele, libera apontador na obra e cuida da frota.',
    total: 'Usuários, obras, integrações e permissões da empresa.'
  }
}

/** Os níveis que a empresa pode escolher em cada módulo (o administrador fica no máximo). */
export const NIVEIS_DO_MODULO: Record<ModuloPermissao, NivelPermissao[]> = {
  orcamento: ['nenhum', 'ver', 'editar'],
  planejamento: ['nenhum', 'ver', 'editar'],
  acompanhamento: ['nenhum', 'ver', 'lancar', 'editar'],
  gerencial: ['nenhum', 'equipe']
}

/** O padrão de cada perfil: o que vale sem configuração (igual a `permissao_padrao` no banco). */
export function permissaoPadrao(
  role: Role | null | undefined,
  modulo: ModuloPermissao
): NivelPermissao {
  switch (role) {
    case 'god':
    case 'adm':
      return modulo === 'gerencial' ? 'total' : 'editar'
    case 'engenheiro':
      return modulo === 'gerencial' ? 'equipe' : 'editar'
    case 'apoio':
      return modulo === 'acompanhamento' ? 'lancar' : modulo === 'gerencial' ? 'nenhum' : 'ver'
    case 'cliente':
      return modulo === 'acompanhamento' ? 'ver' : 'nenhum'
    case 'apontador':
      return modulo === 'acompanhamento' ? 'lancar' : 'nenhum'
    default:
      return 'nenhum'
  }
}

export function permissoesPadrao(role: Role | null | undefined): Permissoes {
  return {
    orcamento: permissaoPadrao(role, 'orcamento'),
    planejamento: permissaoPadrao(role, 'planejamento'),
    acompanhamento: permissaoPadrao(role, 'acompanhamento'),
    gerencial: permissaoPadrao(role, 'gerencial')
  }
}

const NIVEIS_VALIDOS = new Set<NivelPermissao>([
  'nenhum',
  'ver',
  'lancar',
  'editar',
  'equipe',
  'total'
])

/** Lê a resposta do banco (ou do `/me`); o que faltar ou vier torto fica no padrão do perfil. */
export function lerPermissoes(bruto: unknown, role: Role | null | undefined): Permissoes {
  const padrao = permissoesPadrao(role)
  if (!bruto || typeof bruto !== 'object') return padrao
  const r = bruto as Record<string, unknown>
  const out = { ...padrao }
  for (const m of MODULOS_PERMISSAO) {
    const v = r[m]
    if (typeof v === 'string' && NIVEIS_VALIDOS.has(v as NivelPermissao))
      out[m] = v as NivelPermissao
  }
  return out
}

/** Abre o módulo (consulta ou mais). */
export function nivelVe(nivel: NivelPermissao): boolean {
  return nivel !== 'nenhum'
}

/** Altera tudo do módulo. */
export function nivelEdita(nivel: NivelPermissao): boolean {
  return nivel === 'editar' || nivel === 'total'
}

/** Lança no Acompanhamento (o lançador altera só o que lançou). */
export function nivelLanca(nivel: NivelPermissao): boolean {
  return nivel === 'lancar' || nivel === 'editar' || nivel === 'total'
}

/** Motivo de um controle de alteração desabilitado pelo nível (null quando pode alterar). */
export function motivoNivel(modulo: ModuloPermissao, nivel: NivelPermissao): string | null {
  if (nivelEdita(nivel)) return null
  if (nivel === 'nenhum') return `Seu perfil não tem acesso ao ${ROTULO_MODULO[modulo]}.`
  if (nivel === 'lancar')
    return `Seu perfil é lançador no ${ROTULO_MODULO[modulo]}: lança e corrige só o que lançou.`
  return `Seu perfil é ${ROTULO_NIVEL[nivel].toLowerCase()} no ${ROTULO_MODULO[modulo]}: não altera.`
}

/** Mensagem da rota bloqueada. */
export function motivoSemAcesso(modulo: ModuloPermissao): string {
  return `Seu perfil não tem acesso ao ${ROTULO_MODULO[modulo]} nesta empresa. Fale com o administrador da empresa.`
}

/** O módulo de uma rota (pelo prefixo), para a guarda e o menu. */
export function moduloDaRota(rota: string): ModuloPermissao | null {
  for (const m of MODULOS_PERMISSAO) {
    if (rota === `/${m}` || rota.startsWith(`/${m}/`)) return m
  }
  return null
}
