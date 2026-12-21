import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { LoginRoute } from '@/routes/login'
import { DefinirSenhaRoute } from '@/routes/definir-senha'
import { HomeRoute } from '@/routes/home'
import { ProducaoListRoute } from '@/routes/producao/list'
import { ProducaoLancadaRoute } from '@/routes/producao/semTarefa'
import { ProducaoSetupRoute } from '@/routes/producao/setup'
import { ProducaoSessionRoute } from '@/routes/producao/session'
import { CarreteiroIndexRoute } from '@/routes/carreteiro/index'
import { CarreteiroStep0Route } from '@/routes/carreteiro/step0'
import { CarreteiroStep1Route } from '@/routes/carreteiro/step1'
import { CarreteiroStep2Route } from '@/routes/carreteiro/step2'
import { CarreteiroSuccessRoute } from '@/routes/carreteiro/success'
import { useCarreteiroStore } from '@/features/carreteiro/carreteiroStore'
import { bootstrapAutoSave } from '@/features/carreteiro/draftCarreteiroRepo'
import { CarreteiroSigaIndexRoute } from '@/routes/carreteiro-siga/index'
import { CarreteiroSigaStep0Route } from '@/routes/carreteiro-siga/step0'
import { CarreteiroSigaStep1Route } from '@/routes/carreteiro-siga/step1'
import { CarreteiroSigaStep2Route } from '@/routes/carreteiro-siga/step2'
import { CarreteiroSigaSuccessRoute } from '@/routes/carreteiro-siga/success'
import { useCarreteiroSigaStore } from '@/features/carreteiroSiga/carreteiroSigaStore'
import { bootstrapAutoSaveCarreteiroSiga } from '@/features/carreteiroSiga/draftCarreteiroSigaRepo'
import { ParteDiariaSigaIndexRoute } from '@/routes/parte-diaria-siga/index'
import { ParteDiariaSigaStep0Route } from '@/routes/parte-diaria-siga/step0'
import { ParteDiariaSigaStep1Route } from '@/routes/parte-diaria-siga/step1'
import { ParteDiariaSigaStep2Route } from '@/routes/parte-diaria-siga/step2'
import { ParteDiariaSigaSuccessRoute } from '@/routes/parte-diaria-siga/success'
import { useParteDiariaSigaStore } from '@/features/parteDiariaSiga/parteDiariaSigaStore'
import { bootstrapAutoSaveParteDiariaSiga } from '@/features/parteDiariaSiga/draftParteDiariaSigaRepo'
import { FotosListRoute } from '@/routes/fotos/list'
import { DemandasListRoute } from '@/routes/demandas/list'
import { DemandaItemRoute } from '@/routes/demandas/item'
import { ProgramacaoRoute } from '@/routes/programacao/index'
import { TarefaDoTrechoRoute } from '@/routes/programacao/tarefa'
import { FotosCaptureRoute } from '@/routes/fotos/capture'
import { JornadaRoute } from '@/routes/jornada/tela'
import { TarefaEmAndamentoRoute } from '@/routes/execucao/tarefa'
import { useIsAuthenticated, useSession, useTokenValid } from '@/core/auth/SessionStore'
import { podeVerPainel } from '@/features/painel/papel'
import { ReauthBanner } from '@/features/auth/ReauthBanner'
import { NovaVersaoBanner } from '@/features/common/NovaVersaoBanner'
import { ligarRenovacaoDeToken } from '@/core/auth/authBridge'
import { useForegroundSyncListeners } from '@/core/sync/foregroundSync'
import { usePosicaoDoAparelho } from '@/core/location/posicaoColetor'
import { requestPersistentStorage } from '@/core/platform/persistStorage'
import { initPhotoStorage } from '@/core/storage'
import { initCameraProvider } from '@/core/camera'
import { ToastHost } from '@/features/common/Toast'
import { ToastReconnected } from '@/features/common/ToastReconnected'
import { IosInstallBanner } from '@/features/install/IosInstallBanner'
import { AvisoIconeIphone, MarcaLogo } from '@/features/marca/MarcaVisual'
import { useAtualizarMarca } from '@/lib/marca/useMarca'

/**
 * Root da aplicação:
 *  - LoaderScreen com identidade InfraWork enquanto useSyncExternalStore resolve.
 *  - Token vencido NÃO desloga: ReauthBanner convida a entrar de novo (offline-first).
 *  - Foreground sync engine ativo enquanto autenticado.
 *  - SW auto-update — autoUpdate + skipWaiting/clientsClaim.
 *  - Routing com guard de auth no nível das rotas (sem flash de login pós-login).
 */

// Visão estratégica: carregada sob demanda (o apontador nunca baixa esse código para a memória; o service worker
// guarda o arquivo para abrir sem sinal).
const PainelResumoRoute = lazy(() =>
  import('@/routes/painel/resumo').then((m) => ({ default: m.PainelResumoRoute })),
)
const PainelServicosRoute = lazy(() =>
  import('@/routes/painel/servicos').then((m) => ({ default: m.PainelServicosRoute })),
)
const PainelServicoRoute = lazy(() =>
  import('@/routes/painel/servico').then((m) => ({ default: m.PainelServicoRoute })),
)
const PainelProducaoRoute = lazy(() =>
  import('@/routes/painel/producao').then((m) => ({ default: m.PainelProducaoRoute })),
)
const PainelEquipesRoute = lazy(() =>
  import('@/routes/painel/equipes').then((m) => ({ default: m.PainelEquipesRoute })),
)
const PainelEstoqueRoute = lazy(() =>
  import('@/routes/painel/estoque').then((m) => ({ default: m.PainelEstoqueRoute })),
)

/** Só engenheiro, adm e god entram na visão estratégica; os demais voltam para o início (o servidor também trava). */
function RequirePainel({ children }: { children: ReactNode }) {
  const authed = useIsAuthenticated()
  const session = useSession()
  if (!authed) return <Navigate to="/login" replace />
  if (!podeVerPainel(session?.role)) return <Navigate to="/" replace />
  return (
    <Suspense fallback={<LoaderScreen label="Abrindo a visão estratégica…" />}>{children}</Suspense>
  )
}

function useReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    Promise.all([initPhotoStorage(), initCameraProvider()])
      .catch((err) => console.warn('[boot] provider init falhou:', err))
      .finally(() => setReady(true))
  }, [])
  return ready
}

/**
 * LoaderScreen — tela de espera com a marca. Usado em três momentos:
 *  - Boot inicial (antes do useSyncExternalStore resolver localStorage)
 *  - Carregamento de dados em rotas (passando `label` opcional)
 *  - Transições autenticadas (ex.: aguardando session refresh)
 */
export function LoaderScreen({ label }: { label?: string } = {}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-bg-base">
      <div className="flex flex-col items-center gap-6 px-8">
        <MarcaLogo className="h-auto w-full max-w-[320px]" />
        <div className="flex items-center gap-2 text-sm text-on-surface-dim">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          <span>{label ?? 'Carregando…'}</span>
        </div>
      </div>
    </div>
  )
}

function Splash() {
  return <LoaderScreen />
}

export function App() {
  const ready = useReady()
  const authed = useIsAuthenticated()
  const tokenValid = useTokenValid()
  // senha provisória (dada por quem criou ou redefiniu): a pessoa define a dela antes de qualquer tela
  const session = useSession()
  const senhaProvisoria = session?.trocarSenha === true
  // identidade visual da empresa (Gerencial › Layout no sistema web): ao abrir com internet e ao trocar de usuário
  useAtualizarMarca(authed ? session?.userId : null)

  // Foreground sync ativo enquanto autenticado (Chrome+iOS).
  // No Chrome também temos Background Sync via SW; iOS depende disso aqui.
  useForegroundSyncListeners(authed)

  // A posição do aparelho, só na obra que registra a posição dos aparelhos (sem tela: nada aparece no app).
  usePosicaoDoAparelho(authed, session?.userId, session?.obraAtualId)

  // Auto-save das fichas em andamento, as de viagens e as do Carreteiro do SIGA, e das partes diárias do SIGA (várias
  // em paralelo, sobrevivem a recarregar o app), e o relógio da sessão acompanhando a renovação de token do Supabase.
  useEffect(() => {
    bootstrapAutoSave(useCarreteiroStore)
    bootstrapAutoSaveCarreteiroSiga(useCarreteiroSigaStore)
    bootstrapAutoSaveParteDiariaSiga(useParteDiariaSigaStore)
    return ligarRenovacaoDeToken()
  }, [])

  // Storage persistente — defende contra eviction do IndexedDB (perda de fotos
  // pendentes em memory pressure). Chrome Android aceita sem prompt quando PWA
  // está instalado; iOS Safari faz best-effort. Idempotente. Roda uma vez ao
  // estar autenticado.
  useEffect(() => {
    if (!authed) return
    void requestPersistentStorage()
  }, [authed])

  if (!ready) return <Splash />

  return (
    <>
      <NovaVersaoBanner />
      <ReauthBanner />
      {authed && <ToastReconnected />}
      {authed && <IosInstallBanner />}
      {authed && <AvisoIconeIphone />}
      <ToastHost />
      {authed && senhaProvisoria ? (
        <DefinirSenhaRoute />
      ) : (
        <Routes>
          {/* /login: se já autenticado, redireciona pra home no nível de rota.
            Sem isso, há um frame de flicker entre sessionStore.set e useAuth.navigate. */}
          <Route
            path="/login"
            element={authed && tokenValid ? <Navigate to="/" replace /> : <LoginRoute />}
          />
          <Route path="/" element={authed ? <HomeRoute /> : <Navigate to="/login" replace />} />
          <Route path="/producao" element={<ProducaoListRoute />} />
          <Route path="/producao/lancado/:ids" element={<ProducaoLancadaRoute />} />
          <Route path="/producao/setup" element={<ProducaoSetupRoute />} />
          <Route path="/producao/session" element={<ProducaoSessionRoute />} />
          <Route path="/carreteiro" element={<CarreteiroIndexRoute />} />
          <Route path="/carreteiro/step0" element={<CarreteiroStep0Route />} />
          <Route path="/carreteiro/step1" element={<CarreteiroStep1Route />} />
          <Route path="/carreteiro/step2" element={<CarreteiroStep2Route />} />
          <Route path="/carreteiro/success" element={<CarreteiroSuccessRoute />} />
          {/* Carreteiro do SIGA: só nas obras ligadas ao SIGA (nelas o "Viagens" acima não aparece) */}
          <Route path="/carreteiro-siga" element={<CarreteiroSigaIndexRoute />} />
          <Route path="/carreteiro-siga/step0" element={<CarreteiroSigaStep0Route />} />
          <Route path="/carreteiro-siga/step1" element={<CarreteiroSigaStep1Route />} />
          <Route path="/carreteiro-siga/step2" element={<CarreteiroSigaStep2Route />} />
          <Route path="/carreteiro-siga/success" element={<CarreteiroSigaSuccessRoute />} />
          {/* Parte Diária do SIGA: só nas obras ligadas ao SIGA */}
          <Route path="/parte-diaria-siga" element={<ParteDiariaSigaIndexRoute />} />
          <Route path="/parte-diaria-siga/step0" element={<ParteDiariaSigaStep0Route />} />
          <Route path="/parte-diaria-siga/step1" element={<ParteDiariaSigaStep1Route />} />
          <Route path="/parte-diaria-siga/step2" element={<ParteDiariaSigaStep2Route />} />
          <Route path="/parte-diaria-siga/success" element={<ParteDiariaSigaSuccessRoute />} />
          {/* Demandas do cliente: só nas obras que têm tipos de demanda ou itens (o cartão da tela inicial) */}
          <Route path="/demandas" element={<DemandasListRoute />} />
          <Route path="/demandas/:itemId" element={<DemandaItemRoute />} />
          {/* Programação semanal: só nas obras com itens na semana atual ou na próxima (o cartão da tela inicial) */}
          <Route path="/programacao" element={<ProgramacaoRoute />} />
          {/* O trecho programado como tarefa (obra montada pelo organograma) */}
          <Route path="/programacao/:itemId" element={<TarefaDoTrechoRoute />} />
          <Route path="/fotos" element={<FotosListRoute />} />
          <Route path="/fotos/capture" element={<FotosCaptureRoute />} />
          <Route path="/jornada/:equipeId" element={<JornadaRoute />} />
          <Route path="/execucao/:execucaoId" element={<TarefaEmAndamentoRoute />} />
          <Route
            path="/painel"
            element={
              <RequirePainel>
                <PainelResumoRoute />
              </RequirePainel>
            }
          />
          <Route
            path="/painel/servicos"
            element={
              <RequirePainel>
                <PainelServicosRoute />
              </RequirePainel>
            }
          />
          <Route
            path="/painel/servicos/:id"
            element={
              <RequirePainel>
                <PainelServicoRoute />
              </RequirePainel>
            }
          />
          <Route
            path="/painel/producao"
            element={
              <RequirePainel>
                <PainelProducaoRoute />
              </RequirePainel>
            }
          />
          <Route
            path="/painel/equipes"
            element={
              <RequirePainel>
                <PainelEquipesRoute />
              </RequirePainel>
            }
          />
          <Route
            path="/painel/estoque"
            element={
              <RequirePainel>
                <PainelEstoqueRoute />
              </RequirePainel>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </>
  )
}
