/**
 * Rotinas › Fila das equipes: todas as equipes da obra de conserva, cada uma com o que tem para fazer (itens de
 * demanda e trechos programados da semana) na ordem em que aparece no app. Arrastar muda a prioridade, que o app da
 * equipe passa a seguir; o que a equipe conclui sai da fila.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/PageHeader'
import { EstadoConsulta, EstadoGravacao } from '@/components/ui/estado'
import { BarraFiltros, FiltroUnico } from '@/components/ui/filtros'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Segmentado } from '@/components/ui/segmentado'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { usePermissao } from '@/hooks/usePermissao'
import { hojeLocalISO } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { useFrentes } from '../../hooks'
import { useOrganograma } from '../../organograma/hooks'
import { rotuloSemana, segundaDe } from '../../programacao/semana'
import { useDadosFila, useOrdenarFila } from '../hooks'
import { filaParaGravar, filasDasEquipes, type TarefaDaFila } from '../ordem'
import { FilaDaEquipe } from './FilaDaEquipe'

type Mostrar = 'com' | 'todas'

const SEM_FILA: TarefaDaFila[] = []

export function PaginaFila(): ReactNode {
  const { obraId } = useCurrentScope()
  const [hoje] = useState(hojeLocalISO)
  const inicio = segundaDe(hoje)
  const dados = useDadosFila(obraId, inicio)
  const org = useOrganograma(obraId)
  const frentes = useFrentes(obraId)
  const ordenar = useOrdenarFila()
  const permissao = usePermissao('acompanhamento')
  const [frente, setFrente] = useState<string | null>(null)
  const [encarregado, setEncarregado] = useState<string | null>(null)
  const [mostrar, setMostrar] = useState<Mostrar>('com')
  const [anuncio, setAnuncio] = useState('')
  const [aberta] = useState(Date.now)
  // o "agora" dos prazos anda com a releitura (a cada minuto)
  const agora = Math.max(dados.dataUpdatedAt, aberta)

  const filas = useMemo(
    () =>
      dados.data
        ? filasDasEquipes(
            dados.data.demandas,
            dados.data.trechos,
            dados.data.posicoes,
            dados.data.semana?.inicio ?? null
          )
        : new Map<string, TarefaDaFila[]>(),
    [dados.data]
  )

  const nomeFrente = useMemo(
    () => new Map((frentes.data ?? []).map((f) => [f.id, f.nome])),
    [frentes.data]
  )
  const encarregados = useMemo(
    () => new Map((org.data?.encarregados ?? []).map((e) => [e.id, e.apelido || e.nome])),
    [org.data]
  )
  const equipes = useMemo(
    () => (org.data?.equipes ?? []).filter((e) => e.ativo || filas.has(e.id)),
    [org.data, filas]
  )
  const visiveis = equipes.filter(
    (e) =>
      (!frente || e.frente_id === frente) &&
      (!encarregado || e.encarregado_id === encarregado) &&
      (mostrar === 'todas' || (filas.get(e.id)?.length ?? 0) > 0)
  )

  const opcoesFrente = [...new Set(equipes.map((e) => e.frente_id).filter(Boolean))]
    .map((id) => ({ valor: id!, rotulo: nomeFrente.get(id!) ?? 'Tipo sem nome' }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
  const opcoesEncarregado = [...new Set(equipes.map((e) => e.encarregado_id).filter(Boolean))]
    .map((id) => ({ valor: id!, rotulo: encarregados.get(id!) ?? 'Encarregado' }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))

  const tarefas = visiveis.flatMap((e) => filas.get(e.id) ?? SEM_FILA)
  const nDemandas = tarefas.filter((t) => t.tipo === 'demanda').length
  const vencidas = tarefas.filter((t) => Number.isFinite(t.prazo) && t.prazo < agora).length
  const semTarefa = visiveis.filter((e) => !(filas.get(e.id)?.length ?? 0)).length
  const semana = dados.data?.semana ?? null

  const gravar = (equipeId: string, fila: TarefaDaFila[]): void => {
    if (!obraId) return
    ordenar.mutate(
      { obraId, equipeId, tarefas: filaParaGravar(fila) },
      { onError: (e) => toast.error(`Não foi possível gravar a ordem. ${e.message}`) }
    )
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Fila das equipes"
        subtitle="O que cada equipe tem para fazer, na ordem em que aparece no app. Arraste para mudar a prioridade; o que a equipe conclui sai da fila."
      />
      <BarraFiltros
        aoLimpar={
          frente || encarregado || mostrar !== 'com'
            ? () => {
                setFrente(null)
                setEncarregado(null)
                setMostrar('com')
              }
            : null
        }
      >
        <FiltroUnico
          rotulo="Tipo de equipe"
          opcoes={opcoesFrente}
          valor={frente}
          aoMudar={setFrente}
        />
        <FiltroUnico
          rotulo="Encarregado"
          opcoes={opcoesEncarregado}
          valor={encarregado}
          aoMudar={setEncarregado}
        />
        <Segmentado
          rotulo="Equipes"
          tamanho="sm"
          valor={mostrar}
          aoMudar={setMostrar}
          opcoes={[
            { valor: 'com', rotulo: 'Com tarefas' },
            { valor: 'todas', rotulo: 'Todas' }
          ]}
        />
        <span className="ml-auto">
          <EstadoGravacao gravacoes={[ordenar]} />
        </span>
      </BarraFiltros>

      <span role="status" aria-live="polite" className="sr-only">
        {anuncio}
      </span>

      <div className="min-h-0 flex-1 overflow-auto">
        <EstadoConsulta
          consulta={{
            isLoading: dados.isLoading || org.isLoading,
            error: dados.error ?? org.error,
            refetch: () => {
              void dados.refetch()
              void org.refetch()
            }
          }}
          oQue="a fila das equipes"
          className="m-5"
        >
          <FaixaIndicadores rotulo="Resumo da fila" className="rounded-none border-x-0 border-t-0">
            <Indicador tamanho="sm" rotulo="Tarefas na fila" valor={tarefas.length}>
              {contar(visiveis.length - semTarefa, 'equipe com tarefa', 'equipes com tarefa')}
            </Indicador>
            <Indicador tamanho="sm" rotulo="Itens de demanda" valor={nDemandas} />
            <Indicador tamanho="sm" rotulo="Trechos programados" valor={tarefas.length - nDemandas}>
              {semana ? `Semana de ${rotuloSemana(semana.inicio)}` : 'Semana sem programação'}
            </Indicador>
            <Indicador
              tamanho="sm"
              rotulo="Vencidas"
              valor={vencidas}
              tom={vencidas ? 'danger' : 'neutro'}
            />
          </FaixaIndicadores>

          {visiveis.length === 0 ? (
            <p className="m-5 text-sm text-text-muted">
              {equipes.length === 0
                ? 'A obra ainda não tem equipes no organograma.'
                : 'Nenhuma equipe com tarefa por fazer neste filtro.'}
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-start gap-4 p-5">
              {visiveis.map((e) => {
                const fila = filas.get(e.id) ?? SEM_FILA
                const enc = e.encarregado_id ? encarregados.get(e.encarregado_id) : null
                const tipo = e.frente_id ? nomeFrente.get(e.frente_id) : null
                return (
                  <FilaDaEquipe
                    key={e.id}
                    nome={e.nome}
                    nota={[tipo, enc].filter(Boolean).join(' · ') || null}
                    fila={fila}
                    agora={agora}
                    podeOrdenar={permissao.edita}
                    motivo={permissao.motivo}
                    aoOrdenar={(nova) => gravar(e.id, nova)}
                    aoAnunciar={setAnuncio}
                  />
                )
              })}
            </div>
          )}
        </EstadoConsulta>
      </div>
    </div>
  )
}
