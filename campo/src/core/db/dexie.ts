import Dexie, { type EntityTable, type Table } from 'dexie'
import type {
  CatCatalogo,
  CatDemandaFoto,
  CatDemandas,
  CatEixo,
  CatEstoque,
  CatExecucao,
  CatJornada,
  CatObra,
  CatPainel,
  CatProgramacao,
  DraftCarreteiroSiga,
  DraftFicha,
  DraftParteDiariaSiga,
  OutCarreteiroSiga,
  OutDemanda,
  OutExecucao,
  OutFicha,
  OutFoto,
  OutJornada,
  OutParteDiariaSiga,
  OutPosicao,
  OutProducao,
  OutProgramacao,
  PacoteEstado,
  PacoteSigaParte,
} from './entities'

/**
 * Banco local do app de campo (IndexedDB). Convenções:
 *  - `&id` = chave primária; `[a+b]` = índice composto
 *  - `syncStatus` indexado nas filas para o motor de envio
 *
 * Migrações: incrementar `version(N)` — nunca apagar dados das filas (o operador pode ter envios pendentes há dias).
 */
class CampoDatabase extends Dexie {
  cat_obra!: EntityTable<CatObra, 'id'>
  cat_catalogo!: EntityTable<CatCatalogo, 'obraId'>
  out_producao!: EntityTable<OutProducao, 'id'>
  out_ficha!: EntityTable<OutFicha, 'id'>
  out_foto!: EntityTable<OutFoto, 'id'>
  draft_ficha!: EntityTable<DraftFicha, 'id'>
  cat_painel!: EntityTable<CatPainel, 'obraId'>
  draft_carreteiro_siga!: EntityTable<DraftCarreteiroSiga, 'id'>
  out_carreteiro_siga!: EntityTable<OutCarreteiroSiga, 'id'>
  draft_parte_diaria_siga!: EntityTable<DraftParteDiariaSiga, 'id'>
  out_parte_diaria_siga!: EntityTable<OutParteDiariaSiga, 'id'>
  pacote_siga!: Table<PacoteSigaParte, [string, string, string]>
  pacote_estado!: Table<PacoteEstado, [string, string]>
  cat_eixo!: Table<CatEixo, [string, string]>
  cat_demandas!: EntityTable<CatDemandas, 'obraId'>
  cat_demanda_foto!: EntityTable<CatDemandaFoto, 'id'>
  out_demanda!: EntityTable<OutDemanda, 'id'>
  cat_programacao!: EntityTable<CatProgramacao, 'obraId'>
  cat_estoque!: EntityTable<CatEstoque, 'obraId'>
  out_programacao!: EntityTable<OutProgramacao, 'id'>
  out_posicao!: EntityTable<OutPosicao, 'id'>
  cat_jornada!: EntityTable<CatJornada, 'obraId'>
  out_jornada!: EntityTable<OutJornada, 'id'>
  cat_execucao!: EntityTable<CatExecucao, 'obraId'>
  out_execucao!: EntityTable<OutExecucao, 'id'>

  constructor() {
    super('infrawork_campo')
    this.version(1).stores({
      cat_obra: '&id, codigo',
      cat_catalogo: '&obraId',
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt]',
      out_ficha: '&id, syncStatus, obraId, dt, capturedAt',
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId',
      draft_ficha: '&id, obraId, dt, lastUpdatedAt',
    })
    // v2: retrato da visão estratégica (só leitura; as filas de envio não mudam)
    this.version(2).stores({ cat_painel: '&obraId' })
    // v3: Carreteiro do SIGA (obra ligada ao SIGA): rascunhos, fila de envio e cache das listas do SIGA.
    // Só acrescenta tabelas; as que já existiam ficam como estão.
    this.version(3).stores({
      draft_carreteiro_siga: '&id, obraId, lastUpdatedAt',
      out_carreteiro_siga: '&id, syncStatus, obraId, dt, capturedAt',
      cache_siga: '&key',
    })
    // v4: Parte Diária do SIGA (obra ligada ao SIGA): rascunhos e fila de envio. As listas do SIGA dela ficam em
    // `cache_siga` (chaves `pd:…`). Só acrescenta tabelas; as que já existiam ficam como estão.
    this.version(4).stores({
      draft_parte_diaria_siga: '&id, obraId, lastUpdatedAt',
      out_parte_diaria_siga: '&id, syncStatus, obraId, mveId, dt, capturedAt',
    })
    // v5: memória persistente das listas do SIGA. Um pacote por obra e módulo (`pacote_siga`, em partes) e a
    // situação de cada um (`pacote_estado`); ver `core/offline/pacotes.ts`. O cache antigo (`cache_siga`), que
    // guardava por dia e por mês, sai: o que ele tinha é baixado de novo, inteiro, na primeira vez com rede. As
    // filas de envio e os rascunhos ficam como estão.
    this.version(5).stores({
      pacote_siga: '&[obraId+modulo+parte], [obraId+modulo]',
      pacote_estado: '&[obraId+modulo], obraId',
      cache_siga: null,
    })
    // v6: o eixo de cada local com traçado (pontos a cada 50 m e marcos de km), para o km pela posição do celular
    // sem internet (`campo_eixos`, migração 0078). Só acrescenta a tabela; filas e rascunhos ficam como estão.
    this.version(6).stores({
      cat_eixo: '&[obraId+trechoId], obraId',
    })
    // v7: demandas do cliente (migração 0082): a lista por obra (`cat_demandas`), as fotos de evidência dos itens
    // pendentes para abrir sem sinal (`cat_demanda_foto`) e a fila dos atendimentos (`out_demanda`); a fila de fotos
    // ganha o índice do item de demanda (a foto da correção). As filas e os rascunhos ficam como estão.
    this.version(7).stores({
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId',
      cat_demandas: '&obraId',
      cat_demanda_foto: '&id, obraId, itemId',
      out_demanda: '&id, syncStatus, obraId, itemId, capturedAt',
    })
    // v8: a programação semanal por obra (migração 0083): a semana atual e a próxima com o executado, para o
    // apontador ver a semana e lançar pelo item sem sinal. Só acrescenta a tabela; filas e rascunhos ficam como estão.
    this.version(8).stores({
      cat_programacao: '&obraId',
    })
    // v9: o estoque da obra na Visão estratégica (tanques e depósitos com a autonomia e o consumo do último período
    // pedido), para abrir sem sinal. Só leitura; só acrescenta a tabela.
    this.version(9).stores({
      cat_estoque: '&obraId',
    })
    // v10 e v11: o painel do serviço guardou as séries dos serviços (v10) e foi retirado em 08/12/2026. A v11 apaga a
    // tabela nos aparelhos que chegaram a abrir aquela versão; a numeração segue daqui (a próxima é a 12), senão quem
    // já está na 10 não receberia as tabelas novas.
    this.version(10).stores({
      cat_painel_series: '&obraId',
    })
    this.version(11).stores({
      cat_painel_series: null,
    })
    // v12 — a tarefa da programação (migração 0114 do web): o lançamento e a foto ganham o trecho programado
    // (`programacaoItemId`, com índice para a tela do trecho ler os seus) e a fila do "concluir" (`out_programacao`).
    // Só índices e tabela nova: as filas não são tocadas.
    this.version(12).stores({
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt], programacaoItemId',
      out_foto: '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId, programacaoItemId',
      out_programacao: '&id, syncStatus, obraId, itemId, capturedAt',
    })
    // v13 — a posição do aparelho (migração 0115 do web): a fila das posições esperando o envio, lida pela conta e
    // pela hora. Tabela nova: as outras filas não são tocadas.
    this.version(13).stores({
      out_posicao: '&id, [userId+em], em',
    })
    // v14 — a abertura de jornada das equipes (migração 0122 do web): o padrão e a situação do dia por obra
    // (`cat_jornada`), a fila das jornadas (`out_jornada`) e o índice da selfie na fila de fotos. Só acrescenta.
    this.version(14).stores({
      out_foto:
        '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId, programacaoItemId, jornadaId',
      cat_jornada: '&obraId',
      out_jornada: '&id, syncStatus, obraId, [equipeId+data]',
    })
    // v15 — a tarefa em andamento (migração 0128 do web): as tarefas abertas no servidor por obra (`cat_execucao`), a
    // tarefa iniciada neste aparelho, que é também a fila do envio (`out_execucao`), e o índice dela no lançamento e
    // na foto da produção sem tarefa. Só acrescenta.
    this.version(15).stores({
      out_producao: '&id, syncStatus, obraId, capturedAt, [obraId+dt], programacaoItemId, execucaoId',
      out_foto:
        '&id, syncStatus, obraId, capturedAt, producaoId, demandaItemId, programacaoItemId, jornadaId, execucaoId',
      cat_execucao: '&obraId',
      out_execucao: '&id, syncStatus, obraId, demandaItemId, programacaoItemId',
    })
  }
}

export const db = new CampoDatabase()

/** Apaga o banco inteiro — usado no logout (depois de `sessionStore.clear()`). */
export async function deleteDatabase(): Promise<void> {
  await db.delete()
  await db.open()
}
