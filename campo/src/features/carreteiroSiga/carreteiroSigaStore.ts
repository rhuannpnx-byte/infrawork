import { create } from 'zustand'
import type { RejeicaoCarreteiroSiga } from '@/core/db/entities'
import { uuidv7 } from '@/lib/uuidv7'
import { horaLocal } from '@/lib/datas'
import {
  SEM_CAPACIDADE_DE_CARGA,
  arred2,
  calcularViagem,
  dec,
  hojeSP,
  validarViagem,
  valorFicha,
  type CampoViagem,
  type CtxRegras,
  type ErroViagem,
  type ResultadoCalculo,
  type SN,
  type TipoFicha,
  type ViagemRegra,
} from './carreteiroRegras'
import type { ServicoCarreteiro } from './tipos'

/**
 * Ficha do Carreteiro do SIGA em construção (caminhão de terceiro ou da frota própria). Portado do Monito Mobile.
 *
 * "Padrão do dia": dentro de uma ficha, quase tudo se repete de uma viagem para a outra (serviço, origem, destino,
 * DT fixo, estaca de origem). Esses campos ficam em `FichaDefaults`; cada viagem nasce deles e guarda só o que muda.
 *
 * Como o SIGA:
 *  - NF é da FICHA (`fichaConcreto`): toda com NF ou toda sem;
 *  - a validação e o cálculo vêm de `carreteiroRegras.ts` (cópia idêntica à do servidor);
 *  - `localCargaOrigem` e `localDescargaDeposito` são retratos do catálogo: as regras de estaca e de posição
 *    dependem deles e precisam rodar sem sinal;
 *  - serviço que trava a quantidade (`bloqueioCubagem`): a quantidade da viagem é a capacidade do caminhão, não é
 *    digitada. A marca e a capacidade vêm no retrato do serviço (`quantidadeTravada`, `quantidadeDaViagem`);
 *  - a data da ficha é a de hoje no fuso de São Paulo (`hojeSP`);
 *  - na ficha sem NF a viagem pode levar o equipamento de carga (a máquina que carregou o caminhão), como o SIGA
 *    web pede. É opcional; na ficha com NF o campo não existe.
 *
 *  - caminhão da frota própria (`mveProprio`): as viagens entram na linha do dia da Parte Diária, não numa ficha de
 *    carreteiro. A ficha não leva quilometragem (o hodômetro é o da parte diária) e o número é dado pelo servidor.
 *
 * Diferenças do Monito: a obra da sessão é a do InfraWork (`obraId`, uuid) e a ficha escolhe a obra do SIGA dentro
 * do projeto ligado (`obraSigaId`); não há chapa de usuário.
 */

export type TipoCarreteiro = TipoFicha

/** Padrão do dia: o que cada viagem nova herda. */
export interface FichaDefaults {
  servico: ServicoCarreteiro | null
  localCargaId: number | null
  localCargaNome: string | null
  /** sigla da origem ('P' = pista: exige a estaca de origem no rodoviário) */
  localCargaOrigem: string | null
  localDescargaId: number | null
  localDescargaNome: string | null
  /** depósito do destino ('P' pista no R; 'A'/'R' avenida/rua no U) */
  localDescargaDeposito: string | null
  /** rodoviário: estaca de origem padrão */
  cargaEstacaOrigem: string | null
  /** DT fixo (km): a mesma distância em todas as viagens */
  cargaDtFixo: number | null
  /** quantidade padrão (só sem NF; com NF vem do ticket de cada viagem). Não vale em serviço que trava a quantidade. */
  volume: number | null
  /** equipamento de carga padrão (só sem NF; opcional) */
  equipCargaId: number | null
  equipCargaNome: string | null
}

export interface ViagemDraft {
  id: string
  servico: ServicoCarreteiro
  localCargaId: number | null
  localCargaNome: string | null
  localCargaOrigem: string | null
  cargaHora: string | null
  cargaEstacaOrigem: string | null
  cargaDtFixo: number | null
  localDescargaId: number | null
  localDescargaNome: string | null
  localDescargaDeposito: string | null
  descargaHora: string | null
  /** rodoviário */
  descargaEstacaDescarga: string | null
  /** urbana */
  descargaBairro: string | null
  descargaRua: string | null
  /** só em ficha com NF */
  descargaLargura: number | null
  descargaComprimento: number | null
  /** só com destino pista (R) ou avenida/rua (U) */
  descargaPosicao: string | null
  volume: number | null
  nf: string | null
  /** equipamento de carga: a máquina que carregou o caminhão (só em ficha sem NF; opcional) */
  equipCargaId: number | null
  equipCargaNome: string | null
}

export interface CarreteiroSigaFichaState {
  id: string
  /** obra do InfraWork (a da sessão); null = nenhuma ficha aberta */
  obraId: string | null
  obraCodigo: string
  /** obra do SIGA, dentro do projeto ligado à obra do InfraWork */
  obraSigaId: number | null
  obraSigaNome: string
  tipo: TipoCarreteiro
  mveId: number | null
  mvePrefixo: string | null
  mvePlaca: string | null
  /** caminhão da frota própria (retrato da lista do SIGA; quem decide o destino da gravação é o servidor) */
  mveProprio: boolean
  /** chefe do projeto da obra na data. Informativo: o servidor recalcula. */
  chefeEquipeId: number | null
  chefeEquipeNome: string | null
  /** 'live' = confirmado online; 'cache' = o último guardado, sem rede */
  chefeFonte: 'live' | 'cache' | null
  dt: string
  kmInicial: number | null
  kmFinal: number | null
  /** 'S' = ficha com NF/ticket (todas as viagens) */
  fichaConcreto: SN
  defaults: FichaDefaults
  viagens: ViagemDraft[]
  /** recusa do servidor, quando a ficha foi reaberta para correção */
  rejeicao: RejeicaoCarreteiroSiga | null
}

interface CarreteiroSigaStore extends CarreteiroSigaFichaState {
  /** Ficha em branco na obra do InfraWork (novo id). */
  nova: (obraId: string, obraCodigo: string) => void
  setObraSiga: (id: number, nome: string, tipo: TipoCarreteiro) => void
  setChefe: (id: number | null, nome: string | null, fonte: 'live' | 'cache' | null) => void
  setMve: (
    id: number | null,
    prefixo: string | null,
    placa: string | null,
    proprio?: boolean,
  ) => void
  setKmInicial: (v: number | null) => void
  setKmFinal: (v: number | null) => void
  setDefaults: (patch: Partial<FichaDefaults>) => void
  /** Troca a NF da ficha e aplica em todas as viagens (sem NF limpa NF, largura e comprimento). */
  setFichaConcreto: (v: SN) => void
  addOrUpdateViagem: (v: ViagemDraft) => void
  removeViagem: (id: string) => void
  limparRejeicao: () => void
  /** Fecha a ficha (nada aberto). */
  reset: () => void
  /** Troca o estado inteiro (rascunho do banco local ou ficha recusada reaberta). */
  loadFromState: (state: CarreteiroSigaFichaState) => void
}

function makeDefaults(): FichaDefaults {
  return {
    servico: null,
    localCargaId: null,
    localCargaNome: null,
    localCargaOrigem: null,
    localDescargaId: null,
    localDescargaNome: null,
    localDescargaDeposito: null,
    cargaEstacaOrigem: null,
    cargaDtFixo: null,
    volume: null,
    equipCargaId: null,
    equipCargaNome: null,
  }
}

function makeInitial(): CarreteiroSigaFichaState {
  return {
    id: uuidv7(),
    obraId: null,
    obraCodigo: '',
    obraSigaId: null,
    obraSigaNome: '',
    tipo: 'R',
    mveId: null,
    mvePrefixo: null,
    mvePlaca: null,
    mveProprio: false,
    chefeEquipeId: null,
    chefeEquipeNome: null,
    chefeFonte: null,
    dt: hojeSP(),
    kmInicial: null,
    kmFinal: null,
    fichaConcreto: 'N',
    defaults: makeDefaults(),
    viagens: [],
    rejeicao: null,
  }
}

export const useCarreteiroSigaStore = create<CarreteiroSigaStore>((set) => ({
  ...makeInitial(),

  nova: (obraId, obraCodigo) => set({ ...makeInitial(), obraId, obraCodigo }),

  setObraSiga: (id, nome, tipo) =>
    set({
      obraSigaId: id,
      obraSigaNome: nome,
      tipo,
      chefeEquipeId: null,
      chefeEquipeNome: null,
      chefeFonte: null,
      mveId: null,
      mvePrefixo: null,
      mvePlaca: null,
      mveProprio: false,
      kmInicial: null,
      kmFinal: null,
      defaults: makeDefaults(),
      viagens: [],
    }),
  // sem mudança não avisa ninguém: a tela chama a cada resposta do servidor e isso não é edição da ficha
  setChefe: (chefeEquipeId, chefeEquipeNome, chefeFonte) =>
    set((s) =>
      s.chefeEquipeId === chefeEquipeId &&
      s.chefeEquipeNome === chefeEquipeNome &&
      s.chefeFonte === chefeFonte
        ? s
        : { chefeEquipeId, chefeEquipeNome, chefeFonte },
    ),
  setMve: (mveId, mvePrefixo, mvePlaca, proprio = false) =>
    set({
      mveId,
      mvePrefixo,
      mvePlaca,
      mveProprio: proprio,
      // trocou de caminhão: serviço e contrato deixam de valer (a vigência é do caminhão)
      defaults: makeDefaults(),
      viagens: [],
      // frota própria: a ficha não leva quilometragem (o hodômetro é o da parte diária)
      ...(proprio ? { kmInicial: null, kmFinal: null } : {}),
    }),
  setKmInicial: (kmInicial) => set({ kmInicial }),
  setKmFinal: (kmFinal) => set({ kmFinal }),

  setDefaults: (patch) => set((s) => ({ defaults: { ...s.defaults, ...patch } })),

  setFichaConcreto: (fichaConcreto) =>
    set((s) => ({
      fichaConcreto,
      viagens:
        fichaConcreto === 'N'
          ? s.viagens.map((v) => ({
              ...v,
              nf: null,
              descargaLargura: null,
              descargaComprimento: null,
            }))
          : // com NF não há equipamento de carga
            s.viagens.map((v) => ({ ...v, equipCargaId: null, equipCargaNome: null })),
      defaults:
        fichaConcreto === 'S'
          ? { ...s.defaults, equipCargaId: null, equipCargaNome: null }
          : s.defaults,
    })),

  addOrUpdateViagem: (v) =>
    set((s) => {
      const idx = s.viagens.findIndex((x) => x.id === v.id)
      if (idx >= 0) {
        const next = s.viagens.slice()
        next[idx] = v
        return { viagens: next }
      }
      return { viagens: [...s.viagens, v] }
    }),

  removeViagem: (id) => set((s) => ({ viagens: s.viagens.filter((v) => v.id !== id) })),

  limparRejeicao: () => set({ rejeicao: null }),

  reset: () => set(makeInitial()),

  loadFromState: (state) => set(normalizarEstado(state)),
}))

// ============================================================================
//  Estado gravado (rascunho e fila)
// ============================================================================

/** Só os dados da ficha, sem as ações do store (é o que vai para o rascunho e para a fila). */
export function dadosDaFicha(s: CarreteiroSigaFichaState): CarreteiroSigaFichaState {
  return {
    id: s.id,
    obraId: s.obraId,
    obraCodigo: s.obraCodigo,
    obraSigaId: s.obraSigaId,
    obraSigaNome: s.obraSigaNome,
    tipo: s.tipo,
    mveId: s.mveId,
    mvePrefixo: s.mvePrefixo,
    mvePlaca: s.mvePlaca,
    mveProprio: s.mveProprio,
    chefeEquipeId: s.chefeEquipeId,
    chefeEquipeNome: s.chefeEquipeNome,
    chefeFonte: s.chefeFonte,
    dt: s.dt,
    kmInicial: s.kmInicial,
    kmFinal: s.kmFinal,
    fichaConcreto: s.fichaConcreto,
    defaults: s.defaults,
    viagens: s.viagens,
    rejeicao: s.rejeicao,
  }
}

type EstadoGravado = Partial<Omit<CarreteiroSigaFichaState, 'defaults' | 'viagens'>> & {
  defaults?: Partial<FichaDefaults>
  viagens?: Partial<ViagemDraft>[]
}

/** Estado lido do banco local → estado completo (campo que faltar entra vazio; viagem sem serviço sai). */
export function normalizarEstado(raw: unknown): CarreteiroSigaFichaState {
  const s = (raw ?? {}) as EstadoGravado
  const base = makeInitial()
  const d = s.defaults ?? {}
  const fichaConcreto: SN = s.fichaConcreto === 'S' ? 'S' : 'N'
  const viagens: ViagemDraft[] = (s.viagens ?? [])
    .filter(
      (v): v is Partial<ViagemDraft> & { id: string; servico: ServicoCarreteiro } =>
        !!v.id && !!v.servico,
    )
    .map((v) => ({
      id: v.id,
      servico: v.servico,
      localCargaId: v.localCargaId ?? null,
      localCargaNome: v.localCargaNome ?? null,
      localCargaOrigem: v.localCargaOrigem ?? null,
      cargaHora: v.cargaHora ?? null,
      cargaEstacaOrigem: v.cargaEstacaOrigem ?? null,
      cargaDtFixo: v.cargaDtFixo ?? null,
      localDescargaId: v.localDescargaId ?? null,
      localDescargaNome: v.localDescargaNome ?? null,
      localDescargaDeposito: v.localDescargaDeposito ?? null,
      descargaHora: v.descargaHora ?? null,
      descargaEstacaDescarga: v.descargaEstacaDescarga ?? null,
      descargaBairro: v.descargaBairro ?? null,
      descargaRua: v.descargaRua ?? null,
      descargaLargura: fichaConcreto === 'S' ? (v.descargaLargura ?? null) : null,
      descargaComprimento: fichaConcreto === 'S' ? (v.descargaComprimento ?? null) : null,
      descargaPosicao: v.descargaPosicao ?? null,
      volume: v.volume ?? null,
      nf: fichaConcreto === 'S' ? (v.nf ?? null) : null,
      // viagem gravada antes de o campo existir: sem equipamento de carga
      equipCargaId: fichaConcreto === 'N' ? (v.equipCargaId ?? null) : null,
      equipCargaNome: fichaConcreto === 'N' ? (v.equipCargaNome ?? null) : null,
    }))
  return {
    id: s.id ?? base.id,
    obraId: s.obraId ?? null,
    obraCodigo: s.obraCodigo ?? '',
    obraSigaId: s.obraSigaId ?? null,
    obraSigaNome: s.obraSigaNome ?? '',
    tipo: s.tipo === 'U' ? 'U' : 'R',
    mveId: s.mveId ?? null,
    mvePrefixo: s.mvePrefixo ?? null,
    mvePlaca: s.mvePlaca ?? null,
    // ficha gravada antes de existir a frota própria no app: era de terceiro
    mveProprio: s.mveProprio === true,
    chefeEquipeId: s.chefeEquipeId ?? null,
    chefeEquipeNome: s.chefeEquipeNome ?? null,
    chefeFonte: s.chefeFonte ?? (s.chefeEquipeId != null ? 'cache' : null),
    dt: s.dt ?? base.dt,
    kmInicial: s.mveProprio === true ? null : (s.kmInicial ?? null),
    kmFinal: s.mveProprio === true ? null : (s.kmFinal ?? null),
    fichaConcreto,
    defaults: {
      servico: d.servico ?? null,
      localCargaId: d.localCargaId ?? null,
      localCargaNome: d.localCargaNome ?? null,
      localCargaOrigem: d.localCargaOrigem ?? null,
      localDescargaId: d.localDescargaId ?? null,
      localDescargaNome: d.localDescargaNome ?? null,
      localDescargaDeposito: d.localDescargaDeposito ?? null,
      cargaEstacaOrigem: d.cargaEstacaOrigem ?? null,
      cargaDtFixo: d.cargaDtFixo ?? null,
      volume: d.volume ?? null,
      equipCargaId: fichaConcreto === 'N' ? (d.equipCargaId ?? null) : null,
      equipCargaNome: fichaConcreto === 'N' ? (d.equipCargaNome ?? null) : null,
    },
    viagens,
    rejeicao: s.rejeicao ?? null,
  }
}

// ============================================================================
//  Quantidade travada na capacidade do caminhão
// ============================================================================

/** O serviço trava a quantidade da viagem na capacidade do caminhão (regra do SIGA)? */
export const quantidadeTravada = (
  s: Pick<ServicoCarreteiro, 'bloqueioCubagem'> | null | undefined,
): boolean => s?.bloqueioCubagem === true

/** Capacidade de carga do caminhão guardada no retrato do serviço (null = o cadastro do SIGA não tem). */
export function capacidadeDoCaminhao(
  s: Pick<ServicoCarreteiro, 'capacidadeCarga'> | null | undefined,
): number | null {
  const c = s?.capacidadeCarga
  return typeof c === 'number' && Number.isFinite(c) && c > 0 ? c : null
}

/** A quantidade que vale para a viagem: a capacidade do caminhão em serviço que trava a quantidade; senão, a digitada. */
export function quantidadeDaViagem(v: Pick<ViagemDraft, 'servico' | 'volume'>): number | null {
  return quantidadeTravada(v.servico) ? capacidadeDoCaminhao(v.servico) : v.volume
}

/** O que a tela diz embaixo da quantidade travada. */
export const MOTIVO_QUANTIDADE_TRAVADA =
  'Este serviço usa a capacidade do caminhão como quantidade (regra do SIGA).'

// ============================================================================
//  Criação de viagens
// ============================================================================

/**
 * Viagem nova a partir do Padrão do dia e da última viagem (destino, quantidade, NF).
 *  - horas = agora;
 *  - com NF: quantidade em branco (vem do ticket) e NF = a anterior + 1;
 *  - serviço que trava a quantidade: ela é a capacidade do caminhão, com ou sem NF;
 *  - posição em branco (só existe com destino pista, avenida ou rua);
 *  - sem NF: o equipamento de carga da última viagem (a máquina costuma ser a mesma o dia todo) ou, na primeira, o
 *    do padrão do dia.
 */
export function newViagemFromDefaults(
  ficha: CarreteiroSigaFichaState,
  last: ViagemDraft | null,
): ViagemDraft {
  const d = ficha.defaults
  if (d.servico == null) throw new Error('Preencha o Padrão do dia antes de lançar a viagem')
  const agora = horaLocal()
  const comNf = ficha.fichaConcreto === 'S'
  // destino: o do padrão; se o operador trocou na última viagem, repete o dela
  const destino =
    last?.localDescargaId != null
      ? {
          id: last.localDescargaId,
          nome: last.localDescargaNome,
          deposito: last.localDescargaDeposito,
        }
      : { id: d.localDescargaId, nome: d.localDescargaNome, deposito: d.localDescargaDeposito }
  const carga = comNf
    ? { id: null, nome: null }
    : last
      ? { id: last.equipCargaId, nome: last.equipCargaNome }
      : { id: d.equipCargaId, nome: d.equipCargaNome }
  return {
    id: uuidv7(),
    servico: d.servico,
    localCargaId: d.localCargaId,
    localCargaNome: d.localCargaNome,
    localCargaOrigem: d.localCargaOrigem,
    cargaHora: agora,
    cargaEstacaOrigem: ficha.tipo === 'R' ? d.cargaEstacaOrigem : null,
    cargaDtFixo: d.cargaDtFixo,
    localDescargaId: destino.id,
    localDescargaNome: destino.nome,
    localDescargaDeposito: destino.deposito,
    descargaHora: agora,
    descargaEstacaDescarga: null,
    descargaBairro: null,
    descargaRua: null,
    descargaLargura: null,
    descargaComprimento: null,
    descargaPosicao: null,
    volume: quantidadeTravada(d.servico)
      ? capacidadeDoCaminhao(d.servico)
      : comNf
        ? null
        : (last?.volume ?? d.volume),
    nf: comNf ? guessNextNf(last?.nf) : null,
    equipCargaId: carga.id,
    equipCargaNome: carga.nome,
  }
}

/**
 * Próxima NF sugerida: só dígitos ("00123") → + 1, mantendo os zeros à esquerda. Com letra, repete (o operador
 * edita).
 */
export function guessNextNf(last: string | null | undefined): string | null {
  if (last == null || last.trim() === '') return null
  const trimmed = last.trim()
  if (/^\d+$/.test(trimmed)) {
    const next = (parseInt(trimmed, 10) + 1).toString()
    return next.padStart(trimmed.length, '0')
  }
  return trimmed
}

/**
 * "Repetir última": copia tudo (o equipamento de carga também), com id novo, hora = agora e NF + 1. A quantidade
 * travada continua a do caminhão.
 */
export function cloneViagem(src: ViagemDraft, fichaConcreto: SN): ViagemDraft {
  const agora = horaLocal()
  return {
    ...src,
    id: uuidv7(),
    cargaHora: agora,
    descargaHora: agora,
    volume: quantidadeDaViagem(src),
    nf: fichaConcreto === 'S' ? guessNextNf(src.nf) : null,
    equipCargaId: fichaConcreto === 'N' ? src.equipCargaId : null,
    equipCargaNome: fichaConcreto === 'N' ? src.equipCargaNome : null,
  }
}

// ============================================================================
//  Regras (validação e cálculo) sobre o estado da ficha
// ============================================================================

/**
 * Viagem da tela → campos das regras. Qde VG é sempre 1, o concreto é o da ficha e não há chapa de apontador. A
 * quantidade é a que vale (a capacidade do caminhão, em serviço que trava a quantidade).
 */
export function paraRegra(v: ViagemDraft, fichaConcreto: SN): ViagemRegra {
  return {
    servicoExecutadoId: v.servico.id,
    localCargaId: v.localCargaId,
    localDescargaId: v.localDescargaId,
    cargaHora: v.cargaHora,
    descargaHora: v.descargaHora,
    cargaDtFixo: v.cargaDtFixo,
    cargaEstacaOrigem: v.cargaEstacaOrigem,
    descargaEstacaDescarga: v.descargaEstacaDescarga,
    cargaChapaApontador: null,
    descargaChapaApontador: null,
    descargaBairro: v.descargaBairro,
    descargaRua: v.descargaRua,
    descargaLargura: v.descargaLargura,
    descargaComprimento: v.descargaComprimento,
    descargaPosicao: v.descargaPosicao,
    volume: quantidadeDaViagem(v),
    nf: v.nf,
    concreto: fichaConcreto,
    qdeVg: 1,
  }
}

/** O serviço do retrato, como as regras o leem. */
const servicoDaRegra = (s: ServicoCarreteiro) => ({
  nome: s.nome,
  inativo: s.inativo ?? false,
  bloqueioCubagem: quantidadeTravada(s),
})

/** Catálogos das regras a partir dos retratos da viagem (funciona sem sinal). */
export function ctxDaViagem(
  v: Pick<ViagemDraft, 'servico' | 'localCargaOrigem' | 'localDescargaDeposito'>,
): CtxRegras {
  return {
    servico: () => servicoDaRegra(v.servico),
    localCarga: () => ({ origem: v.localCargaOrigem }),
    localDescarga: () => ({ deposito: v.localDescargaDeposito }),
    capacidadeCarga: capacidadeDoCaminhao(v.servico),
  }
}

export function errosDaViagem(ficha: CarreteiroSigaFichaState, v: ViagemDraft): ErroViagem[] {
  return validarViagem(ficha.tipo, paraRegra(v, ficha.fichaConcreto), ctxDaViagem(v))
}

export interface ErrosViagemFicha {
  viagemId: string
  indice: number
  erros: ErroViagem[]
}

/** Erros de todas as viagens (só as que têm erro). */
export function errosDaFicha(ficha: CarreteiroSigaFichaState): ErrosViagemFicha[] {
  return ficha.viagens
    .map((v, indice) => ({ viagemId: v.id, indice, erros: errosDaViagem(ficha, v) }))
    .filter((e) => e.erros.length > 0)
}

// Campos que só existem viagem a viagem: não travam o Padrão do dia.
const CAMPOS_DA_VIAGEM: CampoViagem[] = ['cargaHora', 'descargaHora', 'volume', 'estacaDescarga']

/**
 * Regras do Padrão do dia: `validarViagem` sobre uma viagem-modelo, sem horas, quantidade e estaca de descarga
 * (digitadas em cada viagem). Fica a falta da capacidade do caminhão em serviço que trava a quantidade: aí nenhuma
 * viagem passaria, e não há o que digitar para resolver.
 */
export function errosDoPadrao(ficha: CarreteiroSigaFichaState): ErroViagem[] {
  const d = ficha.defaults
  const modelo: ViagemRegra = {
    servicoExecutadoId: d.servico?.id ?? null,
    localCargaId: d.localCargaId,
    localDescargaId: d.localDescargaId,
    cargaHora: null,
    descargaHora: null,
    cargaDtFixo: d.cargaDtFixo,
    cargaEstacaOrigem: ficha.tipo === 'R' ? d.cargaEstacaOrigem : null,
    descargaEstacaDescarga: null,
    cargaChapaApontador: null,
    descargaChapaApontador: null,
    descargaBairro: null,
    descargaRua: null,
    descargaLargura: null,
    descargaComprimento: null,
    descargaPosicao: null,
    volume: null,
    nf: null,
    concreto: ficha.fichaConcreto,
    qdeVg: 1,
  }
  const ctx: CtxRegras = {
    servico: () => (d.servico ? servicoDaRegra(d.servico) : null),
    localCarga: () => ({ origem: d.localCargaOrigem }),
    localDescarga: () => ({ deposito: d.localDescargaDeposito }),
    capacidadeCarga: capacidadeDoCaminhao(d.servico),
  }
  return validarViagem(ficha.tipo, modelo, ctx).filter(
    (e) => !CAMPOS_DA_VIAGEM.includes(e.campo) || e.mensagem === SEM_CAPACIDADE_DE_CARGA,
  )
}

export function isHeaderComplete(s: CarreteiroSigaFichaState): boolean {
  return s.obraId != null && s.obraSigaId != null && s.mveId != null
}

/** Padrão do dia completo? Sem ele não dá para adicionar viagem. */
export function isDefaultsComplete(s: CarreteiroSigaFichaState): boolean {
  return errosDoPadrao(s).length === 0
}

/**
 * Cálculo do SIGA sobre a viagem (prévia: o servidor recalcula no envio com o item de contrato vigente). Garantia e
 * preço vêm do retrato do serviço.
 */
export function calculoViagem(ficha: CarreteiroSigaFichaState, v: ViagemDraft): ResultadoCalculo {
  return calcularViagem(ficha.tipo, paraRegra(v, ficha.fichaConcreto), {
    garantia: v.servico.contratoGarantia ?? null,
    preco: v.servico.contratoPreco ?? null,
  })
}

export function viagemProducao(ficha: CarreteiroSigaFichaState, v: ViagemDraft): number {
  return arred2(calculoViagem(ficha, v).producao)
}

export function totalProducao(s: CarreteiroSigaFichaState): number {
  return arred2(s.viagens.reduce((acc, v) => acc + calculoViagem(s, v).producao, 0))
}

export function totalVolume(s: CarreteiroSigaFichaState): number {
  return arred2(s.viagens.reduce((acc, v) => acc + dec(quantidadeDaViagem(v)), 0))
}

/** Valor estimado da ficha (soma dos valores das viagens, arredondando só o total). null sem preço guardado. */
export function totalValor(s: CarreteiroSigaFichaState): number | null {
  if (s.viagens.some((v) => v.servico.contratoPreco == null)) return null
  return valorFicha(s.viagens.map((v) => calculoViagem(s, v)))
}
