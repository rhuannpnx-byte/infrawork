import { create } from 'zustand'
import type { RejeicaoParteDiariaSiga } from '@/core/db/entities'
import { uuidv7 } from '@/lib/uuidv7'
import {
  calcularEppMes,
  encadearInicios,
  escolherItemDeContrato,
  hojeSP,
  itensVigentesNaData,
  moduloDoTipo,
  somarDias,
  validarLinhaMve,
  validarPeriodoEpp,
  type ErroEpp,
  type ErroLinha,
  type FormularioMedicao,
  type ModoDia,
  type ModuloParte,
  type MveTp,
  type PapelLinha,
  type ServicoParte,
  type TipoParte,
} from './parteDiariaRegras'
import type {
  ContextoEpp,
  ContextoMve,
  ContextoParteDiaria,
  MveParte,
  ObraParte,
  ServicoParteDto,
} from './tipos'

/**
 * Parte diária do SIGA em construção: o dia de uma máquina ou veículo (linha principal e frações) ou um período de
 * equipamento de pequeno porte. Portado do Monito Mobile.
 *
 *  - `dt` nasce no dia de hoje (fuso de São Paulo); o operador pode trocar para ontem no passo 1. Trocar a data zera
 *    o contexto e as linhas (o horímetro inicial e a situação do dia são da data);
 *  - `contexto` é o retrato de `parte_diaria_contexto` (ou o guardado no aparelho): dele saem o contrato, as
 *    configurações, as obras, as linhas do mês e a situação do dia;
 *  - `apoio` é o que o aparelho sabe sem falar com o servidor: o resumo do pacote e o que ainda está na fila;
 *  - a validação e a prévia vêm de `parteDiariaRegras.ts` (cópia idêntica à do servidor).
 *
 * Diferenças do Monito: a obra da sessão é a do InfraWork (`obraId`, uuid) e as obras do SIGA oferecidas são só as
 * do projeto ligado a ela.
 */

export type ModuloParteDiaria = ModuloParte

/** No máximo dez linhas por dia num envio (o servidor recusa mais que isso). */
export const MAX_LINHAS_DO_DIA = 10

export interface LinhaMveDraft {
  id: string
  /** obra do SIGA */
  obraId: number | null
  obraNome: string
  /** projeto CMVE da obra (null = não se sabe: trata como não CMVE) */
  projetoCmve: boolean | null
  servico: ServicoParteDto | null
  equipeId: number | null
  equipeNome: string | null
  /** encarregado escolhido para filtrar as equipes. Não é gravado no SIGA. */
  encarregadoId: number | null
  encarregadoNome: string | null
  medicaoTermino: number | null
  chapa: string | null
  hInicio: string | null
  hFim: string | null
  observacao: string | null
}

export interface EppDraft {
  /** obra do SIGA */
  obraId: number | null
  obraNome: string
  servico: ServicoParteDto | null
  dtInicial: string | null
  dtFinal: string | null
  observacao: string | null
}

/**
 * O que o aparelho sabe sobre o dia de um equipamento SEM falar com o servidor:
 *  - o resumo do pacote (todos os equipamentos, não só os que já foram abertos);
 *  - os lançamentos dele que ainda estão na fila deste aparelho: o SIGA ainda não os conhece, mas a próxima linha tem
 *    de partir deles.
 */
export interface ApoioOffline {
  horimetroSugerido: number | null
  formularioMedicao: FormularioMedicao | null
  /** linhas do dia já no SIGA segundo o resumo (0 quando o resumo é de outro dia) */
  linhasHoje: number
  /** dia do resumo usado (null = sem resumo para este equipamento) */
  referencia: string | null
  /** linhas deste equipamento, neste dia, paradas na fila do aparelho */
  pendentesHoje: number
  ultimoTerminoPendente: number | null
}

export interface ParteDiariaSigaState {
  id: string
  /** obra do InfraWork (a da sessão); null = nenhum lançamento aberto */
  obraId: string | null
  obraCodigo: string
  dt: string
  modulo: ModuloParteDiaria | null
  mveId: number | null
  mvePrefixo: string | null
  mveDescricao: string | null
  mveTipo: TipoParte | null
  mveTp: MveTp | null
  contexto: ContextoParteDiaria | null
  /** 'live' = confirmado online; 'cache' = o último guardado, sem rede */
  contextoFonte: 'live' | 'cache' | null
  apoio: ApoioOffline | null
  linhas: LinhaMveDraft[]
  epp: EppDraft
  /** recusa do servidor, quando o lançamento foi reaberto para correção */
  rejeicao: RejeicaoParteDiariaSiga | null
}

interface ParteDiariaSigaStore extends ParteDiariaSigaState {
  /** Lançamento em branco na obra do InfraWork (novo id). */
  nova: (obraId: string, obraCodigo: string) => void
  setMve: (m: MveParte) => void
  setContexto: (ctx: ContextoParteDiaria | null, fonte: 'live' | 'cache' | null) => void
  setApoio: (a: ApoioOffline | null) => void
  /** Troca a data do lançamento (ontem ou hoje): zera o contexto e as linhas, que são da data. */
  setDt: (dt: string) => void
  addOrUpdateLinha: (l: LinhaMveDraft) => void
  removeLinha: (id: string) => void
  setEpp: (patch: Partial<EppDraft>) => void
  limparRejeicao: () => void
  /** Fecha o lançamento (nada aberto). */
  reset: () => void
  /** Troca o estado inteiro (rascunho do banco local ou lançamento recusado reaberto). */
  loadFromState: (state: ParteDiariaSigaState) => void
}

const eppVazio = (): EppDraft => ({
  obraId: null,
  obraNome: '',
  servico: null,
  dtInicial: null,
  dtFinal: null,
  observacao: null,
})

function makeInitial(): ParteDiariaSigaState {
  return {
    id: uuidv7(),
    obraId: null,
    obraCodigo: '',
    dt: hojeSP(),
    modulo: null,
    mveId: null,
    mvePrefixo: null,
    mveDescricao: null,
    mveTipo: null,
    mveTp: null,
    contexto: null,
    contextoFonte: null,
    apoio: null,
    linhas: [],
    epp: eppVazio(),
    rejeicao: null,
  }
}

export const rotuloObra = (o: Pick<ObraParte, 'codigo' | 'nome'>): string =>
  o.nome ? `${o.codigo} · ${o.nome}` : o.codigo

/** Serviço de uma linha já lançada no SIGA (o que ela guarda dele): serve de sugestão para a próxima. */
function servicoDeLinha(
  id: number | null,
  nome: string | null,
  grupoId: number | null,
  isento = false,
): ServicoParteDto | null {
  if (id == null) return null
  return { id, nome: nome ?? `Serviço ${id}`, isento, grupoId, grupoNome: null, inativo: false }
}

/** Sugestão do período de EPP a partir do último lançado no mês: a mesma obra e serviço, do dia seguinte até hoje. */
function sugerirEpp(ctx: ContextoEpp, dt: string, epp: EppDraft): EppDraft {
  const ultima = ctx.linhasMes.reduce<ContextoEpp['linhasMes'][number] | null>(
    (a, l) => (a == null || l.dtFinal > a.dtFinal ? l : a),
    null,
  )
  const obra = ultima ? (ctx.obras.find((o) => o.id === ultima.obraId) ?? null) : null
  return {
    ...epp,
    obraId: obra?.id ?? null,
    obraNome: obra ? rotuloObra(obra) : '',
    servico:
      obra && ultima
        ? servicoDeLinha(ultima.servicoId, ultima.servicoNome, null, ultima.isento)
        : null,
    dtInicial: ultima
      ? ultima.dtFinal < dt
        ? somarDias(ultima.dtFinal, 1)
        : null
      : `${dt.slice(0, 7)}-01`,
    dtFinal: dt,
  }
}

export const useParteDiariaSigaStore = create<ParteDiariaSigaStore>((set) => ({
  ...makeInitial(),

  nova: (obraId, obraCodigo) => set({ ...makeInitial(), obraId, obraCodigo }),

  setMve: (m) =>
    set({
      modulo: moduloDoTipo(m.tipo),
      mveId: m.id,
      mvePrefixo: m.prefixo,
      mveDescricao: [m.marca, m.modelo].filter(Boolean).join(' · ') || null,
      mveTipo: m.tipo,
      mveTp: m.mveTp,
      // trocou de equipamento: contexto, linhas, período e a recusa do servidor eram do outro
      contexto: null,
      contextoFonte: null,
      apoio: null,
      linhas: [],
      epp: eppVazio(),
      rejeicao: null,
    }),

  // sem mudança não avisa ninguém: a tela chama a cada resposta do servidor e isso não é edição do lançamento
  setContexto: (contexto, contextoFonte) =>
    set((s) => {
      if (s.contexto === contexto && s.contextoFonte === contextoFonte) return s
      // EPP ainda sem nada escolhido: sugere a continuação do último período do mês
      if (contexto?.tipo === 'EPP' && s.epp.obraId == null && s.epp.dtInicial == null) {
        return { contexto, contextoFonte, epp: sugerirEpp(contexto, s.dt, s.epp) }
      }
      return { contexto, contextoFonte }
    }),

  setApoio: (apoio) => set({ apoio }),

  setDt: (dt) =>
    set((s) => {
      if (s.dt === dt) return s
      // as datas do período de EPP continuam valendo se cabem no mês da nova data, até ela
      const cabe = (d: string | null): string | null =>
        d != null && d.slice(0, 7) === dt.slice(0, 7) && d <= dt ? d : null
      return {
        dt,
        contexto: null,
        contextoFonte: null,
        apoio: null,
        // horímetro inicial e situação do dia são da data: as linhas eram do outro dia
        linhas: [],
        epp: { ...s.epp, dtInicial: cabe(s.epp.dtInicial), dtFinal: cabe(s.epp.dtFinal) },
      }
    }),

  addOrUpdateLinha: (l) =>
    set((s) => {
      const idx = s.linhas.findIndex((x) => x.id === l.id)
      if (idx >= 0) {
        const next = s.linhas.slice()
        next[idx] = l
        return { linhas: next }
      }
      return { linhas: [...s.linhas, l] }
    }),

  removeLinha: (id) => set((s) => ({ linhas: s.linhas.filter((x) => x.id !== id) })),

  setEpp: (patch) => set((s) => ({ epp: { ...s.epp, ...patch } })),

  limparRejeicao: () => set({ rejeicao: null }),

  reset: () => set(makeInitial()),

  loadFromState: (state) => set(normalizarEstado(state)),
}))

// ============================================================================
//  Estado gravado (rascunho e fila)
// ============================================================================

/** Só os dados do lançamento, sem as ações do store (é o que vai para o rascunho e para a fila). */
export function dadosDoLancamento(s: ParteDiariaSigaState): ParteDiariaSigaState {
  return {
    id: s.id,
    obraId: s.obraId,
    obraCodigo: s.obraCodigo,
    dt: s.dt,
    modulo: s.modulo,
    mveId: s.mveId,
    mvePrefixo: s.mvePrefixo,
    mveDescricao: s.mveDescricao,
    mveTipo: s.mveTipo,
    mveTp: s.mveTp,
    contexto: s.contexto,
    contextoFonte: s.contextoFonte,
    apoio: s.apoio,
    linhas: s.linhas,
    epp: s.epp,
    rejeicao: s.rejeicao,
  }
}

type EstadoGravado = Partial<Omit<ParteDiariaSigaState, 'linhas' | 'epp'>> & {
  linhas?: Partial<LinhaMveDraft>[]
  epp?: Partial<EppDraft>
}

function contextoValido(c: ContextoParteDiaria | null | undefined): ContextoParteDiaria | null {
  if (!c || !Array.isArray(c.obras) || !Array.isArray(c.linhasMes)) return null
  if (c.tipo === 'MVE') return c.dia && Array.isArray(c.dia.linhasHoje) ? c : null
  return c.tipo === 'EPP' ? c : null
}

/** Estado lido do banco local → estado completo (campo que faltar entra vazio; linha sem id sai). */
export function normalizarEstado(raw: unknown): ParteDiariaSigaState {
  const s = (raw ?? {}) as EstadoGravado
  const base = makeInitial()
  const tipo = s.mveTipo === 'M' || s.mveTipo === 'M+C' || s.mveTipo === 'E' ? s.mveTipo : null
  const contexto = contextoValido(s.contexto)
  const linhas: LinhaMveDraft[] = (Array.isArray(s.linhas) ? s.linhas : [])
    .filter((l): l is Partial<LinhaMveDraft> & { id: string } => !!l?.id)
    .map((l) => ({
      id: l.id,
      obraId: l.obraId ?? null,
      obraNome: l.obraNome ?? '',
      projetoCmve: l.projetoCmve ?? null,
      servico: l.servico ?? null,
      equipeId: l.equipeId ?? null,
      equipeNome: l.equipeNome ?? null,
      encarregadoId: l.encarregadoId ?? null,
      encarregadoNome: l.encarregadoNome ?? null,
      medicaoTermino: l.medicaoTermino ?? null,
      chapa: l.chapa ?? null,
      hInicio: l.hInicio ?? null,
      hFim: l.hFim ?? null,
      observacao: l.observacao ?? null,
    }))
  return {
    id: s.id ?? base.id,
    obraId: s.obraId ?? null,
    obraCodigo: s.obraCodigo ?? '',
    dt: s.dt ?? base.dt,
    modulo: tipo ? moduloDoTipo(tipo) : null,
    mveId: tipo ? (s.mveId ?? null) : null,
    mvePrefixo: s.mvePrefixo ?? null,
    mveDescricao: s.mveDescricao ?? null,
    mveTipo: tipo,
    mveTp: s.mveTp ?? null,
    contexto,
    contextoFonte: contexto ? (s.contextoFonte ?? 'cache') : null,
    apoio: s.apoio ?? null,
    linhas,
    epp: { ...eppVazio(), ...(s.epp ?? {}) },
    rejeicao: s.rejeicao ?? null,
  }
}

// ============================================================================
//  Criação de linhas
// ============================================================================

const hhmm = (h: string | null | undefined): string | null => (h ? h.slice(0, 5) : null)

/**
 * Linha nova. Depois da primeira, herda tudo da anterior e começa na hora em que ela terminou. A primeira herda da
 * última linha que o SIGA tem do equipamento (obra, serviço, equipe, chapa e horas): quase sempre o dia repete o
 * anterior.
 */
export function novaLinhaComBase(s: ParteDiariaSigaState): LinhaMveDraft {
  const anterior = s.linhas[s.linhas.length - 1]
  if (anterior) {
    return {
      ...anterior,
      id: uuidv7(),
      medicaoTermino: null,
      observacao: null,
      hInicio: anterior.hFim,
      hFim: null,
    }
  }
  const ctx = contextoMve(s)
  const ultima = ctx
    ? [...ctx.linhasMes, ...ctx.dia.linhasHoje]
        .filter((l) => l.dt.slice(0, 10) <= s.dt)
        .sort((a, b) => a.dt.localeCompare(b.dt) || a.sigaMveId - b.sigaMveId)
        .pop()
    : null
  const obra =
    ultima?.obraId != null && ctx ? (ctx.obras.find((o) => o.id === ultima.obraId) ?? null) : null
  // a última linha é de hoje: a nova é fração dela e começa onde ela terminou
  const doDia = ultima != null && ultima.dt.slice(0, 10) === s.dt
  return {
    id: uuidv7(),
    obraId: obra?.id ?? null,
    obraNome: obra ? rotuloObra(obra) : '',
    projetoCmve: obra?.projetoCmve ?? null,
    servico:
      obra && ultima
        ? servicoDeLinha(ultima.servicoId, ultima.servicoNome, ultima.servicoGrupoId)
        : null,
    equipeId: obra ? (ultima?.equipeId ?? null) : null,
    equipeNome: null,
    encarregadoId: null,
    encarregadoNome: null,
    medicaoTermino: null,
    chapa: ultima?.chapa && ultima.chapa !== '000000' ? ultima.chapa : null,
    hInicio: hhmm(doDia ? ultima?.hFim : ultima?.hInicio),
    hFim: doDia ? null : hhmm(ultima?.hFim),
    observacao: null,
  }
}

// ============================================================================
//  Leituras do estado
// ============================================================================

export const contextoMve = (s: ParteDiariaSigaState): ContextoMve | null =>
  s.contexto?.tipo === 'MVE' ? s.contexto : null
export const contextoEpp = (s: ParteDiariaSigaState): ContextoEpp | null =>
  s.contexto?.tipo === 'EPP' ? s.contexto : null

/** Sem contexto (sem rede e sem nada guardado) assume dia novo; o servidor corrige com uma recusa corrigível. */
export function modoDia(s: ParteDiariaSigaState): ModoDia {
  const c = contextoMve(s)
  if (c?.dia.modo === 'FRACOES') return 'FRACOES'
  // este equipamento já foi lançado neste dia neste aparelho e ainda não subiu: o próximo é fração
  if ((s.apoio?.pendentesHoje ?? 0) > 0) return 'FRACOES'
  // sem contexto: vale o resumo do pacote
  if (!c && (s.apoio?.linhasHoje ?? 0) > 0) return 'FRACOES'
  return 'DIA_NOVO'
}

export function formularioMedicao(s: ParteDiariaSigaState): FormularioMedicao {
  return s.contexto?.contratoMes?.formularioMedicao ?? s.apoio?.formularioMedicao ?? 'MVE'
}

/** De onde veio o horímetro inicial mostrado, para a tela explicar ao operador. */
export function origemHorimetro(
  s: ParteDiariaSigaState,
): 'siga' | 'cache' | 'resumo' | 'pendente' | null {
  if (formularioMedicao(s) === 'P') return null
  const c = contextoMve(s)
  const base = c ? c.dia.horimetroSugerido : (s.apoio?.horimetroSugerido ?? null)
  const pend = s.apoio?.ultimoTerminoPendente ?? null
  if (pend != null && (base == null || pend > base)) return 'pendente'
  if (base == null) return null
  return c ? (s.contextoFonte === 'live' ? 'siga' : 'cache') : 'resumo'
}

export const papelDaLinha = (s: ParteDiariaSigaState, idx: number): PapelLinha =>
  modoDia(s) === 'DIA_NOVO' && idx === 0 ? 'PRINCIPAL' : 'FRACAO'

/**
 * Horímetro (ou odômetro) inicial do dia: o do contexto; sem contexto, o do resumo do pacote. Nos dois casos, um
 * lançamento deste equipamento ainda parado na fila do aparelho empurra o início para o término dele. null em
 * contrato por produção (não tem início) ou quando nada se sabe (o servidor define no envio).
 */
export function horimetroInicial(s: ParteDiariaSigaState): number | null {
  if (formularioMedicao(s) === 'P') return null
  const c = contextoMve(s)
  const base = c ? c.dia.horimetroSugerido : (s.apoio?.horimetroSugerido ?? null)
  const pend = s.apoio?.ultimoTerminoPendente ?? null
  if (base == null) return pend
  return pend != null && pend > base ? pend : base
}

/** Início de cada linha: a primeira parte do horímetro inicial; as outras, do término da anterior. */
export function iniciosDasLinhas(s: ParteDiariaSigaState): Array<number | null> {
  const inicio0 = formularioMedicao(s) === 'P' ? 0 : horimetroInicial(s)
  return encadearInicios(
    inicio0,
    s.linhas.map((l) => l.medicaoTermino),
  )
}

export function diferencaLinha(s: ParteDiariaSigaState, idx: number): number | null {
  const l = s.linhas[idx]
  const inicio = iniciosDasLinhas(s)[idx]
  if (!l || l.medicaoTermino == null || inicio == null) return null
  return l.medicaoTermino - inicio
}

export const paraServicoParte = (sv: ServicoParteDto | null): ServicoParte | null =>
  sv
    ? {
        id: sv.id,
        nome: sv.nome,
        isento: sv.isento,
        grupoId: sv.grupoId,
        grupoNome: sv.grupoNome,
        inativo: sv.inativo,
      }
    : null

const SEM_CONFIGS = { difKm: null, difHora: null, horaInicioFim: null, diasRetroativo: null }

export function errosDaLinha(s: ParteDiariaSigaState, idx: number): ErroLinha[] {
  const l = s.linhas[idx]
  if (!l) return []
  const c = contextoMve(s)
  const inicio = iniciosDasLinhas(s)[idx] ?? 0
  const dia = Number(s.dt.slice(8, 10))
  const erros = validarLinhaMve(
    {
      obraId: l.obraId,
      servicoExecutadoId: l.servico?.id ?? null,
      equipeId: l.equipeId,
      medicaoInicio: inicio,
      medicaoTermino: l.medicaoTermino,
      chapa: l.chapa,
      hInicio: l.hInicio,
      hFim: l.hFim,
    },
    {
      papel: papelDaLinha(s, idx),
      dia,
      projetoCmve: l.projetoCmve ?? false,
      configs: c?.configs ?? SEM_CONFIGS,
      servico: paraServicoParte(l.servico),
      hodometroTransferenciaNoDia: c?.dia.hodometroTransferenciaNoDia ?? null,
      hodometroTransferenciaDiaSeguinte:
        idx === s.linhas.length - 1 ? (c?.dia.hodometroTransferenciaDiaSeguinte ?? null) : null,
    },
  )
  // O envio leva sempre o término. As regras do SIGA só o cobram na fração e quando há início; na linha principal
  // sem início conhecido (sem rede) ou em contrato por produção ele passaria em branco e o servidor recusaria.
  if (l.medicaoTermino == null && !erros.some((e) => e.campo === 'medicaoTermino')) {
    erros.push({
      campo: 'medicaoTermino',
      code: 'CAMPOS_OBRIGATORIOS',
      mensagem: `Preencha o término do dia ${dia}`,
    })
  }
  return erros
}

export interface ErroLinhaIndexado {
  linhaId: string
  indice: number
  erros: ErroLinha[]
}

/** Erros de todas as linhas do dia (só as que têm erro). */
export function errosDoLancamentoMve(s: ParteDiariaSigaState): ErroLinhaIndexado[] {
  return s.linhas
    .map((l, i) => ({ linhaId: l.id, indice: i, erros: errosDaLinha(s, i) }))
    .filter((x) => x.erros.length > 0)
}

export function errosEpp(s: ParteDiariaSigaState): ErroEpp[] {
  const c = contextoEpp(s)
  return validarPeriodoEpp(
    {
      obraId: s.epp.obraId,
      servicoExecutadoId: s.epp.servico?.id ?? null,
      dtInicial: s.epp.dtInicial,
      dtFinal: s.epp.dtFinal,
    },
    {
      hojeRef: s.dt,
      existentes: c?.linhasMes.map((l) => ({ dtInicial: l.dtInicial, dtFinal: l.dtFinal })) ?? [],
      admin: c?.sessao.admin ?? false,
      transferenciaDtUltima: c?.transferencia?.dt ?? null,
      ultimaDtFinalOutroChefe: c?.ultimaDtFinalOutroChefe ?? null,
      servico: paraServicoParte(s.epp.servico),
    },
  )
}

/**
 * Preço do item de contrato que o período levaria: o do projeto da obra escolhida, pela mesma regra do servidor
 * (`escolherItemDeContrato`). Sem os itens do mês (contexto guardado por uma versão anterior do app) ou sem a obra,
 * vale o preço do contrato do mês.
 */
export function precoDoPeriodoEpp(c: ContextoEpp, epp: EppDraft): number {
  const obra = c.obras.find((o) => o.id === epp.obraId)
  if (obra && epp.dtInicial) {
    const escolha = escolherItemDeContrato(
      'EPP',
      itensVigentesNaData(c.contratos ?? [], epp.dtInicial),
      {
        projetoId: obra.projetoId,
        projetoCmve: obra.projetoCmve,
        servicoId: epp.servico?.id ?? null,
      },
    )
    if (escolha) return escolha.item.pup ?? 0
  }
  return c.contratoMes?.pup ?? 0
}

/**
 * Prévia do valor do período, com o preço do contrato guardado (o do projeto da obra escolhida; o SIGA recalcula o
 * mês inteiro no envio). null sem contexto, sem contrato ou sem as duas datas.
 */
export function previaValorEpp(
  s: ParteDiariaSigaState,
): { valor: number; valorMes: number; dias: number } | null {
  const c = contextoEpp(s)
  const { dtInicial, dtFinal } = s.epp
  if (!c || !c.contratoMes || !dtInicial || !dtFinal || dtInicial > dtFinal) return null
  const pup = precoDoPeriodoEpp(c, s.epp)
  const linhas = [
    ...c.linhasMes
      .filter((l) => l.pup != null)
      .map((l) => ({
        id: l.sigaEppId,
        dtInicial: l.dtInicial,
        dtFinal: l.dtFinal,
        isento: l.isento,
        pup: l.pup ?? 0,
      })),
    { id: 'nova', dtInicial, dtFinal, isento: s.epp.servico?.isento ?? false, pup },
  ]
  const r = calcularEppMes(linhas, c.diasNoMes)
  const nova = r.linhas.find((l) => l.id === 'nova')
  return { valor: nova?.vr ?? 0, valorMes: r.valorRealizadoMes, dias: nova?.qr ?? 0 }
}

/** Bloqueios do SIGA para o lançamento: os do contexto e o do dia (ou do período, no EPP). */
export function bloqueiosDoContexto(s: ParteDiariaSigaState): string[] {
  const c = s.contexto
  if (!c) return []
  const lista = c.bloqueios.map((b) => b.message)
  if (c.tipo === 'MVE' && c.dia.modo === 'BLOQUEADO') {
    lista.push(c.dia.message ?? 'O SIGA não aceita lançamento neste dia.')
  }
  if (c.tipo === 'EPP' && !c.podeInserir) {
    lista.push(c.message ?? 'O SIGA não aceita um novo período para este equipamento.')
  }
  return [...new Set(lista)]
}

export function rotuloMve(s: Pick<ParteDiariaSigaState, 'mvePrefixo' | 'mveDescricao'>): string {
  if (!s.mvePrefixo) return s.mveDescricao ?? 'sem equipamento'
  return s.mveDescricao ? `${s.mvePrefixo} · ${s.mveDescricao}` : s.mvePrefixo
}
