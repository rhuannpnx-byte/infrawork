import { useId, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useObra } from '@/core/db/daos'
import { db } from '@/core/db/dexie'
import type { OutExecucao, OutProducao } from '@/core/db/entities'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { depoisDasFolhas } from '@/features/common/folhaHistorico'
import { VisorDeFoto } from '@/features/demandas/VisorDeFoto'
import { CompartilharFotosSheet } from '@/features/execucao/CompartilharFotosSheet'
import { cancelarExecucao, completarExecucao, finalizarExecucao } from '@/features/execucao/execucaoRepo'
import { FaixaExecucao } from '@/features/execucao/FaixaExecucao'
import {
  comPausaAutomatica,
  duracaoPorExtenso,
  execucaoAberta,
  pausasDaEquipe,
  tempoEfetivoMs,
} from '@/features/execucao/regras'
import { useExecucoesDaObra, useRenovarExecucoes } from '@/features/execucao/useExecucao'
import { deleteFoto } from '@/features/fotos/fotoRepo'
import { rascunhoDoRegistro } from '@/features/producao/producaoRepo'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import { FolhaDeLancamento } from '@/features/tarefas/FolhaDeLancamento'
import { equipeDaTarefa, excluirLancamentoDoTrecho, lancarNaExecucao } from '@/features/tarefas/lancar'
import { PassoFotos, type FotoDaTarefa } from '@/features/tarefas/PassoFotos'
import { LinhaDoLancamento, PassoProducao } from '@/features/tarefas/PassoProducao'
import {
  TEXTO_DO_ENVIO,
  envioDaTarefa,
  linhasDaProducao,
  type LinhaDeProducao,
} from '@/features/tarefas/regras'
import { TelaTarefa } from '@/features/tarefas/TelaTarefa'
import { useMiniaturas } from '@/features/tarefas/useTarefa'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { paraProducao } from '@/lib/equipes'
import { rotuloLocal, textoDaPosicao } from '@/lib/estaca'
import { nomeDoLado, nomeNaFrente, servicosLancaveis } from '@/lib/frentes'
import { contar } from '@/lib/texto'
import { useVoltarParaOrigem } from '@/lib/voltar'
import type { LadoChave } from '@/types/dtos'

type Folha =
  | { tipo: 'lancar'; inicial: OutProducao | null; finalizarDepois: boolean }
  | { tipo: 'lancamentos' }
  | { tipo: 'foto'; foto: FotoDaTarefa }
  | { tipo: 'compartilharFotos' }
  | { tipo: 'finalizar' }

const hora = (iso: string): string =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * A tarefa em andamento iniciada pela equipe sem demanda nem programação ("Lançar produção" › o serviço › Iniciar).
 * Fica aberta até a equipe finalizar: no alto, o cronômetro com Pausar e Retomar; no meio, os lançamentos de produção
 * (quantos forem precisos ao longo do serviço, cada um já começando onde o anterior parou) e as fotos (quantas forem,
 * com o compartilhar só das imagens); embaixo, "Finalizar". Tudo funciona sem internet.
 */
export function TarefaEmAndamentoRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const { execucaoId } = useParams<{ execucaoId: string }>()
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const { online } = useSyncStatus()
  const voltar = useVoltarParaOrigem('/', ['/producao'])
  const faltaId = useId()
  const execucoes = useExecucoesDaObra(obraId)
  useRenovarExecucoes(obraId)
  const local = useLiveQuery(
    async () => (execucaoId ? ((await db.out_execucao.get(execucaoId)) ?? null) : null),
    [execucaoId],
  )
  const producoes = useLiveQuery(
    async () => (execucaoId ? db.out_producao.where('execucaoId').equals(execucaoId).sortBy('capturedAt') : []),
    [execucaoId],
  )
  const fotos = useMiniaturas(
    useLiveQuery(
      async () => (execucaoId ? db.out_foto.where('execucaoId').equals(execucaoId).sortBy('capturedAt') : []),
      [execucaoId],
    ),
  )
  const [folha, setFolha] = useState<Folha | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  if (local === undefined || producoes === undefined || execucoes === undefined || catalogo === undefined || !obra)
    return null

  // a deste aparelho, ou a que o servidor tem aberta (iniciada em outro aparelho)
  const e: OutExecucao | null = local ?? execucoes.abertas.find((x) => x.id === execucaoId) ?? null

  if (!e || e.obraId !== obraId) {
    return (
      <main className="flex min-h-svh flex-col bg-bg-base">
        <header className="border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Button variant="ghost" size="icon" onClick={voltar} aria-label="Voltar">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-base font-semibold text-on-surface">Tarefa</h1>
          </div>
        </header>
        <div className="mx-auto w-full max-w-2xl space-y-3 p-4">
          <p className="text-sm text-on-surface-dim" data-testid="execucao-fora-do-aparelho">
            Esta tarefa não está mais em andamento: já foi finalizada ou cancelada.
          </p>
          <Button variant="outline" className="w-full" onClick={voltar}>
            Voltar
          </Button>
        </div>
      </main>
    )
  }

  const doGrupo = producoes.filter((p) => !p.excluir)
  const linhas = linhasDaProducao([], doGrupo)
  const validas = linhas.filter((l) => l.envio !== 'recusado')
  const porId = new Map(doGrupo.map((p) => [p.id, p]))
  const aguardando =
    linhas.filter((l) => l.envio === 'aguardando').length +
    fotos.filter((f) => f.syncStatus !== 'SYNCED').length +
    (e.syncStatus === 'SYNCED' ? 0 : 1)
  const agora = Date.now()
  const tempos = { ...e, pausas: comPausaAutomatica(e, agora, execucoes.fimExpediente) }
  const resumoDoTempo = [
    `Tempo efetivo ${duracaoPorExtenso(tempoEfetivoMs(tempos, agora, execucoes.fimExpediente))}`,
    pausasDaEquipe(tempos.pausas) > 0 ? contar(pausasDaEquipe(tempos.pausas), 'pausa', 'pausas') : null,
    contar(validas.length, 'lançamento', 'lançamentos'),
    contar(fotos.length, 'foto', 'fotos'),
  ]
    .filter(Boolean)
    .join(' · ')

  // ── encerrada: o resumo do que foi feito
  if (!execucaoAberta(e)) {
    const cancelada = !!e.canceladaEm
    return (
      <main className="flex min-h-svh flex-col bg-bg-base" data-testid="execucao-encerrada">
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 p-6 pt-safe">
          <div className="text-center">
            {!cancelada && <CheckCircle2 className="mx-auto h-12 w-12 text-ok" aria-hidden />}
            <h1 className="mt-2 text-2xl font-bold text-on-surface">
              {cancelada ? 'Tarefa cancelada' : 'Tarefa finalizada'}
            </h1>
            <p className="mt-1 text-base text-on-surface">{e.rotulo}</p>
            <p className="tabular text-sm text-on-surface-dim">
              {[e.equipeNome, e.localTexto, `${hora(e.iniciadaEm)} às ${hora((e.finalizadaEm ?? e.canceladaEm)!)}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {!cancelada && (
            <p className="tabular text-center text-base text-on-surface" data-testid="resumo-da-execucao">
              {resumoDoTempo}
            </p>
          )}
          {e.syncStatus === 'REJEITADA' ? (
            <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
              O servidor recusou o tempo desta tarefa: {e.failureReason ?? 'sem o motivo'}.
            </p>
          ) : (
            <p className="text-center text-sm text-on-surface-dim" role="status" data-testid="envio-da-execucao">
              {TEXTO_DO_ENVIO[envioDaTarefa(aguardando, online)]}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-[48px] px-2" onClick={() => navigate('/', { replace: true })}>
              Voltar ao início
            </Button>
            <Button
              variant="primary"
              className="min-h-[48px] px-2"
              onClick={() => navigate('/producao', { replace: true })}
              data-testid="iniciar-outro"
            >
              Iniciar outro serviço
            </Button>
          </div>
        </div>
      </main>
    )
  }

  const daEquipe = equipeDaTarefa(obra, catalogo, e.equipeId)
  // a tarefa de um equipamento (o trator da roçada): a folha já vem com ele
  const equipe =
    daEquipe && e.equipamentoId && daEquipe.equipamentos.some((x) => x.id === e.equipamentoId)
      ? { ...daEquipe, equipamentos: daEquipe.equipamentos.filter((x) => x.id === e.equipamentoId) }
      : daEquipe
  const servicos = servicosLancaveis(catalogo, equipe?.frente ?? null)
  const servico = servicos.find((s) => s.id === e.servicoId) ?? null
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  const localDaTarefa = e.trechoId ? (locais.find((l) => l.id === e.trechoId) ?? null) : null
  const nomeLado = (lado: LadoChave) => nomeDoLado(localDaTarefa, lado)
  const motivoProducao = !equipe
    ? 'A equipe desta tarefa não lança por este aparelho'
    : !servico
      ? 'A equipe não lança mais este serviço'
      : null
  // o lançamento seguinte começa onde o último parou; o primeiro, no km em que a tarefa foi iniciada
  const ultimo = [...doGrupo].reverse().find((p) => p.posicaoFimM != null && p.localId === e.trechoId) ?? null
  const ondeEsta = ultimo?.posicaoFimM ?? e.posicaoInicioM
  const sugestao =
    localDaTarefa?.tipo === 'eixo'
      ? {
          localId: localDaTarefa.id,
          localNome: rotuloLocal(localDaTarefa),
          estacaInicial: ondeEsta != null ? (textoDaPosicao(localDaTarefa, ondeEsta) ?? '') : '',
        }
      : null

  function abrirLinha(linha: LinhaDeProducao) {
    const registro = porId.get(linha.id)
    if (registro && linha.editavel) setFolha({ tipo: 'lancar', inicial: registro, finalizarDepois: false })
  }

  function fotografar() {
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          // a foto da tarefa não pergunta nada: o serviço, a equipe e o local são os dela
          direta: true,
          servicoId: e!.servicoId,
          servicoNome: e!.servicoNome,
          encarregadoId: equipe?.quem.encarregadoId ?? null,
          encarregadoNome: equipe?.quem.encarregadoNome ?? null,
          equipeId: e!.equipeId,
          equipeNome: e!.equipeNome,
          localId: localDaTarefa?.tipo === 'eixo' ? localDaTarefa.id : null,
          posicaoM: ondeEsta,
          ladoNome: null,
          execucaoId: e!.id,
        } satisfies ContextoFoto,
        origem: `/execucao/${e!.id}`,
      },
    })
  }

  async function finalizar() {
    if (gravando) return
    setErro(null)
    setGravando(true)
    try {
      await finalizarExecucao(e!)
      setFolha(null)
    } catch (x) {
      setErro(x instanceof Error ? x.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      setGravando(false)
    }
  }

  async function cancelar() {
    if (gravando) return
    setErro(null)
    setGravando(true)
    try {
      // as fotos que ainda não subiram saem junto (a tarefa cancelada não deixa nada para trás)
      await db.out_foto
        .where('execucaoId')
        .equals(e!.id)
        .filter((f) => f.syncStatus !== 'SYNCED')
        .delete()
      await cancelarExecucao(e!)
      setFolha(null)
    } catch (x) {
      setErro(x instanceof Error ? x.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      setGravando(false)
    }
  }

  const semProducao = validas.length === 0
  return (
    <>
      <TelaTarefa
        titulo={e.rotulo}
        onVoltar={voltar}
        avisos={
          <>
            <FaixaExecucao execucao={e} fimExpediente={execucoes.fimExpediente} onIniciar={() => undefined} />
            {linhas
              .filter((l) => l.envio === 'recusado')
              .map((l) => (
                <p
                  key={l.id}
                  role="alert"
                  className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad"
                  data-testid="recusa-do-lancamento"
                >
                  O servidor recusou: {l.motivo ?? 'sem o motivo'}. Toque no lançamento para corrigir.
                </p>
              ))}
          </>
        }
        resumo={
          <section aria-label="A tarefa" data-testid="tarefa-em-andamento-resumo">
            <p className="text-base font-semibold leading-snug text-on-surface">
              {servico ? nomeNaFrente(servico, equipe?.frente) : e.rotulo}
            </p>
            <p className="tabular truncate text-sm text-on-surface-dim">
              {[e.equipeNome, e.localTexto ? `começou em ${e.localTexto}` : null, `às ${hora(e.iniciadaEm)}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </section>
        }
        rodape={
          <>
            {erro && (
              <p role="alert" className="mb-2 text-center text-sm text-bad">
                {erro}
              </p>
            )}
            <Button
              variant="primary"
              size="lg"
              className="w-full gap-2"
              onClick={() => setFolha({ tipo: 'finalizar' })}
              disabled={gravando}
              aria-describedby={semProducao ? faltaId : undefined}
              data-testid="finalizar-tarefa"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden />
              Finalizar
            </Button>
            {semProducao && (
              <p id={faltaId} className="mt-1 text-center text-sm text-on-surface-dim" data-testid="falta-para-finalizar">
                Ao finalizar, o app pede a produção do serviço.
              </p>
            )}
          </>
        }
      >
        <PassoProducao
          numero={1}
          atual={semProducao}
          servico={servico ? [nomeNaFrente(servico, equipe?.frente), servico.unidade].filter(Boolean).join(' · ') : null}
          linhas={linhas}
          faltam={[]}
          nomeDoLado={nomeLado}
          onLancar={() => setFolha({ tipo: 'lancar', inicial: null, finalizarDepois: false })}
          motivo={motivoProducao}
          onAbrir={abrirLinha}
          onVerTodos={() => setFolha({ tipo: 'lancamentos' })}
        />
        <PassoFotos
          numero={2}
          atual={!semProducao && fotos.length === 0}
          fotos={fotos}
          doServidor={0}
          onFoto={fotografar}
          onAbrir={(foto) => setFolha({ tipo: 'foto', foto })}
          onCompartilhar={() => setFolha({ tipo: 'compartilharFotos' })}
        />
      </TelaTarefa>

      {folha?.tipo === 'finalizar' && (
        <FolhaDaTarefa titulo="Finalizar a tarefa" onDismiss={() => setFolha(null)} testId="finalizar-sheet">
          <p className="tabular text-base text-on-surface" data-testid="resumo-para-finalizar">
            {resumoDoTempo}
          </p>
          {semProducao ? (
            <>
              <p className="text-sm text-on-surface-dim">
                Falta a produção do serviço. Informe até onde foi e a tarefa é finalizada em seguida.
              </p>
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                disabled={!!motivoProducao || gravando}
                onClick={() => {
                  setFolha(null)
                  depoisDasFolhas(() => setFolha({ tipo: 'lancar', inicial: null, finalizarDepois: true }))
                }}
                data-testid="lancar-e-finalizar"
              >
                Lançar a produção e finalizar
              </Button>
              {motivoProducao && <p className="text-sm text-on-surface-dim">{motivoProducao}.</p>}
              <Button
                variant="ghost"
                className="w-full text-bad"
                onClick={() => void cancelar()}
                disabled={gravando}
                data-testid="cancelar-tarefa"
              >
                Cancelar a tarefa (iniciada por engano)
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                size="lg"
                className="w-full gap-2"
                onClick={() => void finalizar()}
                disabled={gravando}
                data-testid="confirmar-finalizar"
              >
                <CheckCircle2 className="h-5 w-5" aria-hidden />
                Finalizar agora
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={!!motivoProducao || gravando}
                onClick={() => {
                  setFolha(null)
                  depoisDasFolhas(() => setFolha({ tipo: 'lancar', inicial: null, finalizarDepois: true }))
                }}
                data-testid="lancar-mais-e-finalizar"
              >
                Lançar o que falta e finalizar
              </Button>
            </>
          )}
          {erro && (
            <p role="alert" className="text-sm text-bad">
              {erro}
            </p>
          )}
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'lancamentos' && (
        <FolhaDaTarefa titulo="Lançamentos" onDismiss={() => setFolha(null)} testId="lancamentos-da-tarefa">
          <ul className="divide-y divide-border">
            {linhas.map((l) => (
              <li key={l.id}>
                <LinhaDoLancamento linha={l} nomeDoLado={nomeLado} onAbrir={abrirLinha} />
                {l.motivo && <p className="pb-1 text-xs text-bad">{l.motivo}</p>}
              </li>
            ))}
          </ul>
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'lancar' && equipe && (servico || folha.inicial) && (
        <FolhaDeLancamento
          servico={folha.inicial ? rascunhoDoRegistro(folha.inicial, servico).servico : servico!}
          inicial={folha.inicial}
          equipe={equipe}
          locais={locais}
          eixos={eixos ?? []}
          sugestao={folha.inicial ? null : sugestao}
          rotuloSalvar={folha.inicial ? 'Salvar a correção' : folha.finalizarDepois ? 'Salvar e finalizar' : 'Salvar produção'}
          gravar={async (quem, drafts) => {
            const ids = await lancarNaExecucao(quem, e.id, drafts)
            // o trator (ou o caminhão) do primeiro lançamento fica na tarefa
            await completarExecucao(e.id, { equipamentoId: quem.equipamentoId ?? null })
            return ids
          }}
          excluir={(id) => excluirLancamentoDoTrecho(id)}
          onSalvo={() => {
            const depois = folha.finalizarDepois
            setFolha(null)
            if (depois) void finalizar()
          }}
          onFechar={() => setFolha(null)}
        />
      )}
      {folha?.tipo === 'compartilharFotos' && (
        <CompartilharFotosSheet tarefa={{ origem: 'avulsa', id: e.id }} onDismiss={() => setFolha(null)} />
      )}
      {folha?.tipo === 'foto' && folha.foto.url && (
        <VisorDeFoto
          url={folha.foto.url}
          titulo={`${e.rotulo} · foto`}
          onFechar={() => setFolha(null)}
          acao={
            folha.foto.syncStatus === 'PENDING' || folha.foto.syncStatus === 'FAILED'
              ? {
                  rotulo: 'Excluir esta foto',
                  onClick: () => {
                    const id = folha.foto.id
                    setFolha(null)
                    void deleteFoto(id).catch((x) =>
                      setErro(x instanceof Error ? x.message : 'A foto não pôde ser excluída.'),
                    )
                  },
                }
              : undefined
          }
        />
      )}
    </>
  )
}
