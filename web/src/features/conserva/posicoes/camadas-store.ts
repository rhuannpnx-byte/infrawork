// As camadas ligadas na página Posições. A escolha é de cada pessoa e fica guardada no navegador: quem prefere ver o
// rastro liga uma vez e ele continua ligado.

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { storageKey } from '@/lib/storage-keys'

export type CamadaPosicoes = 'equipes' | 'rastro' | 'demandas' | 'programacao'

/**
 * O que vem ligado para quem nunca mexeu: o rastro fica de fora. Com ele, o mapa junta o caminho do período inteiro
 * de todos os aparelhos e deixa de mostrar, de relance, onde cada equipe está agora.
 */
export const CAMADAS_PADRAO: CamadaPosicoes[] = ['equipes', 'demandas', 'programacao']

const VALIDAS: readonly CamadaPosicoes[] = ['equipes', 'rastro', 'demandas', 'programacao']

/** Só as camadas que existem, sem repetir (o que está guardado pode ser de outra versão da página). */
export function camadasValidas(valor: unknown): CamadaPosicoes[] {
  if (!Array.isArray(valor)) return [...CAMADAS_PADRAO]
  return VALIDAS.filter((c) => valor.includes(c))
}

interface CamadasStore {
  ligadas: CamadaPosicoes[]
  definir: (ligadas: CamadaPosicoes[]) => void
}

export const useCamadasPosicoes = create<CamadasStore>()(
  persist(
    (set) => ({
      ligadas: [...CAMADAS_PADRAO],
      definir: (ligadas) => set({ ligadas: camadasValidas(ligadas) })
    }),
    {
      name: storageKey('posicoes-camadas'),
      version: 1,
      partialize: (x) => ({ ligadas: x.ligadas }),
      merge: (guardado, atual) => ({
        ...atual,
        ligadas: camadasValidas((guardado as Partial<CamadasStore> | undefined)?.ligadas)
      })
    }
  )
)
