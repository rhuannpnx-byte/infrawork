// A matriz de permissões da empresa (permissoes_empresa / permissoes_salvar, migração 0089): o rascunho da tela, o
// que muda ao salvar e o padrão.
import {
  MODULOS_PERMISSAO,
  ROTULO_MODULO,
  ROTULO_NIVEL,
  type ModuloPermissao,
  type NivelPermissao
} from '@/lib/permissoes'

export type PerfilMatriz = 'adm' | 'engenheiro' | 'apoio'

export const PERFIS_MATRIZ: PerfilMatriz[] = ['adm', 'engenheiro', 'apoio']

export const ROTULO_PERFIL_MATRIZ: Record<PerfilMatriz, string> = {
  adm: 'Administrador',
  engenheiro: 'Engenheiro',
  apoio: 'Apoio'
}

export interface CelulaPermissao {
  perfil: PerfilMatriz
  modulo: ModuloPermissao
  nivel: NivelPermissao
  padrao: NivelPermissao
  editavel: boolean
  alterado_por: string | null
  alterado_em: string | null
}

export interface MatrizPermissoes {
  empresa_id: string
  niveis: Record<ModuloPermissao, NivelPermissao[]>
  celulas: CelulaPermissao[]
}

/** Rascunho da tela: o nível escolhido em cada célula editável, por `perfil:modulo`. */
export type Rascunho = Record<string, NivelPermissao>

export interface Mudanca {
  perfil: PerfilMatriz
  modulo: ModuloPermissao
  de: NivelPermissao
  para: NivelPermissao
}

export function chaveCelula(perfil: PerfilMatriz, modulo: ModuloPermissao): string {
  return `${perfil}:${modulo}`
}

export function celula(
  matriz: MatrizPermissoes,
  perfil: PerfilMatriz,
  modulo: ModuloPermissao
): CelulaPermissao | undefined {
  return matriz.celulas.find((c) => c.perfil === perfil && c.modulo === modulo)
}

/** O que está gravado, como rascunho. */
export function rascunhoDaMatriz(matriz: MatrizPermissoes): Rascunho {
  const r: Rascunho = {}
  for (const c of matriz.celulas) if (c.editavel) r[chaveCelula(c.perfil, c.modulo)] = c.nivel
  return r
}

/** O padrão de cada célula editável, como rascunho ("Restaurar o padrão"). */
export function rascunhoPadrao(matriz: MatrizPermissoes): Rascunho {
  const r: Rascunho = {}
  for (const c of matriz.celulas) if (c.editavel) r[chaveCelula(c.perfil, c.modulo)] = c.padrao
  return r
}

/** As células em que o rascunho difere do gravado, na ordem da tela (perfil, depois módulo). */
export function mudancas(matriz: MatrizPermissoes, rascunho: Rascunho): Mudanca[] {
  const out: Mudanca[] = []
  for (const perfil of PERFIS_MATRIZ) {
    for (const modulo of MODULOS_PERMISSAO) {
      const c = celula(matriz, perfil, modulo)
      if (!c?.editavel) continue
      const para = rascunho[chaveCelula(perfil, modulo)] ?? c.nivel
      if (para !== c.nivel) out.push({ perfil, modulo, de: c.nivel, para })
    }
  }
  return out
}

/** O que vai para `permissoes_salvar`: só as células que mudaram. */
export function celulasParaSalvar(
  lista: Mudanca[]
): Array<{ perfil: PerfilMatriz; modulo: ModuloPermissao; nivel: NivelPermissao }> {
  return lista.map((m) => ({ perfil: m.perfil, modulo: m.modulo, nivel: m.para }))
}

/** "Engenheiro › Orçamento: Editor → Visualizador". */
export function descreverMudanca(m: Mudanca): string {
  return `${ROTULO_PERFIL_MATRIZ[m.perfil]} › ${ROTULO_MODULO[m.modulo]}: ${ROTULO_NIVEL[m.de]} → ${ROTULO_NIVEL[m.para]}`
}

/** Quantas células editáveis estão fora do padrão (no rascunho). */
export function foraDoPadrao(matriz: MatrizPermissoes, rascunho: Rascunho): number {
  return matriz.celulas.filter(
    (c) => c.editavel && (rascunho[chaveCelula(c.perfil, c.modulo)] ?? c.nivel) !== c.padrao
  ).length
}
