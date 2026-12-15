// Cadastro do equipamento (0117): a mão de obra que vai junto na composição (operador ou motorista) e quantos por
// equipamento. Usado em Novo recurso e Editar recurso.
import { useMemo, type ReactNode } from 'react'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { ListaPesquisavel } from '@/components/ui/lista-pesquisavel'
import { useRecursos } from '../hooks/recursos'

export function CampoOperador({
  obraId,
  recursoId,
  operadorId,
  quantidade,
  aoMudarOperador,
  aoMudarQuantidade,
  erroQuantidade
}: {
  obraId: string
  /** O próprio equipamento, que não aparece na lista (ao editar). */
  recursoId?: string
  operadorId: string | null
  quantidade: string
  aoMudarOperador: (id: string | null) => void
  aoMudarQuantidade: (texto: string) => void
  erroQuantidade?: string
}): ReactNode {
  const { data: recursos = [] } = useRecursos(obraId)
  const opcoes = useMemo(
    () =>
      recursos
        .filter((r) => r.grupo === 'MO' && r.id !== recursoId && (r.ativo || r.id === operadorId))
        .map((r) => ({
          valor: r.id,
          rotulo: `${r.codigo ? `${r.codigo} ` : ''}${r.nome}`,
          dica: r.unidade,
          busca: r.codigo ?? undefined
        })),
    [recursos, recursoId, operadorId]
  )
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-3">
      <Campo
        rotulo="Operador ou motorista"
        dica="Opcional. Na composição, entra junto com o equipamento, nas mesmas horas por dia."
      >
        <ListaPesquisavel
          rotulo="Operador ou motorista"
          opcoes={opcoes}
          valor={operadorId}
          aoEscolher={(o) => aoMudarOperador(o.valor)}
          aoLimpar={() => aoMudarOperador(null)}
          placeholder={opcoes.length ? 'Nenhum' : 'Cadastre a mão de obra antes'}
          desabilitado={opcoes.length === 0}
          title={opcoes.length === 0 ? 'A obra ainda não tem mão de obra cadastrada.' : undefined}
        />
      </Campo>
      <Campo
        rotulo="Por equipamento"
        erro={erroQuantidade}
        dica={operadorId ? 'Em branco, 1.' : undefined}
      >
        <Input
          mascara="decimal"
          casas={2}
          value={quantidade}
          onChange={(e) => aoMudarQuantidade(e.target.value)}
          disabled={!operadorId}
          title={operadorId ? undefined : 'Escolha antes o operador ou motorista.'}
          placeholder="1"
          autoComplete="off"
          className="tabular text-right"
        />
      </Campo>
    </div>
  )
}
