import type { ReactNode } from 'react'
import { Campo } from '@/components/ui/campo'
import { Select } from '@/components/ui/select'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import type { RecursoGrupo } from '@/types/orcamento'
import { useRecursoClasses } from '../hooks/recursos'

/** Escolha da classe gerencial no cadastro do recurso. Em branco: a classe padrão do grupo, ou "sem classe". */
export function CampoClasse({
  grupo,
  valor,
  aoMudar
}: {
  grupo: RecursoGrupo
  valor: string | null
  aoMudar: (classeId: string | null) => void
}): ReactNode {
  const { empresaId } = useCurrentScope()
  const { data: classes = [] } = useRecursoClasses(empresaId)
  const padrao = classes.find((c) => c.grupo_padrao === grupo)
  const opcoes = classes.filter((c) => c.ativo || c.id === valor)
  return (
    <Campo
      rotulo="Classe gerencial"
      dica="A linha do custo direto no mês a mês da Lucratividade (Agregados, Betuminoso…)."
    >
      <Select value={valor ?? ''} onChange={(e) => aoMudar(e.target.value || null)}>
        <option value="">{padrao ? `Pelo grupo: ${padrao.nome}` : 'Sem classe'}</option>
        {opcoes.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome}
            {c.ativo ? '' : ' (desativada)'}
          </option>
        ))}
      </Select>
    </Campo>
  )
}
