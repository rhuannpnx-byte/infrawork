import { catalogEndpoints } from '@/core/api/endpoints'
import type { RegraDeColeta } from './posicaoRegras'

/**
 * Se a obra registra a posição do aparelho desta conta (`campo_posicao_config`: a empresa tem o recurso ligado, a
 * obra é de conserva e a conta é de campo), e com que intervalo e distância. A resposta fica guardada por conta e
 * obra, para o app continuar coletando sem internet; é conferida de novo a cada seis horas.
 */
export interface PosicaoConfig extends RegraDeColeta {
  ligado: boolean
  lidoEm: number
}

export const VALIDADE_MS = 6 * 3_600_000

const chave = (userId: string, obraId: string): string => `campo.posicao.cfg.${userId}.${obraId}`

const entre = (v: unknown, min: number, max: number, padrao: number): number => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao
}

export function configGuardada(userId: string, obraId: string): PosicaoConfig | null {
  try {
    const bruto = localStorage.getItem(chave(userId, obraId))
    if (!bruto) return null
    const c = JSON.parse(bruto) as Partial<PosicaoConfig>
    return {
      ligado: c.ligado === true,
      intervaloS: entre(c.intervaloS, 15, 3600, 60),
      distanciaM: entre(c.distanciaM, 20, 5000, 100),
      lidoEm: entre(c.lidoEm, 0, Number.MAX_SAFE_INTEGER, 0),
    }
  } catch {
    return null
  }
}

export const configVelha = (c: PosicaoConfig | null, agora: number, validade = VALIDADE_MS): boolean =>
  !c || agora - c.lidoEm >= validade

/** Pergunta ao servidor e guarda. Sem resposta (sem rede, sem permissão), devolve o que estava guardado. */
export async function atualizarConfig(userId: string, obraId: string): Promise<PosicaoConfig | null> {
  try {
    const r = await catalogEndpoints.posicaoConfig(obraId)
    const c: PosicaoConfig = {
      ligado: r?.ligado === true,
      intervaloS: entre(r?.intervalo_s, 15, 3600, 60),
      distanciaM: entre(r?.distancia_m, 20, 5000, 100),
      lidoEm: Date.now(),
    }
    try {
      localStorage.setItem(chave(userId, obraId), JSON.stringify(c))
    } catch {
      /* armazenamento cheio ou modo privado: vale só para esta abertura */
    }
    return c
  } catch {
    return configGuardada(userId, obraId)
  }
}
