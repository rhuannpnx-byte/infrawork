import { normalizarViagem } from './carreteiroRegras'
import {
  ctxDaViagem,
  errosDaFicha,
  paraRegra,
  quantidadeDaViagem,
  type CarreteiroSigaFichaState,
  type ViagemDraft,
} from './carreteiroSigaStore'
import type { FichaCarreteiroSigaDto, ViagemCarreteiroSigaDto } from './tipos'

/**
 * Ficha da tela → o que vai ao servidor (`carreteiro_enviar`). Lógica pura.
 *
 * Cada viagem passa pela normalização do SIGA (`normalizarViagem`, das regras): o concreto é o da ficha, NF,
 * largura e comprimento só existem com NF, a posição só onde é permitida, estacas só no rodoviário e bairro/rua
 * só na urbana. As chapas vão vazias (aqui o usuário não tem chapa; o servidor trata). Em serviço que trava a
 * quantidade vai a capacidade do caminhão (o servidor grava a do cadastro de qualquer jeito). O equipamento de carga
 * só vai na ficha sem NF, como no SIGA web.
 */

const cortar = (v: string | null | undefined, max: number): string | null => {
  const s = (v ?? '').trim()
  return s === '' ? null : s.slice(0, max)
}
const numero = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null
const inteiro = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null

export function montarViagemDto(
  ficha: Pick<CarreteiroSigaFichaState, 'tipo' | 'fichaConcreto'> & { mveId: number },
  v: ViagemDraft,
): ViagemCarreteiroSigaDto {
  const n = normalizarViagem(
    ficha.tipo,
    ficha.fichaConcreto,
    paraRegra(v, ficha.fichaConcreto),
    ctxDaViagem(v),
  )
  return {
    id: v.id,
    servicoExecutadoId: v.servico.id,
    // os limites de tamanho são os das colunas do SIGA (o servidor recusa o que passar)
    servicoExecutadoNome: v.servico.nome.slice(0, 75),
    mveId: ficha.mveId,
    localCargaId: n.localCargaId,
    localCargaNome: cortar(v.localCargaNome, 255),
    equipamentoCargaId: ficha.fichaConcreto === 'N' ? inteiro(v.equipCargaId) : null,
    cargaChapaApontador: null,
    cargaHora: cortar(n.cargaHora, 5),
    cargaEstacaOrigem: cortar(n.cargaEstacaOrigem, 6),
    cargaDtFixo: numero(v.cargaDtFixo),
    localDescargaId: n.localDescargaId,
    localDescargaNome: cortar(v.localDescargaNome, 255),
    descargaChapaApontador: null,
    descargaHora: cortar(n.descargaHora, 5),
    descargaEstacaDescarga: cortar(n.descargaEstacaDescarga, 6),
    descargaBairro: cortar(n.descargaBairro, 50),
    descargaRua: cortar(n.descargaRua, 50),
    descargaLargura: numero(n.descargaLargura),
    descargaComprimento: numero(n.descargaComprimento),
    descargaPosicao: n.descargaPosicao,
    concreto: ficha.fichaConcreto,
    nf: cortar(n.nf, 10),
    volume: numero(quantidadeDaViagem(v)),
  }
}

/**
 * Monta a ficha para envio. Lança erro (com a frase para a tela) se a ficha não está completa ou se alguma viagem
 * não passa nas regras do SIGA: ficha inválida não entra na fila.
 */
export function montarFichaDto(
  state: CarreteiroSigaFichaState,
  capturedAt: string,
): FichaCarreteiroSigaDto {
  if (state.obraSigaId == null || state.mveId == null) {
    throw new Error('Ficha incompleta: escolha a obra e o caminhão.')
  }
  if (state.viagens.length === 0) throw new Error('A ficha não tem viagens.')
  const erro = errosDaFicha(state)[0]
  if (erro) {
    throw new Error(`Viagem ${erro.indice + 1}: ${erro.erros[0]?.mensagem ?? 'dados inválidos'}`)
  }
  const mveId = state.mveId
  // quilometragem só existe na ficha rodoviária do caminhão de terceiro: no da frota própria as viagens entram na
  // linha do dia da Parte Diária, que tem o próprio hodômetro. (O servidor não recebe "é próprio": quem decide é o
  // cadastro do caminhão no SIGA.)
  const comKm = state.tipo === 'R' && !state.mveProprio
  return {
    id: state.id,
    tipo: state.tipo,
    mveId,
    obraId: state.obraSigaId,
    dtMovimentacao: state.dt,
    kmInicial: comKm ? inteiro(state.kmInicial) : null,
    kmFinal: comKm ? inteiro(state.kmFinal) : null,
    chapaEncarregado: null,
    chapaMotorista: null,
    fichaConcreto: state.fichaConcreto,
    capturedAt,
    viagens: state.viagens.map((v) =>
      montarViagemDto({ tipo: state.tipo, fichaConcreto: state.fichaConcreto, mveId }, v),
    ),
  }
}
