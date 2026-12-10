/**
 * As colunas da planilha de demandas do cliente (o termo de ocorrência do fiscal e afins): o nome do cabeçalho vira o
 * campo do item, o sentido vira o lado, o número da demanda e a data limite viram texto e data. Nada por cliente: as
 * colunas são reconhecidas pelo nome, e as que não têm lugar ficam no item como extras (TIPO, DIMENSÃO…).
 */
import { kmDoTexto, ladosDoSentido } from '@/lib/xlsx/conserva/layouts'
import type { Lado, LadoRotulos } from '@/types/conserva'

/** O campo que cada coluna alimenta. `extra` = coluna sem lugar (vai para `extras` e `detalhe`). */
export type CampoDemanda =
  | 'rodovia'
  | 'sentido'
  | 'km_inicial'
  | 'km_final'
  | 'elemento'
  | 'acao'
  | 'evidencia'
  | 'correcao'
  | 'numero'
  | 'prazo'
  | 'tipo_demanda'
  | 'detalhe'
  | 'situacao'
  | 'atendido_em'
  | 'extra'

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Cabeçalho normalizado: sem acento, minúsculo, pontuação vira espaço ("Nº TRO" → "n tro"). */
export const normalizarTitulo = (s: string | null | undefined): string =>
  semAcento(String(s ?? ''))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const EXATOS: Record<string, CampoDemanda> = {
  rodovia: 'rodovia',
  br: 'rodovia',
  local: 'rodovia',
  sentido: 'sentido',
  lado: 'sentido',
  pista: 'sentido',
  km: 'km_inicial',
  'km inicial': 'km_inicial',
  'km ini': 'km_inicial',
  'km inicio': 'km_inicial',
  'km final': 'km_final',
  'km fim': 'km_final',
  elemento: 'elemento',
  acao: 'acao',
  evidencia: 'evidencia',
  'foto evidencia': 'evidencia',
  'foto da evidencia': 'evidencia',
  correcao: 'correcao',
  'foto correcao': 'correcao',
  'foto da correcao': 'correcao',
  'data limite': 'prazo',
  prazo: 'prazo',
  'data prazo': 'prazo',
  'prazo limite': 'prazo',
  'tipo de demanda': 'tipo_demanda',
  'tipo da demanda': 'tipo_demanda',
  detalhe: 'detalhe',
  situacao: 'situacao',
  'atendido em': 'atendido_em'
}

/** O campo de um título de coluna; null = coluna vazia (fica de fora). */
export function campoDoTitulo(titulo: string | null | undefined): CampoDemanda | null {
  const t = normalizarTitulo(titulo)
  if (!t) return null
  if (EXATOS[t]) return EXATOS[t]!
  // "Nº TRO", "N° RTA", "Número", "Nº da demanda"
  if (/^(n|no|nro|num|numero)( |$)/.test(t)) return 'numero'
  return 'extra'
}

/** Campos que identificam a linha de cabeçalho (ao menos três deles na mesma linha). */
export const CAMPOS_DO_CABECALHO: readonly CampoDemanda[] = [
  'rodovia',
  'sentido',
  'km_inicial',
  'elemento',
  'acao',
  'evidencia',
  'numero',
  'prazo'
]

// ── Sentido → lado ─────────────────────────────────────────────────────────────────────────────────────────

/** "NÃO CONSTA", "NÃO INFORMADO", "-": o pedido não diz o lado. */
const SEM_LADO = /^(nao consta|nao informado|nao se aplica|sem lado|sem sentido|n a|na|nd)$/

export interface LadoDoSentido {
  lado: Lado | null
  /** todos os lados do texto (um item pode pedir mais de um lado: "SUL/NORTE") */
  lados: Lado[]
  /** ok = um lado; sem_lado = o pedido diz que não tem; varios = mais de um lado; desconhecido = texto que não casa */
  situacao: 'ok' | 'sem_lado' | 'varios' | 'desconhecido' | 'vazio'
}

/**
 * O lado de um texto de sentido: LESTE e SUL = LD, OESTE e NORTE = LE, CC, C. CENTRAL e CANTEIRO = CC (os nomes dos
 * lados do local valem primeiro). "NÃO CONSTA" e "NÃO INFORMADO" = sem lado (o texto fica no item).
 */
export function ladoDoSentido(
  texto: string | null | undefined,
  rotulos?: LadoRotulos | null
): LadoDoSentido {
  const t = String(texto ?? '').trim()
  if (!t) return { lado: null, lados: [], situacao: 'vazio' }
  const n = normalizarTitulo(t)
  if (SEM_LADO.test(n) || /^[-–—\s]+$/.test(t))
    return { lado: null, lados: [], situacao: 'sem_lado' }
  const lados = ladosDoSentido(t, rotulos)
  if (!lados || lados.length === 0) return { lado: null, lados: [], situacao: 'desconhecido' }
  if (lados.length > 1) return { lado: null, lados, situacao: 'varios' }
  return { lado: lados[0]!, lados, situacao: 'ok' }
}

// ── Valores ────────────────────────────────────────────────────────────────────────────────────────────────

/** Valor cru de uma célula: número, texto, booleano ou vazio (erro como #VALUE! vira vazio). */
export type ValorCelula = string | number | boolean | null

/** Dia (AAAA-MM-DD) e hora (HH:MM, ou null quando é só a data) de um número de série do Excel. */
export function dataDoSerial(serial: number): { dia: string; hora: string | null } | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null
  // 25569 = 1970-01-01 no sistema de 1900 (o Excel conta o 29/02/1900 que não existiu)
  const ms = Math.round((serial - 25569) * 86400 * 1000)
  const d = new Date(ms)
  const dia = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  const minutos = d.getUTCHours() * 60 + d.getUTCMinutes()
  // 23:59 conta como "o dia todo" (é como o prazo só com a data volta da exportação)
  if (minutos === 0 || minutos >= 23 * 60 + 59) return { dia, hora: null }
  return {
    dia,
    hora: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  }
}

/**
 * Prazo ou momento da célula para o banco: 'AAAA-MM-DD' (só a data) ou 'AAAA-MM-DDTHH:MM:00-03:00'. Aceita o número
 * de série do Excel, "DD/MM/AAAA", "DD/MM/AA", "DD/MM/AAAA HH:MM" e "AAAA-MM-DD". null quando vazio ou inválido.
 */
export function momentoDaCelula(v: ValorCelula): { valor: string | null; invalido: boolean } {
  if (v == null || v === '' || typeof v === 'boolean') return { valor: null, invalido: false }
  if (typeof v === 'number') {
    const d = dataDoSerial(v)
    if (!d) return { valor: null, invalido: true }
    return { valor: d.hora ? `${d.dia}T${d.hora}:00-03:00` : d.dia, invalido: false }
  }
  const t = v.trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t)
  if (m) return montar(Number(m[1]), Number(m[2]), Number(m[3]), m[4], m[5])
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(t)
  if (m) {
    const ano = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3])
    return montar(ano, Number(m[2]), Number(m[1]), m[4], m[5])
  }
  return { valor: null, invalido: true }
}

function montar(
  ano: number,
  mes: number,
  dia: number,
  h?: string,
  mi?: string
): { valor: string | null; invalido: boolean } {
  const d = new Date(Date.UTC(ano, mes - 1, dia))
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia)
    return { valor: null, invalido: true }
  const data = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
  if (h == null) return { valor: data, invalido: false }
  const hh = Number(h)
  const mm = Number(mi)
  if (hh > 23 || mm > 59) return { valor: null, invalido: true }
  if (hh === 23 && mm === 59) return { valor: data, invalido: false }
  return {
    valor: `${data}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`,
    invalido: false
  }
}

/** O número da demanda como texto (23112026 da célula numérica não vira "23112026.0" nem notação científica). */
export function numeroDaCelula(v: ValorCelula): string | null {
  if (v == null || typeof v === 'boolean') return null
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6)
  }
  const t = v.trim()
  return t || null
}

/** O km da célula: número, ou texto "187,9", "187.9", "187+900", "km 187,9". */
export function kmDaCelula(v: ValorCelula): { km: number | null; invalido: boolean } {
  if (v == null || v === '' || typeof v === 'boolean') return { km: null, invalido: false }
  if (typeof v === 'number')
    return { km: Number.isFinite(v) ? v : null, invalido: !Number.isFinite(v) }
  const t = v.trim()
  if (!t) return { km: null, invalido: false }
  const km = kmDoTexto(t)
  return km == null ? { km: null, invalido: true } : { km, invalido: false }
}

/** Texto do km como o fiscal escreve: "187,9", "196 a 197". */
export function textoDoKmDemanda(ini: number | null, fim: number | null): string | null {
  const f = (n: number): string =>
    (Math.round(n * 1000) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 3 })
  if (ini == null && fim == null) return null
  if (ini == null) return f(fim!)
  if (fim == null || fim === ini) return f(ini)
  return `${f(ini)} a ${f(fim)}`
}

/** Texto de uma célula (o número sai como o fiscal escreveria, com vírgula). */
export function textoDaCelula(v: ValorCelula): string | null {
  if (v == null) return null
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não'
  if (typeof v === 'number')
    return Number.isFinite(v) ? v.toLocaleString('pt-BR', { maximumFractionDigits: 6 }) : null
  const t = v.replace(/\s+/g, ' ').trim()
  return t || null
}

/** "DIMENSÃO" → "Dimensão", "TIPO" → "Tipo" (para o detalhe do item). */
export function tituloLegivel(titulo: string): string {
  const t = titulo.trim()
  if (!t) return t
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t
}
