/**
 * Planilha do organograma da conserva: uma linha por equipe com o tipo, o número, o encarregado, o fiscal, o
 * equipamento do fiscal, as atividades (uma por linha, nas linhas de baixo) e o contrato. Linha só com o fiscal e o
 * equipamento é mais um fiscal da equipe de cima; linha só com o encarregado, no fim, é um encarregado sem equipe.
 *
 * Aqui fica a leitura (de uma grade de textos) e a prévia: o que já existe na obra e o que vai nascer. Sem React nem
 * Supabase.
 */
import type { FrenteExecutor, FrenteLayout } from '@/types/conserva'
import type { ModoMedicao } from '@/lib/medida/calculo'

export interface AtividadeLida {
  descricao: string
  unidade: string
}

export interface EquipeLida {
  /** o nome do tipo de equipe como está na planilha (CAPINA QUIMICA) */
  tipo: string
  /** 01, 02… */
  numero: string
  /** tipo + número */
  nome: string
  encarregado: string
  contrato: string
  base: string
  fiscais: { nome: string; equipamento: string | null }[]
}

export interface PlanilhaOrganograma {
  tipos: { nome: string; atividades: AtividadeLida[] }[]
  equipes: EquipeLida[]
  /** todos os encarregados: os das equipes e os da lista do fim, na ordem em que aparecem */
  encarregados: string[]
  contratos: string[]
  avisos: string[]
}

/** O texto normalizado, para comparar nomes: sem acento, minúsculo, um espaço só. */
export const chave = (s: string): string =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const limpa = (s: unknown): string =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()

type Coluna =
  | 'tipo'
  | 'numero'
  | 'encarregado'
  | 'fiscal'
  | 'equipamento'
  | 'atividade'
  | 'unidade'
  | 'contrato'
  | 'base'

function colunaDoCabecalho(texto: string): Coluna | null {
  const k = chave(texto)
  if (!k) return null
  if (k === 'equipe' || k === 'tipo' || k === 'tipo de equipe') return 'tipo'
  if (k.startsWith('numera') || k === 'numero' || k === 'n') return 'numero'
  if (k.startsWith('encarregado')) return 'encarregado'
  if (k.startsWith('fiscal')) return 'fiscal'
  if (k.includes('equipamento')) return 'equipamento'
  if (k.startsWith('atividade') || k.startsWith('servico')) return 'atividade'
  if (k.startsWith('unidade')) return 'unidade'
  if (k.startsWith('contrato')) return 'contrato'
  if (k === 'base') return 'base'
  return null
}

/** A linha de cabeçalho (até a 10ª) e a coluna de cada campo; null quando não acha equipe, encarregado e fiscal. */
export function acharCabecalho(
  linhas: string[][]
): { linha: number; col: Partial<Record<Coluna, number>> } | null {
  for (let r = 0; r < Math.min(linhas.length, 10); r++) {
    const col: Partial<Record<Coluna, number>> = {}
    linhas[r].forEach((t, c) => {
      const k = colunaDoCabecalho(t)
      if (k && col[k] == null) col[k] = c
    })
    if (col.tipo != null && col.encarregado != null && col.fiscal != null) return { linha: r, col }
  }
  return null
}

/** Lê a grade da aba do organograma. */
export function lerOrganograma(linhas: string[][]): PlanilhaOrganograma {
  const cab = acharCabecalho(linhas)
  const r: PlanilhaOrganograma = {
    tipos: [],
    equipes: [],
    encarregados: [],
    contratos: [],
    avisos: []
  }
  if (!cab) {
    r.avisos.push('A planilha não tem o cabeçalho com Equipe, Encarregado e Fiscal.')
    return r
  }
  const v = (l: string[], c: Coluna): string => (cab.col[c] == null ? '' : limpa(l[cab.col[c]!]))
  const tipos = new Map<string, { nome: string; atividades: AtividadeLida[] }>()
  const encarregados = new Map<string, string>()
  const contratos = new Map<string, string>()
  const nomes = new Set<string>()
  let atual: EquipeLida | null = null

  const addAtividade = (tipo: string, descricao: string, unidade: string): void => {
    const t = tipos.get(chave(tipo))
    if (!t || !descricao) return
    if (!t.atividades.some((a) => chave(a.descricao) === chave(descricao)))
      t.atividades.push({ descricao, unidade })
  }

  // a célula mesclada (fiscal de várias linhas) repete o valor em cada linha: o mesmo fiscal entra uma vez
  const addFiscal = (eq: EquipeLida, nome: string, equipamento: string | null): void => {
    if (!nome) return
    if (
      !eq.fiscais.some(
        (f) => chave(f.nome) === chave(nome) && (f.equipamento ?? '') === (equipamento ?? '')
      )
    )
      eq.fiscais.push({ nome, equipamento })
  }

  for (let i = cab.linha + 1; i < linhas.length; i++) {
    const l = linhas[i]
    const tipo = v(l, 'tipo')
    const fiscal = v(l, 'fiscal')
    const atividade = v(l, 'atividade')
    const enc = v(l, 'encarregado')
    const equipamento = v(l, 'equipamento') || null
    if (tipo) {
      const numero = v(l, 'numero').replace(/^(\d)$/, '0$1')
      const nome = limpa(`${tipo} ${numero}`)
      if (atual && chave(atual.nome) === chave(nome)) {
        // a equipe e o número em células mescladas: a linha continua a equipe de cima
        addFiscal(atual, fiscal, equipamento)
        addAtividade(atual.tipo, atividade, v(l, 'unidade'))
        continue
      }
      if (!tipos.has(chave(tipo))) tipos.set(chave(tipo), { nome: tipo, atividades: [] })
      if (nomes.has(chave(nome))) {
        r.avisos.push(
          `A equipe ${nome} aparece mais de uma vez: ficou a primeira (linha ${i + 1}).`
        )
        atual = null
        continue
      }
      nomes.add(chave(nome))
      const contrato = v(l, 'contrato')
      if (!enc) r.avisos.push(`A equipe ${nome} está sem encarregado (linha ${i + 1}).`)
      if (!contrato) r.avisos.push(`A equipe ${nome} está sem contrato (linha ${i + 1}).`)
      if (enc && !encarregados.has(chave(enc))) encarregados.set(chave(enc), enc)
      if (contrato && !contratos.has(chave(contrato))) contratos.set(chave(contrato), contrato)
      atual = { tipo, numero, nome, encarregado: enc, contrato, base: v(l, 'base'), fiscais: [] }
      r.equipes.push(atual)
      addFiscal(atual, fiscal, equipamento)
      addAtividade(tipo, atividade, v(l, 'unidade'))
    } else if (atual && (fiscal || atividade)) {
      addFiscal(atual, fiscal, equipamento)
      addAtividade(atual.tipo, atividade, v(l, 'unidade'))
    } else if (enc && !fiscal && !atividade) {
      // a lista dos encarregados no fim
      if (!encarregados.has(chave(enc))) encarregados.set(chave(enc), enc)
      atual = null
    }
  }
  r.tipos = [...tipos.values()]
  r.encarregados = [...encarregados.values()]
  r.contratos = [...contratos.values()]
  if (!r.equipes.length) r.avisos.push('Nenhuma equipe lida: confira se a aba é a do organograma.')
  return r
}

// ── Forma de medir e de lançar a partir das unidades ─────────────────────────────────────────────────────────

/** A forma de medir e o fator que levam a medida à unidade do serviço. */
export function medidaDaUnidade(unidade: string): {
  modo: ModoMedicao
  fator: number
  unidade: string
} {
  const u = chave(unidade).replace(/ /g, '')
  const un = limpa(unidade) || 'un'
  if (u === 'm2' || unidade.includes('²'))
    return { modo: 'extensao_largura', fator: 1, unidade: 'm²' }
  if (u === 'm3' || unidade.includes('³')) return { modo: 'dimensoes', fator: 1, unidade: 'm³' }
  if (u === 'ha') return { modo: 'extensao_largura', fator: 0.0001, unidade: 'ha' }
  if (u === 'km') return { modo: 'extensao', fator: 0.001, unidade: 'km' }
  if (u === 'm' || u === 'ml') return { modo: 'extensao', fator: 1, unidade: 'm' }
  if (u === 't' || u === 'ton') return { modo: 'dimensoes', fator: 2.4, unidade: 't' }
  if (u === 'un' || u === 'und' || u === 'unid')
    return { modo: 'contagem', fator: 1, unidade: 'un' }
  return { modo: 'quantidade', fator: 1, unidade: un }
}

/** O desenho do lançamento do tipo, pelas unidades das atividades e por ter equipamento por fiscal. */
export function lancamentoDoTipo(
  atividades: AtividadeLida[],
  temEquipamento: boolean
): { layout: FrenteLayout; executor: FrenteExecutor } {
  const us = new Set(atividades.map((a) => medidaDaUnidade(a.unidade).unidade))
  const so = (u: string): boolean => us.size === 1 && us.has(u)
  if (temEquipamento && so('ha')) return { layout: 'area_lado', executor: 'equipamento' }
  if (so('ha')) return { layout: 'area_tres_lados', executor: 'equipe' }
  if (so('km') || so('m')) return { layout: 'extensao', executor: 'equipe' }
  if (so('t')) return { layout: 'dimensoes', executor: 'equipe' }
  return { layout: 'contagem', executor: 'equipe' }
}

// ── Prévia: o que já existe e o que nasce ────────────────────────────────────────────────────────────────────

export interface Existentes {
  contratos: { id: string; numero: string; nome: string | null }[]
  /** apelidos: os nomes com que o serviço aparece nos pacotes dos tipos (o rótulo do pacote) */
  servicos: { id: string; descricao: string; unidade: string | null; apelidos?: string[] }[]
  frentes: { id: string; nome: string; ativa: boolean }[]
  encarregados: { id: string; nome: string; ativo: boolean }[]
  equipes: { id: string; nome: string; ativo: boolean }[]
  equipamentos: { id: string; apelido: string }[]
}

/** id do que já existe; null = cria */
export interface ItemPrevia {
  ref: string
  nome: string
  id: string | null
}

export interface Previa {
  contratos: (ItemPrevia & { numero: string })[]
  servicos: (ItemPrevia & { unidade: string; modo: ModoMedicao; fator: number })[]
  tipos: (ItemPrevia & { layout: FrenteLayout; executor: FrenteExecutor; servicos: string[] })[]
  encarregados: ItemPrevia[]
  equipes: (ItemPrevia & {
    tipo: string
    contrato: string
    encarregado: string
    base: string
    fiscais: { nome: string; equipamento: string | null }[]
    /** apelidos dos equipamentos que a obra não tem */
    semEquipamento: string[]
  })[]
  /** frentes ativas que não viraram tipo: saem do lançamento (os lançamentos delas ficam) */
  desativar: string[]
}

/** O número do contrato (010/2026 - CONSERVA → 10). */
const numeroDoContrato = (s: string): number | null => {
  const m = /\d+/.exec(s)
  return m ? Number(m[0]) : null
}

export function sugerirContrato(texto: string, contratos: Existentes['contratos']): string | null {
  const n = numeroDoContrato(texto)
  const porNumero = contratos.filter((c) => n != null && numeroDoContrato(c.numero) === n)
  if (porNumero.length === 1) return porNumero[0].id
  return (
    contratos.find((c) => chave(c.numero) === chave(texto) || chave(c.nome ?? '') === chave(texto))
      ?.id ?? null
  )
}

export function sugerirPorNome<T extends { id: string }>(
  nome: string,
  itens: T[],
  nomeDe: (x: T) => string
): string | null {
  return itens.find((x) => chave(nomeDe(x)) === chave(nome))?.id ?? null
}

/**
 * O serviço da obra para a atividade: pelo nome do serviço e, sem ele, pelo nome com que o serviço aparece no pacote
 * de um tipo (EXECUÇÃO DE REMENDO SUPERFICIAL → o serviço de recomposição superficial com esse rótulo). O apelido só
 * vale quando aponta para um serviço só.
 */
export function sugerirServico(descricao: string, servicos: Existentes['servicos']): string | null {
  const exato = sugerirPorNome(descricao, servicos, (s) => s.descricao)
  if (exato) return exato
  const k = chave(descricao)
  const ids = new Set(
    servicos.filter((s) => (s.apelidos ?? []).some((a) => chave(a) === k)).map((s) => s.id)
  )
  return ids.size === 1 ? [...ids][0] : null
}

const PALAVRAS_VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'rv'])
const palavras = (s: string): string[] =>
  chave(s)
    .split(' ')
    .filter((p) => p.length > 1 && !PALAVRAS_VAZIAS.has(p))

/** O encarregado da obra cujo nome tem todas as palavras do nome da planilha (DIEGO DOURADO → Diego da Silva Dourado). */
export function sugerirEncarregado(
  nome: string,
  encarregados: Existentes['encarregados']
): string | null {
  const exato = sugerirPorNome(nome, encarregados, (e) => e.nome.replace(/^\s*rv\s*-\s*/i, ''))
  if (exato) return exato
  const ps = palavras(nome)
  if (!ps.length) return null
  const cands = encarregados.filter((e) => {
    const pe = new Set(palavras(e.nome))
    return ps.every((p) => pe.has(p))
  })
  const ativos = cands.filter((c) => c.ativo)
  if (ativos.length === 1) return ativos[0].id
  return cands.length === 1 ? cands[0].id : null
}

/**
 * A equipe da obra com o mesmo número e o nome que começa como uma palavra do tipo (ROÇADA MECANIZADA 01 → Mec 01,
 * MULTIFUNCIONAL 02 → Multi 02). Cada equipe da obra serve uma vez, na ordem da planilha.
 */
export function sugerirEquipes(
  equipes: Pick<EquipeLida, 'tipo' | 'numero' | 'nome'>[],
  existentes: Existentes['equipes']
): (string | null)[] {
  const usadas = new Set<string>()
  const r: (string | null)[] = equipes.map((q) => {
    const id = sugerirPorNome(q.nome, existentes, (e) => e.nome)
    if (id) usadas.add(id)
    return id
  })
  equipes.forEach((q, i) => {
    if (r[i]) return
    const num = Number(q.numero)
    const pt = palavras(q.tipo)
    const cand = existentes.filter((e) => {
      if (usadas.has(e.id)) return false
      const m = /^(.*?)\s*(\d+)\s*$/.exec(e.nome)
      if (!m || Number(m[2]) !== num) return false
      const pe = palavras(m[1])
      return pe.length > 0 && pe.every((p) => pt.some((t) => t.startsWith(p)))
    })
    if (cand.length >= 1) {
      r[i] = cand[0].id
      usadas.add(cand[0].id)
    }
  })
  return r
}

/** Monta a prévia da planilha contra o que a obra já tem. */
export function montarPrevia(p: PlanilhaOrganograma, ex: Existentes): Previa {
  const apelidos = new Set(ex.equipamentos.map((e) => chave(e.apelido)))
  const contratos = p.contratos.map((t) => ({
    ref: chave(t),
    nome: t,
    numero: (/^[\d/.-]+/.exec(t)?.[0] ?? t).replace(/[\s-]+$/, ''),
    id: sugerirContrato(t, ex.contratos)
  }))
  const servicos: Previa['servicos'] = []
  for (const t of p.tipos)
    for (const a of t.atividades) {
      if (servicos.some((s) => s.ref === chave(a.descricao))) continue
      const m = medidaDaUnidade(a.unidade)
      servicos.push({
        ref: chave(a.descricao),
        nome: a.descricao,
        unidade: m.unidade,
        modo: m.modo,
        fator: m.fator,
        id: sugerirServico(a.descricao, ex.servicos)
      })
    }
  const tipos: Previa['tipos'] = p.tipos.map((t) => {
    const temEquipamento = p.equipes.some(
      (q) => chave(q.tipo) === chave(t.nome) && q.fiscais.some((f) => f.equipamento)
    )
    return {
      ref: chave(t.nome),
      nome: t.nome,
      id: sugerirPorNome(t.nome, ex.frentes, (f) => f.nome),
      ...lancamentoDoTipo(t.atividades, temEquipamento),
      servicos: t.atividades.map((a) => chave(a.descricao))
    }
  })
  const encarregados = p.encarregados.map((n) => ({
    ref: chave(n),
    nome: n,
    id: sugerirEncarregado(n, ex.encarregados)
  }))
  const ids = sugerirEquipes(p.equipes, ex.equipes)
  const equipes: Previa['equipes'] = p.equipes.map((q, i) => ({
    ref: chave(q.nome),
    nome: q.nome,
    id: ids[i],
    tipo: chave(q.tipo),
    contrato: chave(q.contrato),
    encarregado: chave(q.encarregado),
    base: q.base,
    fiscais: q.fiscais,
    semEquipamento: q.fiscais
      .map((f) => f.equipamento)
      .filter((e): e is string => !!e && !apelidos.has(chave(e)))
  }))
  return {
    contratos,
    servicos,
    tipos,
    encarregados,
    equipes,
    desativar: frentesADesativar(tipos, ex.frentes)
  }
}

/** As frentes ativas que nenhum tipo da prévia usa. */
export function frentesADesativar(
  tipos: Pick<ItemPrevia, 'id'>[],
  frentes: Existentes['frentes']
): string[] {
  const usadas = new Set(tipos.map((t) => t.id).filter(Boolean))
  return frentes.filter((f) => f.ativa && !usadas.has(f.id)).map((f) => f.id)
}

/** O que a função do banco recebe (conserva_organograma_importar). */
export function payloadDaPrevia(p: Previa): Record<string, unknown> {
  return {
    contratos: p.contratos.map((c) => ({ ref: c.ref, id: c.id, numero: c.numero, nome: c.nome })),
    servicos: p.servicos.map((s) => ({
      ref: s.ref,
      id: s.id,
      descricao: s.nome,
      unidade: s.unidade,
      modo_medicao: s.modo,
      medida_fator: s.fator
    })),
    tipos: p.tipos.map((t) => ({
      ref: t.ref,
      id: t.id,
      nome: t.nome,
      layout: t.layout,
      executor: t.executor,
      servicos: t.servicos
    })),
    encarregados: p.encarregados.map((e) => ({ ref: e.ref, id: e.id, nome: e.nome })),
    equipes: p.equipes.map((q) => ({
      id: q.id,
      nome: q.nome,
      tipo: q.tipo,
      contrato: q.contrato,
      encarregado: q.encarregado,
      base: q.base || null,
      fiscais: q.fiscais.map((f) => ({ nome: f.nome, equipamento: f.equipamento }))
    })),
    desativar_tipos: p.desativar
  }
}
