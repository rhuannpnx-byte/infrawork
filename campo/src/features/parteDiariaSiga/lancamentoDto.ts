import { normalizarChapa } from './parteDiariaRegras'
import {
  MAX_LINHAS_DO_DIA,
  errosDoLancamentoMve,
  errosEpp,
  horimetroInicial,
  iniciosDasLinhas,
  modoDia,
  type ParteDiariaSigaState,
} from './parteDiariaSigaStore'
import type { LancamentoEppDto, LancamentoMveDto } from './tipos'

/**
 * Lançamento da tela → o que vai ao servidor (`parte_diaria_enviar_mve` e `parte_diaria_enviar_epp`). Lógica pura.
 *
 * O servidor é quem manda: recalcula o início de cada linha, o chefe, o contrato e, no EPP, o valor de todas as
 * linhas do mês. Daqui vão o início que o operador viu (para o SIGA recusar se tiver mudado) e os campos como o
 * SIGA guarda: chapa vazia vira "000000" e observação em branco vira nula.
 */

const cortar = (v: string | null | undefined, max: number): string | null => {
  const s = (v ?? '').trim()
  return s === '' ? null : s.slice(0, max)
}

/** Tamanho máximo da observação (o do campo na tela; o SIGA aceita mais). */
export const MAX_OBSERVACAO = 500

/**
 * Monta o dia do equipamento para envio. Lança erro (com a frase para a tela) se o lançamento não está completo ou
 * se alguma linha não passa nas regras do SIGA: lançamento inválido não entra na fila.
 */
export function montarLancamentoMve(
  state: ParteDiariaSigaState,
  capturedAt: string,
): LancamentoMveDto {
  if (state.mveId == null || state.modulo !== 'MVE') {
    throw new Error('Parte diária incompleta: escolha o equipamento.')
  }
  if (state.linhas.length === 0) throw new Error('A parte diária não tem linhas.')
  if (state.linhas.length > MAX_LINHAS_DO_DIA) {
    throw new Error(`Um envio leva no máximo ${MAX_LINHAS_DO_DIA} linhas do mesmo dia.`)
  }
  const erro = errosDoLancamentoMve(state)[0]
  if (erro) {
    throw new Error(`Linha ${erro.indice + 1}: ${erro.erros[0]?.mensagem ?? 'dados inválidos'}`)
  }
  const inicios = iniciosDasLinhas(state)
  return {
    id: state.id,
    mveId: state.mveId,
    dtMovimentacao: state.dt,
    capturedAt,
    modo: modoDia(state),
    horimetroInicialEsperado: horimetroInicial(state),
    linhas: state.linhas.map((l, i) => {
      // as regras acima já garantiram obra, serviço, equipe, término e horas
      if (l.obraId == null || l.servico == null || l.equipeId == null || l.medicaoTermino == null) {
        throw new Error(`Linha ${i + 1}: dados incompletos.`)
      }
      return {
        id: l.id,
        obraId: l.obraId,
        servicoExecutadoId: l.servico.id,
        equipeId: l.equipeId,
        // Caminhão da frota própria: o número da ficha não é digitado aqui. A ficha é lançada no Carreteiro e o
        // servidor numera ao pendurar as viagens nesta linha (como no Monito; o campo só existe por app antigo).
        ficha: null,
        medicaoInicio: inicios[i] ?? null,
        medicaoTermino: l.medicaoTermino,
        chapa: normalizarChapa(l.chapa),
        hInicio: (l.hInicio ?? '').slice(0, 5),
        hFim: (l.hFim ?? '').slice(0, 5),
        observacao: cortar(l.observacao, MAX_OBSERVACAO),
      }
    }),
  }
}

/** Monta o período do equipamento de pequeno porte para envio. Lança erro se o período não passa nas regras. */
export function montarLancamentoEpp(
  state: ParteDiariaSigaState,
  capturedAt: string,
): LancamentoEppDto {
  if (state.mveId == null || state.modulo !== 'EPP') {
    throw new Error('Parte diária incompleta: escolha o equipamento.')
  }
  const erro = errosEpp(state)[0]
  if (erro) throw new Error(erro.mensagem)
  const { obraId, servico, dtInicial, dtFinal, observacao } = state.epp
  if (obraId == null || servico == null || !dtInicial || !dtFinal) {
    throw new Error('Período incompleto.')
  }
  return {
    id: state.id,
    mveId: state.mveId,
    obraId,
    servicoExecutadoId: servico.id,
    dtInicial,
    dtFinal,
    observacao: cortar(observacao, MAX_OBSERVACAO),
    capturedAt,
  }
}
