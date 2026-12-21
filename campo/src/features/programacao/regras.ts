/**
 * Programação semanal no app (migração 0083): lógica pura, testada em `regras.test.ts`. Qual é a semana atual e a
 * próxima pela data do aparelho, os textos do item (dias, km, executado), o filtro por frente e por executor, o resumo
 * da semana e, para o "Lançar aqui", os lançamentos do aparelho que caem no item (a mesma regra do executado no banco)
 * e o ponto onde a execução parou.
 */
import type { LadoChave } from '@/types/dtos'
import type { ItemProgramadoDto, SemanaProgramadaDto } from '@/types/programacao'
import { contar } from '@/lib/texto'

// ─── datas ────────────────────────────────────────────────────────────────────

const dataUTC = (dia: string): Date => new Date(`${dia}T00:00:00Z`)
const paraDia = (d: Date): string => d.toISOString().slice(0, 10)

/** Soma dias a uma data AAAA-MM-DD. */
export function somarDias(dia: string, n: number): string {
  const d = dataUTC(dia)
  d.setUTCDate(d.getUTCDate() + n)
  return paraDia(d)
}

/** 1 = segunda … 7 = domingo. */
export function diaDaSemana(dia: string): number {
  const d = dataUTC(dia).getUTCDay()
  return d === 0 ? 7 : d
}

/** A segunda-feira da semana do dia. */
export const segundaDaSemana = (dia: string): string => somarDias(dia, 1 - diaDaSemana(dia))

/** "01/12" */
export const diaMes = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

/** "01/12 a 07/12" */
export const periodoDaSemana = (s: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>): string =>
  `${diaMes(s.inicio)} a ${diaMes(s.fim)}`

export type QualSemana = 'atual' | 'proxima'

/**
 * A semana atual e a próxima pela data do aparelho (não pelo `atual` da resposta: a programação guardada pode ser de
 * antes da virada da semana, e a "próxima" de sexta passada é a atual de hoje).
 */
export function semanasDoAparelho(
  semanas: SemanaProgramadaDto[],
  hoje: string,
): Record<QualSemana, SemanaProgramadaDto | null> {
  const seg = segundaDaSemana(hoje)
  return {
    atual: semanas.find((s) => s.inicio === seg) ?? null,
    proxima: semanas.find((s) => s.inicio === somarDias(seg, 7)) ?? null,
  }
}

/** A semana que a tela abre: a atual quando tem itens; senão a próxima, se tiver; senão a atual. */
export function semanaPadrao(s: Record<QualSemana, SemanaProgramadaDto | null>): QualSemana {
  if (s.atual?.itens.length) return 'atual'
  if (s.proxima?.itens.length) return 'proxima'
  return 'atual'
}

/** A obra tem programação para mostrar (itens na semana atual ou na próxima)? */
export const temProgramacao = (s: Record<QualSemana, SemanaProgramadaDto | null>): boolean =>
  (s.atual?.itens.length ?? 0) + (s.proxima?.itens.length ?? 0) > 0

// ─── textos do item ───────────────────────────────────────────────────────────

const NOME_DO_DIA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

/**
 * Os dias do item: vazio (ou os 7) = "a semana toda"; sequências de 3 ou mais viram "seg a sex"; o resto vai separado
 * por vírgula ("ter, qui", "seg a qua, sex").
 */
export function diasTexto(dias: number[]): string {
  const d = [...new Set(dias.filter((x) => x >= 1 && x <= 7))].sort((a, b) => a - b)
  if (d.length === 0 || d.length === 7) return 'a semana toda'
  const partes: string[] = []
  let i = 0
  while (i < d.length) {
    let j = i
    while (j + 1 < d.length && d[j + 1] === d[j]! + 1) j++
    if (j - i >= 2) partes.push(`${NOME_DO_DIA[d[i]! - 1]} a ${NOME_DO_DIA[d[j]! - 1]}`)
    else for (let k = i; k <= j; k++) partes.push(NOME_DO_DIA[d[k]! - 1]!)
    i = j + 1
  }
  return partes.join(', ')
}

/** O item está programado para hoje? (semana atual e o dia de hoje entre os dias do item; vazio = todos) */
export function programadoHoje(
  item: Pick<ItemProgramadoDto, 'dias'>,
  semana: Pick<SemanaProgramadaDto, 'inicio'>,
  hoje: string,
): boolean {
  if (semana.inicio !== segundaDaSemana(hoje)) return false
  return item.dias.length === 0 || item.dias.includes(diaDaSemana(hoje))
}

const NOME_COMPLETO_DO_DIA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo']

/** O último dia da semana em que o item está programado (1 = segunda … 7 = domingo; sem dias, a semana toda). */
function ultimoDiaProgramado(item: Pick<ItemProgramadoDto, 'dias'>): number {
  const dias = item.dias.filter((x) => x >= 1 && x <= 7)
  return dias.length ? Math.max(...dias) : 7
}

/** A data do último dia programado do trecho ("2026-12-11"): até quando ele está programado. */
export const ultimoDiaDoTrecho = (
  item: Pick<ItemProgramadoDto, 'dias'>,
  semana: Pick<SemanaProgramadaDto, 'inicio'>,
): string => somarDias(semana.inicio, ultimoDiaProgramado(item) - 1)

export interface PrazoDoTrecho {
  /** "até sexta" */
  texto: string
  tom: 'normal' | 'hoje' | 'passou'
}

/**
 * Até quando o trecho está programado: o último dia do item na semana ("até sexta"; sem dias, a semana toda, "até
 * domingo"). No dia, "até hoje"; depois dele, "era até sexta"; na semana que ainda não começou, vai com a data.
 */
export function prazoDoTrecho(
  item: Pick<ItemProgramadoDto, 'dias'>,
  semana: Pick<SemanaProgramadaDto, 'inicio'>,
  hoje: string,
): PrazoDoTrecho {
  const ultimo = ultimoDiaProgramado(item)
  const dia = somarDias(semana.inicio, ultimo - 1)
  const nome = NOME_COMPLETO_DO_DIA[ultimo - 1]!
  if (dia === hoje) return { texto: 'até hoje', tom: 'hoje' }
  if (dia < hoje) return { texto: `era até ${nome}`, tom: 'passou' }
  if (semana.inicio > segundaDaSemana(hoje))
    return { texto: `até ${nome}, ${diaMes(dia)}`, tom: 'normal' }
  return { texto: `até ${nome}`, tom: 'normal' }
}

/** Número no padrão brasileiro, sem zeros à direita. */
const numero = (v: number, casas = 3): string =>
  v.toLocaleString('pt-BR', { maximumFractionDigits: casas, useGrouping: false })

/** Um valor na numeração do local: "km 393,6", "est. 120+10", "1200 m". */
function marcador(v: number, unidade: string | null): string {
  switch (unidade) {
    case 'km':
      return `km ${numero(v)}`
    case 'estaca': {
      const inteiro = Math.floor(v + 1e-9)
      const resto = Math.round((v - inteiro) * 20 * 100) / 100
      return `est. ${inteiro}${resto > 0 ? `+${numero(resto, 2)}` : ''}`
    }
    case 'm':
      return `${numero(v, 2)} m`
    default:
      return numero(v)
  }
}

/** "km 393,6 → 385" (o sentido do trabalho), "km 60" (um ponto) ou null (área, sem posição). */
export function kmTexto(item: Pick<ItemProgramadoDto, 'km_inicial' | 'km_final' | 'trecho_unidade'>): string | null {
  if (item.km_inicial == null) return null
  const ini = marcador(item.km_inicial, item.trecho_unidade)
  if (item.km_final == null || item.km_final === item.km_inicial) return ini
  const fim = marcador(item.km_final, item.trecho_unidade)
  // o prefixo da unidade não se repete no fim ("km 393,6 → 385")
  return `${ini} → ${item.trecho_unidade === 'km' ? numero(item.km_final) : fim}`
}

/** "BR-060 · km 393,6 → 385 · Sul / Norte" */
export const ondeFica = (item: ItemProgramadoDto): string =>
  [item.trecho_nome, kmTexto(item), item.lados_texto].filter(Boolean).join(' · ')

/** Quem executa: o apelido do equipamento, o nome da equipe ou "A frente toda". */
export const nomeDoExecutor = (item: ItemProgramadoDto): string =>
  item.equipamento_apelido ?? item.equipe_nome ?? 'A frente toda'

/** Extensão legível: "850 m" abaixo de 1 km; "8,6 km" acima. */
export function extensaoTexto(m: number): string {
  return Math.abs(m) < 1000 ? `${numero(Math.round(m), 0)} m` : `${numero(m / 1000, 1)} km`
}

/** "x de y km" no mesmo múltiplo (os dois em m ou os dois em km, pelo programado). */
function deTexto(executada: number, programada: number): string {
  if (programada < 1000) return `${numero(Math.round(executada), 0)} de ${numero(Math.round(programada), 0)} m`
  return `${numero(executada / 1000, 1)} de ${numero(programada / 1000, 1)} km`
}

export interface ExecutadoNaTela {
  /** 0 a 100 (a barra); null na contagem */
  percentual: number | null
  /** "42% · 3,6 de 8,6 km" ou "2 lançamentos" */
  texto: string
}

/** O executado do item como a tela mostra: % e "x de y km" na extensão; "n lançamentos" na contagem. */
export function executadoNaTela(item: Pick<ItemProgramadoDto, 'executado'>): ExecutadoNaTela {
  const e = item.executado
  if (e.medida === 'extensao' && e.extensao_programada_m) {
    const exec = e.extensao_executada_m ?? 0
    const pct = Math.max(0, Math.min(100, e.percentual ?? (100 * exec) / e.extensao_programada_m))
    return {
      percentual: pct,
      texto: `${numero(Math.round(pct), 0)}% · ${deTexto(exec, e.extensao_programada_m)}`,
    }
  }
  return {
    percentual: null,
    texto: e.lancamentos ? contar(e.lancamentos, 'lançamento', 'lançamentos') : 'Nenhum lançamento',
  }
}

// ─── resumo, filtro e grupos ──────────────────────────────────────────────────

export interface ResumoDaSemana {
  trechos: number
  /** soma dos itens medidos por extensão */
  programadaM: number
  executadaM: number
  /** executado ÷ programado (extensão), 0 a 100; null sem item de extensão */
  percentual: number | null
  /** lançamentos dos itens de contagem */
  lancamentos: number
}

export function resumoDaSemana(itens: ItemProgramadoDto[]): ResumoDaSemana {
  let programadaM = 0
  let executadaM = 0
  let lancamentos = 0
  for (const i of itens) {
    if (i.executado.medida === 'extensao' && i.executado.extensao_programada_m) {
      programadaM += i.executado.extensao_programada_m
      executadaM += Math.min(i.executado.extensao_executada_m ?? 0, i.executado.extensao_programada_m)
    } else lancamentos += i.executado.lancamentos
  }
  return {
    trechos: itens.length,
    programadaM,
    executadaM,
    percentual: programadaM > 0 ? Math.min(100, (100 * executadaM) / programadaM) : null,
    lancamentos,
  }
}

/** "3 trechos · 42% executado" (ou "· 2 lançamentos" quando a semana só tem itens de contagem). */
export function resumoTexto(r: ResumoDaSemana): string {
  return [
    contar(r.trechos, 'trecho', 'trechos'),
    r.percentual != null
      ? `${numero(Math.round(r.percentual), 0)}% executado`
      : r.lancamentos
        ? contar(r.lancamentos, 'lançamento', 'lançamentos')
        : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** O executor do item como chave do filtro ("eqp:<id>" equipamento, "eq:<id>" equipe); null = a frente toda. */
export function chaveDoExecutor(item: Pick<ItemProgramadoDto, 'executor' | 'equipamento_id' | 'equipe_id'>): string | null {
  if (item.equipamento_id) return `eqp:${item.equipamento_id}`
  if (item.equipe_id) return `eq:${item.equipe_id}`
  return null
}

export interface FiltroDaProgramacao {
  /** a frente (id); null = todas */
  frente: string | null
  /** o executor (`chaveDoExecutor`); null = todos */
  executor: string | null
}

export const SEM_FILTRO: FiltroDaProgramacao = { frente: null, executor: null }

export interface OpcaoDeExecutor {
  chave: string
  nome: string
  tipo: 'equipamento' | 'equipe'
  /** as frentes em que ele aparece */
  frentes: string[]
}

/** Os executores das semanas guardadas (as duas: o escolhido continua valendo ao trocar de semana), pelo nome. */
export function executoresDasSemanas(semanas: (SemanaProgramadaDto | null)[]): OpcaoDeExecutor[] {
  const por = new Map<string, OpcaoDeExecutor>()
  for (const s of semanas)
    for (const i of s?.itens ?? []) {
      const chave = chaveDoExecutor(i)
      if (!chave) continue
      const o = por.get(chave) ?? {
        chave,
        nome: nomeDoExecutor(i),
        tipo: i.equipamento_id ? ('equipamento' as const) : ('equipe' as const),
        frentes: [],
      }
      if (!o.frentes.includes(i.frente_nome)) o.frentes.push(i.frente_nome)
      por.set(chave, o)
    }
  return [...por.values()].sort((a, b) =>
    a.tipo !== b.tipo
      ? a.tipo === 'equipamento'
        ? -1
        : 1
      : a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }),
  )
}

/** As frentes das semanas guardadas, na ordem em que aparecem (a do servidor). */
export function frentesDasSemanas(semanas: (SemanaProgramadaDto | null)[]): { id: string; nome: string }[] {
  const por = new Map<string, string>()
  for (const s of semanas) for (const i of s?.itens ?? []) if (!por.has(i.frente_id)) por.set(i.frente_id, i.frente_nome)
  return [...por.entries()].map(([id, nome]) => ({ id, nome }))
}

/**
 * Os itens que passam no filtro. Com um executor escolhido: os dele e, nas frentes em que ele trabalha na semana, os
 * itens sem executor (que valem para a frente toda).
 */
export function filtrarItens(itens: ItemProgramadoDto[], f: FiltroDaProgramacao): ItemProgramadoDto[] {
  const daFrente = f.frente ? itens.filter((i) => i.frente_id === f.frente) : itens
  if (!f.executor) return daFrente
  const frentesDele = new Set(daFrente.filter((i) => chaveDoExecutor(i) === f.executor).map((i) => i.frente_id))
  return daFrente.filter(
    (i) => chaveDoExecutor(i) === f.executor || (chaveDoExecutor(i) == null && frentesDele.has(i.frente_id)),
  )
}

/** Os itens por frente, na ordem do servidor (a frente, a ordem do item). */
export function agruparPorFrente(
  itens: ItemProgramadoDto[],
): { frenteId: string; frenteNome: string; itens: ItemProgramadoDto[] }[] {
  const grupos: { frenteId: string; frenteNome: string; itens: ItemProgramadoDto[] }[] = []
  for (const i of itens) {
    const g = grupos.find((x) => x.frenteId === i.frente_id)
    if (g) g.itens.push(i)
    else grupos.push({ frenteId: i.frente_id, frenteNome: i.frente_nome, itens: [i] })
  }
  return grupos
}

// ─── lançamentos do aparelho e o ponto de partida ──────────────────────────────

/** O que o app sabe de um lançamento de produção (da fila `out_producao` ou da sessão em construção). */
export interface LancamentoDoAparelho {
  id: string
  dt: string
  frenteId?: string | null
  equipamentoId?: string | null
  equipeId: string | null
  localId: string | null
  lado?: LadoChave | null
  posicaoInicioM: number | null
  posicaoFimM: number | null
  syncStatus?: string
  /** o trecho programado a que o lançamento foi ligado na tela da tarefa */
  programacaoItemId?: string | null
}

/** A faixa do item em metros internos: [menor, maior]; null em área (sem posição). */
function faixaDoItem(item: Pick<ItemProgramadoDto, 'posicao_inicio_m' | 'posicao_fim_m'>): [number, number] | null {
  if (item.posicao_inicio_m == null) return null
  const fim = item.posicao_fim_m ?? item.posicao_inicio_m
  return [Math.min(item.posicao_inicio_m, fim), Math.max(item.posicao_inicio_m, fim)]
}

/**
 * O lançamento cai no item? A mesma regra do executado no banco (`vw_programacao_item_execucao`): a semana, a frente,
 * o executor do item (o equipamento; sem ele, a equipe — ou, no item de um grupo, uma equipe dele: o lançamento
 * ligado ao item vale por qualquer equipe), o local, um lado do item (lançamento sem lado vale para todos) e a faixa
 * dentro da do item (na extensão, encostar na ponta não conta; no ponto, tocar basta).
 */
export function lancamentoNoItem(
  item: ItemProgramadoDto,
  semana: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>,
  l: LancamentoDoAparelho,
): boolean {
  if (l.dt < semana.inicio || l.dt > semana.fim) return false
  if ((l.frenteId ?? null) !== item.frente_id || l.localId !== item.trecho_id) return false
  const ligado = !!l.programacaoItemId && l.programacaoItemId === item.id
  if (!ligado && item.equipamento_id && l.equipamentoId !== item.equipamento_id) return false
  if (!ligado && !item.equipamento_id && item.equipe_id && l.equipeId !== item.equipe_id)
    return false
  if (l.lado && item.lados.length > 0 && !item.lados.some((x) => x.lado === l.lado)) return false
  const faixa = faixaDoItem(item)
  if (!faixa) return true
  if (l.posicaoInicioM == null) return false
  const a = l.posicaoInicioM
  const b = l.posicaoFimM ?? l.posicaoInicioM
  const [lo, hi] = faixa
  if (item.executado.medida === 'extensao') return Math.min(a, b) < hi && Math.max(a, b) > lo
  return Math.min(a, b) <= hi && Math.max(a, b) >= lo
}

/** Lançamentos do aparelho no item que ainda não chegaram ao servidor (o executado da tela ainda não os conta). */
export const aguardandoEnvioNoItem = (
  item: ItemProgramadoDto,
  semana: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>,
  lancamentos: LancamentoDoAparelho[],
): number =>
  lancamentos.filter((l) => l.syncStatus !== 'SYNCED' && lancamentoNoItem(item, semana, l)).length

/** Soma da união das faixas [a, b] (o mesmo trecho lançado duas vezes conta uma). */
function uniao(faixas: [number, number][]): number {
  const ord = faixas.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0] || x[1] - y[1])
  let total = 0
  let ate = -Infinity
  for (const [a, b] of ord) {
    if (b <= ate) continue
    total += b - Math.max(a, ate)
    ate = b
  }
  return total
}

/**
 * Onde o próximo lançamento do item começa, em metros internos do local, no lado `lado`: onde a execução parou, no
 * sentido do item (início → fim), sem sair dele. Fica com o que foi mais longe entre:
 *  - os lançamentos deste aparelho na semana que caem no item, nesse lado (ou sem lado): a ponta mais avançada;
 *  - o executado do servidor que o aparelho não conhece (o dos outros aparelhos: o total menos o que este aparelho já
 *    enviou), a partir do início do item e pelos lados na ordem do item (o primeiro lado inteiro, depois o seguinte):
 *    o servidor dá só o total da semana, não onde cada lado parou, e o trator faz um lado de cada vez.
 * Item num ponto: o ponto. Item concluído nesse lado: o início (uma nova passada). Área: null.
 */
export function pontoDePartida(
  item: ItemProgramadoDto,
  semana: Pick<SemanaProgramadaDto, 'inicio' | 'fim'>,
  lancamentos: LancamentoDoAparelho[],
  lado: LadoChave | null,
): number | null {
  const ini = item.posicao_inicio_m
  if (ini == null) return null
  const fim = item.posicao_fim_m
  if (fim == null || Math.abs(fim - ini) < 0.001) return ini
  const sentido = fim > ini ? 1 : -1
  const extensao = Math.abs(fim - ini)
  const lo = Math.min(ini, fim)
  const hi = Math.max(ini, fim)
  const ordem: (LadoChave | null)[] = item.lados.length ? item.lados.map((x) => x.lado) : [null]
  const noItem = lancamentos.filter((l) => l.posicaoInicioM != null && lancamentoNoItem(item, semana, l))
  const doLado = (l: LancamentoDoAparelho, k: LadoChave | null) => k == null || l.lado == null || l.lado === k
  const recorte = (l: LancamentoDoAparelho): [number, number] => {
    const a = l.posicaoInicioM!
    const b = l.posicaoFimM ?? a
    return [Math.max(lo, Math.min(a, b)), Math.min(hi, Math.max(a, b))]
  }
  // o que este aparelho lançou e o servidor já conta no executado
  const conhecido = ordem.reduce(
    (s, k) => s + uniao(noItem.filter((l) => l.syncStatus === 'SYNCED' && doLado(l, k)).map(recorte)),
    0,
  )
  const e = item.executado
  const resto =
    e.medida === 'extensao' && e.extensao_executada_m != null ? Math.max(0, e.extensao_executada_m - conhecido) : 0
  const posicaoDoLado = Math.max(0, ordem.indexOf(lado))
  let avancado = Math.min(extensao, Math.max(0, resto - posicaoDoLado * extensao))
  for (const l of noItem) {
    if (!doLado(l, lado)) continue
    const [a, b] = recorte(l)
    avancado = Math.max(avancado, sentido > 0 ? b - ini : ini - a)
  }
  if (avancado >= extensao - 1) return ini
  return Math.round((ini + sentido * avancado) * 1000) / 1000
}
