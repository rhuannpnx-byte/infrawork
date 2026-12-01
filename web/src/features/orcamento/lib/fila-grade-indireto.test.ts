import { describe, expect, it, vi } from 'vitest'
import type { GradeIndireto, InsumoIndireto } from '@/lib/indireto/grade'
import type { RespostaGrade } from '../hooks/indireto'
import {
  criarFilaGrade,
  type DepsFila,
  type EnvioGrade,
  type FilaGrade
} from './fila-grade-indireto'

const ins = (recurso_id: string, qtd: Record<string, number> = {}): InsumoIndireto => ({
  insumo_id: `i-${recurso_id}`,
  recurso_id,
  codigo: null,
  nome: recurso_id,
  grupo: 'ADM',
  unidade: 'mês',
  preco: 100,
  ordem: 0,
  observacao: null,
  qtd
})

function montar(respostas: Array<RespostaGrade | Error> = []): {
  fila: FilaGrade
  envios: EnvioGrade[]
  publicadas: GradeIndireto[]
  avisos: unknown[]
  deps: DepsFila
  banco: { grade: GradeIndireto; rev: number }
} {
  const envios: EnvioGrade[] = []
  const publicadas: GradeIndireto[] = []
  const avisos: unknown[] = []
  const banco: { grade: GradeIndireto; rev: number } = {
    grade: { meses: 3, insumos: [ins('a', { 1: 2 }), ins('b')] },
    rev: 5
  }
  const deps: DepsFila = {
    salvar: vi.fn(async (d: EnvioGrade) => {
      envios.push(structuredClone(d))
      const r = respostas.shift() ?? {
        ok: true,
        rev: d.rev + 1,
        valor_total: 0,
        meses: 3,
        recursos_criados: 0
      }
      if (r instanceof Error) throw r
      return r
    }),
    reler: vi.fn(async () => banco),
    publicar: (g) => publicadas.push(g),
    ocupado: () => {},
    aviso: (a) => avisos.push(a)
  }
  const fila = criarFilaGrade(deps, 10_000)
  fila.receber(banco.grade, banco.rev)
  return { fila, envios, publicadas, avisos, deps, banco }
}

describe('fila de gravação da grade do indireto', () => {
  it('junta as mudanças numa gravação só, em modo mesclar, com a versão lida', async () => {
    const { fila, envios } = montar()
    fila.setCelulas([{ recursoId: 'a', mes: 1, valor: 3 }])
    fila.setCelulas([
      { recursoId: 'a', mes: 2, valor: 1.23456 },
      { recursoId: 'b', mes: 3, valor: 1 }
    ])
    fila.setCelulas([{ recursoId: 'b', mes: 3, valor: 0 }])
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 3, 2: 1.2346 })
    expect(await fila.gravarAgora()).toBe(6)
    expect(envios).toEqual([
      {
        rev: 5,
        modo: 'mesclar',
        insumos: [
          { recurso_id: 'a', qtd: { 1: 3, 2: 1.2346 } },
          { recurso_id: 'b', qtd: { 3: null } }
        ]
      }
    ])
    // nada mais na fila: não grava de novo
    await fila.gravarAgora()
    expect(envios).toHaveLength(1)
  })

  it('mês fora da grade é ignorado; encurtar a grade tira da fila e da tela o que passa do fim', async () => {
    const { fila, envios } = montar()
    fila.setCelulas([
      { recursoId: 'a', mes: 4, valor: 1 },
      { recursoId: 'a', mes: 3, valor: 1 }
    ])
    fila.setMeses(2)
    expect(fila.grade()!.meses).toBe(2)
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
    await fila.gravarAgora()
    expect(envios[0]).toEqual({
      rev: 5,
      modo: 'mesclar',
      meses: 2,
      insumos: [{ recurso_id: 'a', qtd: {} }]
    })
  })

  it('remover e pôr de volta antes de gravar limpa a linha no banco', async () => {
    const { fila, envios } = montar()
    fila.remover('a')
    expect(fila.grade()!.insumos.map((i) => i.recurso_id)).toEqual(['b'])
    fila.adicionar({
      recurso_id: 'a',
      codigo: null,
      nome: 'a',
      grupo: 'ADM',
      unidade: 'mês',
      preco: 1
    })
    await fila.gravarAgora()
    expect(envios[0]!.insumos).toEqual([{ recurso_id: 'a', qtd: { 1: null, 2: null, 3: null } }])
  })

  it('versão antiga: avisa, descarta a fila e relê o banco', async () => {
    const { fila, avisos, deps, banco } = montar([{ ok: false, motivo: 'desatualizado', rev: 9 }])
    fila.setCelulas([{ recursoId: 'a', mes: 1, valor: 7 }])
    banco.rev = 9
    await fila.gravarAgora()
    expect(avisos).toEqual([{ desatualizado: true }])
    expect(deps.reler).toHaveBeenCalledTimes(1)
    expect(fila.rev()).toBe(9)
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
    expect(fila.ocupada()).toBe(false)
  })

  it('falha na gravação: avisa com o erro e volta ao que está gravado', async () => {
    const { fila, avisos } = montar([new Error('trava da cadeia')])
    fila.setCelulas([{ recursoId: 'a', mes: 1, valor: 7 }])
    await fila.gravarAgora()
    expect(avisos).toEqual([{ erro: new Error('trava da cadeia') }])
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
  })

  it('a leitura do banco não passa por cima do que está na fila nem volta a uma versão velha', async () => {
    const { fila } = montar()
    fila.setCelulas([{ recursoId: 'a', mes: 1, valor: 7 }])
    fila.receber({ meses: 3, insumos: [] }, 5)
    expect(fila.grade()!.insumos).toHaveLength(2)
    await fila.gravarAgora()
    fila.receber({ meses: 3, insumos: [] }, 5)
    expect(fila.grade()!.insumos).toHaveLength(2)
    fila.receber({ meses: 3, insumos: [] }, 6)
    expect(fila.grade()!.insumos).toHaveLength(0)
  })
})
