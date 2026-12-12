import { useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useObra } from '@/core/db/daos'
import type { OutDemanda } from '@/core/db/entities'
import { quandoGuardado } from '@/core/offline/pacotes'
import { sincronizarDemandas } from '@/core/sync/demandaListaSync'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PickerField } from '@/features/common/fields'
import { SeloEnvio, SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { RecusaDemanda as Recusa } from '@/features/demandas/RecusaDemanda'
import { SEM_FILTRO, useFiltrosDemandas } from '@/features/demandas/filtrosStore'
import { PrazoSelo } from '@/features/demandas/PrazoSelo'
import {
  NOME_DA_SITUACAO,
  dataHora,
  gruposDosItens,
  grupoDoItem,
  oQueFazer,
  ondeFica,
  ordenarEncerrados,
  ordenarPorPrazo,
  passaNoFiltro,
  pendente,
  prazoRelativo,
  resumoDasDemandas,
  rotuloDoItem,
  type ItemNoAparelho,
} from '@/features/demandas/regras'
import { useAgora, useDemandasDaObra, useRenovarDemandas } from '@/features/demandas/useDemandas'
import {
  inicioDoDia,
  oQueFaltaParaConcluir,
  resumoDosConcluidos,
  textoDosConcluidos,
} from '@/features/tarefas/regras'
import { cn } from '@/lib/cn'
import { obraComOrganograma, producaoLancadaFora } from '@/lib/equipes'
import { contar } from '@/lib/texto'
import { useVoltar } from '@/lib/voltar'

/**
 * Demandas do cliente: os itens pendentes da obra pelo prazo (o vencido em cima), com o tipo e o número, o que fazer,
 * onde, e a contagem regressiva; filtro por grupo/equipe e por tipo (cada um abre uma folha); embaixo, os atendidos e
 * os cancelados dos últimos 7 dias. O que foi feito no aparelho e ainda não chegou ao servidor aparece na hora, com o
 * selo do envio; o envio recusado aparece em cima, com o motivo. Funciona sem internet (a lista e as fotos de
 * evidência ficam no aparelho).
 *
 * Na obra montada pelo organograma a lista é só o que falta fazer: o que foi concluído sai dela e vira o contador
 * "Enviados hoje"; o filtro só aparece quando há o que escolher (a conta de uma equipe só não vê nenhum).
 */
export function DemandasListRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const voltarParaAEntrada = useVoltar('/')
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const organograma = obraComOrganograma(catalogo)
  const { online } = useSyncStatus()
  const { lista, itens, registros, lendo } = useDemandasDaObra(obraId)
  const agora = useAgora()
  useRenovarDemandas(obraId)
  const filtros = useFiltrosDemandas((s) => (obraId ? s.porObra[obraId] : null)) ?? SEM_FILTRO
  const definir = useFiltrosDemandas((s) => s.definir)
  const [picker, setPicker] = useState<'grupo' | 'tipo' | null>(null)
  const [atualizando, setAtualizando] = useState(false)

  const pendentes = useMemo(
    () => ordenarPorPrazo(itens.filter((x) => pendente(x.situacao) && passaNoFiltro(x.item, filtros))),
    [itens, filtros],
  )
  const encerrados = useMemo(
    () =>
      ordenarEncerrados(itens.filter((x) => !pendente(x.situacao) && passaNoFiltro(x.item, filtros))),
    [itens, filtros],
  )
  // recusas: as dos itens da lista e as de itens que já saíram dela
  const naLista = new Set(itens.map((x) => x.item.id))
  const recusasFora = ultimaRecusaPorItem(registros.filter((r) => !naLista.has(r.itemId)))
  const recusados = itens.filter((x) => x.recusa)
  const resumo = resumoDasDemandas(itens, agora)
  const grupos = gruposDosItens(itens.map((x) => x.item))
  const tipos = lista?.tipos ?? []
  const nomeTipo = tipos.find((t) => t.id === filtros.tipo)?.nome ?? null
  const nomeGrupo = grupos.find((g) => g.valor === filtros.grupo)?.nome ?? null
  // o filtro com uma opção só não ajuda ninguém (fica à vista quando já está em uso, para poder limpar)
  const filtraGrupo = !organograma || grupos.length > 1 || !!filtros.grupo
  const filtraTipo = !organograma || tipos.length > 1 || !!filtros.tipo
  const concluidos = organograma ? textoDosConcluidos(resumoDosConcluidos(registros, inicioDoDia())) : null
  const lancaProducao = !producaoLancadaFora(catalogo)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  async function atualizar() {
    if (!obraId) return
    setAtualizando(true)
    try {
      await sincronizarDemandas(obraId)
    } catch {
      /* sem rede: a lista guardada continua */
    } finally {
      setAtualizando(false)
    }
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={voltarParaAEntrada} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-on-surface">Demandas</h1>
            <p className="tabular truncate text-xs text-on-surface-dim">
              {[
                obra?.codigo,
                contar(resumo.pendentes, 'pendente', 'pendentes'),
                resumo.vencidos ? contar(resumo.vencidos, 'vencido', 'vencidos') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void atualizar()}
            disabled={!online || atualizando}
            aria-label="Atualizar a lista"
            title={!online ? 'Sem internet: a lista guardada continua valendo' : undefined}
          >
            <RefreshCw className={cn('h-5 w-5', atualizando && 'animate-spin')} aria-hidden />
          </Button>
          <SyncStatusIndicator />
        </div>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 pb-8">
        <p className="tabular text-xs text-on-surface-dim" data-testid="lista-de-quando">
          {lista
            ? `Lista de ${quandoGuardado(lista.fetchedAt)}${atualizando ? ' · atualizando…' : ''}${online ? '' : ' · sem internet'}`
            : lendo
              ? 'Lendo…'
              : 'A lista ainda não foi baixada. Conecte-se à internet uma vez.'}
        </p>

        {(filtraGrupo || filtraTipo) && (
          <div className={cn('grid gap-3', filtraGrupo && filtraTipo && 'grid-cols-2')}>
            {filtraGrupo && (
              <PickerField
                label={organograma ? 'Equipe' : 'Grupo / equipe'}
                value={nomeGrupo ?? (organograma ? 'Todas' : 'Todos')}
                onClick={() => setPicker('grupo')}
                opcional={!filtros.grupo}
              />
            )}
            {filtraTipo && (
              <PickerField
                label="Tipo"
                value={nomeTipo ?? 'Todos'}
                onClick={() => setPicker('tipo')}
                opcional={!filtros.tipo}
              />
            )}
          </div>
        )}

        {(recusados.length > 0 || recusasFora.length > 0) && (
          <section aria-labelledby="recusados">
            <h2 id="recusados" className="rotulo text-bad">
              Recusados pelo servidor
            </h2>
            <ul className="mt-2 space-y-2">
              {recusados.map((x) => (
                <li key={x.recusa!.id}>
                  <Recusa
                    registro={x.recusa!}
                    onAbrir={() => navigate(`/demandas/${x.item.id}`, { state: { origem: '/demandas' } })}
                  />
                </li>
              ))}
              {recusasFora.map((r) => (
                <li key={r.id}>
                  <Recusa registro={r} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="pendentes">
          <h2 id="pendentes" className="rotulo">
            {organograma ? 'Para fazer' : 'Pendentes'}
            {filtros.grupo || filtros.tipo ? ' (filtrados)' : ''} · {pendentes.length}
          </h2>
          {pendentes.length === 0 ? (
            <p className="mt-2 text-sm text-on-surface-dim">
              {lendo
                ? 'Lendo…'
                : filtros.grupo || filtros.tipo
                  ? 'Nenhum item pendente com estes filtros.'
                  : organograma
                    ? 'Nada para fazer agora.'
                    : 'Nenhum item pendente. Bom trabalho.'}
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {pendentes.map((x) => (
                <li key={x.item.id}>
                  <CartaoDoItem
                    x={x}
                    agora={agora}
                    tarefa={organograma ? { lancaProducao } : null}
                    onClick={() => navigate(`/demandas/${x.item.id}`, { state: { origem: '/demandas' } })}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        {concluidos && (
          <p className="tabular border-t border-border pt-3 text-sm text-on-surface-dim" data-testid="enviados-hoje">
            {concluidos}
          </p>
        )}

        {!organograma && encerrados.length > 0 && (
          <section aria-labelledby="encerrados">
            <h2 id="encerrados" className="rotulo">
              Atendidos nos últimos 7 dias · {encerrados.length}
            </h2>
            <ul className="mt-2 space-y-2">
              {encerrados.map((x) => (
                <li key={x.item.id}>
                  <CartaoDoItem x={x} agora={agora} onClick={() => navigate(`/demandas/${x.item.id}`, { state: { origem: '/demandas' } })} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {picker === 'grupo' && (
        <PickerSheet
          open
          title={organograma ? 'Equipe' : 'Grupo / equipe'}
          items={[
            { valor: null as string | null, nome: organograma ? 'Todas' : 'Todos', n: itens.length },
            ...grupos,
          ]}
          label={(g) => g.nome}
          sublabel={(g) => contar(g.n, 'item', 'itens')}
          onPick={(g) => {
            definir(obraId, { grupo: g.valor })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar grupo ou equipe"
          emptyMessage="Nenhum grupo"
        />
      )}
      {picker === 'tipo' && (
        <PickerSheet
          open
          title="Tipo de demanda"
          items={[{ id: null as string | null, nome: 'Todos', descricao: null, prazo_horas: null }, ...tipos]}
          label={(t) => t.nome}
          sublabel={(t) =>
            [t.descricao, t.prazo_horas ? `prazo ${t.prazo_horas} h` : null].filter(Boolean).join(' · ') ||
            null
          }
          onPick={(t) => {
            definir(obraId, { tipo: t.id })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar tipo"
          emptyMessage="A obra não tem tipos de demanda"
        />
      )}
    </main>
  )
}

/** A recusa mais recente de cada item. */
function ultimaRecusaPorItem(registros: OutDemanda[]): OutDemanda[] {
  const por = new Map<string, OutDemanda>()
  for (const r of registros)
    if (r.syncStatus === 'REJEITADA' && (!por.has(r.itemId) || r.capturedAt > por.get(r.itemId)!.capturedAt))
      por.set(r.itemId, r)
  return [...por.values()]
}

function CartaoDoItem({
  x,
  agora,
  tarefa,
  onClick,
}: {
  x: ItemNoAparelho
  agora: number
  /** obra montada pelo organograma: o cartão diz o que falta na tarefa já começada, em vez da situação */
  tarefa?: { lancaProducao: boolean } | null
  onClick: () => void
}) {
  const i = x.item
  const aberto = pendente(x.situacao)
  const comecada = !!tarefa && (x.producoesLigadas > 0 || x.fotosCorrecao.total > 0)
  const falta = comecada
    ? oQueFaltaParaConcluir({
        producoes: x.producoesLigadas,
        fotos: x.fotosCorrecao.total,
        lancaProducao: tarefa.lancaProducao,
      })
    : null
  const prazo = prazoRelativo(i.prazo_em, agora)
  const grupo = grupoDoItem(i)
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="item-demanda"
      data-item={i.id}
      data-situacao={x.situacao}
      className={cn(
        'card-surface flex w-full items-start gap-3 p-3 text-left active:bg-bg-elevated',
        aberto && prazo.tom === 'vencido' && 'border-bad/60',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="rotulo tabular text-on-surface">{rotuloDoItem(i)}</p>
          {aberto ? (
            <PrazoSelo prazo={prazo} />
          ) : (
            <span
              className={cn(
                'selo flex-shrink-0',
                x.situacao === 'cancelado' ? 'bg-bad/15 text-bad' : 'bg-ok/15 text-ok',
              )}
            >
              {NOME_DA_SITUACAO[x.situacao]}
            </span>
          )}
        </div>
        <p className="mt-1 font-medium text-on-surface">{oQueFazer(i) ?? 'Sem descrição'}</p>
        <p className="text-sm text-on-surface-dim">{ondeFica(i) ?? 'Local não informado'}</p>
        {(grupo || i.servico_nome) && (
          <p className="text-xs text-on-surface-dim">
            {[i.servico_nome, grupo].filter(Boolean).join(' · ')}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {x.situacao === 'em_atendimento' && !tarefa && (
            <span className="selo bg-info/15 text-info">{NOME_DA_SITUACAO.em_atendimento}</span>
          )}
          {comecada && (
            <span className={cn('selo', falta ? 'bg-info/15 text-info' : 'bg-ok/15 text-ok')} data-testid="andamento">
              {falta ?? 'Pronto para concluir'}
            </span>
          )}
          {!aberto && x.atendidoEm && (
            <span className="tabular text-xs text-on-surface-dim">
              {x.situacao === 'cancelado' ? 'em' : 'Atendido em'} {dataHora(x.atendidoEm)}
            </span>
          )}
          {x.aguardandoEnvio > 0 && <SeloEnvio status="PENDING" />}
          {x.fotosCorrecao.total > 0 && !tarefa && (
            <span className="text-xs text-on-surface-dim">
              {contar(x.fotosCorrecao.total, 'foto', 'fotos')} da correção
            </span>
          )}
          {x.recusa && <span className="selo bg-bad/15 text-bad">Recusado</span>}
        </div>
        {x.situacao === 'cancelado' && x.obs && (
          <p className="mt-1 text-xs text-bad">Motivo: {x.obs}</p>
        )}
      </div>
      <ChevronRight className="mt-1 h-5 w-5 flex-shrink-0 text-on-surface-muted" aria-hidden />
    </button>
  )
}
