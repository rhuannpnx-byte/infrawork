/**
 * Serviços da conserva (Planejamento › Locais e serviços): o cadastro único da obra, que vale para todos os locais,
 * com a unidade, a forma de medir, o que o lançamento pede, a meta por dia e os tipos de equipe que usam cada serviço.
 */
import { useState, type ReactNode } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Secao } from '@/components/ui/secao'
import { usePermissao } from '@/hooks/usePermissao'
import { formatNumber } from '@/lib/format'
import { rotuloModoMedicao } from '@/lib/rotulos'
import { useFrentes, useServicosConserva, type ServicoConserva } from '../hooks'
import { textoMeta, unidadeMeta } from '../meta'
import { ServicoDialog } from './DialogosCadastro'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function SecaoServicos({ obraId }: { obraId: string }): ReactNode {
  const ro = !usePermissao('acompanhamento').edita
  const servicos = useServicosConserva(obraId)
  const frentes = useFrentes(obraId)
  // undefined = fechado; null = novo
  const [editar, setEditar] = useState<ServicoConserva | null | undefined>(undefined)
  const frentesDoServico = (id: string): string[] =>
    (frentes.data ?? [])
      .filter((f) => f.servicos.some((s) => s.item_orcamentario_id === id))
      .map((f) => f.nome)

  return (
    <Secao
      titulo="Serviços"
      nota="Um cadastro só, para todos os locais, com a forma de medir e a meta por dia."
      semRecuo
      acoes={
        <Button
          size="sm"
          disabled={ro}
          title={ro ? 'Só quem planeja a obra altera os serviços' : undefined}
          onClick={() => setEditar(null)}
        >
          <Plus size={12} /> Novo serviço
        </Button>
      }
    >
      <EstadoConsulta
        consulta={servicos}
        oQue="os serviços"
        vazio={(servicos.data ?? []).length === 0}
        textoVazio="Nenhum serviço ainda. Cadastre cada serviço do contrato com a unidade, a forma de medir e a meta por dia."
        className="px-4 pb-4"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-sm">
            <thead>
              <tr className={CAB}>
                <th className="px-4 py-2 font-semibold">Código</th>
                <th className="px-2 py-2 font-semibold">Descrição</th>
                <th className="px-2 py-2 font-semibold">Unidade</th>
                <th className="px-2 py-2 font-semibold">Forma de medir</th>
                <th className="px-2 py-2 text-right font-semibold">Fator</th>
                <th className="px-2 py-2 font-semibold">Pede</th>
                <th className="px-2 py-2 font-semibold">Meta por dia</th>
                <th className="px-2 py-2 font-semibold">Tipos de equipe</th>
                <th className="w-14 px-2 py-2" aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {(servicos.data ?? []).map((s) => {
                const fs = frentesDoServico(s.id)
                return (
                  <tr key={s.id} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-1.5 tabular text-text-dim">
                      {s.servico_codigo ?? s.codigo}
                    </td>
                    <td className="px-2 py-1.5 text-text">{s.descricao}</td>
                    <td className="px-2 py-1.5 text-text-muted">{s.unidade ?? '—'}</td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {rotuloModoMedicao(s.modo_medicao)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular text-text-muted">
                      {s.modo_medicao === 'quantidade' || s.modo_medicao === 'contagem'
                        ? '—'
                        : formatNumber(s.medida_fator, 4)}
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {[
                        s.pede_lado && 'lado',
                        s.pede_faixa && 'faixa',
                        s.pede_chuva && 'chuva',
                        s.pede_gps && 'GPS'
                      ]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </td>
                    <td className="px-2 py-1.5 tabular text-text-muted">
                      {textoMeta(s.meta_diaria, unidadeMeta(s.modo_medicao, s.unidade))}
                    </td>
                    <td className="px-2 py-1.5 text-text-muted">
                      {fs.length ? (
                        fs.join(', ')
                      ) : (
                        <span className="text-warn">Em nenhum tipo</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {!ro ? (
                        <IconButton
                          size="sm"
                          variant="accent"
                          aria-label={`Editar o serviço ${s.descricao}`}
                          onClick={() => setEditar(s)}
                        >
                          <Pencil size={14} />
                        </IconButton>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </EstadoConsulta>
      {editar !== undefined ? (
        <ServicoDialog obraId={obraId} servico={editar} onClose={() => setEditar(undefined)} />
      ) : null}
    </Secao>
  )
}
