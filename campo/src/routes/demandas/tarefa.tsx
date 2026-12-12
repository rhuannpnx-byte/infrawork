import { useId, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, MapPin } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useObra } from '@/core/db/daos'
import type { CatEixo, OutProducao } from '@/core/db/entities'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { PickerSheet } from '@/features/common/PickerSheet'
import { CompartilharSheet } from '@/features/demandas/CompartilharSheet'
import { arquivosDaCorrecao, registrarAtendimento } from '@/features/demandas/demandaRepo'
import { Evidencias } from '@/features/demandas/Evidencias'
import { PrazoSelo } from '@/features/demandas/PrazoSelo'
import { RecusaDemanda } from '@/features/demandas/RecusaDemanda'
import {
  dataHora,
  grupoDoItem,
  oQueFazer,
  ondeFica,
  prazoRelativo,
  rotuloDoItem,
  textoParaCompartilhar,
  type PrazoRelativo,
} from '@/features/demandas/regras'
import { sugestaoDaDemanda } from '@/features/demandas/sessaoDaDemanda'
import {
  useAgora,
  useDemandasDaObra,
  useFotoDeEvidencia,
  useFotosDaCorrecaoDoItem,
  useRenovarDemandas,
} from '@/features/demandas/useDemandas'
import { VisorDeFoto } from '@/features/demandas/VisorDeFoto'
import { deleteFoto } from '@/features/fotos/fotoRepo'
import { Escolha } from '@/features/producao/MedidaFields'
import { rascunhoDoRegistro } from '@/features/producao/producaoRepo'
import type { ApontamentoDraft } from '@/features/producao/producaoStore'
import { ServicoFormSheet } from '@/features/producao/ServicoFormSheet'
import { Concluido } from '@/features/tarefas/Concluido'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import {
  equipeDaTarefa,
  excluirLancamentoDaDemanda,
  lancarNaDemanda,
  quemLanca,
  type EquipeDaTarefa,
} from '@/features/tarefas/lancar'
import { PassoFotos, type FotoDaTarefa } from '@/features/tarefas/PassoFotos'
import { LinhaDoLancamento, PassoProducao } from '@/features/tarefas/PassoProducao'
import {
  envioDaTarefa,
  ladosQueFaltam,
  oQueFaltaParaConcluir,
  passoAtual,
  type LinhaDeProducao,
} from '@/features/tarefas/regras'
import { TelaTarefa } from '@/features/tarefas/TelaTarefa'
import { useProducaoDoItem } from '@/features/tarefas/useTarefa'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { formatBR, hojeLocal, ontemLocal } from '@/lib/datas'
import { latLngDaPosicao } from '@/lib/eixoGps'
import { paraProducao, producaoLancadaFora } from '@/lib/equipes'
import { kmParaLer } from '@/lib/estaca'
import { nomeDoLado, nomeNaFrente, rotuloDoEquipamento, servicosLancaveis } from '@/lib/frentes'
import { linkDoMapa } from '@/lib/mapa'
import { useVoltar, type Origem } from '@/lib/voltar'
import type { LadoChave, LocalDto, ServicoDto } from '@/types/dtos'
import type { DemandaItemDto } from '@/types/demandas'

type Folha =
  | null
  | { tipo: 'detalhes' }
  | { tipo: 'lancamentos' }
  | { tipo: 'servico' }
  | { tipo: 'lancar'; servico: ServicoDto; inicial: OutProducao | null }
  | { tipo: 'foto'; foto: FotoDaTarefa }
  | { tipo: 'compartilhar' }

/** O que a tela "Concluído" precisa, guardado ao concluir (o item sai da lista assim que o servidor recebe). */
interface Concluida {
  item: DemandaItemDto
  atendidoEm: string
  kmCalculado: string | null
}

/**
 * A tarefa de um item de demanda na obra montada pelo organograma: uma tela só, sem rolar. Em cima, o pedido (a foto,
 * o que fazer, onde); depois os dois passos — 1 Produção (o serviço, a equipe e o local vêm do item; a folha do
 * lançamento abre por cima e salvar já lança) e 2 Fotos (a câmera não pergunta nada: o serviço é o do item) — e
 * "Concluir", que é um toque e pede pelo menos uma produção e uma foto. Depois de concluída, a tarefa sai da lista.
 * Tudo funciona sem internet; o que foi gravado sobe quando a rede voltar.
 */
export function TarefaDaDemandaRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const navigate = useNavigate()
  const { itemId } = useParams<{ itemId: string }>()
  const obraId = session?.obraAtualId ?? null
  const obra = useObra(obraId)
  const catalogo = useCatalogo(obraId)
  const eixos = useEixos(obraId)
  const { lista, itens, registros, lendo } = useDemandasDaObra(obraId)
  const agora = useAgora()
  const { online } = useSyncStatus()
  useRenovarDemandas(obraId)
  const voltar = useVoltar('/demandas')
  const faltaId = useId()
  const [folha, setFolha] = useState<Folha>(null)
  const [concluida, setConcluida] = useState<Concluida | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const x = itens.find((i) => i.item.id === itemId) ?? null
  const producao = useProducaoDoItem(x?.item)
  const fotos = useFotosDaCorrecaoDoItem(itemId)
  const doItem = registros.filter((r) => r.itemId === itemId)

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  // Concluída (agora, ou antes neste aparelho): a tela que fecha a tarefa. Vale mesmo depois que o item sai da lista.
  const fechada: Concluida | null =
    concluida ??
    (x && x.situacao === 'atendido'
      ? { item: x.item, atendidoEm: x.atendidoEm ?? new Date().toISOString(), kmCalculado: null }
      : null)
  if (fechada) {
    const recusa = doItem.filter((r) => r.syncStatus === 'REJEITADA' && r.situacao === 'atendido').pop()
    const aguardando =
      doItem.filter((r) => r.syncStatus !== 'SYNCED' && r.syncStatus !== 'REJEITADA').length +
      fotos.filter((f) => f.syncStatus !== 'SYNCED').length
    const texto = textoParaCompartilhar(fechada.item, fechada.atendidoEm, fechada.kmCalculado)
    return (
      <main className="min-h-svh bg-bg-base">
        <Concluido
          rotulo={rotuloDoItem(fechada.item)}
          envio={envioDaTarefa(aguardando, online)}
          recusa={recusa?.failureReason ?? null}
          texto={texto}
          carregarArquivos={() => arquivosDaCorrecao(fechada.item)}
          onSemCompartilhar={() => setFolha({ tipo: 'compartilhar' })}
          onVoltar={voltar}
          voltarRotulo="Voltar para as demandas"
          onFechar={voltar}
        />
        {folha?.tipo === 'compartilhar' && (
          <CompartilharSheet item={fechada.item} texto={texto} semCopiar onDismiss={() => setFolha(null)} />
        )}
      </main>
    )
  }

  if (!x) {
    const recusas = doItem.filter((r) => r.syncStatus === 'REJEITADA')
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
          <p className="text-sm text-on-surface-dim" data-testid="tarefa-fora-da-lista">
            {lendo
              ? 'Lendo…'
              : lista
                ? 'Esta tarefa saiu da lista: já foi concluída ou o escritório a retirou.'
                : 'A lista de tarefas ainda não foi baixada.'}
          </p>
          {recusas.map((r) => (
            <RecusaDemanda key={r.id} registro={r} />
          ))}
          <Button variant="outline" className="w-full" onClick={voltar}>
            Voltar para as demandas
          </Button>
        </div>
      </main>
    )
  }

  const i = x.item
  const rotulo = rotuloDoItem(i)
  const cancelado = x.situacao === 'cancelado'
  const locais = paraProducao(catalogo, catalogo?.locais ?? [])
  const local = (catalogo?.locais ?? []).find((l) => l.id === i.trecho_id) ?? null
  const kmCalculado = local && i.posicao_inicio_m != null ? kmParaLer(local, i.posicao_inicio_m) : null
  const eixo = (eixos ?? []).find((e) => e.trechoId === i.trecho_id) ?? null
  const ponto = eixo && i.posicao_inicio_m != null ? latLngDaPosicao(eixo, i.posicao_inicio_m) : null
  const prazo = prazoRelativo(i.prazo_em, agora)
  const lancaFora = producaoLancadaFora(catalogo)
  const equipe = obra ? equipeDaTarefa(obra, catalogo, i.equipe_id, i.frente_id) : null
  const servicos = servicosLancaveis(catalogo, equipe?.frente ?? null)
  const servico = i.item_orcamentario_id
    ? (servicos.find((s) => s.id === i.item_orcamentario_id) ?? null)
    : null
  const nomeLado = (lado: LadoChave) => nomeDoLado(local, lado)
  // os lados que faltam só fazem sentido no serviço que é lançado por lado (a contagem de árvores não diz o lado)
  const porLado = servico ? !!servico.pede_lado : producao.linhas.some((l) => !!l.lado)
  const faltam = porLado ? ladosQueFaltam(i.lados, producao.linhas) : []
  const feitos = [
    ...new Set(
      producao.linhas.filter((l) => l.envio !== 'recusado' && l.lado).map((l) => l.lado as LadoChave),
    ),
  ]
  const doServidor = i.correcoes.filter((c) => !c.app_uuid || !fotos.some((f) => f.id === c.app_uuid)).length
  const feito = {
    producoes: producao.linhas.filter((l) => l.envio !== 'recusado').length,
    fotos: fotos.length + doServidor,
    lancaProducao: !lancaFora,
  }
  const falta = oQueFaltaParaConcluir(feito)
  const passo = passoAtual(feito)
  const motivoProducao = !catalogo
    ? 'Os dados da obra ainda não foram baixados'
    : !equipe
      ? 'A equipe desta tarefa não lança por este aparelho'
      : servicos.length === 0
        ? 'A equipe não tem serviços para lançar'
        : null
  const origem: Origem = { origem: `/demandas/${i.id}` }

  function fotografar() {
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          // a foto da tarefa não pergunta nada: o serviço, a equipe e o local são os do item
          direta: true,
          servicoId: i.item_orcamentario_id ?? null,
          servicoNome: i.servico_nome ?? null,
          encarregadoId: equipe?.quem.encarregadoId ?? null,
          encarregadoNome: equipe?.quem.encarregadoNome ?? null,
          equipeId: i.equipe_id,
          equipeNome: i.equipe_nome,
          localId: local?.tipo === 'eixo' ? local.id : null,
          posicaoM: i.posicao_inicio_m,
          ladoNome: i.lado_rotulo,
          demanda: { itemId: i.id, linha: rotulo },
        } satisfies ContextoFoto,
        ...origem,
      },
    })
  }

  function lancar() {
    if (servico) setFolha({ tipo: 'lancar', servico, inicial: null })
    // o item sem serviço (ou com um que a equipe não lança): a equipe escolhe entre os dela
    else setFolha({ tipo: 'servico' })
  }

  function abrirLinha(linha: LinhaDeProducao) {
    const registro = producao.doAparelho.get(linha.id)
    if (!registro) return
    const s = servicos.find((y) => y.id === registro.servicoId) ?? null
    setFolha({ tipo: 'lancar', servico: rascunhoDoRegistro(registro, s).servico, inicial: registro })
  }

  async function concluir() {
    if (!obraId || gravando) return
    setErro(null)
    setGravando(true)
    try {
      const reg = await registrarAtendimento(obraId, i, { situacao: 'atendido' })
      setFolha(null)
      setConcluida({ item: i, atendidoEm: reg.atendidoEm ?? new Date().toISOString(), kmCalculado })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      setGravando(false)
    }
  }

  return (
    <>
      <TelaTarefa
        titulo={rotulo}
        onVoltar={voltar}
        avisos={
          <>
            {cancelado && (
              <div role="alert" className="rounded-md border border-bad/50 bg-bad/10 p-3" data-testid="item-cancelado">
                <p className="font-semibold text-bad">Cancelado pelo escritório</p>
                <p className="text-sm text-on-surface">
                  {[x.atendidoEm ? `Em ${dataHora(x.atendidoEm)}` : null, x.obs ? `Motivo: ${x.obs}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'Esta tarefa não precisa mais ser feita.'}
                </p>
              </div>
            )}
            {x.recusa && <RecusaDemanda registro={x.recusa} />}
          </>
        }
        resumo={
          <Pedido
            item={i}
            kmCalculado={kmCalculado}
            prazo={cancelado ? null : prazo}
            mapa={
              ponto
                ? {
                    href: linkDoMapa(ponto, `${rotulo} · ${ondeFica(i, kmCalculado) ?? ''}`, navigator.userAgent),
                    lat: ponto.lat,
                    lng: ponto.lng,
                  }
                : null
            }
            onDetalhes={() => setFolha({ tipo: 'detalhes' })}
          />
        }
        rodape={
          cancelado ? (
            <Button variant="outline" size="lg" className="w-full" onClick={voltar}>
              Voltar para as demandas
            </Button>
          ) : (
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
                <p id={faltaId} className="mt-1 text-center text-sm text-on-surface-dim" data-testid="falta-para-concluir">
                  {falta}.
                </p>
              )}
            </>
          )
        }
      >
        {!cancelado && (
          <>
            {!lancaFora && (
              <PassoProducao
                numero={1}
                atual={passo === 'producao'}
                servico={
                  servico
                    ? [nomeNaFrente(servico, equipe?.frente), servico.unidade].filter(Boolean).join(' · ')
                    : (i.servico_nome ?? null)
                }
                linhas={producao.linhas}
                faltam={faltam}
                nomeDoLado={nomeLado}
                onLancar={lancar}
                motivo={motivoProducao}
                onAbrir={abrirLinha}
                onVerTodos={() => setFolha({ tipo: 'lancamentos' })}
              />
            )}
            <PassoFotos
              numero={lancaFora ? 1 : 2}
              atual={passo === 'fotos'}
              fotos={fotos}
              doServidor={doServidor}
              onFoto={fotografar}
              onAbrir={(foto) => setFolha({ tipo: 'foto', foto })}
            />
          </>
        )}
      </TelaTarefa>

      {folha?.tipo === 'detalhes' && (
        <FolhaDaTarefa titulo={rotulo} onDismiss={() => setFolha(null)} testId="detalhes-da-tarefa">
          <Detalhes obraId={obraId} item={i} local={local} kmCalculado={kmCalculado} online={online} />
        </FolhaDaTarefa>
      )}
      {folha?.tipo === 'lancamentos' && (
        <FolhaDaTarefa titulo="Lançamentos" onDismiss={() => setFolha(null)} testId="lancamentos-da-tarefa">
          <ul className="divide-y divide-border">
            {producao.linhas.map((l) => (
              <li key={l.id}>
                <LinhaDoLancamento linha={l} nomeDoLado={nomeLado} onAbrir={abrirLinha} />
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
          item={i}
          servico={folha.servico}
          inicial={folha.inicial}
          equipe={equipe}
          locais={locais}
          eixos={eixos ?? []}
          faltam={faltam}
          feitos={feitos}
          onFechar={() => setFolha(null)}
        />
      )}
      {folha?.tipo === 'foto' && folha.foto.url && (
        <VisorDeFoto
          url={folha.foto.url}
          titulo={`${rotulo} · foto`}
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

// ----------------------------------------------------------------------------
//  O pedido: a foto, o que fazer e onde, em poucas linhas
// ----------------------------------------------------------------------------

function Pedido({
  item,
  kmCalculado,
  prazo,
  mapa,
  onDetalhes,
}: {
  item: DemandaItemDto
  kmCalculado: string | null
  /** o prazo em contagem regressiva (null = não mostra: a tarefa foi cancelada) */
  prazo: PrazoRelativo | null
  mapa: { href: string; lat: number; lng: number } | null
  onDetalhes: () => void
}) {
  const primeira = item.evidencias[0] ?? null
  const url = useFotoDeEvidencia(primeira?.id)
  const [aberta, setAberta] = useState(false)
  const rotulo = rotuloDoItem(item)
  return (
    <section aria-label="O pedido">
      <div className="flex gap-3">
        {primeira && url && (
          <button
            type="button"
            onClick={() => setAberta(true)}
            className="relative h-[72px] w-[72px] flex-shrink-0 overflow-hidden rounded-md border border-border bg-bg-elevated"
            aria-label="Ampliar a foto do pedido"
            data-testid="foto-evidencia"
          >
            <img src={url} alt="" className="h-full w-full object-cover" />
            {item.evidencias.length > 1 && (
              <span className="tabular absolute bottom-0.5 right-0.5 rounded bg-black/65 px-1 text-2xs font-semibold text-white">
                +{item.evidencias.length - 1}
              </span>
            )}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-base font-semibold leading-snug text-on-surface" data-testid="o-que-fazer">
            {oQueFazer(item) ?? item.servico_nome ?? 'Sem descrição'}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-on-surface-dim" data-testid="onde-fica">
            {ondeFica(item, kmCalculado) ?? 'Local não informado'}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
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
        <Button variant="outline" size="sm" onClick={onDetalhes} data-testid="abrir-detalhes">
          Detalhes
        </Button>
        {prazo && <PrazoSelo prazo={prazo} className="ml-auto" />}
      </div>
      {aberta && url && (
        <VisorDeFoto url={url} titulo={`${rotulo} · foto do pedido`} onFechar={() => setAberta(false)} />
      )}
    </section>
  )
}

/** O pedido inteiro, para quem quer ler tudo: as fotos, o texto, o local, o prazo e de quem veio. */
function Detalhes({
  obraId,
  item,
  local,
  kmCalculado,
  online,
}: {
  obraId: string
  item: DemandaItemDto
  local: LocalDto | null
  kmCalculado: string | null
  online: boolean
}) {
  const linhas: [string, string | null | undefined][] = [
    ['Prazo', item.prazo_em ? dataHora(item.prazo_em) : 'Sem prazo'],
    ['Recebida', dataHora(item.recebida_em)],
    ['De', item.origem],
    ['Para', grupoDoItem(item)],
    ['Serviço', item.servico_nome],
  ]
  return (
    <>
      <Evidencias obraId={obraId} item={item} rotulo={rotuloDoItem(item)} online={online} />
      <section className="space-y-1">
        <h3 className="rotulo">O que fazer</h3>
        <p className="text-base font-semibold text-on-surface">{oQueFazer(item) ?? 'Sem descrição'}</p>
        {item.detalhe && oQueFazer(item) !== item.detalhe && (
          <p className="text-sm text-on-surface">{item.detalhe}</p>
        )}
        {item.extras && Object.keys(item.extras).length > 0 && (
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
            {Object.entries(item.extras).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-on-surface-dim">{k}</dt>
                <dd className="text-on-surface">{String(v ?? '')}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="space-y-1">
        <h3 className="rotulo">Onde</h3>
        <p className="text-base text-on-surface">{ondeFica(item, kmCalculado) ?? 'Local não informado'}</p>
        {kmCalculado && item.km_texto && (
          <p className="tabular text-xs text-on-surface-dim">
            No eixo: {kmCalculado}
            {local && item.posicao_fim_m != null ? ` → ${kmParaLer(local, item.posicao_fim_m)}` : ''}
          </p>
        )}
      </section>
      <dl className="space-y-0.5 text-sm">
        {linhas
          .filter(([, v]) => !!v)
          .map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-20 flex-shrink-0 text-on-surface-dim">{k}</dt>
              <dd className="tabular min-w-0 flex-1 text-on-surface">{v}</dd>
            </div>
          ))}
      </dl>
    </>
  )
}

// ----------------------------------------------------------------------------
//  A folha do lançamento, por cima da tarefa
// ----------------------------------------------------------------------------

const CHAVE_ULTIMO_EQUIPAMENTO = 'infrawork-campo:ultimo-equipamento:'

function ultimoEquipamento(equipeId: string | null): string | null {
  try {
    return equipeId ? localStorage.getItem(CHAVE_ULTIMO_EQUIPAMENTO + equipeId) : null
  } catch {
    return null
  }
}

/**
 * O formulário do serviço aberto pela tarefa: o serviço, a equipe e o local vêm do item (o lado já vem no que falta);
 * em cima, o dia (hoje, a não ser que a pessoa diga ontem) e, na equipe que lança por equipamento, o trator. Salvar
 * grava direto na fila, liga o lançamento ao item e fecha a folha. O lançamento reaberto pode ser excluído.
 */
function FolhaDeLancamento({
  item,
  servico,
  inicial,
  equipe,
  locais,
  eixos,
  faltam,
  feitos,
  onFechar,
}: {
  item: DemandaItemDto
  servico: ServicoDto
  inicial: OutProducao | null
  equipe: EquipeDaTarefa
  locais: LocalDto[]
  eixos: CatEixo[]
  faltam: LadoChave[]
  feitos: LadoChave[]
  onFechar: () => void
}) {
  const hoje = hojeLocal()
  const ontem = ontemLocal()
  const [dia, setDia] = useState(inicial?.dt ?? hoje)
  const equipamentos = equipe.equipamentos
  const [equipamentoId, setEquipamentoId] = useState<string | null>(() => {
    const ids = new Set(equipamentos.map((e) => e.id))
    const candidato =
      inicial?.equipamentoId ?? (equipamentos.length === 1 ? equipamentos[0]!.id : ultimoEquipamento(equipe.quem.equipeId))
    return candidato && ids.has(candidato) ? candidato : null
  })
  const [erro, setErro] = useState<string | null>(null)
  const [erroEquipamento, setErroEquipamento] = useState<string | null>(null)
  const salvando = useRef(false)
  // o rascunho do lançamento reaberto é montado uma vez (a folha guarda o que a pessoa mexe)
  const rascunho = useMemo(() => (inicial ? rascunhoDoRegistro(inicial, servico) : null), [inicial, servico])
  const sugestao = useMemo(
    () =>
      sugestaoDaDemanda(
        {
          trechoId: item.trecho_id,
          posicaoInicioM: item.posicao_inicio_m,
          posicaoFimM: item.posicao_fim_m,
          // já abre no lado que falta
          lado: faltam[0] ?? item.lado ?? (item.lados?.length === 1 ? item.lados[0]! : null),
        },
        locais,
      ),
    // a sugestão vale para a folha que abriu
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const dias = [
    { valor: hoje, nome: 'Hoje' },
    { valor: ontem, nome: `Ontem (${formatBR(ontem).slice(0, 5)})` },
    ...(dia !== hoje && dia !== ontem ? [{ valor: dia, nome: formatBR(dia) }] : []),
  ]
  const soTratores = equipamentos.length > 0 && equipamentos.every((e) => e.tipo === 'trator')

  async function salvar(drafts: ApontamentoDraft[]) {
    if (salvando.current) return
    setErro(null)
    const equipamento = equipamentos.find((e) => e.id === equipamentoId) ?? null
    if (equipamentos.length > 0 && !equipamento) {
      setErroEquipamento(soTratores ? 'Escolha o trator.' : 'Escolha o equipamento.')
      return
    }
    salvando.current = true
    try {
      await lancarNaDemanda(quemLanca(equipe, dia, equipamento), item.id, drafts)
      if (equipamento && equipe.quem.equipeId) {
        try {
          localStorage.setItem(CHAVE_ULTIMO_EQUIPAMENTO + equipe.quem.equipeId, equipamento.id)
        } catch {
          /* sem espaço: só não lembra o trator */
        }
      }
      onFechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
    } finally {
      salvando.current = false
    }
  }

  async function excluir() {
    if (!inicial || !window.confirm('Excluir este lançamento?')) return
    try {
      await excluirLancamentoDaDemanda(item.id, inicial.id)
      onFechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'O lançamento não pôde ser excluído.')
    }
  }

  return (
    <ServicoFormSheet
      servico={servico}
      locais={locais}
      initial={rascunho}
      frente={equipe.frente}
      eixos={eixos}
      sugestao={sugestao}
      rotuloSalvar="Salvar produção"
      onExcluir={inicial ? () => void excluir() : undefined}
      ladosPermitidos={item.lados?.length ? item.lados : null}
      ladosFeitos={feitos}
      onSave={(drafts) => void salvar(drafts)}
      onDismiss={onFechar}
      topo={
        <>
          {inicial?.syncStatus === 'REJEITADA' && (
            <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
              O servidor recusou: {inicial.failureReason ?? 'sem o motivo'}. Corrija e salve de novo.
            </p>
          )}
          {erro && (
            <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
              {erro}
            </p>
          )}
          <Escolha rotulo="Dia" opcoes={dias} valor={dia} onChange={setDia} />
          {equipamentos.length > 1 && (
            <Escolha
              rotulo={soTratores ? 'Trator *' : 'Equipamento *'}
              opcoes={equipamentos.map((e) => ({ valor: e.id, nome: rotuloDoEquipamento(e) }))}
              valor={equipamentoId}
              onChange={(v) => {
                setEquipamentoId(v)
                setErroEquipamento(null)
              }}
              erro={erroEquipamento}
            />
          )}
        </>
      }
    />
  )
}
