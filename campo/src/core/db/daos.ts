import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './dexie'
import type {
  CatCatalogo,
  CatDemandas,
  CatEixo,
  CatObra,
  CatEstoque,
  CatPainel,
  CatProgramacao,
  DraftCarreteiroSiga,
  DraftFicha,
  DraftParteDiariaSiga,
  OutCarreteiroSiga,
  OutDemanda,
  OutFicha,
  OutFoto,
  OutParteDiariaSiga,
  OutProducao,
  SyncStatus,
} from './entities'
import type { ServicoDto } from '@/types/dtos'

export { servicosLancaveis } from '@/lib/frentes'

/** Consultas reativas ao banco local (Dexie + useLiveQuery): as telas re-renderizam quando os dados mudam. */

export function useObras(): CatObra[] | undefined {
  return useLiveQuery(() => db.cat_obra.orderBy('codigo').toArray(), [])
}

export function useObra(id: string | null | undefined): CatObra | undefined {
  return useLiveQuery(async () => (id ? db.cat_obra.get(id) : undefined), [id])
}

/** Snapshot do catálogo da obra (`null` = ainda não baixado). */
export function useCatalogo(obraId: string | null | undefined): CatCatalogo | null | undefined {
  return useLiveQuery(
    async () => (obraId ? ((await db.cat_catalogo.get(obraId)) ?? null) : null),
    [obraId],
  )
}

/** Último retrato da visão estratégica da obra (`null` = ainda não baixado). */
export function usePainel(obraId: string | null | undefined): CatPainel | null | undefined {
  return useLiveQuery(
    async () => (obraId ? ((await db.cat_painel.get(obraId)) ?? null) : null),
    [obraId],
  )
}

/** O estoque guardado da obra (Visão estratégica › Estoque). */
export function useEstoque(obraId: string | null | undefined): CatEstoque | null | undefined {
  return useLiveQuery(
    async () => (obraId ? ((await db.cat_estoque.get(obraId)) ?? null) : null),
    [obraId],
  )
}

/** Os eixos guardados da obra (o km pela posição do celular). */
export function useEixos(obraId: string | null | undefined): CatEixo[] | undefined {
  return useLiveQuery(
    async () => (obraId ? db.cat_eixo.where('obraId').equals(obraId).toArray() : []),
    [obraId],
  )
}

/** Os eixos guardados de todas as obras (só o que a tela inicial precisa: de quando é cada um). */
export function useEixosGuardados():
  | Pick<CatEixo, 'obraId' | 'trechoId' | 'versao' | 'fetchedAt'>[]
  | undefined {
  return useLiveQuery(async () => {
    const out: Pick<CatEixo, 'obraId' | 'trechoId' | 'versao' | 'fetchedAt'>[] = []
    // sem carregar os pontos de cada eixo na tela inicial
    await db.cat_eixo.each((e) =>
      out.push({ obraId: e.obraId, trechoId: e.trechoId, versao: e.versao, fetchedAt: e.fetchedAt }),
    )
    return out
  }, [])
}

// ─── demandas do cliente ──────────────────────────────────────────────────────

/** A lista de demandas da obra guardada no aparelho (`null` = ainda não baixada). */
export function useListaDemandas(obraId: string | null | undefined): CatDemandas | null | undefined {
  return useLiveQuery(
    async () => (obraId ? ((await db.cat_demandas.get(obraId)) ?? null) : null),
    [obraId],
  )
}

/** As listas de demandas de todas as obras (sem os itens: só o que a prontidão e "Dados no aparelho" contam). */
export function useListasDemandasGuardadas():
  | (Pick<CatDemandas, 'obraId' | 'fetchedAt' | 'semSuporte'> & {
      tipos: number
      itens: number
      pendentes: number
      evidencias: number
    })[]
  | undefined {
  return useLiveQuery(async () => {
    const listas = await db.cat_demandas.toArray()
    return listas.map((l) => {
      const pend = l.itens.filter((i) => i.situacao === 'aberto' || i.situacao === 'em_atendimento')
      return {
        obraId: l.obraId,
        fetchedAt: l.fetchedAt,
        semSuporte: l.semSuporte,
        tipos: l.tipos.length,
        itens: l.itens.length,
        pendentes: pend.length,
        evidencias: pend.reduce((s, i) => s + (i.evidencias?.length ?? 0), 0),
      }
    })
  }, [])
}

/** Fotos de evidência guardadas (sem os arquivos): por obra, quantas e quanto espaço. */
export function useEvidenciasGuardadas():
  | { obraId: string; itemId: string; id: string; bytes: number }[]
  | undefined {
  return useLiveQuery(async () => {
    const out: { obraId: string; itemId: string; id: string; bytes: number }[] = []
    await db.cat_demanda_foto.each((f) =>
      out.push({ obraId: f.obraId, itemId: f.itemId, id: f.id, bytes: f.bytes }),
    )
    return out
  }, [])
}

/** Os atendimentos de demanda da obra gravados no aparelho (todos: pendentes, enviados e recusados). */
export function useAtendimentosDaObra(obraId: string | null | undefined): OutDemanda[] | undefined {
  return useLiveQuery(
    async () => (obraId ? db.out_demanda.where('obraId').equals(obraId).sortBy('capturedAt') : []),
    [obraId],
  )
}

/** As fotos da correção da obra no aparelho (sem o arquivo). */
export function useFotosDaCorrecao(
  obraId: string | null | undefined,
): Pick<OutFoto, 'id' | 'syncStatus' | 'demandaItemId' | 'capturedAt' | 'failureReason'>[] | undefined {
  return useLiveQuery(async () => {
    if (!obraId) return []
    const out: Pick<OutFoto, 'id' | 'syncStatus' | 'demandaItemId' | 'capturedAt' | 'failureReason'>[] = []
    // pelo índice do item: só as fotos da correção estão nele (as da produção, com o arquivo, nem são lidas)
    await db.out_foto
      .orderBy('demandaItemId')
      .filter((f) => f.obraId === obraId)
      .each((f) =>
        out.push({
          id: f.id,
          syncStatus: f.syncStatus,
          demandaItemId: f.demandaItemId,
          capturedAt: f.capturedAt,
          failureReason: f.failureReason ?? null,
        }),
      )
    return out
  }, [obraId])
}

// ─── programação semanal ──────────────────────────────────────────────────────

/** A programação semanal da obra guardada no aparelho (`null` = ainda não baixada). */
export function useProgramacao(obraId: string | null | undefined): CatProgramacao | null | undefined {
  return useLiveQuery(
    async () => (obraId ? ((await db.cat_programacao.get(obraId)) ?? null) : null),
    [obraId],
  )
}

/** As programações de todas as obras (sem os itens: só o que "Dados no aparelho" conta). */
export function useProgramacoesGuardadas():
  | (Pick<CatProgramacao, 'obraId' | 'fetchedAt' | 'semSuporte'> & {
      itens: number
      semanas: { inicio: string; itens: number }[]
    })[]
  | undefined {
  return useLiveQuery(async () => {
    const todas = await db.cat_programacao.toArray()
    return todas.map((p) => ({
      obraId: p.obraId,
      fetchedAt: p.fetchedAt,
      semSuporte: p.semSuporte,
      itens: p.semanas.reduce((s, x) => s + x.itens.length, 0),
      semanas: p.semanas.map((x) => ({ inicio: x.inicio, itens: x.itens.length })),
    }))
  }, [])
}

/**
 * Os lançamentos de produção deste aparelho entre `de` e `ate` (AAAA-MM-DD), na obra: o que a programação mostra como
 * "aguardando envio" e de onde o "Lançar aqui" tira até onde a execução já foi.
 */
export function useLancamentosDoPeriodo(
  obraId: string | null | undefined,
  de: string | null | undefined,
  ate: string | null | undefined,
): OutProducao[] | undefined {
  return useLiveQuery(
    async () =>
      obraId && de && ate
        ? (
            await db.out_producao
              .where('[obraId+dt]')
              .between([obraId, de], [obraId, ate], true, true)
              .toArray()
          ).filter((r) => !r.excluir)
        : [],
    [obraId, de, ate],
  )
}

export function servicosPorModo(
  c: CatCatalogo | null | undefined,
  modo: ServicoDto['modo_lancamento'],
): ServicoDto[] {
  return (c?.servicos ?? []).filter((s) => s.modo_lancamento === modo)
}

// ─── produção ─────────────────────────────────────────────────────────────────
export interface SessaoProducao {
  key: string
  obraId: string
  obraCodigo: string
  dt: string
  /** frente e equipamento (obra com frentes); null na obra comum */
  frenteId: string | null
  frenteNome: string | null
  equipamentoId: string | null
  equipamentoApelido: string | null
  encarregadoId: string | null
  encarregadoNome: string | null
  equipeId: string | null
  equipeNome: string | null
  itens: OutProducao[]
  total: number
  pendentes: number
  recusados: number
  ultimoCapturedAt: string
  statusDominante: SyncStatus
}

/** Sessões (dia + frente + equipamento + encarregado + equipe) com algo ainda não enviado ou recusado. */
export function useSessoesDaObra(obraId: string | null | undefined): SessaoProducao[] | undefined {
  return useLiveQuery(async (): Promise<SessaoProducao[]> => {
    if (!obraId) return []
    const rows = (await db.out_producao.where('obraId').equals(obraId).toArray()).filter(
      (r) => !r.excluir,
    )
    const map = new Map<string, SessaoProducao>()
    for (const r of rows) {
      const k = `${r.dt}|${r.frenteId ?? ''}|${r.equipamentoId ?? ''}|${r.encarregadoId ?? ''}|${r.equipeId ?? ''}`
      const s = map.get(k)
      if (s) s.itens.push(r)
      else
        map.set(k, {
          key: k,
          obraId: r.obraId,
          obraCodigo: r.obraCodigo,
          dt: r.dt,
          frenteId: r.frenteId ?? null,
          frenteNome: r.frenteNome ?? null,
          equipamentoId: r.equipamentoId ?? null,
          equipamentoApelido: r.equipamentoApelido ?? null,
          encarregadoId: r.encarregadoId,
          encarregadoNome: r.encarregadoNome,
          equipeId: r.equipeId,
          equipeNome: r.equipeNome,
          itens: [r],
          total: 0,
          pendentes: 0,
          recusados: 0,
          ultimoCapturedAt: r.capturedAt,
          statusDominante: r.syncStatus,
        })
    }
    const out: SessaoProducao[] = []
    const limite = new Date(Date.now() - 7 * 86_400_000).toLocaleDateString('sv-SE')
    for (const s of map.values()) {
      s.total = s.itens.length
      s.pendentes = s.itens.filter((i) => i.syncStatus !== 'SYNCED').length
      s.recusados = s.itens.filter((i) => i.syncStatus === 'REJEITADA').length
      s.ultimoCapturedAt = s.itens.reduce(
        (a, i) => (i.capturedAt > a ? i.capturedAt : a),
        s.itens[0]!.capturedAt,
      )
      s.statusDominante = s.itens.some((i) => i.syncStatus === 'REJEITADA')
        ? 'REJEITADA'
        : s.itens.some((i) => i.syncStatus === 'FAILED')
          ? 'FAILED'
          : s.itens.some((i) => i.syncStatus === 'SYNCING')
            ? 'SYNCING'
            : s.itens.some((i) => i.syncStatus === 'PENDING')
              ? 'PENDING'
              : 'SYNCED'
      // pendentes sempre; enviadas dos últimos 7 dias também (o apontador reabre para corrigir um lançamento)
      if (s.pendentes > 0 || s.dt >= limite) out.push(s)
    }
    return out.sort((a, b) =>
      a.dt !== b.dt
        ? b.dt.localeCompare(a.dt)
        : `${a.frenteNome ?? ''}|${a.equipamentoApelido ?? ''}|${a.encarregadoNome ?? ''}`.localeCompare(
            `${b.frenteNome ?? ''}|${b.equipamentoApelido ?? ''}|${b.encarregadoNome ?? ''}`,
            'pt-BR',
            { numeric: true },
          ),
    )
  }, [obraId])
}

/** Lançamentos do dia já feitos neste aparelho (para avisar duplicidade). */
export function useProducaoDoDia(
  obraId: string | null | undefined,
  dt: string,
): OutProducao[] | undefined {
  return useLiveQuery(
    async () => (obraId ? db.out_producao.where('[obraId+dt]').equals([obraId, dt]).toArray() : []),
    [obraId, dt],
  )
}

// ─── viagens ──────────────────────────────────────────────────────────────────
export function useFichasDaObra(
  obraId: string | null | undefined,
): { drafts: DraftFicha[]; enviadas: OutFicha[] } | undefined {
  return useLiveQuery(async () => {
    if (!obraId) return { drafts: [], enviadas: [] }
    const [drafts, enviadas] = await Promise.all([
      db.draft_ficha.where('obraId').equals(obraId).reverse().sortBy('lastUpdatedAt'),
      db.out_ficha.where('obraId').equals(obraId).reverse().sortBy('capturedAt'),
    ])
    return { drafts, enviadas: enviadas.filter((f) => !f.excluir).slice(0, 50) }
  }, [obraId])
}

// ─── carreteiro do SIGA ───────────────────────────────────────────────────────
export interface FichasCarreteiroSiga {
  /** fichas em andamento, a mexida por último primeiro */
  drafts: DraftCarreteiroSiga[]
  /** fichas que o servidor recusou, a mais recente primeiro */
  recusadas: OutCarreteiroSiga[]
  /** fichas gravadas que ainda não foram enviadas */
  aguardando: OutCarreteiroSiga[]
  /**
   * fichas já enviadas e aceitas (as que o aparelho ainda guarda): é delas que a lista tira as de frota própria que
   * o servidor está guardando à espera da parte diária
   */
  enviadas: OutCarreteiroSiga[]
}

/** Fichas do Carreteiro do SIGA da obra: rascunhos, recusadas, as que esperam o envio e as enviadas. */
export function useFichasCarreteiroSiga(
  obraId: string | null | undefined,
): FichasCarreteiroSiga | undefined {
  return useLiveQuery(async (): Promise<FichasCarreteiroSiga> => {
    if (!obraId) return { drafts: [], recusadas: [], aguardando: [], enviadas: [] }
    const [drafts, fila] = await Promise.all([
      db.draft_carreteiro_siga.where('obraId').equals(obraId).reverse().sortBy('lastUpdatedAt'),
      db.out_carreteiro_siga.where('obraId').equals(obraId).reverse().sortBy('capturedAt'),
    ])
    return {
      drafts,
      recusadas: fila.filter((f) => f.syncStatus === 'REJEITADA'),
      aguardando: fila.filter((f) => f.syncStatus !== 'SYNCED' && f.syncStatus !== 'REJEITADA'),
      enviadas: fila.filter((f) => f.syncStatus === 'SYNCED'),
    }
  }, [obraId])
}

// ─── parte diária do SIGA ─────────────────────────────────────────────────────
export interface PartesDiariasSiga {
  /** lançamentos em andamento, o mexido por último primeiro */
  drafts: DraftParteDiariaSiga[]
  /** lançamentos que o servidor recusou, o mais recente primeiro */
  recusadas: OutParteDiariaSiga[]
  /** lançamentos gravados que ainda não foram enviados */
  aguardando: OutParteDiariaSiga[]
}

/** Partes diárias do SIGA da obra: rascunhos, recusadas e as que esperam o envio. */
export function usePartesDiariasSiga(
  obraId: string | null | undefined,
): PartesDiariasSiga | undefined {
  return useLiveQuery(async (): Promise<PartesDiariasSiga> => {
    if (!obraId) return { drafts: [], recusadas: [], aguardando: [] }
    const [drafts, fila] = await Promise.all([
      db.draft_parte_diaria_siga.where('obraId').equals(obraId).reverse().sortBy('lastUpdatedAt'),
      db.out_parte_diaria_siga.where('obraId').equals(obraId).reverse().sortBy('capturedAt'),
    ])
    return {
      drafts,
      recusadas: fila.filter((f) => f.syncStatus === 'REJEITADA'),
      aguardando: fila.filter((f) => f.syncStatus !== 'SYNCED' && f.syncStatus !== 'REJEITADA'),
    }
  }, [obraId])
}

// ─── fotos ────────────────────────────────────────────────────────────────────
export interface FotosFeed {
  /** fotos ainda não enviadas (o foco do app é o que falta enviar) */
  pending: OutFoto[]
  syncedCount: number
}

export function useFotosDaObra(obraId: string | null | undefined): FotosFeed | undefined {
  return useLiveQuery(async (): Promise<FotosFeed> => {
    if (!obraId) return { pending: [], syncedCount: 0 }
    const all = await db.out_foto.where('obraId').equals(obraId).toArray()
    const pending = all.filter((f) => f.syncStatus !== 'SYNCED')
    pending.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
    return { pending, syncedCount: all.length - pending.length }
  }, [obraId])
}

// ─── filas ────────────────────────────────────────────────────────────────────
export interface OutboxCounts {
  producao: number
  fichas: number
  fotos: number
  /** fichas do Carreteiro do SIGA */
  carreteiroSiga: number
  /** partes diárias do SIGA */
  parteDiariaSiga: number
  /** atendimentos de demanda */
  demandas: number
  /** trechos programados concluídos */
  trechos: number
  recusados: number
  /** recusados por módulo, para a tela inicial dizer onde corrigir */
  recusadosProducao: number
  recusadosFichas: number
  recusadosCarreteiroSiga: number
  recusadosParteDiariaSiga: number
  recusadosDemandas: number
  recusadosTrechos: number
  jornadas: number
  recusadosJornadas: number
  total: number
}

/** Pendências de envio (o que ainda não chegou ao servidor). Recusados contam à parte: esperam correção. */
export function useOutboxCounts(): OutboxCounts | undefined {
  return useLiveQuery(async () => {
    const fila = ['PENDING', 'SYNCING', 'FAILED']
    const [p, f, fo, c, pd, d, t, rp, rf, rc, rpd, rd, rt, j, rj] = await Promise.all([
      db.out_producao.where('syncStatus').anyOf(fila).count(),
      db.out_ficha.where('syncStatus').anyOf(fila).count(),
      db.out_foto.where('syncStatus').anyOf(fila).count(),
      db.out_carreteiro_siga.where('syncStatus').anyOf(fila).count(),
      db.out_parte_diaria_siga.where('syncStatus').anyOf(fila).count(),
      db.out_demanda.where('syncStatus').anyOf(fila).count(),
      db.out_programacao.where('syncStatus').anyOf(fila).count(),
      db.out_producao.where('syncStatus').equals('REJEITADA').count(),
      db.out_ficha.where('syncStatus').equals('REJEITADA').count(),
      db.out_carreteiro_siga.where('syncStatus').equals('REJEITADA').count(),
      db.out_parte_diaria_siga.where('syncStatus').equals('REJEITADA').count(),
      db.out_demanda.where('syncStatus').equals('REJEITADA').count(),
      db.out_programacao.where('syncStatus').equals('REJEITADA').count(),
      db.out_jornada.where('syncStatus').anyOf(fila).count(),
      db.out_jornada.where('syncStatus').equals('REJEITADA').count(),
    ])
    return {
      producao: p,
      fichas: f,
      fotos: fo,
      carreteiroSiga: c,
      parteDiariaSiga: pd,
      demandas: d,
      trechos: t,
      recusados: rp + rf + rc + rpd + rd + rt + rj,
      recusadosProducao: rp,
      recusadosFichas: rf,
      recusadosCarreteiroSiga: rc,
      recusadosParteDiariaSiga: rpd,
      recusadosDemandas: rd,
      recusadosTrechos: rt,
      jornadas: j,
      recusadosJornadas: rj,
      total: p + f + fo + c + pd + d + t + j,
    }
  }, [])
}

export async function contarNaoEnviados(): Promise<number> {
  const [p, f, fo, c, pd, d, j, x] = await Promise.all([
    db.out_producao.where('syncStatus').notEqual('SYNCED').count(),
    db.out_ficha.where('syncStatus').notEqual('SYNCED').count(),
    db.out_foto.where('syncStatus').notEqual('SYNCED').count(),
    db.out_carreteiro_siga.where('syncStatus').notEqual('SYNCED').count(),
    db.out_parte_diaria_siga.where('syncStatus').notEqual('SYNCED').count(),
    db.out_demanda.where('syncStatus').notEqual('SYNCED').count(),
    db.out_jornada.where('syncStatus').notEqual('SYNCED').count(),
    db.out_execucao.where('syncStatus').notEqual('SYNCED').count(),
  ])
  return p + f + fo + c + pd + d + j + x
}
