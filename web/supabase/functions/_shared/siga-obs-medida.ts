// O que o lançamento com forma de medir leva ao SIGA além das colunas de lá: o número (pela medida escolhida no
// de-para) e, no começo da observação, o resumo do que o SIGA não tem (lado, faixa, largura ou C × L × E, equipamento,
// contrato): `[Sul · 4,00 m · TP 03 · ctr 10] texto do usuário`. A leitura tira o resumo de volta (separarObs), para
// ele não se repetir a cada sincronização. Sem dependências: o web testa este arquivo.

/** O que o resumo e o número usam do lançamento (vem de siga_saida_lote). */
export interface ProducaoComMedida {
  obs: string | null
  quantidade?: number | string | null
  fator_conversao?: number | string | null
  lado?: string | null
  /** o nome do lado no local ("Sul", "Norte") */
  lado_rotulo?: string | null
  faixa?: string | null
  comprimento_m?: number | string | null
  largura_m?: number | string | null
  espessura_m?: number | string | null
  equipamento?: { apelido?: string | null; prefixo?: string | null } | null
  /** o número do contrato da frente do lançamento */
  contrato?: string | null
}

/** O número que vai ao SIGA: a quantidade daqui ÷ fator, ou a medida do lançamento em m, m² ou m³. */
export type MedidaDoSiga = 'quantidade' | 'comprimento' | 'area' | 'volume'

/** A coluna de observação do SIGA é `text` do MySQL: 65.535 bytes. O corte de sempre, em caracteres, continua. */
export const LIMITE_OBS = { bytes: 65535, caracteres: 60000 }

const numero = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const texto = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim()
  return s === '' ? null : s
}
/** O resumo fica entre colchetes: colchete dentro de um nome viraria outro resumo na leitura. */
const semColchete = (s: string): string => s.replace(/\[/g, '(').replace(/\]/g, ')')
const arred2 = (n: number): number => Math.round(n * 100) / 100

/** Número em pt-BR (milhar com ponto, decimal com vírgula), com `min` a `max` casas. */
export function decimalBr(n: number, min: number, max = min): string {
  let s = n.toFixed(max)
  if (max > min) s = s.replace(new RegExp(`0{1,${max - min}}$`), '')
  const [inteiro, frac] = s.split('.')
  const sinal = inteiro.startsWith('-') ? '-' : ''
  const digitos = sinal ? inteiro.slice(1) : inteiro
  const milhar = digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sinal}${milhar}${frac ? `,${frac}` : ''}`
}

/**
 * O resumo do que o SIGA não tem, na ordem: o lado (pelo nome dele no local), a faixa, a largura (ou C × L × E,
 * quando há espessura), o apelido do equipamento e o contrato. Null quando não há nada disso (a 6.508, por exemplo).
 */
export function resumoDaMedida(p: ProducaoComMedida): string | null {
  const partes: string[] = []
  const lado = texto(p.lado_rotulo) ?? texto(p.lado)
  if (lado) partes.push(lado)
  const faixa = texto(p.faixa)
  if (faixa) partes.push(`faixa ${faixa}`)
  const c = numero(p.comprimento_m)
  const l = numero(p.largura_m)
  const e = numero(p.espessura_m)
  if (c != null && l != null && e != null)
    partes.push(`${decimalBr(c, 2)} × ${decimalBr(l, 2)} × ${decimalBr(e, 2, 3)} m`)
  else if (l != null) partes.push(`${decimalBr(l, 2)} m`)
  const equipamento = texto(p.equipamento?.apelido)
  if (equipamento) partes.push(equipamento)
  const contrato = texto(p.contrato)
  if (contrato) partes.push(`ctr ${contrato}`)
  return partes.length > 0 ? semColchete(partes.join(' · ')) : null
}

const bytes = (s: string): number => new TextEncoder().encode(s).length

/** Corta em `caracteres` (como sempre) e, se ainda passar de `bytes` em UTF-8, por ponto de código até caber. */
function cortar(s: string, limite: { bytes: number; caracteres: number }): string {
  const r = s.slice(0, Math.max(0, limite.caracteres))
  if (bytes(r) <= limite.bytes) return r
  let out = ''
  let total = 0
  for (const c of r) {
    const b = bytes(c)
    if (total + b > limite.bytes) break
    total += b
    out += c
  }
  return out
}

/**
 * A observação que vai ao SIGA: `[resumo] texto do usuário`, ou só o texto quando não há resumo (como sempre). O
 * texto do usuário é cortado para caber na coluna; o resumo, nunca. `comResumo` falso (lançamento que nasceu no
 * SIGA) manda só o texto.
 */
export function comporObs(p: ProducaoComMedida, comResumo = true, limite = LIMITE_OBS): string | null {
  const resumo = comResumo ? resumoDaMedida(p) : null
  const doUsuario = p.obs == null ? '' : String(p.obs).trim()
  if (!resumo) {
    const r = cortar(doUsuario, limite)
    return r === '' ? null : r
  }
  const cabeca = `[${resumo}]`
  if (doUsuario === '') return cabeca
  const resto = cortar(doUsuario, {
    bytes: limite.bytes - bytes(cabeca) - 1,
    caracteres: limite.caracteres - cabeca.length - 1
  })
  return resto === '' ? cabeca : `${cabeca} ${resto}`
}

/**
 * O inverso de comporObs: o resumo do começo (sem os colchetes) e o texto do usuário. Sem resumo no começo, `resumo`
 * é null e `texto` é a observação inteira. Quem decide se o resumo é mesmo nosso é o banco (só no lançamento que
 * nasceu aqui e tem o que entra no resumo): "[URGENTE] ..." digitado no SIGA web não é cortado.
 */
export function separarObs(obs: string | null | undefined): { resumo: string | null; texto: string | null } {
  if (obs == null) return { resumo: null, texto: null }
  const m = /^\[([^[\]\r\n]{1,400})\](?:\s+|$)([\s\S]*)$/.exec(obs.trim())
  if (!m) {
    const t = obs.trim()
    return { resumo: null, texto: t === '' ? null : t }
  }
  const t = m[2].trim()
  return { resumo: m[1], texto: t === '' ? null : t }
}

/** O que falta no lançamento para dar a medida, ou null se dá. */
export function faltaParaMedida(medida: MedidaDoSiga, p: ProducaoComMedida): string | null {
  const c = numero(p.comprimento_m)
  const l = numero(p.largura_m)
  const e = numero(p.espessura_m)
  const falta = [
    c == null && medida !== 'quantidade' ? 'o comprimento' : null,
    l == null && (medida === 'area' || medida === 'volume') ? 'a largura' : null,
    e == null && medida === 'volume' ? 'a espessura' : null
  ].filter(Boolean)
  return falta.length > 0 ? falta.join(', ').replace(/, ([^,]*)$/, ' e $1') : null
}

/**
 * O número que vai ao SIGA, em duas casas: a quantidade daqui (× o fator de conversão do lançamento) ÷ o fator do
 * de-para, como sempre; ou, com outra medida, o comprimento (m), a área (m²) ou o volume (m³) do lançamento, sem
 * fator. Null quando falta a coluna da medida (faltaParaMedida diz qual).
 */
export function quantidadeParaSiga(
  medida: MedidaDoSiga | null | undefined,
  p: ProducaoComMedida,
  fatorDoDePara: number | string | null | undefined
): number | null {
  const m = medida ?? 'quantidade'
  if (m === 'quantidade') {
    const fator = Number(fatorDoDePara) > 0 ? Number(fatorDoDePara) : 1
    return arred2((Number(p.quantidade) * (Number(p.fator_conversao) || 1)) / fator)
  }
  if (faltaParaMedida(m, p)) return null
  const c = numero(p.comprimento_m)!
  if (m === 'comprimento') return arred2(c)
  const l = numero(p.largura_m)!
  if (m === 'area') return arred2(c * l)
  return arred2(c * l * numero(p.espessura_m)!)
}
