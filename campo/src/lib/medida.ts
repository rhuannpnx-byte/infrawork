/**
 * A conta da produção por medida, igual à do banco (`fn_acomp_prod_before_write`, migração 0079) e à do web
 * (`web/src/lib/medida/calculo.ts`, de onde esta é a cópia). O banco é quem grava a quantidade; aqui é a mesma regra
 * para o app mostrar o número antes de enviar.
 *
 *   extensao           quantidade = comprimento × fator           comprimento = |posição final − posição inicial|
 *   extensao_largura   quantidade = comprimento × largura × fator
 *   dimensoes          quantidade = comprimento × largura × espessura × fator
 *   contagem           quantidade = a digitada
 *   quantidade         quantidade = a digitada
 *
 * As medidas são em metros e entram na conta já arredondadas como o banco as guarda: posições e comprimento com 3
 * casas, largura com 3, espessura com 4. A quantidade sai com 4 casas, meio para longe do zero (o `round` do
 * Postgres e o ROUND_HALF_UP do decimal.js). O fator leva metros, m² ou m³ à unidade do serviço: ha = 0,0001;
 * km = 0,001; t de massa asfáltica = 2,4.
 *
 * Diferença de implementação (a regra é a mesma): o web usa o decimal.js; o app não tem essa dependência e faz a conta
 * em decimal exato com BigInt (`Dec` abaixo). Como o decimal.js, o número de entrada é lido pelo texto dele
 * (`String(0.03755)` = "0.03755"), não pelo binário. `medida.test.ts` tem os casos do teste do web e compara as duas
 * contas quando o web está instalado ao lado.
 */
import type { ModoMedicao } from '@/types/dtos'

export type { ModoMedicao }

export const MODOS_MEDICAO: readonly ModoMedicao[] = [
  'quantidade',
  'extensao_largura',
  'extensao',
  'dimensoes',
  'contagem',
]

/** A quantidade é digitada (quantidade e contagem) ou sai das medidas (as demais)? */
export const quantidadeDigitada = (modo: ModoMedicao): boolean =>
  modo === 'quantidade' || modo === 'contagem'

/** O que o formulário pede em cada forma de medir. */
export const CAMPOS_DA_MEDIDA: Record<
  ModoMedicao,
  {
    /** posição inicial e final no eixo */
    faixa: boolean
    /** só a posição inicial é obrigatória (a final é a inicial + o comprimento, ou a mesma) */
    ponto: boolean
    comprimento: boolean
    largura: boolean
    espessura: boolean
    quantidade: boolean
  }
> = {
  quantidade: {
    faixa: false,
    ponto: false,
    comprimento: false,
    largura: false,
    espessura: false,
    quantidade: true,
  },
  extensao: {
    faixa: true,
    ponto: false,
    comprimento: false,
    largura: false,
    espessura: false,
    quantidade: false,
  },
  extensao_largura: {
    faixa: true,
    ponto: false,
    comprimento: false,
    largura: true,
    espessura: false,
    quantidade: false,
  },
  dimensoes: {
    faixa: false,
    ponto: true,
    comprimento: true,
    largura: true,
    espessura: true,
    quantidade: false,
  },
  contagem: {
    faixa: false,
    ponto: true,
    comprimento: false,
    largura: false,
    espessura: false,
    quantidade: true,
  },
}

/** A forma de medir pede um local com estaqueamento (eixo)? */
export const medidaNoEixo = (modo: ModoMedicao): boolean =>
  modo === 'extensao' || modo === 'extensao_largura' || modo === 'dimensoes'

export interface EntradaMedida {
  modo: ModoMedicao
  /** `servico_parametro.medida_fator`; sem ele, 1 */
  fator?: number | null
  comprimento_m?: number | null
  largura_m?: number | null
  espessura_m?: number | null
  /** metros internos do eixo */
  posicao_inicio_m?: number | null
  posicao_fim_m?: number | null
  /** a digitada: só conta em `quantidade` e `contagem` */
  quantidade?: number | null
}

export interface ResultadoMedida {
  /** o comprimento que entra na conta (em extensão, o das posições) */
  comprimento_m: number | null
  area_m2: number | null
  volume_m3: number | null
  /** na unidade do serviço, com 4 casas; `null` = falta medida para calcular */
  quantidade: number | null
}

const CASAS = { posicao: 3, comprimento: 3, largura: 3, espessura: 4, quantidade: 4 } as const

// ── decimal exato: valor = m / 10^e ──────────────────────────────────────────────────────────────────────────
interface Dec {
  m: bigint
  e: number
}

const DEZ = 10n
const pot = (n: number): bigint => DEZ ** BigInt(n)

/** O número pelo texto dele, como o decimal.js lê (`new Decimal(v)`). */
function deNumero(v: number): Dec {
  const t = String(v).toLowerCase()
  const r = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(t)
  if (!r) throw new Error(`número inválido: ${t}`)
  const [, sinal, inteiro, frac = '', exp = '0'] = r
  let m = BigInt(`${inteiro}${frac}`)
  let e = frac.length - Number(exp)
  if (e < 0) {
    m *= pot(-e)
    e = 0
  }
  return { m: sinal ? -m : m, e }
}

const alinhar = (a: Dec, e: number): bigint => (e > a.e ? a.m * pot(e - a.e) : a.m)

/** Arredonda para `casas` casas, meio para longe do zero. */
function arredondar(a: Dec, casas: number): Dec {
  if (a.e <= casas) return a
  const div = pot(a.e - casas)
  const neg = a.m < 0n
  const abs = neg ? -a.m : a.m
  let q = abs / div
  if ((abs % div) * 2n >= div) q += 1n
  return { m: neg ? -q : q, e: casas }
}

const mult = (a: Dec, b: Dec): Dec => ({ m: a.m * b.m, e: a.e + b.e })
const sub = (a: Dec, b: Dec): Dec => {
  const e = Math.max(a.e, b.e)
  return { m: alinhar(a, e) - alinhar(b, e), e }
}
const abs = (a: Dec): Dec => (a.m < 0n ? { m: -a.m, e: a.e } : a)
const positivo = (a: Dec | null): Dec | null => (a && a.m > 0n ? a : null)

function paraNumero(a: Dec): number {
  const neg = a.m < 0n
  const dig = (neg ? -a.m : a.m).toString().padStart(a.e + 1, '0')
  const txt = a.e > 0 ? `${dig.slice(0, -a.e)}.${dig.slice(-a.e)}` : dig
  return Number(`${neg ? '-' : ''}${txt}`)
}

function dec(v: number | null | undefined, casas: number): Dec | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null
  return arredondar(deNumero(v), casas)
}

const num = (v: Dec | null): number | null => (v === null ? null : paraNumero(v))

export function calcularMedida(e: EntradaMedida): ResultadoMedida {
  const fator = deNumero(e.fator && e.fator > 0 ? e.fator : 1)
  const quantidade = (v: Dec | null): number | null =>
    v === null ? null : paraNumero(arredondar(v, CASAS.quantidade))

  if (quantidadeDigitada(e.modo)) {
    return {
      comprimento_m: null,
      area_m2: null,
      volume_m3: null,
      quantidade: quantidade(dec(e.quantidade, CASAS.quantidade)),
    }
  }

  const largura = positivo(dec(e.largura_m, CASAS.largura))
  let comprimento: Dec | null
  if (e.modo === 'dimensoes') comprimento = positivo(dec(e.comprimento_m, CASAS.comprimento))
  else {
    const ini = dec(e.posicao_inicio_m, CASAS.posicao)
    const fim = dec(e.posicao_fim_m, CASAS.posicao)
    comprimento = ini && fim ? positivo(abs(sub(fim, ini))) : null
  }
  const area = comprimento && largura ? mult(comprimento, largura) : null

  if (e.modo === 'extensao')
    return {
      comprimento_m: num(comprimento),
      area_m2: null,
      volume_m3: null,
      quantidade: quantidade(comprimento ? mult(comprimento, fator) : null),
    }
  if (e.modo === 'extensao_largura')
    return {
      comprimento_m: num(comprimento),
      area_m2: num(area),
      volume_m3: null,
      quantidade: quantidade(area ? mult(area, fator) : null),
    }
  const espessura = positivo(dec(e.espessura_m, CASAS.espessura))
  const volume = area && espessura ? mult(area, espessura) : null
  return {
    comprimento_m: num(comprimento),
    area_m2: num(area),
    volume_m3: num(volume),
    quantidade: quantidade(volume ? mult(volume, fator) : null),
  }
}

/**
 * Maior diferença, em metros, entre a posição do lançamento e a posição pelo celular (`gps.inicio.posicao_m` e
 * `gps.fim.posicao_m`), como o banco grava em `gps_desvio_m`: o melhor dos dois pareamentos, porque o banco guarda a
 * faixa em ordem crescente e o apontador pode ter andado no sentido contrário. `null` = sem posição do celular.
 */
export function desvioGps(
  posicaoInicio: number | null | undefined,
  posicaoFim: number | null | undefined,
  gpsInicio: number | null | undefined,
  gpsFim: number | null | undefined,
): number | null {
  const pi = dec(posicaoInicio, CASAS.posicao)
  if (!pi) return null
  const pf = dec(posicaoFim, CASAS.posicao) ?? pi
  const gi = dec(gpsInicio, 6)
  const gf = dec(gpsFim, 6)
  if (!gi && !gf) return null
  const cmp = (a: Dec, b: Dec): number => {
    const e = Math.max(a.e, b.e)
    const d = alinhar(a, e) - alinhar(b, e)
    return d > 0n ? 1 : d < 0n ? -1 : 0
  }
  const maior = (a: Dec | null, b: Dec | null): Dec =>
    a && b ? (cmp(a, b) >= 0 ? a : b) : (a ?? b)!
  const direto = maior(gi ? abs(sub(gi, pi)) : null, gf ? abs(sub(gf, pf)) : null)
  const trocado = maior(gi ? abs(sub(gi, pf)) : null, gf ? abs(sub(gf, pi)) : null)
  return paraNumero(arredondar(cmp(direto, trocado) <= 0 ? direto : trocado, 3))
}

/** "0,0960" → quantidade com as casas que fazem sentido (até 4, sem zeros à direita). */
export function formatarQuantidade(q: number): string {
  return q.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 })
}
