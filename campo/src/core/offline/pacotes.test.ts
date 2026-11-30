import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/core/db/dexie'
import {
  apagarPacote,
  guardarPacote,
  lerEstado,
  lerParte,
  quandoGuardado,
  registrarFalha,
  tamanhoLegivel,
  trocarParte,
  type PacoteParaGuardar,
} from './pacotes'

const pacote = (p: Partial<PacoteParaGuardar> = {}): PacoteParaGuardar => ({
  obraId: 'obra-1',
  modulo: 'parte_diaria',
  usuarioId: 'u1',
  dataRef: '2026-11-30',
  bytes: 1000,
  modo: 'ligada',
  itens: { equipamentos: 2, obras: 1 },
  partes: [
    { parte: 'base', valor: { dt: '2026-11-30' } },
    { parte: 'd:501', valor: { linhas: [1] } },
    { parte: 'd:502', valor: { linhas: [] } },
  ],
  agora: 1_000,
  ...p,
})

beforeEach(async () => {
  await db.pacote_siga.clear()
  await db.pacote_estado.clear()
})

describe('pacote guardado no aparelho', () => {
  it('guardar grava as partes e o estado: de quando é, a que data se refere e quanto pesa', async () => {
    await guardarPacote(pacote())
    expect(await lerParte('obra-1', 'parte_diaria', 'd:501')).toEqual({ linhas: [1] })
    expect(await lerParte('obra-1', 'parte_diaria', 'nao-existe')).toBeUndefined()
    expect(await lerEstado('obra-1', 'parte_diaria')).toEqual({
      obraId: 'obra-1',
      modulo: 'parte_diaria',
      usuarioId: 'u1',
      baixadoEm: 1_000,
      dataRef: '2026-11-30',
      bytes: 1000,
      modo: 'ligada',
      itens: { equipamentos: 2, obras: 1 },
      tentativaEm: 1_000,
      falhas: 0,
      erro: null,
    })
  })

  it('o pacote novo troca o antigo inteiro: parte que não veio mais sai, e os outros pacotes ficam', async () => {
    await guardarPacote(pacote())
    await guardarPacote(pacote({ modulo: 'carreteiro', partes: [{ parte: 'base', valor: { c: 1 } }] }))
    await guardarPacote(pacote({ obraId: 'obra-2', partes: [{ parte: 'base', valor: { o: 2 } }] }))
    await guardarPacote(
      pacote({
        dataRef: '2026-12-01',
        agora: 2_000,
        partes: [
          { parte: 'base', valor: { dt: '2026-12-01' } },
          { parte: 'd:502', valor: { linhas: [7] } },
        ],
      }),
    )
    // o equipamento 501 saiu da lista do SIGA: o detalhe dele não fica para trás
    expect(await lerParte('obra-1', 'parte_diaria', 'd:501')).toBeUndefined()
    expect(await lerParte('obra-1', 'parte_diaria', 'd:502')).toEqual({ linhas: [7] })
    expect((await lerEstado('obra-1', 'parte_diaria'))?.dataRef).toBe('2026-12-01')
    // o Carreteiro da mesma obra e a Parte Diária da outra obra não foram tocados
    expect(await lerParte('obra-1', 'carreteiro', 'base')).toEqual({ c: 1 })
    expect(await lerParte('obra-2', 'parte_diaria', 'base')).toEqual({ o: 2 })
    expect(await db.pacote_siga.count()).toBe(4)
  })

  it('gravação que falha no meio não perde o pacote antigo (a troca é uma transação)', async () => {
    await guardarPacote(pacote())
    await expect(
      guardarPacote(
        pacote({
          agora: 2_000,
          // parte sem nome: a chave não se forma e o banco recusa
          partes: [
            { parte: 'base', valor: { dt: 'novo' } },
            { parte: undefined as unknown as string, valor: 1 },
          ],
        }),
      ),
    ).rejects.toBeDefined()
    expect(await lerParte('obra-1', 'parte_diaria', 'base')).toEqual({ dt: '2026-11-30' })
    expect(await lerParte('obra-1', 'parte_diaria', 'd:501')).toEqual({ linhas: [1] })
    expect((await lerEstado('obra-1', 'parte_diaria'))?.baixadoEm).toBe(1_000)
  })

  it('falha ao baixar: o pacote fica, e o estado guarda o motivo e conta as tentativas', async () => {
    await guardarPacote(pacote())
    await registrarFalha('obra-1', 'parte_diaria', 'u1', { tipo: 'rede', mensagem: 'Sem conexão' }, 5_000)
    await registrarFalha('obra-1', 'parte_diaria', 'u1', { tipo: 'rede', mensagem: 'Sem conexão' }, 6_000)
    const e = await lerEstado('obra-1', 'parte_diaria')
    expect(e).toMatchObject({
      baixadoEm: 1_000,
      dataRef: '2026-11-30',
      tentativaEm: 6_000,
      falhas: 2,
      erro: { tipo: 'rede' },
    })
    expect(await lerParte('obra-1', 'parte_diaria', 'base')).toEqual({ dt: '2026-11-30' })
    // um download que dá certo zera as falhas
    await guardarPacote(pacote({ agora: 7_000 }))
    expect(await lerEstado('obra-1', 'parte_diaria')).toMatchObject({ falhas: 0, erro: null })
  })

  it('falha antes de existir pacote: fica só o estado, com o motivo da recusa', async () => {
    await registrarFalha(
      'obra-1',
      'carreteiro',
      'u1',
      { tipo: 'recusa', mensagem: 'Usuário sem vínculo', code: 'USUARIO_SEM_VINCULO' },
      3_000,
    )
    expect(await lerEstado('obra-1', 'carreteiro')).toMatchObject({
      baixadoEm: null,
      dataRef: null,
      tentativaEm: 3_000,
      falhas: 1,
      erro: { tipo: 'recusa', code: 'USUARIO_SEM_VINCULO' },
    })
    expect(await db.pacote_siga.count()).toBe(0)
  })

  it('apagar tira as partes e o estado de um módulo numa obra, e só dele', async () => {
    await guardarPacote(pacote())
    await guardarPacote(pacote({ modulo: 'carreteiro', partes: [{ parte: 'base', valor: 1 }] }))
    await apagarPacote('obra-1', 'parte_diaria')
    expect(await lerEstado('obra-1', 'parte_diaria')).toBeUndefined()
    expect(await db.pacote_siga.where('[obraId+modulo]').equals(['obra-1', 'parte_diaria']).count()).toBe(0)
    expect(await lerParte('obra-1', 'carreteiro', 'base')).toBe(1)
  })

  it('trocar uma parte muda só ela; parte que não existe não é criada', async () => {
    await guardarPacote(pacote())
    await trocarParte<{ linhas: number[] }>('obra-1', 'parte_diaria', 'd:501', (d) => ({
      linhas: [...d.linhas, 2],
    }))
    await trocarParte('obra-1', 'parte_diaria', 'd:999', () => ({ inventado: true }))
    expect(await lerParte('obra-1', 'parte_diaria', 'd:501')).toEqual({ linhas: [1, 2] })
    expect(await lerParte('obra-1', 'parte_diaria', 'd:999')).toBeUndefined()
    // o estado (de quando é o pacote) não muda
    expect((await lerEstado('obra-1', 'parte_diaria'))?.baixadoEm).toBe(1_000)
  })

  it('frases para a tela: de quando é e quanto pesa', () => {
    expect(quandoGuardado(new Date(2026, 10, 30, 7, 5).getTime())).toBe('30/11 às 07:05')
    expect(tamanhoLegivel(512)).toBe('512 B')
    expect(tamanhoLegivel(4650)).toBe('5 KB')
    expect(tamanhoLegivel(1_572_864)).toBe('1,5 MB')
  })
})
