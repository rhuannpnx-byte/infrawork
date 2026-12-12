import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useOrigem } from '@/lib/voltar'
import { ArrowLeft, Camera, CloudRain, Plus, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated } from '@/core/auth/SessionStore'
import { PickerSheet } from '@/features/common/PickerSheet'
import { useCatalogo, useEixos, useLancamentosDoPeriodo, useProgramacao } from '@/core/db/daos'
import { refreshAllCatalogs } from '@/core/sync/catalogSync'
import { SeloEnvio } from '@/features/common/SyncStatusIndicator'
import { useProducaoStore, type ApontamentoDraft } from '@/features/producao/producaoStore'
import { ServicoFormSheet } from '@/features/producao/ServicoFormSheet'
import { excluirApontamento, saveProducaoSession } from '@/features/producao/producaoRepo'
import type { LocalDto, ModoMedicao, ServicoDto } from '@/types/dtos'
import { resumoDoLancamento } from '@/features/producao/resumo'
import { formatBR, formatNumero } from '@/lib/datas'
import {
  modoDoServico,
  nomeNaFrente,
  obraComFrentes,
  servicosLancaveis,
} from '@/lib/frentes'
import { formatarQuantidade } from '@/lib/medida'
import { contar } from '@/lib/texto'
import { paraProducao } from '@/lib/equipes'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { ligarProducoesAoItem } from '@/features/demandas/demandaRepo'
import { sugestaoDaDemanda } from '@/features/demandas/sessaoDaDemanda'
import { BannerDaDemanda } from '@/features/demandas/BannerDaDemanda'
import { BannerDaProgramacao } from '@/features/programacao/BannerDaProgramacao'
import {
  juntarLancamentos,
  lancamentosDaSessao,
  sugestaoDaProgramacao,
} from '@/features/programacao/sessaoDaProgramacao'

const FORMA_CURTA: Record<ModoMedicao, string | null> = {
  quantidade: null,
  extensao: 'extensão',
  extensao_largura: 'extensão × largura',
  dimensoes: 'C × L × E',
  contagem: 'contagem',
}

/**
 * Sessão de produção: os lançamentos do dia (um por serviço; na medida por lado, um por lado).
 *
 * - "Adicionar serviço" → serviços da obra lançados na Produção (os de viagens ficam no módulo Viagens); na obra com
 *   frentes, só os da frente da sessão
 * - Cada lançamento abre o `ServicoFormSheet` (guiado pela parametrização e pela forma de medir do serviço)
 * - "Finalizar sessão" grava na fila e tenta enviar na hora
 * - sessão aberta pelo "Lançar a produção" de um item de demanda: abre o formulário do serviço do item (quando ele
 *   pede um), com o local, o km e o lado do item,
 *   e ao finalizar os lançamentos ficam ligados ao item (e a tela volta para ele)
 * - sessão aberta pelo "Lançar aqui" de um item da programação semanal: o formulário vem com o local, o lado e o km
 *   onde a execução parou (contando os lançamentos desta sessão), e ao finalizar a tela volta para a semana
 */
export function ProducaoSessionRoute() {
  const authed = useIsAuthenticated()
  const navigate = useNavigate()
  const origem = useOrigem()

  const store = useProducaoStore()
  const catalogo = useCatalogo(store.obraId)
  const eixos = useEixos(store.obraId)
  const frente = (catalogo?.frentes ?? []).find((f) => f.id === store.frenteId) ?? null
  const comFrentes = obraComFrentes(catalogo)
  const servicos = servicosLancaveis(catalogo, comFrentes ? frente : null)
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  // sessão da programação: o item como está na programação guardada (o executado mais novo) e os lançamentos da semana
  const prog = store.programacao
  const programacaoGuardada = useProgramacao(prog?.obraId)
  const doPeriodo = useLancamentosDoPeriodo(prog?.obraId, prog?.semanaInicio, prog?.semanaFim)
  const itemProgramado =
    programacaoGuardada?.semanas.flatMap((x) => x.itens).find((i) => i.id === prog?.itemId) ??
    prog?.item ??
    null

  const [showServicoPicker, setShowServicoPicker] = useState(false)
  const [editingServico, setEditingServico] = useState<ServicoDto | null>(null)
  const [editingDraft, setEditingDraft] = useState<ApontamentoDraft | null>(null)
  const [finalizing, setFinalizing] = useState(false)
  const [finalizeError, setFinalizeError] = useState<string | null>(null)
  // finalizou e está saindo: o rascunho já foi limpo, e a tela não pode mandar para a lista por cima da navegação
  // para o item da demanda
  const saindo = useRef(false)
  // sessão de um item de demanda que pede um serviço: o formulário dele abre sozinho, uma vez
  const abriuDaDemanda = useRef(false)
  const servicoDaDemanda = store.demanda?.servicoId
    ? (servicos.find((s) => s.id === store.demanda!.servicoId) ?? null)
    : null
  const semItens = store.itens.length === 0
  useEffect(() => {
    if (abriuDaDemanda.current || !servicoDaDemanda || !semItens) return
    abriuDaDemanda.current = true
    setEditingServico(servicoDaDemanda)
  }, [servicoDaDemanda, semItens])

  if (!authed) return <Navigate to="/login" replace />
  // Se o usuário entrou direto em /producao/session sem store, manda pra LISTA
  // (que é o ponto canônico). De lá ele pode criar nova OU continuar uma existente.
  if (store.obraId == null) return saindo.current ? null : <Navigate to="/producao" replace />

  async function handleFinalize() {
    setFinalizing(true)
    setFinalizeError(null)
    try {
      const demanda = store.demanda
      await saveProducaoSession(store)
      // sessão de uma demanda: os lançamentos dela ficam ligados ao item (vão depois da produção)
      if (demanda) await ligarProducoesAoItem(demanda.obraId, demanda.itemId, demanda.producaoIds)
      const daProgramacao = !!store.programacao
      saindo.current = true
      store.reset()
      // Volta pra lista (ou para o item da demanda, ou para a semana da programação); o usuário vê a sessão dele já
      // listada.
      const destino = demanda
        ? `/demandas/${demanda.itemId}`
        : daProgramacao
          ? '/programacao'
          : '/producao'
      // aberta pela própria tela de destino: volta no histórico (não sobra tela repetida na pilha)
      if (origem === destino) navigate(-1)
      else navigate(destino, { replace: true })
    } catch (e) {
      setFinalizeError(
        e instanceof Error ? e.message : 'Não foi possível gravar a sessão. Tente de novo.',
      )
    } finally {
      setFinalizing(false)
    }
  }

  const totalServicos = servicos.length
  // A seta volta para a tela de onde a sessão foi aberta: o item da demanda, a semana da programação ou a lista.
  // O rascunho fica guardado; quem volta ao item e toca em "Lançar a produção" continua de onde parou.
  const telaDeOrigem = store.demanda
    ? `/demandas/${store.demanda.itemId}`
    : store.programacao
      ? '/programacao'
      : '/producao'
  const voltar = () =>
    origem === telaDeOrigem ? navigate(-1) : navigate(telaDeOrigem, { replace: true })

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      {/* Top bar — Voltar vai para a tela de origem, não para o Setup. Setup é só para criar nova. */}
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <div className="flex items-center gap-2 px-2 py-2">
          <Button variant="ghost" size="icon" onClick={voltar} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-on-surface">
              {store.frenteNome ?? 'Sessão de produção'}
            </h1>
            {/* a data e a contagem primeiro: o fim da linha é o que o corte esconde em tela estreita */}
            <p className="truncate text-xs text-on-surface-dim">
              {[
                formatBR(store.dt),
                contar(store.itens.length, 'lançamento', 'lançamentos'),
                store.equipamentoApelido,
                store.encarregadoNome,
                store.equipeNome,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
      </header>

      {store.demanda && (
        <div className="mx-auto w-full max-w-2xl px-4 pt-3">
          <BannerDaDemanda demanda={store.demanda} />
        </div>
      )}
      {!store.demanda && store.programacao && (
        <div className="mx-auto w-full max-w-2xl px-4 pt-3">
          <BannerDaProgramacao programacao={store.programacao} />
        </div>
      )}

      {/* Lista de itens (ou estado vazio) */}
      <div className="flex flex-1 flex-col overflow-y-auto">
        {store.itens.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-8 pb-28">
            <div className="text-center">
              <p className="font-medium text-on-surface">Nenhum serviço lançado ainda</p>
              <p className="mt-2 text-sm text-on-surface-dim">
                Toque em "Adicionar serviço" para começar.
              </p>
            </div>
          </div>
        ) : (
          <ul className="mx-auto w-full max-w-2xl space-y-3 p-4">
            {store.itens.map((item) => {
              const local = locais.find((l) => l.id === item.localId) ?? null
              const nome = nomeNaFrente(item.servico, frente)
              return (
                <li key={item.id}>
                  <ApontamentoCard
                    item={item}
                    nome={nome}
                    local={local}
                    onClick={() => {
                      setEditingServico(item.servico)
                      setEditingDraft(item)
                    }}
                    onFoto={() =>
                      navigate('/fotos/capture', {
                        state: {
                          foto: {
                            producaoId: item.id,
                            servicoId: item.servico.id,
                            servicoNome: nome,
                            encarregadoId: store.encarregadoId,
                            encarregadoNome: store.encarregadoNome,
                            equipeId: store.equipeId,
                            equipeNome: store.equipeNome,
                            localId: local?.tipo === 'eixo' ? local.id : null,
                            posicaoM: local?.tipo === 'eixo' ? item.posicaoInicioM : null,
                            ladoNome: item.ladoNome ?? null,
                          } satisfies ContextoFoto,
                        },
                      })
                    }
                    onDelete={() => {
                      if (!window.confirm(`Excluir o lançamento de ${nome}?`)) return
                      store.removeItem(item.id)
                      // já gravado (sessão reaberta): sai da fila ou vira exclusão no servidor
                      void excluirApontamento(item.id)
                    }}
                  />
                </li>
              )
            })}
            {/* Espaço pro FAB não tampar o último card */}
            <li className="h-24" />
          </ul>
        )}
      </div>

      {/* FAB */}
      <button
        type="button"
        onClick={() => setShowServicoPicker(true)}
        className={
          store.itens.length > 0
            ? 'fixed bottom-28 right-4 z-20 inline-flex min-h-[48px] items-center gap-2 rounded-md bg-accent px-5 font-semibold text-accent-fg shadow-flutuante hover:bg-accent-dark active:bg-accent-dark'
            : 'fixed bottom-6 right-4 z-20 inline-flex min-h-[48px] items-center gap-2 rounded-md bg-accent px-5 font-semibold text-accent-fg shadow-flutuante hover:bg-accent-dark active:bg-accent-dark'
        }
      >
        <Plus className="h-5 w-5" />
        Adicionar serviço
      </button>

      {/* Bottom action */}
      {store.itens.length > 0 && (
        <div className="sticky bottom-0 space-y-2 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
          {finalizeError && (
            <p role="alert" className="text-center text-sm text-bad">
              {finalizeError}
            </p>
          )}
          <Button
            variant="primary"
            size="lg"
            disabled={finalizing}
            onClick={handleFinalize}
            className="w-full"
          >
            {finalizing ? 'Salvando…' : `Finalizar sessão (${store.itens.length})`}
          </Button>
        </div>
      )}

      {showServicoPicker && (
        <PickerSheet
          open
          title="Selecionar serviço"
          items={servicos}
          label={(s) => `${s.codigo} ${nomeNaFrente(s, frente)}`}
          sublabel={(s) =>
            [
              s.unidade ?? '—',
              FORMA_CURTA[modoDoServico(s)],
              s.controla_material ? `material: ${s.material?.nome ?? '?'}` : null,
              s.exige_local ? 'local obrigatório' : null,
            ]
              .filter(Boolean)
              .join(' · ')
          }
          onPick={(s) => {
            setShowServicoPicker(false)
            setEditingServico(s)
            setEditingDraft(null)
          }}
          onDismiss={() => setShowServicoPicker(false)}
          searchHint="Buscar serviço"
          emptyMessage={
            totalServicos === 0
              ? frente
                ? `Nenhum serviço na frente ${frente.nome}.`
                : `Nenhum serviço lançado por quantidade na obra ${store.obraCodigo}.`
              : 'Nenhum serviço encontrado'
          }
          emptyAction={
            totalServicos === 0
              ? { label: 'Sincronizar agora', onClick: () => void refreshAllCatalogs() }
              : undefined
          }
        />
      )}

      {editingServico && (
        <ServicoFormSheet
          servico={editingServico}
          locais={locais}
          initial={editingDraft}
          frente={frente}
          eixos={eixos ?? []}
          sugestao={
            editingDraft
              ? null
              : store.demanda
                ? sugestaoDaDemanda(store.demanda, locais)
                : prog && itemProgramado
                  ? sugestaoDaProgramacao(
                      prog,
                      itemProgramado,
                      locais,
                      juntarLancamentos(doPeriodo ?? [], lancamentosDaSessao(store, store.itens)),
                    )
                  : null
          }
          onSave={(drafts) => {
            for (const d of drafts)
              store.addOrUpdateItem({ ...d, syncStatus: undefined, failureReason: null })
            setEditingServico(null)
            setEditingDraft(null)
          }}
          onDismiss={() => {
            setEditingServico(null)
            setEditingDraft(null)
          }}
        />
      )}
    </main>
  )
}

// ----------------------------------------------------------------------------
//  Card de lançamento
// ----------------------------------------------------------------------------

function ApontamentoCard({
  item,
  nome,
  local,
  onClick,
  onFoto,
  onDelete,
}: {
  item: ApontamentoDraft
  nome: string
  local: LocalDto | null
  onClick: () => void
  onFoto: () => void
  onDelete: () => void
}) {
  const tags = [
    item.servico.controla_material && item.materialQtd != null
      ? `${formatNumero(item.materialQtd)} ${item.servico.material?.unidade ?? ''} ${item.servico.material?.nome ?? ''}`.trim()
      : null,
    ...resumoDoLancamento(item, local),
  ].filter((x): x is string => x != null)
  const medida = modoDoServico(item.servico) !== 'quantidade'

  return (
    <div className="card-surface flex items-stretch overflow-hidden" data-testid="lancamento">
      <button type="button" onClick={onClick} className="min-w-0 flex-1 p-4 text-left">
        {/* o nome inteiro na primeira linha; a situação do envio ao lado da quantidade */}
        <p className="font-medium text-on-surface">{nome}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {item.qtd != null && (
            <span className="tabular text-lg font-semibold text-accent" data-quantidade={item.qtd}>
              {medida ? formatarQuantidade(item.qtd) : formatNumero(item.qtd)}{' '}
              {item.servico.unidade ?? ''}
            </span>
          )}
          {item.chuva && (
            <span className="selo bg-info/10 text-info">
              <CloudRain className="h-3 w-3" aria-hidden />
              Chuva
            </span>
          )}
          <Situacao item={item} />
        </div>
        {tags.length > 0 && <p className="mt-1 text-xs text-on-surface-dim">{tags.join(' · ')}</p>}
        {item.syncStatus === 'REJEITADA' && item.failureReason ? (
          <p className="mt-2 rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
            Motivo: {item.failureReason}
            <span className="block">Toque para corrigir.</span>
          </p>
        ) : null}
      </button>
      <button
        type="button"
        onClick={onFoto}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-accent transition-colors hover:bg-accent/10"
        aria-label={`Foto do lançamento de ${nome}`}
      >
        <Camera className="h-5 w-5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="flex w-12 flex-shrink-0 items-center justify-center border-l border-border text-bad transition-colors hover:bg-bad/10"
        aria-label={`Excluir o lançamento de ${nome}`}
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  )
}

function Situacao({ item }: { item: ApontamentoDraft }) {
  return item.syncStatus ? <SeloEnvio status={item.syncStatus} /> : null
}
