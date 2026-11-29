import type { RejeicaoParteDiariaSiga } from '@/core/db/entities'
import { classificarFalhaSync } from '@/features/carreteiroSiga/carreteiroRegras'
import {
  RECUSAS_QUE_O_ADMINISTRADOR_RESOLVE,
  type ErroSigaCampo,
  type FalhaDeEnvio,
  type ProblemaValidacao,
} from '@/features/carreteiroSiga/recusa'
import { RECUSAS_SEM_CORRECAO_PD } from './parteDiariaRegras'

/**
 * O que fazer com uma parte diária quando o envio falha. Lógica pura (sem rede nem banco), para o motor de envio e
 * para os testes. Mesmo desenho do Carreteiro (`carreteiroSiga/recusa.ts`), de onde vêm a leitura do erro, a
 * classificação por status e as recusas que o administrador resolve:
 *
 *  - sem rede, 401, 408, 429 e 5xx: volta para a fila e é reenviada;
 *  - os outros 4xx são recusa do servidor: sai da fila e aparece em "Recusadas pelo servidor". Reabre para correção,
 *    a não ser que o motivo seja um dos que editar não resolve.
 */

/**
 * Recusas do registro do envio no InfraWork que editar não resolve. `ID_EM_USO`: o id do lançamento já foi usado em
 * outra obra; reabrir e salvar mandaria o mesmo id de novo, então só resta descartar e lançar outro.
 */
const RECUSAS_SEM_CORRECAO_DO_REGISTRO = ['ID_EM_USO'] as const

/**
 * Recusas que editar o lançamento não resolve: as do SIGA (`RECUSAS_SEM_CORRECAO_PD`, no arquivo de regras), as da
 * ligação com o InfraWork (módulo desligado, usuário sem vínculo, obra sem vínculo…) e as do registro do envio.
 */
const SEM_CORRECAO: readonly string[] = [
  ...RECUSAS_SEM_CORRECAO_PD,
  ...RECUSAS_QUE_O_ADMINISTRADOR_RESOLVE,
  ...RECUSAS_SEM_CORRECAO_DO_REGISTRO,
]

export function recusaTemCorrecaoPD(code: string): boolean {
  return !SEM_CORRECAO.includes(code)
}

// Campo do DTO → o campo das regras (o que a folha da linha e a tela do período sabem destacar) e o nome na tela.
const CAMPO_DO_DTO: Record<string, string> = {
  obraId: 'obra',
  servicoExecutadoId: 'servico',
  equipeId: 'equipe',
  medicaoInicio: 'medicaoInicio',
  medicaoTermino: 'medicaoTermino',
  hInicio: 'hInicio',
  hFim: 'hFim',
  dtInicial: 'dtInicial',
  dtFinal: 'dtFinal',
}
const NOME_DO_DTO: Record<string, string> = {
  obraId: 'obra',
  servicoExecutadoId: 'serviço',
  equipeId: 'equipe',
  medicaoInicio: 'início',
  medicaoTermino: 'término',
  chapa: 'chapa',
  hInicio: 'hora de início',
  hFim: 'hora de fim',
  observacao: 'observação',
  dtInicial: 'data inicial',
  dtFinal: 'data final',
  dtMovimentacao: 'data',
  mveId: 'equipamento',
  linhas: 'linhas',
}

/** O caminho vem a partir do lançamento; se o servidor apontar a partir do corpo, o primeiro passo sai. */
const semRaiz = (caminho: (string | number)[]): (string | number)[] =>
  caminho[0] === 'lancamento' ? caminho.slice(1) : caminho

/** `['linhas', 1, 'hFim']` → "linha 2: hora de fim"; `['dtFinal']` → "data final". */
function nomeDoProblema(p: ProblemaValidacao): string {
  const caminho = semRaiz(p.caminho)
  const ultimo = caminho[caminho.length - 1]
  const nome = typeof ultimo === 'string' ? (NOME_DO_DTO[ultimo] ?? ultimo) : 'lançamento'
  return caminho[0] === 'linhas' && typeof caminho[1] === 'number'
    ? `linha ${caminho[1] + 1}: ${nome}`
    : nome
}

export type DestinoDoEnvioPD =
  { acao: 'REENVIAR'; motivo: string } | { acao: 'REJEITADA'; rejeicao: RejeicaoParteDiariaSiga }

const objeto = (v: unknown): Record<string, unknown> =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/**
 * Falha de um envio → reenviar depois ou recusar. `linhas` são as do lançamento enviado (o erro de formato aponta a
 * linha pela posição; vazio no EPP); `podeReabrir` = o lançamento guardou o estado para voltar a ser rascunho.
 */
export function classificarFalhaEnvioPD(
  falha: FalhaDeEnvio,
  linhas: { id: string }[],
  podeReabrir: boolean,
): DestinoDoEnvioPD {
  if (classificarFalhaSync(falha.status) === 'REENVIAR') {
    return {
      acao: 'REENVIAR',
      motivo: falha.status > 0 ? `${falha.status}: ${falha.message}` : falha.message,
    }
  }
  const lido = objeto(falha.details) as Partial<ErroSigaCampo>
  const code = falha.code ?? `HTTP_${falha.status}`
  let message = falha.message
  let linhaId = lido.linhaId ?? null
  let campo = lido.campo ?? null
  if (code === 'VALIDATION_ERROR') {
    const problemas = Array.isArray(lido.problemas) ? lido.problemas : []
    const nomes = [...new Set(problemas.map(nomeDoProblema))]
    message = nomes.length
      ? `Dados inválidos no envio (${nomes.join(', ')}). Corrija e salve de novo.`
      : 'Dados inválidos no envio. Corrija e salve de novo.'
    // o primeiro problema que cai num campo da tela diz o que destacar (e, na máquina, qual linha abrir)
    if (linhaId == null && campo == null) {
      for (const p of problemas) {
        const caminho = semRaiz(p.caminho)
        const ultimo = caminho[caminho.length - 1]
        const daTela = typeof ultimo === 'string' ? CAMPO_DO_DTO[ultimo] : undefined
        const posicao =
          caminho[0] === 'linhas' && typeof caminho[1] === 'number' ? caminho[1] : null
        if (posicao != null) {
          linhaId = linhas[posicao]?.id ?? null
          campo = daTela ?? null
          break
        }
        if (daTela) {
          campo = daTela
          break
        }
      }
    }
  }
  return {
    acao: 'REJEITADA',
    rejeicao: {
      code,
      message,
      linhaId,
      campo,
      corrigivel: podeReabrir && recusaTemCorrecaoPD(code),
    },
  }
}
