// `assertObraAccess(ctx, obra_id, { write | permissao })`: o caller pode ler/editar dados desta obra?
//
// A regra é a do banco (as mesmas funções das políticas de acesso), perguntada com a sessão do próprio caller,
// que já levam em conta o nível do perfil no módulo (Gerencial › Permissões, migração 0089):
//   - leitura (padrão):        pode_ver_acompanhamento — quem participa da obra
//   - write / 'orcamento':     pode_editar_orcamento   — editor do Orçamento
//   - 'planejar':              pode_planejar_obra      — editor do Planejamento
//   - 'gerir':                 pode_gerir_acompanhamento — editor do Acompanhamento
//   - 'lancar':                pode_lancar_producao    — lançador ou editor do Acompanhamento
//
// Retorna Response 403/404 em caso de bloqueio, ou null se OK.

import type { CallerContext } from './auth.ts'
import { json } from './cors.ts'

export type PermissaoObra = 'ver' | 'orcamento' | 'planejar' | 'gerir' | 'lancar'

const REGRA: Record<PermissaoObra, string> = {
  ver: 'pode_ver_acompanhamento',
  orcamento: 'pode_editar_orcamento',
  planejar: 'pode_planejar_obra',
  gerir: 'pode_gerir_acompanhamento',
  lancar: 'pode_lancar_producao'
}

export interface ObraAccessOptions {
  /** Se true, exige editar o orçamento (o mesmo que `permissao: 'orcamento'`). */
  write?: boolean
  /** A permissão exigida na obra; tem precedência sobre `write`. */
  permissao?: PermissaoObra
}

export async function assertObraAccess(
  ctx: CallerContext,
  obraId: string,
  opts: ObraAccessOptions = {}
): Promise<Response | null> {
  const { data: obra } = await ctx.admin.from('obras').select('id').eq('id', obraId).maybeSingle()
  if (!obra) return json({ error: 'Obra não encontrada' }, 404)

  const permissao: PermissaoObra = opts.permissao ?? (opts.write ? 'orcamento' : 'ver')
  const { data: pode, error } = await ctx.authed.rpc(REGRA[permissao], { _obra_id: obraId })
  if (error) return json({ error: `Permissão: ${error.message}` }, 500)
  if (pode !== true) {
    return json(
      {
        error:
          permissao === 'ver' ? 'Você não tem acesso a esta obra' : 'Sem permissão para alterar esta obra'
      },
      403
    )
  }
  return null
}
