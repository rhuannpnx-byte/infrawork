// Cliente da API externa do sistema de diário de obra (diariodeobra.app). Só a Edge Function diario-obra fala com ele:
// nenhuma tela chama a API, e o token mora no Vault (integracao tipo 'diario_obra').
//
// O que se sabe da API (01/12/2026): URL base https://apiexterna.diariodeobra.app/, cabeçalho `token: <token>` e
// `Content-Type: application/json`. Rotas conhecidas, TODAS DE LEITURA:
//   GET v1/empresa                                  GET v1/cadastros
//   GET v1/obras                                    GET v1/obras/{id}
//   GET v1/obras/{id}/lista-de-tarefas              GET v1/obras/{id}/lista-de-tarefas/{id}
//   GET v1/obras/{id}/relatorios?limite=&ordem=     GET v1/obras/{id}/relatorios/{id}
// O formato das respostas não é documentado: as leituras abaixo aceitam lista direta ou dentro de um objeto, e o id e
// o nome pelos nomes de campo mais comuns (_id/id, nome/name…). A GRAVAÇÃO de relatório não é documentada: ver
// `configuracaoDaGravacao` e `gravarRelatorio` (o ponto único onde ela entra).
//
// No ambiente local, DIARIO_OBRA_API_URL aponta para o servidor falso (web/scripts/diario-local/api-falsa.mjs).

export const API_PADRAO = 'https://apiexterna.diariodeobra.app/'
const TEMPO_LIMITE_MS = 20_000

/** A URL base da API (com a barra no fim). */
export function urlBase(): string {
  const u = (Deno.env.get('DIARIO_OBRA_API_URL') ?? '').trim() || API_PADRAO
  return u.endsWith('/') ? u : `${u}/`
}

/** Erro da conversa com a API, já com a mensagem para o usuário e o status HTTP que a função devolve. */
export class ErroApi extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo: string
  ) {
    super(message)
  }
}

type Json = Record<string, unknown>

/** O texto de erro que a API mandou, se mandou ("mensagem", "message", "erro", "error"). */
function mensagemDe(corpo: unknown): string {
  if (typeof corpo === 'string') return corpo.slice(0, 200)
  if (!corpo || typeof corpo !== 'object') return ''
  const o = corpo as Json
  const m = o.mensagem ?? o.message ?? o.erro ?? o.error ?? o.msg
  return typeof m === 'string' ? m.slice(0, 200) : ''
}

/** Uma chamada à API. O token nunca vai para log nem para a resposta. */
export async function chamar<T = unknown>(
  token: string,
  caminho: string,
  opts: { metodo?: 'GET' | 'POST' | 'PUT'; corpo?: unknown; consulta?: Record<string, string | number | undefined> } = {}
): Promise<T> {
  const url = new URL(caminho.replace(/^\/+/, ''), urlBase())
  for (const [k, v] of Object.entries(opts.consulta ?? {}))
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v))
  const ctrl = new AbortController()
  const relogio = setTimeout(() => ctrl.abort(), TEMPO_LIMITE_MS)
  let r: Response
  try {
    r = await fetch(url, {
      method: opts.metodo ?? 'GET',
      headers: { token, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: opts.corpo === undefined ? undefined : JSON.stringify(opts.corpo),
      signal: ctrl.signal
    })
  } catch (e) {
    const abortou = e instanceof DOMException && e.name === 'AbortError'
    throw new ErroApi(
      abortou
        ? 'O sistema de diário de obra não respondeu em 20 segundos'
        : `Não foi possível falar com o sistema de diário de obra (${e instanceof Error ? e.message.slice(0, 120) : 'erro de rede'})`,
      502,
      'SEM_CONEXAO'
    )
  } finally {
    clearTimeout(relogio)
  }
  const texto = await r.text()
  let corpo: unknown = null
  try {
    corpo = texto ? JSON.parse(texto) : null
  } catch {
    corpo = texto
  }
  if (!r.ok) {
    const det = mensagemDe(corpo)
    const sufixo = det ? `: ${det}` : ''
    if (r.status === 401 || r.status === 403)
      throw new ErroApi(
        'O sistema de diário de obra recusou o token: confira o token gerado lá (Configurações › API) e conecte de novo',
        400,
        'TOKEN_RECUSADO'
      )
    if (r.status === 404) throw new ErroApi(`Não encontrado no sistema de diário de obra${sufixo}`, 404, 'NAO_ENCONTRADO')
    if (r.status === 429)
      throw new ErroApi('O sistema de diário de obra pediu para esperar (limite de chamadas): tente em alguns minutos', 429, 'LIMITE')
    throw new ErroApi(`O sistema de diário de obra respondeu com erro (HTTP ${r.status})${sufixo}`, 502, 'ERRO_EXTERNO')
  }
  return corpo as T
}

// ── Leitura das respostas (formato não documentado) ─────────────────────────────────────────────────────────────

/** A lista da resposta: a própria resposta, ou a primeira lista dentro dela (data, docs, itens, obras…). */
export function lista(corpo: unknown): Json[] {
  if (Array.isArray(corpo)) return corpo.filter((x) => x && typeof x === 'object') as Json[]
  if (corpo && typeof corpo === 'object') {
    const o = corpo as Json
    for (const k of ['data', 'dados', 'docs', 'itens', 'items', 'resultado', 'results', 'obras', 'relatorios', 'lista'])
      if (Array.isArray(o[k])) return lista(o[k])
    for (const v of Object.values(o)) if (Array.isArray(v)) return lista(v)
  }
  return []
}

/** O objeto da resposta (a própria, ou dentro de data/dados). */
export function objeto(corpo: unknown): Json {
  if (corpo && typeof corpo === 'object' && !Array.isArray(corpo)) {
    const o = corpo as Json
    for (const k of ['data', 'dados'])
      if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) return o[k] as Json
    return o
  }
  return {}
}

const texto = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null

export const idDe = (o: Json): string | null => texto(o._id) ?? texto(o.id) ?? texto(o.codigo) ?? texto(o.uuid)
export const nomeDe = (o: Json): string | null =>
  texto(o.nome) ?? texto(o.name) ?? texto(o.nomeFantasia) ?? texto(o.nome_fantasia) ?? texto(o.razaoSocial) ??
  texto(o.razao_social) ?? texto(o.descricao) ?? texto(o.titulo)
export const dataDe = (o: Json): string | null =>
  texto(o.data) ?? texto(o.dataRelatorio) ?? texto(o.data_relatorio) ?? texto(o.dia) ?? texto(o.date) ?? texto(o.createdAt)
export const situacaoDe = (o: Json): string | null =>
  texto(o.situacao) ?? texto(o.status) ?? texto(o.statusRelatorio) ?? texto(o.estado)

/** O desenho de um JSON (chaves e tipos, sem os valores), para o diagnóstico mostrar como o relatório de lá é. */
export function esqueleto(v: unknown, profundidade = 0): unknown {
  if (v === null || v === undefined) return 'nulo'
  if (Array.isArray(v)) return v.length ? [esqueleto(v[0], profundidade + 1)] : []
  if (typeof v === 'object') {
    if (profundidade >= 4) return 'objeto'
    const out: Json = {}
    for (const [k, x] of Object.entries(v as Json).slice(0, 80)) out[k] = esqueleto(x, profundidade + 1)
    return out
  }
  return typeof v
}

// ── Gravação ────────────────────────────────────────────────────────────────────────────────────────────────────
//
// ┌───────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
// │ PONTO ÚNICO DA GRAVAÇÃO NO SISTEMA DE DIÁRIO DE OBRA                                                          │
// │                                                                                                               │
// │ A API externa só documenta leitura. Até alguém confirmar com o fornecedor (ou com um token de teste) como um  │
// │ relatório diário é CRIADO lá, `configuracaoDaGravacao()` devolve null e o envio responde                      │
// │ "A gravação no sistema de diário ainda não foi confirmada" (código GRAVACAO_NAO_CONFIRMADA), registrando a    │
// │ tentativa em integracao_execucao com o relatório que iria (resumo.relatorio).                                 │
// │                                                                                                               │
// │ Para ligar a gravação:                                                                                        │
// │  1. Confirmar o método e a rota (o provável é POST v1/obras/{obra}/relatorios) e o que ela devolve (o id).   │
// │  2. Rodar o diagnóstico com o token de verdade: ele guarda em integracao_execucao.resumo.relatorio_exemplo o  │
// │     desenho (chaves e tipos) de um relatório que já existe lá. Ajustar `montarRelatorio` a esses nomes        │
// │     (clima, mão de obra, equipamentos, atividades, ocorrências, comentários, fotos).                          │
// │  3. Fotos: descobrir se vão no mesmo corpo (URL assinada? base64?) ou numa rota de anexo, e completar aqui.   │
// │  4. Reenvio: com `externo.id` já gravado, decidir se atualiza (PUT na rota do relatório) ou recusa. Hoje o    │
// │     conector não reenvia o que já tem id (ver index.ts).                                                      │
// │  5. Ensinar a rota ao servidor falso (web/scripts/diario-local/api-falsa.mjs) e acrescentar o caso no         │
// │     scripts/e2e-local.mjs (seção 17) e no mcp/e2e-mcp.mjs.                                                    │
// │  6. Trocar o `return null` abaixo pela configuração confirmada.                                               │
// └───────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

export interface ConfiguracaoGravacao {
  metodo: 'POST' | 'PUT'
  /** a rota a partir da URL base, para a obra de lá */
  caminho: (obraExterna: string) => string
}

/** A gravação confirmada, ou null enquanto ninguém confirmou (ver o quadro acima). */
export function configuracaoDaGravacao(): ConfiguracaoGravacao | null {
  return null
}

export class GravacaoNaoConfirmada extends ErroApi {
  constructor() {
    super(
      'A gravação no sistema de diário ainda não foi confirmada: o diário está aprovado no InfraWork, mas não foi enviado. O relatório que iria ficou registrado no histórico da integração.',
      501,
      'GRAVACAO_NAO_CONFIRMADA'
    )
  }
}

/** Grava o relatório do dia na obra de lá. Devolve o id que o sistema de diário deu (quando devolve). */
export async function gravarRelatorio(
  token: string,
  obraExterna: string,
  relatorio: Json
): Promise<{ id: string | null; situacao: string | null; resposta: unknown }> {
  const cfg = configuracaoDaGravacao()
  if (!cfg) throw new GravacaoNaoConfirmada()
  const r = await chamar(token, cfg.caminho(obraExterna), { metodo: cfg.metodo, corpo: relatorio })
  const o = objeto(r)
  return { id: idDe(o), situacao: situacaoDe(o), resposta: esqueleto(r) }
}

// ── O relatório que vai (forma prevista) ────────────────────────────────────────────────────────────────────────

const CLIMA: Record<string, string> = { bom: 'Bom', nublado: 'Nublado', chuva: 'Chuva', impraticavel: 'Impraticável' }

export interface DiarioParaEnvio {
  id: string
  data: string
  clima: Record<string, string | null>
  chuva_mm: number | null
  expediente_inicio: string | null
  expediente_fim: string | null
  efetivo: Json[]
  equipamentos: Json[]
  atividades: Json[]
  ocorrencias: string | null
  comentarios: string | null
}

const num = (v: unknown): string => {
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : ''
}

/** Uma atividade em uma linha: "Roçada mecanizada — BR-060 km 190,4 a 190,9 (Sul): 0,48 ha · TP 01". */
export function linhaDaAtividade(a: Json): string {
  const onde = [a.local, a.km_texto ? `km ${a.km_texto}` : null].filter(Boolean).join(' ')
  const lado = a.lado_rotulo ? ` (${a.lado_rotulo})` : ''
  const qtd = a.quantidade != null && a.quantidade !== '' ? `${num(a.quantidade)}${a.unidade ? ` ${a.unidade}` : ''}` : ''
  const cabeca = [a.servico ?? a.frente, onde ? `${onde}${lado}` : lado.trim() || null].filter(Boolean).join(' — ')
  return [qtd ? `${cabeca}: ${qtd}` : cabeca, a.executor, a.obs].filter(Boolean).join(' · ')
}

/**
 * O corpo previsto do relatório no sistema de diário, a partir do diário aprovado e das fotos escolhidas. Os nomes dos
 * campos são a aposta mais provável e PRECISAM ser conferidos com o relatório de exemplo do diagnóstico antes de a
 * gravação ser ligada (ver o quadro acima).
 */
export function montarRelatorio(d: DiarioParaEnvio, fotos: Array<{ legenda: string | null; storage_key: string | null }>): Json {
  const paragrafos = (t: string | null) =>
    t ? t.split(/\n{2,}/).map((p) => ({ descricao: p.trim() })).filter((p) => p.descricao) : []
  return {
    data: d.data,
    clima: {
      manha: d.clima?.manha ? CLIMA[d.clima.manha] ?? d.clima.manha : null,
      tarde: d.clima?.tarde ? CLIMA[d.clima.tarde] ?? d.clima.tarde : null,
      noite: d.clima?.noite ? CLIMA[d.clima.noite] ?? d.clima.noite : null
    },
    indicePluviometrico: d.chuva_mm,
    horarioDeTrabalho: { entrada: d.expediente_inicio, saida: d.expediente_fim },
    maoDeObra: (d.efetivo ?? []).map((e) => ({ funcao: e.funcao, quantidade: e.quantidade ?? 0 })),
    equipamentos: (d.equipamentos ?? []).map((e) => ({
      descricao: e.apelido && e.descricao !== e.apelido ? `${e.apelido} — ${e.descricao}` : e.descricao,
      quantidade: e.quantidade ?? 1,
      horas: e.horas ?? null
    })),
    atividades: (d.atividades ?? []).map((a) => ({ descricao: linhaDaAtividade(a) })),
    ocorrencias: paragrafos(d.ocorrencias),
    comentarios: paragrafos(d.comentarios),
    fotos: fotos.map((f) => ({ legenda: f.legenda, arquivo: f.storage_key })),
    referencia: { sistema: 'InfraWork', diario_id: d.id }
  }
}
