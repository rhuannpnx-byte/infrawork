/**
 * A ordem de serviço de cada equipe (Fila das equipes › Exportar): as tarefas na ordem da fila, a mesma do app, em
 * texto pronto para o papel e para a planilha. O prazo vai em dia e hora, não "vence hoje" (o papel é lido depois);
 * o que já venceu na hora da emissão vem marcado. Do trecho programado vão os dias e a quantidade prevista e feita.
 * Regras puras: o PDF (`ordem-servico-pdf.ts`) e a planilha (`ordem-servico-xlsx.ts`) só desenham.
 */
import type { MarcaDoDocumento } from '@/lib/marca/empresa-documento'
import { dataNoNome, rotuloSemana } from '../programacao/semana'
import {
  oQueDaTarefa,
  partesDoOnde,
  tituloDaTarefa,
  type TarefaDaFila,
  type TipoTarefa,
  type TrechoDaFila
} from './ordem'

export interface LinhaOrdem {
  /** 1, 2, 3… na ordem da fila */
  posicao: number
  tipo: TipoTarefa
  /** "TRO 2532 · item 5" ou "Programação" */
  tarefa: string
  /** o que fazer: o serviço (ou o elemento e a ação do pedido) */
  servico: string
  /** o detalhe do pedido ou a observação do trecho programado */
  detalhe: string | null
  local: string | null
  km: string | null
  lado: string | null
  /** "BR-060 · km 249,7 · Sul" */
  onde: string
  /** "ter 16/12 17:00" (demanda; sem hora quando vale o dia todo) ou "até sex 18/12" (trecho) */
  prazoTexto: string | null
  /** o prazo com o dia e a hora de Brasília, para a célula de data da planilha */
  prazoPlanilha: Date | null
  vencida: boolean
  /** trecho: os dias programados ("seg a sex") */
  dias: string | null
  /** trecho: "3,4 ha previstos, 1,5 feitos (44%)" */
  quantidade: string | null
  previsto: number | null
  executado: number | null
  unidade: string | null
  /** trecho: 0 a 100 */
  avanco: number | null
}

export interface OrdemDaEquipe {
  equipeId: string
  equipe: string
  tipoEquipe: string | null
  encarregado: string | null
  linhas: LinhaOrdem[]
  demandas: number
  trechos: number
  vencidas: number
}

export interface CabecalhoOrdens {
  obra: { codigo: string | null; nome: string }
  /** a segunda-feira da semana da programação (null = sem programação na semana) */
  semanaInicio: string | null
  /** quando foi emitida (ms) */
  emitidaEm: number
  /** a identidade da empresa dona da obra (logo, nome e cor); sem ela, o padrão do sistema */
  marca?: MarcaDoDocumento | null
}

export interface EquipeDaOrdem {
  id: string
  nome: string
  tipo: string | null
  encarregado: string | null
}

const FUSO = 'America/Sao_Paulo'
const PARTES = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
/** 1 = segunda … 7 = domingo (como a programação grava) */
const DIA_ISO = ['', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

interface Momento {
  a: number
  m: number
  d: number
  h: number
  mi: number
}

/** O dia e a hora de Brasília de um momento. */
function momento(ms: number): Momento {
  const p: Record<string, string> = {}
  for (const x of PARTES.formatToParts(new Date(ms))) p[x.type] = x.value
  return { a: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour! % 24, mi: +p.minute! }
}

const dois = (n: number): string => String(n).padStart(2, '0')
const diaDaSemana = (x: Momento): string =>
  SEMANA[new Date(Date.UTC(x.a, x.m - 1, x.d)).getUTCDay()]!
const diaMes = (x: Momento): string => `${dois(x.d)}/${dois(x.m)}`
const hora = (x: Momento): string => `${dois(x.h)}:${dois(x.mi)}`

/** "seg 14/12/2026 15:20" */
export function emitidaTexto(ms: number): string {
  const x = momento(ms)
  return `${diaDaSemana(x)} ${diaMes(x)}/${x.a} ${hora(x)}`
}

/** Os dias programados: "a semana toda", "qua", "seg a sex" ou "seg, qua e sex". */
export function diasTexto(dias: readonly number[]): string {
  const v = [...new Set(dias.filter((x) => x >= 1 && x <= 7))].sort((a, b) => a - b)
  if (!v.length || v.length === 7) return 'a semana toda'
  const nome = (x: number): string => DIA_ISO[x]!
  if (v.length === 1) return nome(v[0]!)
  const seguidos = v.every((x, i) => i === 0 || x === v[i - 1]! + 1)
  if (seguidos && v.length >= 3) return `${nome(v[0]!)} a ${nome(v[v.length - 1]!)}`
  return `${v.slice(0, -1).map(nome).join(', ')} e ${nome(v[v.length - 1]!)}`
}

const fmtQtd = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const numero = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** "3,4 ha previstos, 1,5 feitos (44%)"; sem prevista, o avanço; sem nada, null. */
export function quantidadeDoTrecho(i: TrechoDaFila): string | null {
  const un = i.servico_unidade ? ` ${i.servico_unidade}` : ''
  const prev = numero(i.quantidade_prevista)
  const exec = numero(i.quantidade_executada) ?? 0
  const av = Math.round(numero(i.avanco_percentual) ?? 0)
  if (prev != null && prev > 0)
    return `${fmtQtd(prev)}${un} previstos${exec > 0 ? `, ${fmtQtd(exec)} feitos (${av}%)` : ''}`
  return av > 0 ? `${av}% feito` : null
}

/** A linha da ordem de serviço de uma tarefa da fila. */
export function linhaDaOrdem(t: TarefaDaFila, posicao: number, emitidaEm: number): LinhaOrdem {
  const onde = partesDoOnde(t)
  const temPrazo = Number.isFinite(t.prazo)
  const x = temPrazo ? momento(t.prazo) : null
  const prazoTexto = x
    ? t.tipo === 'programacao'
      ? `até ${diaDaSemana(x)} ${diaMes(x)}`
      : `${diaDaSemana(x)} ${diaMes(x)}${hora(x) === '23:59' ? '' : ` ${hora(x)}`}`
    : null
  const trecho = t.tipo === 'programacao' ? t.trecho : null
  // o pedido do fiscal (elemento e ação) vai no detalhe quando o serviço ocupa o "o que fazer"
  const pedido =
    t.tipo === 'demanda' && t.demanda.servico_nome
      ? [t.demanda.elemento, t.demanda.acao].filter(Boolean).join(' – ')
      : ''
  const texto = (trecho ? trecho.obs : t.tipo === 'demanda' ? t.demanda.detalhe : null)?.trim()
  return {
    posicao,
    tipo: t.tipo,
    tarefa: tituloDaTarefa(t),
    servico: oQueDaTarefa(t),
    detalhe: [pedido, texto].filter(Boolean).join('. ') || null,
    local: onde.local,
    km: onde.km,
    lado: onde.lado,
    onde: [onde.local, onde.km, onde.lado].filter(Boolean).join(' · '),
    prazoTexto,
    prazoPlanilha: x ? new Date(Date.UTC(x.a, x.m - 1, x.d, x.h, x.mi)) : null,
    vencida: temPrazo && t.prazo < emitidaEm,
    dias: trecho ? diasTexto(trecho.dias) : null,
    quantidade: trecho ? quantidadeDoTrecho(trecho) : null,
    previsto: trecho ? numero(trecho.quantidade_prevista) : null,
    executado: trecho ? numero(trecho.quantidade_executada) : null,
    unidade: trecho?.servico_unidade ?? null,
    avanco: trecho ? Math.round(numero(trecho.avanco_percentual) ?? 0) : null
  }
}

/** As ordens das equipes, na ordem recebida; equipe sem tarefa não sai. */
export function ordensDasEquipes(
  equipes: readonly EquipeDaOrdem[],
  filas: ReadonlyMap<string, readonly TarefaDaFila[]>,
  emitidaEm: number
): OrdemDaEquipe[] {
  return equipes.flatMap((e) => {
    const fila = filas.get(e.id) ?? []
    if (!fila.length) return []
    const linhas = fila.map((t, i) => linhaDaOrdem(t, i + 1, emitidaEm))
    return [
      {
        equipeId: e.id,
        equipe: e.nome,
        tipoEquipe: e.tipo,
        encarregado: e.encarregado,
        linhas,
        demandas: linhas.filter((l) => l.tipo === 'demanda').length,
        trechos: linhas.filter((l) => l.tipo === 'programacao').length,
        vencidas: linhas.filter((l) => l.vencida).length
      }
    ]
  })
}

/** "8 tarefas · 5 itens de demanda · 3 trechos programados · 2 vencidas" */
export function resumoDaOrdem(
  o: Pick<OrdemDaEquipe, 'linhas' | 'demandas' | 'trechos' | 'vencidas'>
): string {
  const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`
  return [
    plural(o.linhas.length, 'tarefa', 'tarefas'),
    o.demandas ? plural(o.demandas, 'item de demanda', 'itens de demanda') : null,
    o.trechos ? plural(o.trechos, 'trecho programado', 'trechos programados') : null,
    o.vencidas ? plural(o.vencidas, 'vencida', 'vencidas') : null
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "6.509 — Conserva Rota Verde" */
export const obraTexto = (cab: Pick<CabecalhoOrdens, 'obra'>): string =>
  [cab.obra.codigo, cab.obra.nome].filter(Boolean).join(' — ')

/** "Semana de 14/12 a 20/12/2026" ou null. */
export const semanaTexto = (cab: Pick<CabecalhoOrdens, 'semanaInicio'>): string | null =>
  cab.semanaInicio ? `Semana de ${rotuloSemana(cab.semanaInicio)}` : null

/** O nome do arquivo, sem a extensão: a equipe quando é uma só, senão a obra; e a data da emissão. */
export function nomeDoArquivo(ordens: readonly OrdemDaEquipe[], cab: CabecalhoOrdens): string {
  const x = momento(cab.emitidaEm)
  const data = dataNoNome(`${x.a}-${dois(x.m)}-${dois(x.d)}`)
  const quem = ordens.length === 1 ? ordens[0]!.equipe : (cab.obra.codigo ?? cab.obra.nome)
  const base = ordens.length === 1 ? 'Ordem de serviço' : 'Ordens de serviço'
  return `${base} ${quem} ${data}`
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}
