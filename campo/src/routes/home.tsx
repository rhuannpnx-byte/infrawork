import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
  CalendarRange,
  Camera,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  HardHat,
  LineChart,
  Loader2,
  LogOut,
  Plus,
  Truck,
} from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { useAuth } from '@/features/auth/useAuth'
import { sessionStore, useIsAuthenticated, useSession } from '@/core/auth/SessionStore'
import { DadosNoAparelhoSheet } from '@/features/common/DadosNoAparelhoSheet'
import { ContaSheet } from '@/features/auth/ContaSheet'
import { PickerSheet } from '@/features/common/PickerSheet'
import { SyncStatusIndicator } from '@/features/common/SyncStatusIndicator'
import { useRodapeDaTela } from '@/features/common/useRodapeDaTela'
import { AndroidInstallButton } from '@/features/install/AndroidInstallButton'
import {
  servicosPorModo,
  useCatalogo,
  useEixosGuardados,
  useObra,
  useObras,
  useOutboxCounts,
} from '@/core/db/daos'
import { quandoGuardado } from '@/core/offline/pacotes'
import { sincronizarPacotes, usePacotesAndamento } from '@/core/offline/pacotesSync'
import { prontidaoDaObra, type ProntidaoDaObra } from '@/core/offline/prontidao'
import { useEstadosDosPacotes } from '@/core/offline/usePacotes'
import { useSyncStatus } from '@/core/sync/useSyncStatus'
import { refreshAllCatalogs, refreshCatalogo } from '@/core/sync/catalogSync'
import { cn } from '@/lib/cn'
import { ModuleCard } from '@/features/common/ModuleCard'
import { SeletorTema } from '@/features/common/SeletorTema'
import { contar, listar, plural } from '@/lib/texto'
import { hojeLocal } from '@/lib/datas'
import { obraComOrganograma, producaoLancadaFora } from '@/lib/equipes'
import { podeVerPainel } from '@/features/painel/papel'
import { MarcaIcone } from '@/features/marca/MarcaVisual'
import { useNomeDoSistema } from '@/lib/marca/useMarca'
import { PARTE_DIARIA_NAO_LIGADA } from '@/features/parteDiariaSiga/avisos'
import { resumoDasDemandas } from '@/features/demandas/regras'
import { useAgora, useDemandasDaObra } from '@/features/demandas/useDemandas'
import { useProgramacaoDaObra } from '@/features/programacao/useProgramacao'
import { useTrechosConcluidos } from '@/features/tarefas/useTarefa'
import { ParaFazer } from '@/routes/entrada/ParaFazer'
import { CartaoJornada } from '@/features/jornada/CartaoJornada'
import { useJornadaDaObra } from '@/features/jornada/useJornada'
import { useEntradaDasTarefas } from '@/routes/entrada/useEntrada'
import {
  chaveDoExecutor,
  nomeDoExecutor,
  resumoDaSemana,
  resumoTexto,
  semanaPadrao,
} from '@/features/programacao/regras'

/**
 * Home — hub do app de campo.
 *  1. Barra: logo + operador + sync + sair
 *  2. Obra atual (abre a escolha da obra)
 *  3. Pendências de envio e situação dos dados offline da obra: "Funciona sem sinal" só com tudo que os cartões
 *     da obra precisam guardado no aparelho (o catálogo, na conserva o eixo de cada rodovia e, na obra do SIGA, as
 *     listas do Carreteiro e da Parte Diária); baixando, mostra o andamento; faltando, diz o que falta. Tocar abre
 *     "Dados no aparelho"
 *  4. Módulos: Visão estratégica (só engenheiro, adm e god), Produção, Demandas (só na obra que tem tipos de demanda
 *     ou itens: os pendentes e um selo para vencidos ou vencendo), Programação (só na obra com itens na semana atual
 *     ou na próxima: quantos trechos e o % executado, já com o filtro que o apontador escolheu), Viagens, Fotos. Na obra ligada ao SIGA, no
 *     lugar de Viagens entra o Carreteiro (as viagens do caminhão, de terceiro ou próprio, vão para o SIGA) e aparece a Parte
 *     Diária (máquinas, veículos e equipamentos de pequeno porte, também gravada no SIGA)
 *  5. Tema (claro, escuro ou o do sistema)
 *
 * Na obra montada pelo organograma a entrada é a lista de tarefas: no lugar dos cartões Produção, Demandas e
 * Programação entra "Para fazer" (os itens de demanda e os trechos da semana, pela ordem do prazo), e o rodapé ganha
 * o botão "Lançar produção sem tarefa". Os outros módulos da obra ficam abaixo da lista, para quem tem acesso.
 */
/** As telas abertas pela entrada sabem de onde vieram: a seta delas volta no histórico, sem empilhar a entrada. */
const DA_ENTRADA = { state: { origem: '/' } }

export function HomeRoute() {
  const authed = useIsAuthenticated()
  const session = useSession()
  const nomeSistema = useNomeDoSistema()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const obras = useObras()
  const obraAtual = useObra(session?.obraAtualId)
  const catalogo = useCatalogo(session?.obraAtualId)
  const outbox = useOutboxCounts()
  const sync = useSyncStatus()
  const estados = useEstadosDosPacotes()
  const eixos = useEixosGuardados()
  const andamento = usePacotesAndamento()
  const demandas = useDemandasDaObra(session?.obraAtualId)
  const programacao = useProgramacaoDaObra(session?.obraAtualId)
  // a abertura de jornada da obra (vazia sem a capacidade: o cartão nem aparece)
  const jornada = useJornadaDaObra(session?.obraAtualId)
  const trechosConcluidos = useTrechosConcluidos(session?.obraAtualId)
  const agora = useAgora(60_000)
  // obra montada pelo organograma: a entrada é a lista do que falta fazer (demandas e programação juntas)
  const obraDasTarefas = obraAtual && catalogo && obraComOrganograma(catalogo) ? obraAtual.id : null
  const entrada = useEntradaDasTarefas({
    obraId: obraDasTarefas,
    demandas,
    programacao,
    conclusoes: trechosConcluidos,
  })
  // com o botão no rodapé, os avisos do app sobem para cima dele
  const rodapeRef = useRef<HTMLElement>(null)
  useRodapeDaTela(rodapeRef, !!obraDasTarefas)
  const [showPicker, setShowPicker] = useState(false)
  const [showDados, setShowDados] = useState(false)
  const [showConta, setShowConta] = useState(false)
  const [baixandoCatalogo, setBaixandoCatalogo] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [sincronizou, setSincronizou] = useState(false)
  // espaço do aparelho: fotos pendentes ficam guardadas até subir
  const [espaco, setEspaco] = useState<{ usado: number; total: number } | null>(null)
  useEffect(() => {
    void navigator.storage
      ?.estimate?.()
      .then((e) => e.quota && setEspaco({ usado: e.usage ?? 0, total: e.quota }))
      .catch(() => undefined)
  }, [outbox?.fotos])

  useEffect(() => {
    if (!authed) return
    void refreshCatalogs()
  }, [authed])

  async function refreshCatalogs() {
    setCatalogError(null)
    setBaixandoCatalogo(true)
    try {
      await refreshAllCatalogs()
      setSincronizou(true)
      // com os catálogos em dia, as listas do SIGA de cada obra (só baixa o que venceu)
      void sincronizarPacotes({ motivo: 'tela inicial' })
    } catch {
      setCatalogError('Sem conexão. O app usa os dados guardados no aparelho.')
    } finally {
      setBaixandoCatalogo(false)
    }
  }

  /** Baixa o catálogo da obra escolhida e, em seguida, as listas do SIGA dela. */
  function baixarDadosDaObra(id: string) {
    setBaixandoCatalogo(true)
    void refreshCatalogo(id)
      .catch(() => undefined)
      .then(() => {
        setBaixandoCatalogo(false)
        return sincronizarPacotes({ obraId: id, motivo: 'obra escolhida' })
      })
  }

  // uma obra só liberada: já fica selecionada (o apontador não precisa escolher)
  useEffect(() => {
    if (!authed || session?.obraAtualId || obras?.length !== 1) return
    sessionStore.patch({ obraAtualId: obras[0]!.id })
    baixarDadosDaObra(obras[0]!.id)
  }, [authed, session?.obraAtualId, obras])

  function selecionarObra(id: string) {
    sessionStore.patch({ obraAtualId: id })
    setShowPicker(false)
    baixarDadosDaObra(id)
  }

  if (!authed) return <Navigate to="/login" replace />
  const temObra = obraAtual != null
  const pronto = temObra && !!catalogo
  const nViagens = servicosPorModo(catalogo, 'viagens').length
  const motivo = !temObra ? 'Escolha a obra primeiro' : 'Os dados da obra ainda não foram baixados'
  // obra ligada ao SIGA: as viagens são as do Carreteiro de lá (quando o módulo está em simulação ou ligado)
  const obraDoSiga = !!catalogo?.obra?.producao_externa
  const modoCarreteiro = catalogo?.obra?.carreteiro_externo
  const carreteiroLigado = modoCarreteiro === 'simulacao' || modoCarreteiro === 'ligada'
  const carreteiroDesligado = 'O Carreteiro desta obra ainda não está ligado'
  // a Parte Diária só existe na obra ligada ao SIGA; desligada, o cartão aparece apagado, com o motivo
  const modoParteDiaria = catalogo?.obra?.parte_diaria_externa
  const parteDiariaLigada = modoParteDiaria === 'simulacao' || modoParteDiaria === 'ligada'
  // o que o SIGA desliga na obra nem aparece (o cartão volta enquanto houver envio pendente ou recusado nele)
  const producaoOculta =
    pronto && producaoLancadaFora(catalogo) && !outbox?.producao && !outbox?.recusadosProducao
  const carreteiroOculto =
    pronto && !carreteiroLigado && !outbox?.carreteiroSiga && !outbox?.recusadosCarreteiroSiga
  const parteDiariaOculta =
    pronto && !parteDiariaLigada && !outbox?.parteDiariaSiga && !outbox?.recusadosParteDiariaSiga
  // Obra montada pelo organograma: toda foto nasce de uma tarefa ou de um lançamento, e o cartão Fotos sai da
  // entrada. Ele volta, como "Fotos a enviar", só enquanto houver foto esperando a internet.
  const fotosDaTarefa = pronto && obraComOrganograma(catalogo)
  const fotosOcultas = fotosDaTarefa && !outbox?.fotos
  // demandas do cliente: o cartão só aparece na obra que tem tipos de demanda ou itens
  const listaDemandas = demandas.lista
  const temDemandas =
    !!listaDemandas &&
    !listaDemandas.semSuporte &&
    (listaDemandas.tipos.length > 0 || listaDemandas.itens.length > 0)
  const resumoDemandas = resumoDasDemandas(demandas.itens, agora)
  // programação semanal: a semana que a tela abre (a atual, ou a próxima quando a atual não tem itens), com o filtro
  const qualSemana = semanaPadrao(programacao.semanas)
  const itensDaSemana = programacao.itensDe(programacao.semanas[qualSemana])
  const executorFiltrado = programacao.filtro.executor
    ? programacao.semanas[qualSemana]?.itens.find(
        (i) => chaveDoExecutor(i) === programacao.filtro.executor,
      )
    : null
  // o que a obra precisa para trabalhar sem sinal, e o que já está guardado
  const prontidao = prontidaoDaObra({
    catalogo,
    estados: estados ?? [],
    baixandoCatalogo: baixandoCatalogo && sync.online,
    baixando: (modulo) =>
      andamento.rodando &&
      andamento.fila.some((a) => a.obraId === session?.obraAtualId && a.modulo === modulo),
    eixos: eixos ?? [],
    demandas: listaDemandas,
    programacao: programacao.guardada,
  })

  return (
    <main className="flex min-h-svh flex-col bg-bg-base">
      <header className="sticky top-0 z-10 border-b border-border bg-bg-base pt-safe pl-safe pr-safe">
        <h1 className="sr-only">{nomeSistema === 'InfraWork' ? 'InfraWork Campo' : nomeSistema}</h1>
        <div className="flex items-center gap-3 py-2 pl-4 pr-2">
          <MarcaIcone className="h-10 w-10 flex-shrink-0" />
          {session?.userNome ? (
            <button
              type="button"
              onClick={() => setShowConta(true)}
              aria-label={`Conta de ${session.userNome}: senha`}
              className="min-h-touch min-w-0 flex-1 truncate border-l border-border pl-3 text-left text-sm text-on-surface-dim hover:text-on-surface"
            >
              {session.userNome}
            </button>
          ) : (
            <span className="flex-1" />
          )}
          <div className="flex flex-shrink-0 items-center gap-1">
            <AndroidInstallButton />
            <SyncStatusIndicator />
            <Button variant="ghost" size="icon" onClick={() => void logout()} aria-label="Sair">
              <LogOut className="h-5 w-5" />
            </Button>
          </div>
        </div>
        {catalogError && <div className="px-4 pb-2 text-xs text-warn">{catalogError}</div>}
        {espaco && espaco.usado / espaco.total > 0.8 && (
          <div className="px-4 pb-2 text-xs text-bad">
            Pouco espaço no aparelho ({Math.round((100 * espaco.usado) / espaco.total)}% usado).
            Conecte-se à internet para enviar as fotos que estão aguardando.
          </div>
        )}
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 space-y-3 px-4 pb-4 pt-3">
        <ObraAtualCard
          codigo={obraAtual?.codigo}
          nome={obraAtual?.nome}
          totalObras={obras?.length ?? 0}
          sincronizou={sincronizou}
          onPick={() => setShowPicker(true)}
        />

        {outbox && (outbox.total > 0 || outbox.recusados > 0) && (
          <div className="flex items-start gap-2 px-1 text-xs text-on-surface-dim">
            <span
              className={cn(
                'mt-1.5 h-2 w-2 flex-shrink-0 rounded-full',
                outbox.recusados > 0 ? 'bg-bad' : 'animate-pulse bg-warn',
              )}
            />
            <span>
              {[
                outbox.producao > 0
                  ? contar(outbox.producao, 'lançamento de produção', 'lançamentos de produção')
                  : null,
                outbox.fichas > 0
                  ? contar(outbox.fichas, 'ficha de viagens', 'fichas de viagens')
                  : null,
                outbox.carreteiroSiga > 0
                  ? contar(outbox.carreteiroSiga, 'ficha do Carreteiro', 'fichas do Carreteiro')
                  : null,
                outbox.parteDiariaSiga > 0
                  ? contar(outbox.parteDiariaSiga, 'parte diária', 'partes diárias')
                  : null,
                outbox.fotos > 0 ? contar(outbox.fotos, 'foto', 'fotos') : null,
                outbox.demandas > 0
                  ? contar(outbox.demandas, 'atendimento de demanda', 'atendimentos de demanda')
                  : null,
                outbox.trechos > 0
                  ? contar(outbox.trechos, 'trecho concluído', 'trechos concluídos')
                  : null,
                outbox.jornadas > 0
                  ? contar(outbox.jornadas, 'abertura de jornada', 'aberturas de jornada')
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              {outbox.total > 0 ? ' aguardando rede' : ''}
              {outbox.recusados > 0 && (
                <span className="text-bad">
                  {outbox.total > 0 ? ' · ' : ''}
                  {contar(outbox.recusados, 'recusado', 'recusados')} em{' '}
                  {listar(
                    [
                      outbox.recusadosProducao > 0 ? 'Produção' : null,
                      outbox.recusadosFichas > 0 ? 'Viagens' : null,
                      outbox.recusadosCarreteiroSiga > 0 ? 'Carreteiro' : null,
                      outbox.recusadosParteDiariaSiga > 0 ? 'Parte Diária' : null,
                      outbox.recusadosDemandas > 0 ? 'Demandas' : null,
                      outbox.recusadosTrechos > 0 ? 'Programação' : null,
                      outbox.recusadosJornadas > 0 ? 'Jornada' : null,
                    ].filter((x): x is string => x != null),
                  )}
                  : abra e corrija
                </span>
              )}
            </span>
          </div>
        )}

        {temObra &&
          catalogo !== undefined &&
          estados !== undefined &&
          eixos !== undefined &&
          listaDemandas !== undefined &&
          programacao.guardada !== undefined && (
            <SituacaoSemSinal
              prontidao={prontidao}
              online={sync.online}
              onAbrir={() => setShowDados(true)}
            />
          )}

        {/* a abertura de jornada da equipe (obra de conserva com a capacidade): em destaque, antes das tarefas */}
        {jornada && <CartaoJornada lista={jornada.lista} online={sync.online} />}

        {obraDasTarefas && (
          <ParaFazer
            obraId={obraDasTarefas}
            entrada={entrada}
            agora={agora}
            hoje={hojeLocal()}
            online={sync.online}
            lancaProducao={!producaoLancadaFora(catalogo)}
            filtrarProgramacao={(executor) => programacao.definirFiltro({ frente: null, executor })}
          />
        )}

        {/* enquanto o catálogo da obra é lido do aparelho ainda não se sabe quais cartões ela tem */}
        <div className="space-y-2" hidden={temObra && catalogo === undefined}>
          {podeVerPainel(session?.role) && (
            <ModuleCard
              icon={<LineChart className="h-5 w-5" strokeWidth={1.8} />}
              title="Visão estratégica"
              subtitle="Avanço, serviços e equipes"
              badge={0}
              enabled={temObra}
              motivo={motivo}
              onClick={() => navigate('/painel')}
              testId="card-visao-estrategica"
            />
          )}
          {!obraDasTarefas && !producaoOculta && (
            <ModuleCard
              icon={<HardHat className="h-5 w-5" strokeWidth={1.8} />}
              title="Produção"
              subtitle={
                pronto && producaoLancadaFora(catalogo)
                  ? 'A produção desta obra é lançada no SIGA'
                  : 'Serviços executados no dia'
              }
              badge={outbox?.producao ?? 0}
              recusados={outbox?.recusadosProducao ?? 0}
              enabled={pronto && !producaoLancadaFora(catalogo)}
              motivo={pronto ? 'A produção desta obra é lançada no SIGA' : motivo}
              onClick={() => navigate('/producao', DA_ENTRADA)}
              testId="card-producao"
            />
          )}
          {!obraDasTarefas && temObra && temDemandas && (
            <ModuleCard
              icon={<ClipboardCheck className="h-5 w-5" strokeWidth={1.8} />}
              title="Demandas"
              subtitle={
                resumoDemandas.pendentes > 0
                  ? `${contar(resumoDemandas.pendentes, 'item pendente', 'itens pendentes')} do cliente`
                  : 'Nenhum item pendente'
              }
              badge={outbox?.demandas ?? 0}
              recusados={outbox?.recusadosDemandas ?? 0}
              selo={
                resumoDemandas.vencidos > 0
                  ? { texto: contar(resumoDemandas.vencidos, 'vencido', 'vencidos'), tom: 'bad' }
                  : resumoDemandas.vencendo > 0
                    ? { texto: `${resumoDemandas.vencendo} vencendo`, tom: 'warn' }
                    : null
              }
              enabled
              onClick={() => navigate('/demandas', DA_ENTRADA)}
              testId="card-demandas"
            />
          )}
          {!obraDasTarefas && temObra && programacao.tem && (
            <ModuleCard
              icon={<CalendarRange className="h-5 w-5" strokeWidth={1.8} />}
              title="Programação"
              subtitle={[
                qualSemana === 'proxima' ? 'Próxima semana' : null,
                executorFiltrado ? nomeDoExecutor(executorFiltrado) : null,
                resumoTexto(resumoDaSemana(itensDaSemana)),
              ]
                .filter(Boolean)
                .join(' · ')}
              badge={0}
              enabled
              onClick={() => navigate('/programacao', DA_ENTRADA)}
              testId="card-programacao"
            />
          )}
          {obraDoSiga ? (
            !carreteiroOculto && (
              <ModuleCard
                icon={<Truck className="h-5 w-5" strokeWidth={1.8} />}
                title="Carreteiro"
                subtitle={
                  pronto && !carreteiroLigado
                    ? carreteiroDesligado
                    : 'Ficha do caminhão e as viagens'
                }
                badge={outbox?.carreteiroSiga ?? 0}
                recusados={outbox?.recusadosCarreteiroSiga ?? 0}
                enabled={pronto && carreteiroLigado}
                motivo={pronto ? carreteiroDesligado : motivo}
                onClick={() => navigate('/carreteiro-siga', DA_ENTRADA)}
                testId="card-carreteiro-siga"
              />
            )
          ) : (
            // na lista de tarefas, o cartão de Viagens só aparece na obra que lança por viagens
            (!obraDasTarefas || nViagens > 0 || !!outbox?.fichas || !!outbox?.recusadosFichas) && (
              <ModuleCard
                icon={<Truck className="h-5 w-5" strokeWidth={1.8} />}
                title="Viagens"
                subtitle={
                  pronto && nViagens === 0
                    ? 'Nenhum serviço da obra é lançado por viagens'
                    : 'Ficha do caminhão e as viagens'
                }
                badge={outbox?.fichas ?? 0}
                recusados={outbox?.recusadosFichas ?? 0}
                enabled={pronto && nViagens > 0}
                motivo={pronto ? 'Nenhum serviço da obra é lançado por viagens' : motivo}
                onClick={() => navigate('/carreteiro', DA_ENTRADA)}
              />
            )
          )}
          {obraDoSiga && !parteDiariaOculta && (
            <ModuleCard
              icon={<ClipboardList className="h-5 w-5" strokeWidth={1.8} />}
              title="Parte Diária"
              subtitle={
                pronto && !parteDiariaLigada
                  ? PARTE_DIARIA_NAO_LIGADA
                  : 'Máquinas, veículos e pequeno porte'
              }
              badge={outbox?.parteDiariaSiga ?? 0}
              recusados={outbox?.recusadosParteDiariaSiga ?? 0}
              enabled={pronto && parteDiariaLigada}
              motivo={pronto ? PARTE_DIARIA_NAO_LIGADA : motivo}
              onClick={() => navigate('/parte-diaria-siga', DA_ENTRADA)}
              testId="card-parte-diaria-siga"
            />
          )}
          {!fotosOcultas && (
            <ModuleCard
              icon={<Camera className="h-5 w-5" strokeWidth={1.8} />}
              title={fotosDaTarefa ? 'Fotos a enviar' : 'Fotos'}
              subtitle={fotosDaTarefa ? 'Esperando a internet' : "Com local e marca d'água"}
              badge={outbox?.fotos ?? 0}
              enabled={pronto}
              motivo={motivo}
              onClick={() => navigate('/fotos', DA_ENTRADA)}
              testId="card-fotos"
            />
          )}
        </div>

        <SeletorTema className="pt-1" />
      </div>

      <footer
        ref={rodapeRef}
        className="sticky bottom-0 border-t border-border bg-bg-panel pb-safe pl-safe pr-safe"
      >
        {obraDasTarefas && !producaoOculta && (
          <div className="mx-auto w-full max-w-2xl px-4 pt-2">
            <Button
              variant="outline"
              size="lg"
              className="w-full"
              disabled={producaoLancadaFora(catalogo)}
              title={producaoLancadaFora(catalogo) ? 'A produção desta obra é lançada no SIGA' : undefined}
              onClick={() => navigate('/producao', DA_ENTRADA)}
              data-testid="lancar-sem-tarefa"
            >
              <Plus className="h-5 w-5" aria-hidden />
              Lançar produção sem tarefa
              {(outbox?.recusadosProducao ?? 0) > 0 && (
                <span className="selo bg-bad/15 text-bad">
                  {contar(outbox!.recusadosProducao, 'recusado', 'recusados')}
                </span>
              )}
            </Button>
          </div>
        )}
        <div className="tabular mx-auto flex h-9 w-full max-w-2xl items-center justify-between px-4 text-2xs text-on-surface-muted">
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                sync.syncing
                  ? 'animate-pulse bg-info'
                  : sync.lastSyncAt
                    ? 'bg-ok'
                    : 'bg-on-surface-muted',
              )}
            />
            {sync.syncing
              ? 'Enviando…'
              : sync.lastSyncAt
                ? `Sincronizado às ${new Date(sync.lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                : 'Ainda não sincronizado'}
          </span>
          <span>Campo v{__APP_VERSION__}</span>
        </div>
      </footer>

      <PickerSheet
        open={showPicker}
        title="Selecionar obra"
        items={obras ?? []}
        label={(o) => o.codigo}
        sublabel={(o) => o.nome}
        onPick={(o) => selecionarObra(o.id)}
        onDismiss={() => setShowPicker(false)}
        searchHint="Buscar obra"
        emptyMessage="Nenhuma obra liberada para você. Peça ao engenheiro para liberar o acesso."
        emptyAction={{ label: 'Atualizar', onClick: () => void refreshCatalogs() }}
      />
      {showDados && <DadosNoAparelhoSheet onDismiss={() => setShowDados(false)} />}
      {showConta && <ContaSheet onDismiss={() => setShowConta(false)} />}
    </main>
  )
}

// ----------------------------------------------------------------------------
//  Componentes locais
// ----------------------------------------------------------------------------

/**
 * A obra funciona sem sinal? Diz a verdade sobre o que está guardado no aparelho: pronto (com a data dos dados),
 * baixando (o que falta e quantas partes já estão) ou faltando (o que falta e por quê). Tocar abre "Dados no
 * aparelho", com o detalhe por obra e módulo e o botão de atualizar.
 */
function SituacaoSemSinal({
  prontidao,
  online,
  onAbrir,
}: {
  prontidao: ProntidaoDaObra
  online: boolean
  onAbrir: () => void
}) {
  const { situacao, pecas, desde, atualizando } = prontidao
  const faltam = pecas.filter((p) => p.guardadoEm == null)
  const prontas = pecas.length - faltam.length
  const motivos = faltam.map((p) => p.motivo).filter((m): m is string => m != null)
  const oQueFalta = listar(faltam.map((p) => p.nome))
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-haspopup="dialog"
      data-testid="situacao-sem-sinal"
      data-situacao={situacao}
      className="flex min-h-touch w-full items-center gap-2 rounded-md px-1 text-left text-xs text-on-surface-dim hover:text-on-surface"
    >
      {situacao === 'baixando' && (
        <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin" aria-hidden />
      )}
      <span className={cn('min-w-0 flex-1', situacao === 'faltando' && 'text-warn')}>
        {situacao === 'pronto' &&
          `Funciona sem sinal · dados de ${desde != null ? quandoGuardado(desde) : '—'}${atualizando ? ' · atualizando…' : ''}`}
        {situacao === 'baixando' &&
          `Baixando para usar sem sinal: ${oQueFalta}… (${prontas} de ${pecas.length} ${plural(prontas, 'parte pronta', 'partes prontas')})`}
        {situacao === 'faltando' &&
          `Ainda não funciona sem sinal: falta baixar ${oQueFalta}.${online ? '' : ' Conecte-se à internet.'}`}
        {motivos.map((m) => (
          <span key={m} className="block">
            {m}
          </span>
        ))}
      </span>
      <ChevronRight className="h-4 w-4 flex-shrink-0" aria-hidden />
    </button>
  )
}

function ObraAtualCard({
  codigo,
  nome,
  totalObras,
  sincronizou,
  onPick,
}: {
  codigo: string | undefined
  nome: string | undefined
  totalObras: number
  sincronizou: boolean
  onPick: () => void
}) {
  const temObra = codigo != null
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        'group w-full rounded-md text-left',
        'border border-border-strong bg-bg-panel',
        'transition-colors duration-150 ease-out',
        'hover:border-accent active:border-accent',
      )}
    >
      <div className="flex items-center gap-4 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="rotulo">Obra atual</p>
          <p
            className={cn(
              'tabular mt-1 truncate text-xl font-semibold',
              temObra ? 'text-on-surface' : 'text-on-surface-muted',
            )}
          >
            {temObra ? codigo : 'Selecionar obra'}
          </p>
          <p className={cn('mt-0.5 text-xs text-on-surface-dim', temObra && 'truncate')}>
            {temObra
              ? nome
              : totalObras > 0
                ? `${contar(totalObras, 'obra', 'obras')} ${plural(totalObras, 'liberada', 'liberadas')}`
                : sincronizou
                  ? 'Nenhuma obra liberada para você. Peça ao engenheiro para liberar a obra.'
                  : 'Buscando as obras liberadas…'}
          </p>
        </div>
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-md border border-border-strong text-on-surface-dim transition-colors group-hover:border-accent group-hover:text-accent">
          <ChevronRight className="h-5 w-5" />
        </div>
      </div>
    </button>
  )
}
