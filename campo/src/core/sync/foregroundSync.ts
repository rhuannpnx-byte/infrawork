import { useEffect } from 'react'
import { pushProducaoOutbox } from './producaoSync'
import { pushFichaOutbox } from './fichaSync'
import { pushFotoOutbox } from './fotoSync'
import { pushCarreteiroSigaOutbox } from './carreteiroSigaSync'
import { pushParteDiariaSigaOutbox } from './parteDiariaSigaSync'
import { pushDemandaOutbox } from './demandaSync'
import { pushTrechoConcluidoOutbox } from './trechoConcluidoSync'
import { pushJornadaOutbox, sincronizarJornada, sincronizarJornadaDaObraAtual } from './jornadaSync'
import { pushExecucaoOutbox, sincronizarExecucoes, sincronizarExecucoesDaObraAtual } from './execucaoSync'
import { sincronizarDemandas, sincronizarDemandasDaObraAtual } from './demandaListaSync'
import { sincronizarProgramacao, sincronizarProgramacaoDaObraAtual } from './programacaoSync'
import { refreshAllCatalogs } from './catalogSync'
import { refreshPainelDaObraAtual } from './painelSync'
import { sincronizarPacotes } from '@/core/offline/pacotesSync'
import { isBackendReachable } from '@/core/network/onlineProbe'
import { sessionStore } from '@/core/auth/SessionStore'
import { contar, listar } from '@/lib/texto'

/**
 * Motor de envio em primeiro plano. Dispara em:
 *  - `online` — voltou a internet
 *  - `visibilitychange` visível — o operador voltou ao app
 *  - `pageshow` com bfcache (iOS Safari)
 *  - `focus`
 *  - heartbeat de 60s com o app visível (iOS não tem Background Sync)
 *
 * Cada ciclo: probe do servidor → envia produção, fichas (as de viagens e as do Carreteiro do SIGA), partes diárias
 * do SIGA e fotos → depois delas, os atendimentos das demandas (o atendimento liga o lançamento pelo app_uuid e a
 * foto da correção vai antes) → renova a lista de demandas da obra atual (logo depois de um atendimento aceito, e a
 * cada poucos minutos) e a programação semanal (logo depois de um lançamento de produção aceito, para o executado
 * andar, e a cada poucos minutos), os catálogos em segundo plano e, depois deles, os pacotes do SIGA que venceram (as
 * listas que o Carreteiro e a Parte Diária usam sem sinal: `core/offline/pacotesSync.ts`, que decide o que baixar).
 * Mutex em cada `push*` evita corrida; cooldown de 20s entre ciclos. Um pedido "agora" (gravou algo) que chega com um
 * ciclo rodando ganha mais um ciclo logo depois dele: o que acabou de ser gravado não espera o próximo minuto.
 */
const HEARTBEAT_MS = 60_000
const COOLDOWN_MS = 20_000
/** a lista de demandas da obra atual é conferida no ciclo no máximo a cada 3 min (a versão evita baixar de novo) */
const DEMANDAS_MS = 3 * 60_000
/** a programação semanal da obra atual também (o executado anda com os lançamentos de todos os aparelhos) */
const PROGRAMACAO_MS = 3 * 60_000
/** e a abertura de jornada (o encarregado vê as equipes que já abriram em outros aparelhos) */
const JORNADA_MS = 3 * 60_000
/** e as tarefas em andamento (a iniciada em outro aparelho aparece em "Em andamento") */
const EXECUCOES_MS = 3 * 60_000
const LAST_SYNC_KEY = 'campo.lastSyncAt'

let lastRunAt = 0
let runningPromise: Promise<void> | null = null
let deNovo = false

export function isSyncRunning(): boolean {
  return runningPromise != null
}

export function getLastSyncAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_KEY)
    return raw ? Number(raw) : null
  } catch {
    return null
  }
}

export interface TriggerOpts {
  /** Pula o cooldown (logo depois de salvar, para o operador ver o envio). */
  ignoreCooldown?: boolean
}

export async function triggerForegroundSync(reason: string, opts: TriggerOpts = {}): Promise<void> {
  const now = Date.now()
  if (runningPromise) {
    if (opts.ignoreCooldown) deNovo = true
    return runningPromise
  }
  if (!opts.ignoreCooldown && now - lastRunAt < COOLDOWN_MS) return
  if (!sessionStore.isAuthenticated()) return
  // o servidor recusou a sessão: espera o operador entrar de novo
  if (sessionStore.serverRejectedToken()) return
  if (!(await isBackendReachable())) return
  // outro gatilho (voltar a rede dispara dois) começou o ciclo enquanto este conferia a rede: sem isto rodavam dois
  // ciclos juntos e o aviso de enviado/recusado aparecia em dobro
  if (runningPromise) return runningPromise
  lastRunAt = now
  window.dispatchEvent(new CustomEvent('monitor:sync:start', { detail: { reason } }))
  runningPromise = doSync(reason).finally(() => {
    runningPromise = null
    try {
      localStorage.setItem(LAST_SYNC_KEY, String(Date.now()))
    } catch {
      /* storage cheio / modo privado */
    }
    window.dispatchEvent(new CustomEvent('monitor:sync:end', { detail: { reason } }))
    if (deNovo) {
      deNovo = false
      setTimeout(() => void triggerForegroundSync('de-novo', { ignoreCooldown: true }), 0)
    }
  })
  return runningPromise
}

/**
 * As filas na ordem que o servidor precisa: a produção primeiro (a foto e o atendimento de demanda ligam pelo uuid
 * do lançamento); fichas, fotos e os módulos do SIGA juntos; os atendimentos de demanda por último (depois da produção
 * ligada e das fotos da correção).
 */
export async function enviarFilas() {
  const prod = await pushProducaoOutbox().catch((e) => {
    console.warn('[fgSync] produção falhou:', e)
    return null
  })
  const [fichas, fotos, carreteiro, parteDiaria] = await Promise.allSettled([
    pushFichaOutbox(),
    pushFotoOutbox(),
    pushCarreteiroSigaOutbox(),
    pushParteDiariaSigaOutbox(),
  ])
  // os atendimentos de demanda e os trechos concluídos vão por último: esperam a produção e as fotos deles. A
  // abertura de jornada vai junto (a selfie dela acabou de subir com as fotos)
  const [demandas, trechos, jornadas] = await Promise.all([
    pushDemandaOutbox().catch((e) => {
      console.warn('[fgSync] demandas falharam:', e)
      return null
    }),
    pushTrechoConcluidoOutbox().catch((e) => {
      console.warn('[fgSync] trechos concluídos falharam:', e)
      return null
    }),
    pushJornadaOutbox().catch((e) => {
      console.warn('[fgSync] jornadas falharam:', e)
      return null
    }),
  ])
  // o início, as pausas e a finalização das tarefas (sem aviso na tela: pausar não é um "envio" para quem usa)
  const execucoes = await pushExecucaoOutbox().catch((e) => {
    console.warn('[fgSync] tarefas em andamento falharam:', e)
    return null
  })
  return { prod, fichas, fotos, carreteiro, parteDiaria, demandas, trechos, jornadas, execucoes }
}

async function doSync(reason: string): Promise<void> {
  console.info('[fgSync] ciclo:', reason)
  const { prod, fichas, fotos, carreteiro, parteDiaria, demandas, trechos, jornadas, execucoes } =
    await enviarFilas()
  const nFichas = fichas.status === 'fulfilled' ? fichas.value.accepted : 0
  const nFotos = fotos.status === 'fulfilled' ? fotos.value.accepted : 0
  // Carreteiro do SIGA: a ficha de obra em simulação foi conferida, mas não gravada lá; o aviso diz qual é qual
  const carr = carreteiro.status === 'fulfilled' ? carreteiro.value : null
  const nSimuladas = carr?.simulated ?? 0
  const nCarreteiro = (carr?.accepted ?? 0) - nSimuladas
  // Parte Diária do SIGA: a mesma distinção
  const pd = parteDiaria.status === 'fulfilled' ? parteDiaria.value : null
  const nPdSimuladas = pd?.simulated ?? 0
  const nPd = (pd?.accepted ?? 0) - nPdSimuladas
  const aceitos = [
    prod?.accepted ? contar(prod.accepted, 'lançamento', 'lançamentos') : null,
    nFichas ? contar(nFichas, 'ficha', 'fichas') : null,
    nCarreteiro ? contar(nCarreteiro, 'ficha do Carreteiro', 'fichas do Carreteiro') : null,
    nSimuladas
      ? contar(nSimuladas, 'ficha do Carreteiro simulada', 'fichas do Carreteiro simuladas')
      : null,
    nPd ? contar(nPd, 'parte diária', 'partes diárias') : null,
    nPdSimuladas ? contar(nPdSimuladas, 'parte diária simulada', 'partes diárias simuladas') : null,
    nFotos ? contar(nFotos, 'foto', 'fotos') : null,
    demandas?.accepted
      ? contar(demandas.accepted, 'atendimento de demanda', 'atendimentos de demanda')
      : null,
    trechos?.accepted ? contar(trechos.accepted, 'trecho concluído', 'trechos concluídos') : null,
    jornadas?.accepted ? contar(jornadas.accepted, 'abertura de jornada', 'aberturas de jornada') : null,
  ].filter((x): x is string => x != null)
  if (aceitos.length) dispatchToast('ok', `Enviado: ${listar(aceitos)}.`)
  const recusados =
    (prod?.rejected ?? 0) +
    (fichas.status === 'fulfilled' ? fichas.value.rejected : 0) +
    (carr?.rejected ?? 0) +
    (pd?.rejected ?? 0) +
    (demandas?.rejected ?? 0) +
    (trechos?.rejected ?? 0) +
    (jornadas?.rejected ?? 0) +
    (execucoes?.rejected ?? 0)
  if (recusados > 0)
    dispatchToast(
      'bad',
      `${contar(recusados, 'envio recusado', 'envios recusados')}. Abra, veja o motivo e corrija.`,
    )
  const forcar = reason === 'mount' || reason === 'online' || reason.startsWith('manual')
  // a lista de demandas: a das obras com atendimento aceito agora (a tela passa a mostrar o que o servidor gravou) e a
  // da obra atual a cada poucos minutos
  for (const obraId of demandas?.obras ?? [])
    void sincronizarDemandas(obraId).catch((e) => console.warn('[fgSync] demandas da obra:', e))
  void sincronizarDemandasDaObraAtual(forcar ? 0 : DEMANDAS_MS).catch((e) =>
    console.warn('[fgSync] lista de demandas falhou:', e),
  )
  // a programação semanal: a das obras com lançamento aceito agora (o executado anda) e a da obra atual a cada poucos
  // minutos
  for (const obraId of new Set([...(prod?.obras ?? []), ...(trechos?.obras ?? [])]))
    void sincronizarProgramacao(obraId).catch((e) =>
      console.warn('[fgSync] programação da obra:', e),
    )
  void sincronizarProgramacaoDaObraAtual(forcar ? 0 : PROGRAMACAO_MS).catch((e) =>
    console.warn('[fgSync] programação falhou:', e),
  )
  // a abertura de jornada: a das obras com jornada aceita agora e a da obra atual a cada poucos minutos
  for (const obraId of jornadas?.obras ?? [])
    void sincronizarJornada(obraId).catch((e) => console.warn('[fgSync] jornada da obra:', e))
  void sincronizarJornadaDaObraAtual(forcar ? 0 : JORNADA_MS).catch((e) =>
    console.warn('[fgSync] jornada falhou:', e),
  )
  // as tarefas em andamento: a das obras com envio aceito agora e a da obra atual a cada poucos minutos
  for (const obraId of execucoes?.obras ?? [])
    void sincronizarExecucoes(obraId).catch((e) => console.warn('[fgSync] tarefas da obra:', e))
  void sincronizarExecucoesDaObraAtual(forcar ? 0 : EXECUCOES_MS).catch((e) =>
    console.warn('[fgSync] tarefas em andamento falharam:', e),
  )
  // os catálogos dizem quais módulos do SIGA cada obra tem: os pacotes vêm depois deles (e só os que venceram)
  void refreshAllCatalogs({ seMaisAntigoQueMs: forcar ? 0 : 10 * 60_000 })
    .catch((e) => console.warn('[fgSync] catálogos falharam:', e))
    .then(() => sincronizarPacotes({ motivo: `ciclo (${reason})` }))
  // visão estratégica (engenheiro/adm/god): retrato da obra atual, no máximo a cada 5 min
  refreshPainelDaObraAtual(forcar).catch((e) => console.warn('[fgSync] painel falhou:', e))
}

function dispatchToast(kind: 'ok' | 'warn' | 'bad' | 'info', message: string) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('monitor:toast', { detail: { kind, message } }))
}

/** Registra os listeners enquanto autenticado (App.tsx). */
export function useForegroundSyncListeners(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const onOnline = () => void triggerForegroundSync('online', { ignoreCooldown: true })
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void triggerForegroundSync('visibility')
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void triggerForegroundSync('bfcache-restore')
    }
    const onFocus = () => void triggerForegroundSync('focus')
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('focus', onFocus)
    const heartbeat = setInterval(() => {
      if (document.visibilityState === 'visible') void triggerForegroundSync('heartbeat')
    }, HEARTBEAT_MS)
    void triggerForegroundSync('mount', { ignoreCooldown: true })
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('focus', onFocus)
      clearInterval(heartbeat)
    }
  }, [enabled])
}
