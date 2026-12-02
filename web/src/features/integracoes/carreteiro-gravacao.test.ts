// O que o Carreteiro grava no SIGA (_shared/monito/siga-db.ts e carreteiro-viagens.ts), provado com um SIGA de
// mentira em memória: o número da ficha em duas séries, o volume travado na capacidade do caminhão, o campo
// opcional vazio gravado NULL e o equipamento de carga. As consultas de verdade são provadas contra a cópia local
// (scripts/siga-local/carreteiro-teste.mjs e frota-propria-teste.mjs).
import { describe, expect, it } from 'vitest'
import { comConexao } from '../../../supabase/functions/_shared/monito/ctx'
import { SEM_CAPACIDADE_DE_CARGA } from '../../../supabase/functions/_shared/monito/carreteiro-regras'
import { prepararViagens } from '../../../supabase/functions/_shared/monito/carreteiro-viagens'
import {
  insertViagensRodoviario,
  insertViagensUrbana,
  nextCarreteiroFicha,
  numeroSeguinte,
  type ViagemGravar
} from '../../../supabase/functions/_shared/monito/siga-db'

type Conexao = Parameters<typeof nextCarreteiroFicha>[0]
type Viagem = Parameters<typeof prepararViagens>[0]['viagens'][number]

interface SigaDeMentira {
  /** maior carreteiro_ficha das fichas de terceiro da obra no ano */
  maiorTerceiro?: number | null
  /** maior mve_ficha das linhas do dia (frota própria) da obra no ano */
  maiorProprio?: number | null
  /** cdt_servico_executado: id → nome e a marca de cubagem travada */
  servicos?: Record<number, { nome: string; bloqueio: 'S' | 'N' }>
  /** cdt_mve.mve_capacidade_carga do caminhão, como o MySQL devolve um decimal (texto) */
  capacidade?: string | null
  /** cdt_mve: os equipamentos ativos e não excluídos (o que o SIGA web oferece como equipamento de carga) */
  equipamentos?: number[]
}

/** Responde às leituras e guarda as gravações, como o MySQL faria. */
function siga(d: SigaDeMentira = {}): {
  con: Conexao
  consultas: Array<{ sql: string; p: unknown[] }>
} {
  const consultas: Array<{ sql: string; p: unknown[] }> = []
  const con = {
    query: (sql: string, p: unknown[] = []) => {
      consultas.push({ sql, p })
      let linhas: unknown = []
      if (/^\s*INSERT INTO/i.test(sql)) linhas = { affectedRows: (p[0] as unknown[]).length }
      else if (/SELECT DATE_FORMAT\(NOW\(\)/i.test(sql)) linhas = [{ agora: '2026-11-30 10:00:00' }]
      else if (/MAX\(CAST\(carreteiro_ficha/i.test(sql))
        linhas = [{ max_f: d.maiorTerceiro ?? null }]
      else if (/MAX\(CAST\(mve_ficha/i.test(sql)) linhas = [{ max_f: d.maiorProprio ?? null }]
      else if (/FROM cdt_servico_executado\s+WHERE servico_executado_id IN/i.test(sql))
        linhas = (p[0] as number[])
          .filter((id) => d.servicos?.[id])
          .map((id) => ({
            id,
            nome: d.servicos![id]!.nome,
            inativo: 'N',
            bloqueio_cubagem: d.servicos![id]!.bloqueio
          }))
      else if (/FROM cdt_local_carga/i.test(sql))
        linhas = (p[0] as number[]).map((id) => ({ id, origem: 'J' }))
      else if (/FROM cdt_local_descarga_pavimento_/i.test(sql))
        linhas = (p[0] as number[]).map((id) => ({ id, deposito: 'BF' }))
      else if (/mve_capacidade_carga AS capacidade FROM cdt_mve/i.test(sql))
        linhas = (p[0] as number[]).map((id) => ({ id, capacidade: d.capacidade ?? null }))
      else if (/FROM cdt_mve\s+WHERE mve_deletado = 'N' AND mve_inativo = 'N' AND mve_id IN/i.test(sql))
        linhas = (p[0] as number[])
          .filter((id) => (d.equipamentos ?? []).includes(id))
          .map((id) => ({ id, prefixo: `EQ ${id}`, marca: null, modelo: null }))
      else if (/FROM cdt_contrato_item i/i.test(sql))
        // um item de contrato de carreteiro vigente para o serviço pedido: R$ 2,00, sem garantia
        linhas = [
          {
            servico_executado_id: p[2],
            servico_executado_nome: d.servicos?.[Number(p[2])]?.nome ?? '',
            servico_executado_inativo: 'N',
            servico_executado_bloqueio_cubagem: d.servicos?.[Number(p[2])]?.bloqueio ?? 'N',
            contrato_item_id: 1001,
            contrato_item_garantia: '0.00',
            contrato_item_preco_unitario_produtivo: '2.00',
            dt_inicio: '2026-01-01',
            dt_final: '2026-12-31'
          }
        ]
      else throw new Error(`consulta inesperada: ${sql}`)
      return Promise.resolve([linhas, []])
    }
  } as unknown as Conexao
  return { con, consultas }
}

describe('número da ficha: uma série para o terceiro e outra para a frota própria', () => {
  // a obra piloto: a frota própria está em 819xx e as fichas de terceiro em outra faixa
  const obra = { maiorTerceiro: 147, maiorProprio: 81921 }

  it('ficha de terceiro: o maior carreteiro_ficha da obra no ano, mais um, sem olhar a frota própria', async () => {
    const { con, consultas } = siga(obra)
    expect(await nextCarreteiroFicha(con, 1263, 2026, 'terceiro')).toBe('00148')
    expect(consultas).toHaveLength(1)
    expect(consultas[0]!.sql).toMatch(/FROM mvt_carreteiro/)
    expect(consultas[0]!.sql).not.toMatch(/mvt_mve/)
    expect(consultas[0]!.p).toEqual([1263, 2026])
  })

  it('ficha de frota própria: o maior mve_ficha de linha não excluída da obra no ano, mais um, sem olhar o terceiro', async () => {
    const { con, consultas } = siga(obra)
    expect(await nextCarreteiroFicha(con, 1263, 2026, 'proprio')).toBe('81922')
    expect(consultas).toHaveLength(1)
    expect(consultas[0]!.sql).toMatch(/FROM mvt_mve/)
    expect(consultas[0]!.sql).toMatch(/mve_deletado = 'N'/)
    expect(consultas[0]!.sql).not.toMatch(/mvt_carreteiro/)
    expect(consultas[0]!.p).toEqual([1263, 2026])
  })

  it('série sem nenhuma ficha no ano começa em 00001, cada uma por si', async () => {
    expect(await nextCarreteiroFicha(siga({ maiorProprio: 81921 }).con, 1, 2026, 'terceiro')).toBe(
      '00001'
    )
    expect(await nextCarreteiroFicha(siga({ maiorTerceiro: 147 }).con, 1, 2026, 'proprio')).toBe(
      '00001'
    )
  })

  it('cinco dígitos, com zeros à esquerda', () => {
    expect(numeroSeguinte(null)).toBe('00001')
    expect(numeroSeguinte(undefined)).toBe('00001')
    expect(numeroSeguinte(9)).toBe('00010')
    expect(numeroSeguinte(10147)).toBe('10148')
    expect(numeroSeguinte(81921)).toBe('81922')
  })
})

const gravar = (p: Partial<ViagemGravar> = {}): ViagemGravar => ({
  servicoExecutadoId: 901,
  contratoItemId: 1001,
  localCargaId: 301,
  localDescargaId: 401,
  concreto: 'N',
  nf: null,
  volume: 10,
  cargaHora: '07:10',
  cargaDtFixo: null,
  cargaEstacaOrigem: '100',
  cargaChapaApontador: null,
  descargaHora: '07:40',
  descargaEstacaDescarga: '150',
  descargaBairro: null,
  descargaRua: null,
  descargaLargura: null,
  descargaComprimento: null,
  descargaPosicao: null,
  descargaChapaApontador: null,
  calc: { dtcalc: 1, dtpg: 1, producao: 10, vpgcar: 20, mtransp: 11, qdeVg: 1 },
  ...p
})

/** A linha gravada pelo INSERT, por nome de coluna (a lista de colunas é a do próprio SQL). */
function linhaGravada(
  consulta: { sql: string; p: unknown[] },
  indice = 0
): Record<string, unknown> {
  const colunas = consulta.sql
    .slice(consulta.sql.indexOf('(') + 1, consulta.sql.indexOf(') VALUES'))
    .split(',')
    .map((c) => c.trim())
  const valores = (consulta.p[0] as unknown[][])[indice]!
  expect(valores).toHaveLength(colunas.length)
  return Object.fromEntries(colunas.map((c, i) => [c, valores[i]]))
}

describe('campo opcional vazio é gravado NULL, como o SIGA web', () => {
  it('rodoviária: DT fixo não informado vai NULL; informado (mesmo zero) vai o número', async () => {
    const { con, consultas } = siga()
    await insertViagensRodoviario(
      con,
      77,
      [gravar(), gravar({ cargaDtFixo: 2.5 }), gravar({ cargaDtFixo: 0 })],
      'Fulano'
    )
    const insert = consultas.find((c) => /INSERT INTO mvt_carreteiro_rodoviario/.test(c.sql))!
    expect(linhaGravada(insert, 0).carreteiro_rodoviario_carga_dt_fixo).toBeNull()
    expect(linhaGravada(insert, 1).carreteiro_rodoviario_carga_dt_fixo).toBe(2.5)
    expect(linhaGravada(insert, 2).carreteiro_rodoviario_carga_dt_fixo).toBe(0)
    expect(linhaGravada(insert, 0).carreteiro_rodoviario_carreteiro_id).toBe(77)
  })

  it('rodoviária com NF: largura e comprimento vazios vão NULL; sem NF ficam no padrão da tabela (0,00)', async () => {
    const { con, consultas } = siga()
    await insertViagensRodoviario(
      con,
      77,
      [
        gravar({ concreto: 'S', nf: '123456' }),
        gravar({ concreto: 'S', nf: '123457', descargaLargura: 3.5, descargaComprimento: 120 }),
        gravar({ concreto: 'N' })
      ],
      'Fulano'
    )
    const insert = consultas.find((c) => /INSERT INTO mvt_carreteiro_rodoviario/.test(c.sql))!
    const medidas = (i: number): unknown[] => {
      const l = linhaGravada(insert, i)
      return [
        l.carreteiro_rodoviario_descarga_largura,
        l.carreteiro_rodoviario_descarga_comprimento
      ]
    }
    expect(medidas(0)).toEqual([null, null])
    expect(medidas(1)).toEqual([3.5, 120])
    expect(medidas(2)).toEqual([0, 0])
  })

  it('o equipamento de carga da viagem (`*_mve_id`): o informado na ficha sem NF; em branco, e sempre com NF, NULL', async () => {
    const { con, consultas } = siga()
    const viagens = [
      gravar({ equipamentoCargaId: 701 }),
      gravar(),
      gravar({ equipamentoCargaId: null }),
      // na ficha com NF o campo não existe no SIGA web: a coluna fica NULL mesmo que alguém mande o número
      gravar({ concreto: 'S', nf: '123456', equipamentoCargaId: 701 })
    ]
    await insertViagensRodoviario(con, 77, viagens, 'Fulano')
    await insertViagensUrbana(con, 78, viagens.map((v) => ({ ...v, cargaDtFixo: 4 })), 'Fulano')
    const rod = consultas.find((c) => /INSERT INTO mvt_carreteiro_rodoviario/.test(c.sql))!
    const urb = consultas.find((c) => /INSERT INTO mvt_carreteiro_urbana/.test(c.sql))!
    expect([0, 1, 2, 3].map((i) => linhaGravada(rod, i).carreteiro_rodoviario_mve_id)).toEqual([701, null, null, null])
    expect([0, 1, 2, 3].map((i) => linhaGravada(urb, i).carreteiro_urbana_mve_id)).toEqual([701, null, null, null])
  })

  it('frota própria: o equipamento de carga vai na viagem pendurada na linha do dia', async () => {
    const { con, consultas } = siga()
    await insertViagensRodoviario(con, 9001, [gravar({ equipamentoCargaId: 704 })], 'Fulano', 'mvtMve')
    await insertViagensUrbana(con, 9002, [gravar({ equipamentoCargaId: 704, cargaDtFixo: 4 })], 'Fulano', 'mvtMve')
    const rod = linhaGravada(consultas.find((c) => /INSERT INTO mvt_carreteiro_rodoviario/.test(c.sql))!)
    const urb = linhaGravada(consultas.find((c) => /INSERT INTO mvt_carreteiro_urbana/.test(c.sql))!)
    // o caminhão é o da linha do dia (`*_mvt_mve_id`); `*_mve_id` é a máquina que o carregou
    expect([rod.carreteiro_rodoviario_mvt_mve_id, rod.carreteiro_rodoviario_mve_id]).toEqual([9001, 704])
    expect([urb.carreteiro_urbana_mvt_mve_id, urb.carreteiro_urbana_mve_id]).toEqual([9002, 704])
  })

  it('urbana: largura e comprimento são NOT NULL lá e continuam 0,00; o DT fixo vai como veio', async () => {
    const { con, consultas } = siga()
    await insertViagensUrbana(
      con,
      78,
      [gravar({ concreto: 'S', nf: '1', cargaDtFixo: 4 }), gravar({ cargaDtFixo: 4 })],
      'Fulano'
    )
    const insert = consultas.find((c) => /INSERT INTO mvt_carreteiro_urbana/.test(c.sql))!
    for (const i of [0, 1]) {
      const l = linhaGravada(insert, i)
      expect([
        l.carreteiro_urbana_carga_dt_fixo,
        l.carreteiro_urbana_descarga_largura,
        l.carreteiro_urbana_descarga_comprimento
      ]).toEqual([4, 0, 0])
    }
  })

  it('frota própria: as viagens vão penduradas na linha do dia, com o mesmo NULL', async () => {
    const { con, consultas } = siga()
    await insertViagensRodoviario(con, 9001, [gravar()], 'Fulano', 'mvtMve')
    const insert = consultas.find((c) => /INSERT INTO mvt_carreteiro_rodoviario/.test(c.sql))!
    const l = linhaGravada(insert)
    expect(l.carreteiro_rodoviario_mvt_mve_id).toBe(9001)
    expect('carreteiro_rodoviario_carreteiro_id' in l).toBe(false)
    expect(l.carreteiro_rodoviario_carga_dt_fixo).toBeNull()
  })
})

// A preparação das viagens é a mesma para o caminhão de terceiro e para o da frota própria (carreteiro_enviar e a
// ficha que entra na linha do dia): o que ela decide vale para os dois.
describe('preparação das viagens para gravar', () => {
  const SERVICOS = {
    901: { nome: 'Transporte de material de jazida', bloqueio: 'N' as const },
    904: { nome: 'Transporte de cascalho', bloqueio: 'S' as const }
  }
  const viagem = (p: Partial<Viagem> = {}): Viagem =>
    ({
      id: '11111111-1111-4111-8111-111111111111',
      servicoExecutadoId: 904,
      servicoExecutadoNome: 'Transporte de cascalho',
      mveId: 501,
      localCargaId: 301,
      cargaHora: '07:10',
      cargaEstacaOrigem: '100',
      cargaDtFixo: 2,
      localDescargaId: 402,
      descargaHora: '07:40',
      descargaEstacaDescarga: '150',
      concreto: 'N',
      volume: 7,
      deletado: 'N',
      ...p
    }) as Viagem
  const preparar = (
    d: SigaDeMentira,
    viagens: Viagem[],
    tipo: 'R' | 'U' = 'R'
  ): ReturnType<typeof prepararViagens> =>
    comConexao(siga({ servicos: SERVICOS, ...d }).con, () =>
      prepararViagens({ tipo, mveId: 501, dt: '2026-11-30', viagens })
    )

  it('serviço com a cubagem travada: grava a capacidade do caminhão, seja o que for que o app mandou', async () => {
    const r = await preparar({ capacidade: '14.00' }, [viagem({ volume: 7 })])
    if ('recusa' in r) throw new Error(r.recusa.message)
    const v = r.gravar[0]!
    // 14 m³ × (50 estacas × 20 m + 2 km = 3 km) × R$ 2,00
    expect([v.volume, v.volumeTravado, v.calc.producao, v.calc.vpgcar]).toEqual([14, true, 42, 84])
    // o app nem precisa mandar o volume
    const semVolume = await preparar({ capacidade: '14.00' }, [viagem({ volume: null })])
    expect('recusa' in semVolume ? null : semVolume.gravar[0]!.volume).toBe(14)
  })

  it('serviço sem a marca: grava o volume informado, e a capacidade do caminhão não entra', async () => {
    const r = await preparar({ capacidade: '14.00' }, [
      viagem({ servicoExecutadoId: 901, servicoExecutadoNome: SERVICOS[901].nome, volume: 7 })
    ])
    if ('recusa' in r) throw new Error(r.recusa.message)
    expect([r.gravar[0]!.volume, r.gravar[0]!.volumeTravado]).toEqual([7, undefined])
  })

  it('serviço travado em caminhão sem capacidade (vazia ou zero): a viagem é recusada no campo volume', async () => {
    for (const capacidade of [null, '0.00']) {
      const r = await preparar({ capacidade }, [viagem({ volume: 12 })])
      expect('recusa' in r ? r.recusa : null).toEqual({
        status: 422,
        code: 'VIAGEM_INVALIDA',
        message: `Viagem 1: ${SEM_CAPACIDADE_DE_CARGA}`,
        extra: { viagemId: '11111111-1111-4111-8111-111111111111', campo: 'volume' }
      })
    }
  })

  it('DT fixo não informado vai NULL para gravar, e a conta é a mesma de zero', async () => {
    const semDt = await preparar({ capacidade: '14.00' }, [viagem({ cargaDtFixo: null })])
    const comZero = await preparar({ capacidade: '14.00' }, [viagem({ cargaDtFixo: 0 })])
    if ('recusa' in semDt || 'recusa' in comZero) throw new Error('recusada')
    expect(semDt.gravar[0]!.cargaDtFixo).toBeNull()
    expect(comZero.gravar[0]!.cargaDtFixo).toBe(0)
    expect(semDt.gravar[0]!.calc).toEqual(comZero.gravar[0]!.calc)
    // 14 m³ × 1 km (50 estacas) × R$ 2,00
    expect(semDt.gravar[0]!.calc.vpgcar).toBe(28)
  })

  it('urbana: o DT fixo é obrigatório, então nunca chega vazio à gravação', async () => {
    const r = await preparar(
      { capacidade: '14.00' },
      [viagem({ cargaDtFixo: null, cargaEstacaOrigem: null, descargaEstacaDescarga: null })],
      'U'
    )
    expect('recusa' in r ? [r.recusa.code, r.recusa.extra.campo] : null).toEqual([
      'VIAGEM_INVALIDA',
      'dtFixo'
    ])
  })

  describe('equipamento de carga', () => {
    const OUTRA = '22222222-2222-4222-8222-222222222222'
    const d = { capacidade: '14.00', equipamentos: [701, 704] }

    it('informado e ativo no cadastro do SIGA: vai para gravar; em branco vai nulo', async () => {
      const r = await preparar(d, [viagem({ equipamentoCargaId: 701 }), viagem({ id: OUTRA }), viagem({ id: OUTRA, equipamentoCargaId: null })])
      if ('recusa' in r) throw new Error(r.recusa.message)
      expect(r.gravar.map((v) => v.equipamentoCargaId)).toEqual([701, null, null])
    })

    it('sem equipamento em nenhuma viagem: o cadastro de equipamentos nem é consultado', async () => {
      const s = siga({ servicos: SERVICOS, ...d })
      await comConexao(s.con, () => prepararViagens({ tipo: 'R', mveId: 501, dt: '2026-11-30', viagens: [viagem()] }))
      expect(s.consultas.some((c) => /mve_deletado = 'N' AND mve_inativo = 'N'/.test(c.sql))).toBe(false)
    })

    it('equipamento que não está na lista que o SIGA oferece (inativo, excluído ou inexistente): a viagem é recusada no campo', async () => {
      const r = await preparar(d, [viagem({ equipamentoCargaId: 701 }), viagem({ id: OUTRA, equipamentoCargaId: 999 })])
      expect('recusa' in r ? r.recusa : null).toMatchObject({
        status: 422,
        code: 'EQUIPAMENTO_CARGA_INVALIDO',
        extra: { viagemId: OUTRA, campo: 'equipamentoCarga' }
      })
      expect('recusa' in r ? r.recusa.message : '').toMatch(/^Viagem 2: o equipamento de carga/)
    })

    it('ficha com NF: o campo não existe no SIGA web, então o que vier é ignorado (nem conferido, nem gravado)', async () => {
      const r = await preparar(d, [viagem({ concreto: 'S', nf: '123456', equipamentoCargaId: 999 })])
      if ('recusa' in r) throw new Error(r.recusa.message)
      expect(r.gravar[0]!.equipamentoCargaId).toBeNull()
    })
  })
})
