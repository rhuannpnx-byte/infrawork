import { AvisoSemLinhaDeBase } from '@/features/acompanhamento/components/AvisoSemLinhaDeBase'
import { type ReactNode, useEffect, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireObra } from '@/components/layout/RequireObra'
import { Secao } from '@/components/ui/secao'
import { BarraAvanco, FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { ErroConsulta, EstadoConsulta } from '@/components/ui/estado'
import { CurvaS, reaisCurto } from '@/components/charts/CurvaS'
import { useCurvaSValor } from '@/features/acompanhamento/hooks/curva-valor'
import { useProducao } from '@/features/acompanhamento/hooks/producao'
import { useBaseline } from '@/features/planejamento/hooks/planejamentos'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { FaixaObra } from '@/features/painel/FaixaObra'
import { useFaixasPrevistas } from '@/features/painel/faixas-previstas'
import { contar } from '@/lib/rotulos'
import { PulseBlock } from '@/components/ui/PulseBlock'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useCapacidades } from '@/features/integracoes/hooks'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'
import {
  useDashboardResumo,
  useProducoesDashboard
} from '@/features/acompanhamento/hooks/dashboard'
import { useFotosGeo } from '@/features/acompanhamento/hooks/fotos'
import {
  useDashboardFiltrosStore,
  useJanelaAcompanhamento
} from '@/features/acompanhamento/stores/dashboard-filtros'
import { useMapaPrefsStore } from '@/features/acompanhamento/stores/mapa-prefs'
import { agruparSequencias, producaoSemFoto } from '@/features/acompanhamento/lib/sequencia-ataque'
import {
  AjudaProdutividadeEquipes,
  ProdutividadeEquipes
} from '@/features/acompanhamento/components/dashboard/ProdutividadeEquipes'
import { MapaFotosDashboard } from '@/features/acompanhamento/components/dashboard/MapaFotosDashboard'
import { TimelineApontamentos } from '@/features/acompanhamento/components/dashboard/TimelineApontamentos'
import { CalendarHeatmap } from '@/features/acompanhamento/components/dashboard/CalendarHeatmap'
import { AlertasLateral } from '@/features/acompanhamento/components/dashboard/AlertasLateral'
import { PrevistoRealizadoPainel } from '@/features/acompanhamento/components/dashboard/PrevistoRealizadoPainel'
import { BarraPeriodo } from '@/features/acompanhamento/components/servico/BarraPeriodo'
import {
  ListaServicos,
  type LinhaLista
} from '@/features/acompanhamento/components/servico/ListaServicos'
import { PainelServico } from '@/features/acompanhamento/components/servico/PainelServico'
import { useSeriesObra } from '@/features/acompanhamento/hooks/series'
import { sinaisDaObra } from '@/features/acompanhamento/lib/analise-servico'
import { ConsumoMateriaisPainel } from '@/features/acompanhamento/components/dashboard/ConsumoMateriais'
import { PainelContratos } from '@/features/conserva/disponibilidade/components/PainelContrato'
import { usePainelConserva } from '@/features/conserva/disponibilidade/hooks'
import { useModalidadeDoEscopo } from '@/features/conserva/modalidade'

export function AcompanhamentoIndex(): ReactNode {
  // O cliente não vê o dashboard: para ele o módulo abre no calendário previsto e executado.
  const role = useAuthStore((s) => s.profile?.role ?? null)
  const navigate = useNavigate()
  useEffect(() => {
    if (role === 'cliente') void navigate({ to: '/acompanhamento/calendario', replace: true })
  }, [role, navigate])
  if (role === 'cliente') return null

  return (
    <RequireObra pageTitle="Acompanhamento">
      <DashboardOuPainel />
    </RequireObra>
  )
}

/**
 * Na empresa com a capacidade conserva_disponibilidade, a obra de conserva com contrato medido por disponibilidade abre
 * no Painel do contrato (medido × contratado, prazo, mobilização); as demais, no Dashboard do plano.
 */
function DashboardOuPainel(): ReactNode {
  const { obraId, empresaId } = useCurrentScope()
  const modalidade = useModalidadeDoEscopo()
  const capacidades = useCapacidades(modalidade === 'conserva' ? empresaId : null)
  const conserva = modalidade === 'conserva' && capacidades.data?.conserva_disponibilidade === true
  const painel = usePainelConserva(conserva ? obraId : null)
  if (modalidade === 'conserva' && capacidades.isLoading)
    return <PulseBlock h={256} className="m-5" />
  if (conserva && painel.isPending) return <PulseBlock h={256} className="m-5" />
  if (conserva && painel.data?.contratos.length) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader
          title="Painel do contrato"
          subtitle="Medido × contratado, prazo, mobilização do mês, extras e produção das equipes."
        />
        <div className="flex-1 overflow-auto p-5">
          <PainelContratos painel={painel.data} />
        </div>
      </div>
    )
  }
  if (conserva && painel.isError) {
    return (
      <div className="p-5">
        <ErroConsulta
          erro={painel.error}
          oQue="o painel do contrato"
          aoTentar={() => void painel.refetch()}
        />
      </div>
    )
  }
  return <DashboardAcompanhamento />
}

function DashboardAcompanhamento(): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId!

  const servicoItemId = useDashboardFiltrosStore((s) => s.servico_item_id)
  const setServicoItem = useDashboardFiltrosStore((s) => s.setServicoItem)
  const janela = useJanelaAcompanhamento()
  const periodo = useMemo(() => ({ de: janela.de, ate: janela.ate }), [janela.de, janela.ate])

  const consultaSeries = useSeriesObra(obraId)
  const series = consultaSeries.data
  const consultaResumo = useDashboardResumo(obraId, janela.dias)
  const curvaValor = useCurvaSValor(obraId)
  const { data: linhaBase } = useBaseline(obraId)
  const { data: trechosObra = [] } = useObraTrechos(obraId)
  const { data: producaoObra = [] } = useProducao(obraId)
  const { data: faixasPrevistas = [] } = useFaixasPrevistas(linhaBase?.id)
  const { data: resumo, isLoading: loadingResumo } = consultaResumo
  const { data: prodsDash = [] } = useProducoesDashboard(
    obraId,
    janela.de,
    janela.ate,
    servicoItemId
  )
  const { data: fotosGeo = [] } = useFotosGeo(obraId)
  const mostrarSeqMapa = useMapaPrefsStore((s) => s.mostrarSequenciaAtaque)
  const sequenciasMapa = useMemo(
    () => (mostrarSeqMapa ? agruparSequencias(fotosGeo, prodsDash) : []),
    [mostrarSeqMapa, fotosGeo, prodsDash]
  )
  const avisosSemFotoMapa = useMemo(
    () => (mostrarSeqMapa ? producaoSemFoto(fotosGeo, prodsDash) : []),
    [mostrarSeqMapa, fotosGeo, prodsDash]
  )

  const r = resumo?.resumo

  // os sinais de cada serviço no período (a mesma conta da tela Previsto e realizado)
  const linhasServicos = useMemo<LinhaLista[]>(() => {
    if (!series) return []
    const situacao = new Map(
      (resumo?.previsto_realizado ?? []).map((i) => [i.item_orcamentario_id, i.status])
    )
    return sinaisDaObra(series, periodo).map((s) => ({
      ...s,
      situacao: situacao.get(s.id) ?? null
    }))
  }, [series, resumo, periodo])
  const servicoAtual = servicoItemId && series?.servicos[servicoItemId] ? servicoItemId : null

  // dias com lançamento no período (do serviço, quando há filtro)
  const diasComProducao = useMemo(() => {
    const dias = new Set<string>()
    for (const p of prodsDash) if (Number(p.qtd_convertida ?? 0) > 0) dias.add(p.data)
    return dias.size
  }, [prodsDash])

  const criticos = r?.alertas_criticos ?? 0
  // o resumo falhou e não há dado anterior: os blocos que dependem dele saem, em vez de dizer "nenhum"
  const semResumo = !!consultaResumo.error && !resumo
  // enquanto o resumo carrega, o bloco mostra o esqueleto e não o texto de vazio
  const comResumo = (altura: number, bloco: ReactNode): ReactNode =>
    loadingResumo ? <PulseBlock h={altura} /> : semResumo ? null : bloco

  return (
    <div className="flex flex-col h-full">
      <PageHeader title="Dashboard" />
      <AvisoSemLinhaDeBase obraId={obraId} />

      <div className="flex-1 overflow-auto">
        <BarraPeriodo
          servicos={linhasServicos.map((l) => ({
            valor: l.id,
            rotulo: [l.codigo, l.descricao].filter(Boolean).join(' · ')
          }))}
        />

        <div className="p-5 flex flex-col gap-6">
          {consultaResumo.error ? (
            <ErroConsulta
              erro={consultaResumo.error}
              oQue="o resumo da obra"
              aoTentar={() => void consultaResumo.refetch()}
            />
          ) : null}

          {semResumo ? null : (
            <FaixaIndicadores rotulo="Indicadores do período">
              <Indicador
                rotulo="Avanço físico"
                carregando={loadingResumo}
                valor={
                  r?.avanco_pct != null ? `${formatNumber(Number(r.avanco_pct) * 100, 1)}%` : '—'
                }
              >
                {r?.avanco_pct != null ? <BarraAvanco valor={Number(r.avanco_pct)} /> : null}
                <span>
                  {r?.avanco_pct == null ? 'sem linha de base vigente' : 'ponderado pela receita'}
                </span>
              </Indicador>
              <Indicador
                rotulo="Dias com produção"
                carregando={loadingResumo}
                valor={formatNumber(diasComProducao, 0)}
                unidade={`de ${janela.dias}`}
              >
                <span>{servicoAtual ? 'do serviço no período' : 'no período'}</span>
              </Indicador>
              <Indicador
                rotulo="Equipes hoje"
                carregando={loadingResumo}
                valor={formatNumber(r?.equipes_ativas_hoje ?? 0, 0)}
              >
                <span>{r?.equipes_ativas_semana ?? 0} nesta semana</span>
              </Indicador>
              <Indicador
                rotulo="Cobertura de fotos"
                carregando={loadingResumo}
                valor={
                  r?.cobertura_fotografica_pct != null
                    ? `${formatNumber(Number(r.cobertura_fotografica_pct) * 100, 0)}%`
                    : '—'
                }
              >
                <span>{contar(r?.fotos_com_geo ?? 0, 'foto com GPS', 'fotos com GPS')}</span>
              </Indicador>
              <Indicador
                rotulo="Alertas críticos"
                carregando={loadingResumo}
                tom={criticos > 0 ? 'danger' : 'neutro'}
                valor={formatNumber(criticos, 0)}
              >
                <span>
                  {contar(r?.alertas_abertos_total ?? 0, 'alerta aberto', 'alertas abertos')}
                </span>
              </Indicador>
            </FaixaIndicadores>
          )}

          {servicoAtual && series ? (
            <Grupo titulo="Serviço">
              <PainelServico
                series={series}
                servicoId={servicoAtual}
                periodo={periodo}
                linhas={prodsDash}
              />
              {/* com um serviço em foco, os alertas da obra só aparecem quando existem */}
              {resumo?.alertas_criticos?.length ? (
                <AlertasLateral alertas={resumo.alertas_criticos} obraId={obraId} altura={220} />
              ) : null}
              <FaixaObra producao={producaoObra} trechos={trechosObra} previsto={faixasPrevistas} />
            </Grupo>
          ) : (
            <>
              <Grupo titulo="Prazo e avanço">
                <div
                  className={
                    semResumo
                      ? 'grid grid-cols-1 gap-3'
                      : 'grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-3'
                  }
                >
                  <Secao titulo="Curva S" nota="valor previsto e executado de todos os serviços">
                    <EstadoConsulta
                      consulta={curvaValor}
                      oQue="a curva S"
                      vazio={curvaValor.pontos.length === 0}
                      textoVazio="A curva S aparece quando a obra tem linha de base vigente com o cronograma calculado."
                    >
                      <CurvaS
                        pontos={curvaValor.pontos}
                        formatar={reaisCurto}
                        rotuloRealizado="Executado"
                        faixa={periodo}
                      />
                      <div className="mt-3 border-t border-border pt-3">
                        <PrevistoRealizadoPainel
                          valor={curvaValor.pontos}
                          de={janela.de}
                          ate={janela.ate}
                        />
                      </div>
                    </EstadoConsulta>
                  </Secao>
                  {comResumo(
                    352,
                    <AlertasLateral
                      alertas={resumo?.alertas_criticos ?? []}
                      obraId={obraId}
                      altura={352}
                    />
                  )}
                </div>
                <FaixaObra
                  producao={producaoObra}
                  trechos={trechosObra}
                  previsto={faixasPrevistas}
                />
              </Grupo>

              <Grupo titulo="Serviços">
                {consultaSeries.error ? (
                  <ErroConsulta
                    erro={consultaSeries.error}
                    oQue="os serviços"
                    aoTentar={() => void consultaSeries.refetch()}
                  />
                ) : (
                  <div className="overflow-hidden rounded border border-border bg-bg-panel">
                    <ListaServicos
                      linhas={linhasServicos}
                      selecionado={null}
                      aoEscolher={setServicoItem}
                      carregando={consultaSeries.isLoading}
                      compacta
                    />
                  </div>
                )}
              </Grupo>
            </>
          )}

          <Grupo titulo="Materiais e combustível">
            <ConsumoMateriaisPainel obraId={obraId} de={janela.de} ate={janela.ate} />
          </Grupo>

          <Grupo titulo="Equipes">
            <Secao
              titulo="Produtividade das equipes"
              nota={servicoAtual ? 'no serviço, no período' : 'por serviço, no período'}
              acoes={<AjudaProdutividadeEquipes />}
            >
              <ProdutividadeEquipes linhas={prodsDash} series={series} />
            </Secao>
          </Grupo>

          <Grupo titulo="Registros de campo">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {comResumo(
                240,
                <TimelineApontamentos itens={resumo?.ultimos_apontamentos ?? []} altura={240} />
              )}
              {comResumo(240, <CalendarHeatmap data={resumo?.cobertura_mes ?? []} altura={240} />)}
            </div>
            <MapaFotosDashboard
              fotos={fotosGeo}
              sequencias={sequenciasMapa}
              avisosSemFoto={avisosSemFotoMapa}
              altura={420}
            />
          </Grupo>
        </div>
      </div>
    </div>
  )
}

/** Grupo de blocos do dashboard, com o rótulo de seção sobre uma linha. */
function Grupo({ titulo, children }: { titulo: string; children: ReactNode }): ReactNode {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3">
      <h2 className="flex items-center gap-3 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
        {titulo}
        <span aria-hidden className="h-px flex-1 bg-border-strong" />
      </h2>
      {children}
    </section>
  )
}
