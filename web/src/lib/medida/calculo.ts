/**
 * A conta da produção por medida, igual à do banco (`fn_acomp_prod_before_write`, migração 0079). O banco é quem
 * grava a quantidade; aqui é a mesma regra para a tela mostrar o número antes de salvar.
 *
 *   extensao           quantidade = comprimento × fator           comprimento = |posição final − posição inicial|
 *   extensao_largura   quantidade = comprimento × largura × fator
 *   dimensoes          quantidade = comprimento × largura × espessura × fator
 *   contagem           quantidade = a digitada
 *   quantidade         quantidade = a digitada
 *
 * As medidas são em metros e entram na conta já arredondadas como o banco as guarda: posições e comprimento com 3
 * casas, largura com 3, espessura com 4. A quantidade sai com 4 casas, meio para cima (o `round` do Postgres). O
 * fator leva metros, m² ou m³ à unidade do serviço: ha = 0,0001; km = 0,001; t de massa asfáltica = 2,4.
 *
 * Sem dependência de React nem do Supabase: o app de campo usa uma cópia deste arquivo.
 */
import Decimal from 'decimal.js'

export type ModoMedicao = 'quantidade' | 'extensao' | 'extensao_largura' | 'dimensoes' | 'contagem'

export const MODOS_MEDICAO: readonly ModoMedicao[] = [
  'quantidade',
  'extensao_largura',
  'extensao',
  'dimensoes',
  'contagem'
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
    quantidade: true
  },
  extensao: {
    faixa: true,
    ponto: false,
    comprimento: false,
    largura: false,
    espessura: false,
    quantidade: false
  },
  extensao_largura: {
    faixa: true,
    ponto: false,
    comprimento: false,
    largura: true,
    espessura: false,
    quantidade: false
  },
  dimensoes: {
    faixa: false,
    ponto: true,
    comprimento: true,
    largura: true,
    espessura: true,
    quantidade: false
  },
  contagem: {
    faixa: false,
    ponto: true,
    comprimento: false,
    largura: false,
    espessura: false,
    quantidade: true
  }
}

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

function dec(v: number | null | undefined, casas: number): Decimal | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null
  return new Decimal(v).toDecimalPlaces(casas, Decimal.ROUND_HALF_UP)
}

const num = (v: Decimal | null): number | null => (v === null ? null : v.toNumber())

export function calcularMedida(e: EntradaMedida): ResultadoMedida {
  const fator = new Decimal(e.fator && e.fator > 0 ? e.fator : 1)
  const quantidade = (v: Decimal | null): number | null =>
    v === null ? null : v.toDecimalPlaces(CASAS.quantidade, Decimal.ROUND_HALF_UP).toNumber()

  if (quantidadeDigitada(e.modo)) {
    return {
      comprimento_m: null,
      area_m2: null,
      volume_m3: null,
      quantidade: quantidade(dec(e.quantidade, CASAS.quantidade))
    }
  }

  const largura = positivo(dec(e.largura_m, CASAS.largura))
  let comprimento: Decimal | null
  if (e.modo === 'dimensoes') comprimento = positivo(dec(e.comprimento_m, CASAS.comprimento))
  else {
    const ini = dec(e.posicao_inicio_m, CASAS.posicao)
    const fim = dec(e.posicao_fim_m, CASAS.posicao)
    comprimento = ini && fim ? positivo(fim.minus(ini).abs()) : null
  }
  const area = comprimento && largura ? comprimento.times(largura) : null

  if (e.modo === 'extensao')
    return {
      comprimento_m: num(comprimento),
      area_m2: null,
      volume_m3: null,
      quantidade: quantidade(comprimento ? comprimento.times(fator) : null)
    }
  if (e.modo === 'extensao_largura')
    return {
      comprimento_m: num(comprimento),
      area_m2: num(area),
      volume_m3: null,
      quantidade: quantidade(area ? area.times(fator) : null)
    }
  const espessura = positivo(dec(e.espessura_m, CASAS.espessura))
  const volume = area && espessura ? area.times(espessura) : null
  return {
    comprimento_m: num(comprimento),
    area_m2: num(area),
    volume_m3: num(volume),
    quantidade: quantidade(volume ? volume.times(fator) : null)
  }
}

const positivo = (v: Decimal | null): Decimal | null => (v && v.greaterThan(0) ? v : null)

/**
 * Maior diferença, em metros, entre a posição do lançamento e a posição pelo celular (`gps.inicio.posicao_m` e
 * `gps.fim.posicao_m`), como o banco grava em `gps_desvio_m`: o melhor dos dois pareamentos, porque o banco guarda a
 * faixa em ordem crescente e o apontador pode ter andado no sentido contrário. `null` = sem posição do celular.
 */
export function desvioGps(
  posicaoInicio: number | null | undefined,
  posicaoFim: number | null | undefined,
  gpsInicio: number | null | undefined,
  gpsFim: number | null | undefined
): number | null {
  const pi = dec(posicaoInicio, CASAS.posicao)
  if (!pi) return null
  const pf = dec(posicaoFim, CASAS.posicao) ?? pi
  const gi = dec(gpsInicio, 6)
  const gf = dec(gpsFim, 6)
  if (!gi && !gf) return null
  const maior = (a: Decimal | null, b: Decimal | null): Decimal =>
    a && b ? Decimal.max(a, b) : (a ?? b)!
  const direto = maior(gi ? gi.minus(pi).abs() : null, gf ? gf.minus(pf).abs() : null)
  const trocado = maior(gi ? gi.minus(pf).abs() : null, gf ? gf.minus(pi).abs() : null)
  return Decimal.min(direto, trocado).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toNumber()
}
