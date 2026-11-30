// Portado de backend/test/carreteiroRegras.test.ts do Monito Mobile: as regras do Carreteiro são as do SIGA.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  arred2Siga,
  arredondarParaGravar,
  bloqueadoPorTransferencia,
  calcularViagem,
  classificarFalhaSync,
  concretoDivergente,
  hojeSP,
  meioParaCima,
  normalizarViagem,
  SEM_CAPACIDADE_DE_CARGA,
  validarViagem,
  valorFicha,
  volumeDaViagem,
  volumeTravado,
  type CtxRegras,
  type ViagemRegra
} from '../../../supabase/functions/_shared/monito/carreteiro-regras'

// Testes mínimos da seção 9 do APP-CARRETEIRO-ALINHAMENTO-SIGA.md.

function ctx(
  o: { servicoNome?: string; inativo?: boolean; origem?: string; deposito?: string } = {}
): CtxRegras {
  return {
    servico: () => ({
      nome: o.servicoNome ?? 'Transporte comercial de brita 1',
      inativo: o.inativo ?? false
    }),
    localCarga: () => ({ origem: o.origem ?? 'U' }),
    localDescarga: () => ({ deposito: o.deposito ?? 'CE' })
  }
}

function viagem(p: Partial<ViagemRegra> = {}): ViagemRegra {
  return {
    servicoExecutadoId: 1,
    localCargaId: 10,
    localDescargaId: 20,
    cargaHora: '08:00',
    descargaHora: '09:00',
    cargaDtFixo: 5,
    cargaEstacaOrigem: null,
    descargaEstacaDescarga: null,
    cargaChapaApontador: null,
    descargaChapaApontador: null,
    descargaBairro: null,
    descargaRua: null,
    descargaLargura: null,
    descargaComprimento: null,
    descargaPosicao: null,
    volume: 10,
    nf: null,
    concreto: 'N',
    qdeVg: 1,
    ...p
  }
}

// As regras existem em dois lugares de propósito, como no Monito: no conector (quem decide) e no app de campo
// (para o apontador ver o erro antes de enviar). As duas cópias têm de ser iguais.
describe('arquivo compartilhado', () => {
  it('o conector e o app de campo têm cópias idênticas das regras', () => {
    const ler = (rel: string): string =>
      readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
    expect(ler('../../../../campo/src/features/carreteiroSiga/carreteiroRegras.ts')).toBe(
      ler('../../../supabase/functions/_shared/monito/carreteiro-regras.ts')
    )
  })
})

describe('calcularViagem', () => {
  it('1. urbana usa a garantia como distância mínima', () => {
    const r = calcularViagem('U', viagem({ cargaDtFixo: 5, volume: 10 }), { garantia: 8, preco: 2 })
    expect(r.dtpg).toBe(8)
    expect(r.producao).toBe(80)
    expect(r.vpgcar).toBe(160)
    expect(r.mtransp).toBeNull()
  })

  it('2. rodoviária soma o trecho em estacas ao DT fixo', () => {
    const r = calcularViagem(
      'R',
      viagem({
        cargaEstacaOrigem: '100',
        descargaEstacaDescarga: '150',
        cargaDtFixo: 2,
        volume: 10
      }),
      { garantia: null, preco: null }
    )
    expect(r.dtcalc).toBeCloseTo(3, 10)
    expect(r.producao).toBeCloseTo(30, 10)
    expect(r.mtransp).toBeCloseTo(13, 10)
  })

  it('3. estacas invertidas dão o mesmo resultado (abs)', () => {
    const a = calcularViagem(
      'R',
      viagem({ cargaEstacaOrigem: '100', descargaEstacaDescarga: '150', cargaDtFixo: 2 }),
      {
        garantia: null,
        preco: 1
      }
    )
    const b = calcularViagem(
      'R',
      viagem({ cargaEstacaOrigem: '150', descargaEstacaDescarga: '100', cargaDtFixo: 2 }),
      {
        garantia: null,
        preco: 1
      }
    )
    expect(b).toEqual(a)
  })

  it('4. qde_vg enviado como 3 é gravado 1 e não muda a produção', () => {
    const v = viagem({ qdeVg: 3 })
    const n = normalizarViagem('U', 'N', v, ctx())
    expect(n.qdeVg).toBe(1)
    expect(calcularViagem('U', v, { garantia: 0, preco: 1 }).producao).toBe(50)
  })

  it('valor da ficha arredonda só o total', () => {
    const r = [0.004, 0.004, 0.004].map((vp) => ({
      dtcalc: 0,
      dtpg: 0,
      producao: 0,
      vpgcar: vp,
      mtransp: null,
      qdeVg: 1 as const
    }))
    expect(valorFicha(r)).toBe(0.01)
  })
})

describe('validarViagem', () => {
  it('viagem completa não tem erro', () => {
    expect(validarViagem('U', viagem(), ctx())).toEqual([])
  })

  it('5. serviço "km" exige DT fixo contido no nome', () => {
    const c = ctx({ servicoNome: 'DMT 15 km' })
    expect(validarViagem('R', viagem({ cargaDtFixo: 15 }), c)).toEqual([])
    expect(validarViagem('R', viagem({ cargaDtFixo: 20 }), c).map((e) => e.campo)).toEqual([
      'dtFixo'
    ])
    // limitação conhecida do SIGA: "1" aparece dentro de "15"
    expect(validarViagem('R', viagem({ cargaDtFixo: 1 }), c)).toEqual([])
  })

  it('DT fixo é obrigatório no urbano e opcional no rodoviário sem "km"', () => {
    expect(validarViagem('U', viagem({ cargaDtFixo: null }), ctx()).map((e) => e.mensagem)).toEqual(
      ['Preencha a DT fixo (km)']
    )
    expect(validarViagem('R', viagem({ cargaDtFixo: null }), ctx())).toEqual([])
  })

  it('6. rodoviária com destino pista exige estaca de descarga', () => {
    const erros = validarViagem('R', viagem({ cargaEstacaOrigem: '00010' }), ctx({ deposito: 'P' }))
    expect(erros).toEqual([{ campo: 'estacaDescarga', mensagem: 'Preencha a estaca/descarga!' }])
  })

  it('estacas: zeradas e iguais são recusadas', () => {
    expect(
      validarViagem(
        'R',
        viagem({ cargaEstacaOrigem: '0', descargaEstacaDescarga: '5' }),
        ctx()
      ).map((e) => e.mensagem)
    ).toEqual(['A estaca origem não pode ser zerada!'])
    expect(
      validarViagem(
        'R',
        viagem({ cargaEstacaOrigem: '7', descargaEstacaDescarga: '007' }),
        ctx()
      ).map((e) => e.mensagem)
    ).toEqual(['A estaca origem e a descarga devem ser diferentes!'])
  })

  it('volume é obrigatório mesmo sem NF; hora de carga não passa da descarga', () => {
    const erros = validarViagem(
      'U',
      viagem({ volume: null, cargaHora: '10:00', descargaHora: '09:59' }),
      ctx()
    )
    expect(erros.map((e) => e.mensagem)).toEqual([
      'Preencha o volume!',
      'A hora carga deverá ser menor que a hora descarga'
    ])
    expect(
      validarViagem('U', viagem({ cargaHora: '10:00', descargaHora: '10:00' }), ctx())
    ).toEqual([])
  })

  it('serviço inativo é recusado', () => {
    expect(validarViagem('U', viagem(), ctx({ inativo: true })).map((e) => e.campo)).toEqual([
      'servico'
    ])
  })
})

// No SIGA web, serviço com `servico_executado_bloqueio_cubagem = 'S'` troca o campo de volume por um valor fixo: a
// capacidade de carga do caminhão da ficha (cdtServicoExecutadoActionRecuperarCapacidadeCarga).
describe('volume travado na capacidade do caminhão', () => {
  const travado = (capacidadeCarga: number | string | null | undefined): CtxRegras => ({
    ...ctx(),
    servico: () => ({ nome: 'Transporte de cascalho', inativo: false, bloqueioCubagem: true }),
    capacidadeCarga
  })
  const livre: CtxRegras = { ...ctx(), capacidadeCarga: 14 }

  it('serviço com a marca: o volume que vale é a capacidade, seja o que for que veio', () => {
    const v = viagem({ volume: 7 })
    expect(volumeTravado(v.servicoExecutadoId, travado(14))).toBe(true)
    expect(volumeDaViagem(v, travado(14))).toBe(14)
    expect(normalizarViagem('U', 'N', v, travado(14)).volume).toBe(14)
    // o volume que veio nem é lido: vazio ou zero não é erro
    expect(validarViagem('U', viagem({ volume: null }), travado(14))).toEqual([])
    expect(validarViagem('U', viagem({ volume: 0 }), travado(14))).toEqual([])
    // a conta sai da viagem normalizada: 14 × 5 km × R$ 2,00
    const r = calcularViagem('U', normalizarViagem('U', 'N', v, travado(14)), {
      garantia: 0,
      preco: 2
    })
    expect([r.producao, r.vpgcar]).toEqual([70, 140])
  })

  it('serviço sem a marca: o volume é o informado e a capacidade do caminhão não entra', () => {
    const v = viagem({ volume: 7 })
    expect(volumeTravado(v.servicoExecutadoId, livre)).toBe(false)
    expect(volumeDaViagem(v, livre)).toBe(7)
    expect(normalizarViagem('U', 'N', v, livre).volume).toBe(7)
    expect(validarViagem('U', viagem({ volume: null }), livre).map((e) => e.mensagem)).toEqual([
      'Preencha o volume!'
    ])
  })

  it('caminhão sem capacidade no cadastro (vazia ou zero): a viagem do serviço travado é recusada no volume', () => {
    for (const semCapacidade of [null, undefined, 0, '0.00', ''])
      expect(validarViagem('R', viagem({ volume: 12 }), travado(semCapacidade))).toEqual([
        { campo: 'volume', mensagem: SEM_CAPACIDADE_DE_CARGA }
      ])
    expect(volumeDaViagem(viagem({ volume: 12 }), travado(null))).toBeNull()
  })

  it('a capacidade vem do banco como texto decimal e vale do mesmo jeito', () => {
    expect(validarViagem('U', viagem({ volume: null }), travado('14.50'))).toEqual([])
    const r = calcularViagem('U', normalizarViagem('U', 'N', viagem(), travado('14.50')), {
      garantia: 0,
      preco: 1
    })
    expect(r.producao).toBe(72.5)
  })
})

describe('ficha e normalização', () => {
  it('7. ficha com NF e uma viagem sem NF é detectada', () => {
    expect(concretoDivergente('S', [{ concreto: 'S' }, { concreto: 'N' }])).toBe(1)
    expect(concretoDivergente('S', [{ concreto: 'S' }])).toBe(-1)
  })

  it('12. destino que não aceita posição grava posição nula', () => {
    expect(
      normalizarViagem('R', 'N', viagem({ descargaPosicao: 'LD' }), ctx({ deposito: 'CE' }))
        .descargaPosicao
    ).toBeNull()
    expect(
      normalizarViagem('R', 'N', viagem({ descargaPosicao: 'LD' }), ctx({ deposito: 'P' }))
        .descargaPosicao
    ).toBe('LD')
    expect(
      normalizarViagem('U', 'N', viagem({ descargaPosicao: 'LE' }), ctx({ deposito: 'R' }))
        .descargaPosicao
    ).toBe('LE')
  })

  it('sem concreto, NF/largura/comprimento somem; apontador urbano vazio vira 000000', () => {
    const n = normalizarViagem(
      'U',
      'N',
      viagem({ nf: '123', descargaLargura: 3, descargaComprimento: 4 }),
      ctx()
    )
    expect([n.nf, n.descargaLargura, n.descargaComprimento, n.descargaChapaApontador]).toEqual([
      null,
      null,
      null,
      '000000'
    ])
    expect(
      normalizarViagem('R', 'S', viagem({ nf: '123', cargaChapaApontador: 'AB12' }), ctx())
    ).toMatchObject({
      nf: '123',
      concreto: 'S',
      cargaChapaApontador: null
    })
  })
})

describe('transferência', () => {
  // A (id 1) transfere para B (id 2) no dia 10
  const ult = { dt: '2026-09-10', destinoId: 2 }
  it('9. só quem recebeu lança no dia e depois; quem recebeu não lança antes', () => {
    expect(bloqueadoPorTransferencia('2026-09-10', ult, 1)).toBe(true)
    expect(bloqueadoPorTransferencia('2026-09-10', ult, 2)).toBe(false)
    expect(bloqueadoPorTransferencia('2026-09-11', ult, 1)).toBe(true)
    expect(bloqueadoPorTransferencia('2026-09-09', ult, 2)).toBe(true)
    expect(bloqueadoPorTransferencia('2026-09-09', ult, 1)).toBe(false)
    expect(bloqueadoPorTransferencia('2026-09-09', null, 1)).toBe(false)
  })
})

describe('datas e sync', () => {
  it('10. ficha criada às 22h em São Paulo fica com a data do mesmo dia', () => {
    expect(hojeSP(new Date('2026-09-14T22:00:00-03:00'))).toBe('2026-09-14')
    expect(hojeSP(new Date('2026-09-15T01:30:00Z'))).toBe('2026-09-14')
  })

  it('11. erro de negócio vira REJEITADA; rede e 5xx reenviam', () => {
    for (const s of [400, 403, 404, 409, 422]) expect(classificarFalhaSync(s)).toBe('REJEITADA')
    for (const s of [0, 401, 408, 429, 500, 503]) expect(classificarFalhaSync(s)).toBe('REENVIAR')
  })
})

// Viagens reais do projeto 174, lidas do SIGA em 29/11/2026 (gravadas pelo SIGA web): produção e valor.
describe('arredondamento da produção e do valor igual ao do SIGA web', () => {
  const real = (
    volume: string,
    origem: string,
    descarga: string
  ): ReturnType<typeof arredondarParaGravar> =>
    arredondarParaGravar(
      'R',
      calcularViagem(
        'R',
        {
          volume,
          cargaDtFixo: null,
          cargaEstacaOrigem: origem,
          descargaEstacaDescarga: descarga
        } as never,
        { preco: 0.75, garantia: 0 }
      )
    )
  it('21,25 × 90,38 = 1920,575 grava 1920,58 (o arredondamento direto dava 1920,57)', () => {
    const r = real('21.25', '01150', '05669')
    expect([r.dtcalc, r.dtpg, r.producao, r.vpgcar, r.mtransp]).toEqual([
      90.38, 90.38, 1920.58, 1440.43, 111.63
    ])
  })
  it('22,79 × 90,54 × 0,75 = 1547,55495 grava 1547,56 (4 casas e depois 2)', () => {
    const r = real('22.79', '01150', '05677')
    expect([r.dtcalc, r.dtpg, r.producao, r.vpgcar, r.mtransp]).toEqual([
      90.54, 90.54, 2063.41, 1547.56, 113.33
    ])
  })
  it('meio para cima sobre o decimal, com sinal e com valor já redondo', () => {
    expect(meioParaCima(1920.575, 2)).toBe(1920.58)
    expect(meioParaCima(1.005, 2)).toBe(1.01)
    expect(meioParaCima(-1.005, 2)).toBe(-1.01)
    expect(meioParaCima(125, 2)).toBe(125)
    expect(arred2Siga(0)).toBe(0)
  })
  it('o valor da ficha continua sendo a soma sem arredondar, arredondada uma vez (ficha real: 1547,55)', () => {
    const cru = calcularViagem(
      'R',
      {
        volume: '22.79',
        cargaDtFixo: null,
        cargaEstacaOrigem: '01150',
        descargaEstacaDescarga: '05677'
      } as never,
      { preco: 0.75, garantia: 0 }
    )
    expect(valorFicha([cru])).toBe(1547.55)
  })
})
