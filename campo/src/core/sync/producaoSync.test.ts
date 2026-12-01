import { describe, expect, it, vi } from 'vitest'

vi.mock('@/core/db/dexie', () => ({ db: {} }))
vi.mock('@/core/api/endpoints', () => ({ syncEndpoints: {} }))
vi.mock('@/core/auth/SessionStore', () => ({ sessionStore: {} }))

import { paraDto } from './producaoSync'
import type { OutProducao } from '@/core/db/entities'

/** Um lançamento como o app gravava antes das frentes (sem nenhum campo novo). */
const antigo: OutProducao = {
  id: 'u1',
  obraId: 'o1',
  obraCodigo: 'CO.081',
  dt: '2026-11-30',
  servicoId: 's1',
  servicoCodigo: '01.01',
  servicoNome: 'Base',
  unidade: 'm³',
  quantidade: 12.5,
  equipeId: 'e1',
  equipeNome: 'Equipe',
  encarregadoId: 'n1',
  encarregadoNome: 'José',
  localId: 't1',
  localNome: 'Trecho 1',
  estacaInicial: '10',
  estacaFinal: '20',
  posicaoInicioM: 200,
  posicaoFimM: 400,
  materialNome: null,
  materialUnidade: null,
  materialQtd: null,
  obs: 'ok',
  capturedAt: '2026-11-30T12:00:00.000Z',
  cadastradorNome: 'Apontador',
  syncStatus: 'PENDING',
}

/** O registro que o app mandava antes da 0079, chave por chave. */
const REGISTRO_DE_ANTES = {
  app_uuid: 'u1',
  obra_id: 'o1',
  data: '2026-11-30',
  item_orcamentario_id: 's1',
  equipe_id: 'e1',
  encarregado_id: 'n1',
  quantidade: 12.5,
  trecho_id: 't1',
  posicao_inicio_m: 200,
  posicao_fim_m: 400,
  estaca_inicial: '10',
  estaca_final: '20',
  frente: null,
  obs: 'ok',
  material_qtd: null,
}

describe('paraDto: o que vai a campo_sync_producao', () => {
  it('lançamento de quantidade na obra comum: exatamente o registro de antes, sem `medida`', () => {
    expect(paraDto(antigo)).toStrictEqual(REGISTRO_DE_ANTES)
    // gravado depois das frentes, mas de quantidade e sem frente: igual
    expect(
      paraDto({ ...antigo, modoMedicao: 'quantidade', frenteId: null, equipamentoId: null, lado: null, chuva: false, gps: null }),
    ).toStrictEqual(REGISTRO_DE_ANTES)
    expect(paraDto({ ...antigo, excluir: true })).toStrictEqual({ ...REGISTRO_DE_ANTES, excluir: true })
  })

  it('serviço com forma de medir: vai a `medida` com frente, equipamento, lado, medidas, chuva e GPS', () => {
    const gps = {
      inicio: { lat: -17.8, lng: -50.9, precisao_m: 5, posicao_m: 224031.4, em: '2026-11-30T12:01:10.000Z' },
      fim: { lat: -17.81, lng: -50.91, precisao_m: 7, posicao_m: 224400, em: '2026-11-30T14:40:02.000Z' },
    }
    const dto = paraDto({
      ...antigo,
      modoMedicao: 'extensao_largura',
      quantidade: 0.1476,
      frenteId: 'f1',
      equipamentoId: 'tp01',
      lado: 'LE',
      larguraM: 4,
      chuva: true,
      gps,
    })
    expect(dto.medida).toStrictEqual({
      frente_id: 'f1',
      equipamento_id: 'tp01',
      lado: 'LE',
      faixa: null,
      comprimento_m: null,
      largura_m: 4,
      espessura_m: null,
      chuva: true,
      gps,
    })
    expect(dto.quantidade).toBe(0.1476)
  })

  it('serviço de quantidade numa frente: vai a `medida` com a frente; GPS vazio vai como nulo', () => {
    const dto = paraDto({ ...antigo, modoMedicao: 'quantidade', frenteId: 'f2', gps: {} })
    expect(dto.medida).toMatchObject({ frente_id: 'f2', equipamento_id: null, lado: null, chuva: false, gps: null })
  })

  it('remendo: dimensões e faixa, só a posição inicial', () => {
    const dto = paraDto({
      ...antigo,
      modoMedicao: 'dimensoes',
      posicaoFimM: null,
      estacaFinal: null,
      lado: 'LD',
      faixa: 'F2',
      comprimentoM: 3,
      larguraM: 1.2,
      espessuraM: 0.05,
    })
    expect([dto.posicao_inicio_m, dto.posicao_fim_m]).toEqual([200, null])
    expect(dto.medida).toMatchObject({ lado: 'LD', faixa: 'F2', comprimento_m: 3, largura_m: 1.2, espessura_m: 0.05 })
  })
})
