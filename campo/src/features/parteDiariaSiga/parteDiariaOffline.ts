import { sigaCampoEndpoints } from '@/core/api/endpoints'
import { db } from '@/core/db/dexie'
import type { OutParteDiariaSiga } from '@/core/db/entities'
import { falhaPassageira } from '@/features/carreteiroSiga/recusa'
import {
  chaveContexto,
  chaveEquipes,
  chaveModo,
  chaveMves,
  chaveObras,
  chavePacoteResumo,
  chavePacoteServicos,
  chavePreCarga,
  gravarCache,
  lerCache,
  limparContextosAntigos,
} from './parteDiariaCache'
import { hojeSP, somarDias } from './parteDiariaRegras'
import type { ApoioOffline } from './parteDiariaSigaStore'
import type { MveParte, PacoteParteDiaria, ResumoDiaMve, ServicoParteDto } from './tipos'

/**
 * Pré-carga da Parte Diária para uso SEM SINAL.
 *
 * Os serviços de um par (equipamento, obra) e o horímetro inicial de um equipamento só entrariam no cache quando o
 * operador abrisse aquele par exato COM rede; no campo isso seria lista vazia. Aqui, ao abrir o módulo com rede, o
 * app baixa um pacote único (`parte_diaria_pacote`) e grava nas MESMAS chaves que as telas leem, mais os serviços
 * fatorados, com que monta a lista de qualquer par no aparelho:
 *
 *   serviços(equipamento, obra) = (subgrupo do equipamento ∩ obra) ∪ universais
 *
 * e depois o contexto de hoje dos equipamentos em uso (bloqueios, contrato, linhas do mês). Cada contexto abre uma
 * conexão com o SIGA no servidor, então a pré-carga é contida: poucas consultas ao mesmo tempo, com teto, e o que
 * tem menos de uma hora é reaproveitado. O servidor confere tudo de novo no envio.
 */
const MAX_CONTEXTOS = 40
const PARALELO = 2
const CONTEXTO_VALE_MS = 60 * 60_000
/** o resumo do dia (horímetro inicial) muda conforme a obra lança: a pré-carga é refeita depois deste intervalo */
const INTERVALO_MS = 30 * 60_000
/** pré-carga que não terminou (a rede caiu no meio) é tentada de novo depois deste intervalo */
const NOVA_TENTATIVA_MS = 5 * 60_000

export interface PreCargaParteDiaria {
  dt: string
  status: 'ok' | 'parcial'
  /** equipamentos e obras do SIGA guardados */
  mves: number
  obras: number
  /** equipamentos em uso com o contexto de hoje guardado */
  contextos: number
  at: number
}

export type ResultadoPreCarga =
  | { situacao: 'feita'; resumo: PreCargaParteDiaria }
  /** a última ainda vale: nada foi consultado */
  | { situacao: 'em_dia'; resumo: PreCargaParteDiaria }
  /** o servidor recusou (usuário sem vínculo com o SIGA, sem permissão…): não é falta de rede */
  | { situacao: 'recusada'; mensagem: string }
  | { situacao: 'sem_rede' }
  /** o módulo está desligado na obra: não há o que guardar */
  | { situacao: 'desligada' }

interface ResumoDiaCache {
  /** dia a que o resumo se refere (o "hoje" do servidor quando o pacote foi montado) */
  dt: string
  porMve: Record<string, ResumoDiaMve>
  /** o mesmo resumo para o dia anterior (o app lança ontem e hoje) */
  ontem: { dt: string; porMve: Record<string, ResumoDiaMve> } | null
}

interface PacoteServicos {
  servicos: ServicoParteDto[]
  universais: number[]
  servicosPorSubgrupo: Record<string, number[]>
  servicosPorObra: Record<string, number[]>
  subgrupoPorMve: Record<string, number | null>
}

// ---------------------------------------------------------------------------
//  O que o aparelho sabe do dia de um equipamento sem falar com o servidor
// ---------------------------------------------------------------------------

/** Resumo do pacote e lançamentos do equipamento ainda na fila deste aparelho. null quando não há nenhum dos dois. */
export async function carregarApoioOffline(
  obraId: string,
  mveId: number,
  dt: string,
): Promise<ApoioOffline | null> {
  const cache = (await lerCache<ResumoDiaCache>(chavePacoteResumo(obraId)))?.value ?? null
  // Resumo do dia pedido; faltando, o mais novo ANTERIOR a ele (o último término conhecido ainda vale como início).
  // Resumo de dia POSTERIOR não serve: pode incluir linhas lançadas depois do dia que se quer lançar.
  const resumo =
    [cache ? { dt: cache.dt, porMve: cache.porMve } : null, cache?.ontem ?? null]
      .filter((c): c is { dt: string; porMve: Record<string, ResumoDiaMve> } => !!c && c.dt <= dt)
      .sort((a, b) => b.dt.localeCompare(a.dt))[0] ?? null
  const r = resumo?.porMve[String(mveId)] ?? null
  let pendentesHoje = 0
  let ultimoTerminoPendente: number | null = null
  try {
    const fila = await db.out_parte_diaria_siga.where('mveId').equals(mveId).toArray()
    for (const item of fila) {
      // pendente de dia ANTERIOR também empurra o início (lançou ontem sem rede e agora lança hoje)
      if (item.obraId !== obraId || !item.mve || item.dt > dt) continue
      if (item.syncStatus === 'SYNCED' || item.syncStatus === 'REJEITADA') continue
      if (item.dt === dt) pendentesHoje += item.mve.linhas.length
      for (const l of item.mve.linhas) {
        if (ultimoTerminoPendente == null || l.medicaoTermino > ultimoTerminoPendente) {
          ultimoTerminoPendente = l.medicaoTermino
        }
      }
    }
  } catch {
    /* fila indisponível: segue só com o resumo */
  }
  if (!r && pendentesHoje === 0 && ultimoTerminoPendente == null) return null
  return {
    horimetroSugerido: r?.horimetroSugerido ?? null,
    formularioMedicao: r?.formularioMedicao ?? null,
    // resumo de ontem: o último término continua valendo como início de hoje, mas as linhas dele eram de ontem
    linhasHoje: r && resumo?.dt === dt ? r.linhasHoje : 0,
    referencia: r ? (resumo?.dt ?? null) : null,
    pendentesHoje,
    ultimoTerminoPendente,
  }
}

/**
 * O servidor gravou o lançamento no SIGA: o que o aparelho guardava do equipamento naquele dia ficou velho. O
 * contexto guardado sai (ainda dizia "dia novo" e o horímetro de antes) e o resumo passa a ter o que acabou de
 * entrar, para o próximo lançamento sem sinal ser fração e partir do término certo. Com rede, a tela busca o contexto
 * de novo. Não serve para lançamento só simulado: ele não muda nada no SIGA.
 */
export async function registrarGravacao(item: OutParteDiariaSiga): Promise<void> {
  try {
    await db.cache_siga.delete(chaveContexto(item.obraId, item.mveId, item.dt))
    const linhas = item.mve?.linhas ?? []
    const guardado = await lerCache<ResumoDiaCache>(chavePacoteResumo(item.obraId))
    if (linhas.length === 0 || !guardado?.value) return
    const cache = guardado.value
    const ultimo = Math.max(...linhas.map((l) => l.medicaoTermino))
    const chave = String(item.mveId)
    // no dia do lançamento entram as linhas; nos dias seguintes que o resumo tem, só o término (vira o início deles)
    const comOQueEntrou = (dia: { dt: string; porMve: Record<string, ResumoDiaMve> }) => {
      const r = dia.porMve[chave]
      if (!r || dia.dt < item.dt) return dia
      return {
        ...dia,
        porMve: {
          ...dia.porMve,
          [chave]: {
            ...r,
            horimetroSugerido:
              r.formularioMedicao === 'P' ? null : Math.max(r.horimetroSugerido ?? 0, ultimo),
            linhasHoje: r.linhasHoje + (dia.dt === item.dt ? linhas.length : 0),
          },
        },
      }
    }
    const novo: ResumoDiaCache = {
      ...comOQueEntrou({ dt: cache.dt, porMve: cache.porMve }),
      ontem: cache.ontem ? comOQueEntrou(cache.ontem) : null,
    }
    await db.cache_siga.put({
      key: chavePacoteResumo(item.obraId),
      value: novo,
      fetchedAt: guardado.fetchedAt,
    })
  } catch (e) {
    console.warn('[parteDiariaOffline] falha ao atualizar o que estava guardado:', e)
  }
}

/**
 * Serviços de (equipamento, obra do SIGA) montados do pacote. null = não há pacote ou o equipamento não fazia parte
 * dele (não dá para afirmar nada sobre a lista).
 */
export async function servicosDoPacote(
  obraId: string,
  mveId: number,
  obraSigaId: number,
): Promise<ServicoParteDto[] | null> {
  const p = (await lerCache<PacoteServicos>(chavePacoteServicos(obraId)))?.value
  if (!p || !(String(mveId) in p.subgrupoPorMve)) return null
  const subgrupo = p.subgrupoPorMve[String(mveId)]
  const doSubgrupo = new Set(
    subgrupo != null ? (p.servicosPorSubgrupo[String(subgrupo)] ?? []) : [],
  )
  const ids = new Set<number>(p.universais)
  for (const id of p.servicosPorObra[String(obraSigaId)] ?? []) if (doSubgrupo.has(id)) ids.add(id)
  return p.servicos.filter((s) => ids.has(s.id)).sort((a, b) => a.nome.localeCompare(b.nome))
}

// ---------------------------------------------------------------------------
//  Pré-carga
// ---------------------------------------------------------------------------

/** Grava o pacote nas chaves que as telas leem. */
async function guardarPacote(obraId: string, pacote: PacoteParteDiaria): Promise<void> {
  const agora = Date.now()
  const servicos: PacoteServicos = {
    servicos: pacote.servicos,
    universais: pacote.universais,
    servicosPorSubgrupo: pacote.servicosPorSubgrupo,
    servicosPorObra: pacote.servicosPorObra,
    subgrupoPorMve: pacote.subgrupoPorMve,
  }
  const resumo: ResumoDiaCache | null = pacote.resumoDia
    ? { dt: pacote.dt, porMve: pacote.resumoDia, ontem: pacote.resumoOntem }
    : null
  await db.cache_siga.bulkPut([
    { key: chaveModo(obraId), value: pacote.modo, fetchedAt: agora },
    { key: chaveMves(obraId, pacote.dt), value: pacote.mves, fetchedAt: agora },
    { key: chaveObras(obraId), value: pacote.obras, fetchedAt: agora },
    { key: chavePacoteServicos(obraId), value: servicos, fetchedAt: agora },
    ...(resumo ? [{ key: chavePacoteResumo(obraId), value: resumo, fetchedAt: agora }] : []),
    // equipes são do projeto da obra do SIGA; obra sem projeto conhecido fica sem lista (não uma lista vazia)
    ...pacote.obras
      .filter((o) => o.projetoId != null)
      .map((o) => ({
        key: chaveEquipes(obraId, o.id),
        value: pacote.equipesPorProjeto[String(o.projetoId)] ?? [],
        fetchedAt: agora,
      })),
  ])
}

/**
 * Guarda o contexto de HOJE dos equipamentos que a obra está usando (com lançamento no mês e medição ainda não
 * gerada, mais os que têm rascunho): é o que dá os bloqueios e o contrato sem rede. Os de mais lançamentos primeiro.
 */
async function aquecerContextos(
  obraId: string,
  mves: MveParte[],
  hoje: string,
): Promise<{ guardados: number; semRede: boolean }> {
  await limparContextosAntigos(obraId, [hoje, somarDias(hoje, -1)])
  const comRascunho = new Set<number>()
  try {
    for (const d of await db.draft_parte_diaria_siga.where('obraId').equals(obraId).toArray()) {
      if (d.mveId != null) comRascunho.add(d.mveId)
    }
  } catch {
    /* sem rascunhos */
  }
  const fila = mves
    .filter((m) => !m.medicaoGerada && (m.qtdMovimentacao > 0 || comRascunho.has(m.id)))
    .sort(
      (a, b) =>
        Number(comRascunho.has(b.id)) - Number(comRascunho.has(a.id)) ||
        b.qtdMovimentacao - a.qtdMovimentacao,
    )
    .slice(0, MAX_CONTEXTOS)

  let guardados = 0
  let semRede = false
  async function trabalhador() {
    for (;;) {
      const m = fila.shift()
      if (!m || semRede) return
      const key = chaveContexto(obraId, m.id, hoje)
      const atual = await lerCache<unknown>(key)
      if (atual && Date.now() - atual.fetchedAt < CONTEXTO_VALE_MS) {
        guardados += 1
        continue
      }
      try {
        await gravarCache(key, await sigaCampoEndpoints.parteDiariaContexto(obraId, m.id, hoje))
        guardados += 1
      } catch (err) {
        // sem rede, para tudo; recusa do SIGA para UM equipamento: segue para o próximo
        if (falhaPassageira(err)) semRede = true
      }
    }
  }
  await Promise.all(Array.from({ length: PARALELO }, trabalhador))
  return { guardados, semRede }
}

/**
 * A última pré-carga ainda vale? A de hoje que terminou vale por meia hora (o resumo do dia muda conforme a obra
 * lança); a que parou no meio é tentada de novo depois de alguns minutos.
 */
export function preCargaVale(anterior: PreCargaParteDiaria | null, agora = Date.now()): boolean {
  if (anterior?.dt !== hojeSP(new Date(agora))) return false
  return agora - anterior.at < (anterior.status === 'ok' ? INTERVALO_MS : NOVA_TENTATIVA_MS)
}

const emCurso = new Map<string, Promise<ResultadoPreCarga>>()

/**
 * Guarda no aparelho o que a Parte Diária da obra precisa para trabalhar sem sinal hoje. Uma de cada vez por obra;
 * `forcar` ignora o intervalo (a última ainda vale por meia hora).
 */
export function aquecerParteDiariaSiga(
  obraId: string,
  opts: { forcar?: boolean } = {},
): Promise<ResultadoPreCarga> {
  const rodando = emCurso.get(obraId)
  if (rodando) return rodando
  const p = aquecer(obraId, opts.forcar === true).finally(() => emCurso.delete(obraId))
  emCurso.set(obraId, p)
  return p
}

async function aquecer(obraId: string, forcar: boolean): Promise<ResultadoPreCarga> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { situacao: 'sem_rede' }
  }
  const hoje = hojeSP()
  const anterior = (await lerCache<PreCargaParteDiaria>(chavePreCarga(obraId)))?.value ?? null
  if (!forcar && anterior && preCargaVale(anterior)) return { situacao: 'em_dia', resumo: anterior }

  let pacote: PacoteParteDiaria
  try {
    pacote = await sigaCampoEndpoints.parteDiariaPacote(obraId, hoje)
  } catch (err) {
    if (falhaPassageira(err)) return { situacao: 'sem_rede' }
    return { situacao: 'recusada', mensagem: err instanceof Error ? err.message : String(err) }
  }
  if (pacote.modo === 'desligada') {
    // módulo desligado não lança: guarda só o modo, para as telas dizerem por quê
    await gravarCache(chaveModo(obraId), pacote.modo)
    return { situacao: 'desligada' }
  }
  try {
    await guardarPacote(obraId, pacote)
  } catch (e) {
    console.warn('[parteDiariaOffline] falha ao guardar o pacote:', e)
    return { situacao: 'sem_rede' }
  }
  const ctx = await aquecerContextos(obraId, pacote.mves, hoje)
  const resumo: PreCargaParteDiaria = {
    dt: hoje,
    status: ctx.semRede ? 'parcial' : 'ok',
    mves: pacote.mves.length,
    obras: pacote.obras.length,
    contextos: ctx.guardados,
    at: Date.now(),
  }
  await gravarCache(chavePreCarga(obraId), resumo)
  return { situacao: 'feita', resumo }
}
