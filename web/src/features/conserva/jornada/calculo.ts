/**
 * A jornada das equipes num dia (`jornadas_do_dia`): cada equipe ativa da obra de conserva com o efetivo padrão do
 * tipo e, se abriu, o efetivo que lançou no app com a selfie. As contas da página (situação, faltas, totais e
 * filtros) ficam aqui, sem tela, para o teste.
 */

export type CategoriaEfetivo = 'mao_de_obra' | 'equipamento'

/** Uma linha do efetivo padrão do tipo de equipe. */
export interface LinhaPadrao {
  categoria: CategoriaEfetivo
  descricao: string
  quantidade: number
  vinculo: string | null
}

/** Uma linha do efetivo lançado na abertura: a quantidade do dia e a do padrão quando a equipe abriu. */
export interface LinhaJornada {
  categoria: CategoriaEfetivo
  descricao: string
  quantidade: number
  padrao: number | null
  vinculo: string | null
}

export interface FotoJornada {
  id: string
  storage_bucket: string | null
  storage_key: string | null
  width: number | null
  height: number | null
  captured_at: string | null
}

export interface Jornada {
  id: string
  data: string
  aberta_em: string
  /** 'HH:MM' no fuso da obra */
  hora: string
  aberta_por: string | null
  efetivo: LinhaJornada[]
  /** a selfie; null enquanto ela não chegou do aparelho */
  foto: FotoJornada | null
  lat: number | null
  lng: number | null
  local_texto: string | null
  corrigida_em: string | null
  corrigida_por: string | null
  /** 'app' (a equipe abriu no aparelho) ou 'web' (o escritório lançou) */
  origem: 'app' | 'web'
  /** a última edição pelo escritório */
  editada_em: string | null
  editada_por: string | null
}

export interface EquipeDoDia {
  equipe_id: string
  nome: string
  tipo: string | null
  encarregado_id: string | null
  encarregado: string | null
  padrao: LinhaPadrao[]
  lancamentos: number
  demandas: number
  jornada: Jornada | null
}

export interface JornadasDoDia {
  data: string
  equipes: EquipeDoDia[]
}

export type Situacao = 'completa' | 'com_faltas' | 'trabalhou_sem_abrir' | 'nao_abriu'

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  completa: 'Abriu, efetivo completo',
  com_faltas: 'Abriu, com faltas',
  trabalhou_sem_abrir: 'Trabalhou sem abrir',
  nao_abriu: 'Não abriu'
}

/** Filtro de situação da página: as duas de quem abriu juntas em "Abriram". */
export type FiltroSituacao = 'abriram' | 'com_faltas' | 'sem_abertura'

export const OPCOES_SITUACAO: { valor: FiltroSituacao; rotulo: string }[] = [
  { valor: 'abriram', rotulo: 'Abriram' },
  { valor: 'com_faltas', rotulo: 'Abriram com faltas' },
  { valor: 'sem_abertura', rotulo: 'Não abriram' }
]

/** Uma linha da comparação padrão × lançado. */
export interface Comparacao {
  categoria: CategoriaEfetivo
  descricao: string
  padrao: number
  lancado: number
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const numOuNulo = (v: unknown): number | null => (v == null || v === '' ? null : num(v))
const txt = (v: unknown): string | null => (v == null || v === '' ? null : String(v))
const categoria = (v: unknown): CategoriaEfetivo =>
  v === 'equipamento' ? 'equipamento' : 'mao_de_obra'
const lista = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : []

/** Lê a resposta da função do banco, sem confiar no formato. */
export function lerJornadas(bruto: unknown): JornadasDoDia {
  const r = (bruto ?? {}) as Record<string, unknown>
  return {
    data: String(r.data ?? ''),
    equipes: lista(r.equipes).map((e): EquipeDoDia => {
      const j = e.jornada as Record<string, unknown> | null | undefined
      const f = j?.foto as Record<string, unknown> | null | undefined
      return {
        equipe_id: String(e.equipe_id),
        nome: String(e.nome ?? 'Equipe'),
        tipo: txt(e.tipo),
        encarregado_id: txt(e.encarregado_id),
        encarregado: txt(e.encarregado),
        padrao: lista(e.padrao).map((p) => ({
          categoria: categoria(p.categoria),
          descricao: String(p.descricao ?? ''),
          quantidade: num(p.quantidade),
          vinculo: txt(p.vinculo)
        })),
        lancamentos: num(e.lancamentos),
        demandas: num(e.demandas),
        jornada: j
          ? {
              id: String(j.id),
              data: String(j.data ?? ''),
              aberta_em: String(j.aberta_em ?? ''),
              hora: String(j.hora ?? ''),
              aberta_por: txt(j.aberta_por),
              efetivo: lista(j.efetivo).map((l) => ({
                categoria: categoria(l.categoria),
                descricao: String(l.descricao ?? ''),
                quantidade: num(l.quantidade),
                padrao: numOuNulo(l.padrao),
                vinculo: txt(l.vinculo)
              })),
              foto: f
                ? {
                    id: String(f.id),
                    storage_bucket: txt(f.storage_bucket),
                    storage_key: txt(f.storage_key),
                    width: numOuNulo(f.width),
                    height: numOuNulo(f.height),
                    captured_at: txt(f.captured_at)
                  }
                : null,
              lat: numOuNulo(j.lat),
              lng: numOuNulo(j.lng),
              local_texto: txt(j.local_texto),
              corrigida_em: txt(j.corrigida_em),
              corrigida_por: txt(j.corrigida_por),
              origem: j.origem === 'web' ? 'web' : 'app',
              editada_em: txt(j.editada_em),
              editada_por: txt(j.editada_por)
            }
          : null
      }
    })
  }
}

const chave = (c: CategoriaEfetivo, d: string): string =>
  `${c}|${d.trim().toLocaleLowerCase('pt-BR')}`

/**
 * Padrão × lançado, linha a linha. Com jornada valem as linhas dela, cada uma com o padrão da época em que a equipe
 * abriu (o app manda todas as linhas do padrão, também as que ficaram em zero); a linha sem esse registro usa o
 * padrão de hoje. Sem jornada, o padrão de hoje com o lançado em zero. O item com padrão zero que a equipe não usou
 * no dia (a retroescavadeira da multifuncional que veio com a minicarregadeira) não aparece.
 */
export function comparar(e: EquipeDoDia): Comparacao[] {
  const padraoDeHoje = new Map<string, number>()
  for (const p of e.padrao)
    padraoDeHoje.set(
      chave(p.categoria, p.descricao),
      (padraoDeHoje.get(chave(p.categoria, p.descricao)) ?? 0) + p.quantidade
    )
  const out = new Map<string, Comparacao>()
  const somar = (c: CategoriaEfetivo, descricao: string, padrao: number, lancado: number): void => {
    const k = chave(c, descricao)
    const atual = out.get(k)
    if (atual) {
      atual.padrao += padrao
      atual.lancado += lancado
    } else out.set(k, { categoria: c, descricao, padrao, lancado })
  }
  if (e.jornada)
    for (const l of e.jornada.efetivo)
      somar(
        l.categoria,
        l.descricao,
        l.padrao ?? padraoDeHoje.get(chave(l.categoria, l.descricao)) ?? 0,
        l.quantidade
      )
  else for (const p of e.padrao) somar(p.categoria, p.descricao, p.quantidade, 0)
  return [...out.values()]
    .filter((c) => c.padrao > 0 || c.lancado > 0)
    .sort(
      (a, b) =>
        (a.categoria === b.categoria ? 0 : a.categoria === 'mao_de_obra' ? -1 : 1) ||
        a.descricao.localeCompare(b.descricao, 'pt-BR')
    )
}

export interface Totais {
  pessoas: number
  pessoasPadrao: number
  equipamentos: number
  equipamentosPadrao: number
}

/** Os totais de uma equipe: o lançado (zero sem jornada) e o padrão, por pessoas e equipamentos. */
export function totaisDaEquipe(e: EquipeDoDia): Totais {
  const t: Totais = { pessoas: 0, pessoasPadrao: 0, equipamentos: 0, equipamentosPadrao: 0 }
  for (const c of comparar(e)) {
    if (c.categoria === 'mao_de_obra') {
      t.pessoas += c.lancado
      t.pessoasPadrao += c.padrao
    } else {
      t.equipamentos += c.lancado
      t.equipamentosPadrao += c.padrao
    }
  }
  return t
}

/** As linhas em que a equipe veio com menos que o padrão. */
export function faltas(e: EquipeDoDia): Comparacao[] {
  if (!e.jornada) return []
  return comparar(e).filter((c) => c.lancado < c.padrao)
}

export function situacao(e: EquipeDoDia): Situacao {
  if (e.jornada) return faltas(e).length ? 'com_faltas' : 'completa'
  return e.lancamentos + e.demandas > 0 ? 'trabalhou_sem_abrir' : 'nao_abriu'
}

export interface ResumoDoDia {
  equipes: number
  abertas: number
  semAbertura: number
  trabalhouSemAbrir: number
  comFaltas: number
  /** só das equipes que abriram */
  pessoas: number
  pessoasPadrao: number
  equipamentos: number
  equipamentosPadrao: number
}

export function resumoDoDia(equipes: readonly EquipeDoDia[]): ResumoDoDia {
  const r: ResumoDoDia = {
    equipes: equipes.length,
    abertas: 0,
    semAbertura: 0,
    trabalhouSemAbrir: 0,
    comFaltas: 0,
    pessoas: 0,
    pessoasPadrao: 0,
    equipamentos: 0,
    equipamentosPadrao: 0
  }
  for (const e of equipes) {
    const s = situacao(e)
    if (!e.jornada) {
      r.semAbertura++
      if (s === 'trabalhou_sem_abrir') r.trabalhouSemAbrir++
      continue
    }
    r.abertas++
    if (s === 'com_faltas') r.comFaltas++
    const t = totaisDaEquipe(e)
    r.pessoas += t.pessoas
    r.pessoasPadrao += t.pessoasPadrao
    r.equipamentos += t.equipamentos
    r.equipamentosPadrao += t.equipamentosPadrao
  }
  return r
}

export interface FiltroJornadas {
  encarregado: string | null
  tipo: string | null
  situacao: FiltroSituacao | null
}

export const FILTRO_VAZIO: FiltroJornadas = { encarregado: null, tipo: null, situacao: null }

/** O valor do filtro de encarregado para a equipe sem encarregado. */
export const SEM_ENCARREGADO = '__sem__'

export function filtrar(equipes: readonly EquipeDoDia[], f: FiltroJornadas): EquipeDoDia[] {
  return equipes.filter((e) => {
    if (f.encarregado && (e.encarregado_id ?? SEM_ENCARREGADO) !== f.encarregado) return false
    if (f.tipo && e.tipo !== f.tipo) return false
    if (f.situacao) {
      const s = situacao(e)
      if (f.situacao === 'abriram' && !e.jornada) return false
      if (f.situacao === 'com_faltas' && s !== 'com_faltas') return false
      if (f.situacao === 'sem_abertura' && e.jornada) return false
    }
    return true
  })
}

/** As opções dos filtros de encarregado e de tipo, a partir das equipes do dia. */
export function opcoesDosFiltros(equipes: readonly EquipeDoDia[]): {
  encarregados: { valor: string; rotulo: string }[]
  tipos: { valor: string; rotulo: string }[]
} {
  const enc = new Map<string, string>()
  const tipos = new Set<string>()
  for (const e of equipes) {
    enc.set(e.encarregado_id ?? SEM_ENCARREGADO, e.encarregado ?? 'Sem encarregado')
    if (e.tipo) tipos.add(e.tipo)
  }
  const ordem = (a: { rotulo: string }, b: { rotulo: string }): number =>
    a.rotulo.localeCompare(b.rotulo, 'pt-BR')
  return {
    encarregados: [...enc].map(([valor, rotulo]) => ({ valor, rotulo })).sort(ordem),
    tipos: [...tipos].map((t) => ({ valor: t, rotulo: t })).sort(ordem)
  }
}

/** "8 de 10 pessoas", "completo"… o resumo curto do cartão. */
export function resumoDoEfetivo(e: EquipeDoDia): string {
  const t = totaisDaEquipe(e)
  const partes: string[] = []
  const pessoas = (n: number): string => (n === 1 ? 'pessoa' : 'pessoas')
  const equip = (n: number): string => (n === 1 ? 'equipamento' : 'equipamentos')
  if (!e.jornada) {
    if (t.pessoasPadrao) partes.push(`${t.pessoasPadrao} ${pessoas(t.pessoasPadrao)}`)
    if (t.equipamentosPadrao) partes.push(`${t.equipamentosPadrao} ${equip(t.equipamentosPadrao)}`)
    return partes.length ? `padrão: ${partes.join(' · ')}` : 'sem efetivo padrão'
  }
  if (t.pessoasPadrao && t.pessoas !== t.pessoasPadrao)
    partes.push(`${t.pessoas} de ${t.pessoasPadrao} ${pessoas(t.pessoasPadrao)}`)
  else partes.push(`${t.pessoas} ${pessoas(t.pessoas)}`)
  if (t.equipamentosPadrao && t.equipamentos !== t.equipamentosPadrao)
    partes.push(`${t.equipamentos} de ${t.equipamentosPadrao} ${equip(t.equipamentosPadrao)}`)
  else if (t.equipamentos) partes.push(`${t.equipamentos} ${equip(t.equipamentos)}`)
  return partes.join(' · ')
}

/** "Roçador 6 (padrão 8)": as faltas em texto curto. */
export function textoDasFaltas(e: EquipeDoDia): string | null {
  const f = faltas(e)
  if (!f.length) return null
  return f.map((c) => `${c.descricao} ${c.lancado} (padrão ${c.padrao})`).join(' · ')
}

/** O dia da semana e a data: "ter 15/12/2026". */
export function rotuloDoDia(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number)
  if (!a || !m || !d) return iso
  const dia = new Date(Date.UTC(a, m - 1, d))
  const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][dia.getUTCDay()]
  return `${semana} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}`
}

// ─── o escritório lança ou edita a jornada ───────────────────────────────────────────────────────────────────

/** Uma linha do efetivo no formulário do escritório: a quantidade é o texto do campo (máscara de inteiro). */
export interface LinhaEdicao {
  chave: string
  categoria: CategoriaEfetivo
  descricao: string
  quantidade: string
  /** o padrão da linha (do tipo de equipe); null na linha incluída à mão */
  padrao: number | null
  vinculo: string | null
  /** incluída à mão (fora do padrão): o nome é editável e a linha pode sair */
  extra: boolean
}

export interface FormJornada {
  hora: string
  local: string
  efetivo: LinhaEdicao[]
}

let seq = 0
const novaChave = (): string => `l${++seq}`

/** A linha incluída à mão, em branco. */
export function linhaExtra(categoria: CategoriaEfetivo): LinhaEdicao {
  return {
    chave: novaChave(),
    categoria,
    descricao: '',
    quantidade: '1',
    padrao: null,
    vinculo: null,
    extra: true
  }
}

/**
 * O formulário de partida: a jornada como está (as linhas dela, com o padrão da época; a linha fora do padrão de hoje
 * fica editável) ou, para lançar, o padrão de hoje com a quantidade cheia (ninguém faltou), como o app propõe.
 */
export function formParaEditar(e: EquipeDoDia, horaAgora: string): FormJornada {
  const doPadrao = new Map(e.padrao.map((p) => [chave(p.categoria, p.descricao), p]))
  if (e.jornada)
    return {
      hora: e.jornada.hora,
      local: e.jornada.local_texto ?? '',
      efetivo: e.jornada.efetivo.map((l) => {
        const p = doPadrao.get(chave(l.categoria, l.descricao))
        return {
          chave: novaChave(),
          categoria: l.categoria,
          descricao: l.descricao,
          quantidade: String(l.quantidade),
          padrao: l.padrao ?? p?.quantidade ?? null,
          vinculo: l.vinculo,
          extra: !p && l.padrao == null
        }
      })
    }
  return {
    hora: horaAgora,
    local: '',
    efetivo: e.padrao.map((p) => ({
      chave: novaChave(),
      categoria: p.categoria,
      descricao: p.descricao,
      quantidade: String(p.quantidade),
      padrao: p.quantidade,
      vinculo: p.vinculo,
      extra: false
    }))
  }
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Os erros do formulário, por campo: `hora`, `efetivo` (o efetivo todo) e `linha:<chave>` (a linha). `agora` é a
 * hora de agora quando o dia é hoje (a abertura não pode ser depois dela).
 */
export function validarJornada(f: FormJornada, agora: string | null): Record<string, string> {
  const erros: Record<string, string> = {}
  if (!f.hora) erros.hora = 'Informe a hora da abertura'
  else if (!HORA.test(f.hora)) erros.hora = 'Use a hora no formato 07:30'
  else if (agora && f.hora > agora) erros.hora = 'A hora da abertura ainda não chegou'
  if (!f.efetivo.length) erros.efetivo = 'Inclua ao menos uma função ou um equipamento'
  const vistas = new Set<string>()
  for (const l of f.efetivo) {
    const nome = l.descricao.trim()
    const q = Number(l.quantidade)
    if (!nome) erros[`linha:${l.chave}`] = 'Informe o nome'
    else if (vistas.has(chave(l.categoria, nome))) erros[`linha:${l.chave}`] = 'Já está na lista'
    else if (l.quantidade === '' || !Number.isInteger(q) || q < 0 || q > 999)
      erros[`linha:${l.chave}`] = 'Quantidade de 0 a 999'
    if (nome) vistas.add(chave(l.categoria, nome))
  }
  return erros
}

/** O formulário como `jornada_salvar` recebe (sem a foto, que sobe antes). */
export function paraEnvio(
  f: FormJornada,
  equipeId: string,
  data: string
): {
  equipe_id: string
  data: string
  hora: string
  local_texto: string
  efetivo: {
    categoria: CategoriaEfetivo
    descricao: string
    quantidade: number
    padrao: number | null
    vinculo: string | null
  }[]
} {
  return {
    equipe_id: equipeId,
    data,
    hora: f.hora,
    local_texto: f.local.trim(),
    efetivo: f.efetivo.map((l) => ({
      categoria: l.categoria,
      descricao: l.descricao.trim(),
      quantidade: Number(l.quantidade),
      padrao: l.padrao,
      vinculo: l.vinculo
    }))
  }
}

/** Mudou algo em relação à partida? (para a pergunta ao fechar) */
export function formMudou(a: FormJornada, b: FormJornada): boolean {
  const plano = (f: FormJornada): string =>
    JSON.stringify([
      f.hora,
      f.local.trim(),
      f.efetivo.map((l) => [l.categoria, l.descricao.trim(), l.quantidade])
    ])
  return plano(a) !== plano(b)
}

// ─── o histórico da jornada ──────────────────────────────────────────────────────────────────────────────────

export type AcaoHistorico = 'aberta' | 'corrigida' | 'lancada' | 'editada' | 'excluida'

export const ROTULO_ACAO: Record<AcaoHistorico, string> = {
  aberta: 'Abriu no app',
  corrigida: 'Corrigiu no app',
  lancada: 'Lançou pelo escritório',
  editada: 'Editou pelo escritório',
  excluida: 'Excluiu'
}

interface EstadoHistorico {
  aberta_em: string | null
  efetivo: LinhaJornada[]
  foto_app_uuid: string | null
  local_texto: string | null
}

export interface MudancaJornada {
  acao: AcaoHistorico
  origem: 'app' | 'web'
  por: string | null
  em: string
  antes: EstadoHistorico | null
  depois: EstadoHistorico | null
}

const estado = (v: unknown): EstadoHistorico | null => {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  return {
    aberta_em: txt(r.aberta_em),
    efetivo: lista(r.efetivo).map((l) => ({
      categoria: categoria(l.categoria),
      descricao: String(l.descricao ?? ''),
      quantidade: num(l.quantidade),
      padrao: numOuNulo(l.padrao),
      vinculo: txt(l.vinculo)
    })),
    foto_app_uuid: txt(r.foto_app_uuid),
    local_texto: txt(r.local_texto)
  }
}

const ACOES: AcaoHistorico[] = ['aberta', 'corrigida', 'lancada', 'editada', 'excluida']

export function lerHistorico(linhas: unknown): MudancaJornada[] {
  return lista(linhas).map((h) => ({
    acao: ACOES.includes(h.acao as AcaoHistorico) ? (h.acao as AcaoHistorico) : 'editada',
    origem: h.origem === 'web' ? 'web' : 'app',
    por: txt(h.por_nome),
    em: String(h.em ?? ''),
    antes: estado(h.antes),
    depois: estado(h.depois)
  }))
}

/** "07:12" no fuso da obra. */
export function horaDoInstante(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(d)
}

/** O que mudou, em texto curto: "Roçador 8 → 6 · hora 07:12 → 07:30 · local · foto". */
export function resumoDaMudanca(m: MudancaJornada): string {
  if (!m.antes || !m.depois) return ''
  const partes: string[] = []
  const qtd = (e: EstadoHistorico): Map<string, { descricao: string; q: number }> => {
    const out = new Map<string, { descricao: string; q: number }>()
    for (const l of e.efetivo) {
      const k = chave(l.categoria, l.descricao)
      out.set(k, { descricao: l.descricao, q: (out.get(k)?.q ?? 0) + l.quantidade })
    }
    return out
  }
  const a = qtd(m.antes)
  const d = qtd(m.depois)
  for (const k of new Set([...a.keys(), ...d.keys()])) {
    const x = a.get(k)
    const y = d.get(k)
    if ((x?.q ?? 0) !== (y?.q ?? 0))
      partes.push(`${(y ?? x)!.descricao} ${x?.q ?? 0} → ${y?.q ?? 0}`)
  }
  const ha = horaDoInstante(m.antes.aberta_em)
  const hd = horaDoInstante(m.depois.aberta_em)
  if (ha !== hd) partes.push(`hora ${ha} → ${hd}`)
  if ((m.antes.local_texto ?? '') !== (m.depois.local_texto ?? '')) partes.push('local')
  if (m.antes.foto_app_uuid !== m.depois.foto_app_uuid)
    partes.push(m.depois.foto_app_uuid ? 'foto' : 'foto removida')
  return partes.join(' · ')
}
