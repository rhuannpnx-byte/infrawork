import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { GpsLancamento } from '@/core/db/entities'
import type { LadoChave, ServicoDto } from '@/types/dtos'
import type { ItemProgramadoDto } from '@/types/programacao'
import { uuidv7 } from '@/lib/uuidv7'
import { hojeLocal } from '@/lib/datas'

/**
 * Sessão de produção em construção (Setup → Session): dia, frente e equipamento (obra com frentes), encarregado,
 * equipe e os apontamentos (um por serviço, ou um por lado). O rascunho fica gravado no aparelho a cada mudança (o
 * Android pode fechar o app no meio do lançamento ou uma atualização pode recarregar a página); ao finalizar, os
 * apontamentos vão para o outbox (`out_producao`).
 *
 * Sessão aberta pelo "Lançar a produção" de um item de demanda: `demanda` guarda o item (o local, o km e o lado que
 * o formulário já traz) e os lançamentos feitos nela, que são ligados ao item ao finalizar.
 *
 * Sessão aberta pelo "Lançar aqui" de um item da programação semanal: `programacao` guarda o item (o local, os lados
 * e a faixa; o formulário vem com o km onde a execução parou) e a tela volta para a semana ao finalizar.
 */
export const CHAVE_RASCUNHO_PRODUCAO = 'infrawork-campo:sessao-producao'
export interface ApontamentoDraft {
  id: string // uuid — vira o app_uuid no servidor
  servico: ServicoDto
  qtd: number | null
  localId: string | null
  localNome: string | null
  estacaInicial: string
  estacaFinal: string
  posicaoInicioM: number | null
  posicaoFimM: number | null
  materialQtd: number | null
  obs: string | null
  // ── medida (serviço com forma de medir; ausentes no rascunho antigo) ──
  lado?: LadoChave | null
  /** o nome do lado no local ("Sul") */
  ladoNome?: string | null
  faixa?: string | null
  comprimentoM?: number | null
  larguraM?: number | null
  espessuraM?: number | null
  chuva?: boolean
  gps?: GpsLancamento | null
  /** situação na fila quando a sessão foi reaberta (sem valor = novo ou editado nesta sessão) */
  syncStatus?: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'REJEITADA'
  failureReason?: string | null
}

/** O item de demanda que a sessão atende (aberta pelo "Lançar a produção" dele). */
export interface DemandaDaSessao {
  itemId: string
  obraId: string
  /** "TRO 22712026 · item 1" */
  rotulo: string
  /** "VEGETAÇÃO ALTA — ROÇAR" */
  resumo: string | null
  trechoId: string | null
  posicaoInicioM: number | null
  posicaoFimM: number | null
  lado: LadoChave | null
  /** o serviço que o item pede: a sessão já abre o formulário dele */
  servicoId?: string | null
  /** os lançamentos feitos nesta sessão (ligados ao item ao finalizar) */
  producaoIds: string[]
}

/** O item da programação semanal que a sessão vai executar (aberta pelo "Lançar aqui" dele). */
export interface ProgramacaoDaSessao {
  itemId: string
  obraId: string
  /** a semana do item (AAAA-MM-DD): os lançamentos dela contam no executado */
  semanaInicio: string
  semanaFim: string
  /** "Roçada mecanizada · TP 03" */
  rotulo: string
  /** "BR-060 · km 393,6 → 385 · Sul / Norte" */
  resumo: string
  /** o item como estava ao abrir (a sessão usa o da programação guardada, mais novo, enquanto ela tiver o item) */
  item: ItemProgramadoDto
  /** o lado do primeiro lançamento (o primeiro do item) */
  lado: LadoChave | null
}

export interface ProducaoSessionState {
  obraId: string | null
  obraCodigo: string
  dt: string
  /** frente de serviço (obra com frentes); null na obra comum */
  frenteId: string | null
  frenteNome: string | null
  /** equipamento da obra (frente que lança por equipamento): a equipe vem dele */
  equipamentoId: string | null
  equipamentoApelido: string | null
  equipeId: string | null
  equipeNome: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  itens: ApontamentoDraft[]
  /** o item de demanda que a sessão atende; null na sessão comum */
  demanda: DemandaDaSessao | null
  /** o item da programação semanal que a sessão executa; null na sessão comum */
  programacao: ProgramacaoDaSessao | null
}

interface ProducaoStore extends ProducaoSessionState {
  setObra: (id: string, codigo: string) => void
  setFrente: (id: string | null, nome: string | null) => void
  setEquipamento: (id: string | null, apelido: string | null) => void
  setEncarregado: (id: string | null, nome: string | null) => void
  setEquipe: (id: string | null, nome: string | null) => void
  setDt: (dt: string) => void
  setItens: (itens: ApontamentoDraft[]) => void
  addOrUpdateItem: (item: ApontamentoDraft) => void
  removeItem: (id: string) => void
  setDemanda: (d: DemandaDaSessao | null) => void
  setProgramacao: (p: ProgramacaoDaSessao | null) => void
  reset: () => void
}

const initial = (): ProducaoSessionState => ({
  obraId: null,
  obraCodigo: '',
  dt: hojeLocal(),
  frenteId: null,
  frenteNome: null,
  equipamentoId: null,
  equipamentoApelido: null,
  equipeId: null,
  equipeNome: null,
  encarregadoId: null,
  encarregadoNome: null,
  itens: [],
  demanda: null,
  programacao: null,
})

/**
 * O rascunho gravado pela versão 1 (antes das frentes) ganha frente e equipamento vazios; o da versão 2 (antes das
 * demandas), a demanda vazia; o da versão 3 (antes da programação semanal), a programação vazia. Os itens ficam.
 */
export function migrarRascunho(persistido: unknown, versao: number): Partial<ProducaoSessionState> {
  const s = (persistido ?? {}) as Partial<ProducaoSessionState>
  if (versao < 2)
    return {
      ...s,
      frenteId: s.frenteId ?? null,
      frenteNome: s.frenteNome ?? null,
      equipamentoId: s.equipamentoId ?? null,
      equipamentoApelido: s.equipamentoApelido ?? null,
      itens: Array.isArray(s.itens) ? s.itens : [],
      demanda: null,
      programacao: null,
    }
  if (versao < 4) return { ...s, demanda: s.demanda ?? null, programacao: s.programacao ?? null }
  return s
}

export const useProducaoStore = create<ProducaoStore>()(
  persist(
    (set) => ({
      ...initial(),
      setObra: (id, codigo) =>
        set((s) =>
          s.obraId === id
            ? { obraCodigo: codigo }
            : {
                obraId: id,
                obraCodigo: codigo,
                frenteId: null,
                frenteNome: null,
                equipamentoId: null,
                equipamentoApelido: null,
                equipeId: null,
                equipeNome: null,
                encarregadoId: null,
                encarregadoNome: null,
              },
        ),
      setFrente: (id, nome) =>
        set((s) =>
          s.frenteId === id
            ? { frenteNome: nome }
            : { frenteId: id, frenteNome: nome, equipamentoId: null, equipamentoApelido: null },
        ),
      setEquipamento: (id, apelido) => set({ equipamentoId: id, equipamentoApelido: apelido }),
      setEncarregado: (id, nome) => set({ encarregadoId: id, encarregadoNome: nome }),
      setEquipe: (id, nome) => set({ equipeId: id, equipeNome: nome }),
      setDt: (dt) => set({ dt }),
      setItens: (itens) => set({ itens }),
      addOrUpdateItem: (item) =>
        set((s) => {
          const i = s.itens.findIndex((x) => x.id === item.id)
          if (i < 0) {
            // na sessão de uma demanda, o lançamento novo fica marcado para ser ligado ao item (o que já estava na
            // sessão reaberta, não)
            const demanda =
              s.demanda && !s.demanda.producaoIds.includes(item.id)
                ? { ...s.demanda, producaoIds: [...s.demanda.producaoIds, item.id] }
                : s.demanda
            return { itens: [...s.itens, item], demanda }
          }
          const next = s.itens.slice()
          next[i] = item
          return { itens: next }
        }),
      removeItem: (id) =>
        set((s) => ({
          itens: s.itens.filter((i) => i.id !== id),
          demanda: s.demanda
            ? { ...s.demanda, producaoIds: s.demanda.producaoIds.filter((x) => x !== id) }
            : null,
        })),
      setDemanda: (demanda) => set({ demanda }),
      setProgramacao: (programacao) => set({ programacao }),
      reset: () => set(initial()),
    }),
    {
      name: CHAVE_RASCUNHO_PRODUCAO,
      storage: createJSONStorage(() => localStorage),
      version: 4,
      migrate: (persistido, versao) => migrarRascunho(persistido, versao) as ProducaoStore,
      partialize: (s) => ({
        obraId: s.obraId,
        obraCodigo: s.obraCodigo,
        dt: s.dt,
        frenteId: s.frenteId,
        frenteNome: s.frenteNome,
        equipamentoId: s.equipamentoId,
        equipamentoApelido: s.equipamentoApelido,
        equipeId: s.equipeId,
        equipeNome: s.equipeNome,
        encarregadoId: s.encarregadoId,
        encarregadoNome: s.encarregadoNome,
        itens: s.itens,
        demanda: s.demanda,
        programacao: s.programacao,
      }),
    },
  ),
)

export function novoApontamento(servico: ServicoDto): ApontamentoDraft {
  return {
    id: uuidv7(),
    servico,
    qtd: null,
    localId: null,
    localNome: null,
    estacaInicial: '',
    estacaFinal: '',
    posicaoInicioM: null,
    posicaoFimM: null,
    materialQtd: null,
    obs: null,
  }
}
