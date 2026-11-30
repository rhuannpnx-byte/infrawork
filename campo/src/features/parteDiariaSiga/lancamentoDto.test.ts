import { describe, expect, it } from 'vitest'
import {
  DIA,
  contextoMve,
  lancamentoEpp,
  lancamentoMve,
  linha,
  servicoParada,
} from './amostrasDeTeste'
import { MAX_OBSERVACAO, montarLancamentoEpp, montarLancamentoMve } from './lancamentoDto'
import { MAX_LINHAS_DO_DIA } from './parteDiariaSigaStore'

const CAPTURA = '2026-11-29T15:04:05.000Z'

describe('montarLancamentoMve', () => {
  it('dia novo: o cabeçalho, o início que o operador viu e as linhas encadeadas', () => {
    const principal = linha({
      medicaoTermino: 1204,
      hInicio: '07:00',
      hFim: '11:00',
      chapa: '4321',
    })
    const fracao = linha({
      medicaoTermino: 1204,
      servico: servicoParada,
      hInicio: '11:00',
      hFim: '12:30',
      observacao: '  troca de mangueira  ',
    })
    const s = lancamentoMve({ linhas: [principal, fracao] })
    expect(montarLancamentoMve(s, CAPTURA)).toEqual({
      id: s.id,
      mveId: 501,
      dtMovimentacao: DIA,
      capturedAt: CAPTURA,
      modo: 'DIA_NOVO',
      horimetroInicialEsperado: 1200,
      linhas: [
        {
          id: principal.id,
          // a obra do SIGA, não a do InfraWork
          obraId: 77,
          servicoExecutadoId: 901,
          equipeId: 31,
          ficha: null,
          medicaoInicio: 1200,
          medicaoTermino: 1204,
          chapa: '4321',
          hInicio: '07:00',
          hFim: '11:00',
          observacao: null,
        },
        {
          id: fracao.id,
          obraId: 77,
          servicoExecutadoId: 950,
          // a equipe é obrigatória também na fração
          equipeId: 31,
          ficha: null,
          // a fração parte do término da linha anterior
          medicaoInicio: 1204,
          medicaoTermino: 1204,
          // chapa vazia vai como o SIGA guarda
          chapa: '000000',
          hInicio: '11:00',
          hFim: '12:30',
          observacao: 'troca de mangueira',
        },
      ],
    })
  })

  it('dia que já tem linha no SIGA vai como frações, a partir do último término', () => {
    const s = lancamentoMve({
      contexto: contextoMve({}, { modo: 'FRACOES', horimetroSugerido: 1204 }),
      linhas: [linha({ medicaoTermino: 1210 })],
    })
    const dto = montarLancamentoMve(s, CAPTURA)
    expect([dto.modo, dto.horimetroInicialEsperado, dto.linhas[0]!.medicaoInicio]).toEqual([
      'FRACOES',
      1204,
      1204,
    ])
  })

  it('linha sem equipe não entra na fila, seja a principal ou uma fração', () => {
    const semEquipe = { equipeId: null, equipeNome: null }
    expect(() =>
      montarLancamentoMve(lancamentoMve({ linhas: [linha(semEquipe)] }), CAPTURA),
    ).toThrow('Linha 1: Preencha todos os dados do dia 29')
    const comFracao = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204, hInicio: '07:00', hFim: '11:00' }),
        linha({ ...semEquipe, medicaoTermino: 1208, hInicio: '11:00', hFim: '15:00' }),
      ],
    })
    expect(() => montarLancamentoMve(comFracao, CAPTURA)).toThrow(
      'Linha 2: Preencha todos os dados do dia fracionado 29',
    )
  })

  it('sem rede e sem horímetro conhecido: o início vai em branco (o servidor define)', () => {
    const s = lancamentoMve({ contexto: null, contextoFonte: null })
    const dto = montarLancamentoMve(s, CAPTURA)
    expect([dto.modo, dto.horimetroInicialEsperado, dto.linhas[0]!.medicaoInicio]).toEqual([
      'DIA_NOVO',
      null,
      null,
    ])
  })

  it('observação longa é cortada no tamanho do campo', () => {
    const s = lancamentoMve({ linhas: [linha({ observacao: 'x'.repeat(MAX_OBSERVACAO + 50) })] })
    expect(montarLancamentoMve(s, CAPTURA).linhas[0]!.observacao).toHaveLength(MAX_OBSERVACAO)
  })

  it('lançamento que não passa nas regras do SIGA não é montado, e a frase diz a linha', () => {
    const invalida = lancamentoMve({
      linhas: [
        linha({ medicaoTermino: 1204 }),
        linha({ medicaoTermino: 1203, hInicio: '15:00', hFim: '16:00' }),
      ],
    })
    expect(() => montarLancamentoMve(invalida, CAPTURA)).toThrow(
      'Linha 2: Hodrometro / horimetro inicial não pode ser maior ou igual ao final no dia 29',
    )
    expect(() => montarLancamentoMve(lancamentoMve({ linhas: [] }), CAPTURA)).toThrow(
      'A parte diária não tem linhas.',
    )
    expect(() => montarLancamentoMve(lancamentoMve({ mveId: null }), CAPTURA)).toThrow(
      'Parte diária incompleta: escolha o equipamento.',
    )
    // equipamento de pequeno porte não tem linhas do dia
    expect(() => montarLancamentoMve(lancamentoEpp(), CAPTURA)).toThrow('Parte diária incompleta')
  })

  it('um envio leva no máximo dez linhas do mesmo dia', () => {
    const linhas = Array.from({ length: MAX_LINHAS_DO_DIA + 1 }, (_, i) =>
      linha({
        medicaoTermino: 1201 + i,
        hInicio: `${String(7 + i).padStart(2, '0')}:00`,
        hFim: `${String(8 + i).padStart(2, '0')}:00`,
      }),
    )
    expect(() => montarLancamentoMve(lancamentoMve({ linhas }), CAPTURA)).toThrow(
      'Um envio leva no máximo 10 linhas do mesmo dia.',
    )
    expect(
      montarLancamentoMve(lancamentoMve({ linhas: linhas.slice(0, MAX_LINHAS_DO_DIA) }), CAPTURA)
        .linhas,
    ).toHaveLength(10)
  })
})

describe('montarLancamentoEpp', () => {
  it('o período, com a obra do SIGA e o serviço', () => {
    const s = lancamentoEpp()
    s.epp.observacao = '  placa nova '
    expect(montarLancamentoEpp(s, CAPTURA)).toEqual({
      id: s.id,
      mveId: 601,
      obraId: 77,
      servicoExecutadoId: 901,
      dtInicial: '2026-11-01',
      dtFinal: '2026-11-10',
      observacao: 'placa nova',
      capturedAt: CAPTURA,
    })
  })

  it('período que não passa nas regras não é montado', () => {
    const invertido = lancamentoEpp()
    invertido.epp.dtInicial = '2026-11-12'
    expect(() => montarLancamentoEpp(invertido, CAPTURA)).toThrow(
      'A data inicial não pode ser superior a data final',
    )
    const semObra = lancamentoEpp()
    semObra.epp.obraId = null
    expect(() => montarLancamentoEpp(semObra, CAPTURA)).toThrow('Selecione a obra')
    // máquina não tem período
    expect(() => montarLancamentoEpp(lancamentoMve(), CAPTURA)).toThrow('Parte diária incompleta')
  })
})
