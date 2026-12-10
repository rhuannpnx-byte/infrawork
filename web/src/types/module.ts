import type { Capacidade } from '@/config/capacidades'
import {
  MODULOS_PERMISSAO,
  nivelEdita,
  nivelLanca,
  nivelVe,
  permissoesPadrao,
  type ModuloPermissao,
  type Permissoes
} from '@/lib/permissoes'
import type { Role } from './auth'
import type { ObraModalidade } from './conserva'

export interface ModuleNavItem {
  icon: string
  label: string
  route: string
  /** Se omitido, é visível para todos os papéis autenticados. */
  requiredRoles?: Role[]
  /**
   * Se true, o item depende de uma obra selecionada no escopo. Quando não
   * houver obra ativa, o item é renderizado desabilitado com tooltip.
   */
  requiresObra?: boolean
  /** Só aparece para empresa com esta capacidade ligada (web/src/config/capacidades.ts). */
  requer?: Capacidade
  /** Só aparece quando a obra em uso tem uma destas modalidades (`obras.modalidade`). */
  modalidade?: ObraModalidade[]
  /**
   * Some quando a obra em uso tem uma destas modalidades: a obra de conserva não mostra o que ela não usa (orçamento,
   * cronograma, produção por plano). Enquanto a modalidade carrega, o item aparece.
   */
  ocultoNaModalidade?: ObraModalidade[]
  /**
   * Só aparece com este nível no módulo (Gerencial › Permissões): a tela que só serve a quem lança ou a quem edita.
   * Vale junto com `requiredRoles`.
   */
  nivelMinimo?: { modulo: ModuloPermissao; nivel: 'lancar' | 'editar' }
}

export interface ModuleSection {
  title: string
  items: ModuleNavItem[]
  requiredRoles?: Role[]
}

export type ModuleCategory = 'engineering' | 'system'

export interface ModuleConfig {
  key: string
  title: string
  icon: string
  shortcut: string
  routePrefix: string
  sections: ModuleSection[]
  /** Se omitido, o módulo é visível para todos os papéis autenticados. */
  requiredRoles?: Role[]
  /** Bolinha sobre o ícone na barra de módulos: de onde vem a pendência (só alertas da obra, por ora). */
  alerta?: 'alertas-da-obra'
  /** Fora do ar para todos: aparece apagado e sem clique. */
  desabilitado?: boolean
  /** O módulo inteiro some quando a obra em uso tem uma destas modalidades (o Orçamento, na obra de conserva). */
  ocultoNaModalidade?: ObraModalidade[]
  /**
   * Categoria do módulo no PrimaryRail. `engineering` (default) vai na parte
   * superior do rail; `system` vai na parte inferior (próximo a configurações).
   */
  category?: ModuleCategory
}

/**
 * Filtra um array por `requiredRoles`. Retorna tudo quando role for `null`
 * (não autenticado ou ainda carregando) — a página em si decide o que fazer.
 */
export function visibleFor<
  T extends {
    requiredRoles?: Role[]
    requer?: Capacidade
    modalidade?: ObraModalidade[]
    ocultoNaModalidade?: ObraModalidade[]
    nivelMinimo?: { modulo: ModuloPermissao; nivel: 'lancar' | 'editar' }
  }
>(
  items: T[],
  role: Role | null,
  capacidades?: Partial<Record<Capacidade, boolean>> | null,
  modalidade?: ObraModalidade | null,
  permissoes?: Permissoes | null
): T[] {
  // o que depende de capacidade só aparece com ela ligada; o que depende da modalidade, com a obra dela (enquanto
  // carrega, fica fora)
  const habilitados = items.filter(
    (it) =>
      (!it.requer || capacidades?.[it.requer] === true) &&
      (!it.modalidade || (!!modalidade && it.modalidade.includes(modalidade))) &&
      !(modalidade && it.ocultoNaModalidade?.includes(modalidade))
  )
  if (!role) return habilitados
  // sem os níveis da empresa (carregando), vale o padrão do perfil
  const niveis = permissoes ?? permissoesPadrao(role)
  return habilitados.filter(
    (it) =>
      (!it.requiredRoles || it.requiredRoles.includes(role)) &&
      (!it.nivelMinimo ||
        (it.nivelMinimo.nivel === 'editar'
          ? nivelEdita(niveis[it.nivelMinimo.modulo])
          : nivelLanca(niveis[it.nivelMinimo.modulo])))
  )
}

/** O módulo da matriz de permissões que corresponde a um módulo do menu (Início e outros: nenhum). */
export function moduloDaPermissao(chave: string): ModuloPermissao | null {
  return (MODULOS_PERMISSAO as string[]).includes(chave) ? (chave as ModuloPermissao) : null
}

/**
 * O módulo aparece para o usuário? O perfil precisa estar em `requiredRoles` (o que é do perfil, como o cliente só
 * no Acompanhamento) e o nível da empresa no módulo não pode ser "sem acesso". Sem papel (carregando), esconde o que
 * pede papel; sem os níveis, vale só o papel. Com a modalidade da obra em uso, some o módulo que ela não usa.
 */
export function moduloVisivel(
  mod: { key: string; requiredRoles?: Role[]; ocultoNaModalidade?: ObraModalidade[] },
  role: Role | null,
  permissoes?: Permissoes | null,
  modalidade?: ObraModalidade | null
): boolean {
  if (mod.key === 'home') return true
  if (modalidade && mod.ocultoNaModalidade?.includes(modalidade)) return false
  if (mod.requiredRoles && (!role || !mod.requiredRoles.includes(role))) return false
  const m = moduloDaPermissao(mod.key)
  return !m || !permissoes || nivelVe(permissoes[m])
}
