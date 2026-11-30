import { describe, expect, it } from 'vitest'
import { RECUSAS_SEM_CORRECAO } from './carreteiroRegras'
import {
  RECUSAS_SEM_CORRECAO_APP,
  classificarFalhaEnvio,
  falhaPassageira,
  lerErroSigaCampo,
  recusaPodeReenviar,
  recusaTemCorrecao,
} from './recusa'

const viagens = [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }]

/** Falha como o motor de envio a recebe: o erro lido do corpo vai em `details`. */
function falha(status: number, corpo: unknown) {
  const lido = lerErroSigaCampo(status, corpo)
  return { status, message: lido.message, code: lido.code, details: lido }
}

describe('lerErroSigaCampo', () => {
  it('recusa da função: código, mensagem, viagem e campo', () => {
    const e = lerErroSigaCampo(422, {
      error: {
        code: 'VIAGEM_INVALIDA',
        message: 'Viagem 2: Preencha o volume!',
        viagemId: 'v2',
        campo: 'volume',
        details: { viagemId: 'v2', campo: 'volume' },
      },
    })
    expect(e).toMatchObject({
      status: 422,
      code: 'VIAGEM_INVALIDA',
      message: 'Viagem 2: Preencha o volume!',
      viagemId: 'v2',
      campo: 'volume',
      problemas: [],
    })
  })

  it('viagem e campo só dentro de details também valem', () => {
    const e = lerErroSigaCampo(422, {
      error: { code: 'X', message: 'm', details: { viagemId: 'v3', campo: 'destino' } },
    })
    expect([e.viagemId, e.campo]).toEqual(['v3', 'destino'])
  })

  it('erro de formato: os problemas vêm de details (lista do servidor)', () => {
    const e = lerErroSigaCampo(400, {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Ficha inválida.',
        details: [{ path: ['viagens', 1, 'nf'], message: 'String must contain at most 10' }],
      },
    })
    expect(e.problemas).toEqual([
      { caminho: ['viagens', 1, 'nf'], mensagem: 'String must contain at most 10' },
    ])
  })

  it('erro de sessão ({ error: "texto" }) e erro do próprio Supabase ({ message })', () => {
    expect(lerErroSigaCampo(401, { error: 'JWT inválido' })).toMatchObject({
      code: 'HTTP_401',
      message: 'JWT inválido',
    })
    expect(
      lerErroSigaCampo(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }),
    ).toMatchObject({ code: 'NOT_FOUND', message: 'Requested function was not found' })
  })

  it('corpo ilegível não quebra', () => {
    expect(lerErroSigaCampo(502, null)).toMatchObject({ code: 'HTTP_502', viagemId: null })
    expect(lerErroSigaCampo(500, 'texto solto').message).toContain('500')
  })
})

describe('classificarFalhaEnvio', () => {
  it('sem rede, 401, 408, 429 e 5xx voltam para a fila', () => {
    for (const status of [0, 401, 408, 429, 500, 502, 503, 546]) {
      const d = classificarFalhaEnvio({ status, message: 'x' }, viagens, true)
      expect(d.acao, String(status)).toBe('REENVIAR')
    }
  })

  it('o motivo do reenvio leva o status quando houve resposta', () => {
    expect(classificarFalhaEnvio({ status: 0, message: 'Sem conexão' }, viagens, true)).toEqual({
      acao: 'REENVIAR',
      motivo: 'Sem conexão',
    })
    expect(classificarFalhaEnvio({ status: 502, message: 'SIGA fora' }, viagens, true)).toEqual({
      acao: 'REENVIAR',
      motivo: '502: SIGA fora',
    })
  })

  it('recusa de viagem: corrigível, com a viagem e o campo apontados', () => {
    const d = classificarFalhaEnvio(
      falha(422, {
        error: {
          code: 'VIAGEM_INVALIDA',
          message: 'Viagem 2: Preencha o volume!',
          viagemId: 'v2',
          campo: 'volume',
        },
      }),
      viagens,
      true,
    )
    expect(d).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'VIAGEM_INVALIDA',
        message: 'Viagem 2: Preencha o volume!',
        viagemId: 'v2',
        campo: 'volume',
        corrigivel: true,
      },
    })
  })

  it('recusas do SIGA e da ligação com o InfraWork que editar não resolve: sem correção', () => {
    for (const code of [...RECUSAS_SEM_CORRECAO, ...RECUSAS_SEM_CORRECAO_APP]) {
      const d = classificarFalhaEnvio(falha(422, { error: { code, message: 'm' } }), viagens, true)
      expect(d.acao === 'REJEITADA' && d.rejeicao.corrigivel, code).toBe(false)
      expect(recusaTemCorrecao(code)).toBe(false)
    }
    expect(RECUSAS_SEM_CORRECAO_APP).toEqual([
      'MODULO_DESLIGADO',
      'USUARIO_SEM_VINCULO',
      'USUARIO_INATIVO',
      'SEM_PERMISSAO',
      'OBRA_SEM_VINCULO',
      'TIPO_DIFERENTE_DA_OBRA',
      'PERFIL_NAO_SUPORTADO',
      'SEM_PERMISSAO_METODO',
    ])
  })

  it('recusa corrigível vira sem correção quando a ficha não guardou o estado para reabrir', () => {
    const d = classificarFalhaEnvio(
      falha(422, { error: { code: 'SEM_CONTRATO_VIGENTE', message: 'm' } }),
      viagens,
      false,
    )
    expect(d.acao === 'REJEITADA' && d.rejeicao.corrigivel).toBe(false)
  })

  it('4xx sem código do servidor: recusada com HTTP_<status>, corrigível', () => {
    const d = classificarFalhaEnvio(falha(403, { error: 'Usuário inativo' }), viagens, true)
    expect(d).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'HTTP_403',
        message: 'Usuário inativo',
        viagemId: null,
        campo: null,
        corrigivel: true,
      },
    })
  })

  it('erro de formato: diz os campos e aponta a viagem pela posição', () => {
    const d = classificarFalhaEnvio(
      falha(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Ficha inválida.',
          details: [
            { path: ['kmInicial'], message: 'Expected integer' },
            { path: ['viagens', 2, 'cargaEstacaOrigem'], message: 'Too long' },
            { path: ['viagens', 2, 'nf'], message: 'Too long' },
          ],
        },
      }),
      viagens,
      true,
    )
    expect(d).toEqual({
      acao: 'REJEITADA',
      rejeicao: {
        code: 'VALIDATION_ERROR',
        message:
          'Dados inválidos no envio (KM inicial, viagem 3: estaca de origem, viagem 3: NF / ticket). Corrija e salve de novo.',
        viagemId: 'v3',
        campo: 'estacaOrigem',
        corrigivel: true,
      },
    })
  })

  it('erro de formato sem a lista de campos', () => {
    const d = classificarFalhaEnvio(
      falha(400, { error: { code: 'VALIDATION_ERROR', message: 'Ficha inválida.' } }),
      viagens,
      true,
    )
    expect(d.acao === 'REJEITADA' && d.rejeicao.message).toBe(
      'Dados inválidos no envio. Corrija e salve de novo.',
    )
  })
})

describe('falhaPassageira (leituras)', () => {
  it('rede, sessão e servidor fora são passageiras; recusa do servidor não', () => {
    expect(falhaPassageira({ status: 0 })).toBe(true)
    expect(falhaPassageira({ status: 401 })).toBe(true)
    expect(falhaPassageira({ status: 502 })).toBe(true)
    expect(falhaPassageira(new Error('qualquer'))).toBe(true)
    expect(falhaPassageira({ status: 403 })).toBe(false)
    expect(falhaPassageira({ status: 422 })).toBe(false)
  })
})

describe('recusa que o administrador resolve', () => {
  it('a ficha pode ir de novo como está; a recusa do SIGA sobre a ficha, não', () => {
    for (const code of [
      'MODULO_DESLIGADO',
      'USUARIO_SEM_VINCULO',
      'USUARIO_INATIVO',
      'SEM_PERMISSAO',
      'OBRA_SEM_VINCULO',
      // do cadastro de quem lança no SIGA: apoio sem chefe (ou perfil que não lança) e falta da permissão da tela
      'PERFIL_NAO_SUPORTADO',
      'SEM_PERMISSAO_METODO',
    ]) {
      expect(recusaPodeReenviar(code)).toBe(true)
      expect(recusaTemCorrecao(code)).toBe(false)
    }
    for (const code of [
      'MEDICAO_GERADA',
      'TIPO_DIFERENTE_DA_OBRA',
      'VIAGEM_INVALIDA',
      '',
      null,
      undefined,
    ])
      expect(recusaPodeReenviar(code)).toBe(false)
  })
})
