import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { sincronizarDemandas } from '@/core/sync/demandaListaSync'
import { sincronizarProgramacao } from '@/core/sync/programacaoSync'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { RecusaDemanda } from '@/features/demandas/RecusaDemanda'
import { useRenovarDemandas } from '@/features/demandas/useDemandas'
import { EmAndamento } from '@/features/execucao/EmAndamento'
import { useExecucoesDaObra, useRenovarExecucoes } from '@/features/execucao/useExecucao'
import { periodoDaSemana } from '@/features/programacao/regras'
import { useSemanaDaProgramacao } from '@/features/programacao/semanaStore'
import { useRenovarProgramacao } from '@/features/programacao/useProgramacao'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'
import { CartaoDoItem } from '@/routes/demandas/list'
import { CartaoDoTrecho } from '@/routes/programacao/lista'
import type { EntradaDasTarefas } from './useEntrada'

/** As telas abertas pela entrada sabem de onde vieram: a seta delas volta para cá. */
const DA_ENTRADA = { state: { origem: '/' } }

/**
 * A entrada do app na obra montada pelo organograma: "Para fazer", uma lista só com os itens de demanda e os trechos
 * programados da semana, pela ordem do prazo. Tocar abre a tarefa; a tarefa concluída sai da lista e vira o contador
 * "Enviados hoje". O campo "Equipe" só aparece quando a conta vê mais de uma (o encarregado). Funciona sem internet.
 */
export function ParaFazer({
  obraId,
  entrada: e,
  agora,
  hoje,
  online,
  lancaProducao,
  filtrarProgramacao,
}: {
  obraId: string
  entrada: EntradaDasTarefas
  agora: number
  hoje: string
  online: boolean
  /** a produção desta obra é lançada no app (entra no que falta para concluir) */
  lancaProducao: boolean
  /** leva a equipe escolhida aqui para a tela da programação, antes de abrir a semana que vem */
  filtrarProgramacao: (executor: string | null) => void
}) {
  const navigate = useNavigate()
  useRenovarDemandas(obraId)
  useRenovarProgramacao(obraId)
  const definirSemana = useSemanaDaProgramacao((s) => s.definir)
  const [escolhendo, setEscolhendo] = useState(false)
  const [atualizando, setAtualizando] = useState(false)
  const escolheEquipe = e.equipes.length > 1 || !!e.equipe
  // as tarefas iniciadas e ainda não finalizadas sobem para "Em andamento" (a obra que registra o tempo de execução)
  const execucoes = useExecucoesDaObra(obraId)
  useRenovarExecucoes(obraId)
  const emAndamento = (execucoes?.abertas ?? []).filter((x) => !e.equipe || x.equipeId === e.equipe.id)
  const iniciada = (t: { tipo: string; id: string }) =>
    emAndamento.some((x) => (t.tipo === 'demanda' ? x.demandaItemId === t.id : x.programacaoItemId === t.id))
  const tarefas = emAndamento.length ? e.tarefas.filter((t) => !iniciada(t)) : e.tarefas

  async function atualizar() {
    setAtualizando(true)
    // sem rede, ou com uma das duas fora do ar: o que está guardado continua valendo
    await Promise.allSettled([sincronizarDemandas(obraId), sincronizarProgramacao(obraId)])
    setAtualizando(false)
  }

  function abrirProximaSemana() {
    filtrarProgramacao(e.equipe ? `eq:${e.equipe.id}` : null)
    definirSemana(obraId, 'proxima')
    navigate('/programacao', DA_ENTRADA)
  }

  return (
    <section aria-labelledby="para-fazer" className="space-y-3" data-testid="para-fazer">
      {escolheEquipe && (
        <PickerField
          label="Equipe"
          value={e.equipe?.nome ?? 'Todas'}
          onClick={() => setEscolhendo(true)}
          opcional={!e.equipe}
        />
      )}

      {e.recusasFora.length > 0 && (
        <div>
          <h2 className="rotulo text-bad">Recusados pelo servidor</h2>
          <ul className="mt-2 space-y-2">
            {e.recusasFora.map((r) => (
              <li key={r.id}>
                <RecusaDemanda registro={r} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <EmAndamento
        execucoes={emAndamento}
        fimExpediente={execucoes?.fimExpediente ?? '18:00'}
        comEquipe={e.equipes.length > 1}
      />

      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 id="para-fazer" className="rotulo">
            Para fazer{e.equipe ? ' (filtrados)' : ''} · {tarefas.length}
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void atualizar()}
            disabled={!online || atualizando}
            title={!online ? 'Sem internet: a lista guardada continua valendo' : undefined}
            data-testid="atualizar-tarefas"
          >
            <RefreshCw className={cn('h-4 w-4', atualizando && 'animate-spin')} aria-hidden />
            Atualizar
          </Button>
        </div>
        {tarefas.length === 0 ? (
          <div className="mt-1 space-y-2">
            <p className="text-sm text-on-surface-dim" data-testid="nada-para-fazer">
              {e.lendo
                ? 'Lendo…'
                : e.nadaBaixado
                  ? 'As tarefas ainda não foram baixadas. Conecte-se à internet uma vez.'
                  : e.equipe
                    ? `Nada para fazer em ${e.equipe.nome}.`
                    : 'Nada para fazer agora.'}
            </p>
            {e.equipe && (
              <Button variant="outline" onClick={() => e.definirEquipe(null)}>
                Ver todas as equipes
              </Button>
            )}
          </div>
        ) : (
          <ul className="mt-1 space-y-2">
            {tarefas.map((t) => (
              <li key={`${t.tipo}:${t.id}`} data-testid="tarefa" data-tipo={t.tipo}>
                {t.tipo === 'demanda' ? (
                  <CartaoDoItem
                    x={t.demanda}
                    agora={agora}
                    tarefa={{ lancaProducao }}
                    onClick={() => navigate(`/demandas/${t.id}`, DA_ENTRADA)}
                  />
                ) : (
                  <CartaoDoTrecho
                    item={t.trecho}
                    semana={e.semana!}
                    hoje={hoje}
                    producoes={e.fila.producoes.get(t.id) ?? []}
                    fotos={e.fila.fotos.get(t.id) ?? null}
                    lancaProducao={lancaProducao}
                    comExecutor={e.equipes.length > 1}
                    daDemanda={false}
                    recusado={e.trechosRecusados.has(t.id)}
                    onClick={() => navigate(`/programacao/${t.id}`, DA_ENTRADA)}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {e.proximaSemana && (
        <button
          type="button"
          onClick={abrirProximaSemana}
          data-testid="proxima-semana"
          className="flex min-h-touch w-full items-center justify-between gap-2 rounded-md border border-border px-3 text-left text-sm text-on-surface-dim hover:border-border-strong hover:text-on-surface"
        >
          <span className="tabular">
            Próxima semana ({periodoDaSemana(e.proximaSemana.semana)}):{' '}
            {contar(e.proximaSemana.trechos, 'trecho', 'trechos')}
          </span>
          <ChevronRight className="h-4 w-4 flex-shrink-0" aria-hidden />
        </button>
      )}

      {e.enviados && (
        <p
          className="tabular border-t border-border pt-3 text-sm text-on-surface-dim"
          data-testid="enviados-hoje"
        >
          {e.enviados}
        </p>
      )}

      {escolhendo && (
        <PickerSheet
          open
          title="Equipe"
          items={[{ id: null as string | null, nome: 'Todas', n: null as number | null }, ...e.equipes]}
          label={(x) => x.nome}
          sublabel={(x) => (x.n == null ? 'As tarefas de todas as equipes' : contar(x.n, 'tarefa', 'tarefas'))}
          onPick={(x) => {
            e.definirEquipe(x.id ? { id: x.id, nome: x.nome } : null)
            setEscolhendo(false)
          }}
          onDismiss={() => setEscolhendo(false)}
          searchHint="Buscar equipe"
          emptyMessage="Nenhuma equipe com tarefa"
        />
      )}
    </section>
  )
}
