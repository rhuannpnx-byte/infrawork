import type { RejeicaoCarreteiroSiga } from '@/core/db/entities'
import { RECUSAS_SEM_CORRECAO, classificarFalhaSync, type CampoViagem } from './carreteiroRegras'

/**
 * O que fazer com uma ficha quando o envio falha. Lógica pura (sem rede nem banco), para o motor de envio e para os
 * testes.
 *
 *  - sem rede, 401, 408, 429 e 5xx: a ficha volta para a fila e é reenviada (`classificarFalhaSync`, das regras);
 *  - os outros 4xx são recusa do servidor: a ficha sai da fila e aparece em "Recusadas pelo servidor". Reabre para
 *    correção, a não ser que o motivo seja um dos que editar a ficha não resolve.
 */

/**
 * Recusas que editar a ficha não resolve, além das do SIGA (`RECUSAS_SEM_CORRECAO`, no arquivo de regras): são as
 * da ligação com o InfraWork (módulo desligado, usuário sem vínculo, obra sem vínculo…) e as do cadastro de quem
 * lança no SIGA (perfil que não lança, como o apoio sem chefe, e falta da permissão da tela).
 */
export const RECUSAS_SEM_CORRECAO_APP = [
  'MODULO_DESLIGADO',
  'USUARIO_SEM_VINCULO',
  'USUARIO_INATIVO',
  'SEM_PERMISSAO',
  'OBRA_SEM_VINCULO',
  'TIPO_DIFERENTE_DA_OBRA',
  'PERFIL_NAO_SUPORTADO',
  'SEM_PERMISSAO_METODO',
] as const

const SEM_CORRECAO: readonly string[] = [...RECUSAS_SEM_CORRECAO, ...RECUSAS_SEM_CORRECAO_APP]

export function recusaTemCorrecao(code: string): boolean {
  return !SEM_CORRECAO.includes(code)
}

/**
 * Recusas que não são da ficha, e sim da ligação do usuário ou da obra com o SIGA: quem resolve é o administrador
 * (ligar o módulo, vincular o usuário, dar a permissão; no SIGA, ligar o apoio a um chefe ou dar a permissão da
 * tela). Resolvido, a mesma ficha vai de novo, sem redigitar.
 */
export const RECUSAS_QUE_O_ADMINISTRADOR_RESOLVE = [
  'MODULO_DESLIGADO',
  'USUARIO_SEM_VINCULO',
  'USUARIO_INATIVO',
  'SEM_PERMISSAO',
  'OBRA_SEM_VINCULO',
  'PERFIL_NAO_SUPORTADO',
  'SEM_PERMISSAO_METODO',
] as const

export function recusaPodeReenviar(code: string | null | undefined): boolean {
  return !!code && (RECUSAS_QUE_O_ADMINISTRADOR_RESOLVE as readonly string[]).includes(code)
}

/** Campo que o servidor não aceitou (`VALIDATION_ERROR`): o caminho dentro da ficha e a frase dele. */
export interface ProblemaValidacao {
  caminho: (string | number)[]
  mensagem: string
}

/** Erro devolvido pela função `siga-campo`, já lido do corpo da resposta. */
export interface ErroSigaCampo {
  status: number
  code: string
  message: string
  viagemId: string | null
  /** linha do dia apontada pelo servidor (Parte Diária) */
  linhaId: string | null
  campo: string | null
  problemas: ProblemaValidacao[]
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const objeto = (v: unknown): Record<string, unknown> =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/**
 * Corpo de uma resposta de erro → código, mensagem e, quando o servidor aponta, a viagem (ou a linha da parte
 * diária) e o campo.
 * Formatos: `{ error: { code, message, viagemId?, linhaId?, campo?, details? } }` (recusa da função), `{ error: 'texto' }`
 * (sessão) e `{ message }` (o próprio Supabase, antes de a função rodar).
 */
export function lerErroSigaCampo(status: number, corpo: unknown): ErroSigaCampo {
  const raiz = objeto(corpo)
  const erro = objeto(raiz.error)
  const detalhes = objeto(erro.details)
  const problemas: ProblemaValidacao[] = Array.isArray(erro.details)
    ? erro.details.map((p) => {
        const o = objeto(p)
        return {
          caminho: Array.isArray(o.path)
            ? o.path.filter(
                (x): x is string | number => typeof x === 'string' || typeof x === 'number',
              )
            : [],
          mensagem: texto(o.message) ?? '',
        }
      })
    : []
  return {
    status,
    code: texto(erro.code) ?? texto(raiz.code) ?? `HTTP_${status}`,
    message:
      texto(erro.message) ??
      texto(raiz.error) ??
      texto(raiz.message) ??
      texto(raiz.msg) ??
      `O servidor não aceitou o pedido (erro ${status}).`,
    viagemId: texto(erro.viagemId) ?? texto(detalhes.viagemId),
    linhaId: texto(erro.linhaId) ?? texto(detalhes.linhaId),
    campo: texto(erro.campo) ?? texto(detalhes.campo),
    problemas,
  }
}

// Campo do DTO → o campo das regras (o que as folhas de viagem sabem destacar) e o nome dele na tela.
const CAMPO_DO_DTO: Record<string, CampoViagem> = {
  servicoExecutadoId: 'servico',
  servicoExecutadoNome: 'servico',
  volume: 'volume',
  localCargaId: 'origem',
  cargaHora: 'cargaHora',
  descargaHora: 'descargaHora',
  localDescargaId: 'destino',
  cargaDtFixo: 'dtFixo',
  cargaEstacaOrigem: 'estacaOrigem',
  descargaEstacaDescarga: 'estacaDescarga',
}
const NOME_DO_DTO: Record<string, string> = {
  servicoExecutadoId: 'serviço',
  servicoExecutadoNome: 'serviço',
  volume: 'quantidade',
  localCargaId: 'origem',
  localCargaNome: 'origem',
  cargaHora: 'hora da carga',
  descargaHora: 'hora da descarga',
  localDescargaId: 'destino',
  localDescargaNome: 'destino',
  cargaDtFixo: 'DT fixo',
  cargaEstacaOrigem: 'estaca de origem',
  descargaEstacaDescarga: 'estaca de descarga',
  descargaBairro: 'bairro',
  descargaRua: 'rua',
  descargaLargura: 'largura',
  descargaComprimento: 'comprimento',
  descargaPosicao: 'posição',
  nf: 'NF / ticket',
  kmInicial: 'KM inicial',
  kmFinal: 'KM final',
  mveId: 'caminhão',
  obraId: 'obra',
  dtMovimentacao: 'data',
}

/** `['viagens', 2, 'nf']` → "viagem 3: NF / ticket"; `['kmInicial']` → "KM inicial". */
function nomeDoProblema(p: ProblemaValidacao): string {
  const ultimo = p.caminho[p.caminho.length - 1]
  const nome = typeof ultimo === 'string' ? (NOME_DO_DTO[ultimo] ?? ultimo) : 'ficha'
  return p.caminho[0] === 'viagens' && typeof p.caminho[1] === 'number'
    ? `viagem ${p.caminho[1] + 1}: ${nome}`
    : nome
}

export type DestinoDoEnvio =
  { acao: 'REENVIAR'; motivo: string } | { acao: 'REJEITADA'; rejeicao: RejeicaoCarreteiroSiga }

export interface FalhaDeEnvio {
  /** 0 = sem rede ou tempo esgotado */
  status: number
  message: string
  code?: string
  /** o `ErroSigaCampo` lido da resposta, quando houve resposta */
  details?: unknown
}

/**
 * Falha de um envio → reenviar depois ou recusar. `viagens` são as da ficha enviada (o erro de formato aponta a
 * viagem pela posição); `podeReabrir` = a ficha guardou o estado para voltar a ser rascunho.
 */
export function classificarFalhaEnvio(
  falha: FalhaDeEnvio,
  viagens: { id: string }[],
  podeReabrir: boolean,
): DestinoDoEnvio {
  if (classificarFalhaSync(falha.status) === 'REENVIAR') {
    return {
      acao: 'REENVIAR',
      motivo: falha.status > 0 ? `${falha.status}: ${falha.message}` : falha.message,
    }
  }
  const lido = objeto(falha.details) as Partial<ErroSigaCampo>
  const code = falha.code ?? `HTTP_${falha.status}`
  let message = falha.message
  let viagemId = lido.viagemId ?? null
  let campo = lido.campo ?? null
  if (code === 'VALIDATION_ERROR') {
    const problemas = Array.isArray(lido.problemas) ? lido.problemas : []
    const nomes = [...new Set(problemas.map(nomeDoProblema))]
    message = nomes.length
      ? `Dados inválidos no envio (${nomes.join(', ')}). Corrija e salve de novo.`
      : 'Dados inválidos no envio. Corrija e salve de novo.'
    // o primeiro problema dentro de uma viagem diz qual abrir e, se for campo da folha, qual destacar
    const naViagem = problemas.find(
      (p) => p.caminho[0] === 'viagens' && typeof p.caminho[1] === 'number',
    )
    if (naViagem && viagemId == null) {
      viagemId = viagens[naViagem.caminho[1] as number]?.id ?? null
      const ultimo = naViagem.caminho[naViagem.caminho.length - 1]
      campo = typeof ultimo === 'string' ? (CAMPO_DO_DTO[ultimo] ?? null) : null
    }
  }
  return {
    acao: 'REJEITADA',
    rejeicao: {
      code,
      message,
      viagemId,
      campo,
      corrigivel: podeReabrir && recusaTemCorrecao(code),
    },
  }
}

/**
 * Uma LEITURA do SIGA falhou: foi coisa passageira (sem rede, sessão, servidor fora) ou o servidor recusou de vez
 * (sem permissão, usuário sem vínculo…)? Na passageira a tela usa o que tem guardado; na recusa, mostra o motivo.
 */
export function falhaPassageira(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status
  return typeof status !== 'number' || classificarFalhaSync(status) === 'REENVIAR'
}
