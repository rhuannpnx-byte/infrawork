/**
 * Fila de gravação da grade do indireto analítico (a composição mês a mês).
 *
 * A tela mostra a grade local; cada mudança entra na fila (por recurso e mês) e, depois de uma pausa curta na
 * digitação, vai ao banco numa chamada só de `indireto_grade_salvar` em modo "mesclar", com a versão lida (`rev`).
 * Uma gravação por vez: o que muda enquanto uma está a caminho vai na seguinte, já com a versão nova. Se o banco
 * responde que a versão é antiga (outra pessoa ou outra aba gravou), ou se a gravação falha, a fila é descartada e
 * a grade é relida do banco: a tela nunca fica mostrando o que não está gravado.
 *
 * Fica fora do React para a regra ser testada sozinha; `useEdicaoGradeIndireto` liga a fila à tela.
 */
import type { GradeIndireto, InsumoIndireto } from '@/lib/indireto/grade'
import { MAX_MESES } from '@/lib/indireto/meses'
import type { InsumoGradeEnvio, RespostaGrade } from '../hooks/indireto'

export interface MudancaCelula {
  recursoId: string
  mes: number
  /** `null` ou zero apaga a célula */
  valor: number | null
}

export type InsumoNovo = Pick<
  InsumoIndireto,
  'recurso_id' | 'codigo' | 'nome' | 'grupo' | 'unidade' | 'preco'
>

export interface EnvioGrade {
  rev: number
  modo: 'mesclar'
  meses?: number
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

interface Pendente {
  /** mês → quantidade; `null` apaga a célula */
  qtd: Record<string, number | null>
  remover?: boolean
}

/** A célula guarda até 4 casas, como a coluna do banco. */
const quatroCasas = (v: number): number => Math.round(v * 10_000) / 10_000

export interface FilaGrade {
  /** liga (ou troca) o que a fila usa para gravar, reler e avisar a tela */
  ligar: (deps: DepsFila) => void
  grade: () => GradeIndireto | null
  rev: () => number
  /** grade lida do banco: entra só com a fila vazia e se não for mais velha que a da tela */
  receber: (g: GradeIndireto, rev: number) => void
  setCelulas: (mudancas: MudancaCelula[]) => void
  adicionar: (insumo: InsumoNovo) => void
  remover: (recursoId: string) => void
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
  let pend = new Map<string, Pendente>()
  let mesesPend: number | null = null
  let emVoo: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const temFila = (): boolean => pend.size > 0 || mesesPend !== null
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

  async function recarregar(): Promise<void> {
    pend = new Map()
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
    const insumos: InsumoGradeEnvio[] = [...pend].map(([recurso_id, p]) =>
      p.remover ? { recurso_id, remover: true } : { recurso_id, qtd: p.qtd }
    )
    const meses = mesesPend
    pend = new Map()
    mesesPend = null
    let reler = false
    const voo = (async () => {
      try {
        const r = await deps().salvar({
          rev,
          modo: 'mesclar',
          ...(meses !== null ? { meses } : {}),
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
        const v = m.valor && m.valor > 0 ? quatroCasas(m.valor) : null
        const base = novos.get(m.recursoId) ?? g.insumos.find((i) => i.recurso_id === m.recursoId)
        if (!base) continue
        const chave = String(m.mes)
        if ((base.qtd[chave] ?? 0) === (v ?? 0)) continue
        const ins = novos.has(m.recursoId) ? base : { ...base, qtd: { ...base.qtd } }
        if (v) ins.qtd[chave] = v
        else delete ins.qtd[chave]
        novos.set(m.recursoId, ins)
        const p = pend.get(m.recursoId) ?? { qtd: {} }
        p.qtd[chave] = v
        pend.set(m.recursoId, p)
      }
      if (novos.size === 0) return
      publicar({ ...g, insumos: g.insumos.map((i) => novos.get(i.recurso_id) ?? i) })
      agendar()
    },
    adicionar(n) {
      const g = atual
      if (!g || g.insumos.some((i) => i.recurso_id === n.recurso_id)) return
      const ordem = g.insumos.reduce((m, i) => Math.max(m, i.ordem), -1) + 1
      publicar({
        ...g,
        insumos: [...g.insumos, { ...n, insumo_id: '', ordem, observacao: null, qtd: {} }]
      })
      // a linha nasce vazia mesmo que o insumo tenha saído da grade e voltado antes de gravar
      const qtd: Record<string, null> = {}
      for (let k = 1; k <= g.meses; k++) qtd[String(k)] = null
      pend.set(n.recurso_id, { qtd })
      agendar()
    },
    remover(recursoId) {
      const g = atual
      if (!g) return
      publicar({ ...g, insumos: g.insumos.filter((i) => i.recurso_id !== recursoId) })
      pend.set(recursoId, { qtd: {}, remover: true })
      agendar()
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
