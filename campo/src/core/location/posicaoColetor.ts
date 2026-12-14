import { useEffect } from 'react'
import { guardarPosicao, pushPosicoesOutbox } from '@/core/sync/posicaoSync'
import { uuidv7 } from '@/lib/uuidv7'
import { aparelhoId } from './aparelho'
import { atualizarConfig, configGuardada, configVelha, type PosicaoConfig } from './posicaoConfig'
import { deveRegistrar, horaDaLeitura, type LeituraGps } from './posicaoRegras'

/**
 * A coleta da posição do aparelho, na obra que registra a posição dos aparelhos (`posicaoConfig.ts`): com o app
 * aberto na tela, acompanha o GPS e guarda uma posição a cada minuto ou a cada 100 m (`posicaoRegras.ts`). Cada
 * posição vai para a fila do aparelho e sobe em seguida; sem rede, fica na fila e sobe quando a rede volta
 * (`core/sync/posicaoSync.ts`).
 *
 * Não tem tela: nada aparece para quem usa o app. Com o app fora da tela o navegador para de entregar o GPS, então a
 * coleta para e recomeça quando o app volta. Sem a obra configurada para registrar, o GPS nem é ligado.
 */
/** o relógio da coleta: confere a configuração, pede uma leitura a quem está parado e manda o que ficou na fila */
const TIQUE_MS = 15_000
/** com rede, a posição sobe logo; em movimento rápido, no máximo um envio a cada tanto */
const ENTRE_ENVIOS_MS = 20_000
/** depois de um envio que não chegou, espera antes de tentar de novo (a volta da rede tenta na hora) */
const APOS_FALHA_MS = 60_000
/** ao abrir o app, a configuração guardada há mais que isto é conferida de novo */
const CONFERIR_AO_ABRIR_MS = 10 * 60_000
/**
 * parado, a leitura pedida pelo relógio aceita a última do GPS até esta idade; mais velha, o aparelho está sem sinal
 * (o mapa do web também chama de "sem sinal" o aparelho sem posição há 5 min)
 */
const PARADO_ACEITA_MS = 5 * 60_000

export interface ContextoDaColeta {
  userId: string
  obraId: string
}

/** Começa a coleta para a conta e a obra; devolve a função que a encerra. */
export function iniciarColetaDePosicao({ userId, obraId }: ContextoDaColeta): () => void {
  let vivo = true
  let config: PosicaoConfig | null = configGuardada(userId, obraId)
  let acompanhando: number | null = null
  let ultima: LeituraGps | null = null
  let pedindoLeitura = false
  let conferindo = false
  let ultimoEnvio = 0
  let esperarAte = 0

  const gps = (): Geolocation | null =>
    typeof navigator !== 'undefined' && navigator.geolocation ? navigator.geolocation : null
  const naTela = (): boolean =>
    typeof document === 'undefined' || document.visibilityState === 'visible'

  const enviar = (agora = false): void => {
    const t = Date.now()
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (!agora && (t < esperarAte || t - ultimoEnvio < ENTRE_ENVIOS_MS)) return
    void pushPosicoesOutbox()
      .then((r) => {
        // só conta o envio que levou posição (o da fila vazia, ao abrir o app, não segura a primeira posição)
        if (r.enviadas > 0) ultimoEnvio = t
        esperarAte = r.erro ? Date.now() + APOS_FALHA_MS : 0
        // o servidor recusou posição desta obra: confere se ela ainda registra
        if (vivo && r.obrasRecusadas.includes(obraId)) void conferir(true)
      })
      .catch((e) => console.warn('[posição] envio falhou:', e))
  }

  /** `pedida`: a leitura que o relógio pediu porque o minuto passou sem o GPS avisar */
  const aoLer = (pos: GeolocationPosition, pedida = false): void => {
    if (!vivo || !config?.ligado) return
    // a leitura pedida pelo relógio é a posição de agora: parado, o GPS devolve a última leitura, com a hora dela
    const em = pedida ? Date.now() : horaDaLeitura(pos.timestamp, Date.now())
    const leitura: LeituraGps = {
      em,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      precisaoM: pos.coords.accuracy ?? null,
      velocidadeMs: pos.coords.speed ?? null,
      rumo: pos.coords.heading ?? null,
    }
    if (!deveRegistrar(ultima, leitura, config)) return
    ultima = leitura
    void guardarPosicao({ id: uuidv7(), userId, obraId, aparelhoId: aparelhoId(), ...leitura })
      .then(() => enviar())
      .catch((e) => console.warn('[posição] não guardou:', e))
  }

  const parar = (): void => {
    if (acompanhando != null) gps()?.clearWatch(acompanhando)
    acompanhando = null
  }

  /** Liga ou desliga o GPS conforme a configuração e o app estar na tela. */
  const aplicar = (): void => {
    const g = gps()
    if (!vivo || !g || !config?.ligado || !naTela()) return parar()
    if (acompanhando != null) return
    acompanhando = g.watchPosition(aoLer, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 10_000,
      timeout: 60_000,
    })
  }

  const conferir = async (agora: boolean): Promise<void> => {
    if (conferindo || (!agora && !configVelha(config, Date.now()))) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    conferindo = true
    try {
      config = (await atualizarConfig(userId, obraId)) ?? config
    } finally {
      conferindo = false
    }
    aplicar()
  }

  const tique = (): void => {
    if (!vivo || !naTela()) return
    void conferir(false)
    const g = gps()
    // parado, o GPS pode não avisar: passado o intervalo, pede uma leitura
    if (
      g &&
      config?.ligado &&
      !pedindoLeitura &&
      (!ultima || Date.now() - ultima.em >= config.intervaloS * 1000)
    ) {
      pedindoLeitura = true
      g.getCurrentPosition(
        (p) => {
          pedindoLeitura = false
          aoLer(p, true)
        },
        () => {
          pedindoLeitura = false
        },
        { enableHighAccuracy: true, maximumAge: PARADO_ACEITA_MS, timeout: 20_000 },
      )
    }
    // o que ficou na fila (sem rede, envio que falhou) sobe quando der
    if (config?.ligado) enviar()
  }

  const aoMudarATela = (): void => {
    // de volta à tela, o acompanhamento recomeça (há navegador que o deixa morto depois de suspender o app)
    parar()
    aplicar()
    if (naTela()) {
      enviar(true)
      tique()
    }
  }
  const aoVoltarARede = (): void => {
    void conferir(false)
    enviar(true)
  }

  aplicar()
  void conferir(configVelha(config, Date.now(), CONFERIR_AO_ABRIR_MS))
  enviar(true)
  const relogio = setInterval(tique, TIQUE_MS)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', aoMudarATela)
  if (typeof window !== 'undefined') window.addEventListener('online', aoVoltarARede)

  return () => {
    vivo = false
    clearInterval(relogio)
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', aoMudarATela)
    if (typeof window !== 'undefined') window.removeEventListener('online', aoVoltarARede)
    parar()
  }
}

/** Liga a coleta enquanto há conta logada e obra escolhida (App.tsx). */
export function usePosicaoDoAparelho(
  ativo: boolean,
  userId: string | null | undefined,
  obraId: string | null | undefined,
): void {
  useEffect(() => {
    if (!ativo || !userId || !obraId) return
    return iniciarColetaDePosicao({ userId, obraId })
  }, [ativo, userId, obraId])
}
