// O perfil do usuário no SIGA: o que ele é para o sistema (administrador, chefe de equipe, apoio de um chefe), de
// qual chefe valem as obras e os projetos, e o que ele pode por método. É a regra do SIGA web, lida do cadastro
// (sys_empresa_tem_usuario.empresa_tem_usuario_tp_acesso), e a única do conector: a entrada no app, a conferência
// automática, a produção, o Carreteiro e a Parte Diária leem o perfil daqui.
//
//   AS, AC  administrador: todos os projetos, sem chefe;
//   CE      chefe de equipe: vale ele mesmo, com os projetos dele em sys_usuario_tem_projeto;
//   SU      apoio: vale o chefe ligado em sys_usuario_tem_usuario (o primeiro, como o SIGA fixa no login), com os
//           projetos desse chefe. Apoio sem chefe não tem projeto nem obra;
//   AD, UC  e quem não tem vínculo de empresa: sem acesso (no SIGA as listas de movimentação nem funcionam para
//           eles). O SIGA só define o perfil de quem está em exatamente uma empresa: com duas, fica sem perfil.
//
// Quem tem a permissão `<módulo>ActionAdministradorTemporario` age como administrador do sistema naquele módulo.

import type { ConexaoSiga } from './siga.ts'

export type PapelSiga = 'admin' | 'chefe' | 'apoio' | 'sem_acesso'

/** O controller do SIGA web que atende o módulo: é dele o prefixo dos métodos de permissão. */
export type ModuloSiga = 'mvtCarreteiro' | 'mvtMve' | 'mvtEquipamentoPequeno'

export interface PerfilSiga {
  usuarioId: number
  /** O perfil do cadastro; null = sem vínculo de empresa, ou com mais de um. */
  tpAcesso: string | null
  /** A empresa do vínculo: é nela que as permissões por método são lidas. */
  empresaId: number | null
  papel: PapelSiga
  /** O chefe cujas obras, projetos e equipamentos valem para o usuário. Chefe: ele mesmo; apoio: o chefe ligado. */
  chefeEfetivo: number | null
  /** Projetos em que pode lançar: null = todos (administrador); lista vazia = nenhum. */
  projetos: number[] | null
  /** O que impede o usuário de lançar qualquer coisa, em frase para a tela; null = nada impede. */
  semAcesso: string | null
  /** O papel de administrador vem da permissão de administrador temporário do módulo, não do cadastro. */
  adminTemporario: boolean
}

export interface VinculoDeEmpresa {
  empresaId: number
  tpAcesso: string
}

/**
 * O nome como o SIGA o guarda na sessão de quem entra, e grava em `*_cadastrador_nome`: sem os espaços das pontas
 * e com os repetidos reduzidos a um.
 */
export const nomeComoNoSiga = (nome: unknown): string =>
  String(nome ?? '')
    .split(' ')
    .filter((parte) => parte.length > 0)
    .join(' ')

/** O perfil que as regras do SIGA enxergam: o administrador temporário é um administrador do sistema. */
export const tpAcessoEfetivo = (p: PerfilSiga): string | null => (p.adminTemporario ? 'AS' : p.tpAcesso)

/** Administrador pelo cadastro (AS ou AC), sem contar a permissão de administrador temporário. */
export const adminDoCadastro = (p: PerfilSiga): boolean => p.tpAcesso === 'AS' || p.tpAcesso === 'AC'

/**
 * A regra, sem banco: do vínculo de empresa e do chefe ligado ao apoio sai o papel. Os projetos entram depois
 * (`perfilNoSiga`), porque dependem do chefe efetivo.
 */
export function perfilDoCadastro(
  usuarioId: number,
  vinculos: VinculoDeEmpresa[],
  chefeDoApoio: number | null
): Omit<PerfilSiga, 'projetos'> {
  const base = { usuarioId, chefeEfetivo: null, adminTemporario: false }
  if (vinculos.length !== 1)
    return {
      ...base,
      tpAcesso: null,
      empresaId: null,
      papel: 'sem_acesso',
      semAcesso:
        vinculos.length === 0
          ? 'Usuário sem vínculo de empresa no SIGA.'
          : 'Usuário ligado a mais de uma empresa no SIGA: o SIGA não define o perfil de quem está assim.'
    }
  const { empresaId, tpAcesso } = vinculos[0]
  const comum = { ...base, tpAcesso, empresaId }
  if (tpAcesso === 'AS' || tpAcesso === 'AC') return { ...comum, papel: 'admin', semAcesso: null }
  if (tpAcesso === 'CE') return { ...comum, papel: 'chefe', chefeEfetivo: usuarioId, semAcesso: null }
  if (tpAcesso === 'SU')
    return {
      ...comum,
      papel: 'apoio',
      chefeEfetivo: chefeDoApoio,
      semAcesso: chefeDoApoio == null ? 'Usuário de apoio sem chefe de equipe ligado no SIGA.' : null
    }
  return { ...comum, papel: 'sem_acesso', semAcesso: `O perfil ${tpAcesso} do SIGA não lança movimentação nem produção.` }
}

async function ler<T>(con: ConexaoSiga, sql: string, params: unknown[]): Promise<T[]> {
  const [linhas] = await con.query(sql, params)
  return linhas as T[]
}

/** O perfil do usuário, lido do cadastro do SIGA. */
export async function perfilNoSiga(con: ConexaoSiga, usuarioId: number): Promise<PerfilSiga> {
  // a mesma leitura do login do SIGA: só vale quando há exatamente um vínculo de empresa
  const vinculos = await ler<{ empresa_id: unknown; tp: unknown }>(
    con,
    `select etu.empresa_tem_usuario_empresa_id as empresa_id, etu.empresa_tem_usuario_tp_acesso as tp
       from sys_empresa_tem_usuario etu
       join sys_empresa em on em.empresa_id = etu.empresa_tem_usuario_empresa_id
      where etu.empresa_tem_usuario_usuario_id = ?
      limit 2`,
    [usuarioId]
  )
  const lidos = vinculos.map((v) => ({ empresaId: Number(v.empresa_id), tpAcesso: String(v.tp ?? '').trim() }))
  let chefeDoApoio: number | null = null
  if (lidos.length === 1 && lidos[0].tpAcesso === 'SU') {
    // o primeiro chefe ligado, sem ordem, como o SIGA guarda na sessão ao entrar
    const chefes = await ler<{ chefe: unknown }>(
      con,
      `select usuario_tem_usuario_chefe_equipe_id as chefe from sys_usuario_tem_usuario
        where usuario_tem_usuario_usuario_id = ? limit 1`,
      [usuarioId]
    )
    chefeDoApoio = chefes[0]?.chefe != null ? Number(chefes[0].chefe) : null
  }
  const perfil = perfilDoCadastro(usuarioId, lidos, chefeDoApoio)
  if (perfil.papel === 'admin') return { ...perfil, projetos: null }
  if (perfil.chefeEfetivo == null) return { ...perfil, projetos: [] }
  const projetos = await ler<{ projeto: unknown }>(
    con,
    `select usuario_tem_projeto_projeto_id as projeto from sys_usuario_tem_projeto
      where usuario_tem_projeto_usuario_id = ?`,
    [perfil.chefeEfetivo]
  )
  return { ...perfil, projetos: projetos.map((p) => Number(p.projeto)) }
}

/** O usuário pode lançar no projeto? Administrador, em todos; os outros, nos do chefe efetivo. */
export function temProjeto(p: PerfilSiga, projetoId: number): boolean {
  if (p.semAcesso != null) return false
  return p.projetos == null || p.projetos.includes(Number(projetoId))
}

/**
 * O usuário tem o método (sys_metodo.metodo_nome)? A mesma consulta com que o SIGA monta as permissões de cada
 * usuário: a permissão é dele naquela empresa, está em algum plano ativo e nada no caminho está inativo ou excluído.
 */
export async function temMetodo(con: ConexaoSiga, usuarioId: number, empresaId: number, metodo: string): Promise<boolean> {
  const linhas = await ler(
    con,
    `SELECT 1
       FROM sys_plano_tem_permissao ptp
       JOIN sys_permissao p               ON p.permissao_id = ptp.plano_tem_permissao_permissao_id
       JOIN sys_usuario_tem_permissao utp ON utp.usuario_tem_permissao_permissao_id = ptp.plano_tem_permissao_permissao_id
       JOIN sys_permissao_tem_metodo ptm  ON ptm.permissao_tem_metodo_permissao_id = utp.usuario_tem_permissao_permissao_id
       JOIN sys_metodo me                 ON me.metodo_id = ptm.permissao_tem_metodo_metodo_id
       JOIN sys_modulo mo                 ON mo.modulo_id = me.metodo_modulo_id
       JOIN sys_pacote pa                 ON pa.pacote_id = mo.modulo_pacote_id
       JOIN sys_plano pl                  ON pl.plano_id = ptp.plano_tem_permissao_plano_id
       JOIN sys_empresa em                ON em.empresa_id = utp.usuario_tem_permissao_empresa_id
      WHERE utp.usuario_tem_permissao_usuario_id = ?
        AND utp.usuario_tem_permissao_empresa_id = ?
        AND em.empresa_inativo = 'N' AND em.empresa_deletado = 'N'
        AND p.permissao_inativo = 'N' AND p.permissao_deletado = 'N'
        AND mo.modulo_inativo = 'N' AND mo.modulo_deletado = 'N'
        AND me.metodo_deletado = 'N'
        AND pa.pacote_inativo = 'N' AND pa.pacote_deletado = 'N'
        AND pl.plano_inativo = 'N' AND pl.plano_deletado = 'N'
        AND me.metodo_nome = ?
      LIMIT 1`,
    [usuarioId, empresaId, metodo]
  )
  return linhas.length > 0
}

/** O usuário do perfil tem o método? Sem vínculo de empresa não há onde ler a permissão. */
export async function perfilTemMetodo(con: ConexaoSiga, p: PerfilSiga, metodo: string): Promise<boolean> {
  return p.empresaId != null && (await temMetodo(con, p.usuarioId, p.empresaId, metodo))
}

/**
 * O perfil que vale num módulo. Quem tem `<módulo>ActionAdministradorTemporario` age ali como administrador do
 * sistema, seja qual for o perfil do cadastro: grava a transferência 2 e não tem prazo retroativo nem bloqueio de
 * chefe. Vale só para aquele módulo.
 */
export async function perfilNoModulo(con: ConexaoSiga, p: PerfilSiga, modulo: ModuloSiga): Promise<PerfilSiga> {
  if (p.papel === 'admin') return p
  if (!(await perfilTemMetodo(con, p, `${modulo}ActionAdministradorTemporario`))) return p
  return { ...p, papel: 'admin', chefeEfetivo: null, projetos: null, semAcesso: null, adminTemporario: true }
}

/** A recusa de quem não tem perfil para lançar, com o motivo. */
export function recusaDoPerfil(p: PerfilSiga): { status: number; code: string; message: string } | null {
  return p.semAcesso == null ? null : { status: 403, code: 'PERFIL_NAO_SUPORTADO', message: p.semAcesso }
}
