import type { Capacidade } from '@/config/capacidades'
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
   * Some quando a empresa tem a capacidade e a obra em uso tem uma destas modalidades (ex.: com a conserva medida por
   * disponibilidade, as telas do plano saem do menu da obra de conserva). Sem a capacidade, nada muda.
   */
  ocultoPor?: { requer: Capacidade; modalidade: ObraModalidade[] }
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
    ocultoPor?: { requer: Capacidade; modalidade: ObraModalidade[] }
  }
>(
  items: T[],
  role: Role | null,
  capacidades?: Partial<Record<Capacidade, boolean>> | null,
  modalidade?: ObraModalidade | null
): T[] {
  // o que depende de capacidade só aparece com ela ligada; o que depende da modalidade, com a obra dela (enquanto
  // carrega, fica fora)
  const habilitados = items.filter(
    (it) =>
      (!it.requer || capacidades?.[it.requer] === true) &&
      (!it.modalidade || (!!modalidade && it.modalidade.includes(modalidade))) &&
      !(
        it.ocultoPor &&
        capacidades?.[it.ocultoPor.requer] === true &&
        !!modalidade &&
        it.ocultoPor.modalidade.includes(modalidade)
      )
  )
  if (!role) return habilitados
  return habilitados.filter((it) => !it.requiredRoles || it.requiredRoles.includes(role))
}
