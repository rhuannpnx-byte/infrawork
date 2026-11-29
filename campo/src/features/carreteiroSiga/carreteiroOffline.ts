import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { hojeSP } from './carreteiroRegras'
import {
  chaveCaminhoes,
  chaveCatalogo,
  chaveServicos,
  gravarCache,
  lerCache,
  limparCacheAntigo,
} from './carreteiroCache'
import { falhaPassageira } from './recusa'
import type { CaminhaoSiga, CatalogoCarreteiro } from './tipos'

/**
 * Pré-carga do Carreteiro para uso SEM SINAL.
 *
 * As listas que dependem do SIGA (chefe e caminhões da obra, serviços do caminhão) só entram no cache quando o
 * operador abre aquela obra ou aquele caminhão COM rede; obra ou caminhão "novo" no campo seria lista vazia. Aqui,
 * ao abrir o módulo com rede, percorremos as obras do SIGA da obra atual e gravamos nas MESMAS chaves que as telas
 * leem (`caminhoes:<obra>:<obraSiga>:<dia>`, `servicos:<caminhão>:<dia>`).
 *
 * Cada consulta abre uma conexão com o SIGA no servidor, então a pré-carga é contida: uma vez por dia por obra,
 * poucas consultas ao mesmo tempo e com teto de obras e de caminhões.
 */
const MAX_OBRAS = 30
const MAX_CAMINHOES = 60
const PARALELO = 2
/** pré-carga que não terminou (a rede caiu no meio) só é tentada de novo depois deste intervalo */
const NOVA_TENTATIVA_MS = 30 * 60_000

export interface PreCargaCarreteiro {
  dt: string
  status: 'ok' | 'parcial'
  obras: number
  caminhoes: number
  at: number
}

export const chavePreCarga = (obraId: string): string => `precarga:${obraId}`

class SemRede extends Error {}

async function emParalelo<T>(itens: T[], fn: (item: T) => Promise<void>): Promise<void> {
  const fila = [...itens]
  let parou = false
  async function trabalhador() {
    for (;;) {
      const item = fila.shift()
      if (item === undefined || parou) return
      try {
        await fn(item)
      } catch (err) {
        if (err instanceof SemRede) parou = true
      }
    }
  }
  await Promise.all(Array.from({ length: PARALELO }, trabalhador))
  if (parou) throw new SemRede()
}

const emCurso = new Map<string, Promise<PreCargaCarreteiro | null>>()

/**
 * Guarda no aparelho os caminhões de cada obra do SIGA e os serviços de cada caminhão, para hoje. Devolve o
 * resumo (também gravado no cache) ou null quando não havia o que fazer (já feita hoje, sem catálogo, sem rede).
 * `obrasEmUso`: obras do SIGA a tratar primeiro (as com ficha em andamento) quando o projeto tem mais obras do que
 * o teto.
 */
export function aquecerCarreteiroSiga(
  obraId: string,
  catalogo: CatalogoCarreteiro | null,
  obrasEmUso: number[] = [],
): Promise<PreCargaCarreteiro | null> {
  const rodando = emCurso.get(obraId)
  if (rodando) return rodando
  const p = aquecer(obraId, catalogo, obrasEmUso).finally(() => emCurso.delete(obraId))
  emCurso.set(obraId, p)
  return p
}

async function aquecer(
  obraId: string,
  catalogoLido: CatalogoCarreteiro | null,
  obrasEmUso: number[],
): Promise<PreCargaCarreteiro | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null
  const dt = hojeSP()
  const anterior = (await lerCache<PreCargaCarreteiro>(chavePreCarga(obraId)))?.value ?? null
  if (anterior?.dt === dt) {
    if (anterior.status === 'ok') return null
    if (Date.now() - anterior.at < NOVA_TENTATIVA_MS) return null
  }
  const catalogo =
    catalogoLido ?? (await lerCache<CatalogoCarreteiro>(chaveCatalogo(obraId)))?.value ?? null
  // módulo desligado não lança ficha: não há por que consultar o SIGA
  if (!catalogo || catalogo.modo === 'desligada') return null
  void limparCacheAntigo()

  // só as obras que recebem ficha; as em uso (rascunho, ficha na fila) primeiro
  const quentes = new Set(obrasEmUso)
  const validas = catalogo.obras.filter((o) => o.tipo != null)
  const obras = [
    ...validas.filter((o) => quentes.has(o.id)),
    ...validas.filter((o) => !quentes.has(o.id)),
  ].slice(0, MAX_OBRAS)

  const caminhoes = new Map<number, CaminhaoSiga>()
  let obrasGuardadas = 0
  const gravar = async (status: PreCargaCarreteiro['status']): Promise<PreCargaCarreteiro> => {
    const resumo: PreCargaCarreteiro = {
      dt,
      status,
      obras: obrasGuardadas,
      caminhoes: caminhoes.size,
      at: Date.now(),
    }
    await gravarCache(chavePreCarga(obraId), resumo)
    return resumo
  }

  try {
    await emParalelo(obras, async (obra) => {
      try {
        const res = await sigaCampoEndpoints.carreteiroCaminhoes(obraId, obra.id, dt)
        await gravarCache(chaveCaminhoes(obraId, obra.id, dt), res)
        obrasGuardadas += 1
        for (const c of res.caminhoes) caminhoes.set(c.id, c)
      } catch (err) {
        // obra sem chefe na data (ou recusada) não tem lista: segue para a próxima; sem rede, para tudo
        if (falhaPassageira(err)) throw new SemRede()
      }
    })
    const alvo = [...caminhoes.values()].slice(0, MAX_CAMINHOES)
    await emParalelo(alvo, async (c) => {
      try {
        const servicos = await sigaCampoEndpoints.carreteiroServicos(obraId, c.id, dt)
        await gravarCache(chaveServicos(c.id, dt), servicos)
      } catch (err) {
        if (falhaPassageira(err)) throw new SemRede()
      }
    })
    return await gravar('ok')
  } catch (err) {
    if (err instanceof SemRede) return await gravar('parcial')
    console.warn('[carreteiroOffline] pré-carga falhou:', err)
    return null
  }
}
