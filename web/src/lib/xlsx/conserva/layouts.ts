/**
 * Layouts da planilha de produção da conserva ("PROD. DIARIA"): uma aba por frente de serviço, com as colunas, a
 * linha de totais, os formatos, as larguras e o congelamento da planilha do cliente. É a mesma definição para a
 * grade da tela (Acompanhamento › Conserva), a exportação e a importação.
 *
 *   area_lado         ROC. MEC.                    área por lado; largura do lado na linha 2, a do canteiro na linha
 *   area_tres_lados   ROÇADA MANUAL                largura e área de cada lado (os três numa linha)
 *   extensao          LIMPEZA DE DRENAGEM, HERBICIDA   km inicial e final, produção em km
 *   dimensoes         CORREÇÃO DE PATOLOGIAS       comprimento × largura × espessura, volume e toneladas
 *   ponto             RECUP. DRENAG. SUPERFICIAL   ponto, km e o dispositivo
 *   extensao_lados    APROPRIAÇÃO CERCA A CERCA    metragem numa coluna por lado (com o nome da rodovia)
 *   contagem          LIMPA RODAS                  km e quantidade
 *
 * As colunas de lado saem dos nomes dos lados dos locais (`obra_trecho.lado_rotulos`): Sul/Norte na BR-060,
 * Leste/Oeste na BR-452. Sem React nem Supabase: o MCP usa este arquivo.
 */
import type { FrenteLayout, Lado, LadoRotulos } from '@/types/conserva'

export type { FrenteLayout, Lado }

/** O que a coluna guarda. As de lado (`area`, `largura`, `extensao`) levam o lado. */
export type CampoColuna =
  | 'data'
  | 'executor'
  | 'servico'
  | 'equipe'
  | 'br'
  | 'km_ini'
  | 'km_fim'
  | 'km'
  | 'metragem'
  | 'largura'
  | 'largura_lado'
  | 'sentido'
  | 'area_lado'
  | 'extensao_lado'
  | 'total'
  | 'obs'
  | 'comprimento'
  | 'espessura'
  | 'faixa'
  | 'volume'
  | 'toneladas'
  | 'toneladas_real'
  | 'ponto'
  | 'producao'
  | 'producao_km'
  | 'qtd'

export interface ColunaLayout {
  campo: CampoColuna
  titulo: string
  /** largura da coluna no Excel (caracteres) */
  largura: number
  numFmt?: string
  /** coluna de lado: o lado e, na de extensão por lado, o nome (Sul, Norte…) */
  lado?: Lado
  nomeLado?: string
  /** número (alinha à direita na tela) */
  numero?: boolean
}

export interface LayoutPlanilha {
  layout: FrenteLayout
  /** o que a planilha do cliente chama assim (para a tela e as mensagens) */
  exemplo: string
  /** 1 = coluna A, 2 = coluna B */
  colunaInicial: number
  linhaCabecalho: number
  linhaDados: number
  /** linha com os totais (ou as larguras dos lados, no area_lado), acima dos dados; null = não tem */
  linhaTotais: number | null
  /** congelamento: as linhas acima dos dados e, quando a original congela colunas, até a coluna deste campo */
  congelar: { ySplit: number; xAte?: CampoColuna } | null
  /** um lançamento por lado vira uma linha só quando data, executor, local e km coincidem */
  reagrupa: boolean
}

const DATA = 'mm-dd-yy'
const KM2 = '#,##0.00'
const KM3 = '#,##0.000'
const NUM2 = '#,##0.00'

export const LAYOUTS: Record<FrenteLayout, LayoutPlanilha> = {
  area_lado: {
    layout: 'area_lado',
    exemplo: 'ROC. MEC.',
    colunaInicial: 1,
    linhaCabecalho: 1,
    linhaDados: 3,
    linhaTotais: 2,
    congelar: { ySplit: 2 },
    reagrupa: true
  },
  area_tres_lados: {
    layout: 'area_tres_lados',
    exemplo: 'ROÇADA MANUAL',
    colunaInicial: 1,
    linhaCabecalho: 1,
    linhaDados: 3,
    linhaTotais: 2,
    congelar: { ySplit: 2, xAte: 'total' },
    reagrupa: true
  },
  extensao: {
    layout: 'extensao',
    exemplo: 'LIMPEZA DE DRENAGEM',
    colunaInicial: 2,
    linhaCabecalho: 2,
    linhaDados: 3,
    linhaTotais: 1,
    congelar: { ySplit: 2, xAte: 'obs' },
    reagrupa: true
  },
  dimensoes: {
    layout: 'dimensoes',
    exemplo: 'CORREÇÃO DE PATOLOGIAS',
    colunaInicial: 1,
    linhaCabecalho: 1,
    linhaDados: 3,
    linhaTotais: null,
    congelar: { ySplit: 2 },
    reagrupa: false
  },
  ponto: {
    layout: 'ponto',
    exemplo: 'RECUP. DRENAG. SUPERFICIAL',
    colunaInicial: 2,
    linhaCabecalho: 2,
    linhaDados: 3,
    linhaTotais: null,
    congelar: null,
    reagrupa: false
  },
  extensao_lados: {
    layout: 'extensao_lados',
    exemplo: 'APROPRIAÇÃO CERCA A CERCA',
    colunaInicial: 1,
    linhaCabecalho: 1,
    linhaDados: 3,
    linhaTotais: 2,
    congelar: { ySplit: 2, xAte: 'total' },
    reagrupa: false
  },
  contagem: {
    layout: 'contagem',
    exemplo: 'LIMPA RODAS',
    colunaInicial: 1,
    linhaCabecalho: 1,
    linhaDados: 3,
    linhaTotais: null,
    congelar: { ySplit: 2, xAte: 'qtd' },
    reagrupa: false
  }
}

// ── Lados ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Um local (rodovia) como a planilha precisa: o número da BR e os nomes dos lados. */
export interface LocalPlanilha {
  id: string
  nome: string
  ordem?: number | null
  lado_rotulos: LadoRotulos | null
}

/** Os nomes de um lado nos locais da aba ("Sul", "Leste"), sem repetir, na ordem dos locais. */
export function nomesDoLado(locais: readonly LocalPlanilha[], lado: Lado): string[] {
  const out: string[] = []
  for (const l of locais) {
    const n = l.lado_rotulos?.[lado]?.trim()
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n)
  }
  return out
}

/** "SUL / LESTE" (ou o genérico, quando nenhum local nomeia o lado). */
export function tituloDoLado(
  locais: readonly LocalPlanilha[],
  lado: Lado,
  caixa: 'alta' | 'baixa' = 'alta'
): string {
  const nomes = nomesDoLado(locais, lado)
  const base = nomes.length
    ? nomes.join(' / ')
    : lado === 'LD'
      ? 'Lado direito'
      : lado === 'LE'
        ? 'Lado esquerdo'
        : 'Canteiro central'
  return caixa === 'alta' ? base.toUpperCase() : base.toLowerCase()
}

/** As colunas de extensão por lado (cerca a cerca): uma por nome de lado, local a local, direito antes do esquerdo
 * (o canteiro não tem cerca). */
export function ladosNomeados(locais: readonly LocalPlanilha[]): { lado: Lado; nome: string }[] {
  const out: { lado: Lado; nome: string }[] = []
  const ordenados = [...locais].sort(
    (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome)
  )
  for (const l of ordenados)
    for (const lado of ['LD', 'LE'] as Lado[]) {
      const nome = l.lado_rotulos?.[lado]?.trim()
      if (nome && !out.some((x) => x.nome.toLowerCase() === nome.toLowerCase() && x.lado === lado))
        out.push({ lado, nome })
    }
  if (out.length === 0)
    return [
      { lado: 'LD', nome: 'Lado direito' },
      { lado: 'LE', nome: 'Lado esquerdo' }
    ]
  return out
}

/** O número da rodovia no nome do local ("BR-060" → 60); sem número, o nome. */
export function brDoLocal(nome: string): number | string {
  const m = /(\d+)/.exec(nome)
  return m ? Number(m[1]) : nome
}

// ── Colunas ────────────────────────────────────────────────────────────────────────────────────────────────

/** As colunas da aba, na ordem da planilha do cliente. */
export function colunasDoLayout(
  layout: FrenteLayout,
  locais: readonly LocalPlanilha[]
): ColunaLayout[] {
  switch (layout) {
    case 'area_lado':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.8, numFmt: DATA },
        { campo: 'executor', titulo: 'DESCRIÇÃO', largura: 16.9 },
        { campo: 'br', titulo: 'BR', largura: 5, numFmt: '0' },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.1, numFmt: KM3, numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 13, numFmt: KM3, numero: true },
        { campo: 'metragem', titulo: 'Metragem', largura: 11.3, numFmt: NUM2, numero: true },
        { campo: 'largura', titulo: 'Largura', largura: 8.3, numFmt: NUM2, numero: true },
        { campo: 'sentido', titulo: 'SENTIDO', largura: 16.6 },
        {
          campo: 'area_lado',
          lado: 'LD',
          titulo: `${tituloDoLado(locais, 'LD')} - LD`,
          largura: 9.9,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'area_lado',
          lado: 'CC',
          titulo: 'CANTEIRO C.',
          largura: 14,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'area_lado',
          lado: 'LE',
          titulo: `${tituloDoLado(locais, 'LE')} - LE`,
          largura: 12.2,
          numFmt: NUM2,
          numero: true
        },
        { campo: 'total', titulo: 'TOTAL DE ROÇADA', largura: 19.9, numFmt: NUM2, numero: true },
        { campo: 'obs', titulo: 'OBS', largura: 35.8 }
      ]
    case 'area_tres_lados':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.8, numFmt: DATA },
        { campo: 'executor', titulo: 'EQUIPE', largura: 13.8 },
        { campo: 'br', titulo: 'BR', largura: 7.4, numFmt: '0' },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.1, numFmt: KM3, numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 12.8, numFmt: KM3, numero: true },
        { campo: 'metragem', titulo: 'Metragem', largura: 11.3, numFmt: NUM2, numero: true },
        {
          campo: 'largura_lado',
          lado: 'CC',
          titulo: 'Largura canteiro central',
          largura: 27.2,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'largura_lado',
          lado: 'LD',
          titulo: tituloDoLado(locais, 'LD', 'baixa'),
          largura: 18.3,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'largura_lado',
          lado: 'LE',
          titulo: tituloDoLado(locais, 'LE', 'baixa'),
          largura: 21.1,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'area_lado',
          lado: 'LD',
          titulo: tituloDoLado(locais, 'LD'),
          largura: 11,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'area_lado',
          lado: 'CC',
          titulo: 'CANTEIRO CENTRAL',
          largura: 22.1,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'area_lado',
          lado: 'LE',
          titulo: tituloDoLado(locais, 'LE'),
          largura: 12.2,
          numFmt: NUM2,
          numero: true
        },
        {
          campo: 'total',
          titulo: 'TOTAL DE ROÇADA NO DIA',
          largura: 29.3,
          numFmt: NUM2,
          numero: true
        },
        { campo: 'obs', titulo: 'OBSERVAÇÃO', largura: 29.3 }
      ]
    case 'extensao':
      return [
        { campo: 'data', titulo: 'Data', largura: 11.6, numFmt: DATA },
        { campo: 'servico', titulo: 'DESCRIÇÃO', largura: 24.3 },
        { campo: 'executor', titulo: 'EQUIPE', largura: 12.9 },
        { campo: 'br', titulo: 'BR', largura: 6.2, numFmt: '0' },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.8, numFmt: KM3, numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 13.9, numFmt: KM3, numero: true },
        { campo: 'producao_km', titulo: 'PRODUÇÃO KM', largura: 17.1, numFmt: KM3, numero: true },
        { campo: 'sentido', titulo: 'SENTIDO', largura: 17.1 },
        { campo: 'obs', titulo: 'OBS:', largura: 37.9 }
      ]
    case 'dimensoes':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.8, numFmt: DATA },
        { campo: 'servico', titulo: 'DESCRIÇÃO', largura: 66.1 },
        { campo: 'br', titulo: 'BR', largura: 5, numFmt: '0' },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.1, numFmt: KM2, numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 11, numFmt: KM2, numero: true },
        { campo: 'comprimento', titulo: 'Comprimento', largura: 11.3, numFmt: NUM2, numero: true },
        { campo: 'largura', titulo: 'Largura', largura: 8.8, numFmt: NUM2, numero: true },
        { campo: 'espessura', titulo: 'Espessura', largura: 8.3, numFmt: NUM2, numero: true },
        { campo: 'sentido', titulo: 'Sentido', largura: 12.7 },
        { campo: 'faixa', titulo: 'Faixa', largura: 13.9 },
        { campo: 'volume', titulo: 'volume', largura: 14, numFmt: NUM2, numero: true },
        { campo: 'toneladas', titulo: 'Toneladas ', largura: 12.2, numFmt: NUM2, numero: true },
        {
          campo: 'toneladas_real',
          titulo: 'Toneladas real',
          largura: 19.9,
          numFmt: NUM2,
          numero: true
        },
        { campo: 'obs', titulo: 'observação', largura: 33.3 }
      ]
    case 'ponto':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.7, numFmt: DATA },
        { campo: 'br', titulo: 'BR', largura: 9.9, numFmt: '0' },
        { campo: 'sentido', titulo: 'SENTIDO', largura: 13 },
        { campo: 'ponto', titulo: 'PONTO', largura: 13, numFmt: '0', numero: true },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.6, numFmt: KM3, numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 11.2, numFmt: '0.00', numero: true },
        { campo: 'producao', titulo: 'PRODUÇÃO', largura: 17.2, numFmt: '0" M"', numero: true },
        { campo: 'servico', titulo: 'TIPO DISPOSITIVO', largura: 31.3 },
        { campo: 'obs', titulo: 'OBS:', largura: 22.3 }
      ]
    case 'extensao_lados':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.9, numFmt: DATA },
        { campo: 'servico', titulo: 'DESCRIÇÃO', largura: 22.6 },
        { campo: 'br', titulo: 'BR', largura: 4.7, numFmt: '0' },
        { campo: 'km_ini', titulo: 'KM INICIAL', largura: 12.1, numFmt: '0.000', numero: true },
        { campo: 'km_fim', titulo: 'KM FINAL', largura: 11.6, numFmt: '0.000', numero: true },
        { campo: 'metragem', titulo: 'Metragem', largura: 11.4, numFmt: NUM2, numero: true },
        { campo: 'sentido', titulo: 'SENTIDO', largura: 9.9 },
        ...ladosNomeados(locais).map((l, i): ColunaLayout => ({
          campo: 'extensao_lado',
          lado: l.lado,
          nomeLado: l.nome,
          titulo: l.nome.toUpperCase(),
          largura: [21.6, 24.8, 13, 13][i] ?? 13,
          numFmt: NUM2,
          numero: true
        })),
        { campo: 'total', titulo: 'TOTAL CERCA A CERCA', largura: 25.6, numFmt: NUM2, numero: true }
      ]
    case 'contagem':
      return [
        { campo: 'data', titulo: 'Data', largura: 13.9, numFmt: DATA },
        { campo: 'servico', titulo: 'DESCRIÇÃO', largura: 22.6 },
        { campo: 'br', titulo: 'BR', largura: 4.7, numFmt: '0' },
        { campo: 'sentido', titulo: 'SENTIDO', largura: 11.4 },
        { campo: 'km', titulo: 'KM', largura: 14.4, numFmt: '0.000', numero: true },
        { campo: 'qtd', titulo: 'QTD.', largura: 13, numFmt: '0.000', numero: true }
      ]
  }
}

/** A unidade que a aba soma no total (para os indicadores e a conferência): a área, a extensão ou a contagem. */
export const UNIDADE_DO_TOTAL: Record<FrenteLayout, 'ha' | 'km' | 'm' | 't' | 'un'> = {
  area_lado: 'ha',
  area_tres_lados: 'ha',
  extensao: 'km',
  dimensoes: 't',
  ponto: 'un',
  extensao_lados: 'm',
  contagem: 'un'
}

// ── Nome do sentido ────────────────────────────────────────────────────────────────────────────────────────

/** Sinônimos do lado quando o local não tem o nome (e a regra da Rota Verde: Sul/Leste = LD, Norte/Oeste = LE). */
const SINONIMOS: { termo: string; lado: Lado }[] = [
  { termo: 'canteiro central', lado: 'CC' },
  { termo: 'canteiro c', lado: 'CC' },
  { termo: 'c central', lado: 'CC' },
  { termo: 'canteiro', lado: 'CC' },
  { termo: 'c c', lado: 'CC' },
  { termo: 'cc', lado: 'CC' },
  { termo: 'central', lado: 'CC' },
  { termo: 'lado direito', lado: 'LD' },
  { termo: 'direito', lado: 'LD' },
  { termo: 'direita', lado: 'LD' },
  { termo: 'ld', lado: 'LD' },
  { termo: 'sul', lado: 'LD' },
  { termo: 'leste', lado: 'LD' },
  { termo: 'lado esquerdo', lado: 'LE' },
  { termo: 'esquerdo', lado: 'LE' },
  { termo: 'esquerda', lado: 'LE' },
  { termo: 'le', lado: 'LE' },
  { termo: 'norte', lado: 'LE' },
  { termo: 'oeste', lado: 'LE' }
]

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Texto do sentido normalizado para busca: sem acento, pontuação vira espaço. */
const limpo = (s: string): string =>
  ` ${semAcento(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `

/**
 * Os lados de um texto de sentido ("NORTE/SUL" → LE e LD; "LESTE/OESTE C.C" → LD, LE e CC). Os nomes do local
 * valem primeiro; depois os sinônimos. Devolve null quando nada foi reconhecido.
 */
export function ladosDoSentido(
  texto: string | null | undefined,
  rotulos?: LadoRotulos | null
): Lado[] | null {
  if (!texto || !texto.trim()) return null
  let s = limpo(texto)
  const achados = new Set<Lado>()
  const termos: { termo: string; lado: Lado }[] = []
  for (const lado of ['LD', 'CC', 'LE'] as Lado[]) {
    const n = rotulos?.[lado]
    if (n) termos.push({ termo: limpo(n).trim(), lado })
  }
  termos.push(...SINONIMOS)
  // os mais longos primeiro ("canteiro central" antes de "central")
  termos.sort((a, b) => b.termo.length - a.termo.length)
  for (const t of termos) {
    if (!t.termo) continue
    const alvo = ` ${t.termo} `
    if (s.includes(alvo)) {
      achados.add(t.lado)
      s = s.split(alvo).join(' ')
    }
  }
  if (achados.size === 0) return null
  return (['LD', 'CC', 'LE'] as Lado[]).filter((l) => achados.has(l))
}

/** O texto do sentido na planilha para um conjunto de lados ("SUL", "SUL/NORTE", "LESTE/OESTE/CANTEIRO C."). */
export function sentidoDosLados(
  lados: readonly Lado[],
  rotulos: LadoRotulos | null | undefined
): string {
  const nome = (l: Lado): string =>
    (
      rotulos?.[l] ??
      (l === 'LD' ? 'Lado direito' : l === 'LE' ? 'Lado esquerdo' : 'Canteiro central')
    ).toUpperCase()
  const ordem: Lado[] = ['LD', 'LE', 'CC']
  return ordem
    .filter((l) => lados.includes(l))
    .map(nome)
    .join('/')
}

// ── Conversões ─────────────────────────────────────────────────────────────────────────────────────────────

/** Numeração do local para converter km ↔ metros internos (a regra de `lib/format/posicao`). */
export interface NumeracaoLocal {
  unidade_espaco_padrao: 'km' | 'm' | 'estaca' | 'custom'
  unidade_custom_divisor_m?: number | null
  marcador_valor_inicial?: number | null
  geometry_sentido?: 'natural' | 'invertido' | null
  comprimento_m?: number | null
}

const divisor = (l: NumeracaoLocal): number =>
  l.unidade_espaco_padrao === 'km'
    ? 1000
    : l.unidade_espaco_padrao === 'estaca'
      ? 20
      : l.unidade_espaco_padrao === 'm'
        ? 1
        : Number(l.unidade_custom_divisor_m) || 1

/** Metros internos → o valor do marcador (km). */
export function kmDaPosicao(metros: number, l: NumeracaoLocal): number {
  const ini = Number(l.marcador_valor_inicial ?? 0)
  const d = metros / divisor(l)
  return Math.round((l.geometry_sentido === 'invertido' ? ini - d : ini + d) * 1e6) / 1e6
}

/** O valor do marcador (km) → metros internos (pode sair do local: quem chama confere). */
export function posicaoDoKm(km: number, l: NumeracaoLocal): number {
  const ini = Number(l.marcador_valor_inicial ?? 0)
  const d = l.geometry_sentido === 'invertido' ? ini - km : km - ini
  return Math.round(d * divisor(l) * 1000) / 1000
}

/** "257+300" (o formato de estaca da obra em km), guardado no lançamento para lembrar a ordem digitada. */
export function textoDoKm(km: number): string {
  const inteiro = Math.floor(km + 1e-9)
  const metros = Math.round((km - inteiro) * 1000 * 100) / 100
  const m = metros.toFixed(2).replace('.', ',')
  const [a, b] = m.split(',')
  return `${inteiro}+${a!.padStart(3, '0')},${b}`
}

/** O km de "257+300,00" (ou de "257,3"); null se não for número. */
export function kmDoTexto(texto: string | null | undefined): number | null {
  if (!texto) return null
  const t = texto.trim().replace(/^km\s*/i, '')
  const mais = /^(\d+)\s*\+\s*(\d+(?:[.,]\d+)?)$/.exec(t)
  if (mais) return Number(mais[1]) + Number(mais[2]!.replace(',', '.')) / 1000
  if (t === '') return null
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t)
  return Number.isFinite(n) ? n : null
}
