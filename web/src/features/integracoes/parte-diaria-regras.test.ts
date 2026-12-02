// Portado de backend/test/parteDiariaRegras.test.ts do Monito Mobile: as regras da Parte Diária são as do SIGA.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  bloquearMovimentacaoMve,
  calcularEppMes,
  calcularHorimetroSugerido,
  calcularKmReal,
  classificarModoDia,
  dataDoLancamentoValida,
  datasPermitidas,
  diasInclusivos,
  diasNoMes,
  encadearInicios,
  escolherItemDeContrato,
  foraDoPrazoRetroativo,
  horaValida,
  itensVigentesNaData,
  normalizarChapa,
  periodoSobrepoe,
  removerAcento,
  transferenciaIdParaInsercao,
  ultimoDiaDoMes,
  validarLinhaMve,
  validarPeriodoEpp,
  RECUSAS_SEM_CORRECAO_PD,
  type ContextoBloqueioMve,
  type CtxLinhaMve,
  type ItemContratoRegra,
  type LinhaBloqueio,
  type LinhaMveRegra,
  type SessaoBloqueio
} from '../../../supabase/functions/_shared/monito/parte-diaria-regras'

// As regras existem em dois lugares de propósito, como no Monito: no conector (quem decide) e no app de campo
// (para o apontador ver o erro antes de enviar). As duas cópias têm de ser iguais, byte a byte.
describe('arquivo compartilhado', () => {
  it('o conector e o app de campo têm cópias idênticas das regras', () => {
    const ler = (rel: string): string =>
      readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
    expect(ler('../../../../campo/src/features/parteDiariaSiga/parteDiariaRegras.ts')).toBe(
      ler('../../../supabase/functions/_shared/monito/parte-diaria-regras.ts')
    )
  })
})

describe('utilitários', () => {
  it('horaValida é estrita (não copia o bug do explode)', () => {
    expect(horaValida('07:00')).toBe(true)
    expect(horaValida('00:00')).toBe(true)
    expect(horaValida('23:59')).toBe(true)
    expect(horaValida('7')).toBe(false)
    expect(horaValida('7:00')).toBe(false)
    expect(horaValida('24:00')).toBe(false)
    expect(horaValida('07:60')).toBe(false)
    expect(horaValida(null)).toBe(false)
  })
  it('datas', () => {
    expect(diasInclusivos('2026-09-01', '2026-09-15')).toBe(15)
    expect(diasInclusivos('2026-09-15', '2026-09-15')).toBe(1)
    expect(diasNoMes(2026, 2)).toBe(28)
    expect(diasNoMes(2028, 2)).toBe(29)
    expect(ultimoDiaDoMes('2026-09-15')).toBe('2026-09-30')
  })
  it('chapa, acento, prazo', () => {
    expect(normalizarChapa('')).toBe('000000')
    expect(normalizarChapa(' 123 ')).toBe('123')
    expect(removerAcento('Observação ção ÁÉ')).toBe('Observacao cao AE')
    expect(foraDoPrazoRetroativo('2025-01-01', '2026-09-15', 270)).toBe(true)
    expect(foraDoPrazoRetroativo('2026-09-01', '2026-09-15', 270)).toBe(false)
    expect(foraDoPrazoRetroativo('2020-01-01', '2026-09-15', null)).toBe(false)
  })
  it('dataDoLancamentoValida: hoje ou ontem da captura, nunca futuro', () => {
    expect(dataDoLancamentoValida('2026-09-15', '2026-09-15T10:00:00-03:00', '2026-09-16')).toBe(
      true
    )
    // ontem em relação à captura vale (mesmo enviado dias depois)
    expect(dataDoLancamentoValida('2026-09-15', '2026-09-16T01:00:00-03:00', '2026-09-16')).toBe(
      true
    )
    expect(dataDoLancamentoValida('2026-09-15', '2026-09-16T01:00:00-03:00', '2026-09-30')).toBe(
      true
    )
    // anteontem não
    expect(dataDoLancamentoValida('2026-09-14', '2026-09-16T01:00:00-03:00', '2026-09-16')).toBe(
      false
    )
    // virada de mês
    expect(dataDoLancamentoValida('2026-08-31', '2026-09-01T08:00:00-03:00', '2026-09-01')).toBe(
      true
    )
    expect(datasPermitidas('2026-09-01')).toEqual(['2026-08-31', '2026-09-01'])
    expect(dataDoLancamentoValida('2026-09-17', '2026-09-17T10:00:00-03:00', '2026-09-16')).toBe(
      false
    )
    expect(dataDoLancamentoValida('2026-09-15', 'lixo', '2026-09-16')).toBe(false)
  })
})

const configs = { difKm: 1600, difHora: 22, horaInicioFim: 24, diasRetroativo: 270 }
const servicoNormal = { id: 10, nome: 'Terraplenagem', isento: false, grupoId: 1, inativo: false }
const servicoManut = { id: 11, nome: 'Manutenção', isento: true, grupoId: 4, inativo: false }
const ctxBase: CtxLinhaMve = {
  papel: 'PRINCIPAL',
  dia: 15,
  projetoCmve: false,
  configs,
  servico: servicoNormal,
  hodometroTransferenciaNoDia: null,
  hodometroTransferenciaDiaSeguinte: null
}
const linhaOk: LinhaMveRegra = {
  obraId: 940,
  servicoExecutadoId: 10,
  equipeId: 7,
  medicaoInicio: 1000,
  medicaoTermino: 1008,
  chapa: '000123',
  hInicio: '07:00',
  hFim: '17:00'
}
const codes = (l: LinhaMveRegra, ctx: CtxLinhaMve = ctxBase): string[] =>
  validarLinhaMve(l, ctx).map((e) => e.code)

describe('validarLinhaMve', () => {
  it('linha completa passa', () => {
    expect(validarLinhaMve(linhaOk, ctxBase)).toEqual([])
  })
  it('#1 tudo ou nada — equipe obrigatória em toda linha, principal ou fração, com o erro no campo', () => {
    expect(validarLinhaMve({ ...linhaOk, equipeId: null }, ctxBase)).toEqual([
      {
        campo: 'equipe',
        code: 'CAMPOS_OBRIGATORIOS',
        mensagem: 'Preencha todos os dados do dia 15'
      }
    ])
    // o SIGA web exige equipe em toda linha ao salvar a grade do mês: a fração sem equipe travaria o mês lá
    expect(
      validarLinhaMve({ ...linhaOk, equipeId: null }, { ...ctxBase, papel: 'FRACAO' })
    ).toEqual([
      {
        campo: 'equipe',
        code: 'CAMPOS_OBRIGATORIOS',
        mensagem: 'Preencha todos os dados do dia fracionado 15'
      }
    ])
    expect(validarLinhaMve(linhaOk, { ...ctxBase, papel: 'FRACAO' })).toEqual([])
    expect(validarLinhaMve({ ...linhaOk, obraId: null }, ctxBase)[0]?.mensagem).toBe(
      'Preencha todos os dados do dia 15'
    )
  })
  it('#1 fração exige término', () => {
    const erros = validarLinhaMve(
      { ...linhaOk, medicaoTermino: null },
      { ...ctxBase, papel: 'FRACAO' }
    )
    expect(erros[0]).toMatchObject({
      campo: 'medicaoTermino',
      mensagem: 'Preencha todos os dados do dia fracionado 15'
    })
  })
  it('#2 início > término', () => {
    expect(codes({ ...linhaOk, medicaoTermino: 999 })).toContain('HORIMETRO_INVALIDO')
  })
  it('#3/#4 diferença × grupo', () => {
    expect(validarLinhaMve({ ...linhaOk, medicaoTermino: 1000 }, ctxBase)[0]?.mensagem).toBe(
      'O serviço selecionado não permite diferença igual a zero, no dia 15'
    )
    expect(validarLinhaMve(linhaOk, { ...ctxBase, servico: servicoManut })[0]?.mensagem).toBe(
      'A coluna diferença do serviço selecionado não pode ser maior que zero, no dia 15'
    )
    expect(
      validarLinhaMve({ ...linhaOk, medicaoTermino: 1000 }, { ...ctxBase, servico: servicoManut })
    ).toEqual([])
  })
  it('#5 serviço inativo', () => {
    expect(codes(linhaOk, { ...ctxBase, servico: { ...servicoNormal, inativo: true } })).toContain(
      'SERVICO_INATIVO'
    )
  })
  it('#6/#7 horas', () => {
    expect(codes({ ...linhaOk, hInicio: '7' })).toContain('HORA_INVALIDA')
    expect(codes({ ...linhaOk, hInicio: '00:00' })).toEqual([])
    expect(
      validarLinhaMve({ ...linhaOk, hInicio: '17:00', hFim: '17:00' }, ctxBase)[0]?.mensagem
    ).toBe('A hora inicio não pode ser maior ou igual a hora final no dia 15')
  })
  it('#8 diferença de horas só em projeto não CMVE e só na principal', () => {
    const l = { ...linhaOk, hInicio: '00:00', hFim: '23:59' }
    expect(
      validarLinhaMve(l, { ...ctxBase, configs: { ...configs, horaInicioFim: 10 } })[0]?.mensagem
    ).toBe('A diferença da hora não pode ultrapassar 10 h no dia 15')
    expect(
      validarLinhaMve(l, {
        ...ctxBase,
        configs: { ...configs, horaInicioFim: 10 },
        projetoCmve: true
      })
    ).toEqual([])
    expect(
      validarLinhaMve(l, {
        ...ctxBase,
        configs: { ...configs, horaInicioFim: 10 },
        papel: 'FRACAO'
      })
    ).toEqual([])
    expect(
      validarLinhaMve(l, { ...ctxBase, configs: { ...configs, horaInicioFim: null } })
    ).toEqual([])
  })
  it('#9 não limita a diferença km/h (o SIGA web nunca aplica essa regra)', () => {
    // Regressão: ônibus TER.2002 (mve_tp 'M') no dia 18 — 669715 → 669890 (175)
    expect(
      validarLinhaMve({ ...linhaOk, medicaoInicio: 669715, medicaoTermino: 669890 }, ctxBase)
    ).toEqual([])
    // Acima dos limites das configs (22 h / 1600 km) também passa
    expect(validarLinhaMve({ ...linhaOk, medicaoTermino: 1000 + 1601 }, ctxBase)).toEqual([])
  })
  it('#11 início > 0 e término = 0', () => {
    expect(codes({ ...linhaOk, medicaoTermino: 0 })).toContain('HORIMETRO_INVALIDO')
  })
  it('#12/#13 hodômetro de transferência', () => {
    expect(
      validarLinhaMve(linhaOk, { ...ctxBase, hodometroTransferenciaNoDia: 1001 })[0]?.mensagem
    ).toBe(
      'O horímetro/km inicial informado (1000) não pode ser inferior ao registrado na transferência (1001).'
    )
    expect(
      validarLinhaMve(linhaOk, { ...ctxBase, hodometroTransferenciaNoDia: 1001, papel: 'FRACAO' })
    ).toEqual([])
    expect(
      validarLinhaMve(linhaOk, { ...ctxBase, hodometroTransferenciaDiaSeguinte: 1009 })[0]?.mensagem
    ).toBe(
      'O horímetro/km final informado (1008) não pode ser inferior ao registrado na transferência (1009).'
    )
  })
  it('formulário P: início 0 e término decimal', () => {
    expect(
      validarLinhaMve({ ...linhaOk, medicaoInicio: 0, medicaoTermino: 12.5 }, {
        ...ctxBase,
        formularioMedicao: 'P'
      } as CtxLinhaMve)
    ).toEqual([])
  })
})

describe('horímetro e encadeamento', () => {
  it('calcularHorimetroSugerido', () => {
    expect(
      calcularHorimetroSugerido({
        ultimoTermino: 12345.7,
        hodometroTransferencia: 100,
        primeiroHorimetro: 5,
        formularioMedicao: 'MVE'
      })
    ).toBe(12345)
    expect(
      calcularHorimetroSugerido({
        ultimoTermino: 10,
        hodometroTransferencia: 200,
        primeiroHorimetro: 5,
        formularioMedicao: 'MVE'
      })
    ).toBe(200)
    expect(
      calcularHorimetroSugerido({
        ultimoTermino: null,
        hodometroTransferencia: null,
        primeiroHorimetro: 5,
        formularioMedicao: 'MVE'
      })
    ).toBe(5)
    expect(
      calcularHorimetroSugerido({
        ultimoTermino: 10,
        hodometroTransferencia: null,
        primeiroHorimetro: 5,
        formularioMedicao: 'P'
      })
    ).toBeNull()
  })
  it('encadearInicios', () => {
    expect(encadearInicios(100, [110, 120, 125])).toEqual([100, 110, 120])
    expect(encadearInicios(null, [10])).toEqual([null])
  })
  it('transferência e km real', () => {
    expect(transferenciaIdParaInsercao(true, 999)).toBe(2)
    expect(transferenciaIdParaInsercao(false, 999)).toBe(999)
    expect(calcularKmReal(100, 10, 15, true)).toBe(105)
    expect(calcularKmReal(100, 10, 15, false)).toBe(0)
    expect(calcularKmReal(null, 10, 15, true)).toBe(0)
  })
})

// A regra é a da área de equipamentos da empresa: o item do projeto da obra da linha; sem ele, o do projeto
// 0.034 - NFT (52), o preço padrão. Outro projeto da central de máquinas não vale de alternativa.
describe('item de contrato da linha: o do projeto da obra, senão o do 0.034', () => {
  const PROJETO = 174
  const OUTRO = 175
  const P034 = 52
  const OUTRA_CENTRAL = 60
  const item = (
    contratoItemId: number,
    projetoId: number | null,
    p: Partial<ItemContratoRegra> = {}
  ): ItemContratoRegra => ({
    contratoItemId,
    projetoId,
    projetoCmve: projetoId === P034 || projetoId === OUTRA_CENTRAL,
    servicoId: null,
    dtInicio: '2026-01-01',
    dtFinal: '2026-12-31',
    ...p
  })
  const obraNormal = { projetoId: PROJETO, servicoId: 911 }
  const obraDo034 = { projetoId: P034, servicoId: 911 }
  const escolha = (
    modulo: 'MVE' | 'EPP',
    itens: ItemContratoRegra[],
    linha = obraNormal
  ): [number | null, string | null] => {
    const e = escolherItemDeContrato(modulo, itens, linha)
    return [e?.item.contratoItemId ?? null, e?.criterio ?? null]
  }

  it('nenhum item vigente: não há contrato (o envio recusa com a mensagem do SIGA)', () => {
    expect(escolherItemDeContrato('MVE', [], obraNormal)).toBeNull()
    expect(escolherItemDeContrato('EPP', [], obraNormal)).toBeNull()
  })

  it('um candidato só: é ele, mesmo sendo de outro projeto, sem aviso', () => {
    const e = escolherItemDeContrato('MVE', [item(10, OUTRO)], obraNormal)
    expect([e?.item.contratoItemId, e?.criterio, e?.aviso]).toEqual([10, 'UNICO', null])
    // dois vigentes, mas só um serve ao serviço da linha: também é ele
    expect(escolha('MVE', [item(10, PROJETO, { servicoId: 999 }), item(11, OUTRO)])).toEqual([
      11,
      'UNICO'
    ])
  })

  it('obra de projeto normal: o item do mesmo projeto da obra, não o de menor número', () => {
    expect(escolha('MVE', [item(10, OUTRO), item(20, PROJETO)])).toEqual([20, 'PROJETO_DA_OBRA'])
    // o do 0.034 não passa na frente do item do projeto
    expect(escolha('MVE', [item(10, P034), item(20, PROJETO)])).toEqual([20, 'PROJETO_DA_OBRA'])
    // cada linha escolhe o seu: a mesma máquina, no mesmo dia, em obra do outro projeto
    expect(
      escolha('MVE', [item(10, OUTRO), item(20, PROJETO)], { ...obraNormal, projetoId: OUTRO })
    ).toEqual([10, 'PROJETO_DA_OBRA'])
  })

  it('obra de projeto da central de máquinas: também o item do projeto da obra, e sem ele o do 0.034', () => {
    const obraDaCentral = { projetoId: OUTRA_CENTRAL, servicoId: 911 }
    expect(
      escolha('MVE', [item(10, PROJETO), item(30, OUTRA_CENTRAL), item(40, P034)], obraDaCentral)
    ).toEqual([30, 'PROJETO_DA_OBRA'])
    expect(escolha('MVE', [item(10, PROJETO), item(40, P034)], obraDaCentral)).toEqual([
      40,
      'PROJETO_PADRAO'
    ])
  })

  it('sem item do projeto da obra: o do 0.034, nunca o de outro projeto da central de máquinas', () => {
    expect(escolha('MVE', [item(10, OUTRO), item(20, P034)])).toEqual([20, 'PROJETO_PADRAO'])
    // a outra central tem início mais recente e número maior, e mesmo assim não passa na frente do 0.034
    expect(
      escolha('MVE', [
        item(10, OUTRO),
        item(20, P034),
        item(30, OUTRA_CENTRAL, { dtInicio: '2026-11-01' })
      ])
    ).toEqual([20, 'PROJETO_PADRAO'])
    // só a outra central: não é alternativa, vale o de menor número com aviso
    const e = escolherItemDeContrato('MVE', [item(10, OUTRO), item(30, OUTRA_CENTRAL)], obraNormal)
    expect([e?.item.contratoItemId, e?.criterio]).toEqual([10, 'MENOR_ID'])
    expect(e?.aviso).toMatch(/nem do projeto 0\.034 que sirva a este serviço/)
  })

  it('dois itens do 0.034: o desempate é o mesmo do grupo do projeto', () => {
    expect(
      escolha('MVE', [
        item(10, OUTRO),
        item(20, P034, { servicoId: 911 }),
        item(30, P034, { dtInicio: '2026-11-01' })
      ])
    ).toEqual([20, 'PROJETO_PADRAO'])
  })

  it('dentro do grupo, primeiro o item com o serviço da linha', () => {
    expect(
      escolha('MVE', [
        item(10, PROJETO, { servicoId: 911 }),
        item(20, PROJETO, { dtInicio: '2026-06-01' }),
        item(30, PROJETO)
      ])
    ).toEqual([10, 'PROJETO_DA_OBRA'])
    // item com outro serviço nem é candidato
    expect(
      escolha('MVE', [item(10, PROJETO, { servicoId: 999 }), item(20, PROJETO), item(30, OUTRO)])
    ).toEqual([20, 'PROJETO_DA_OBRA'])
  })

  it('desempate: o de início de vigência mais recente e, com o mesmo início, o de maior número', () => {
    expect(
      escolha('MVE', [
        item(10, PROJETO, { dtInicio: '2026-11-16' }),
        item(20, PROJETO, { dtInicio: '2026-01-01' })
      ])
    ).toEqual([10, 'PROJETO_DA_OBRA'])
    expect(escolha('MVE', [item(10, PROJETO), item(20, PROJETO), item(15, PROJETO)])).toEqual([
      20,
      'PROJETO_DA_OBRA'
    ])
  })

  it('nenhum casa com o projeto: vale o de menor número, com o aviso de que o contrato é de outro projeto', () => {
    const e = escolherItemDeContrato('MVE', [item(20, OUTRO), item(10, 176)], obraNormal)
    expect([e?.item.contratoItemId, e?.criterio]).toEqual([10, 'MENOR_ID'])
    expect(e?.aviso).toMatch(/^O contrato usado \(item 10\) é de outro projeto/)
    // obra do 0.034 sem item do 0.034 cai no mesmo caso
    expect(escolha('MVE', [item(10, PROJETO), item(20, OUTRO)], obraDo034)).toEqual([10, 'MENOR_ID'])
    // os candidatos vêm em ordem de número, para o registro do envio
    expect(e?.vigentes.map((i) => i.contratoItemId)).toEqual([10, 20])
  })

  it('nenhum serve ao serviço da linha: menor número, e o aviso diz que o contrato é de outro serviço', () => {
    const e = escolherItemDeContrato(
      'MVE',
      [item(10, PROJETO, { servicoId: 998 }), item(20, PROJETO, { servicoId: 999 })],
      obraNormal
    )
    expect([e?.item.contratoItemId, e?.criterio]).toEqual([10, 'MENOR_ID'])
    expect(e?.aviso).toMatch(/é de outro serviço/)
  })

  it('pequeno porte: o item do projeto da obra, senão o do 0.034 (sem olhar o serviço), o de maior número', () => {
    expect(escolha('EPP', [item(10, OUTRO), item(20, PROJETO)])).toEqual([20, 'PROJETO_DA_OBRA'])
    // o serviço do item não tira ninguém da lista no pequeno porte
    expect(escolha('EPP', [item(10, OUTRO), item(20, PROJETO, { servicoId: 999 })])).toEqual([
      20,
      'PROJETO_DA_OBRA'
    ])
    // dois do projeto: o de maior número, não o de início mais recente
    expect(
      escolha('EPP', [item(10, PROJETO, { dtInicio: '2026-11-01' }), item(20, PROJETO)])
    ).toEqual([20, 'PROJETO_DA_OBRA'])
    // sem item do projeto da obra: o do 0.034
    expect(escolha('EPP', [item(20, P034), item(10, OUTRO)])).toEqual([20, 'PROJETO_PADRAO'])
    // outro projeto da central não vale de alternativa: menor número, com aviso
    const e = escolherItemDeContrato('EPP', [item(20, OUTRA_CENTRAL), item(10, OUTRO)], obraNormal)
    expect([e?.item.contratoItemId, e?.criterio]).toEqual([10, 'MENOR_ID'])
    expect(e?.aviso).toMatch(/é de outro projeto: .* do projeto desta obra nem do projeto 0\.034 vigente/)
    expect(escolha('EPP', [item(10, P034)], obraDo034)).toEqual([10, 'UNICO'])
  })

  it('vigentes na data: as duas pontas da vigência contam, e item sem data não é vigente', () => {
    const itens = [
      item(10, PROJETO, { dtInicio: '2026-11-01', dtFinal: '2026-11-15' }),
      item(20, OUTRO, { dtInicio: '2026-11-16', dtFinal: '2026-11-17' }),
      item(30, PROJETO, { dtInicio: null })
    ]
    const ids = (dt: string): number[] =>
      itensVigentesNaData(itens, dt).map((i) => i.contratoItemId)
    expect(ids('2026-11-15')).toEqual([10])
    expect(ids('2026-11-16')).toEqual([20])
    expect(ids('2026-11-17')).toEqual([20])
    expect(ids('2026-11-18')).toEqual([])
  })
})

describe('classificarModoDia', () => {
  const hojeLinha: LinhaBloqueio = {
    data: '2026-09-15',
    transferenciaId: 50,
    medicaoGerada: 'N',
    chefeEquipeId: 1
  }
  it('DIA_NOVO com linha → DIA_JA_LANCADO; FRACOES sem linha → DIA_SEM_PRINCIPAL', () => {
    expect(
      classificarModoDia({
        modo: 'DIA_NOVO',
        dt: '2026-09-15',
        linhasHoje: [hojeLinha],
        chefeSessaoId: 1,
        admin: false,
        ultimoDtChefe: '2026-09-15'
      })
    ).toMatchObject({ ok: false, code: 'DIA_JA_LANCADO' })
    expect(
      classificarModoDia({
        modo: 'FRACOES',
        dt: '2026-09-15',
        linhasHoje: [],
        chefeSessaoId: 1,
        admin: false,
        ultimoDtChefe: null
      })
    ).toMatchObject({ ok: false, code: 'DIA_SEM_PRINCIPAL' })
  })
  it('FRACOES exige linha do chefe e último dia dele', () => {
    expect(
      classificarModoDia({
        modo: 'FRACOES',
        dt: '2026-09-15',
        linhasHoje: [hojeLinha],
        chefeSessaoId: 1,
        admin: false,
        ultimoDtChefe: '2026-09-15'
      })
    ).toEqual({ ok: true })
    expect(
      classificarModoDia({
        modo: 'FRACOES',
        dt: '2026-09-15',
        linhasHoje: [hojeLinha],
        chefeSessaoId: 2,
        admin: false,
        ultimoDtChefe: '2026-09-15'
      })
    ).toMatchObject({ ok: false, code: 'FRACAO_NAO_PERMITIDA' })
    expect(
      classificarModoDia({
        modo: 'FRACOES',
        dt: '2026-09-15',
        linhasHoje: [hojeLinha],
        chefeSessaoId: 1,
        admin: false,
        ultimoDtChefe: '2026-09-14'
      })
    ).toMatchObject({ ok: false, code: 'FRACAO_NAO_PERMITIDA' })
    expect(
      classificarModoDia({
        modo: 'FRACOES',
        dt: '2026-09-15',
        linhasHoje: [hojeLinha],
        chefeSessaoId: null,
        admin: true,
        ultimoDtChefe: null
      })
    ).toEqual({ ok: true })
  })
})

describe('bloquearMovimentacaoMve (Anexo B)', () => {
  const R = 1 // remetente
  const D = 2 // destino
  const T = '2026-09-10'
  const hoje = '2026-09-15'
  const sR: SessaoBloqueio = { perfil: 'CE', usuarioId: R, chefeEquipeId: null }
  const sD: SessaoBloqueio = { perfil: 'CE', usuarioId: D, chefeEquipeId: null }
  const sAdmin: SessaoBloqueio = { perfil: 'AS', usuarioId: 99, chefeEquipeId: null }
  const ctxDe = (
    mveChefeEquipeId: number,
    extra: Partial<ContextoBloqueioMve> = {}
  ): ContextoBloqueioMve => ({
    mveId: 500,
    mveChefeEquipeId,
    ultimaTransferenciaId: 50,
    transferenciaDtUltima: T,
    destinoId: D,
    origemId: R,
    origemDt: '2026-06-01',
    origemAnteriorId: null,
    origemAnteriorDt: null,
    contratoDtInicio: '2026-09-01',
    contratoDtFinal: '2026-09-30',
    ...extra
  })
  const vazia = (data: string): LinhaBloqueio => ({
    data,
    transferenciaId: null,
    medicaoGerada: null,
    chefeEquipeId: null
  })

  it('dia < T sem linha: R livre (3), D bloqueado (1)', () => {
    expect(bloquearMovimentacaoMve(sR, ctxDe(R), vazia('2026-09-05'), 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 3
    })
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), vazia('2026-09-05'), 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 1,
      motivo: 'TRANSFERENCIA'
    })
  })
  it('dia = T sem linha: ambos livres', () => {
    expect(bloquearMovimentacaoMve(sR, ctxDe(R), vazia(T), 0, hoje).bloqueado).toBe(false)
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), vazia(T), 0, hoje).bloqueado).toBe(false)
  })
  it('dia = T com linha de R: R livre, D bloqueado', () => {
    const linhaR: LinhaBloqueio = {
      data: T,
      transferenciaId: 49,
      medicaoGerada: 'N',
      chefeEquipeId: R
    }
    expect(bloquearMovimentacaoMve(sR, ctxDe(R), linhaR, 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 9
    })
    // para D, a linha de R conta como "outro chefe já lançou"
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), linhaR, 1, hoje)).toMatchObject({
      bloqueado: true,
      passo: 1
    })
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), vazia(T), 1, hoje)).toMatchObject({
      bloqueado: true,
      passo: 1
    })
  })
  it('dia > T: D livre (11), R bloqueado (7)', () => {
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), vazia('2026-09-15'), 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 11
    })
    expect(bloquearMovimentacaoMve(sR, ctxDe(R), vazia('2026-09-15'), 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 7
    })
  })
  it('linha gerada bloqueia todos, inclusive admin (2)', () => {
    const gerada: LinhaBloqueio = {
      data: '2026-09-12',
      transferenciaId: 50,
      medicaoGerada: 'S',
      chefeEquipeId: D
    }
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), gerada, 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 2,
      motivo: 'MEDICAO_GERADA'
    })
    expect(bloquearMovimentacaoMve(sAdmin, ctxDe(D), gerada, 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 2
    })
  })
  it('fora do MIN/MAX do contrato bloqueia todos (6); sem datas não bloqueia', () => {
    const ctx = ctxDe(D, { contratoDtInicio: '2026-09-05', contratoDtFinal: '2026-09-20' })
    expect(bloquearMovimentacaoMve(sD, ctx, vazia('2026-09-25'), 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 6,
      motivo: 'FORA_CONTRATO'
    })
    expect(bloquearMovimentacaoMve(sAdmin, ctx, vazia('2026-09-25'), 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 6
    })
    expect(
      bloquearMovimentacaoMve(
        sD,
        ctxDe(D, { contratoDtInicio: null, contratoDtFinal: null }),
        vazia('2026-09-25'),
        0,
        hoje
      ).bloqueado
    ).toBe(false)
  })
  it('admin com linha existente não gerada libera (4); com transferencia 2 libera (9)', () => {
    const linha: LinhaBloqueio = {
      data: '2026-09-12',
      transferenciaId: 2,
      medicaoGerada: 'N',
      chefeEquipeId: D
    }
    expect(bloquearMovimentacaoMve(sAdmin, ctxDe(D), linha, 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 4
    })
  })
  it('destino com linha da última transferência libera (5); retransferência R→D→R libera linha antiga de R (9)', () => {
    const linhaD: LinhaBloqueio = {
      data: '2026-09-12',
      transferenciaId: 50,
      medicaoGerada: 'N',
      chefeEquipeId: D
    }
    expect(bloquearMovimentacaoMve(sD, ctxDe(D), linhaD, 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 5
    })
    // R voltou a ser destino (transferência 60), linha antiga de R com transferência 40
    const ctxR = ctxDe(R, {
      ultimaTransferenciaId: 60,
      transferenciaDtUltima: '2026-09-14',
      destinoId: R,
      origemId: D,
      origemDt: T,
      origemAnteriorId: R,
      origemAnteriorDt: '2026-06-01'
    })
    const antigaR: LinhaBloqueio = {
      data: '2026-09-15',
      transferenciaId: 40,
      medicaoGerada: 'N',
      chefeEquipeId: R
    }
    expect(bloquearMovimentacaoMve(sR, ctxR, antigaR, 0, hoje)).toMatchObject({
      bloqueado: false,
      passo: 9
    })
    // D (remetente da retransferência) vendo a linha antiga de R depois de T: bloqueado (7)
    expect(
      bloquearMovimentacaoMve(sD, ctxDe(D, { ...ctxR, mveChefeEquipeId: D }), antigaR, 0, hoje)
    ).toMatchObject({ bloqueado: true, passo: 7, motivo: 'TRANSFERENCIA' })
  })
  it('CE que não é o destino da lista (10)', () => {
    const outro: SessaoBloqueio = { perfil: 'CE', usuarioId: 3, chefeEquipeId: null }
    expect(
      bloquearMovimentacaoMve(
        outro,
        ctxDe(D, { origemId: null, transferenciaDtUltima: null, destinoId: 3 }),
        vazia('2026-09-15'),
        0,
        hoje
      )
    ).toMatchObject({ bloqueado: true, passo: 10 })
  })
  it('SU usa o chefe vinculado', () => {
    const su: SessaoBloqueio = { perfil: 'SU', usuarioId: 77, chefeEquipeId: D }
    expect(bloquearMovimentacaoMve(su, ctxDe(D), vazia('2026-09-15'), 0, hoje).bloqueado).toBe(
      false
    )
    expect(bloquearMovimentacaoMve(su, ctxDe(D), vazia('2026-09-05'), 0, hoje)).toMatchObject({
      bloqueado: true,
      passo: 1
    })
  })
})

describe('EPP', () => {
  it('periodoSobrepoe inclusivo + engloba', () => {
    const e = { dtInicial: '2026-09-05', dtFinal: '2026-09-10' }
    expect(periodoSobrepoe({ dtInicial: '2026-09-08', dtFinal: '2026-09-12' }, e)).toBe(true)
    expect(periodoSobrepoe({ dtInicial: '2026-09-01', dtFinal: '2026-09-05' }, e)).toBe(true)
    expect(periodoSobrepoe({ dtInicial: '2026-09-10', dtFinal: '2026-09-12' }, e)).toBe(true)
    expect(periodoSobrepoe({ dtInicial: '2026-09-01', dtFinal: '2026-09-15' }, e)).toBe(true)
    expect(periodoSobrepoe({ dtInicial: '2026-09-11', dtFinal: '2026-09-12' }, e)).toBe(false)
  })
  const ctx = {
    hojeRef: '2026-09-15',
    existentes: [{ dtInicial: '2026-09-01', dtFinal: '2026-09-05' }],
    admin: false,
    transferenciaDtUltima: '2026-09-03',
    ultimaDtFinalOutroChefe: '2026-09-05',
    servico: servicoNormal
  }
  const nova = {
    obraId: 940,
    servicoExecutadoId: 10,
    dtInicial: '2026-09-06',
    dtFinal: '2026-09-15'
  }
  const codesEpp = (n: typeof nova, c = ctx): string[] => validarPeriodoEpp(n, c).map((e) => e.code)
  it('validarPeriodoEpp', () => {
    expect(validarPeriodoEpp(nova, ctx)).toEqual([])
    expect(codesEpp({ ...nova, dtInicial: '2026-09-16', dtFinal: '2026-09-15' })).toEqual([
      'PERIODO_INVALIDO'
    ])
    expect(codesEpp({ ...nova, dtInicial: '2026-08-30' })).toContain('PERIODO_FORA_DO_MES')
    expect(codesEpp({ ...nova, dtFinal: '2026-09-16' })).toContain('DATA_FUTURA')
    expect(codesEpp({ ...nova, dtInicial: '2026-09-05' })).toContain('PERIODO_SOBREPOSTO')
    expect(codesEpp({ ...nova, servicoExecutadoId: null })).toContain('CAMPOS_OBRIGATORIOS')
    expect(codesEpp(nova, { ...ctx, servico: { ...servicoNormal, inativo: true } })).toContain(
      'SERVICO_INATIVO'
    )
    expect(
      codesEpp(
        { ...nova, dtInicial: '2026-09-02' },
        { ...ctx, existentes: [], ultimaDtFinalOutroChefe: null }
      )
    ).toEqual(['ANTES_DA_TRANSFERENCIA'])
    const r = validarPeriodoEpp({ ...nova, dtInicial: '2026-09-05' }, { ...ctx, existentes: [] })
    expect(r.map((e) => e.code)).toEqual(['ANTES_DA_TRANSFERENCIA'])
    expect(r[0]?.mensagem).toBe(
      'O remetente já possui lançamento até 05/09/2026. Insira a partir de 06/09/2026.'
    )
    expect(
      codesEpp(
        { ...nova, dtInicial: '2026-09-02' },
        { ...ctx, existentes: [], ultimaDtFinalOutroChefe: null, admin: true }
      )
    ).toEqual([])
  })
  it('calcularEppMes — exemplo do estudo: Pup 3000, 01–15, mês de 30 dias → 1500', () => {
    const r = calcularEppMes(
      [{ id: 1, dtInicial: '2026-09-01', dtFinal: '2026-09-15', isento: false, pup: 3000 }],
      30
    )
    expect(r.linhas[0]).toEqual({ id: 1, qr: 15, vr: 1500, qrGravar: 15 })
    expect(r.valorRealizadoMes).toBe(1500)
  })
  it('calcularEppMes — casos especiais', () => {
    // (eQR − eCaPM) == 1 → Pup/30
    expect(
      calcularEppMes(
        [{ id: 1, dtInicial: '2026-09-15', dtFinal: '2026-09-15', isento: false, pup: 3000 }],
        30
      ).linhas[0]?.vr
    ).toBe(100)
    // eQRCa == n → QR·Pup/n (mês de 31 dias)
    const cheio = calcularEppMes(
      [{ id: 1, dtInicial: '2026-10-01', dtFinal: '2026-10-31', isento: false, pup: 3100 }],
      31
    )
    expect(cheio.linhas[0]?.vr).toBe(3100)
    // eCaPM > 0 e eQR/n == 1: 10 dias isentos + 20 não isentos em mês de 30
    const mista = calcularEppMes(
      [
        { id: 1, dtInicial: '2026-09-01', dtFinal: '2026-09-10', isento: true, pup: 3000 },
        { id: 2, dtInicial: '2026-09-11', dtFinal: '2026-09-30', isento: false, pup: 3000 }
      ],
      30
    )
    expect(mista.linhas[0]).toMatchObject({ vr: 0, qrGravar: 0 })
    // 20 · ((3000 − 10·3000/30) / (30 − 10)) = 20 · (2000/20) = 2000
    expect(mista.linhas[1]?.vr).toBe(2000)
    expect(mista.valorRealizadoMes).toBe(2000)
    // Pup por linha e Pup = 0 sem NaN
    const zero = calcularEppMes(
      [{ id: 1, dtInicial: '2026-09-01', dtFinal: '2026-09-05', isento: false, pup: 0 }],
      30
    )
    expect(zero.linhas[0]).toEqual({ id: 1, qr: 5, vr: 0, qrGravar: 0 })
  })
})

describe('sync', () => {
  it('recusas sem correção', () => {
    expect(RECUSAS_SEM_CORRECAO_PD).toContain('MEDICAO_GERADA')
    expect(RECUSAS_SEM_CORRECAO_PD).toContain('DIA_BLOQUEADO')
    expect(RECUSAS_SEM_CORRECAO_PD).not.toContain('HORA_INVALIDA')
    expect(RECUSAS_SEM_CORRECAO_PD).not.toContain('DIA_JA_LANCADO')
  })
})
