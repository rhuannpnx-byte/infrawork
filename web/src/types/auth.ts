/** apontador: só o app de campo (produção, viagens e fotos das obras liberadas) */
export type Role = 'god' | 'adm' | 'engenheiro' | 'apoio' | 'cliente' | 'apontador'

export interface AuthProfile {
  id: string
  email: string
  nome: string
  role: Role
  empresa_id: string | null
  engenheiro_id: string | null
  ativo: boolean
  /** Senha provisória (dada por quem criou ou redefiniu): define a dele antes de qualquer tela. */
  trocar_senha?: boolean
}

export interface AuthEmpresa {
  id: string
  nome: string
}

export interface AuthObra {
  id: string
  nome: string
  codigo: string
  status: string
  empresa_id: string
}

export interface MePayload {
  profile: AuthProfile
  empresa: AuthEmpresa | null
  obras: AuthObra[]
  /** Nível em cada módulo (minhas_permissoes); ausente em /me antigo, quando vale o padrão do perfil. */
  permissoes?: unknown
}
