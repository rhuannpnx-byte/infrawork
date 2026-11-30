import { describe, expect, it } from 'vitest'
import { lerContexto, lerModo, lerPacote } from './leitura'

/** O corpo de `GET /parte-diaria/contexto` do Monito para uma máquina, com os campos que o app não lê também. */
const contextoMveBruto = {
  ok: true,
  modo: 'simulacao',
  hoje: '2026-11-29',
  dt: '2026-11-29',
  mes: '2026-11',
  diaInicial: '2026-11-01',
  diaFinal: '2026-11-30',
  diasNoMes: 30,
  sessao: {
    usuarioId: 9,
    perfil: 'CE',
    admin: false,
    chefeSessaoId: 9,
    permissoes: { inserirMve: true, inserirEpp: true, inibirRetroativo: false },
  },
  mve: {
    id: 501,
    prefixo: 'EH-501',
    marca: 'Cat',
    modelo: null,
    subgrupo: 'Escavadeira',
    tipo: 'M+C',
    apresentarFicha: true,
    mveTp: 'V',
    primeiroHorimetro: 0,
    enviaKmRabbot: false,
    medicaoGerada: false,
    qtdMovimentacao: 4,
  },
  contratoMes: {
    contratoItemId: 1,
    garantia: 200,
    pup: 150,
    pui: 90,
    formularioMedicao: 'MVE',
    unidade: 'h',
    formaRemuneracaoNome: 'Hora',
    dtInicio: '2026-01-01',
    dtFinal: '2026-12-31',
  },
  transferencia: { id: 3, dt: '2026-11-05', destinoId: 9, origemId: 8 },
  obras: [{ id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: false }],
  avisos: ['Obra em simulação: nada é gravado.', ''],
  bloqueios: [
    { code: 'MEDICAO_GERADA', message: 'A medição do mês já foi gerada.' },
    { code: 'X' },
  ],
  tipo: 'MVE',
  configs: { difKm: 500, difHora: 22, horaInicioFim: 12, diasRetroativo: null },
  linhasMes: [
    {
      sigaMveId: 8,
      dt: '2026-11-28',
      dia: 28,
      obraId: 77,
      obraCodigo: '6508-R',
      servicoId: 901,
      servicoNome: 'Escavação',
      servicoGrupoId: 1,
      inicio: 1192,
      termino: 1200,
      chapa: '000000',
      equipeId: 31,
      hInicio: '07:00',
      hFim: '15:00',
      medicaoGerada: 'N',
      bloqueado: false,
      motivo: null,
    },
    { dt: 'sem id' },
  ],
  dias: [],
  dia: {
    modo: 'FRACOES',
    motivo: null,
    message: null,
    linhasHoje: [],
    horimetroSugerido: 1200,
    contratoDia: null,
    hodometroTransferenciaNoDia: null,
    hodometroTransferenciaDiaSeguinte: 1195,
    ultimoDtChefe: '2026-11-28',
  },
}

describe('leitura das respostas da Parte Diária', () => {
  it('modo: o que não for simulação nem ligada é desligada', () => {
    expect([
      lerModo('simulacao'),
      lerModo('ligada'),
      lerModo('desligada'),
      lerModo(undefined),
    ]).toEqual(['simulacao', 'ligada', 'desligada', 'desligada'])
  })

  it('contexto de máquina: só o que o app usa, com o que faltar no lugar', () => {
    expect(lerContexto(contextoMveBruto)).toEqual({
      tipo: 'MVE',
      modo: 'simulacao',
      hoje: '2026-11-29',
      dt: '2026-11-29',
      mes: '2026-11',
      diasNoMes: 30,
      sessao: { usuarioId: 9, perfil: 'CE', admin: false, chefeSessaoId: 9 },
      mve: {
        id: 501,
        prefixo: 'EH-501',
        marca: 'Cat',
        modelo: null,
        subgrupo: 'Escavadeira',
        tipo: 'M+C',
        mveTp: 'V',
        medicaoGerada: false,
        qtdMovimentacao: 4,
      },
      contratoMes: {
        contratoItemId: 1,
        garantia: 200,
        pup: 150,
        formularioMedicao: 'MVE',
        unidade: 'h',
        dtInicio: '2026-01-01',
        dtFinal: '2026-12-31',
      },
      // servidor de antes do item de contrato por projeto: a lista entra vazia
      contratos: [],
      transferencia: { id: 3, dt: '2026-11-05' },
      obras: [{ id: 77, codigo: '6508-R', nome: 'Lote 1', projetoId: 12, projetoCmve: false }],
      // aviso vazio e bloqueio sem frase saem
      avisos: ['Obra em simulação: nada é gravado.'],
      bloqueios: [{ code: 'MEDICAO_GERADA', message: 'A medição do mês já foi gerada.' }],
      configs: { difKm: 500, difHora: 22, horaInicioFim: 12, diasRetroativo: null },
      // linha sem id sai
      linhasMes: [
        {
          sigaMveId: 8,
          dt: '2026-11-28',
          obraId: 77,
          obraCodigo: '6508-R',
          servicoId: 901,
          servicoNome: 'Escavação',
          servicoGrupoId: 1,
          inicio: 1192,
          termino: 1200,
          chapa: '000000',
          equipeId: 31,
          hInicio: '07:00',
          hFim: '15:00',
        },
      ],
      dia: {
        modo: 'FRACOES',
        motivo: null,
        message: null,
        linhasHoje: [],
        horimetroSugerido: 1200,
        contratoDia: null,
        hodometroTransferenciaNoDia: null,
        hodometroTransferenciaDiaSeguinte: 1195,
      },
    })
  })

  it('contexto de pequeno porte: os períodos do mês e se dá para inserir', () => {
    const c = lerContexto({
      ...contextoMveBruto,
      tipo: 'EPP',
      mve: { ...contextoMveBruto.mve, tipo: 'E', mveTp: 'E' },
      transferencia: null,
      linhasMes: [
        {
          sigaEppId: 5,
          obraId: 77,
          obraCodigo: '6508-R',
          servicoId: 901,
          servicoNome: 'Compactação',
          dtInicial: '2026-11-01',
          dtFinal: '2026-11-10',
          // número que veio em texto (coluna decimal) vira número
          valor: '1000.00',
          qr: 10,
          isento: false,
          pup: 3000,
        },
      ],
      valorRealizadoMes: 1000,
      podeInserir: false,
      motivo: 'MEDICAO_GERADA',
      message: 'A medição do mês já foi gerada.',
      ultimaDtFinalOutroChefe: '2026-11-04',
    })
    expect(c).toMatchObject({
      tipo: 'EPP',
      transferencia: null,
      linhasMes: [{ sigaEppId: 5, valor: 1000, pup: 3000, isento: false }],
      valorRealizadoMes: 1000,
      podeInserir: false,
      motivo: 'MEDICAO_GERADA',
      message: 'A medição do mês já foi gerada.',
      ultimaDtFinalOutroChefe: '2026-11-04',
    })
    // sem o servidor dizer que não, dá para inserir
    const livre = lerContexto({
      ...contextoMveBruto,
      tipo: 'EPP',
      linhasMes: [],
      podeInserir: undefined,
    })
    expect(livre?.tipo === 'EPP' && livre.podeInserir).toBe(true)
  })

  it('resposta que não diz o tipo, o equipamento ou a data não vale como contexto', () => {
    expect(lerContexto({ ...contextoMveBruto, tipo: 'OUTRO' })).toBeNull()
    expect(lerContexto({ ...contextoMveBruto, mve: null })).toBeNull()
    expect(lerContexto({ ...contextoMveBruto, dt: undefined })).toBeNull()
    expect(lerContexto(null)).toBeNull()
  })

  it('itens de contrato do mês: o projeto de cada um (número em texto vira número; sem o número do item sai)', () => {
    const c = lerContexto({
      ...contextoMveBruto,
      contratos: [
        {
          contratoItemId: '1111',
          projetoId: 175,
          projetoCmve: false,
          servicoId: null,
          dtInicio: '2026-01-01',
          dtFinal: '2027-12-31',
          pup: '150.00',
          garantia: 0,
        },
        { contratoItemId: 1114, projetoId: 52, projetoCmve: true, servicoId: 912, pup: 120 },
        { projetoId: 174 },
      ],
    })
    expect(c?.contratos).toEqual([
      {
        contratoItemId: 1111,
        projetoId: 175,
        projetoCmve: false,
        servicoId: null,
        dtInicio: '2026-01-01',
        dtFinal: '2027-12-31',
        pup: 150,
      },
      {
        contratoItemId: 1114,
        projetoId: 52,
        projetoCmve: true,
        servicoId: 912,
        dtInicio: null,
        dtFinal: null,
        pup: 120,
      },
    ])
  })

  it('contexto mínimo: listas vazias e dia novo', () => {
    const c = lerContexto({ tipo: 'MVE', dt: '2026-11-29', mve: contextoMveBruto.mve })
    expect(c).toMatchObject({
      modo: 'desligada',
      mes: '2026-11',
      contratoMes: null,
      obras: [],
      avisos: [],
      bloqueios: [],
      linhasMes: [],
      dia: { modo: 'DIA_NOVO', horimetroSugerido: null, linhasHoje: [] },
    })
  })

  it('pacote: os mapas com chave em texto e o resumo dos dois dias', () => {
    const p = lerPacote({
      ok: true,
      modo: 'ligada',
      hoje: '2026-11-29',
      dt: '2026-11-29',
      mes: '2026-11',
      mves: [contextoMveBruto.mve],
      obras: contextoMveBruto.obras,
      servicos: [
        { id: 901, nome: 'Escavação', isento: false, grupoId: 1, grupoNome: null, inativo: false },
      ],
      universais: [950, 'x'],
      servicosPorSubgrupo: { '5': [901] },
      servicosPorObra: { '77': [901] },
      subgrupoPorMve: { '501': 5, '502': null },
      equipesPorProjeto: { '12': [{ id: 31, nome: 'Terraplenagem' }] },
      resumoDia: { '501': { horimetroSugerido: 1200, formularioMedicao: 'MVE', linhasHoje: 0 } },
      resumoOntem: {
        dt: '2026-11-28',
        porMve: { '501': { horimetroSugerido: 1192, formularioMedicao: 'P', linhasHoje: 1 } },
      },
    })
    expect(p).toMatchObject({
      modo: 'ligada',
      universais: [950],
      servicosPorSubgrupo: { '5': [901] },
      subgrupoPorMve: { '501': 5, '502': null },
      equipesPorProjeto: {
        '12': [{ id: 31, nome: 'Terraplenagem', encarregadoId: null, encarregadoNome: null }],
      },
      resumoDia: { '501': { horimetroSugerido: 1200, formularioMedicao: 'MVE', linhasHoje: 0 } },
      resumoOntem: { dt: '2026-11-28', porMve: { '501': { formularioMedicao: 'P' } } },
    })
    expect(p.mves).toHaveLength(1)
    // pacote de servidor antigo, sem o resumo
    expect(lerPacote({ ok: true })).toMatchObject({
      modo: 'desligada',
      mves: [],
      obras: [],
      servicos: [],
      universais: [],
      resumoDia: null,
      resumoOntem: null,
    })
  })
})
