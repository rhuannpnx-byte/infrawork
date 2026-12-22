import { describe, expect, it, vi } from 'vitest'
import type { GradeIndireto, InsumoIndireto } from '@/lib/indireto/grade'
import type { RespostaGrade } from '../hooks/indireto'
import {
  criarFilaGrade,
  type DepsFila,
  type EnvioGrade,
  type FilaGrade
} from './fila-grade-indireto'

const ins = (
  recurso_id: string,
  qtd: Record<string, number> = {},
  grupo_id: string | null = null
): InsumoIndireto => ({
  insumo_id: `i-${recurso_id}`,
  recurso_id,
  grupo_id,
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
    grade: {
      meses: 3,
      grupos: [{ id: 'g1', parent_id: null, nome: 'Aluguéis', ordem: 0 }],
      insumos: [ins('a', { 1: 2 }), ins('b', {}, 'g1')]
    },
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
  it('junta as mudanças numa gravação só, em modo mesclar, com a versão lida e a linha pelo id', async () => {
    const { fila, envios } = montar()
    fila.setCelulas([{ insumoId: 'i-a', mes: 1, valor: 3 }])
    fila.setCelulas([
      { insumoId: 'i-a', mes: 2, valor: 1.2345678 },
      { insumoId: 'i-b', mes: 3, valor: 1 }
    ])
    fila.setCelulas([{ insumoId: 'i-b', mes: 3, valor: 0 }])
    // a célula guarda 6 casas, como o banco
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 3, 2: 1.234568 })
    expect(await fila.gravarAgora()).toBe(6)
    expect(envios).toEqual([
      {
        rev: 5,
        modo: 'mesclar',
        insumos: [
          { insumo_id: 'i-a', qtd: { 1: 3, 2: 1.234568 } },
          { insumo_id: 'i-b', qtd: { 3: null } }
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
      { insumoId: 'i-a', mes: 4, valor: 1 },
      { insumoId: 'i-a', mes: 3, valor: 1 }
    ])
    fila.setMeses(2)
    expect(fila.grade()!.meses).toBe(2)
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
    // os grupos continuam
    expect(fila.grade()!.grupos).toHaveLength(1)
    await fila.gravarAgora()
    expect(envios[0]).toEqual({
      rev: 5,
      modo: 'mesclar',
      meses: 2,
      insumos: [{ insumo_id: 'i-a', qtd: {} }]
    })
  })

  it('o mesmo recurso entra em duas linhas; linha nova vai com o id gerado, o grupo e a ordem', async () => {
    const { fila, envios } = montar()
    const nova = {
      recurso_id: 'a',
      codigo: null,
      nome: 'a',
      grupo: 'ADM',
      unidade: 'mês',
      preco: 1,
      grupo_id: 'g1'
    }
    const id = fila.adicionar(nova)
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(fila.grade()!.insumos.filter((i) => i.recurso_id === 'a')).toHaveLength(2)
    fila.setCelulas([{ insumoId: id, mes: 2, valor: 1 }])
    await fila.gravarAgora()
    expect(envios[0]!.insumos).toEqual([
      { insumo_id: id, recurso_id: 'a', grupo_id: 'g1', ordem: 1, qtd: { 2: 1 } }
    ])
  })

  it('linha avulsa: descrição, unidade e preço próprios; a edição muda só o que mudou', async () => {
    const { fila, envios } = montar()
    const id = fila.adicionar({
      recurso_id: null,
      codigo: null,
      nome: 'Aluguel do canteiro',
      grupo: null,
      unidade: 'mês',
      preco: 6500,
      grupo_id: 'g1',
      qtd: { 1: 1, 2: 1, 9: 1 }
    })
    const linha = fila.grade()!.insumos.find((i) => i.insumo_id === id)!
    expect(linha).toMatchObject({ avulsa: true, grupo: null, qtd: { 1: 1, 2: 1 } })
    await fila.gravarAgora()
    expect(envios[0]!.insumos).toEqual([
      {
        insumo_id: id,
        descricao: 'Aluguel do canteiro',
        unidade: 'mês',
        preco: 6500,
        grupo_id: 'g1',
        ordem: 1,
        qtd: { 1: 1, 2: 1 }
      }
    ])
    fila.editarLinha(id, { nome: 'Aluguel do canteiro', preco: 7000 })
    // linha do cadastro: preço e descrição vêm do recurso e não mudam na linha
    fila.editarLinha('i-a', { preco: 1, nome: 'x' })
    await fila.gravarAgora()
    expect(envios[1]!.insumos).toEqual([{ insumo_id: id, preco: 7000, qtd: {} }])
  })

  it('remover a linha que ainda não foi gravada não vai ao banco; a gravada vai como remover', async () => {
    const { fila, envios } = montar()
    const id = fila.adicionar({
      recurso_id: 'c',
      codigo: null,
      nome: 'c',
      grupo: 'MO',
      unidade: 'mês',
      preco: 1,
      grupo_id: null
    })
    fila.remover(id)
    fila.remover('i-a')
    expect(fila.grade()!.insumos.map((i) => i.insumo_id)).toEqual(['i-b'])
    await fila.gravarAgora()
    expect(envios[0]!.insumos).toEqual([{ insumo_id: 'i-a', remover: true }])
  })

  it('grupos: criar, subgrupo, mover a linha e ordenar vão na mesma gravação', async () => {
    const { fila, envios } = montar()
    const g2 = fila.criarGrupo({ nome: '  Alimentação ' })
    const sub = fila.criarGrupo({ nome: 'Refeições', parent_id: g2 })
    fila.moverLinha('i-a', sub)
    fila.renomearGrupo('g1', 'Aluguéis e locações')
    fila.ordenarGrupos([g2, 'g1'])
    const g = fila.grade()!
    expect(g.grupos!.map((x) => [x.nome, x.ordem])).toEqual([
      ['Aluguéis e locações', 1],
      ['Alimentação', 0],
      ['Refeições', 2]
    ])
    expect(g.insumos.find((i) => i.insumo_id === 'i-a')!.grupo_id).toBe(sub)
    await fila.gravarAgora()
    expect(envios[0]!.grupos).toEqual([
      { id: g2, parent_id: null, nome: 'Alimentação', ordem: 0 },
      { id: sub, parent_id: g2, nome: 'Refeições', ordem: 2 },
      { id: 'g1', nome: 'Aluguéis e locações', ordem: 1 }
    ])
    expect(envios[0]!.insumos).toEqual([{ insumo_id: 'i-a', grupo_id: sub, ordem: 1, qtd: {} }])
  })

  it('remover o grupo leva os subgrupos e as linhas; grupo novo removido antes de gravar não vai', async () => {
    const { fila, envios } = montar()
    const sub = fila.criarGrupo({ nome: 'Canteiro', parent_id: 'g1' })
    fila.moverLinha('i-a', sub)
    const solto = fila.criarGrupo({ nome: 'Temporário' })
    fila.removerGrupo(solto)
    fila.removerGrupo('g1')
    const g = fila.grade()!
    expect(g.grupos).toEqual([])
    expect(g.insumos).toEqual([])
    await fila.gravarAgora()
    expect(envios[0]!.grupos).toEqual([{ id: 'g1', remover: true }])
    // a linha que entrou no grupo pela fila sai explicitamente (no banco ela ainda está fora dele)
    expect(envios[0]!.insumos).toEqual([
      { insumo_id: 'i-a', remover: true },
      { insumo_id: 'i-b', remover: true }
    ])
  })

  it('ordenar as linhas grava só as que mudaram de posição', async () => {
    const { fila, envios } = montar()
    const c = fila.adicionar({
      recurso_id: 'c',
      codigo: null,
      nome: 'c',
      grupo: 'MO',
      unidade: 'mês',
      preco: 1,
      grupo_id: null
    })
    await fila.gravarAgora()
    fila.ordenarLinhas([c, 'i-a'])
    await fila.gravarAgora()
    expect(envios[1]!.insumos).toEqual([
      { insumo_id: 'i-a', ordem: 1, qtd: {} },
      { insumo_id: c, ordem: 0, qtd: {} }
    ])
  })

  it('versão antiga: avisa, descarta a fila e relê o banco', async () => {
    const { fila, avisos, deps, banco } = montar([{ ok: false, motivo: 'desatualizado', rev: 9 }])
    fila.setCelulas([{ insumoId: 'i-a', mes: 1, valor: 7 }])
    fila.criarGrupo({ nome: 'Novo' })
    banco.rev = 9
    await fila.gravarAgora()
    expect(avisos).toEqual([{ desatualizado: true }])
    expect(deps.reler).toHaveBeenCalledTimes(1)
    expect(fila.rev()).toBe(9)
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
    expect(fila.grade()!.grupos).toHaveLength(1)
    expect(fila.ocupada()).toBe(false)
  })

  it('falha na gravação: avisa com o erro e volta ao que está gravado', async () => {
    const { fila, avisos } = montar([new Error('trava da cadeia')])
    fila.setCelulas([{ insumoId: 'i-a', mes: 1, valor: 7 }])
    await fila.gravarAgora()
    expect(avisos).toEqual([{ erro: new Error('trava da cadeia') }])
    expect(fila.grade()!.insumos[0]!.qtd).toEqual({ 1: 2 })
  })

  it('a leitura do banco não passa por cima do que está na fila nem volta a uma versão velha', async () => {
    const { fila } = montar()
    fila.setCelulas([{ insumoId: 'i-a', mes: 1, valor: 7 }])
    fila.receber({ meses: 3, insumos: [] }, 5)
    expect(fila.grade()!.insumos).toHaveLength(2)
    await fila.gravarAgora()
    fila.receber({ meses: 3, insumos: [] }, 5)
    expect(fila.grade()!.insumos).toHaveLength(2)
    fila.receber({ meses: 3, insumos: [] }, 6)
    expect(fila.grade()!.insumos).toHaveLength(0)
  })

  it('linha calculada pelo efetivo: regra vai ao banco sem quantidade, e a célula não é digitada', async () => {
    const { fila, envios } = montar()
    fila.definirRegra('i-a', 'por_unidade', { pessoas_por_unidade: 10 }, { 1: 5, 2: 3 })
    // a tela mostra a prévia
    expect(fila.grade()!.insumos.find((i) => i.insumo_id === 'i-a')).toMatchObject({
      regra: 'por_unidade',
      regra_param: { pessoas_por_unidade: 10 },
      qtd: { 1: 5, 2: 3 }
    })
    // digitar na linha calculada não muda nada
    fila.setCelulas([{ insumoId: 'i-a', mes: 3, valor: 9 }])
    expect(fila.grade()!.insumos.find((i) => i.insumo_id === 'i-a')!.qtd).toEqual({ 1: 5, 2: 3 })
    await fila.gravar()
    expect(envios).toHaveLength(1)
    expect(envios[0]!.insumos).toEqual([
      {
        insumo_id: 'i-a',
        regra: 'por_unidade',
        regra_param: { pessoas_por_unidade: 10 },
        qtd: {}
      }
    ])
  })

  it('a quantidade digitada antes da regra não vai junto; voltar a digitar mantém as quantidades', async () => {
    const { fila, envios } = montar()
    fila.setCelulas([{ insumoId: 'i-a', mes: 2, valor: 7 }])
    fila.definirRegra('i-a', 'refeicao', { dias_mes: 26, percentual: 80 }, { 1: 41.6 })
    await fila.gravar()
    expect(envios[0]!.insumos[0]).toEqual({
      insumo_id: 'i-a',
      regra: 'refeicao',
      regra_param: { dias_mes: 26, percentual: 80 },
      qtd: {}
    })
    fila.definirRegra('i-a', null, null)
    const linha = fila.grade()!.insumos.find((i) => i.insumo_id === 'i-a')!
    expect(linha.regra).toBeNull()
    expect(linha.qtd).toEqual({ 1: 41.6 })
    await fila.gravar()
    expect(envios[1]!.insumos[0]).toEqual({
      insumo_id: 'i-a',
      regra: null,
      regra_param: null,
      qtd: {}
    })
  })

  it('linha nova com regra: cria com a regra e sem quantidade no envio', async () => {
    const { fila, envios } = montar()
    const id = fila.adicionar({
      recurso_id: null,
      codigo: null,
      nome: 'Almoço',
      grupo: null,
      unidade: 'refeição',
      preco: null,
      grupo_id: 'g1',
      regra: 'refeicao',
      regra_param: { dias_mes: 26, percentual: 100 },
      qtd: { 1: 78 }
    })
    expect(fila.grade()!.insumos.find((i) => i.insumo_id === id)!.qtd).toEqual({ 1: 78 })
    await fila.gravar()
    expect(envios[0]!.insumos[0]).toMatchObject({
      insumo_id: id,
      descricao: 'Almoço',
      unidade: 'refeição',
      grupo_id: 'g1',
      regra: 'refeicao',
      regra_param: { dias_mes: 26, percentual: 100 },
      qtd: {}
    })
  })
})
