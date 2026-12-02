import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: { current: () => ({ userNome: 'Apontador' }) } }))
vi.mock('@/core/sync/producaoSync', () => ({ pushProducaoOutbox: vi.fn(async () => null) }))
vi.mock('@/core/sync/foregroundSync', () => ({ triggerForegroundSync: vi.fn() }))

import { db } from '@/core/db/dexie'
import { loadSessionItensAsDrafts, saveProducaoSession } from './producaoRepo'
import { migrarRascunho, type ApontamentoDraft, type ProducaoSessionState } from './producaoStore'
import type { ServicoDto } from '@/types/dtos'

const servico: ServicoDto = {
  id: 's1',
  codigo: '01.01',
  descricao: 'Base',
  unidade: 'm³',
  modo_lancamento: 'quantidade',
  controla_material: false,
  material: null,
  material_obrigatorio: false,
  habilita_obs: true,
  exige_local: false,
}
const item = (id: string, qtd: number): ApontamentoDraft => ({
  id,
  servico,
  qtd,
  localId: null,
  localNome: null,
  estacaInicial: '',
  estacaFinal: '',
  posicaoInicioM: null,
  posicaoFimM: null,
  materialQtd: null,
  obs: null,
})
const sessao = (itens: ApontamentoDraft[], extra: Partial<ProducaoSessionState> = {}): ProducaoSessionState => ({
  obraId: 'o1',
  obraCodigo: 'CO.081',
  dt: '2026-11-03',
  frenteId: null,
  frenteNome: null,
  equipamentoId: null,
  equipamentoApelido: null,
  equipeId: null,
  equipeNome: null,
  encarregadoId: null,
  encarregadoNome: null,
  itens,
  demanda: null,
  programacao: null,
  ...extra,
})

beforeEach(async () => {
  await db.out_producao.clear()
})

describe('saveProducaoSession', () => {
  it('reabrir e finalizar não reenvia o que já foi enviado sem mudança', async () => {
    await saveProducaoSession(sessao([item('a', 10), item('b', 20)]))
    await db.out_producao.update('a', { syncStatus: 'SYNCED' })
    await db.out_producao.update('b', { syncStatus: 'SYNCED' })
    const drafts = await loadSessionItensAsDrafts({ obraId: 'o1', dt: '2026-11-03', encarregadoId: null, equipeId: null })
    expect(drafts.map((d) => d.syncStatus)).toEqual(['SYNCED', 'SYNCED'])
    // só o "b" muda
    await saveProducaoSession(sessao(drafts.map((d) => (d.id === 'b' ? { ...d, qtd: 25 } : d))))
    expect((await db.out_producao.get('a'))?.syncStatus).toBe('SYNCED')
    const b = await db.out_producao.get('b')
    expect([b?.syncStatus, b?.quantidade]).toEqual(['PENDING', 25])
  })

  it('recusado volta para a fila ao finalizar de novo', async () => {
    await saveProducaoSession(sessao([item('c', 5)]))
    await db.out_producao.update('c', { syncStatus: 'REJEITADA', failureReason: 'Informe o local' })
    await saveProducaoSession(sessao([item('c', 5)]))
    expect((await db.out_producao.get('c'))?.syncStatus).toBe('PENDING')
  })
})

describe('lançamento com medida (conserva)', () => {
  const rocada: ServicoDto = {
    ...servico,
    id: 'roc',
    descricao: 'Roçada mecanizada',
    unidade: 'ha',
    exige_local: true,
    modo_medicao: 'extensao_largura',
    medida_fator: 0.0001,
    pede_lado: true,
    pede_chuva: true,
    pede_gps: true,
  }
  const lancamento: ApontamentoDraft = {
    ...item('m1', 0.096),
    servico: rocada,
    localId: 'br060',
    localNome: 'BR-060',
    estacaInicial: '190+020',
    estacaFinal: '190+260',
    posicaoInicioM: 20,
    posicaoFimM: 260,
    lado: 'LE',
    ladoNome: 'Norte',
    larguraM: 4,
    chuva: true,
    gps: { inicio: { lat: -16.7, lng: -49.3, precisao_m: 5, posicao_m: 21.4, em: '2026-11-03T12:00:00.000Z' } },
  }
  const daFrente = { frenteId: 'f1', frenteNome: 'Roçada mecanizada', equipamentoId: 'tp01', equipamentoApelido: 'TP 01', equipeId: 'eq', equipeNome: 'Roçada 1' }

  it('grava frente, equipamento, forma de medir e medidas; reabre a sessão da frente com os campos certos', async () => {
    await saveProducaoSession(sessao([lancamento], daFrente))
    const linha = await db.out_producao.get('m1')
    expect(linha).toMatchObject({
      modoMedicao: 'extensao_largura',
      medidaFator: 0.0001,
      frenteId: 'f1',
      equipamentoId: 'tp01',
      equipamentoApelido: 'TP 01',
      lado: 'LE',
      ladoNome: 'Norte',
      larguraM: 4,
      chuva: true,
      quantidade: 0.096,
    })
    // a sessão é da frente e do equipamento: sem eles, não aparece
    const semFrente = await loadSessionItensAsDrafts({ obraId: 'o1', dt: '2026-11-03', encarregadoId: null, equipeId: 'eq' })
    expect(semFrente).toHaveLength(0)
    const [d] = await loadSessionItensAsDrafts({ obraId: 'o1', dt: '2026-11-03', encarregadoId: null, equipeId: 'eq', frenteId: 'f1', equipamentoId: 'tp01' })
    expect(d).toMatchObject({ lado: 'LE', larguraM: 4, chuva: true, estacaInicial: '190+020', gps: lancamento.gps })
    // o serviço saiu do catálogo: volta com a forma de medir e o fator que o lançamento guardou
    expect(d?.servico).toMatchObject({ modo_medicao: 'extensao_largura', medida_fator: 0.0001, pede_lado: true })
  })

  it('mudar só o lado de um lançamento enviado volta a enviar', async () => {
    await saveProducaoSession(sessao([lancamento], daFrente))
    await db.out_producao.update('m1', { syncStatus: 'SYNCED' })
    await saveProducaoSession(sessao([{ ...lancamento, lado: 'LD', ladoNome: 'Sul' }], daFrente))
    expect((await db.out_producao.get('m1'))?.syncStatus).toBe('PENDING')
  })

  it('o rascunho da versão 1 (antes das frentes) sobe para a atual sem perder os lançamentos', () => {
    const v1 = { obraId: 'o1', obraCodigo: 'CO.081', dt: '2026-11-03', equipeId: 'e', equipeNome: 'E', encarregadoId: null, encarregadoNome: null, itens: [item('a', 3)] }
    expect(migrarRascunho(v1, 1)).toEqual({ ...v1, frenteId: null, frenteNome: null, equipamentoId: null, equipamentoApelido: null, demanda: null, programacao: null })
  })

  it('o rascunho da versão 2 (antes das demandas) ganha a demanda vazia e mantém frente e lançamentos', () => {
    const v2 = { ...sessao([item('a', 3)], { frenteId: 'f1', frenteNome: 'Roçada' }) } as Partial<ProducaoSessionState>
    delete v2.demanda
    delete v2.programacao
    expect(migrarRascunho(v2, 2)).toEqual({ ...v2, demanda: null, programacao: null })
  })

  it('o rascunho da versão 3 (antes da programação) ganha a programação vazia e mantém a demanda e os lançamentos', () => {
    const demanda = { itemId: 'i', obraId: 'o1', rotulo: 'TRO 1 · item 1', resumo: null, trechoId: null, posicaoInicioM: null, posicaoFimM: null, lado: null, producaoIds: ['a'] }
    const v3 = { ...sessao([item('a', 3)], { demanda }) } as Partial<ProducaoSessionState>
    delete v3.programacao
    expect(migrarRascunho(v3, 3)).toEqual({ ...v3, demanda, programacao: null })
  })
})

