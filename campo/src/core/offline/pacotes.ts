import { db } from '@/core/db/dexie'
import type {
  CatCatalogo,
  ModuloPacote,
  PacoteEstado,
  PacoteSigaParte,
} from '@/core/db/entities'

/**
 * MEMÓRIA PERSISTENTE DAS LISTAS DO SIGA (o cache do app para lançar sem internet).
 *
 * O que é guardado: um PACOTE por obra e por módulo do SIGA (Carreteiro e Parte Diária), com tudo que as telas do
 * módulo leem do SIGA para montar um lançamento: obras, chefe, caminhões e serviços com a vigência do contrato,
 * locais de carga, destinos e equipamentos de carga (Carreteiro); equipamentos, obras, serviços, equipes e, por
 * equipamento, contratos, transferências e as últimas linhas (Parte Diária). O catálogo geral da obra (Produção,
 * Viagens, Fotos) continua em `cat_obra` e `cat_catalogo` (`core/sync/catalogSync.ts`).
 *
 * Onde: no IndexedDB do aparelho (Dexie), nas tabelas `pacote_siga` (o conteúdo, em partes) e `pacote_estado` (de
 * quando é, a que data se refere, o tamanho e como foi a última tentativa de baixar). Nada fica só em memória.
 *
 * Por quanto tempo: SEM PRAZO e SEM DATA NA CHAVE. O pacote fica até ser trocado por um download mais novo que deu
 * certo (a troca é uma transação: ou entra o novo inteiro, ou fica o antigo), até o usuário sair (o logout apaga o
 * banco) ou até a obra deixar de ser dele ou o módulo ser desligado nela. Virar o dia ou o mês não apaga nada: as
 * telas usam o que está guardado para a data do lançamento e dizem de quando são as listas.
 *
 * Quem baixa e quando: `pacotesSync.ts`, sozinho, sem depender de tela aberta.
 * Quem lê: os hooks de cada módulo (`features/carreteiroSiga`, `features/parteDiariaSiga`), sempre do aparelho. O
 * servidor confere tudo de novo no envio.
 *
 * Documentação: `web/docs/INTEGRACOES.md`, "App sem internet: a memória persistente". Provas contra a cópia local do
 * SIGA: `web/scripts/siga-local/pacotes-teste.mjs` (o que o aparelho monta com o pacote é igual ao que o servidor
 * responde) e `campo-sem-rede.mjs` (o app sem rede de ponta a ponta, no build com o service worker).
 */

export type { ModuloPacote, PacoteEstado }

export const MODULOS_DE_PACOTE: readonly ModuloPacote[] = ['carreteiro', 'parte_diaria']

export const NOME_DO_MODULO: Record<ModuloPacote, string> = {
  carreteiro: 'Carreteiro',
  parte_diaria: 'Parte Diária',
}

/** O módulo do SIGA está ligado (ou em simulação) na obra, pelo catálogo dela? Só esses têm pacote. */
export function moduloLigado(
  catalogo: Pick<CatCatalogo, 'obra'> | null | undefined,
  modulo: ModuloPacote,
): boolean {
  const obra = catalogo?.obra
  if (!obra?.producao_externa) return false
  const modo = modulo === 'carreteiro' ? obra.carreteiro_externo : obra.parte_diaria_externa
  return modo === 'simulacao' || modo === 'ligada'
}

/** Uma parte do pacote. undefined = não há (pacote ainda não baixado, ou a parte não existe nele). */
export async function lerParte<T>(
  obraId: string,
  modulo: ModuloPacote,
  parte: string,
): Promise<T | undefined> {
  try {
    const row = await db.pacote_siga.get([obraId, modulo, parte])
    return row ? (row.valor as T) : undefined
  } catch {
    return undefined
  }
}

export async function lerEstado(
  obraId: string,
  modulo: ModuloPacote,
): Promise<PacoteEstado | undefined> {
  try {
    return await db.pacote_estado.get([obraId, modulo])
  } catch {
    return undefined
  }
}

/** Estado em branco de um pacote que ainda não foi baixado. */
export function estadoVazio(obraId: string, modulo: ModuloPacote, usuarioId: string): PacoteEstado {
  return {
    obraId,
    modulo,
    usuarioId,
    baixadoEm: null,
    dataRef: null,
    bytes: null,
    modo: null,
    itens: null,
    tentativaEm: null,
    falhas: 0,
    erro: null,
  }
}

export interface PacoteParaGuardar {
  obraId: string
  modulo: ModuloPacote
  usuarioId: string
  /** a data a que o pacote se refere (o dia do servidor) */
  dataRef: string
  bytes: number
  modo: PacoteEstado['modo']
  itens: Record<string, number>
  partes: Array<{ parte: string; valor: unknown }>
  /** quando o download terminou */
  agora: number
}

/**
 * Troca o pacote guardado pelo novo, numa transação: saem todas as partes antigas da obra e do módulo e entram as
 * novas, com o estado. Se a gravação falhar (aparelho sem espaço), o pacote antigo continua inteiro.
 */
export async function guardarPacote(p: PacoteParaGuardar): Promise<void> {
  const linhas: PacoteSigaParte[] = p.partes.map((x) => ({
    obraId: p.obraId,
    modulo: p.modulo,
    parte: x.parte,
    valor: x.valor,
  }))
  await db.transaction('rw', db.pacote_siga, db.pacote_estado, async () => {
    await db.pacote_siga.where('[obraId+modulo]').equals([p.obraId, p.modulo]).delete()
    await db.pacote_siga.bulkPut(linhas)
    await db.pacote_estado.put({
      obraId: p.obraId,
      modulo: p.modulo,
      usuarioId: p.usuarioId,
      baixadoEm: p.agora,
      dataRef: p.dataRef,
      bytes: p.bytes,
      modo: p.modo,
      itens: p.itens,
      tentativaEm: p.agora,
      falhas: 0,
      erro: null,
    })
  })
}

/** A tentativa de baixar não deu certo: o pacote guardado (se houver) fica, e o estado guarda o motivo. */
export async function registrarFalha(
  obraId: string,
  modulo: ModuloPacote,
  usuarioId: string,
  erro: NonNullable<PacoteEstado['erro']>,
  agora: number,
  modo?: PacoteEstado['modo'],
): Promise<void> {
  await db.transaction('rw', db.pacote_estado, async () => {
    const atual = (await db.pacote_estado.get([obraId, modulo])) ?? estadoVazio(obraId, modulo, usuarioId)
    await db.pacote_estado.put({
      ...atual,
      tentativaEm: agora,
      falhas: atual.falhas + 1,
      erro,
      ...(modo !== undefined ? { modo } : {}),
    })
  })
}

/** Tira o pacote de um módulo numa obra (o módulo foi desligado, ou a obra não é mais do usuário). */
export async function apagarPacote(obraId: string, modulo: ModuloPacote): Promise<void> {
  await db.transaction('rw', db.pacote_siga, db.pacote_estado, async () => {
    await db.pacote_siga.where('[obraId+modulo]').equals([obraId, modulo]).delete()
    await db.pacote_estado.delete([obraId, modulo])
  })
}

/** Troca uma parte do pacote guardado (o aparelho acabou de gravar algo no SIGA e sabe o que mudou). */
export async function trocarParte<T>(
  obraId: string,
  modulo: ModuloPacote,
  parte: string,
  mudar: (atual: T) => T,
): Promise<void> {
  await db.transaction('rw', db.pacote_siga, async () => {
    const row = await db.pacote_siga.get([obraId, modulo, parte])
    if (!row) return
    await db.pacote_siga.put({ ...row, valor: mudar(row.valor as T) })
  })
}

/** "12/03 às 07:40": de quando é um dado guardado. */
export function quandoGuardado(epochMs: number): string {
  const d = new Date(epochMs)
  const dia = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${dia} às ${hora}`
}

/** "96 KB", "1,4 MB": tamanho para a tela. */
export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  const mb = bytes / (1024 * 1024)
  return mb < 1024
    ? `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
    : `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`
}
