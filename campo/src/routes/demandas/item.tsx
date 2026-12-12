import { useId, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  HardHat,
  ImageOff,
  Loader2,
  MapPin,
  Play,
  Share2,
  ZoomIn,
} from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useObra } from '@/core/db/daos'
import { baixarEvidenciaAgora } from '@/core/sync/demandaListaSync'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { SeloEnvio, SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { AtenderSheet } from '@/features/demandas/AtenderSheet'
import { CompartilharSheet } from '@/features/demandas/CompartilharSheet'
import { arquivosDaCorrecao, registrarAtendimento } from '@/features/demandas/demandaRepo'
import { PrazoSelo } from '@/features/demandas/PrazoSelo'
import { RecusaDemanda } from '@/features/demandas/RecusaDemanda'
import {
  NOME_DA_SITUACAO,
  dataHora,
  grupoDoItem,
  oQueFazer,
  ondeFica,
  pendente,
  prazoRelativo,
  rotuloDoItem,
  textoParaCompartilhar,
  type ItemNoAparelho,
} from '@/features/demandas/regras'
import { abrirSessaoDaDemanda } from '@/features/demandas/sessaoDaDemanda'
import {
  useAgora,
  useDemandasDaObra,
  useFotoDeEvidencia,
  useFotosDaCorrecaoDoItem,
  useRenovarDemandas,
} from '@/features/demandas/useDemandas'
import { VisorDeFoto } from '@/features/demandas/VisorDeFoto'
import { useProducaoStore } from '@/features/producao/producaoStore'
import { Concluido } from '@/features/tarefas/Concluido'
import { envioDaTarefa, oQueFaltaParaConcluir } from '@/features/tarefas/regras'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { latLngDaPosicao } from '@/lib/eixoGps'
import { encarregadoDaEquipe, obraComOrganograma, producaoLancadaFora } from '@/lib/equipes'
import { kmParaLer } from '@/lib/estaca'
import { linkDoMapa } from '@/lib/mapa'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'
import { useVoltar, type Origem } from '@/lib/voltar'
import type { DemandaItemDto, FotoEvidenciaDto } from '@/types/demandas'

/**
 * Um item de demanda: a foto de evidência (a que o cliente mandou, guardada no aparelho, em tela cheia com zoom), o
 * que fazer, onde ("Abrir no mapa" pela posição do km no eixo guardado), o prazo, e o atendimento: iniciar,
 * fotografar a correção (a marca d'água ganha a linha do item), lançar a produção (a sessão vem com o local, o km e o
 * lado do item e o lançamento fica ligado a ele), marcar como atendido e compartilhar com o cliente. Tudo funciona
 * sem internet; o que foi gravado sobe quando a rede voltar (produção, fotos e, por último, o atendimento).
 */
export function DemandaItemRoute() {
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
  const [folha, setFolha] = useState<'atender' | 'compartilhar' | 'concluido' | null>(null)
  const voltar = useVoltar('/demandas')
  const faltaId = useId()
  const [erro, setErro] = useState<string | null>(null)
  const [gravando, setGravando] = useState(false)

  const x = itens.find((i) => i.item.id === itemId) ?? null

  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />

  if (!x) {
    const recusas = registros.filter((r) => r.itemId === itemId && r.syncStatus === 'REJEITADA')
    return (
      <main className="flex min-h-svh flex-col bg-bg-base">
        <Cabecalho titulo="Item de demanda" subtitulo={obra?.codigo ?? ''} onVoltar={voltar} />
        <div className="mx-auto w-full max-w-2xl space-y-3 p-4">
          <p className="text-sm text-on-surface-dim">
            {lendo
              ? 'Lendo…'
              : lista
                ? 'Este item saiu da lista: foi encerrado há mais de 7 dias ou excluído pelo escritório.'
                : 'A lista de demandas ainda não foi baixada.'}
          </p>
          {recusas.map((r) => (
            <RecusaDemanda key={r.id} registro={r} />
          ))}
        </div>
      </main>
    )
  }

  const i = x.item
  const local = (catalogo?.locais ?? []).find((l) => l.id === i.trecho_id) ?? null
  const kmCalculado = local && i.posicao_inicio_m != null ? kmParaLer(local, i.posicao_inicio_m) : null
  const eixo = (eixos ?? []).find((e) => e.trechoId === i.trecho_id) ?? null
  const ponto = eixo && i.posicao_inicio_m != null ? latLngDaPosicao(eixo, i.posicao_inicio_m) : null
  const rotulo = rotuloDoItem(i)
  const prazo = prazoRelativo(i.prazo_em, agora)
  const aberto = pendente(x.situacao)
  const cancelado = x.situacao === 'cancelado'
  const lancaFora = producaoLancadaFora(catalogo)
  const motivoMapa = !i.trecho_id
    ? 'O item não tem o local cadastrado'
    : i.posicao_inicio_m == null
      ? 'O item não tem o km'
      : !eixo
        ? 'O traçado deste local não está no aparelho'
        : null
  const motivoProducao = !catalogo
    ? 'Os dados da obra ainda não foram baixados'
    : lancaFora
      ? 'A produção desta obra é lançada no SIGA'
      : null
  // Obra montada pelo organograma: concluir é um toque, sem observação, e pede uma produção lançada e uma foto.
  const organograma = obraComOrganograma(catalogo)
  const falta = organograma
    ? oQueFaltaParaConcluir({
        producoes: x.producoesLigadas,
        fotos: x.fotosCorrecao.total,
        lancaProducao: !lancaFora,
      })
    : null
  const origem: Origem = { origem: `/demandas/${i.id}` }

  async function gravar(fn: () => Promise<unknown>) {
    setErro(null)
    setGravando(true)
    try {
      await fn()
      return true
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
      return false
    } finally {
      setGravando(false)
    }
  }

  function fotografar() {
    setFolha(null)
    // a equipe do item e o encarregado dela (a foto pede os dois na obra que aponta o encarregado)
    const enc = i.equipe_id ? encarregadoDaEquipe(catalogo, i.equipe_id) : null
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          // o serviço do item já vai na foto
          servicoId: i.item_orcamentario_id ?? null,
          servicoNome: i.servico_nome ?? null,
          encarregadoId: enc?.id ?? null,
          encarregadoNome: enc?.nome ?? null,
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

  function lancarProducao() {
    if (!obra) return
    // a sessão deste item que ficou pela metade continua de onde parou: os lançamentos dela não se perdem
    const rascunho = useProducaoStore.getState()
    if (rascunho.demanda?.itemId === i.id && rascunho.obraId === obra.id && rascunho.itens.length > 0) {
      navigate('/producao/session', { state: origem })
      return
    }
    abrirSessaoDaDemanda(obra, i, catalogo)
    navigate('/producao/setup', { state: origem })
  }

  const concluir = async () => {
    const ok = await gravar(() => registrarAtendimento(obraId, i, { situacao: 'atendido' }))
    if (ok) setFolha('concluido')
  }

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <Cabecalho
        titulo={rotulo}
        subtitulo={[i.demanda_descricao, obra?.codigo].filter(Boolean).join(' · ')}
        onVoltar={voltar}
      />

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4 pb-32">
        {cancelado && (
          <div role="alert" className="rounded-md border border-bad/50 bg-bad/10 p-3" data-testid="item-cancelado">
            <p className="font-semibold text-bad">Cancelado pelo escritório</p>
            <p className="text-sm text-on-surface">
              {[x.atendidoEm ? `Em ${dataHora(x.atendidoEm)}` : null, x.obs ? `Motivo: ${x.obs}` : null]
                .filter(Boolean)
                .join(' · ') || 'Este item não precisa mais de atendimento.'}
            </p>
            {x.aguardandoEnvio > 0 && (
              <p className="mt-1 text-xs text-on-surface-dim">
                O que foi gravado neste aparelho para o item vai ser recusado pelo servidor.
              </p>
            )}
          </div>
        )}
        {x.recusa && <RecusaDemanda registro={x.recusa} />}

        <Evidencias obraId={obraId} item={i} rotulo={rotulo} online={online} />

        <section className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="rotulo">O que fazer</h2>
            {aberto ? (
              <PrazoSelo prazo={prazo} />
            ) : (
              <span className={cn('selo', cancelado ? 'bg-bad/15 text-bad' : 'bg-ok/15 text-ok')}>
                {NOME_DA_SITUACAO[x.situacao]}
              </span>
            )}
          </div>
          <p className="text-lg font-semibold text-on-surface" data-testid="o-que-fazer">
            {oQueFazer(i) ?? 'Sem descrição'}
          </p>
          {i.detalhe && oQueFazer(i) !== i.detalhe && (
            <p className="text-sm text-on-surface">{i.detalhe}</p>
          )}
          {i.extras && Object.keys(i.extras).length > 0 && (
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
              {Object.entries(i.extras).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-on-surface-dim">{k}</dt>
                  <dd className="text-on-surface">{String(v ?? '')}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="rotulo">Onde</h2>
          <p className="text-base text-on-surface" data-testid="onde-fica">
            {ondeFica(i, kmCalculado) ?? 'Local não informado'}
          </p>
          {kmCalculado && i.km_texto && (
            <p className="tabular text-xs text-on-surface-dim">
              No eixo: {kmCalculado}
              {local && i.posicao_fim_m != null ? ` → ${kmParaLer(local, i.posicao_fim_m)}` : ''}
            </p>
          )}
          {ponto ? (
            <a
              href={linkDoMapa(ponto, `${rotulo} · ${ondeFica(i, kmCalculado) ?? ''}`, navigator.userAgent)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="abrir-no-mapa"
              data-lat={ponto.lat}
              data-lng={ponto.lng}
              className="inline-flex min-h-touch w-full items-center justify-center gap-2 rounded-md border border-border-strong px-4 text-sm font-medium text-on-surface transition-colors hover:border-accent hover:bg-accent-glow"
            >
              <MapPin className="h-4 w-4" aria-hidden />
              Abrir no mapa
            </a>
          ) : (
            <Button variant="outline" className="w-full gap-2" disabled title={motivoMapa ?? undefined}>
              <MapPin className="h-4 w-4" aria-hidden />
              Abrir no mapa
            </Button>
          )}
          {!ponto && motivoMapa && <p className="text-xs text-on-surface-dim">{motivoMapa}.</p>}
        </section>

        <section className="space-y-1">
          <h2 className="rotulo">Prazo</h2>
          <p className="tabular text-sm text-on-surface">
            {i.prazo_em ? dataHora(i.prazo_em) : 'Sem prazo'}
            {aberto && i.prazo_em ? ` · ${prazo.texto}` : ''}
          </p>
        </section>

        <section className="space-y-1">
          <h2 className="rotulo">Demanda</h2>
          <dl className="space-y-0.5 text-sm">
            <Linha rotulo="Recebida" valor={dataHora(i.recebida_em)} />
            {i.origem && <Linha rotulo="De" valor={i.origem} />}
            {grupoDoItem(i) && <Linha rotulo="Para" valor={grupoDoItem(i)!} />}
            {i.frente_nome && <Linha rotulo="Frente" valor={i.frente_nome} />}
            {i.servico_nome && <Linha rotulo="Serviço" valor={i.servico_nome} />}
          </dl>
        </section>

        <Atendimento x={x} />

        {erro && (
          <p role="alert" className="text-sm text-bad">
            {erro}
          </p>
        )}

        {!cancelado && (
          <section className="space-y-2" aria-label="Ações">
            <h2 className="rotulo">Atendimento</h2>
            {x.situacao === 'aberto' && !organograma && (
              <Button
                variant="outline"
                className="w-full gap-2"
                disabled={gravando}
                onClick={() =>
                  void gravar(() => registrarAtendimento(obraId, i, { situacao: 'em_atendimento' }))
                }
              >
                <Play className="h-4 w-4" aria-hidden />
                Iniciar atendimento
              </Button>
            )}
            <Button variant="outline" className="w-full gap-2" onClick={fotografar}>
              <Camera className="h-4 w-4" aria-hidden />
              Fotografar a correção
            </Button>
            <Button
              variant="outline"
              className="w-full gap-2"
              onClick={lancarProducao}
              disabled={!!motivoProducao}
              title={motivoProducao ?? undefined}
            >
              <HardHat className="h-4 w-4" aria-hidden />
              Lançar a produção
            </Button>
            {motivoProducao && <p className="text-xs text-on-surface-dim">{motivoProducao}.</p>}
          </section>
        )}
      </div>

      {!cancelado && (
        <div className="sticky bottom-0 border-t border-border bg-bg-base pt-4 pb-safe-plus-4 px-safe-4">
          {aberto && organograma ? (
            <>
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
                  className="mt-2 text-center text-sm text-on-surface-dim"
                  data-testid="falta-para-concluir"
                >
                  {falta}.
                </p>
              )}
            </>
          ) : aberto ? (
            <Button
              variant="primary"
              size="lg"
              className="w-full gap-2"
              onClick={() => setFolha('atender')}
              disabled={gravando}
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden />
              Marcar como atendido
            </Button>
          ) : (
            <Button variant="primary" size="lg" className="w-full gap-2" onClick={() => setFolha('compartilhar')}>
              <Share2 className="h-5 w-5" aria-hidden />
              Compartilhar
            </Button>
          )}
        </div>
      )}

      {folha === 'atender' && (
        <AtenderSheet
          rotulo={rotulo}
          fotos={x.fotosCorrecao.total}
          onFotografar={fotografar}
          onDismiss={() => setFolha(null)}
          onConfirmar={async ({ obs, semFoto }) => {
            const ok = await gravar(() =>
              registrarAtendimento(obraId, i, { situacao: 'atendido', obs, semFoto }),
            )
            if (ok) setFolha('compartilhar')
          }}
        />
      )}
      {folha === 'concluido' && (
        <Concluido
          rotulo={rotulo}
          envio={envioDaTarefa(x.aguardandoEnvio + x.fotosCorrecao.aguardandoEnvio, online)}
          texto={textoParaCompartilhar(i, x.atendidoEm ?? new Date().toISOString(), kmCalculado)}
          carregarArquivos={() => arquivosDaCorrecao(i)}
          onSemCompartilhar={() => setFolha('compartilhar')}
          onVoltar={voltar}
          voltarRotulo="Voltar para as demandas"
          onFechar={() => setFolha(null)}
        />
      )}
      {folha === 'compartilhar' && (
        <CompartilharSheet
          item={i}
          texto={textoParaCompartilhar(i, x.atendidoEm ?? new Date().toISOString(), kmCalculado)}
          semCopiar={organograma}
          onDismiss={() => setFolha(null)}
        />
      )}
    </main>
  )
}

function Cabecalho({
  titulo,
  subtitulo,
  onVoltar,
}: {
  titulo: string
  subtitulo: string
  onVoltar: () => void
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
      <div className="flex items-center gap-2 px-2 py-2">
        <Button variant="ghost" size="icon" onClick={onVoltar} aria-label="Voltar">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="tabular truncate text-lg font-semibold text-on-surface">{titulo}</h1>
          {subtitulo && <p className="truncate text-xs text-on-surface-dim">{subtitulo}</p>}
        </div>
        <SyncStatusIndicator />
      </div>
    </header>
  )
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 flex-shrink-0 text-on-surface-dim">{rotulo}</dt>
      <dd className="min-w-0 flex-1 text-on-surface">{valor}</dd>
    </div>
  )
}

/** As fotos de evidência do item (a que o cliente mandou), do aparelho; tocar abre em tela cheia com zoom. */
function Evidencias({
  obraId,
  item,
  rotulo,
  online,
}: {
  obraId: string
  item: DemandaItemDto
  rotulo: string
  online: boolean
}) {
  const [aberta, setAberta] = useState<{ url: string; titulo: string } | null>(null)
  if (item.evidencias.length === 0)
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed border-border-strong p-3 text-sm text-on-surface-dim">
        <ImageOff className="h-4 w-4 flex-shrink-0" aria-hidden />
        O pedido veio sem foto de evidência.
      </div>
    )
  return (
    <section aria-label="Fotos de evidência" className="space-y-2">
      <h2 className="rotulo">
        {item.evidencias.length === 1 ? 'Foto do pedido' : `Fotos do pedido (${item.evidencias.length})`}
      </h2>
      <ul className={cn('grid gap-2', item.evidencias.length > 1 && 'grid-cols-2')}>
        {item.evidencias.map((e, n) => (
          <li key={e.id}>
            <Evidencia
              obraId={obraId}
              pendenteNoServidor={item.situacao === 'aberto' || item.situacao === 'em_atendimento'}
              foto={e}
              item={item}
              titulo={`${rotulo} · evidência${item.evidencias.length > 1 ? ` ${n + 1}` : ''}`}
              online={online}
              onAbrir={setAberta}
            />
          </li>
        ))}
      </ul>
      {aberta && <VisorDeFoto url={aberta.url} titulo={aberta.titulo} onFechar={() => setAberta(null)} />}
    </section>
  )
}

function Evidencia({
  obraId,
  pendenteNoServidor,
  foto,
  item,
  titulo,
  online,
  onAbrir,
}: {
  obraId: string
  /** só a foto do item pendente fica guardada no aparelho */
  pendenteNoServidor: boolean
  foto: FotoEvidenciaDto
  item: DemandaItemDto
  titulo: string
  online: boolean
  onAbrir: (f: { url: string; titulo: string }) => void
}) {
  const url = useFotoDeEvidencia(foto.id)
  const [baixando, setBaixando] = useState(false)
  const [falhou, setFalhou] = useState(false)
  if (url)
    return (
      <button
        type="button"
        onClick={() => onAbrir({ url, titulo })}
        className="group relative block w-full overflow-hidden rounded-md border border-border bg-bg-elevated"
        aria-label={`Ampliar ${titulo}`}
        data-testid="foto-evidencia"
      >
        <img src={url} alt={titulo} className="aspect-[4/3] w-full object-cover" />
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white">
          <ZoomIn className="h-3.5 w-3.5" aria-hidden />
          Ampliar
        </span>
      </button>
    )
  return (
    <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border-strong bg-bg-elevated p-3 text-center">
      {url === undefined ? (
        <Loader2 className="h-5 w-5 animate-spin text-on-surface-dim" aria-hidden />
      ) : (
        <>
          <p className="text-sm text-on-surface-dim">
            {falhou
              ? 'A foto não baixou.'
              : pendenteNoServidor
                ? 'A foto ainda não está no aparelho.'
                : 'Item encerrado: a foto do pedido não fica guardada no aparelho.'}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={!online || baixando}
            title={!online ? 'Sem internet' : undefined}
            onClick={() => {
              setBaixando(true)
              setFalhou(false)
              void baixarEvidenciaAgora({
                id: foto.id,
                obraId,
                itemId: item.id,
                storageKey: foto.storage_key,
                mime: foto.mime ?? 'image/jpeg',
              })
                .catch(() => setFalhou(true))
                .finally(() => setBaixando(false))
            }}
          >
            {baixando ? 'Baixando…' : 'Baixar agora'}
          </Button>
        </>
      )}
    </div>
  )
}

/** Situação do atendimento: quem, quando, a observação, as fotos da correção e os lançamentos ligados. */
function Atendimento({ x }: { x: ItemNoAparelho }) {
  const fotos = useFotosDaCorrecaoDoItem(x.item.id)
  const doServidor = x.item.correcoes.filter(
    (c) => !c.app_uuid || !fotos.some((f) => f.id === c.app_uuid),
  ).length
  return (
    <section className="space-y-2" data-testid="situacao-do-atendimento" data-situacao={x.situacao}>
      <h2 className="rotulo">Situação</h2>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'selo',
            x.situacao === 'atendido'
              ? 'bg-ok/15 text-ok'
              : x.situacao === 'cancelado'
                ? 'bg-bad/15 text-bad'
                : x.situacao === 'em_atendimento'
                  ? 'bg-info/15 text-info'
                  : 'bg-on-surface/5 text-on-surface-dim',
          )}
        >
          {NOME_DA_SITUACAO[x.situacao]}
        </span>
        {x.aguardandoEnvio > 0 && <SeloEnvio status="PENDING" />}
        {x.situacao === 'atendido' && x.atendidoEm && (
          <span className="tabular text-sm text-on-surface-dim">
            em {dataHora(x.atendidoEm)}
            {x.atendidoPorNome ? ` por ${x.atendidoPorNome}` : ''}
          </span>
        )}
      </div>
      {x.obs && x.situacao !== 'cancelado' && <p className="text-sm text-on-surface">{x.obs}</p>}
      {x.aguardandoEnvio > 0 && (
        <p className="text-xs text-on-surface-dim">
          Gravado no aparelho: sobe quando houver rede, depois da produção e das fotos.
        </p>
      )}
      {(fotos.length > 0 || doServidor > 0) && (
        <div>
          <p className="text-sm text-on-surface">
            {contar(x.fotosCorrecao.total, 'foto da correção', 'fotos da correção')}
            {doServidor > 0 && fotos.length > 0 ? ` (${doServidor} enviadas de outro aparelho)` : ''}
          </p>
          {fotos.length > 0 && (
            <ul className="mt-1 flex flex-wrap gap-2">
              {fotos.map((f) => (
                <li key={f.id} className="w-24 space-y-1">
                  {f.url ? (
                    <img
                      src={f.url}
                      alt="Foto da correção"
                      className="aspect-square w-full rounded-md border border-border object-cover"
                    />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center rounded-md border border-border bg-bg-elevated text-xs text-on-surface-dim">
                      Enviada
                    </div>
                  )}
                  <SeloEnvio status={f.syncStatus} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {x.producoesLigadas > 0 && (
        <p className="text-sm text-on-surface" data-testid="producoes-ligadas">
          {contar(x.producoesLigadas, 'lançamento de produção ligado', 'lançamentos de produção ligados')}
        </p>
      )}
    </section>
  )
}
