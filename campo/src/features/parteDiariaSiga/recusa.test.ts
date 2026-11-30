import { describe, expect, it } from 'vitest'
import { lerErroSigaCampo, recusaPodeReenviar } from '@/features/carreteiroSiga/recusa'
import { RECUSAS_SEM_CORRECAO_PD } from './parteDiariaRegras'
import { classificarFalhaEnvioPD, recusaTemCorrecaoPD } from './recusa'

const linhas = [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }]

/** Falha como o motor de envio a recebe: o erro lido do corpo vai em `details`. */
function falha(status: number, corpo: unknown) {
  const lido = lerErroSigaCampo(status, corpo)
  return { status, message: lido.message, code: lido.code, details: lido }
}

describe('leitura do erro da Parte Diária', () => {
  it('a linha e o campo apontados pelo servidor, soltos ou dentro de details', () => {
    expect(
      lerErroSigaCampo(422, {
        error: { code: 'HORA_INVALIDA', message: 'Linha 2: x', linhaId: 'l2', campo: 'hFim' },
      }),
    ).toMatchObject({ code: 'HORA_INVALIDA', linhaId: 'l2', campo: 'hFim', viagemId: null })
    expect(
      lerErroSigaCampo(422, {
        error: { code: 'X', message: 'm', details: { linhaId: 'l3', campo: 'servico' } },
      }),
    ).toMatchObject({ linhaId: 'l3', campo: 'servico' })
  })
})

describe('classificarFalhaEnvioPD', () => {
  it('sem rede, 401, 408, 429 e 5xx voltam para a fila', () => {
    for (const status of [0, 401, 408, 429, 500, 502, 503, 546]) {
      const d = classificarFalhaEnvioPD({ status, message: 'x' }, linhas, true)
      expect(d.acao, String(status)).toBe('REENVIAR')
    }
    expect(classificarFalhaEnvioPD({ status: 0, message: 'Sem conexão' }, linhas, true)).toEqual({
      acao: 'REENVIAR',
      motivo: 'Sem conexão',
    })
    expect(classificarFalhaEnvioPD({ status: 500, message: 'SIGA fora' }, linhas, true)).toEqual({
      acao: 'REENVIAR',
      motivo: '500: SIGA fora',
    })
  })

  it('recusa de linha: corrigível, com a linha e o campo apontados', () => {
    const d = classificarFalhaEnvioPD(
      falha(422, {
        error: {
          code: 'SERVICO_NAO_PERMITIDO',
          message: 'Linha 2: o serviço não está disponível para esta MVE e obra.',
          linhaId: 'l2',
          campo: 'servico',
          details: { linhaId: 'l2', campo: 'servico' },
        },
      }),
      linhas,
      true,
    )
    expect(d).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'SERVICO_NAO_PERMITIDO',
        message: 'Linha 2: o serviço não está disponível para esta MVE e obra.',
        linhaId: 'l2',
        campo: 'servico',
        corrigivel: true,
      },
    })
  })

  it('o dia mudou no SIGA (409): recusa corrigível, não é reenvio', () => {
    for (const [code, campo] of [
      ['DIA_JA_LANCADO', null],
      ['DIA_SEM_PRINCIPAL', null],
      ['HORIMETRO_INICIAL_DIVERGENTE', 'medicaoInicio'],
    ] as const) {
      const d = classificarFalhaEnvioPD(
        falha(409, { error: { code, message: 'm', ...(campo ? { campo } : {}) } }),
        linhas,
        true,
      )
      expect(d, code).toEqual({
        acao: 'REJEITADA',
        rejeicao: { code, message: 'm', linhaId: null, campo, corrigivel: true },
      })
    }
  })

  it('recusas do SIGA e da ligação com o InfraWork que editar não resolve: sem correção', () => {
    const daLigacao = [
      'MODULO_DESLIGADO',
      'USUARIO_SEM_VINCULO',
      'USUARIO_INATIVO',
      'SEM_PERMISSAO',
      'OBRA_SEM_VINCULO',
    ]
    for (const code of [...RECUSAS_SEM_CORRECAO_PD, ...daLigacao]) {
      const d = classificarFalhaEnvioPD(falha(422, { error: { code, message: 'm' } }), linhas, true)
      expect(d.acao === 'REJEITADA' && d.rejeicao.corrigivel, code).toBe(false)
      expect(recusaTemCorrecaoPD(code)).toBe(false)
    }
    // as da ligação o administrador resolve: o mesmo lançamento vai de novo; as do SIGA, não
    for (const code of daLigacao) expect(recusaPodeReenviar(code)).toBe(true)
    // as do cadastro de quem lança no SIGA (perfil e permissão da tela) também se resolvem lá, sem redigitar
    for (const code of ['PERFIL_NAO_SUPORTADO', 'SEM_PERMISSAO_METODO']) {
      expect(recusaTemCorrecaoPD(code)).toBe(false)
      expect(recusaPodeReenviar(code)).toBe(true)
    }
    for (const code of [
      'MEDICAO_GERADA',
      'DIA_BLOQUEADO',
      'PROJETO_NAO_AUTORIZADO',
      'DATA_INVALIDA',
    ]) {
      expect(recusaTemCorrecaoPD(code)).toBe(false)
      expect(recusaPodeReenviar(code)).toBe(false)
    }
  })

  it('id já usado em outra obra: reabrir mandaria o mesmo id, então não tem correção nem reenvio', () => {
    const d = classificarFalhaEnvioPD(
      falha(409, {
        error: { code: 'ID_EM_USO', message: 'Este lançamento já foi enviado em outra obra.' },
      }),
      linhas,
      true,
    )
    expect(d.acao === 'REJEITADA' && d.rejeicao.corrigivel).toBe(false)
    expect(recusaPodeReenviar('ID_EM_USO')).toBe(false)
  })

  it('recusa corrigível vira sem correção quando o lançamento não guardou o estado para reabrir', () => {
    const d = classificarFalhaEnvioPD(
      falha(422, { error: { code: 'OBRA_NAO_PERMITIDA', message: 'm' } }),
      linhas,
      false,
    )
    expect(d.acao === 'REJEITADA' && d.rejeicao.corrigivel).toBe(false)
  })

  it('4xx sem código do servidor: recusada com HTTP_<status>, corrigível', () => {
    expect(classificarFalhaEnvioPD(falha(403, { error: 'Usuário inativo' }), [], true)).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'HTTP_403',
        message: 'Usuário inativo',
        linhaId: null,
        campo: null,
        corrigivel: true,
      },
    })
  })

  it('erro de formato: diz os campos e aponta a linha pela posição', () => {
    const d = classificarFalhaEnvioPD(
      falha(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Lançamento inválido.',
          details: [
            { path: ['dtMovimentacao'], message: 'Invalid' },
            { path: ['linhas', 2, 'hFim'], message: 'Invalid' },
            { path: ['linhas', 2, 'chapa'], message: 'Invalid' },
          ],
        },
      }),
      linhas,
      true,
    )
    expect(d).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'VALIDATION_ERROR',
        message:
          'Dados inválidos no envio (data, linha 3: hora de fim, linha 3: chapa). Corrija e salve de novo.',
        linhaId: 'l3',
        campo: 'hFim',
        corrigivel: true,
      },
    })
  })

  it('erro de formato com o caminho a partir do corpo (`lancamento`) e no período do EPP', () => {
    const daLinha = classificarFalhaEnvioPD(
      falha(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'x',
          details: [{ path: ['lancamento', 'linhas', 0, 'medicaoTermino'], message: 'Invalid' }],
        },
      }),
      linhas,
      true,
    )
    expect(daLinha.acao === 'REJEITADA' && daLinha.rejeicao).toMatchObject({
      message: 'Dados inválidos no envio (linha 1: término). Corrija e salve de novo.',
      linhaId: 'l1',
      campo: 'medicaoTermino',
    })
    const doPeriodo = classificarFalhaEnvioPD(
      falha(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'x',
          details: [
            { path: ['observacao'], message: 'Too long' },
            { path: ['dtFinal'], message: 'Invalid' },
          ],
        },
      }),
      [],
      true,
    )
    expect(doPeriodo.acao === 'REJEITADA' && doPeriodo.rejeicao).toMatchObject({
      message: 'Dados inválidos no envio (observação, data final). Corrija e salve de novo.',
      linhaId: null,
      campo: 'dtFinal',
    })
    const semLista = classificarFalhaEnvioPD(
      falha(400, { error: { code: 'VALIDATION_ERROR', message: 'x' } }),
      linhas,
      true,
    )
    expect(semLista.acao === 'REJEITADA' && semLista.rejeicao.message).toBe(
      'Dados inválidos no envio. Corrija e salve de novo.',
    )
  })
})
