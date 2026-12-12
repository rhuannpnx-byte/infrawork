/**
 * As regras da tela da programação que não dependem de React: o formulário do item (campos, conferência e o que vai
 * para `programacao_salvar`), o item de demanda que preenche o formulário, as sugestões que viram itens, as demandas
 * pendentes da semana e a reordenação dentro da frente.
 *
 * O executor segue a frente: na frente por equipamento vai o equipamento (a equipe vem dele, pelo banco); na frente
 * por equipe vai a equipe; vazio = a frente toda. Na obra com organograma (equipe com tipo), o item pede a equipe: o
 * tipo (frente) sai dela e o equipamento, opcional, é um dos da equipe; vazio = a equipe toda. O km é digitado na numeração do local, na ordem do trabalho (km
 * 393,6 → 385 é o sentido decrescente); o banco converte para a posição.
 *
 * O serviço do item é um dos do pacote do tipo (frente sem pacote: qualquer serviço lançável da obra); no organograma
 * ele é obrigatório. A quantidade prevista é calculada pelo banco (extensão × lados, ou a área cadastrada em Locais e
 * serviços) ou digitada pelo planejador; vazia, vale a calculada.
 */
import { parseNumero } from '@/lib/format'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { rotuloLado } from '@/lib/rotulos'
import { kmDaPosicao, posicaoDoKm, type NumeracaoLocal } from '@/lib/xlsx/conserva/layouts'
import { LADOS, type FrenteExecutor, type Lado, type LadoRotulos } from '@/types/conserva'
import type { DemandaItemVista } from '@/types/demandas'
import {
  AREA_PADRAO,
  INTERDICOES_SUGERIDAS,
  type DiaSemana,
  type ProgramacaoItemEntrada,
  type ProgramacaoItemExecucao,
  type ProgramacaoSugestao,
  type ProgramacaoSugestoes
} from '@/types/programacao'

// ── Cadastro que a tela usa ──────────────────────────────────────────────────────────────────────────────────

export interface FrenteCad {
  id: string
  nome: string
  executor: FrenteExecutor
  ativa: boolean
  /** o pacote de serviços do tipo, na ordem (vazio = qualquer serviço da obra) */
  servicos?: readonly { item_orcamentario_id: string; rotulo: string | null }[]
}
/** Um serviço lançável da obra. */
export interface ServicoCad {
  id: string
  descricao: string
  unidade: string | null
}
export interface EquipamentoCad {
  id: string
  apelido: string
  equipe_id: string | null
  ativo: boolean
}
export interface EquipeCad {
  id: string
  nome: string
  ativo?: boolean
  /** o tipo da equipe (organograma) */
  frente_id?: string | null
}
export interface LocalCad extends NumeracaoLocal {
  id: string
  nome: string
  tipo: 'eixo' | 'area'
  lado_rotulos: LadoRotulos | null
}
export interface Cadastro {
  frentes: readonly FrenteCad[]
  equipamentos: readonly EquipamentoCad[]
  equipes: readonly EquipeCad[]
  locais: readonly LocalCad[]
  /** os serviços lançáveis da obra */
  servicos?: readonly ServicoCad[]
}

export interface ServicoOpcao {
  id: string
  /** "Roçada manual (ha)" */
  rotulo: string
  unidade: string | null
}

/** Os serviços que o item pode ter: os do pacote da frente (tipo); frente sem pacote, os da obra. */
export function servicosDaFrente(
  frenteId: string | null | undefined,
  cad: Pick<Cadastro, 'frentes' | 'servicos'>
): ServicoOpcao[] {
  const todos = cad.servicos ?? []
  const op = (x: ServicoCad, r?: string | null): ServicoOpcao => ({
    id: x.id,
    rotulo: `${r || x.descricao}${x.unidade ? ` (${x.unidade})` : ''}`,
    unidade: x.unidade
  })
  const pacote = frenteId ? cad.frentes.find((f) => f.id === frenteId)?.servicos : undefined
  if (pacote?.length)
    return pacote.flatMap((p) => {
      const x = todos.find((y) => y.id === p.item_orcamentario_id)
      return x ? [op(x, p.rotulo)] : []
    })
  return frenteId ? todos.map((x) => op(x)) : []
}

/** O serviço do formulário depois de trocar a frente: fica se for do pacote; pacote de um serviço só já o escolhe. */
export function servicoNaFrente(
  servicoId: string,
  frenteId: string,
  cad: Pick<Cadastro, 'frentes' | 'servicos'>
): string {
  const ops = servicosDaFrente(frenteId, cad)
  if (ops.some((o) => o.id === servicoId)) return servicoId
  const pacote = cad.frentes.find((f) => f.id === frenteId)?.servicos ?? []
  return pacote.length === 1 && ops.length === 1 ? ops[0]!.id : ''
}

/** A obra tem organograma: alguma equipe tem tipo (o item pede a equipe, não a frente). */
export const temOrganograma = (cad: Pick<Cadastro, 'equipes'>): boolean =>
  cad.equipes.some((e) => !!e.frente_id)

/** "Roçada manual 02" ou "Equipe 3 · Roçada manual" (o tipo só quando o nome não diz). */
export function rotuloEquipe(e: EquipeCad, cad: Pick<Cadastro, 'frentes'>): string {
  const tipo = e.frente_id ? cad.frentes.find((f) => f.id === e.frente_id)?.nome : null
  const jaDiz =
    tipo && e.nome.toLocaleLowerCase('pt-BR').startsWith(tipo.toLocaleLowerCase('pt-BR'))
  return tipo && !jaDiz ? `${e.nome} · ${tipo}` : e.nome
}

/** Escolher a equipe no organograma: o tipo vem dela; o equipamento só fica se for da equipe. */
export function formComEquipe(f: ItemForm, equipeId: string, cad: Cadastro): ItemForm {
  const eq = cad.equipes.find((x) => x.id === equipeId)
  const frenteId = eq?.frente_id ?? (eq ? f.frente_id : '')
  const frente = cad.frentes.find((x) => x.id === frenteId)
  const equipamentoFica =
    frente?.executor === 'equipamento' &&
    cad.equipamentos.some((x) => x.id === f.executor_id && x.equipe_id === equipeId)
  return {
    ...f,
    equipe_id: equipeId,
    frente_id: frenteId,
    executor_id:
      frente?.executor === 'equipamento' ? (equipamentoFica ? f.executor_id : '') : equipeId,
    servico_id: servicoNaFrente(f.servico_id, frenteId, cad)
  }
}

/** Os lados do local, na ordem LD, CC, LE. */
export const ladosDoLocal = (l: Pick<LocalCad, 'lado_rotulos'> | null | undefined): Lado[] =>
  l?.lado_rotulos ? LADOS.filter((x) => !!l.lado_rotulos?.[x]) : []

/** "km 164 a 394" (a faixa do local na numeração dele). */
export function faixaDoLocal(l: LocalCad): string {
  const a = kmDaPosicao(0, l)
  const b = kmDaPosicao(Number(l.comprimento_m ?? 0), l)
  const f = (v: number): string => v.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
  return `km ${f(Math.min(a, b))} a ${f(Math.max(a, b))}`
}

// ── Formulário do item ───────────────────────────────────────────────────────────────────────────────────────

export interface ItemForm {
  /** sem id = item novo */
  id?: string
  frente_id: string
  /** o equipamento (frente por equipamento) ou a equipe (frente por equipe); '' = a frente toda */
  executor_id: string
  /** a equipe do item no organograma ('' fora dele) */
  equipe_id: string
  trecho_id: string
  lados: Lado[]
  /** na numeração do local, como digitado ("393,6") */
  km_ini: string
  km_fim: string
  dias: DiaSemana[]
  area: string
  interdicao: string
  obs: string
  demanda_item_id: string
  /** o serviço do item ('' = sem serviço) */
  servico_id: string
  /** a quantidade prevista digitada ("3,4"); só vale com `qtd_manual` */
  qtd_prevista: string
  /** digitada pelo planejador; falso = a que o banco calcula */
  qtd_manual: boolean
}

export const formVazio = (base?: Partial<ItemForm>): ItemForm => ({
  frente_id: '',
  executor_id: '',
  equipe_id: '',
  trecho_id: '',
  lados: [],
  km_ini: '',
  km_fim: '',
  dias: [],
  area: AREA_PADRAO,
  interdicao: '',
  obs: '',
  demanda_item_id: '',
  servico_id: '',
  qtd_prevista: '',
  qtd_manual: false,
  ...base
})

/** O item gravado no formulário (km na numeração do local, com 3 casas). */
export function formDoItem(
  i: Pick<
    ProgramacaoItemExecucao,
    | 'id'
    | 'frente_id'
    | 'frente_executor'
    | 'equipamento_id'
    | 'equipe_id'
    | 'trecho_id'
    | 'lados'
    | 'km_inicial'
    | 'km_final'
    | 'dias'
    | 'area'
    | 'interdicao'
    | 'obs'
    | 'demanda_item_id'
    | 'item_orcamentario_id'
    | 'quantidade_prevista'
    | 'quantidade_manual'
  >
): ItemForm {
  return {
    id: i.id,
    frente_id: i.frente_id,
    executor_id: (i.frente_executor === 'equipamento' ? i.equipamento_id : i.equipe_id) ?? '',
    equipe_id: i.equipe_id ?? '',
    trecho_id: i.trecho_id,
    lados: [...i.lados],
    km_ini: numeroParaCampo(i.km_inicial, 3),
    km_fim: numeroParaCampo(i.km_final, 3),
    dias: [...i.dias],
    area: i.area ?? AREA_PADRAO,
    interdicao: i.interdicao ?? '',
    obs: i.obs ?? '',
    demanda_item_id: i.demanda_item_id ?? '',
    servico_id: i.item_orcamentario_id ?? '',
    qtd_prevista: i.quantidade_manual ? numeroParaCampo(i.quantidade_prevista, 3) : '',
    qtd_manual: !!i.quantidade_manual && i.quantidade_prevista != null
  }
}

export type CampoItem =
  | 'frente_id'
  | 'equipe_id'
  | 'executor_id'
  | 'trecho_id'
  | 'lados'
  | 'km_ini'
  | 'km_fim'
  | 'area'
  | 'interdicao'
  | 'obs'
  | 'servico_id'
  | 'qtd_prevista'

/** Confere o formulário; devolve a mensagem de cada campo com problema (vazio = pode gravar). */
export function errosDoItem(f: ItemForm, cad: Cadastro): Partial<Record<CampoItem, string>> {
  const e: Partial<Record<CampoItem, string>> = {}
  const frente = cad.frentes.find((x) => x.id === f.frente_id)
  const org = temOrganograma(cad)
  if (org && !f.equipe_id) e.equipe_id = 'Escolha a equipe.'
  else if (!f.frente_id || !frente)
    e.frente_id = org
      ? 'A equipe não tem tipo: escolha o tipo de serviço.'
      : 'Escolha a frente de serviço.'
  if (frente && f.executor_id) {
    const ok =
      frente.executor === 'equipamento'
        ? cad.equipamentos.some((x) => x.id === f.executor_id)
        : cad.equipes.some((x) => x.id === f.executor_id)
    if (!ok)
      e.executor_id =
        frente.executor === 'equipamento'
          ? 'A frente é executada por equipamento: escolha um equipamento da obra.'
          : 'A frente é executada por equipe: escolha uma equipe da obra.'
  }
  const local = cad.locais.find((x) => x.id === f.trecho_id)
  if (!f.trecho_id || !local) e.trecho_id = 'Escolha o local.'
  if (local) {
    const lados = ladosDoLocal(local)
    if (lados.length && f.lados.length === 0)
      e.lados = `Escolha ao menos um lado (${lados.map((l) => rotuloLado(l, local.lado_rotulos)).join(', ')}).`
    const fora = f.lados.find((l) => !lados.includes(l))
    if (fora) e.lados = `O local ${local.nome} não tem o lado ${rotuloLado(fora)}.`
    if (local.tipo === 'eixo') {
      const ini = f.km_ini.trim() ? parseNumero(f.km_ini) : null
      const fim = f.km_fim.trim() ? parseNumero(f.km_fim) : null
      if (f.km_ini.trim() && ini == null) e.km_ini = 'Número inválido.'
      else if (ini == null) e.km_ini = 'Informe o km inicial.'
      if (f.km_fim.trim() && fim == null) e.km_fim = 'Número inválido.'
      const comp = Number(local.comprimento_m ?? 0)
      for (const [k, v] of [
        ['km_ini', ini],
        ['km_fim', fim]
      ] as const) {
        if (v == null || e[k]) continue
        const p = posicaoDoKm(v, local)
        if (p < -0.005 || (comp > 0 && p > comp + 0.005))
          e[k] = `Fora do local ${local.nome} (${faixaDoLocal(local)}).`
      }
    }
  }
  if (frente) {
    if (org && !f.servico_id) e.servico_id = 'Escolha o serviço que a equipe vai lançar no trecho.'
    else if (f.servico_id && !servicosDaFrente(f.frente_id, cad).some((x) => x.id === f.servico_id))
      e.servico_id = org
        ? 'O serviço não é do tipo da equipe: escolha outro.'
        : 'O serviço não é da frente: escolha outro.'
  }
  if (f.qtd_manual && f.qtd_prevista.trim()) {
    const q = parseNumero(f.qtd_prevista)
    if (q == null) e.qtd_prevista = 'Número inválido.'
    else if (q < 0) e.qtd_prevista = 'A quantidade não pode ser negativa.'
    else if (!f.servico_id) e.qtd_prevista = 'Escolha o serviço antes de informar a quantidade.'
  }
  if (f.area.trim().length > 60) e.area = 'Até 60 caracteres.'
  if (f.interdicao.trim().length > 60) e.interdicao = 'Até 60 caracteres.'
  if (f.obs.trim().length > 300) e.obs = 'Até 300 caracteres.'
  return e
}

/** A quantidade prevista foi digitada (e não está vazia)? */
export const quantidadeDigitada = (f: Pick<ItemForm, 'qtd_manual' | 'qtd_prevista'>): boolean =>
  f.qtd_manual && f.qtd_prevista.trim() !== ''

/**
 * O que a prévia da quantidade (`programacao_item_prever`) precisa: o serviço, o local, a posição (o km do formulário
 * convertido) e os lados. Null enquanto o formulário não tem o bastante.
 */
export function entradaDaPrevia(
  f: Pick<ItemForm, 'servico_id' | 'trecho_id' | 'km_ini' | 'km_fim' | 'lados'>,
  cad: Pick<Cadastro, 'locais'>
): {
  item_orcamentario_id: string
  trecho_id: string
  posicao_inicio_m: number
  posicao_fim_m: number | null
  lados: Lado[]
} | null {
  const local = cad.locais.find((x) => x.id === f.trecho_id)
  if (!f.servico_id || !local || local.tipo !== 'eixo') return null
  const ini = f.km_ini.trim() ? parseNumero(f.km_ini) : null
  const fim = f.km_fim.trim() ? parseNumero(f.km_fim) : null
  if (ini == null || fim == null) return null
  const lados = ladosDoLocal(local)
  return {
    item_orcamentario_id: f.servico_id,
    trecho_id: f.trecho_id,
    posicao_inicio_m: Math.round(posicaoDoKm(ini, local) * 1000) / 1000,
    posicao_fim_m: Math.round(posicaoDoKm(fim, local) * 1000) / 1000,
    lados: lados.filter((l) => f.lados.includes(l))
  }
}

/**
 * O formulário como item de `programacao_salvar`. No item novo vai tudo; na alteração, o executor e a posição só
 * quando mudaram (o banco refaz a equipe pela do equipamento quando o equipamento muda e não recalcula a posição de
 * um km que não foi mexido).
 */
export function entradaDoItem(
  f: ItemForm,
  cad: Cadastro,
  original?: ItemForm
): ProgramacaoItemEntrada {
  const frente = cad.frentes.find((x) => x.id === f.frente_id)
  const local = cad.locais.find((x) => x.id === f.trecho_id)
  const out: ProgramacaoItemEntrada = f.id ? { id: f.id } : {}
  out.frente_id = f.frente_id
  out.trecho_id = f.trecho_id

  // executor
  const execMudou =
    !original ||
    original.executor_id !== f.executor_id ||
    original.frente_id !== f.frente_id ||
    original.equipe_id !== f.equipe_id
  if (execMudou) {
    if (frente?.executor === 'equipamento') {
      out.equipamento_id = f.executor_id || null
      // com equipamento, o banco põe a equipe dele; sem, a equipe do organograma ou a frente toda
      if (!f.executor_id) out.equipe_id = f.equipe_id || null
    } else {
      out.equipamento_id = null
      out.equipe_id = f.executor_id || f.equipe_id || null
    }
  }

  // posição: na alteração, só quando o local ou o km mudou
  const posMudou =
    !original ||
    original.trecho_id !== f.trecho_id ||
    original.km_ini !== f.km_ini ||
    original.km_fim !== f.km_fim
  if (posMudou) {
    if (local?.tipo === 'area') {
      out.posicao_inicio_m = null
      out.posicao_fim_m = null
    } else {
      out.km_inicial = f.km_ini.trim() ? parseNumero(f.km_ini) : null
      out.km_final = f.km_fim.trim() ? parseNumero(f.km_fim) : null
    }
  }
  const lados = ladosDoLocal(local)
  out.lados = lados.length ? lados.filter((l) => f.lados.includes(l)) : []
  out.dias = f.dias.length === 7 ? [] : [...f.dias].sort((a, b) => a - b)
  out.area = f.area.trim() || AREA_PADRAO
  out.interdicao = f.interdicao.trim() || null
  out.obs = f.obs.trim() || null
  out.demanda_item_id = f.demanda_item_id || null
  // serviço e quantidade: digitada fica manual; vazia, o banco calcula (e recalcula quando o trecho muda)
  out.item_orcamentario_id = f.servico_id || null
  const digitada = quantidadeDigitada(f) && !!f.servico_id
  out.quantidade_prevista = digitada ? parseNumero(f.qtd_prevista) : null
  out.quantidade_manual = digitada
  return out
}

// ── Demandas ─────────────────────────────────────────────────────────────────────────────────────────────────

export const demandaPendente = (d: Pick<DemandaItemVista, 'situacao'>): boolean =>
  d.situacao === 'aberto' || d.situacao === 'em_atendimento'

/** "TRO 23112026 · item 2". */
export const rotuloDemanda = (
  d: Pick<DemandaItemVista, 'tipo_nome' | 'numero' | 'ordem'>
): string => `${d.tipo_nome} ${d.numero} · item ${d.ordem}`

/** O km do item de demanda na numeração do local, na ordem em que o pedido veio. */
export function kmDaDemanda(
  d: Pick<DemandaItemVista, 'trecho_id' | 'posicao_inicio_m' | 'posicao_fim_m' | 'km_texto'>,
  locais: readonly LocalCad[]
): { ini: number | null; fim: number | null } {
  const l = d.trecho_id ? locais.find((x) => x.id === d.trecho_id) : null
  if (!l || d.posicao_inicio_m == null) return { ini: null, fim: null }
  const ini = kmDaPosicao(Number(d.posicao_inicio_m), l)
  const fim = d.posicao_fim_m != null ? kmDaPosicao(Number(d.posicao_fim_m), l) : null
  // o banco guarda a faixa em ordem crescente; o pedido pode ter vindo do km maior para o menor ("187,9 a 187,8")
  const veio = /^\s*([\d.,]+)\s+a\s+([\d.,]+)\s*$/.exec(d.km_texto ?? '')
  const n = (t: string): number => Number(t.replace(/\./g, '').replace(',', '.'))
  if (
    veio &&
    fim != null &&
    Math.abs(n(veio[1]!) - fim) < 0.0005 &&
    Math.abs(n(veio[2]!) - ini) < 0.0005
  )
    return { ini: fim, fim: ini }
  return { ini, fim }
}

/**
 * O item de demanda preenche o formulário: o local, o km e o lado (e a frente e a equipe, quando a demanda tem e o
 * formulário ainda não).
 */
export function formComDemanda(f: ItemForm, d: DemandaItemVista, cad: Cadastro): ItemForm {
  const out: ItemForm = { ...f, demanda_item_id: d.id }
  if (d.trecho_id) {
    const local = cad.locais.find((x) => x.id === d.trecho_id)
    out.trecho_id = d.trecho_id
    const k = kmDaDemanda(d, cad.locais)
    out.km_ini = numeroParaCampo(k.ini, 3)
    out.km_fim = numeroParaCampo(k.fim, 3)
    out.lados = d.lado
      ? [d.lado]
      : ladosDoLocal(local).length
        ? f.lados.filter((l) => ladosDoLocal(local).includes(l))
        : []
  }
  // o serviço da demanda entra quando é do pacote da frente do item
  const comServico = (x: ItemForm): ItemForm =>
    d.item_orcamentario_id &&
    servicosDaFrente(x.frente_id, cad).some((o) => o.id === d.item_orcamentario_id)
      ? { ...x, servico_id: d.item_orcamentario_id }
      : x
  if (temOrganograma(cad)) {
    // no organograma a demanda já diz a equipe (e o tipo sai dela)
    return comServico(
      d.equipe_id && !f.equipe_id && cad.equipes.some((x) => x.id === d.equipe_id)
        ? formComEquipe(out, d.equipe_id, cad)
        : out
    )
  }
  if (d.frente_id && !f.frente_id && cad.frentes.some((x) => x.id === d.frente_id && x.ativa))
    out.frente_id = d.frente_id
  const frente = cad.frentes.find((x) => x.id === out.frente_id)
  if (d.equipe_id && frente?.executor === 'equipe' && !out.executor_id)
    out.executor_id = d.equipe_id
  return comServico(out)
}

/** Fim da semana (domingo 23:59:59,999 em -03:00), para comparar com o prazo. */
const fimDaSemanaMs = (fim: string): number => Date.parse(`${fim}T23:59:59.999-03:00`)

export interface DemandaParaProgramar {
  item: DemandaItemVista
  /** por que não dá para programar direto (sem local, sem km); null = dá */
  bloqueio: string | null
  /** o prazo já passou */
  vencido: boolean
}

/**
 * Os itens de demanda pendentes com prazo até o fim da semana (os vencidos também), que ainda não estão ligados a um
 * item da semana, na ordem do prazo.
 */
export function demandasDaSemana(
  itens: readonly DemandaItemVista[],
  fim: string,
  jaLigados: ReadonlySet<string>,
  locais: readonly LocalCad[],
  agora: number
): DemandaParaProgramar[] {
  const limite = fimDaSemanaMs(fim)
  return itens
    .filter(
      (d) =>
        demandaPendente(d) &&
        !jaLigados.has(d.id) &&
        d.prazo_efetivo != null &&
        Date.parse(d.prazo_efetivo) <= limite
    )
    .sort((a, b) => a.prazo_efetivo!.localeCompare(b.prazo_efetivo!) || a.ordem - b.ordem)
    .map((d) => {
      const local = d.trecho_id ? locais.find((x) => x.id === d.trecho_id) : null
      const bloqueio = !d.trecho_id
        ? 'Sem local: ligue o local no item da demanda.'
        : local?.tipo === 'eixo' && d.posicao_inicio_m == null
          ? 'Sem km: informe o km no item da demanda.'
          : null
      return { item: d, bloqueio, vencido: Date.parse(d.prazo_efetivo!) < agora }
    })
}

/**
 * O item de demanda como item da programação: o banco copia da demanda o local, o km, o lado e a equipe (frente por
 * equipe). Sem lado na demanda, vão os lados do local (o item precisa de ao menos um). O serviço vai quando foi
 * escolhido na tela; sem ele, o banco usa o da demanda.
 */
export function entradaDaDemanda(
  d: DemandaItemVista,
  frenteId: string,
  locais: readonly LocalCad[],
  /** a equipe escolhida no organograma (o tipo já veio dela em frenteId) */
  equipeId?: string,
  servicoId?: string
): ProgramacaoItemEntrada {
  const out: ProgramacaoItemEntrada = { demanda_item_id: d.id, frente_id: frenteId }
  if (equipeId) out.equipe_id = equipeId
  if (servicoId) out.item_orcamentario_id = servicoId
  const local = d.trecho_id ? locais.find((x) => x.id === d.trecho_id) : null
  if (!d.lado && ladosDoLocal(local).length) out.lados = ladosDoLocal(local)
  return out
}

/**
 * O serviço com que o item de demanda entra na programação da frente: o da demanda, quando é do pacote da frente; se
 * não, o serviço único do pacote; se não, '' (a tela pede).
 */
export function servicoDaDemandaNaFrente(
  d: Pick<DemandaItemVista, 'item_orcamentario_id'>,
  frenteId: string,
  cad: Pick<Cadastro, 'frentes' | 'servicos'>
): string {
  return frenteId ? servicoNaFrente(d.item_orcamentario_id ?? '', frenteId, cad) : ''
}

// ── Sugestões ────────────────────────────────────────────────────────────────────────────────────────────────

/** A proposta da sugestão como item de `programacao_salvar` (a equipe vem do equipamento, pelo banco). */
export function entradaDaSugestao(s: ProgramacaoSugestao): ProgramacaoItemEntrada | null {
  const p = s.proposta
  if (!p) return null
  return {
    frente_id: p.frente_id,
    ...(p.equipamento_id ? { equipamento_id: p.equipamento_id } : { equipe_id: p.equipe_id }),
    trecho_id: p.trecho_id,
    lados: [...p.lados],
    posicao_inicio_m: Number(p.posicao_inicio_m),
    posicao_fim_m: Number(p.posicao_fim_m),
    dias: [...p.dias],
    ...(p.item_orcamentario_id ? { item_orcamentario_id: p.item_orcamentario_id } : {})
  }
}

const dm = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`

/** Por que a sugestão não tem proposta, em texto para a tela. */
export function explicarMotivo(
  s: Pick<ProgramacaoSugestao, 'motivo' | 'onde_parou' | 'sentido'>,
  janela: ProgramacaoSugestoes['janela']
): string {
  switch (s.motivo) {
    case 'sem_producao_recente':
      return `Sem produção de ${dm(janela.de)} a ${dm(janela.ate)}: não há média diária para medir o próximo trecho. Programe à mão a partir de onde parou.`
    case 'frente_por_ponto':
      return 'A frente é medida por ponto ou por contagem: não há um trecho contínuo a seguir. Programe os locais à mão.'
    case 'semana_sem_dia_util':
      return 'A semana não tem dia de trabalho no calendário padrão da obra.'
    case 'fim_do_local':
      return `Chegou ao ${s.sentido === 'crescente' ? 'fim' : 'início'} do local no sentido em que vinha. Escolha o próximo trecho à mão.`
    default:
      return 'Sem proposta.'
  }
}

/** As sugestões que começam marcadas: as que têm proposta e ainda não estão programadas na semana. */
export const marcadasDeInicio = (ss: readonly ProgramacaoSugestao[]): Set<number> =>
  new Set(ss.flatMap((s, i) => (s.proposta && !s.ja_programado ? [i] : [])))

// ── Ordem ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Move o item de `de` para `para` dentro da lista da frente (na ordem da tela) e devolve as ordens que mudam (1, 2,
 * 3… na frente; as outras frentes não importam, porque a grade agrupa por frente).
 */
export function reordenar(
  grupo: readonly { id: string; ordem: number }[],
  de: number,
  para: number
): { id: string; ordem: number }[] {
  if (de === para || para < 0 || para >= grupo.length) return []
  const l = [...grupo]
  const [x] = l.splice(de, 1)
  l.splice(para, 0, x!)
  return l
    .map((i, k) => ({ id: i.id, ordem: k + 1, antes: i.ordem }))
    .filter((i) => i.ordem !== i.antes)
    .map(({ id, ordem }) => ({ id, ordem }))
}

/** As interdições para escolher: as sugeridas e as já usadas na obra, sem repetir. */
export function opcoesInterdicao(usadas: readonly (string | null)[]): string[] {
  const out: string[] = []
  for (const t of [...INTERDICOES_SUGERIDAS, ...usadas]) {
    const v = (t ?? '').trim()
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v)
  }
  return out
}
