import { useId, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, MapPin } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useLancamentosDoPeriodo, useObra } from '@/core/db/daos'
import type { OutProducao, OutProgramacao } from '@/core/db/entities'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { PickerSheet } from '@/features/common/PickerSheet'
import { CompartilharSheet } from '@/features/demandas/CompartilharSheet'
import { VisorDeFoto } from '@/features/demandas/VisorDeFoto'
import { CompartilharFotosSheet } from '@/features/execucao/CompartilharFotosSheet'
import { FaixaExecucao } from '@/features/execucao/FaixaExecucao'
import { useExecucaoDaTela } from '@/features/execucao/useExecucaoDaTela'
import { deleteFoto } from '@/features/fotos/fotoRepo'
import { rascunhoDoRegistro } from '@/features/producao/producaoRepo'
import {
  diasTexto,
  periodoDaSemana,
  pontoDePartida,
  prazoDoTrecho,
  segundaDaSemana,
  type PrazoDoTrecho,
} from '@/features/programacao/regras'
import { sugestaoDaProgramacao } from '@/features/programacao/sessaoDaProgramacao'
import { useProgramacaoDaObra, useRenovarProgramacao } from '@/features/programacao/useProgramacao'
import { Concluido } from '@/features/tarefas/Concluido'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import { FolhaDeLancamento } from '@/features/tarefas/FolhaDeLancamento'
import {
  equipeDaTarefa,
  excluirLancamentoDoTrecho,
  lancarNoTrecho,
} from '@/features/tarefas/lancar'
import { PassoFotos, type FotoDaTarefa } from '@/features/tarefas/PassoFotos'
import { LinhaDoLancamento, PassoProducao } from '@/features/tarefas/PassoProducao'
import {
  envioDaTarefa,
  oQueFaltaParaConcluir,
  passoAtual,
  type AvancoDoTrecho,
  type LinhaDeProducao,
} from '@/features/tarefas/regras'
import { TelaTarefa } from '@/features/tarefas/TelaTarefa'
import { AvancoDoTrechoNaTela, SeloDoPrazoDoTrecho } from '@/features/tarefas/TrechoNaTela'
import {
  arquivosDoTrecho,
  avancoDoTrechoNoAparelho,
  concluirTrecho,
  lugarDoTrecho,
  rotuloDoTrecho,
  servicoDoTrecho,
  textoDoTrechoConcluido,
} from '@/features/tarefas/trecho'
import {
  useFotosDoTrecho,
  useProducaoDoTrecho,
  useTrechosConcluidos,
} from '@/features/tarefas/useTarefa'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { hojeLocal } from '@/lib/datas'
import { latLngDaPosicao } from '@/lib/eixoGps'
import { linhaDoKm } from '@/lib/estaca'
import { paraProducao, producaoLancadaFora } from '@/lib/equipes'
import { equipamentosDaObra, nomeDoLado, nomeNaFrente, servicosLancaveis } from '@/lib/frentes'
import { linkDoMapa } from '@/lib/mapa'
import { useOrigem, useVoltarParaOrigem, type Origem } from '@/lib/voltar'
import type { LadoChave, ServicoDto } from '@/types/dtos'
import type { ItemProgramadoDto } from '@/types/programacao'

type Folha =
  | null
  | { tipo: 'detalhes' }
  | { tipo: 'lancamentos' }
  | { tipo: 'servico' }
  | { tipo: 'lancar'; servico: ServicoDto; inicial: OutProducao | null }
  | { tipo: 'foto'; foto: FotoDaTarefa }
  | { tipo: 'compartilhar' }
  | { tipo: 'compartilharFotos' }

/**
 * A tarefa de um trecho programado na obra montada pelo organograma: a mesma tela da tarefa da demanda, sem rolar. Em
 * cima, o serviço, onde e até quando, com o avanço pela quantidade (o lançado sobre o previsto, contando o que ainda
 * está na fila do aparelho); depois os dois passos — 1 Produção (o serviço, a equipe e o local vêm do trecho; a folha
 * abre no km onde a execução parou) e 2 Fotos — e "Concluir", que pede pelo menos uma produção e uma foto. Concluído,
 * o trecho sai da lista. Tudo funciona sem internet.
 */
export function TarefaDoTrechoRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const { itemId } = useParams<{ itemId: string }>()
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const hoje = hojeLocal()
  const p = useProgramacaoDaObra(obraId, hoje)
  useRenovarProgramacao(obraId)
  const { online } = useSyncStatus()
  const voltar = useVoltarParaOrigem('/', ['/programacao'])
  const voltarRotulo = useOrigem() === '/programacao' ? 'Voltar para a programação' : 'Voltar para as tarefas'
  const faltaId = useId()
  const [folha, setFolha] = useState<Folha>(null)
  const [concluida, setConcluida] = useState<OutProgramacao | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const achado = useMemo(() => {
    for (const semana of p.guardada?.semanas ?? []) {
      const item = semana.itens.find((x) => x.id === itemId)
      if (item) return { item, semana }
    }
    return null
  }, [p.guardada, itemId])
  const producao = useProducaoDoTrecho(itemId, achado?.item.producoes)
  const fotos = useFotosDoTrecho(itemId)
  const conclusoes = useTrechosConcluidos(obraId).filter((c) => c.itemId === itemId)
  const lancamentos = useLancamentosDoPeriodo(obraId, achado?.semana.inicio, achado?.semana.fim)
  // a tarefa em andamento (a obra que registra o tempo de execução): o que a tela já sabe para iniciar
  const doTrecho = achado?.item ?? null
  const equipamentoDoTrecho = doTrecho?.equipamento_id
    ? (equipamentosDaObra(catalogo).find((e) => e.id === doTrecho.equipamento_id) ?? null)
    : null
  const equipeIdDoTrecho = doTrecho?.equipe_id ?? equipamentoDoTrecho?.equipe_id ?? null
  const equipeDoTrecho =
    obra && doTrecho ? equipeDaTarefa(obra, catalogo, equipeIdDoTrecho, doTrecho.frente_id) : null
  const localDoTrecho = doTrecho ? ((catalogo?.locais ?? []).find((l) => l.id === doTrecho.trecho_id) ?? null) : null
  const exec = useExecucaoDaTela(
    obraId,
    // no trecho de um grupo, a tarefa em andamento é a da equipe deste aparelho (cada trator do grupo tem a sua)
    doTrecho && equipeIdDoTrecho
      ? { origem: 'programacao', id: doTrecho.id, equipeId: equipeDoTrecho?.quem.equipeId ?? equipeIdDoTrecho }
      : null,
    obraId && doTrecho && equipeDoTrecho
      ? {
          obraId,
          equipeId: equipeDoTrecho.quem.equipeId!,
          equipeNome: equipeDoTrecho.quem.equipeNome ?? doTrecho.equipe_nome ?? '',
          equipamentoId:
            equipamentoDoTrecho?.id ??
            (equipeDoTrecho.equipamentos.length === 1 ? equipeDoTrecho.equipamentos[0]!.id : null),
          origem: 'programacao',
          programacaoItemId: doTrecho.id,
          servicoId: doTrecho.servico?.id ?? null,
          servicoNome: doTrecho.servico?.nome ?? null,
          rotulo: rotuloDoTrecho(doTrecho),
          trechoId: localDoTrecho?.tipo === 'eixo' ? localDoTrecho.id : null,
          posicaoInicioM: doTrecho.posicao_inicio_m,
          localTexto:
            localDoTrecho?.tipo === 'eixo' && doTrecho.posicao_inicio_m != null
              ? linhaDoKm(localDoTrecho, doTrecho.posicao_inicio_m)
              : null,
        }
      : null,
  )

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  // Concluído (agora, ou antes neste aparelho): a tela que fecha a tarefa. Vale mesmo depois que o trecho sai da lista.
  const fechada = concluida ?? conclusoes.find((c) => c.syncStatus !== 'REJEITADA') ?? null
  if (fechada && itemId) {
    const aoVivo = conclusoes.find((c) => c.id === fechada.id) ?? fechada
    const aguardando =
      (aoVivo.syncStatus === 'SYNCED' ? 0 : 1) +
      producao.aguardando +
      fotos.filter((f) => f.syncStatus !== 'SYNCED').length
    const texto = fechada.texto ?? fechada.rotulo
    return (
      <main className="min-h-svh bg-bg-base">
        <Concluido
          rotulo={fechada.rotulo}
          envio={envioDaTarefa(aguardando, online)}
          recusa={
            aoVivo.syncStatus === 'REJEITADA' ? (aoVivo.failureReason ?? 'sem o motivo') : null
          }
          texto={texto}
          carregarArquivos={() => arquivosDoTrecho(itemId, fechada.rotulo)}
          onSemCompartilhar={() => setFolha({ tipo: 'compartilhar' })}
          onVoltar={voltar}
          voltarRotulo={voltarRotulo}
          onFechar={voltar}
        />
        {folha?.tipo === 'compartilhar' && (
          <CompartilharSheet
            carregarArquivos={() => arquivosDoTrecho(itemId, fechada.rotulo)}
            titulo="Compartilhar o trecho"
            descricao="As fotos e o texto do trecho concluído."
            texto={texto}
            semCopiar
            onDismiss={() => setFolha(null)}
          />
        )}
      </main>
    )
  }

  const recusada = conclusoes.filter((c) => c.syncStatus === 'REJEITADA').pop() ?? null

  if (!achado) {
    return (
      <main className="flex min-h-svh flex-col bg-bg-base">
        <header className="border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Button variant="ghost" size="icon" onClick={voltar} aria-label="Voltar">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-base font-semibold text-on-surface">Programação</h1>
          </div>
        </header>
        <div className="mx-auto w-full max-w-2xl space-y-3 p-4">
          <p className="text-sm text-on-surface-dim" data-testid="trecho-fora-da-lista">
            {p.guardada === undefined
              ? 'Lendo…'
              : p.guardada
                ? 'Este trecho saiu da programação: já foi concluído ou o escritório o retirou.'
                : 'A programação ainda não foi baixada.'}
          </p>
          {recusada && <Recusa registro={recusada} />}
          <Button variant="outline" className="w-full" onClick={voltar}>
            {voltarRotulo}
          </Button>
        </div>
      </main>
    )
  }

  const { item: i, semana } = achado
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  const local = (catalogo?.locais ?? []).find((l) => l.id === i.trecho_id) ?? null
  const lancaFora = producaoLancadaFora(catalogo)
  // o trecho programado para um equipamento: a equipe é a dele, e a folha já vem com ele
  const equipamento = i.equipamento_id
    ? (equipamentosDaObra(catalogo).find((e) => e.id === i.equipamento_id) ?? null)
    : null
  const equipeId = i.equipe_id ?? equipamento?.equipe_id ?? null
  const daEquipe = obra ? equipeDaTarefa(obra, catalogo, equipeId, i.frente_id) : null
  const equipe =
    daEquipe && equipamento && daEquipe.equipamentos.some((e) => e.id === equipamento.id)
      ? { ...daEquipe, equipamentos: daEquipe.equipamentos.filter((e) => e.id === equipamento.id) }
      : daEquipe
  const servicos = servicosLancaveis(catalogo, equipe?.frente ?? null)
  const servico = i.servico ? (servicos.find((s) => s.id === i.servico!.id) ?? null) : null
  const nomeLado = (lado: LadoChave) => nomeDoLado(local, lado)
  const lados = i.lados.map((x) => x.lado)

  // o avanço conta os lançamentos do serviço do trecho (a regra do servidor): o que subiu e o que está na fila
  const avanco = avancoDoTrechoNoAparelho(i, [...producao.doAparelho.values()])
  const prazo = prazoDoTrecho(i, semana, hoje)

  const enviadas = fotos.filter((f) => f.syncStatus === 'SYNCED').length
  const doServidor = Math.max(0, (i.fotos ?? 0) - enviadas)
  const feito = {
    producoes: Math.max(
      producao.linhas.filter((l) => l.envio !== 'recusado').length,
      i.executado.lancamentos ?? 0,
    ),
    fotos: fotos.length + doServidor,
    lancaProducao: !lancaFora,
  }
  const falta = oQueFaltaParaConcluir(feito)
  const passo = passoAtual(feito)
  const semanaDeHoje = segundaDaSemana(hoje)
  const motivoProducao = !catalogo
    ? 'Os dados da obra ainda não foram baixados'
    : semana.inicio > semanaDeHoje
      ? 'A semana deste trecho ainda não começou'
      : semana.inicio < semanaDeHoje
        ? 'A semana deste trecho já terminou'
        : !equipe
          ? 'A equipe deste trecho não lança por este aparelho'
          : servicos.length === 0
            ? 'A equipe não tem serviços para lançar'
            : null
  const parou = pontoDePartida(i, semana, lancamentos ?? [], lados[0] ?? null) ?? i.posicao_inicio_m
  const eixo = (eixos ?? []).find((e) => e.trechoId === i.trecho_id) ?? null
  const ponto = eixo && parou != null ? latLngDaPosicao(eixo, parou) : null
  const origem: Origem = { origem: `/programacao/${i.id}` }

  // a tarefa começa no km em que a execução parou (o trecho já lançado em parte continua de onde está)
  const ondeComeca =
    local?.tipo === 'eixo' && parou != null
      ? { trechoId: local.id, posicaoInicioM: parou, localTexto: linhaDoKm(local, parou) }
      : {}

  function iniciar() {
    setErro(null)
    void exec.iniciar(ondeComeca).catch((e) =>
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.'),
    )
  }

  function fotografar() {
    // a primeira foto também marca o início da tarefa
    void exec.iniciar(ondeComeca).catch(() => null)
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          // a foto da tarefa não pergunta nada: o serviço, a equipe e o local são os do trecho
          direta: true,
          servicoId: i.servico?.id ?? null,
          servicoNome: i.servico?.nome ?? null,
          encarregadoId: equipe?.quem.encarregadoId ?? null,
          encarregadoNome: equipe?.quem.encarregadoNome ?? null,
          equipeId,
          equipeNome: equipe?.quem.equipeNome ?? i.equipe_nome,
          localId: local?.tipo === 'eixo' ? local.id : null,
          posicaoM: parou,
          ladoNome: i.lados.length === 1 ? i.lados[0]!.rotulo : null,
          programacao: { itemId: i.id, linha: `Programação ${periodoDaSemana(semana)}` },
        } satisfies ContextoFoto,
        ...origem,
      },
    })
  }

  function lancar() {
    if (servico) setFolha({ tipo: 'lancar', servico, inicial: null })
    // o trecho sem serviço (ou com um que a equipe não lança mais): a equipe escolhe entre os dela
    else setFolha({ tipo: 'servico' })
  }

  function abrirLinha(linha: LinhaDeProducao) {
    const registro = producao.doAparelho.get(linha.id)
    if (!registro) return
    const s = servicos.find((y) => y.id === registro.servicoId) ?? null
    setFolha({
      tipo: 'lancar',
      servico: rascunhoDoRegistro(registro, s).servico,
      inicial: registro,
    })
  }

  async function concluir() {
    if (!obraId || gravando) return
    setErro(null)
    setGravando(true)
    try {
      const agora = new Date().toISOString()
      const registro = await concluirTrecho(
        obraId,
        i.id,
        rotuloDoTrecho(i),
        textoDoTrechoConcluido(i, semana, avanco, agora),
      )
      // concluir encerra a contagem do tempo da tarefa
      await exec.finalizar()
      setFolha(null)
      setConcluida(registro)
    } catch (e) {
      setErro(
        e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.',
      )
    } finally {
      setGravando(false)
    }
  }

  return (
    <>
      <TelaTarefa
        titulo="Programação"
        onVoltar={voltar}
        avisos={
          <>
            {recusada && <Recusa registro={recusada} />}
            {exec.ligado && (
              <FaixaExecucao
                execucao={exec.execucao}
                fimExpediente={exec.fimExpediente}
                onIniciar={iniciar}
                motivoParaNaoIniciar={motivoProducao && !lancaFora ? `${motivoProducao}.` : null}
              />
            )}
          </>
        }
        resumo={
          <Trecho
            item={i}
            avanco={avanco}
            prazo={prazo}
            mapa={
              ponto
                ? {
                    href: linkDoMapa(ponto, rotuloDoTrecho(i), navigator.userAgent),
                    lat: ponto.lat,
                    lng: ponto.lng,
                  }
                : null
            }
            onDetalhes={i.interdicao || i.obs ? () => setFolha({ tipo: 'detalhes' }) : null}
          />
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
              onClick={() => void concluir()}
              disabled={gravando || !!falta}
              aria-describedby={falta ? faltaId : undefined}
              data-testid="concluir-tarefa"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden />
              Concluir
            </Button>
            {falta && (
              <p
                id={faltaId}
                className="mt-1 text-center text-sm text-on-surface-dim"
                data-testid="falta-para-concluir"
              >
                {falta}.
              </p>
            )}
          </>
        }
      >
        {!lancaFora && (
          <PassoProducao
            numero={1}
            atual={passo === 'producao'}
            servico={null}
            linhas={producao.linhas}
            faltam={[]}
            nomeDoLado={nomeLado}
            onLancar={lancar}
            motivo={motivoProducao}
            onAbrir={abrirLinha}
            onVerTodos={() => setFolha({ tipo: 'lancamentos' })}
            comDia
          />
        )}
        <PassoFotos
          numero={lancaFora ? 1 : 2}
          atual={passo === 'fotos'}
          fotos={fotos}
          doServidor={doServidor}
          onFoto={fotografar}
          onAbrir={(foto) => setFolha({ tipo: 'foto', foto })}
          onCompartilhar={exec.ligado ? () => setFolha({ tipo: 'compartilharFotos' }) : null}
        />
      </TelaTarefa>
      {folha?.tipo === 'compartilharFotos' && (
        <CompartilharFotosSheet
          tarefa={{ origem: 'programacao', id: i.id }}
          onDismiss={() => setFolha(null)}
        />
      )}

      {folha?.tipo === 'detalhes' && (
        <FolhaDaTarefa
          titulo={servicoDoTrecho(i)}
          onDismiss={() => setFolha(null)}
          testId="detalhes-do-trecho"
        >
          <dl className="space-y-2 text-sm">
            {(
              [
                ['Onde', [lugarDoTrecho(i), i.lados_texto].filter(Boolean).join(' · ')],
                ['Quando', `${periodoDaSemana(semana)} · ${diasTexto(i.dias)}`],
                ['Interdição', i.interdicao],
                ['Observação', i.obs],
              ] as [string, string | null][]
            )
              .filter(([, v]) => !!v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="rotulo">{k}</dt>
                  <dd className="text-base text-on-surface">{v}</dd>
                </div>
              ))}
          </dl>
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'lancamentos' && (
        <FolhaDaTarefa
          titulo="Lançamentos"
          onDismiss={() => setFolha(null)}
          testId="lancamentos-da-tarefa"
        >
          <ul className="divide-y divide-border">
            {producao.linhas.map((l) => (
              <li key={l.id}>
                <LinhaDoLancamento linha={l} nomeDoLado={nomeLado} onAbrir={abrirLinha} comDia />
                {l.motivo && <p className="pb-1 text-xs text-bad">{l.motivo}</p>}
              </li>
            ))}
          </ul>
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'servico' && (
        <PickerSheet
          open
          title="O que foi feito?"
          items={servicos}
          label={(s) => nomeNaFrente(s, equipe?.frente)}
          sublabel={(s) => s.unidade ?? null}
          onPick={(s) => setFolha({ tipo: 'lancar', servico: s, inicial: null })}
          onDismiss={() => setFolha(null)}
          searchHint="Buscar serviço"
          emptyMessage="A equipe não tem serviços para lançar"
        />
      )}
      {folha?.tipo === 'lancar' && equipe && (
        <FolhaDeLancamento
          servico={folha.servico}
          inicial={folha.inicial}
          equipe={equipe}
          locais={locais}
          eixos={eixos ?? []}
          // abre no local do trecho, no km onde a execução parou em cada lado
          sugestao={sugestaoDaProgramacao(
            { lado: lados[0] ?? null, semanaInicio: semana.inicio, semanaFim: semana.fim },
            i,
            locais,
            lancamentos ?? [],
          )}
          ladosPermitidos={lados.length ? lados : null}
          rotuloSalvar="Salvar produção"
          gravar={async (quem, drafts) => {
            // o primeiro lançamento também marca o início da tarefa
            await exec
              .iniciar({ ...ondeComeca, equipamentoId: quem.equipamentoId ?? undefined })
              .catch(() => null)
            return lancarNoTrecho(quem, i.id, drafts)
          }}
          excluir={(id) => excluirLancamentoDoTrecho(id)}
          onSalvo={() => setFolha(null)}
          onFechar={() => setFolha(null)}
        />
      )}
      {folha?.tipo === 'foto' && folha.foto.url && (
        <VisorDeFoto
          url={folha.foto.url}
          titulo={`${servicoDoTrecho(i)} · foto`}
          onFechar={() => setFolha(null)}
          acao={
            folha.foto.syncStatus === 'PENDING' || folha.foto.syncStatus === 'FAILED'
              ? {
                  rotulo: 'Excluir esta foto',
                  onClick: () => {
                    const id = folha.foto.id
                    setFolha(null)
                    void deleteFoto(id).catch((e) =>
                      setErro(e instanceof Error ? e.message : 'A foto não pôde ser excluída.'),
                    )
                  },
                }
              : null
          }
        />
      )}
    </>
  )
}

/** A conclusão que o servidor não aceitou: o trecho continua na lista, e concluir de novo manda outra vez. */
function Recusa({ registro }: { registro: OutProgramacao }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-bad/50 bg-bad/10 p-3"
      data-testid="recusa-do-trecho"
    >
      <p className="font-semibold text-bad">O servidor não aceitou a conclusão</p>
      <p className="text-sm text-on-surface">{registro.failureReason ?? 'Sem o motivo.'}</p>
    </div>
  )
}

// ----------------------------------------------------------------------------
//  O trecho: o serviço, onde, até quando e o avanço pela quantidade
// ----------------------------------------------------------------------------

function Trecho({
  item,
  avanco,
  prazo,
  mapa,
  onDetalhes,
}: {
  item: ItemProgramadoDto
  avanco: AvancoDoTrecho
  prazo: PrazoDoTrecho
  mapa: { href: string; lat: number; lng: number } | null
  /** a interdição e a observação do escritório, quando o trecho tem */
  onDetalhes: (() => void) | null
}) {
  return (
    <section aria-label="O trecho">
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <p
            className="line-clamp-2 text-base font-semibold leading-snug text-on-surface"
            data-testid="o-que-fazer"
          >
            {servicoDoTrecho(item)}
          </p>
          <p
            className="tabular mt-0.5 text-sm leading-snug text-on-surface"
            data-testid="onde-fica"
          >
            {lugarDoTrecho(item)}
          </p>
          <p className="mt-0.5 truncate text-sm leading-snug text-on-surface-dim">
            {[item.lados_texto, diasTexto(item.dias)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-shrink-0 flex-col items-end gap-1.5">
          <SeloDoPrazoDoTrecho prazo={prazo} />
          {mapa && (
            <a
              href={mapa.href}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="abrir-no-mapa"
              data-lat={mapa.lat}
              data-lng={mapa.lng}
              className="inline-flex min-h-touch items-center justify-center gap-1.5 rounded-md border border-border-strong px-3 text-sm font-medium text-on-surface transition-colors hover:border-accent hover:bg-accent-glow"
            >
              <MapPin className="h-4 w-4" aria-hidden />
              Mapa
            </a>
          )}
        </div>
      </div>
      <AvancoDoTrechoNaTela avanco={avanco} className="mt-2" />
      {onDetalhes && (
        <button
          type="button"
          onClick={onDetalhes}
          className="mt-1 flex min-h-[36px] w-full items-center gap-2 text-left text-sm text-on-surface"
          data-testid="abrir-detalhes"
        >
          <span className="min-w-0 flex-1 truncate">
            {item.interdicao ? `Interdição: ${item.interdicao}` : item.obs}
          </span>
          <span className="flex-shrink-0 text-xs font-semibold text-accent">Ver</span>
        </button>
      )}
    </section>
  )
}
