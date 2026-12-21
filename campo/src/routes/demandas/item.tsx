import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Camera, CheckCircle2, HardHat, MapPin, Play, Share2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { useCatalogo, useEixos, useObra } from '@/core/db/daos'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { SeloEnvio, SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { AtenderSheet } from '@/features/demandas/AtenderSheet'
import { CompartilharSheet } from '@/features/demandas/CompartilharSheet'
import { registrarAtendimento } from '@/features/demandas/demandaRepo'
import { Evidencias } from '@/features/demandas/Evidencias'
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
  useFotosDaCorrecaoDoItem,
  useRenovarDemandas,
} from '@/features/demandas/useDemandas'
import { useProducaoStore } from '@/features/producao/producaoStore'
import type { ContextoFoto } from '@/routes/fotos/capture'
import { latLngDaPosicao } from '@/lib/eixoGps'
import {
  encarregadoDaEquipe,
  equipeQueLanca,
  obraComOrganograma,
  producaoLancadaFora,
} from '@/lib/equipes'
import { kmParaLer } from '@/lib/estaca'
import { linkDoMapa } from '@/lib/mapa'
import { cn } from '@/lib/cn'
import { contar } from '@/lib/texto'
import { useVoltar, type Origem } from '@/lib/voltar'
import { TarefaDaDemandaRoute } from './tarefa'

/**
 * O item de demanda no app. Na obra montada pelo organograma é a tarefa de uma tela só (`tarefa.tsx`); nas outras, a
 * tela de sempre, logo abaixo.
 */
export function DemandaItemRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const obraId = session?.obraAtualId ?? null
  const catalogo = useCatalogo(obraId)
  if (!authed) return <Navigate to="/login" replace />
  if (!obraId) return <Navigate to="/" replace />
  // o catálogo ainda está sendo lido do aparelho: não pisca a tela errada
  if (catalogo === undefined) return null
  return obraComOrganograma(catalogo) ? <TarefaDaDemandaRoute /> : <ItemDeDemanda />
}

/**
 * Um item de demanda: a foto de evidência (a que o cliente mandou, guardada no aparelho, em tela cheia com zoom), o
 * que fazer, onde ("Abrir no mapa" pela posição do km no eixo guardado), o prazo, e o atendimento: iniciar,
 * fotografar a correção (a marca d'água ganha a linha do item), lançar a produção (a sessão vem com o local, o km e o
 * lado do item e o lançamento fica ligado a ele), marcar como atendido e compartilhar com o cliente. Tudo funciona
 * sem internet; o que foi gravado sobe quando a rede voltar (produção, fotos e, por último, o atendimento).
 */
function ItemDeDemanda() {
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
  const [folha, setFolha] = useState<'atender' | 'compartilhar' | null>(null)
  const voltar = useVoltar('/demandas')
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
    // no item de um grupo, a equipe deste aparelho que faz parte dele
    const equipeId = equipeQueLanca(catalogo, i.equipe_id)
    const equipeNome =
      equipeId === i.equipe_id
        ? i.equipe_nome
        : ((catalogo?.equipes ?? []).find((e) => e.id === equipeId)?.nome ?? i.equipe_nome)
    const enc = equipeId ? encarregadoDaEquipe(catalogo, equipeId) : null
    navigate('/fotos/capture', {
      state: {
        foto: {
          producaoId: null,
          // o serviço do item já vai na foto
          servicoId: i.item_orcamentario_id ?? null,
          servicoNome: i.servico_nome ?? null,
          encarregadoId: enc?.id ?? null,
          encarregadoNome: enc?.nome ?? null,
          equipeId,
          equipeNome,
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
            {x.situacao === 'aberto' && (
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
          {aberto ? (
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
      {folha === 'compartilhar' && (
        <CompartilharSheet
          item={i}
          texto={textoParaCompartilhar(i, x.atendidoEm ?? new Date().toISOString(), kmCalculado)}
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
