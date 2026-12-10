/**
 * Regras da tela do diário de obra (sem React): o mês em calendário, a situação e a pendência de cada dia (a mesma
 * régua do alerta diario_pendente, sem a janela de 7 dias), o número do diário no mês, o formulário do dia (a partir
 * do diário salvo ou da proposta de `diario_montar`), a conferência dos campos, o que vai para `diario_salvar` e de
 * onde o PDF tira o cabeçalho, os contratos e as demandas (o retrato do aprovado; a leitura da tela no rascunho).
 *
 * Os números do formulário ficam no texto "canônico" da máscara ("1234,5", sem milhar); a conta só acontece ao
 * gravar. Nada aqui soma unidades diferentes: cada atividade leva a sua quantidade e a sua unidade.
 */
import { numeroParaCampo } from '@/lib/mascara/numero'
import { contar } from '@/lib/rotulos'
import type {
  DiarioAdministracaoItem,
  DiarioAtividade,
  DiarioClima,
  DiarioClimaCondicao,
  DiarioDemandaAtendida,
  DiarioEfetivo,
  DiarioEquipamento,
  DiarioEquipeDaObra,
  DiarioExterno,
  DiarioFotoCandidata,
  DiarioFotoPapel,
  DiarioObraStatus,
  DiarioProposta,
  DiarioRetrato,
  DiarioSalvar,
  DiarioSituacao,
  DiarioVinculo,
  ObraDiarioFoto,
  ObraDiarioResumo
} from '@/types/diario'

// ── Datas ──────────────────────────────────────────────────────────────────────────────────────────────────────

const FUSO = 'America/Sao_Paulo'

/** Hoje no fuso da obra (AAAA-MM-DD). */
export function hojeLocal(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(agora)
}

/** "2026-11" do dia. */
export const mesDoDia = (dia: string): string => dia.slice(0, 7)

/** Primeiro e último dia do mês ("2026-02" → 2026-02-01 e 2026-02-28). */
export function limitesDoMes(mes: string): { de: string; ate: string } {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate()
  return { de: `${mes}-01`, ate: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

/** O mês seguinte (+1) ou o anterior (-1). */
export function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(a, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Os dias do mês, em ordem. */
export function diasDoMes(mes: string): string[] {
  const { ate } = limitesDoMes(mes)
  const n = Number(ate.slice(8))
  return Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
}

/** 1 = segunda … 7 = domingo (como o `isodow` do banco). */
export function diaSemanaIso(dia: string): number {
  return new Date(`${dia}T12:00:00Z`).getUTCDay() || 7
}

/** As semanas do mês para o calendário (segunda a domingo); null = dia de fora do mês. */
export function semanasDoMes(mes: string): Array<Array<string | null>> {
  const dias = diasDoMes(mes)
  const celulas: Array<string | null> = [
    ...Array.from({ length: diaSemanaIso(dias[0]!) - 1 }, () => null),
    ...dias
  ]
  while (celulas.length % 7) celulas.push(null)
  const out: Array<Array<string | null>> = []
  for (let i = 0; i < celulas.length; i += 7) out.push(celulas.slice(i, i + 7))
  return out
}

const NOMES_DIA = [
  '',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
  'domingo'
]
const NOMES_MES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro'
]

/** "quarta-feira". */
export const nomeDiaSemana = (isodow: number): string => NOMES_DIA[isodow] ?? ''

/** "25/11/2026". */
export function dataBR(dia: string | null | undefined): string {
  if (!dia) return '—'
  const [a, m, d] = dia.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

/** "novembro de 2026". */
export function nomeMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  return `${NOMES_MES[m - 1] ?? ''} de ${a}`
}

/** "25/11/2026 14:32" (no fuso da obra). */
export function dataHoraBR(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    timeZone: FUSO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/** "07:00" de "07:00:00" (ou vazio). */
export const horaCurta = (t: string | null | undefined): string => (t ? t.slice(0, 5) : '')

// ── Situação do dia ────────────────────────────────────────────────────────────────────────────────────────────

/** O que a tela mostra de cada dia: sem diário, rascunho, aprovado ou aprovado e enviado ao sistema de diário. */
export type SituacaoDia = 'sem_diario' | 'rascunho' | 'aprovado' | 'enviado'

export const ROTULO_SITUACAO_DIA: Record<SituacaoDia, string> = {
  sem_diario: 'Sem diário',
  rascunho: 'Rascunho',
  aprovado: 'Aprovado',
  enviado: 'Enviado'
}

/** O resumo do diário que a lista do mês lê (vw_obra_diario). */
export type DiarioDoMes = Pick<
  ObraDiarioResumo,
  | 'id'
  | 'data'
  | 'situacao'
  | 'clima'
  | 'chuva_mm'
  | 'atividades_total'
  | 'efetivo_total'
  | 'equipamentos_total'
  | 'fotos_total'
  | 'aprovado_em'
  | 'aprovado_por_nome'
  | 'externo_id'
>

/** Os lançamentos de um dia (quantos e se algum marcou chuva). */
export interface LancamentosDoDia {
  n: number
  chuva: number
}

export interface Dia {
  data: string
  situacao: SituacaoDia
  diario: DiarioDoMes | null
  lancamentos: number
  /** choveu: pelo diário (mm ou clima) ou, sem diário, por algum lançamento com chuva */
  chuva: boolean
  /** com lançamento e sem diário aprovado, antes de hoje (a régua do alerta diario_pendente) */
  pendente: boolean
  futuro: boolean
  hoje: boolean
}

const CHUVOSO: ReadonlySet<string> = new Set(['chuva', 'impraticavel'])

/** Choveu no dia, pelo diário (índice ou clima) ou pelos lançamentos. */
export function choveuNoDia(
  diario: Pick<DiarioDoMes, 'clima' | 'chuva_mm'> | null,
  lancamentos: LancamentosDoDia | undefined
): boolean {
  if (diario) {
    if (Number(diario.chuva_mm ?? 0) > 0) return true
    if (Object.values(diario.clima ?? {}).some((c) => !!c && CHUVOSO.has(c))) return true
  }
  return (lancamentos?.chuva ?? 0) > 0
}

/** A situação de um dia do mês. */
export function situacaoDoDia(
  data: string,
  diario: DiarioDoMes | null,
  lancamentos: LancamentosDoDia | undefined,
  hoje: string
): Dia {
  const situacao: SituacaoDia = !diario
    ? 'sem_diario'
    : diario.situacao === 'aprovado'
      ? diario.externo_id
        ? 'enviado'
        : 'aprovado'
      : 'rascunho'
  const n = lancamentos?.n ?? 0
  return {
    data,
    situacao,
    diario,
    lancamentos: n,
    chuva: choveuNoDia(diario, lancamentos),
    pendente: n > 0 && diario?.situacao !== 'aprovado' && data < hoje,
    futuro: data > hoje,
    hoje: data === hoje
  }
}

/** O que o leitor de tela ouve de um dia. */
export function descricaoDoDia(d: Dia, comLancamentos: boolean): string {
  const partes = [
    `${dataBR(d.data)}, ${nomeDiaSemana(diaSemanaIso(d.data))}`,
    ROTULO_SITUACAO_DIA[d.situacao].toLowerCase()
  ]
  if (d.pendente) partes.push('pendente')
  if (comLancamentos) partes.push(contar(d.lancamentos, 'lançamento', 'lançamentos'))
  if (d.chuva) partes.push('com chuva')
  if (d.futuro) partes.push('dia futuro')
  return partes.join(', ')
}

/** Os dias do mês com a situação de cada um. */
export function diasComSituacao(
  mes: string,
  diarios: readonly DiarioDoMes[],
  lancamentos: ReadonlyMap<string, LancamentosDoDia>,
  hoje: string
): Dia[] {
  const porDia = new Map(diarios.map((d) => [d.data.slice(0, 10), d]))
  return diasDoMes(mes).map((dia) =>
    situacaoDoDia(dia, porDia.get(dia) ?? null, lancamentos.get(dia), hoje)
  )
}

/** Os totais do mês (para a faixa de indicadores). */
export function resumoDoMes(dias: readonly Dia[]): {
  aprovados: number
  rascunhos: number
  pendentes: number
  comLancamento: number
} {
  return {
    aprovados: dias.filter((d) => d.situacao === 'aprovado' || d.situacao === 'enviado').length,
    rascunhos: dias.filter((d) => d.situacao === 'rascunho').length,
    pendentes: dias.filter((d) => d.pendente).length,
    comLancamento: dias.filter((d) => d.lancamentos > 0).length
  }
}

/**
 * O número do diário no mês: a posição do dia entre os diários APROVADOS do mês, em ordem de data (o diário ganha o
 * número ao ser aprovado; todos, inclusive o cliente, que só lê os aprovados, veem o mesmo número). Dia fora da
 * lista (sem diário ou em rascunho): null.
 */
export function numeroNoMes(dia: string, datasDosDiarios: readonly string[]): number | null {
  const doMes = [...new Set(datasDosDiarios.map((d) => d.slice(0, 10)))]
    .filter((d) => mesDoDia(d) === mesDoDia(dia))
    .sort()
  const i = doMes.indexOf(dia)
  return i < 0 ? null : i + 1
}

/** Conta lançamentos por dia ({ data, chuva } de cada lançamento). */
export function lancamentosPorDia(
  linhas: ReadonlyArray<{ data: string; chuva?: boolean | null }>
): Map<string, LancamentosDoDia> {
  const m = new Map<string, LancamentosDoDia>()
  for (const l of linhas) {
    const k = l.data.slice(0, 10)
    const atual = m.get(k) ?? { n: 0, chuva: 0 }
    atual.n += 1
    if (l.chuva) atual.chuva += 1
    m.set(k, atual)
  }
  return m
}

// ── Formulário do dia ──────────────────────────────────────────────────────────────────────────────────────────

let seq = 0
const novaChave = (): string => `l${++seq}`

export interface LinhaEfetivo {
  chave: string
  funcao: string
  /** canônico da máscara (inteiro) ou '' = a informar */
  quantidade: string
  vinculo: DiarioVinculo
  /** o que veio da montagem e segue junto (grupo, equipe) */
  extra: Record<string, unknown>
}

export interface LinhaEquipamento {
  chave: string
  descricao: string
  apelido: string
  quantidade: string
  horas: string
  extra: Record<string, unknown>
}

export interface LinhaAtividade {
  chave: string
  frente: string
  servico: string
  local: string
  km_texto: string
  lado_rotulo: string
  quantidade: string
  unidade: string
  executor: string
  obs: string
  /** o que veio da montagem e segue junto (ids, faixas, lado, contagens) */
  extra: Record<string, unknown>
}

/** Uma foto escolhida para o diário, com o que a tela precisa para mostrar. */
export interface FotoEscolhida {
  foto_id: string
  legenda: string
  storage_bucket: string | null
  storage_key: string | null
  papel: DiarioFotoPapel
  hora: string | null
  captured_at: string | null
  legenda_sugerida: string | null
  /** a foto saiu da galeria depois de escolhida */
  excluida: boolean
}

export interface FormDiario {
  clima: DiarioClima
  chuva_mm: string
  expediente_inicio: string
  expediente_fim: string
  efetivo: LinhaEfetivo[]
  equipamentos: LinhaEquipamento[]
  atividades: LinhaAtividade[]
  ocorrencias: string
  comentarios: string
  /** as escolhidas, na ordem do relatório */
  fotos: FotoEscolhida[]
}

const texto = (v: unknown): string => (v == null ? '' : String(v))
const climaVazio = (): DiarioClima => ({ manha: null, tarde: null, noite: null })

function normalizarClima(c: Partial<DiarioClima> | null | undefined): DiarioClima {
  const ok = (v: unknown): DiarioClimaCondicao | null =>
    v === 'bom' || v === 'nublado' || v === 'chuva' || v === 'impraticavel' ? v : null
  return { manha: ok(c?.manha), tarde: ok(c?.tarde), noite: ok(c?.noite) }
}

export function linhaEfetivo(e: Partial<DiarioEfetivo> = {}): LinhaEfetivo {
  const { funcao, quantidade, vinculo, ...extra } = e
  return {
    chave: novaChave(),
    funcao: texto(funcao),
    quantidade: numeroParaCampo(quantidade ?? null, 0),
    vinculo: vinculo === 'terceiros' ? 'terceiros' : 'propria',
    extra
  }
}

export function linhaEquipamento(e: Partial<DiarioEquipamento> = {}): LinhaEquipamento {
  const { descricao, apelido, quantidade, horas, ...extra } = e
  return {
    chave: novaChave(),
    descricao: texto(descricao),
    apelido: texto(apelido),
    quantidade: numeroParaCampo(quantidade ?? 1, 2),
    horas: numeroParaCampo(horas ?? null, 1),
    extra
  }
}

export function linhaAtividade(a: Partial<DiarioAtividade> = {}): LinhaAtividade {
  const {
    frente,
    servico,
    local,
    km_texto,
    lado_rotulo,
    quantidade,
    unidade,
    executor,
    obs,
    ...extra
  } = a
  return {
    chave: novaChave(),
    frente: texto(frente),
    servico: texto(servico),
    local: texto(local),
    km_texto: texto(km_texto),
    lado_rotulo: texto(lado_rotulo),
    quantidade: numeroParaCampo(quantidade ?? null, 4),
    unidade: texto(unidade),
    executor: texto(executor),
    obs: texto(obs),
    extra
  }
}

/** A foto escolhida a partir da candidata da montagem (legenda = a já gravada ou a sugerida). */
export function fotoDaCandidata(c: DiarioFotoCandidata): FotoEscolhida {
  return {
    foto_id: c.foto_id,
    legenda: c.legenda ?? c.legenda_sugerida ?? '',
    storage_bucket: c.storage_bucket,
    storage_key: c.storage_key,
    papel: c.papel,
    hora: c.hora,
    captured_at: c.captured_at,
    legenda_sugerida: c.legenda_sugerida,
    excluida: false
  }
}

/** A foto escolhida a partir da gravada (vw_obra_diario_foto). */
export function fotoDaGravada(
  f: ObraDiarioFoto,
  candidata?: DiarioFotoCandidata | null
): FotoEscolhida {
  return {
    foto_id: f.foto_id,
    legenda: f.legenda ?? '',
    storage_bucket: f.storage_bucket,
    storage_key: f.storage_key,
    papel: f.papel,
    hora: candidata?.hora ?? horaDoInstante(f.captured_at),
    captured_at: f.captured_at,
    legenda_sugerida: candidata?.legenda_sugerida ?? null,
    excluida: f.excluida
  }
}

function horaDoInstante(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
}

/** O formulário vazio (começar em branco). */
export function formVazio(): FormDiario {
  return {
    clima: climaVazio(),
    chuva_mm: '',
    expediente_inicio: '',
    expediente_fim: '',
    efetivo: [],
    equipamentos: [],
    atividades: [],
    ocorrencias: '',
    comentarios: '',
    fotos: []
  }
}

/** O formulário do diário salvo, com as fotos escolhidas na ordem gravada. */
export function formDoDiario(
  d: Pick<
    ObraDiarioResumo,
    | 'clima'
    | 'chuva_mm'
    | 'expediente_inicio'
    | 'expediente_fim'
    | 'efetivo'
    | 'equipamentos'
    | 'atividades'
    | 'ocorrencias'
    | 'comentarios'
  >,
  fotos: readonly ObraDiarioFoto[],
  candidatas: readonly DiarioFotoCandidata[] = []
): FormDiario {
  const porId = new Map(candidatas.map((c) => [c.foto_id, c]))
  return {
    clima: normalizarClima(d.clima),
    chuva_mm: numeroParaCampo(d.chuva_mm ?? null, 1),
    expediente_inicio: horaCurta(d.expediente_inicio),
    expediente_fim: horaCurta(d.expediente_fim),
    efetivo: (d.efetivo ?? []).map(linhaEfetivo),
    equipamentos: (d.equipamentos ?? []).map(linhaEquipamento),
    atividades: (d.atividades ?? []).map(linhaAtividade),
    ocorrencias: d.ocorrencias ?? '',
    comentarios: d.comentarios ?? '',
    fotos: [...fotos]
      .sort((a, b) => a.ordem - b.ordem)
      .map((f) => fotoDaGravada(f, porId.get(f.foto_id)))
  }
}

/** Quantas fotos um diário guarda (o banco recusa mais, em diario_salvar). */
export const LIMITE_FOTOS_DIARIO = 300

/**
 * O formulário a partir da proposta do dia (dia ainda sem diário). Todas as fotos do dia já vêm no diário, na ordem
 * da hora e com a legenda sugerida (até o limite): quem monta tira as que não devem ir.
 */
export function formDaProposta(p: DiarioProposta): FormDiario {
  return {
    clima: normalizarClima(p.clima),
    chuva_mm: numeroParaCampo(p.chuva_mm ?? null, 1),
    expediente_inicio: horaCurta(p.expediente_inicio),
    expediente_fim: horaCurta(p.expediente_fim),
    efetivo: p.efetivo.map(linhaEfetivo),
    equipamentos: p.equipamentos.map(linhaEquipamento),
    atividades: p.atividades.map(linhaAtividade),
    ocorrencias: '',
    comentarios: '',
    fotos: p.fotos.slice(0, LIMITE_FOTOS_DIARIO).map(fotoDaCandidata)
  }
}

/**
 * "Montar de novo" num rascunho: o clima e as atividades passam a ser os da proposta; o resto (índice de chuva,
 * efetivo, expediente, ocorrências, comentários e fotos escolhidas) fica como está, e o que estiver vazio é preenchido
 * pela proposta. Os equipamentos também vêm da proposta, menos quando o dia é montado pela composição (administração e
 * equipes): aí eles são da composição, que quem monta já editou.
 */
export function aplicarMontagem(form: FormDiario, p: DiarioProposta): FormDiario {
  const novo = formDaProposta(p)
  const composicao = p.efetivo_origem?.tipo === 'composicao' || temComposicao(form)
  return {
    ...form,
    clima: novo.clima,
    equipamentos: composicao && form.equipamentos.length ? form.equipamentos : novo.equipamentos,
    atividades: novo.atividades,
    efetivo: form.efetivo.length ? form.efetivo : novo.efetivo,
    expediente_inicio: form.expediente_inicio || novo.expediente_inicio,
    expediente_fim: form.expediente_fim || novo.expediente_fim
  }
}

/** As candidatas que ainda não estão no diário (na ordem da hora). */
export function candidatasForaDoDiario(
  candidatas: readonly DiarioFotoCandidata[],
  escolhidas: readonly FotoEscolhida[]
): DiarioFotoCandidata[] {
  const ja = new Set(escolhidas.map((f) => f.foto_id))
  return candidatas.filter((c) => !ja.has(c.foto_id))
}

/** Move a foto escolhida uma posição para cima (-1) ou para baixo (+1). */
export function moverFoto(
  fotos: readonly FotoEscolhida[],
  fotoId: string,
  passo: -1 | 1
): FotoEscolhida[] {
  const i = fotos.findIndex((f) => f.foto_id === fotoId)
  const j = i + passo
  if (i < 0 || j < 0 || j >= fotos.length) return [...fotos]
  const out = [...fotos]
  ;[out[i], out[j]] = [out[j]!, out[i]!]
  return out
}

// ── Composição do dia (administração e equipes) ───────────────────────────────────────────────────────────────

/** Um bloco da composição: a administração da obra, uma equipe de campo ou as linhas avulsas. */
export interface GrupoComposicao {
  /** 'administracao', 'equipe:<id>' ou 'avulsas' */
  chave: string
  tipo: 'administracao' | 'equipe' | 'avulsas'
  equipe_id: string | null
  titulo: string
  efetivo: LinhaEfetivo[]
  equipamentos: LinhaEquipamento[]
}

const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** A chave do bloco de uma linha (pelo grupo e pela equipe que vieram com ela). */
export function chaveDoGrupo(extra: Record<string, unknown>): string {
  if (extra.grupo === 'administracao') return 'administracao'
  const eq = textoOuNulo(extra.equipe_id)
  if (extra.grupo === 'equipe' && eq) return `equipe:${eq}`
  return 'avulsas'
}

/** O diário já está montado pela composição (alguma linha tem grupo). */
export function temComposicao(form: Pick<FormDiario, 'efetivo' | 'equipamentos'>): boolean {
  return [...form.efetivo, ...form.equipamentos].some((l) => chaveDoGrupo(l.extra) !== 'avulsas')
}

/**
 * Os blocos da composição, na ordem: a administração, as equipes (na ordem em que aparecem) e as avulsas. Um bloco
 * só existe com alguma linha; a administração aparece sempre (vazia, para quem quer preenchê-la no dia).
 */
export function gruposDaComposicao(
  form: Pick<FormDiario, 'efetivo' | 'equipamentos'>
): GrupoComposicao[] {
  const grupos = new Map<string, GrupoComposicao>()
  const garantir = (extra: Record<string, unknown>): GrupoComposicao => {
    const chave = chaveDoGrupo(extra)
    let g = grupos.get(chave)
    if (!g) {
      const tipo: GrupoComposicao['tipo'] =
        chave === 'administracao' ? 'administracao' : chave === 'avulsas' ? 'avulsas' : 'equipe'
      g = {
        chave,
        tipo,
        equipe_id: tipo === 'equipe' ? textoOuNulo(extra.equipe_id) : null,
        titulo:
          tipo === 'administracao'
            ? 'Administração da obra'
            : tipo === 'avulsas'
              ? 'Outros'
              : (textoOuNulo(extra.equipe_nome) ?? 'Equipe'),
        efetivo: [],
        equipamentos: []
      }
      grupos.set(chave, g)
    }
    return g
  }
  garantir({ grupo: 'administracao' })
  for (const l of form.efetivo) garantir(l.extra).efetivo.push(l)
  for (const l of form.equipamentos) garantir(l.extra).equipamentos.push(l)
  const lista = [...grupos.values()]
  return [
    ...lista.filter((g) => g.tipo === 'administracao'),
    ...lista.filter((g) => g.tipo === 'equipe'),
    ...lista.filter((g) => g.tipo === 'avulsas')
  ]
}

const extraDoGrupo = (
  grupo: 'administracao' | 'equipe',
  equipe?: { equipe_id: string; nome: string }
): Record<string, unknown> =>
  grupo === 'administracao'
    ? { grupo }
    : { grupo, equipe_id: equipe?.equipe_id ?? null, equipe_nome: equipe?.nome ?? null }

/** As linhas da administração da obra (a estrutura padrão). */
export function linhasDaAdministracao(adm: readonly DiarioAdministracaoItem[]): {
  efetivo: LinhaEfetivo[]
  equipamentos: LinhaEquipamento[]
} {
  return {
    efetivo: adm
      .filter((a) => a.categoria === 'mao_de_obra')
      .map((a) =>
        linhaEfetivo({
          funcao: a.descricao,
          quantidade: Number(a.quantidade),
          vinculo: a.vinculo ?? 'propria',
          grupo: 'administracao'
        })
      ),
    equipamentos: adm
      .filter((a) => a.categoria === 'equipamento')
      .map((a) =>
        linhaEquipamento({
          descricao: a.descricao,
          quantidade: Number(a.quantidade),
          grupo: 'administracao'
        })
      )
  }
}

/** As linhas de uma equipe: os recursos do tipo (sem recurso, uma linha de efetivo em branco para preencher). */
export function linhasDaEquipe(eq: DiarioEquipeDaObra): {
  efetivo: LinhaEfetivo[]
  equipamentos: LinhaEquipamento[]
} {
  const extra = extraDoGrupo('equipe', eq)
  const efetivo = eq.recursos
    .filter((r) => r.categoria === 'mao_de_obra')
    .map((r) =>
      linhaEfetivo({
        ...extra,
        funcao: r.descricao,
        quantidade: Number(r.quantidade),
        vinculo: r.vinculo
      })
    )
  const equipamentos = eq.recursos
    .filter((r) => r.categoria === 'equipamento')
    .map((r) =>
      linhaEquipamento({ ...extra, descricao: r.descricao, quantidade: Number(r.quantidade) })
    )
  return {
    efetivo:
      efetivo.length || equipamentos.length ? efetivo : [linhaEfetivo({ ...extra, funcao: '' })],
    equipamentos
  }
}

/** As equipes que já estão no diário (pelas linhas). */
export function equipesNoDiario(form: Pick<FormDiario, 'efetivo' | 'equipamentos'>): Set<string> {
  const ids = new Set<string>()
  for (const l of [...form.efetivo, ...form.equipamentos]) {
    const k = chaveDoGrupo(l.extra)
    if (k.startsWith('equipe:')) ids.add(k.slice(7))
  }
  return ids
}

/** Põe a equipe no diário, com os recursos do tipo (no fim, depois das equipes que já estão). */
export function adicionarEquipe(form: FormDiario, eq: DiarioEquipeDaObra): FormDiario {
  if (equipesNoDiario(form).has(eq.equipe_id)) return form
  const novas = linhasDaEquipe(eq)
  return {
    ...form,
    efetivo: [...form.efetivo, ...novas.efetivo],
    equipamentos: [...form.equipamentos, ...novas.equipamentos]
  }
}

/** Tira a equipe do diário (todas as linhas dela). */
export function tirarEquipe(form: FormDiario, equipeId: string): FormDiario {
  const fora = (l: { extra: Record<string, unknown> }): boolean =>
    chaveDoGrupo(l.extra) !== `equipe:${equipeId}`
  return {
    ...form,
    efetivo: form.efetivo.filter(fora),
    equipamentos: form.equipamentos.filter(fora)
  }
}

/** Troca as linhas da administração pela estrutura padrão da obra (as das equipes e as avulsas ficam). */
export function restaurarAdministracao(
  form: FormDiario,
  adm: readonly DiarioAdministracaoItem[]
): FormDiario {
  const novas = linhasDaAdministracao(adm)
  const fora = (l: { extra: Record<string, unknown> }): boolean =>
    chaveDoGrupo(l.extra) !== 'administracao'
  return {
    ...form,
    efetivo: [...novas.efetivo, ...form.efetivo.filter(fora)],
    equipamentos: [...novas.equipamentos, ...form.equipamentos.filter(fora)]
  }
}

/** Uma linha nova no bloco (logo depois da última linha dele). */
export function novaLinhaNoGrupo<T extends { extra: Record<string, unknown> }>(
  lista: readonly T[],
  grupo: GrupoComposicao,
  linha: T
): T[] {
  const extra: Record<string, unknown> =
    grupo.tipo === 'administracao'
      ? { grupo: 'administracao' }
      : grupo.tipo === 'equipe'
        ? { grupo: 'equipe', equipe_id: grupo.equipe_id, equipe_nome: grupo.titulo }
        : {}
  const nova = { ...linha, extra: { ...linha.extra, ...extra } }
  let ultimo = -1
  lista.forEach((l, i) => {
    if (chaveDoGrupo(l.extra) === grupo.chave) ultimo = i
  })
  if (ultimo < 0) return grupo.tipo === 'administracao' ? [nova, ...lista] : [...lista, nova]
  return [...lista.slice(0, ultimo + 1), nova, ...lista.slice(ultimo + 1)]
}

/** As equipes sugeridas pela montagem (lançaram ou atenderam demanda) que ainda não estão no diário. */
export function sugeridasForaDoDiario(
  form: Pick<FormDiario, 'efetivo' | 'equipamentos'>,
  equipes: readonly DiarioEquipeDaObra[]
): DiarioEquipeDaObra[] {
  const ja = equipesNoDiario(form)
  return equipes.filter((e) => e.sugerida && !ja.has(e.equipe_id))
}

/** Os totais do dia: pessoas (próprias e de terceiros), equipamentos e linhas ainda sem quantidade. */
export function totaisDaComposicao(form: Pick<FormDiario, 'efetivo' | 'equipamentos'>): {
  pessoas: number
  proprias: number
  terceiros: number
  equipamentos: number
  aInformar: number
} {
  let proprias = 0
  let terceiros = 0
  let aInformar = 0
  for (const l of form.efetivo) {
    const q = numeroDoCampo(l.quantidade)
    if (q == null) aInformar += 1
    else if (l.vinculo === 'terceiros') terceiros += q
    else proprias += q
  }
  const equipamentos = form.equipamentos.reduce((s, l) => s + (numeroDoCampo(l.quantidade) ?? 0), 0)
  return { pessoas: proprias + terceiros, proprias, terceiros, equipamentos, aInformar }
}

const chaveTexto = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/**
 * O efetivo e os equipamentos como vão no relatório: as linhas de mesma função e vínculo (e de mesmo equipamento)
 * somadas, na ordem em que aparecem pela primeira vez. Linha sem quantidade fica de fora; zero fica (quem faltou).
 */
export function resumoParaRelatorio(form: Pick<FormDiario, 'efetivo' | 'equipamentos'>): {
  efetivo: Array<{ funcao: string; vinculo: DiarioVinculo; quantidade: number }>
  equipamentos: Array<{ descricao: string; quantidade: number }>
} {
  const ef = new Map<string, { funcao: string; vinculo: DiarioVinculo; quantidade: number }>()
  for (const l of form.efetivo) {
    const q = numeroDoCampo(l.quantidade)
    if (q == null || !l.funcao.trim()) continue
    const k = `${chaveTexto(l.funcao)}|${l.vinculo}`
    const atual = ef.get(k)
    if (atual) atual.quantidade += q
    else ef.set(k, { funcao: l.funcao.trim(), vinculo: l.vinculo, quantidade: q })
  }
  const eq = new Map<string, { descricao: string; quantidade: number }>()
  for (const l of form.equipamentos) {
    const d = l.descricao.trim() || l.apelido.trim()
    if (!d) continue
    const q = numeroDoCampo(l.quantidade) ?? 0
    const k = chaveTexto(d)
    const atual = eq.get(k)
    if (atual) atual.quantidade += q
    else eq.set(k, { descricao: d, quantidade: q })
  }
  return { efetivo: [...ef.values()], equipamentos: [...eq.values()] }
}

/** O item da programação em uma linha: "Roçada mecanizada 01 · BR-060 km 200 a 205 (Sul / Norte)". */
export function textoDaProgramacao(i: {
  executor: string | null
  frente: string
  local: string
  km_inicial: number | null
  km_final: number | null
  lados: string | null
  demanda?: string | null
}): string {
  const km =
    i.km_inicial != null
      ? ` km ${kmTexto(i.km_inicial)}${i.km_final != null && i.km_final !== i.km_inicial ? ` a ${kmTexto(i.km_final)}` : ''}`
      : ''
  const onde = `${i.local}${km}${i.lados ? ` (${i.lados})` : ''}`
  return [i.executor ?? i.frente, onde, i.demanda ?? null].filter(Boolean).join(' · ')
}

const kmTexto = (n: number): string =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

// ── Conferência e gravação ─────────────────────────────────────────────────────────────────────────────────────

/** "1234,5" → 1234.5; vazio → null. */
export function numeroDoCampo(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** Os erros do formulário, por campo ("chuva_mm", "efetivo.<chave>.funcao"…). `aprovar` também cobra o efetivo. */
export function errosDoDiario(
  form: FormDiario,
  { aprovar = false }: { aprovar?: boolean } = {}
): Record<string, string> {
  const e: Record<string, string> = {}
  const mm = numeroDoCampo(form.chuva_mm)
  if (mm != null && (mm < 0 || mm > 1000)) e.chuva_mm = 'O índice de chuva vai de 0 a 1.000 mm.'
  if (form.expediente_inicio && !HORA.test(form.expediente_inicio))
    e.expediente_inicio = 'Use HH:MM.'
  if (form.expediente_fim && !HORA.test(form.expediente_fim)) e.expediente_fim = 'Use HH:MM.'
  if (form.expediente_fim && !form.expediente_inicio && !e.expediente_fim)
    e.expediente_inicio = 'Informe o início do expediente.'

  for (const l of form.efetivo) {
    if (!l.funcao.trim()) e[`efetivo.${l.chave}.funcao`] = 'Informe a função.'
    else if (l.funcao.trim().length > 120) e[`efetivo.${l.chave}.funcao`] = 'Até 120 caracteres.'
    const q = numeroDoCampo(l.quantidade)
    if (q != null && (q < 0 || !Number.isInteger(q) || q > 100000))
      e[`efetivo.${l.chave}.quantidade`] = 'Número de pessoas: inteiro, 0 ou mais.'
    else if (aprovar && q == null) e[`efetivo.${l.chave}.quantidade`] = 'Informe as pessoas.'
  }
  for (const l of form.equipamentos) {
    if (!l.descricao.trim() && !l.apelido.trim())
      e[`equipamentos.${l.chave}.descricao`] = 'Informe o equipamento.'
    else if (l.descricao.trim().length > 200)
      e[`equipamentos.${l.chave}.descricao`] = 'Até 200 caracteres.'
    if (l.apelido.trim().length > 60) e[`equipamentos.${l.chave}.apelido`] = 'Até 60 caracteres.'
    const q = numeroDoCampo(l.quantidade)
    if (q != null && (q < 0 || q > 10000))
      e[`equipamentos.${l.chave}.quantidade`] = 'Quantidade de 0 a 10.000.'
    const h = numeroDoCampo(l.horas)
    if (h != null && (h < 0 || h > 100000)) e[`equipamentos.${l.chave}.horas`] = 'Horas inválidas.'
  }
  for (const l of form.atividades) {
    if (!l.servico.trim() && !l.frente.trim() && !l.obs.trim())
      e[`atividades.${l.chave}.servico`] = 'Informe o serviço, a frente ou a observação.'
    if (l.unidade.trim().length > 20) e[`atividades.${l.chave}.unidade`] = 'Até 20 caracteres.'
  }
  for (const f of form.fotos)
    if (f.legenda.length > 500) e[`fotos.${f.foto_id}.legenda`] = 'Legenda com até 500 caracteres.'
  return e
}

const ouNulo = (s: string): string | null => (s.trim() ? s.trim() : null)

/** O que vai para `diario_salvar` (sempre o diário inteiro, com a lista de fotos). */
export function paraSalvar(form: FormDiario, chave: { id?: string; data?: string }): DiarioSalvar {
  return {
    ...(chave.id ? { id: chave.id } : { data: chave.data }),
    clima: form.clima,
    chuva_mm: numeroDoCampo(form.chuva_mm),
    expediente_inicio: form.expediente_inicio || null,
    expediente_fim: form.expediente_fim || null,
    efetivo: form.efetivo.map((l) => ({
      ...l.extra,
      funcao: l.funcao.trim(),
      quantidade: numeroDoCampo(l.quantidade),
      vinculo: l.vinculo
    })),
    equipamentos: form.equipamentos.map((l) => ({
      ...l.extra,
      descricao: l.descricao.trim() || l.apelido.trim(),
      apelido: ouNulo(l.apelido),
      quantidade: numeroDoCampo(l.quantidade) ?? 1,
      horas: numeroDoCampo(l.horas)
    })),
    atividades: form.atividades.map((l) => ({
      ...l.extra,
      frente: ouNulo(l.frente),
      servico: ouNulo(l.servico),
      local: ouNulo(l.local),
      km_texto: ouNulo(l.km_texto),
      lado_rotulo: ouNulo(l.lado_rotulo),
      quantidade: numeroDoCampo(l.quantidade),
      unidade: ouNulo(l.unidade),
      executor: ouNulo(l.executor),
      obs: ouNulo(l.obs)
    })),
    ocorrencias: ouNulo(form.ocorrencias),
    comentarios: ouNulo(form.comentarios),
    fotos: form.fotos.map((f, i) => ({
      foto_id: f.foto_id,
      legenda: ouNulo(f.legenda),
      ordem: i + 1
    }))
  }
}

/** Uma impressão digital do formulário, para saber se há alteração por salvar. */
export function assinatura(form: FormDiario): string {
  const p = paraSalvar(form, {})
  delete p.data
  return JSON.stringify(p)
}

// ── PDF ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** "10 — Rodovia A (DNIT)": o número, o nome e o cliente do contrato. */
export function rotuloContrato(c: {
  numero: string
  nome?: string | null
  cliente?: string | null
}): string {
  const base = c.nome ? `${c.numero} — ${c.nome}` : c.numero
  return c.cliente ? `${base} (${c.cliente})` : base
}

/** O que o PDF de um diário mostra no cabeçalho, nos contratos, nas demandas atendidas e na aprovação. */
export interface FontePdf {
  empresa: string | null
  obra: { codigo: string | null; nome: string }
  /** já em rótulo ("10 — Rodovia A") */
  contratos: string[]
  /** null = quem gera não lê as demandas da obra (a seção não sai) */
  demandas: DiarioDemandaAtendida[] | null
  aprovado_em: string | null
  aprovado_por_nome: string | null
}

/**
 * De onde o PDF tira esses dados. O diário APROVADO com retrato usa o retrato gravado pelo banco na aprovação: o mesmo
 * PDF para todos os papéis (o cliente, que não lê contratos nem demandas, inclusive) e igual depois (o que mudar na
 * obra não muda o aprovado). O rascunho — e o aprovado antes de existir o retrato — usa o que a tela leu agora (a
 * montagem do dia e os contratos da obra, para a equipe interna).
 */
export function fonteDoPdf(
  d: { situacao: DiarioSituacao; retrato?: DiarioRetrato | null },
  aoVivo: FontePdf
): FontePdf {
  const r = d.situacao === 'aprovado' ? d.retrato : null
  if (!r) return aoVivo
  return {
    empresa: r.obra?.empresa ?? aoVivo.empresa,
    obra: r.obra ? { codigo: r.obra.codigo, nome: r.obra.nome } : aoVivo.obra,
    contratos: (r.contratos ?? []).map(rotuloContrato),
    demandas: r.demandas ?? [],
    aprovado_em: r.aprovado_em ?? aoVivo.aprovado_em,
    aprovado_por_nome: r.aprovado_por_nome ?? null
  }
}

// ── Conector ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A última tentativa de envio ao sistema de diário, em uma frase (ou null). */
export function frasePorTentativa(externo: DiarioExterno | null | undefined): {
  tom: 'success' | 'warn' | 'danger'
  texto: string
} | null {
  const t = externo?.ultima_tentativa
  const relatorio = externo?.id
    ? `relatório nº ${externo.numero != null ? String(externo.numero) : externo.id}`
    : null
  if (t && !t.ok)
    return {
      tom: 'danger',
      texto: `Envio de ${dataHoraBR(t.em)} não foi aceito: ${t.erro ?? t.codigo ?? 'sem mensagem do sistema de diário'}.${
        relatorio
          ? ` O ${relatorio} lá ficou com o que foi gravado até o erro: envie de novo para completar.`
          : ''
      }`
    }
  if (relatorio) {
    const gravado = `Gravado no sistema de diário em ${dataHoraBR(externo?.enviado_em ?? t?.em)} (${relatorio})`
    const pendentes = Number(externo?.fotos_pendentes ?? 0)
    const semArquivo = Number(externo?.fotos_sem_arquivo ?? 0)
    if (pendentes > 0)
      return {
        tom: 'warn',
        texto: `${gravado}, mas ${pendentes === 1 ? 'falta 1 foto' : `faltam ${pendentes} fotos`}: envie de novo para completar.`
      }
    return {
      tom: semArquivo > 0 ? 'warn' : 'success',
      texto: `${gravado}.${
        semArquivo > 0
          ? ` ${semArquivo === 1 ? 'Uma foto do diário estava' : `${semArquivo} fotos do diário estavam`} sem o arquivo no sistema e não ${semArquivo === 1 ? 'foi' : 'foram'}.`
          : ''
      }`
    }
  }
  return null
}

/** Situação do diário salvo em texto (badge). */
export function rotuloDaSituacao(
  s: DiarioSituacao,
  aprovadoEm: string | null,
  externoId: string | null
): string {
  if (s === 'aprovado') return externoId ? 'Aprovado e enviado' : 'Aprovado'
  return aprovadoEm ? 'Rascunho (reaberto)' : 'Rascunho'
}

/** O resumo do conector para o botão do cabeçalho. */
export function resumoDoConector(s: DiarioObraStatus | undefined): {
  texto: string
  tom: 'success' | 'warn' | 'outline'
} {
  if (!s) return { texto: '…', tom: 'outline' }
  if (!s.conectada) return { texto: 'não conectado', tom: 'outline' }
  if (!s.vinculo?.ativo) return { texto: 'obra não ligada', tom: 'warn' }
  return { texto: 'ligado', tom: 'success' }
}
