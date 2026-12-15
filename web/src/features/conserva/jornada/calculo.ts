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
              corrigida_por: txt(j.corrigida_por)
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
 * padrão de hoje. Sem jornada, o padrão de hoje com o lançado em zero.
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
  return [...out.values()].sort(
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
