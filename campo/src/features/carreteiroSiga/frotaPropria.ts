import type { OutCarreteiroSiga } from '@/core/db/entities'
import { contar } from '@/lib/texto'
import { dataBR } from './carreteiroRegras'
import type {
  EnvioCarreteiroResposta,
  FichaPropriaNoServidor,
  FichasPropriasNoServidor,
} from './tipos'

/**
 * Carreteiro de FROTA PRÓPRIA no app. Lógica pura (sem rede nem banco), para as telas e para os testes.
 *
 * No SIGA a viagem do caminhão próprio não tem ficha de carreteiro: ela é filha da linha do dia da Parte Diária. O
 * apontador lança as viagens durante o dia e a parte diária costuma vir à noite, então o servidor ACEITA a ficha e a
 * guarda até a linha do dia existir, e grava sozinho. Para o aparelho o envio terminou: a ficha não é recusada nem
 * volta para a fila; ela só aparece como "Aguardando a Parte Diária" até entrar.
 */

export const ROTULO_AGUARDANDO = 'Aguardando a Parte Diária'

/** O que dizer a quem lançou: não há nada a fazer com a ficha. */
export const TEXTO_DA_ESPERA =
  'Caminhão da frota própria: as viagens entram no SIGA sozinhas quando a parte diária deste caminhão no dia da ficha for lançada. Não é preciso enviar de novo.'

const SEM_MOTIVO = 'Falta a parte diária deste caminhão no dia da ficha.'

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

/** O servidor aceitou a ficha e a está guardando até a parte diária do dia existir. */
export function aguardaParteDiaria(resposta: EnvioCarreteiroResposta | null | undefined): boolean {
  return resposta?.aguardandoParteDiaria === true && resposta.simulado !== true
}

/** O que falta para a ficha entrar, como o servidor disse (ou a frase geral, se ele não disse). */
export function oQueFalta(resposta: EnvioCarreteiroResposta | null | undefined): string {
  return texto(resposta?.motivo) ?? SEM_MOTIVO
}

/**
 * Em simulação nada fica esperando: a resposta só diz o que aconteceria. null quando a ficha não é de frota própria.
 */
export function oQueAconteceria(
  resposta: EnvioCarreteiroResposta | null | undefined,
): string | null {
  if (resposta?.simulado !== true || resposta.proprio !== true) return null
  return resposta.aguardariaParteDiaria === true
    ? `Se fosse gravada, ficaria aguardando a Parte Diária. ${oQueFalta(resposta)}`
    : 'Se fosse gravada, as viagens entrariam na parte diária do dia, que já foi lançada.'
}

/** Fichas do aparelho que o servidor disse estar guardando. */
export function fichasEsperando(fila: OutCarreteiroSiga[]): OutCarreteiroSiga[] {
  return fila.filter((f) => f.syncStatus === 'SYNCED' && aguardaParteDiaria(f.resposta))
}

/**
 * A situação de agora das fichas que o aparelho tem como "aguardando", depois de perguntar ao servidor. Devolve só
 * as que mudam, com a resposta nova:
 *  - a que já entrou no SIGA recebe a resposta que o envio teria recebido (número e valor da ficha);
 *  - a que continua esperando acompanha o motivo;
 *  - a que o servidor não conseguiu gravar (expirou, ou o SIGA recusou na hora de anexar) deixa de esperar e
 *    guarda o porquê.
 * A que o servidor não citou fica como está (não dá para saber).
 */
export function acertosDoServidor(
  fila: OutCarreteiroSiga[],
  servidor: FichasPropriasNoServidor,
): { id: string; resposta: EnvioCarreteiroResposta }[] {
  const gravadas = new Map(servidor.gravadas.map((g) => [g.id, g.resposta]))
  const pendentes = new Map(servidor.pendentes.map((p) => [p.id, p]))
  const recusadas = new Map(servidor.recusadas.map((r) => [r.id, r]))
  const out: { id: string; resposta: EnvioCarreteiroResposta }[] = []
  for (const f of fichasEsperando(fila)) {
    const atual = f.resposta ?? {}
    const gravada = gravadas.get(f.id)
    if (gravada) {
      out.push({ id: f.id, resposta: { ...gravada, aguardandoParteDiaria: false } })
      continue
    }
    const recusada = recusadas.get(f.id)
    if (recusada) {
      out.push({
        id: f.id,
        resposta: {
          ...atual,
          aguardandoParteDiaria: false,
          naoGravada:
            texto(recusada.resultado) ?? texto(recusada.motivo) ?? 'Recusada pelo servidor.',
        },
      })
      continue
    }
    const pendente = pendentes.get(f.id)
    if (pendente && texto(pendente.motivo) && pendente.motivo !== atual.motivo) {
      out.push({ id: f.id, resposta: { ...atual, motivo: pendente.motivo } })
    }
  }
  return out
}

/** Uma linha das listas "Aguardando a Parte Diária" e "O servidor não conseguiu gravar". */
export interface FichaPropriaNaLista {
  id: string
  /** "29/11/2026 · CB-10 (frota própria) · 2 viagens" */
  titulo: string
  /** o que falta (na que espera) ou por que não foi gravada (na encerrada) */
  detalhe: string
}

const tituloDoAparelho = (f: OutCarreteiroSiga): string =>
  [
    dataBR(f.dt),
    `${[f.mvePrefixo, f.mvePlaca].filter(Boolean).join(' · ') || 'caminhão'} (frota própria)`,
    contar(f.ficha.viagens.length, 'viagem', 'viagens'),
  ].join(' · ')

const tituloDoServidor = (f: FichaPropriaNoServidor): string =>
  texto(f.rotulo) ??
  [dataBR(f.dtMovimentacao), 'frota própria', contar(f.viagens, 'viagem', 'viagens')].join(' · ')

/**
 * As fichas que esperam a parte diária, para a lista do módulo. Com a resposta do servidor é o retrato dele (inclui
 * a ficha lançada em outro aparelho); sem ela (sem rede), as que este aparelho sabe que estão esperando.
 */
export function esperandoParaALista(
  fila: OutCarreteiroSiga[],
  servidor: FichasPropriasNoServidor | null,
): FichaPropriaNaLista[] {
  if (servidor) {
    return servidor.pendentes.map((p) => ({
      id: p.id,
      titulo: tituloDoServidor(p),
      detalhe: texto(p.motivo) ?? SEM_MOTIVO,
    }))
  }
  return fichasEsperando(fila).map((f) => ({
    id: f.id,
    titulo: tituloDoAparelho(f),
    detalhe: oQueFalta(f.resposta),
  }))
}

/** As fichas que o servidor guardou e não conseguiu gravar (só ele sabe: sem rede a lista fica vazia). */
export function naoGravadasParaALista(
  servidor: FichasPropriasNoServidor | null,
): FichaPropriaNaLista[] {
  return (servidor?.recusadas ?? []).map((r) => ({
    id: r.id,
    titulo: tituloDoServidor(r),
    detalhe: texto(r.resultado) ?? texto(r.motivo) ?? 'Recusada pelo servidor.',
  }))
}
