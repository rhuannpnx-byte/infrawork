import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { useCadeiaTrava } from '@/features/planejamento/hooks/planejamentos'
import { usePermissao } from '@/hooks/usePermissao'
import { ROTULO_MODULO, ROTULO_NIVEL } from '@/lib/permissoes'

/**
 * Aviso de somente leitura (orçamento, composições, recursos, indiretos, locais). Quem não edita o módulo
 * (Gerencial › Permissões) lê o motivo do perfil; quem edita lê a trava da cadeia: há plano vigente, ou só linhas de
 * base sem plano em edição.
 */
export function CadeiaTravaBanner({
  obraId,
  modulo = 'orcamento'
}: {
  obraId: string
  /** O módulo do menu em que a tela está. */
  modulo?: 'orcamento' | 'planejamento'
}): ReactNode {
  const permissao = usePermissao(modulo)
  const { data: trava } = useCadeiaTrava(obraId)
  const navigate = useNavigate()

  if (!permissao.edita) {
    return (
      <Faixa>
        <strong className="font-semibold">Somente leitura:</strong> seu perfil é{' '}
        {ROTULO_NIVEL[permissao.nivel].toLowerCase()} no {ROTULO_MODULO[modulo]} nesta empresa. O
        administrador da empresa define os níveis.
      </Faixa>
    )
  }

  if (!trava) return null
  // O motivo vem do banco; o travessão vira vírgula e o ponto final não se repete.
  const motivo = trava
    .replace(/\s+[—–]\s+/g, ', ')
    .trim()
    .replace(/\.$/, '')
  return (
    <Faixa
      acao={
        <button
          type="button"
          className="inline-flex min-h-6 shrink-0 items-center rounded font-semibold text-accent underline underline-offset-2 hover:text-accent-hover hover:no-underline"
          onClick={() => navigate({ to: '/planejamento/cronograma' })}
        >
          Ver linhas de base no cronograma
        </button>
      }
    >
      <strong className="font-semibold">Somente leitura:</strong> {motivo}.
    </Faixa>
  )
}

function Faixa({ children, acao }: { children: ReactNode; acao?: ReactNode }): ReactNode {
  return (
    <div
      role="status"
      className="mx-5 mt-3 flex flex-wrap items-start gap-x-3 gap-y-1 rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text"
    >
      <Lock size={14} aria-hidden className="mt-0.5 shrink-0 text-warn" />
      <span className="min-w-0 flex-1 basis-64">{children}</span>
      {acao}
    </div>
  )
}
