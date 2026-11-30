import { beforeEach, describe, expect, it } from 'vitest'
import {
  DIA,
  contextoEpp,
  contextoMve,
  lancamentoEpp,
  lancamentoMve,
  linha,
  maquina,
  pequenoPorte,
  servico,
  servicoParada,
} from './amostrasDeTeste'
import {
  bloqueiosDoContexto,
  dadosDoLancamento,
  diferencaLinha,
  errosDaLinha,
  errosDoLancamentoMve,
  errosEpp,
  formularioMedicao,
  horimetroInicial,
  iniciosDasLinhas,
  modoDia,
  normalizarEstado,
  novaLinhaComBase,
  origemHorimetro,
  papelDaLinha,
  precoDoPeriodoEpp,
  previaValorEpp,
  rotuloMve,
  useParteDiariaSigaStore,
  type ApoioOffline,
} from './parteDiariaSigaStore'
import type { LinhaMveSiga } from './tipos'

const apoio = (p: Partial<ApoioOffline> = {}): ApoioOffline => ({
  horimetroSugerido: null,
  formularioMedicao: null,
  linhasHoje: 0,
  referencia: null,
  pendentesHoje: 0,
  ultimoTerminoPendente: null,
  ...p,
})

const linhaDoSiga = (p: Partial<LinhaMveSiga> = {}): LinhaMveSiga => ({
  sigaMveId: 1,
  dt: DIA,
  obraId: 77,
  obraCodigo: '6508-R',
  servicoId: 901,
  servicoNome: 'Escavação de vala',
  servicoGrupoId: 1,
  inicio: 1200,
  termino: 1204,
  chapa: '000000',
  equipeId: 31,
  hInicio: '07:00:00',
  hFim: '11:00:00',
  ...p,
})

describe('situação do dia e horímetro inicial', () => {
  it('dia novo: a primeira linha é a principal e parte do horímetro do SIGA; as outras encadeiam', () => {
    const s = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204 }),
        linha({ medicaoTermino: 1209, hInicio: '15:00', hFim: '17:00' }),
      ],
    })
    expect(modoDia(s)).toBe('DIA_NOVO')
    expect([papelDaLinha(s, 0), papelDaLinha(s, 1)]).toEqual(['PRINCIPAL', 'FRACAO'])
    expect(horimetroInicial(s)).toBe(1200)
    expect(origemHorimetro(s)).toBe('siga')
    expect(iniciosDasLinhas(s)).toEqual([1200, 1204])
    expect([diferencaLinha(s, 0), diferencaLinha(s, 1)]).toEqual([4, 5])
    expect(errosDoLancamentoMve(s)).toEqual([])
  })

  it('o dia já tem linha no SIGA: tudo é fração', () => {
    const s = lancamentoMve({
      contexto: contextoMve(
        {},
        { modo: 'FRACOES', horimetroSugerido: 1204, linhasHoje: [linhaDoSiga()] },
      ),
    })
    expect(modoDia(s)).toBe('FRACOES')
    expect(papelDaLinha(s, 0)).toBe('FRACAO')
    expect(horimetroInicial(s)).toBe(1204)
  })

  it('lançamento do equipamento ainda na fila do aparelho: o próximo é fração e parte do término dele', () => {
    const s = lancamentoMve({ apoio: apoio({ pendentesHoje: 1, ultimoTerminoPendente: 1208 }) })
    expect(modoDia(s)).toBe('FRACOES')
    expect(horimetroInicial(s)).toBe(1208)
    expect(origemHorimetro(s)).toBe('pendente')
  })

  it('sem contexto (sem rede): vale o resumo do pacote; sem nada, o servidor define', () => {
    const comResumo = lancamentoMve({
      contexto: null,
      apoio: apoio({ horimetroSugerido: 1190, linhasHoje: 2, referencia: DIA }),
    })
    expect([modoDia(comResumo), horimetroInicial(comResumo), origemHorimetro(comResumo)]).toEqual([
      'FRACOES',
      1190,
      'resumo',
    ])
    const semNada = lancamentoMve({ contexto: null })
    expect([modoDia(semNada), horimetroInicial(semNada), origemHorimetro(semNada)]).toEqual([
      'DIA_NOVO',
      null,
      null,
    ])
    // contexto guardado no aparelho: a tela diz que é o guardado
    expect(origemHorimetro(lancamentoMve({ contextoFonte: 'cache' }))).toBe('cache')
  })

  it('contrato por produção não tem início: as linhas partem de zero e o término aceita decimal', () => {
    const c = contextoMve()
    const s = lancamentoMve({
      contexto: { ...c, contratoMes: { ...c.contratoMes!, formularioMedicao: 'P' } },
      linhas: [linha({ medicaoTermino: 12.5 })],
    })
    expect(formularioMedicao(s)).toBe('P')
    expect(horimetroInicial(s)).toBeNull()
    expect(iniciosDasLinhas(s)).toEqual([0])
    expect(diferencaLinha(s, 0)).toBe(12.5)
    expect(errosDaLinha(s, 0)).toEqual([])
  })
})

describe('regras do SIGA sobre a linha', () => {
  it('linha principal sem equipe, término abaixo do início e hora invertida', () => {
    const s = lancamentoMve({
      linhas: [linha({ equipeId: null, medicaoTermino: 1190, hInicio: '15:00', hFim: '07:00' })],
    })
    const erros = errosDaLinha(s, 0)
    expect(erros.map((e) => e.campo)).toEqual(['equipe', 'medicaoTermino', 'hFim'])
    expect(erros[0]!.mensagem).toBe('Preencha todos os dados do dia 29')
  })

  it('a fração também exige equipe (o SIGA cobra equipe em toda linha ao salvar a grade do mês)', () => {
    const s = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204 }),
        linha({ equipeId: null, medicaoTermino: 1206, hInicio: '15:00', hFim: '16:00' }),
      ],
    })
    expect(errosDaLinha(s, 0)).toEqual([])
    expect(errosDaLinha(s, 1)).toEqual([
      {
        campo: 'equipe',
        code: 'CAMPOS_OBRIGATORIOS',
        mensagem: 'Preencha todos os dados do dia fracionado 29',
      },
    ])
  })

  it('serviço de parada exige diferença zero', () => {
    const s = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204 }),
        linha({ servico: servicoParada, medicaoTermino: 1206, hInicio: '15:00', hFim: '16:00' }),
      ],
    })
    expect(errosDaLinha(s, 0)).toEqual([])
    expect(errosDaLinha(s, 1).map((e) => e.mensagem)).toEqual([
      'A coluna diferença do serviço selecionado não pode ser maior que zero, no dia 29',
    ])
  })

  it('o término é sempre cobrado, mesmo quando as regras do SIGA não o cobram (sem início conhecido)', () => {
    const s = lancamentoMve({ contexto: null, linhas: [linha({ medicaoTermino: null })] })
    expect(errosDaLinha(s, 0)).toEqual([
      {
        campo: 'medicaoTermino',
        code: 'CAMPOS_OBRIGATORIOS',
        mensagem: 'Preencha o término do dia 29',
      },
    ])
  })

  it('a duração da linha principal respeita a configuração do SIGA, menos em projeto CMVE', () => {
    const longa = linha({ hInicio: '05:00', hFim: '19:00' })
    expect(errosDaLinha(lancamentoMve({ linhas: [longa] }), 0)[0]?.mensagem).toBe(
      'A diferença da hora não pode ultrapassar 12 h no dia 29',
    )
    expect(errosDaLinha(lancamentoMve({ linhas: [{ ...longa, projetoCmve: true }] }), 0)).toEqual(
      [],
    )
  })
})

describe('linha nova', () => {
  it('a primeira herda da última linha que o SIGA tem do equipamento', () => {
    const ontem = linhaDoSiga({ sigaMveId: 8, dt: '2026-11-28', chapa: '004321', termino: 1200 })
    const s = lancamentoMve({ linhas: [], contexto: contextoMve({ linhasMes: [ontem] }) })
    const l = novaLinhaComBase(s)
    expect(l).toMatchObject({
      obraId: 77,
      obraNome: '6508-R · Lote 1',
      servico: { id: 901, nome: 'Escavação de vala', grupoId: 1 },
      equipeId: 31,
      chapa: '004321',
      // as horas de ontem servem de ponto de partida
      hInicio: '07:00',
      hFim: '11:00',
      medicaoTermino: null,
    })
  })

  it('com linha de hoje no SIGA, a nova começa na hora em que ela terminou', () => {
    const s = lancamentoMve({
      linhas: [],
      contexto: contextoMve(
        { linhasMes: [linhaDoSiga()] },
        { modo: 'FRACOES', linhasHoje: [linhaDoSiga()] },
      ),
    })
    expect(novaLinhaComBase(s)).toMatchObject({ hInicio: '11:00', hFim: null, chapa: null })
  })

  it('obra da última linha fora da lista (outro projeto): não herda obra, serviço nem equipe', () => {
    const s = lancamentoMve({
      linhas: [],
      contexto: contextoMve({ linhasMes: [linhaDoSiga({ dt: '2026-11-28', obraId: 5 })] }),
    })
    expect(novaLinhaComBase(s)).toMatchObject({ obraId: null, servico: null, equipeId: null })
  })

  it('depois da primeira, herda tudo da anterior e começa onde ela parou', () => {
    const s = lancamentoMve({ linhas: [linha({ hFim: '11:30', observacao: 'manhã' })] })
    const l = novaLinhaComBase(s)
    expect(l.id).not.toBe(s.linhas[0]!.id)
    expect(l).toMatchObject({
      obraId: 77,
      servico: { id: 901 },
      hInicio: '11:30',
      hFim: null,
      medicaoTermino: null,
      observacao: null,
    })
  })
})

describe('período de equipamento de pequeno porte', () => {
  it('período válido não tem erro e a prévia usa o preço do contrato', () => {
    const s = lancamentoEpp()
    expect(errosEpp(s)).toEqual([])
    // 10 dias de um mês de 30, preço 3.000: 1.000
    expect(previaValorEpp(s)).toEqual({ valor: 1000, valorMes: 1000, dias: 10 })
  })

  it('equipamento com um item de contrato por projeto: a prévia acompanha a obra escolhida', () => {
    // a obra do período é do projeto 12; o contrato "do mês" (o de menor número) é o do projeto 40, mais barato
    const contratos = [
      { contratoItemId: 2, projetoId: 40, pup: 2400 },
      { contratoItemId: 5, projetoId: 12, pup: 3000 },
    ].map((c) => ({
      ...c,
      projetoCmve: false,
      servicoId: null,
      dtInicio: '2026-01-01',
      dtFinal: '2026-12-31',
    }))
    const doMes = { ...contextoEpp().contratoMes!, contratoItemId: 2, pup: 2400 }
    const s = lancamentoEpp({ contexto: contextoEpp({ contratoMes: doMes, contratos }) })
    expect(precoDoPeriodoEpp(contextoEpp({ contratoMes: doMes, contratos }), s.epp)).toBe(3000)
    expect(previaValorEpp(s)).toEqual({ valor: 1000, valorMes: 1000, dias: 10 })
    // sem a obra escolhida, ou em contexto guardado por versão anterior (sem os itens), vale o contrato do mês
    const semObra = lancamentoEpp({
      contexto: contextoEpp({ contratoMes: doMes, contratos }),
      epp: { ...s.epp, obraId: null, obraNome: '' },
    })
    expect(previaValorEpp(semObra)).toEqual({ valor: 800, valorMes: 800, dias: 10 })
    const antigo = lancamentoEpp({ contexto: contextoEpp({ contratoMes: doMes }) })
    expect(previaValorEpp(antigo)).toEqual({ valor: 800, valorMes: 800, dias: 10 })
  })

  it('sobreposição com período do mês, data futura e mês diferente', () => {
    const jaLancado = {
      sigaEppId: 1,
      obraId: 77,
      obraCodigo: '6508-R',
      servicoId: 901,
      servicoNome: 'Escavação',
      dtInicial: '2026-11-05',
      dtFinal: '2026-11-12',
      valor: 800,
      isento: false,
      pup: 3000,
    }
    const sobreposto = lancamentoEpp({ contexto: contextoEpp({ linhasMes: [jaLancado] }) })
    expect(errosEpp(sobreposto).map((e) => e.code)).toEqual(['PERIODO_SOBREPOSTO'])
    const futuro = lancamentoEpp()
    futuro.epp.dtFinal = '2026-11-30'
    expect(errosEpp(futuro).map((e) => e.code)).toEqual(['DATA_FUTURA'])
    const outroMes = lancamentoEpp()
    outroMes.epp.dtInicial = '2026-10-28'
    expect(errosEpp(outroMes).map((e) => e.code)).toEqual(['PERIODO_FORA_DO_MES'])
  })

  it('o chefe não lança antes da transferência; o administrador do SIGA, sim', () => {
    const transferencia = { id: 3, dt: '2026-11-05' }
    expect(errosEpp(lancamentoEpp({ contexto: contextoEpp({ transferencia }) }))[0]?.code).toBe(
      'ANTES_DA_TRANSFERENCIA',
    )
    const admin = contextoEpp({
      transferencia,
      sessao: { usuarioId: 1, perfil: 'AS', admin: true, chefeSessaoId: null },
    })
    expect(errosEpp(lancamentoEpp({ contexto: admin }))).toEqual([])
  })

  it('sem preencher: diz o que falta em cada campo', () => {
    const s = lancamentoEpp()
    s.epp = {
      obraId: null,
      obraNome: '',
      servico: null,
      dtInicial: null,
      dtFinal: null,
      observacao: null,
    }
    expect(errosEpp(s).map((e) => [e.campo, e.mensagem])).toEqual([
      ['obra', 'Selecione a obra'],
      ['servico', 'Selecione o serviço executado'],
      ['dtInicial', 'Informe a data inicial'],
      ['dtFinal', 'Informe a data final'],
    ])
  })
})

describe('bloqueios do SIGA', () => {
  it('junta os do contexto, o do dia e o do período', () => {
    const dia = lancamentoMve({
      contexto: contextoMve(
        { bloqueios: [{ code: 'SEM_CONTRATO_NO_MES', message: 'Sem contrato no mês.' }] },
        {
          modo: 'BLOQUEADO',
          motivo: 'MEDICAO_GERADA',
          message: 'A medição do dia 29/11/2026 já foi gerada.',
        },
      ),
    })
    expect(bloqueiosDoContexto(dia)).toEqual([
      'Sem contrato no mês.',
      'A medição do dia 29/11/2026 já foi gerada.',
    ])
    const periodo = lancamentoEpp({
      contexto: contextoEpp({ podeInserir: false, message: 'A medição do mês já foi gerada.' }),
    })
    expect(bloqueiosDoContexto(periodo)).toEqual(['A medição do mês já foi gerada.'])
    expect(bloqueiosDoContexto(lancamentoMve())).toEqual([])
    expect(bloqueiosDoContexto(lancamentoMve({ contexto: null }))).toEqual([])
  })
})

describe('store', () => {
  beforeEach(() => useParteDiariaSigaStore.getState().reset())

  it('escolher o equipamento define o módulo e zera o que era do anterior', () => {
    const store = useParteDiariaSigaStore
    store.getState().nova('obra-1', '6.508')
    store.getState().setMve(maquina)
    store.getState().setContexto(contextoMve(), 'live')
    store.getState().addOrUpdateLinha(linha())
    expect(store.getState()).toMatchObject({ modulo: 'MVE', mveId: 501, mveDescricao: 'Cat · 320' })
    expect(rotuloMve(store.getState())).toBe('EH-501 · Cat · 320')

    store.getState().setMve(pequenoPorte)
    expect(store.getState()).toMatchObject({
      modulo: 'EPP',
      mveId: 601,
      contexto: null,
      linhas: [],
    })
  })

  it('trocar a data zera o contexto e as linhas; a mesma data não muda nada', () => {
    const store = useParteDiariaSigaStore
    store.getState().loadFromState(lancamentoMve())
    const antes = store.getState()
    store.getState().setDt(DIA)
    expect(store.getState()).toBe(antes)
    store.getState().setDt('2026-11-28')
    expect(store.getState()).toMatchObject({ dt: '2026-11-28', contexto: null, linhas: [] })
  })

  it('trocar a data mantém as datas do período de EPP que cabem no mês, até a nova data', () => {
    const store = useParteDiariaSigaStore
    // período de 1 a 10, lançado com a referência de ontem e reaberto hoje: as datas continuam
    store.getState().loadFromState(lancamentoEpp({ dt: '2026-11-28' }))
    store.getState().setDt(DIA)
    expect(store.getState().epp).toMatchObject({ dtInicial: '2026-11-01', dtFinal: '2026-11-10' })
    // o mês virou: as datas eram do mês anterior
    store.getState().setDt('2026-12-01')
    expect(store.getState().epp).toMatchObject({ obraId: 77, dtInicial: null, dtFinal: null })
    // data final depois da nova referência não vale
    const adiante = lancamentoEpp()
    adiante.epp.dtFinal = DIA
    store.getState().loadFromState(adiante)
    store.getState().setDt('2026-11-28')
    expect(store.getState().epp).toMatchObject({ dtInicial: '2026-11-01', dtFinal: null })
  })

  it('trocar o equipamento dispensa a recusa do servidor, que era sobre o outro', () => {
    const store = useParteDiariaSigaStore
    store.getState().loadFromState(
      lancamentoMve({
        rejeicao: { code: 'X', message: 'm', linhaId: null, campo: null, corrigivel: true },
      }),
    )
    store.getState().setDt('2026-11-28')
    expect(store.getState().rejeicao?.code).toBe('X')
    store.getState().setMve(pequenoPorte)
    expect(store.getState().rejeicao).toBeNull()
  })

  it('o contexto do EPP sugere a continuação do último período do mês', () => {
    const store = useParteDiariaSigaStore
    store.getState().nova('obra-1', '6.508')
    store.getState().setDt(DIA)
    store.getState().setMve(pequenoPorte)
    store.getState().setContexto(
      contextoEpp({
        linhasMes: [
          {
            sigaEppId: 1,
            obraId: 77,
            obraCodigo: '6508-R',
            servicoId: 901,
            servicoNome: 'Compactação',
            dtInicial: '2026-11-01',
            dtFinal: '2026-11-12',
            valor: 1200,
            isento: false,
            pup: 3000,
          },
        ],
      }),
      'live',
    )
    expect(store.getState().epp).toMatchObject({
      obraId: 77,
      obraNome: '6508-R · Lote 1',
      servico: { id: 901, nome: 'Compactação' },
      dtInicial: '2026-11-13',
      dtFinal: DIA,
    })
    // mês sem período: do dia 1 até hoje, sem obra
    store.getState().setMve(pequenoPorte)
    store.getState().setContexto(contextoEpp(), 'live')
    expect(store.getState().epp).toMatchObject({
      obraId: null,
      dtInicial: '2026-11-01',
      dtFinal: DIA,
    })
    // o que o operador já escolheu não é trocado pela sugestão
    store.getState().setEpp({ obraId: 77, dtInicial: '2026-11-20' })
    store.getState().setContexto(contextoEpp({ valorRealizadoMes: 1 }), 'live')
    expect(store.getState().epp.dtInicial).toBe('2026-11-20')
  })

  it('o mesmo contexto de novo não avisa ninguém (não é edição)', () => {
    const store = useParteDiariaSigaStore
    store.getState().loadFromState(lancamentoMve())
    const c = store.getState().contexto
    let avisos = 0
    const parar = store.subscribe(() => (avisos += 1))
    store.getState().setContexto(c, 'live')
    parar()
    expect(avisos).toBe(0)
  })

  it('linha: acrescenta, troca pelo id e remove', () => {
    const store = useParteDiariaSigaStore
    store.getState().loadFromState(lancamentoMve({ linhas: [] }))
    const a = linha({ medicaoTermino: 1204 })
    const b = linha({ medicaoTermino: 1209 })
    store.getState().addOrUpdateLinha(a)
    store.getState().addOrUpdateLinha(b)
    store.getState().addOrUpdateLinha({ ...a, medicaoTermino: 1205 })
    expect(store.getState().linhas.map((l) => [l.id, l.medicaoTermino])).toEqual([
      [a.id, 1205],
      [b.id, 1209],
    ])
    store.getState().removeLinha(a.id)
    expect(iniciosDasLinhas(store.getState())).toEqual([1200])
  })
})

describe('estado gravado', () => {
  it('vai e volta do JSON sem perder nada', () => {
    const s = lancamentoMve({ linhas: [linha({ chapa: '1234', observacao: 'obs' })] })
    expect(normalizarEstado(JSON.parse(JSON.stringify(dadosDoLancamento(s))))).toEqual(s)
    const e = lancamentoEpp()
    expect(normalizarEstado(JSON.parse(JSON.stringify(dadosDoLancamento(e))))).toEqual(e)
  })

  it('campo que faltar entra vazio; linha sem id e contexto quebrado saem', () => {
    const s = normalizarEstado({
      id: 'x',
      obraId: 'obra-1',
      mveId: 501,
      mveTipo: 'M',
      contexto: { tipo: 'MVE', obras: [] },
      linhas: [{ id: 'l1', servico }, { obraId: 7 }],
    })
    expect(s).toMatchObject({
      id: 'x',
      modulo: 'MVE',
      mveId: 501,
      contexto: null,
      contextoFonte: null,
    })
    expect(s.linhas).toEqual([
      {
        id: 'l1',
        obraId: null,
        obraNome: '',
        projetoCmve: null,
        servico,
        equipeId: null,
        equipeNome: null,
        encarregadoId: null,
        encarregadoNome: null,
        medicaoTermino: null,
        chapa: null,
        hInicio: null,
        hFim: null,
        observacao: null,
      },
    ])
    // sem o tipo do equipamento não há lançamento aberto
    expect(normalizarEstado({ mveId: 501 })).toMatchObject({ mveId: null, modulo: null })
    expect(normalizarEstado(null).linhas).toEqual([])
  })
})
