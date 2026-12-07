import { describe, expect, it } from 'vitest'
import { montarContextoLocal } from './contextoLocal'
import {
  equipesDaObra,
  itensDoPacotePd,
  lerPacotePd,
  partesDoPacotePd,
  servicosDoPar,
  type DetalheDoEquipamento,
  type PacotePdLido,
} from './pacoteParteDiaria'
import type { ContextoEpp, ContextoMve } from './tipos'

/**
 * O contexto montado no aparelho com o pacote guardado. Aqui as regras são conferidas com pacotes escritos à mão; a
 * igualdade com o que o servidor responde em `parte_diaria_contexto` é provada contra a cópia local do SIGA
 * (`web/scripts/siga-local/pacotes-teste.mjs`).
 */

const HOJE = '2026-11-30'
const ONTEM = '2026-11-29'

const contrato = (p: Record<string, unknown> = {}) => ({
  contratoItemId: 1101,
  garantia: 0,
  pup: 180,
  pui: 90,
  formularioMedicao: 'MVE',
  unidade: 'h',
  dtInicio: '2026-01-01',
  dtFinal: '2027-12-31',
  projetoId: 174,
  projetoCmve: false,
  servicoId: null,
  tp: 'MVE',
  ...p,
})
const linha = (p: Record<string, unknown> = {}) => ({
  sigaMveId: 10,
  dt: ONTEM,
  obraId: 1,
  obraCodigo: '6.508',
  servicoId: 911,
  servicoNome: 'Escavação',
  servicoGrupoId: 1,
  inicio: 1250,
  termino: 1258,
  chapa: '000000',
  equipeId: 5,
  hInicio: '07:00',
  hFim: '17:00',
  chefeEquipeId: 2,
  transferenciaId: 20,
  medicaoGerada: 'N',
  ...p,
})
const transferencia = (p: Record<string, unknown> = {}) => ({
  id: 20,
  dt: '2026-01-01',
  destinoId: 2,
  origemId: null,
  origemDt: null,
  origemAnteriorId: null,
  origemAnteriorDt: null,
  ...p,
})
const detalhe = (p: Record<string, unknown> = {}) => ({
  contratos: [contrato()],
  avisos: [],
  transferencia: transferencia(),
  hodometroBase: { id: 20, hodometro: 1250 },
  transferenciasRecentes: [],
  linhas: [],
  ultimoDtChefe: null,
  ...p,
})
const sessaoDoApoio = {
  usuarioId: 1,
  perfil: 'SU',
  admin: false,
  chefeSessaoId: 2,
  permissoes: { inserirMve: true, inserirEpp: true, inibirRetroativo: false },
}
const mve = (p: Record<string, unknown> = {}) => ({
  id: 701,
  prefixo: 'ES-12',
  marca: 'Caterpillar',
  modelo: '320',
  subgrupo: 'Escavadeira',
  tipo: 'M',
  mveTp: 'M',
  apresentarFicha: false,
  primeiroHorimetro: 100,
  chefeEquipeCadastralId: 2,
  chefeEquipeListaId: 2,
  medicaoGerada: false,
  qtdMovimentacao: 0,
  ...p,
})

function pacote(p: {
  mves?: unknown[]
  detalhes?: Record<string, unknown>
  sessoes?: unknown
  chefesDoProjeto?: number[]
  dt?: string
  janela?: unknown
}): PacotePdLido {
  return lerPacotePd({
    ok: true,
    versao: 2,
    modo: 'ligada',
    hoje: p.dt ?? HOJE,
    dt: p.dt ?? HOJE,
    sessoes: p.sessoes ?? { MVE: sessaoDoApoio, EPP: sessaoDoApoio },
    configs: { difKm: 1600, difHora: 22, horaInicioFim: 24, diasRetroativo: 270 },
    mves: p.mves ?? [mve()],
    obras: [
      { id: 1, codigo: '6.508', nome: 'Obra rodoviária', projetoId: 174, projetoCmve: false },
      { id: 2, codigo: '6.508-U', nome: 'Travessia', projetoId: 174, projetoCmve: false },
    ],
    servicos: [
      { id: 911, nome: 'Escavação', isento: false, grupoId: 1, grupoNome: 'Produção', inativo: false },
      { id: 912, nome: 'Carga', isento: false, grupoId: 1, grupoNome: 'Produção', inativo: false },
      { id: 950, nome: 'Manutenção', isento: true, grupoId: 4, grupoNome: 'manutencao-e-mecanica', inativo: false },
    ],
    universais: [950],
    servicosPorSubgrupo: { '7': [911, 912] },
    servicosPorObra: { '1': [911], '2': [912] },
    subgrupoPorMve: { '701': 7, '801': null },
    equipesPorProjeto: { '174': [{ id: 5, nome: 'Terraplenagem', encarregadoId: 4, encarregadoNome: 'João' }] },
    resumoDia: {},
    chefesDoProjeto: p.chefesDoProjeto ?? [2],
    janela: p.janela,
    detalhes: p.detalhes ?? { '701': detalhe() },
  })
}

function montar(p: PacotePdLido, dt: string, mveId = 701, hoje = dt) {
  const m = p.mves.find((x) => x.id === mveId)!
  const ctx = montarContextoLocal({
    base: p.base,
    mve: m,
    detalhe: p.detalhes[String(mveId)] as DetalheDoEquipamento,
    dt,
    hoje,
  })
  if (!ctx) throw new Error('sem contexto')
  return ctx
}
const montarMve = (...a: Parameters<typeof montar>) => montar(...a) as ContextoMve
const montarEpp = (...a: Parameters<typeof montar>) => montar(...a) as ContextoEpp

describe('pacote da Parte Diária no aparelho', () => {
  it('fica em partes: a base, a lista, o resumo e um detalhe por equipamento', () => {
    const p = pacote({ detalhes: { '701': detalhe(), '801': detalhe() } })
    expect(partesDoPacotePd(p).map((x) => x.parte)).toEqual(['base', 'mves', 'resumo', 'd:701', 'd:801'])
    expect(itensDoPacotePd(p)).toEqual({
      equipamentos: 1,
      obras: 2,
      comDetalhe: 2,
      semDetalhe: 0,
      foraDoProjeto: 0,
    })
  })

  it('serviços do par (equipamento, obra): os do subgrupo que a obra tem, mais os universais, em ordem de nome', () => {
    const { base } = pacote({})
    expect(servicosDoPar(base, 701, 1)?.map((s) => s.id)).toEqual([911, 950])
    expect(servicosDoPar(base, 701, 2)?.map((s) => s.id)).toEqual([912, 950])
    // equipamento sem subgrupo: só os universais; equipamento que não veio no pacote: não dá para afirmar
    expect(servicosDoPar(base, 801, 1)?.map((s) => s.id)).toEqual([950])
    expect(servicosDoPar(base, 999, 1)).toBeNull()
  })

  it('equipes: as do projeto da obra; obra que não está no pacote não tem lista', () => {
    const { base } = pacote({})
    expect(equipesDaObra(base, 1)).toMatchObject([{ id: 5, nome: 'Terraplenagem', encarregadoNome: 'João' }])
    expect(equipesDaObra(base, 77)).toBeNull()
  })
})

describe('contexto de máquina montado no aparelho', () => {
  it('dia novo: o contrato do mês e do dia, as obras do chefe e o horímetro da última transferência', () => {
    const c = montarMve(pacote({}), HOJE)
    expect(c).toMatchObject({
      tipo: 'MVE',
      modo: 'ligada',
      dt: HOJE,
      mes: '2026-11',
      diasNoMes: 30,
      sessao: { usuarioId: 1, perfil: 'SU', admin: false, chefeSessaoId: 2 },
      contratoMes: { contratoItemId: 1101, pup: 180, formularioMedicao: 'MVE', dtInicio: '2026-01-01', dtFinal: '2027-12-31' },
      transferencia: { id: 20, dt: '2026-01-01' },
      bloqueios: [],
      configs: { difHora: 22 },
      dia: { modo: 'DIA_NOVO', motivo: null, linhasHoje: [], horimetroSugerido: 1250 },
    })
    expect(c.obras.map((o) => o.id)).toEqual([1, 2])
    expect(c.contratos).toMatchObject([{ contratoItemId: 1101, projetoId: 174 }])
  })

  it('equipamento que nunca foi lançado nem transferido com hodômetro: o primeiro horímetro do cadastro', () => {
    const p = pacote({ detalhes: { '701': detalhe({ hodometroBase: null }) } })
    expect(montarMve(p, HOJE).dia.horimetroSugerido).toBe(100)
  })

  it('com linha de ontem: hoje é dia novo e parte do término dela; ontem é fração', () => {
    const p = pacote({
      detalhes: { '701': detalhe({ linhas: [linha()], ultimoDtChefe: ONTEM }) },
    })
    const hoje = montarMve(p, HOJE)
    expect(hoje.dia).toMatchObject({ modo: 'DIA_NOVO', horimetroSugerido: 1258, linhasHoje: [] })
    // a próxima linha herda a obra, o serviço e as horas da última conhecida
    expect(hoje.linhasMes).toMatchObject([{ sigaMveId: 10, dt: ONTEM, servicoId: 911, termino: 1258 }])
    const ontem = montarMve(p, ONTEM, 701, HOJE)
    expect(ontem.dia).toMatchObject({ modo: 'FRACOES', horimetroSugerido: 1258 })
    expect(ontem.dia.linhasHoje).toHaveLength(1)
  })

  it('o dia já tem linha de outro chefe: quem não é administrador não fraciona (bloqueado, outro chefe)', () => {
    const p = pacote({
      detalhes: { '701': detalhe({ linhas: [linha({ dt: HOJE, chefeEquipeId: 9, transferenciaId: 20 })] }) },
    })
    const c = montarMve(p, HOJE)
    expect(c.dia.modo).toBe('BLOQUEADO')
    expect(c.dia.message).toBeTruthy()
  })

  it('fração de um dia que não é o último lançado pelo chefe: bloqueado, com a frase do SIGA', () => {
    const p = pacote({
      detalhes: {
        '701': detalhe({
          linhas: [linha(), linha({ sigaMveId: 11, dt: HOJE, inicio: 1258, termino: 1266 })],
          ultimoDtChefe: HOJE,
        }),
      },
    })
    expect(montarMve(p, HOJE).dia.modo).toBe('FRACOES')
    expect(montarMve(p, ONTEM, 701, HOJE).dia).toMatchObject({
      modo: 'BLOQUEADO',
      motivo: 'OUTRO_CHEFE',
      message: 'Só é possível fracionar o último dia lançado pelo próprio chefe de equipe.',
    })
  })

  it('medição gerada e falta de permissão viram bloqueio; a medição só vale no mês do pacote', () => {
    const p = pacote({
      mves: [mve({ medicaoGerada: true })],
      sessoes: {
        MVE: { ...sessaoDoApoio, permissoes: { inserirMve: false, inserirEpp: true, inibirRetroativo: false } },
        EPP: sessaoDoApoio,
      },
    })
    expect(montarMve(p, HOJE).bloqueios.map((b) => b.code)).toEqual(['SEM_PERMISSAO_METODO', 'MEDICAO_GERADA'])
    expect(montarMve(p, '2026-12-01').bloqueios.map((b) => b.code)).toEqual(['SEM_PERMISSAO_METODO'])
  })

  it('virada do mês: o contrato do mês novo sai da janela guardada; sem contrato no mês, bloqueia', () => {
    const p = pacote({
      detalhes: {
        '701': detalhe({
          contratos: [
            contrato({ contratoItemId: 1101, dtFinal: '2026-11-30' }),
            contrato({ contratoItemId: 1150, dtInicio: '2026-12-01', dtFinal: '2026-12-31', pup: 200 }),
          ],
          linhas: [linha({ dt: HOJE, inicio: 1258, termino: 1270 })],
          ultimoDtChefe: HOJE,
          avisos: ['aviso do mês do pacote'],
        }),
      },
    })
    // em novembro vale o item 1101; em dezembro, o 1150, e o dia é novo, partindo do último término conhecido
    expect(montarMve(p, HOJE)).toMatchObject({ contratoMes: { contratoItemId: 1101 }, avisos: ['aviso do mês do pacote'] })
    const dezembro = montarMve(p, '2026-12-01')
    expect(dezembro).toMatchObject({
      mes: '2026-12',
      diasNoMes: 31,
      contratoMes: { contratoItemId: 1150, pup: 200, dtInicio: '2026-12-01', dtFinal: '2026-12-31' },
      avisos: [],
      bloqueios: [],
      dia: { modo: 'DIA_NOVO', horimetroSugerido: 1270, contratoDia: { contratoItemId: 1150 } },
    })
    // um mês depois o equipamento não tem mais contrato: o lançamento é bloqueado com a frase do SIGA
    const janeiro = montarMve(p, '2027-01-02')
    expect(janeiro.contratoMes).toBeNull()
    expect(janeiro.bloqueios).toEqual([
      { code: 'SEM_CONTRATO_NO_MES', message: 'Não existe nenhum contrato nesta data de vigência!' },
    ])
    expect(janeiro.dia.horimetroSugerido).toBeNull()
  })

  it('data depois da janela de contratos do pacote: o aparelho não diz que não há contrato, pede para atualizar', () => {
    const janela = { contratosDesde: '2026-11-01', contratosAte: '2026-12-31', linhasDesde: ONTEM }
    const p = pacote({ janela, detalhes: { '701': detalhe({ contratos: [contrato({ dtFinal: '2026-12-31' })] }) } })
    expect(p.base.contratosAte).toBe('2026-12-31')
    // dentro da janela, a frase é a do SIGA; depois dela, o aparelho não sabe
    expect(montarMve(p, '2026-12-31').bloqueios).toEqual([])
    expect(montarMve(p, '2027-01-02').bloqueios).toEqual([
      {
        code: 'LISTAS_NAO_COBREM_A_DATA',
        message:
          'As listas guardadas no aparelho trazem os contratos até 31/12/2026. Conecte-se à internet para atualizar as listas e lançar esta data.',
      },
    ])
    const semContrato = pacote({ janela, detalhes: { '701': detalhe({ contratos: [contrato({ dtFinal: '2026-11-30' })] }) } })
    expect(montarMve(semContrato, '2026-12-01').bloqueios.map((b) => b.code)).toEqual(['SEM_CONTRATO_NO_MES'])
  })

  it('contrato no mês mas não na data: bloqueio da data; e o dia fora da vigência do mês fica bloqueado', () => {
    const p = pacote({
      detalhes: { '701': detalhe({ contratos: [contrato({ dtInicio: '2026-11-30', dtFinal: '2026-12-31' })] }) },
    })
    const c = montarMve(p, ONTEM, 701, HOJE)
    expect(c.bloqueios).toEqual([
      { code: 'SEM_CONTRATO_NA_DATA', message: 'Não existe nenhum contrato vigente na data 29/11/2026' },
    ])
    expect(c.dia).toMatchObject({ modo: 'BLOQUEADO', motivo: 'FORA_CONTRATO' })
  })

  it('transferência recente: o hodômetro dela no dia, no dia seguinte e como início', () => {
    const p = pacote({
      detalhes: {
        '701': detalhe({
          transferencia: transferencia({ id: 31, dt: HOJE, origemId: 2, origemDt: '2026-01-01' }),
          transferenciasRecentes: [{ id: 31, dt: HOJE, hodometro: 1400 }],
          linhas: [linha()],
        }),
      },
    })
    const ontem = montarMve(p, ONTEM, 701, HOJE)
    expect(ontem.dia).toMatchObject({
      horimetroSugerido: 1258,
      hodometroTransferenciaNoDia: null,
      hodometroTransferenciaDiaSeguinte: 1400,
    })
    const hoje = montarMve(p, HOJE)
    expect(hoje.dia).toMatchObject({ horimetroSugerido: 1400, hodometroTransferenciaNoDia: 1400 })
  })

  it('contrato por produção não tem horímetro inicial', () => {
    const p = pacote({ detalhes: { '701': detalhe({ contratos: [contrato({ formularioMedicao: 'P' })] }) } })
    expect(montarMve(p, HOJE)).toMatchObject({
      contratoMes: { formularioMedicao: 'P' },
      dia: { horimetroSugerido: null },
    })
  })

  it('administrador: as obras são as do chefe responsável pelo equipamento; sem o projeto, nenhuma', () => {
    const admin = { usuarioId: 8, perfil: 'AS', admin: true, chefeSessaoId: null, permissoes: sessaoDoApoio.permissoes }
    const p = pacote({
      sessoes: { MVE: admin, EPP: admin },
      mves: [mve(), mve({ id: 702, prefixo: 'MN-07', chefeEquipeListaId: 55, chefeEquipeCadastralId: 55 })],
      detalhes: {
        '701': detalhe(),
        '702': detalhe({ transferencia: transferencia({ id: 40, destinoId: 55 }) }),
      },
    })
    expect(montarMve(p, HOJE, 701).obras).toHaveLength(2)
    expect(montarMve(p, HOJE, 702).obras).toEqual([])
  })

  it('usuário que não lança no módulo do equipamento: não há contexto', () => {
    const p = pacote({ sessoes: { MVE: { recusa: { code: 'X', message: 'sem acesso' } }, EPP: sessaoDoApoio } })
    expect(
      montarContextoLocal({ base: p.base, mve: p.mves[0]!, detalhe: p.detalhes['701']!, dt: HOJE, hoje: HOJE }),
    ).toBeNull()
    expect(p.base.recusas).toEqual({ MVE: 'sem acesso', EPP: null })
  })
})

describe('contexto de pequeno porte montado no aparelho', () => {
  const placa = mve({ id: 801, prefixo: 'PV-30', tipo: 'E', mveTp: 'E' })
  const periodo = (p: Record<string, unknown> = {}) => ({
    sigaEppId: 5,
    obraId: 1,
    obraCodigo: '6.508',
    servicoId: 911,
    servicoNome: 'Escavação',
    dtInicial: '2026-11-01',
    dtFinal: '2026-11-10',
    valor: 1000,
    isento: false,
    pup: 3000,
    chefeEquipeId: 2,
    transferenciaId: 26,
    medicaoGerada: 'N',
    ...p,
  })
  const epp = (d: Record<string, unknown> = {}) =>
    pacote({
      mves: [placa],
      detalhes: {
        '801': detalhe({ contratos: [contrato({ contratoItemId: 1106, pup: 3000, tp: 'EPP', unidade: 'mês' })], ...d }),
      },
    })

  it('os períodos do mês, o valor realizado e se dá para inserir', () => {
    const c = montarEpp(epp({ periodos: [periodo(), periodo({ sigaEppId: 6, dtInicial: '2026-11-11', dtFinal: '2026-11-20', valor: 500 })] }), HOJE, 801)
    expect(c).toMatchObject({
      tipo: 'EPP',
      contratoMes: { contratoItemId: 1106, pup: 3000 },
      valorRealizadoMes: 1500,
      podeInserir: true,
      motivo: null,
      ultimaDtFinalOutroChefe: null,
    })
    expect(c.linhasMes.map((l) => [l.dtInicial, l.dtFinal, l.pup])).toEqual([
      ['2026-11-01', '2026-11-10', 3000],
      ['2026-11-11', '2026-11-20', 3000],
    ])
  })

  it('período com medição gerada, equipamento transferido para outro chefe e período de outro chefe', () => {
    expect(montarEpp(epp({ periodos: [periodo({ medicaoGerada: 'S' })] }), HOJE, 801)).toMatchObject({
      podeInserir: false,
      motivo: 'MEDICAO_GERADA',
    })
    expect(montarEpp(epp({ transferencia: transferencia({ destinoId: 9 }) }), HOJE, 801)).toMatchObject({
      podeInserir: false,
      motivo: 'OUTRO_CHEFE',
      message: 'A MVE foi transferida para outro chefe de equipe.',
    })
    expect(
      montarEpp(epp({ periodos: [periodo({ chefeEquipeId: 9, dtFinal: '2026-11-12' })] }), HOJE, 801)
        .ultimaDtFinalOutroChefe,
    ).toBe('2026-11-12')
  })

  it('virada do mês: os períodos guardados eram do mês anterior; no mês novo não há nenhum', () => {
    const c = montarEpp(epp({ periodos: [periodo()] }), '2026-12-01', 801)
    expect(c).toMatchObject({ mes: '2026-12', linhasMes: [], valorRealizadoMes: 0, podeInserir: true })
  })
})
