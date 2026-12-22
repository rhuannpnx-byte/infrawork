/**
 * Fila de gravação da grade do indireto analítico (a composição mês a mês).
 *
 * A tela mostra a grade local; cada mudança entra na fila (por linha, por grupo e por mês) e, depois de uma pausa
 * curta na digitação, vai ao banco numa chamada só de `indireto_grade_salvar` em modo "mesclar", com a versão lida
 * (`rev`). Uma gravação por vez: o que muda enquanto uma está a caminho vai na seguinte, já com a versão nova. Se o
 * banco responde que a versão é antiga (outra pessoa ou outra aba gravou), ou se a gravação falha, a fila é
 * descartada e a grade é relida do banco: a tela nunca fica mostrando o que não está gravado.
 *
 * A linha e o grupo são identificados pelo id que a própria tela gera ao criar (o banco grava com esse id): a mesma
 * linha do cadastro pode aparecer em mais de um grupo.
 *
 * Linha calculada pelo efetivo (regra): as quantidades são do banco, que não aceita "qtd" nela. A tela calcula as
 * mesmas quantidades (com o efetivo que o item usa) só para mostrar na hora; a célula dela não é digitada.
 *
 * Fica fora do React para a regra ser testada sozinha; `useEdicaoGradeIndireto` liga a fila à tela.
 */
import type { GradeIndireto, GrupoIndireto, InsumoIndireto } from '@/lib/indireto/grade'
import { idsDoGrupo } from '@/lib/indireto/grade'
import { MAX_MESES } from '@/lib/indireto/meses'
import type { GrupoGradeEnvio, InsumoGradeEnvio, RespostaGrade } from '../hooks/indireto'

export interface MudancaCelula {
  insumoId: string
  mes: number
  /** `null` ou zero apaga a célula */
  valor: number | null
}

/**
 * Linha nova: do cadastro (`recurso_id`) ou avulsa (`recurso_id: null`, com `nome` = descrição, unidade e preço
 * próprios).
 */
export type LinhaNova = Pick<
  InsumoIndireto,
  'recurso_id' | 'codigo' | 'nome' | 'grupo' | 'unidade' | 'preco'
> & {
  grupo_id: string | null
  qtd?: Record<string, number>
  /** linha calculada pelo efetivo: `qtd` traz as quantidades que o banco vai calcular (só para a tela) */
  regra?: InsumoIndireto['regra']
  regra_param?: InsumoIndireto['regra_param']
}

/** O que se edita na linha avulsa (a do cadastro só muda a observação). */
export interface EdicaoLinha {
  nome?: string
  unidade?: string
  preco?: number | null
  observacao?: string | null
}

export interface EnvioGrade {
  rev: number
  modo: 'mesclar'
  meses?: number
  grupos?: GrupoGradeEnvio[]
  insumos: InsumoGradeEnvio[]
}

export interface DepsFila {
  /** grava no banco (`indireto_grade_salvar`); exceção = falha */
  salvar: (dados: EnvioGrade) => Promise<RespostaGrade>
  /** relê a grade e a versão do banco */
  reler: () => Promise<{ grade: GradeIndireto; rev: number } | null>
  /** a grade mudou: a tela redesenha */
  publicar: (g: GradeIndireto) => void
  /** há mudança na fila ou a caminho */
  ocupado: (sim: boolean) => void
  /** a gravação falhou (`erro`) ou a versão era antiga (`desatualizado`); `null` quando uma gravação deu certo */
  aviso: (a: { erro: unknown } | { desatualizado: true } | null) => void
}

interface PendenteLinha {
  /** campos da linha que vão no envio (na linha nova, todos os que a criam) */
  campos: Omit<InsumoGradeEnvio, 'insumo_id' | 'qtd' | 'remover'>
  /** mês → quantidade; `null` apaga a célula */
  qtd: Record<string, number | null>
  remover?: boolean
}

interface PendenteGrupo {
  campos: Omit<GrupoGradeEnvio, 'id' | 'remover'>
  remover?: boolean
}

/** A célula guarda até 6 casas, como a coluna do banco. */
export const seisCasas = (v: number): number => Math.round(v * 1_000_000) / 1_000_000

const novoId = (): string => crypto.randomUUID()

export interface FilaGrade {
  /** liga (ou troca) o que a fila usa para gravar, reler e avisar a tela */
  ligar: (deps: DepsFila) => void
  grade: () => GradeIndireto | null
  rev: () => number
  /** grade lida do banco: entra só com a fila vazia e se não for mais velha que a da tela */
  receber: (g: GradeIndireto, rev: number) => void
  setCelulas: (mudancas: MudancaCelula[]) => void
  /** cria a linha (no fim do grupo) e devolve o id dela */
  adicionar: (linha: LinhaNova) => string
  editarLinha: (insumoId: string, edicao: EdicaoLinha) => void
  /**
   * Põe, muda ou tira (`regra: null`) a regra da linha. `qtd` são as quantidades que o banco vai calcular (com o
   * efetivo que o item usa), para a tela; ao tirar a regra, as quantidades ficam como estão.
   */
  definirRegra: (
    insumoId: string,
    regra: InsumoIndireto['regra'],
    param: InsumoIndireto['regra_param'],
    qtd?: Record<string, number>
  ) => void
  /** leva a linha para o fim de outro grupo (`null` = sem grupo) */
  moverLinha: (insumoId: string, grupoId: string | null) => void
  /** nova ordem das linhas de um grupo (os ids na ordem da tela) */
  ordenarLinhas: (ids: string[]) => void
  remover: (insumoId: string) => void
  /** cria o grupo (ou o subgrupo, com `parent_id`) no fim e devolve o id */
  criarGrupo: (g: { nome: string; parent_id?: string | null }) => string
  renomearGrupo: (id: string, nome: string) => void
  /** nova ordem dos grupos irmãos (os ids na ordem da tela) */
  ordenarGrupos: (ids: string[]) => void
  /** remove o grupo com os subgrupos e as linhas */
  removerGrupo: (id: string) => void
  setMeses: (n: number) => void
  /** grava o que está na fila (sem esperar a pausa) */
  gravar: () => Promise<void>
  /** grava a fila, espera terminar e devolve a versão atual */
  gravarAgora: () => Promise<number>
  /** descarta a fila e relê do banco */
  recarregar: () => Promise<void>
  /** há mudança na fila ou a caminho */
  ocupada: () => boolean
}

export function criarFilaGrade(inicial: DepsFila | null = null, esperaMs = 700): FilaGrade {
  let ligada = inicial
  const deps = (): DepsFila => {
    if (!ligada) throw new Error('A grade ainda não está pronta.')
    return ligada
  }
  let atual: GradeIndireto | null = null
  let rev = 0
  let pend = new Map<string, PendenteLinha>()
  let pendGrupos = new Map<string, PendenteGrupo>()
  /** linhas e grupos criados na fila e ainda não enviados: sair antes de gravar não vai ao banco */
  let novas = new Set<string>()
  let novosGrupos = new Set<string>()
  let mesesPend: number | null = null
  let emVoo: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const temFila = (): boolean => pend.size > 0 || pendGrupos.size > 0 || mesesPend !== null
  const publicar = (g: GradeIndireto): void => {
    atual = g
    deps().publicar(g)
  }
  const limparTimer = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const agendar = (): void => {
    deps().ocupado(true)
    limparTimer()
    timer = setTimeout(() => void gravar(), esperaMs)
  }
  const linha = (id: string): PendenteLinha => {
    const p = pend.get(id) ?? { campos: {}, qtd: {} }
    pend.set(id, p)
    return p
  }
  const grupoPend = (id: string): PendenteGrupo => {
    const p = pendGrupos.get(id) ?? { campos: {} }
    pendGrupos.set(id, p)
    return p
  }
  const gruposDe = (g: GradeIndireto): GrupoIndireto[] => g.grupos ?? []
  const proximaOrdem = <T extends { ordem: number }>(xs: T[]): number =>
    xs.reduce((m, x) => Math.max(m, x.ordem), -1) + 1

  async function recarregar(): Promise<void> {
    pend = new Map()
    pendGrupos = new Map()
    novas = new Set()
    novosGrupos = new Set()
    mesesPend = null
    limparTimer()
    const r = await deps().reler()
    if (r) {
      rev = r.rev
      publicar(r.grade)
    }
    if (!emVoo) deps().ocupado(false)
  }

  async function gravar(): Promise<void> {
    limparTimer()
    // uma gravação por vez: a fila que se formou enquanto isso vai na próxima
    while (emVoo) await emVoo
    if (!temFila()) {
      deps().ocupado(false)
      return
    }
    const grupos: GrupoGradeEnvio[] = [...pendGrupos].map(([id, p]) =>
      p.remover ? { id, remover: true } : { id, ...p.campos }
    )
    const insumos: InsumoGradeEnvio[] = [...pend].map(([insumo_id, p]) =>
      p.remover ? { insumo_id, remover: true } : { insumo_id, ...p.campos, qtd: p.qtd }
    )
    const meses = mesesPend
    pend = new Map()
    pendGrupos = new Map()
    novas = new Set()
    novosGrupos = new Set()
    mesesPend = null
    let reler = false
    const voo = (async () => {
      try {
        const r = await deps().salvar({
          rev,
          modo: 'mesclar',
          ...(meses !== null ? { meses } : {}),
          ...(grupos.length > 0 ? { grupos } : {}),
          insumos
        })
        if (r.ok) {
          rev = r.rev
          deps().aviso(null)
        } else {
          deps().aviso({ desatualizado: true })
          reler = true
        }
      } catch (erro) {
        deps().aviso({ erro })
        reler = true
      }
    })()
    emVoo = voo
    await voo
    emVoo = null
    if (reler) await recarregar()
    else if (temFila()) agendar()
    else deps().ocupado(false)
  }

  function removerLinhaDaFila(id: string): void {
    if (novas.has(id)) {
      novas.delete(id)
      pend.delete(id)
    } else pend.set(id, { campos: {}, qtd: {}, remover: true })
  }

  return {
    ligar(d) {
      ligada = d
    },
    grade: () => atual,
    rev: () => rev,
    receber(g, r) {
      if (atual && (temFila() || emVoo || r < rev)) return
      rev = r
      publicar(g)
    },
    setCelulas(mudancas) {
      const g = atual
      if (!g) return
      const novos = new Map<string, InsumoIndireto>()
      for (const m of mudancas) {
        if (!Number.isInteger(m.mes) || m.mes < 1 || m.mes > g.meses) continue
        const v = m.valor && m.valor > 0 ? seisCasas(m.valor) : null
        const base = novos.get(m.insumoId) ?? g.insumos.find((i) => i.insumo_id === m.insumoId)
        if (!base || base.regra) continue
        const chave = String(m.mes)
        if ((base.qtd[chave] ?? 0) === (v ?? 0)) continue
        const ins = novos.has(m.insumoId) ? base : { ...base, qtd: { ...base.qtd } }
        if (v) ins.qtd[chave] = v
        else delete ins.qtd[chave]
        novos.set(m.insumoId, ins)
        linha(m.insumoId).qtd[chave] = v
      }
      if (novos.size === 0) return
      publicar({ ...g, insumos: g.insumos.map((i) => novos.get(i.insumo_id) ?? i) })
      agendar()
    },
    adicionar(n) {
      const g = atual
      if (!g) return ''
      const id = novoId()
      const ordem = proximaOrdem(g.insumos)
      const avulsa = n.recurso_id === null
      const qtd: Record<string, number> = {}
      for (const [k, v] of Object.entries(n.qtd ?? {})) {
        const mes = Number(k)
        if (Number.isInteger(mes) && mes >= 1 && mes <= g.meses && v > 0) qtd[k] = seisCasas(v)
      }
      publicar({
        ...g,
        insumos: [
          ...g.insumos,
          {
            ...n,
            insumo_id: id,
            avulsa,
            grupo: avulsa ? null : n.grupo,
            ordem,
            observacao: null,
            regra: n.regra ?? null,
            regra_param: n.regra ? (n.regra_param ?? {}) : null,
            qtd
          }
        ]
      })
      const regra = n.regra ? { regra: n.regra, regra_param: n.regra_param ?? {} } : {}
      pend.set(id, {
        campos: avulsa
          ? {
              descricao: n.nome,
              unidade: n.unidade,
              preco: n.preco,
              grupo_id: n.grupo_id,
              ordem,
              ...regra
            }
          : { recurso_id: n.recurso_id!, grupo_id: n.grupo_id, ordem, ...regra },
        qtd: n.regra ? {} : qtd
      })
      novas.add(id)
      agendar()
      return id
    },
    editarLinha(insumoId, e) {
      const g = atual
      const ins = g?.insumos.find((i) => i.insumo_id === insumoId)
      if (!g || !ins) return
      const avulsa = ins.recurso_id === null
      const novo: InsumoIndireto = { ...ins }
      const p = linha(insumoId)
      if (avulsa && e.nome !== undefined && e.nome.trim() && e.nome.trim() !== ins.nome) {
        novo.nome = e.nome.trim()
        p.campos.descricao = novo.nome
      }
      if (
        avulsa &&
        e.unidade !== undefined &&
        e.unidade.trim() &&
        e.unidade.trim() !== ins.unidade
      ) {
        novo.unidade = e.unidade.trim()
        p.campos.unidade = novo.unidade
      }
      if (avulsa && e.preco !== undefined && e.preco !== ins.preco) {
        novo.preco = e.preco === null ? null : Math.round(e.preco * 10_000) / 10_000
        p.campos.preco = novo.preco
      }
      if (e.observacao !== undefined && (e.observacao || null) !== ins.observacao) {
        novo.observacao = e.observacao?.trim() || null
        p.campos.observacao = novo.observacao
      }
      if (Object.keys(p.campos).length === 0 && Object.keys(p.qtd).length === 0 && !p.remover) {
        pend.delete(insumoId)
        return
      }
      publicar({ ...g, insumos: g.insumos.map((i) => (i.insumo_id === insumoId ? novo : i)) })
      agendar()
    },
    definirRegra(insumoId, regra, param, qtd) {
      const g = atual
      const ins = g?.insumos.find((i) => i.insumo_id === insumoId)
      if (!g || !ins) return
      const novo: InsumoIndireto = {
        ...ins,
        regra: regra ?? null,
        regra_param: regra ? (param ?? {}) : null
      }
      if (regra && qtd) novo.qtd = { ...qtd }
      const p = linha(insumoId)
      p.campos.regra = regra ?? null
      p.campos.regra_param = regra ? (param ?? {}) : null
      // o banco não aceita quantidade digitada na linha com regra
      if (regra) p.qtd = {}
      publicar({ ...g, insumos: g.insumos.map((i) => (i.insumo_id === insumoId ? novo : i)) })
      agendar()
    },
    moverLinha(insumoId, grupoId) {
      const g = atual
      const ins = g?.insumos.find((i) => i.insumo_id === insumoId)
      if (!g || !ins || (ins.grupo_id ?? null) === grupoId) return
      const ordem = proximaOrdem(g.insumos)
      publicar({
        ...g,
        insumos: g.insumos.map((i) =>
          i.insumo_id === insumoId ? { ...i, grupo_id: grupoId, ordem } : i
        )
      })
      const p = linha(insumoId)
      p.campos.grupo_id = grupoId
      p.campos.ordem = ordem
      agendar()
    },
    ordenarLinhas(ids) {
      const g = atual
      if (!g) return
      const pos = new Map(ids.map((id, i) => [id, i]))
      let mudou = false
      const insumos = g.insumos.map((i) => {
        const o = pos.get(i.insumo_id)
        if (o === undefined || o === i.ordem) return i
        mudou = true
        linha(i.insumo_id).campos.ordem = o
        return { ...i, ordem: o }
      })
      if (!mudou) return
      publicar({ ...g, insumos })
      agendar()
    },
    remover(insumoId) {
      const g = atual
      if (!g) return
      publicar({ ...g, insumos: g.insumos.filter((i) => i.insumo_id !== insumoId) })
      removerLinhaDaFila(insumoId)
      agendar()
    },
    criarGrupo({ nome, parent_id = null }) {
      const g = atual
      if (!g || !nome.trim()) return ''
      const id = novoId()
      const ordem = proximaOrdem(gruposDe(g))
      const grupo: GrupoIndireto = { id, parent_id, nome: nome.trim(), ordem }
      publicar({ ...g, grupos: [...gruposDe(g), grupo] })
      pendGrupos.set(id, { campos: { parent_id, nome: grupo.nome, ordem } })
      novosGrupos.add(id)
      agendar()
      return id
    },
    renomearGrupo(id, nome) {
      const g = atual
      const gr = g && gruposDe(g).find((x) => x.id === id)
      if (!g || !gr || !nome.trim() || nome.trim() === gr.nome) return
      publicar({
        ...g,
        grupos: gruposDe(g).map((x) => (x.id === id ? { ...x, nome: nome.trim() } : x))
      })
      grupoPend(id).campos.nome = nome.trim()
      agendar()
    },
    ordenarGrupos(ids) {
      const g = atual
      if (!g) return
      const pos = new Map(ids.map((id, i) => [id, i]))
      let mudou = false
      const grupos = gruposDe(g).map((x) => {
        const o = pos.get(x.id)
        if (o === undefined || o === x.ordem) return x
        mudou = true
        grupoPend(x.id).campos.ordem = o
        return { ...x, ordem: o }
      })
      if (!mudou) return
      publicar({ ...g, grupos })
      agendar()
    },
    removerGrupo(id) {
      const g = atual
      if (!g) return
      const ids = idsDoGrupo(g, id)
      const linhas = g.insumos.filter((i) => i.grupo_id != null && ids.has(i.grupo_id))
      publicar({
        ...g,
        grupos: gruposDe(g).filter((x) => !ids.has(x.id)),
        insumos: g.insumos.filter((i) => !(i.grupo_id != null && ids.has(i.grupo_id)))
      })
      // a linha que entrou no grupo pela fila (e ainda está noutro no banco) sai explicitamente
      for (const i of linhas) removerLinhaDaFila(i.insumo_id)
      for (const gid of ids) {
        if (novosGrupos.has(gid)) {
          novosGrupos.delete(gid)
          pendGrupos.delete(gid)
        } else if (gid === id) pendGrupos.set(gid, { campos: {}, remover: true })
        else pendGrupos.delete(gid)
      }
      if (temFila()) agendar()
    },
    setMeses(n) {
      const g = atual
      if (!g) return
      const meses = Math.min(MAX_MESES, Math.max(1, Math.round(n)))
      if (meses === g.meses) return
      const corta = (qtd: Record<string, number>): Record<string, number> | null => {
        const fora = Object.keys(qtd).filter((k) => Number(k) > meses)
        if (fora.length === 0) return null
        const q = { ...qtd }
        for (const k of fora) delete q[k]
        return q
      }
      publicar({
        ...g,
        meses,
        insumos: g.insumos.map((i) => {
          const q = corta(i.qtd)
          return q ? { ...i, qtd: q } : i
        })
      })
      // a fila não pode levar mês que deixou de existir (o banco recusaria a gravação inteira)
      for (const p of pend.values())
        for (const k of Object.keys(p.qtd)) if (Number(k) > meses) delete p.qtd[k]
      mesesPend = meses
      agendar()
    },
    gravar,
    async gravarAgora() {
      await gravar()
      while (emVoo) await emVoo
      return rev
    },
    recarregar,
    ocupada: () => temFila() || !!emVoo
  }
}
