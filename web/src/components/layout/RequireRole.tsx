import { type ReactNode } from 'react'
import { EmptyState } from './EmptyState'
import { PageHeader } from './PageHeader'
import { usePermissao } from '@/hooks/usePermissao'
import { ROTULO_MODULO, motivoSemAcesso, type ModuloPermissao } from '@/lib/permissoes'
import { useAuthStore } from '@/stores/auth-store'
import type { Role } from '@/types/auth'

/**
 * Guarda do módulo inteiro (layout da rota): com o nível "sem acesso" na empresa, nenhuma tela do módulo abre, nem
 * por endereço direto. O que cada perfil faz dentro do módulo continua com a tela e com o banco.
 */
export function RequireModulo({
  modulo,
  children
}: {
  modulo: ModuloPermissao
  children: ReactNode
}): ReactNode {
  const { ve } = usePermissao(modulo)
  if (!ve) {
    return (
      <div className="flex flex-col h-full">
        <div className="flex-1 flex items-center justify-center">
          <EmptyState icon="shield" title="Sem permissão" description={motivoSemAcesso(modulo)} />
        </div>
      </div>
    )
  }
  return <>{children}</>
}

/**
 * Guarda da tela que só serve a quem lança ou a quem edita no módulo (Lançar produção, Envio ao diário, Vínculo com
 * o SIGA): o nível vem da matriz da empresa (Gerencial › Permissões). O banco recusa a gravação de qualquer jeito;
 * aqui a tela explica em vez de abrir sem uso.
 */
export function RequirePermissao({
  modulo,
  nivel,
  pageTitle,
  children
}: {
  modulo: ModuloPermissao
  nivel: 'lancar' | 'editar'
  pageTitle?: string
  children: ReactNode
}): ReactNode {
  const p = usePermissao(modulo)
  if (nivel === 'lancar' ? p.lanca : p.edita) return <>{children}</>
  return (
    <div className="flex flex-col h-full">
      {pageTitle ? <PageHeader title={pageTitle} /> : null}
      <div className="flex-1 flex items-center justify-center">
        <EmptyState
          icon="shield"
          title="Sem permissão"
          description={
            nivel === 'lancar'
              ? `Seu perfil não lança no ${ROTULO_MODULO[modulo]} nesta empresa.`
              : `Esta tela é de quem edita o ${ROTULO_MODULO[modulo]}, e seu perfil não edita nesta empresa.`
          }
        />
      </div>
    </div>
  )
}

/**
 * Gate de papel (defesa em profundidade) para rotas que não devem ser abertas
 * por determinados perfis mesmo via URL direta. A visibilidade no menu já é
 * controlada por `requiredRoles` em config/modules.ts; este guard impede o
 * acesso por deep-link.
 *
 * Uso: envolver o conteúdo da rota. Ex.: o Cliente não acessa Valor Agregado,
 * Alertas, Equipes & Encarregados nem Lançar produção.
 */
export function RequireRole({
  allow,
  pageTitle,
  children
}: {
  allow: Role[]
  pageTitle?: string
  children: ReactNode
}): ReactNode {
  const role = useAuthStore((s) => s.profile?.role ?? null)

  if (!role || !allow.includes(role)) {
    return (
      <div className="flex flex-col h-full">
        {pageTitle ? <PageHeader title={pageTitle} /> : null}
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon="shield"
            title="Sem permissão"
            description="Seu perfil não tem acesso a esta tela."
          />
        </div>
      </div>
    )
  }

  return <>{children}</>
}
