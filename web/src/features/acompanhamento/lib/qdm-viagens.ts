// Quadro de distribuição das viagens (como um QDM de terraplenagem): memória de medição dos serviços lançados por
// viagens. Uma linha por origem → destino → DMT (com as estacas de carga e de descarga), resumo por faixa de DMT e a
// relação das viagens com de onde veio a DMT (pelo eixo, distância fixa ou ajustada).

import { fracaoMedida, type EapFilhoReceita, type EapGrupo } from './valor-agregado-calc'

/** Estaca de uma ponta na pista (m no trecho). */
export interface PontoViagem {
  trechoId: string
  trechoNome: string
  m: number
}

export type OrigemDmt = 'geometria' | 'rota' | 'manual'
export const ROTULO_ORIGEM_DMT: Record<OrigemDmt, string> = {
  geometria: 'pelo eixo',
  rota: 'distância fixa',
  manual: 'ajustada'
}

/** Viagem do período já com os nomes resolvidos (ver carregarViagensExport). */
export interface ViagemExport {
  id: string
  itemId: string
  /** ISO (aaaa-mm-dd) */
  data: string
  fichaId: string
  ordem: number
  veiculo: string
  /** equipamento que carregou o caminhão (escavadeira, pá carregadeira); '' quando não informado */
  carregador: string
  motorista: string
  equipe: string
  origemId: string | null
  origem: string
  destinoId: string | null
  destino: string
  carga: PontoViagem | null
  descarga: PontoViagem | null
  /** na unidade do serviço */
  quantidade: number
  dmtKm: number | null
  dmtOrigem: OrigemDmt | null
  dmtCalculadaKm: number | null
  nfTicket: string
}

export interface LinhaQuadro {
  origem: string
  destino: string
  estacasCarga: string
  estacasDescarga: string
  faixa: string
  viagens: number
  volume: number
  dmtKm: number | null
  momento: number | null
  qtd: number
  valor: number
}

export interface FaixaResumo {
  faixa: string
  volume: number
  momento: number
  pct: number
}

export interface RelacaoViagem {
  data: string
  veiculo: string
  carregador: string
  motorista: string
  equipe: string
  origem: string
  estacaCarga: string
  destino: string
  estacaDescarga: string
  volume: number
  dmtKm: number | null
  /** pelo eixo, distância fixa ou ajustada (com a calculada) */
  dmtCalculo: string
  momento: number | null
  nfTicket: string
}

export interface QuadroViagens {
  unidadeVolume: string
  linhas: LinhaQuadro[]
  total: {
    viagens: number
    volume: number
    dmtMedioKm: number | null
    momento: number
    qtd: number
    valor: number
  }
  porFaixa: FaixaResumo[]
  /** total das viagens deste serviço por equipamento de carga */
  porCarregador: CargaEquipamento[]
  relacao: RelacaoViagem[]
}

/** Total de viagens de um equipamento de carga (num serviço: a unidade é uma só). */
export interface CargaEquipamento {
  carregador: string
  viagens: number
  volume: number
  /** volume × DMT das viagens com DMT */
  momento: number
  dmtMedioKm: number | null
  /** parte do volume total */
  pct: number
}

/** O mesmo, por equipamento e serviço (serviços têm unidades diferentes: não se somam). */
export interface CargaEquipamentoServico extends CargaEquipamento {
  servico: string
  unidade: string
}

export const SEM_CARREGADOR = 'Não informado'

/** "EH-03 · Escavadeira CAT 320" (código e modelo; a placa quando não há modelo). */
export function rotuloCarregador(
  c: { prefixo: string | null; placa?: string | null; modelo?: string | null } | null | undefined
): string {
  return c ? [c.prefixo, c.modelo || c.placa].filter(Boolean).join(' · ') : ''
}

interface ViagemCarga {
  carregador: string
  quantidade: number
  dmtKm: number | null
}

/** Soma as viagens por equipamento de carga; "Não informado" vai por último. */
export function totaisPorCarregador(viagens: ViagemCarga[]): CargaEquipamento[] {
  const m = new Map<string, { viagens: number; volume: number; momento: number; comDmt: number }>()
  for (const v of viagens) {
    const k = v.carregador.trim() || SEM_CARREGADOR
    const t = m.get(k) ?? { viagens: 0, volume: 0, momento: 0, comDmt: 0 }
    t.viagens += 1
    t.volume += v.quantidade
    if (v.dmtKm != null) {
      t.momento += v.quantidade * v.dmtKm
      t.comDmt += v.quantidade
    }
    m.set(k, t)
  }
  const total = [...m.values()].reduce((a, t) => a + t.volume, 0)
  return [...m.entries()]
    .map(([carregador, t]) => ({
      carregador,
      viagens: t.viagens,
      volume: t.volume,
      momento: t.momento,
      dmtMedioKm: t.comDmt > 0 ? t.momento / t.comDmt : null,
      pct: total > 0 ? t.volume / total : 0
    }))
    .sort(
      (a, b) =>
        Number(a.carregador === SEM_CARREGADOR) - Number(b.carregador === SEM_CARREGADOR) ||
        a.carregador.localeCompare(b.carregador, 'pt-BR', { numeric: true })
    )
}

/** Totais por equipamento de carga, abertos por serviço (uma linha por equipamento e serviço). */
export function cargaPorEquipamentoEServico(
  viagens: (ViagemCarga & { servico: string; unidade: string })[]
): CargaEquipamentoServico[] {
  const porServico = new Map<string, (ViagemCarga & { servico: string; unidade: string })[]>()
  for (const v of viagens) {
    const l = porServico.get(v.servico)
    if (l) l.push(v)
    else porServico.set(v.servico, [v])
  }
  const out: CargaEquipamentoServico[] = []
  for (const [servico, vs] of porServico)
    for (const t of totaisPorCarregador(vs)) out.push({ ...t, servico, unidade: vs[0].unidade })
  return out.sort(
    (a, b) =>
      Number(a.carregador === SEM_CARREGADOR) - Number(b.carregador === SEM_CARREGADOR) ||
      a.carregador.localeCompare(b.carregador, 'pt-BR', { numeric: true }) ||
      a.servico.localeCompare(b.servico, 'pt-BR', { numeric: true })
  )
}

export const SEM_DMT = 'sem DMT'
const LIMITES_M = [50, 200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 3000]
const fmtM = (m: number): string => m.toLocaleString('pt-BR')
const dataBR = (iso: string): string => iso.split('-').reverse().join('/')

/** Faixa de DMT no padrão SICRO (em metros). */
export function faixaDmt(km: number | null | undefined): string {
  if (km == null || !Number.isFinite(km)) return SEM_DMT
  const m = km * 1000
  if (m <= LIMITES_M[0]) return `até ${fmtM(LIMITES_M[0])} m`
  for (let i = 1; i < LIMITES_M.length; i++) {
    if (m <= LIMITES_M[i]) return `${fmtM(LIMITES_M[i - 1])} a ${fmtM(LIMITES_M[i])} m`
  }
  return `acima de ${fmtM(LIMITES_M[LIMITES_M.length - 1])} m`
}

const ordemFaixa = (f: string): number => {
  if (f === SEM_DMT) return Infinity
  const nums = f.replace(/\./g, '').match(/\d+/g) ?? ['0']
  const n = Number(nums[nums.length - 1])
  return f.startsWith('acima') ? n + 1 : n
}

/** Estacas de um conjunto de pontos na pista: faixa mín.–máx. por trecho. */
function estacasDe(
  pontos: (PontoViagem | null)[],
  formatarPosicao: (trechoId: string, metros: number) => string
): string {
  const porTrecho = new Map<string, { nome: string; min: number; max: number }>()
  for (const p of pontos) {
    if (!p) continue
    const t = porTrecho.get(p.trechoId) ?? { nome: p.trechoNome, min: Infinity, max: -Infinity }
    t.min = Math.min(t.min, p.m)
    t.max = Math.max(t.max, p.m)
    porTrecho.set(p.trechoId, t)
  }
  const partes: string[] = []
  for (const [id, t] of porTrecho) {
    const a = formatarPosicao(id, t.min)
    const b = formatarPosicao(id, t.max)
    const faixa = a === b ? a : `${a} a ${b}`
    partes.push(porTrecho.size > 1 ? `${t.nome} ${faixa}` : faixa)
  }
  return partes.join('; ')
}

/**
 * Quadro de distribuição das viagens para um filho de um agregador lançado por viagens. A quantidade do filho segue
 * a regra proporcional da Medição (volume ÷ quantidade do serviço × quantidade contratual do filho × % a medir). Quando a
 * produção do período passa da soma das viagens (lançamento anterior à parametrização), entra uma linha com a
 * diferença para o total bater com a Medição.
 */
export function montarQuadroViagens(input: {
  grupo: EapGrupo
  filho: EapFilhoReceita
  viagens: ViagemExport[]
  /** Produção do agregador no período (mesma fonte da Medição). */
  producaoPeriodo: number
  formatarPosicao: (trechoId: string, metros: number) => string
}): QuadroViagens {
  const { grupo, filho, formatarPosicao } = input
  const viagens = input.viagens
    .filter((v) => v.itemId === grupo.id)
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) || a.fichaId.localeCompare(b.fichaId) || a.ordem - b.ordem
    )
  const qref = grupo.quantidade_referencia
  const frac = fracaoMedida(grupo)
  const qtdFilho = (volume: number): number =>
    qref > 0 ? (volume / qref) * filho.quantidade * frac : 0

  const grupos = new Map<string, ViagemExport[]>()
  for (const v of viagens) {
    const k = `${v.origemId ?? ''}|${v.destinoId ?? ''}|${v.dmtKm ?? ''}`
    const g = grupos.get(k)
    if (g) g.push(v)
    else grupos.set(k, [v])
  }

  const linhas: LinhaQuadro[] = [...grupos.values()].map((vs) => {
    const volume = vs.reduce((a, v) => a + v.quantidade, 0)
    const dmt = vs[0].dmtKm
    const qtd = qtdFilho(volume)
    return {
      origem: vs[0].origem,
      destino: vs[0].destino,
      estacasCarga: estacasDe(
        vs.map((v) => v.carga),
        formatarPosicao
      ),
      estacasDescarga: estacasDe(
        vs.map((v) => v.descarga),
        formatarPosicao
      ),
      faixa: faixaDmt(dmt),
      viagens: vs.length,
      volume,
      dmtKm: dmt,
      momento: dmt == null ? null : volume * dmt,
      qtd,
      valor: qtd * filho.venda_unitaria
    }
  })
  linhas.sort(
    (a, b) =>
      a.origem.localeCompare(b.origem, 'pt-BR') ||
      a.destino.localeCompare(b.destino, 'pt-BR') ||
      (a.dmtKm ?? Infinity) - (b.dmtKm ?? Infinity)
  )

  const somaViagens = linhas.reduce((a, l) => a + l.volume, 0)
  const sobra = input.producaoPeriodo - somaViagens
  if (sobra > 1e-6) {
    const qtd = qtdFilho(sobra)
    linhas.push({
      origem: 'Produção sem viagem no período',
      destino: '',
      estacasCarga: '',
      estacasDescarga: '',
      faixa: SEM_DMT,
      viagens: 0,
      volume: sobra,
      dmtKm: null,
      momento: null,
      qtd,
      valor: qtd * filho.venda_unitaria
    })
  }

  const volume = linhas.reduce((a, l) => a + l.volume, 0)
  const momento = linhas.reduce((a, l) => a + (l.momento ?? 0), 0)
  const volumeComDmt = linhas.reduce((a, l) => a + (l.dmtKm == null ? 0 : l.volume), 0)

  const faixas = new Map<string, { volume: number; momento: number }>()
  for (const l of linhas) {
    const f = faixas.get(l.faixa) ?? { volume: 0, momento: 0 }
    f.volume += l.volume
    f.momento += l.momento ?? 0
    faixas.set(l.faixa, f)
  }
  const porFaixa = [...faixas.entries()]
    .map(([faixa, f]) => ({ faixa, ...f, pct: volume > 0 ? f.volume / volume : 0 }))
    .sort((a, b) => ordemFaixa(a.faixa) - ordemFaixa(b.faixa))

  const relacao: RelacaoViagem[] = viagens.map((v) => ({
    data: dataBR(v.data),
    veiculo: v.veiculo,
    carregador: v.carregador,
    motorista: v.motorista,
    equipe: v.equipe,
    origem: v.origem,
    estacaCarga: estacasDe([v.carga], formatarPosicao),
    destino: v.destino,
    estacaDescarga: estacasDe([v.descarga], formatarPosicao),
    volume: v.quantidade,
    dmtKm: v.dmtKm,
    dmtCalculo:
      v.dmtOrigem === 'manual'
        ? `ajustada (calculada ${v.dmtCalculadaKm == null ? '—' : v.dmtCalculadaKm.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} km)`
        : v.dmtOrigem
          ? ROTULO_ORIGEM_DMT[v.dmtOrigem]
          : '',
    momento: v.dmtKm == null ? null : v.quantidade * v.dmtKm,
    nfTicket: v.nfTicket
  }))

  return {
    unidadeVolume: grupo.unidade_referencia,
    linhas,
    total: {
      viagens: viagens.length,
      volume,
      dmtMedioKm: volumeComDmt > 0 ? momento / volumeComDmt : null,
      momento,
      qtd: linhas.reduce((a, l) => a + l.qtd, 0),
      valor: linhas.reduce((a, l) => a + l.valor, 0)
    },
    porFaixa,
    porCarregador: totaisPorCarregador(viagens),
    relacao
  }
}
