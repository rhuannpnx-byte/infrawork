// Cliente da API do sistema de diário de obra (diariodeobra.app). Só a Edge Function diario-obra fala com ele: nenhuma
// tela chama a API, e o e-mail e a senha da conta de lá moram no Vault (integracao tipo 'diario_obra', segredo em
// JSON { email, senha }), como a credencial da FleetHub.
//
// É a API do próprio app web de lá (lida do app em 03/12/2026), a mesma que o navegador usa:
//   POST {api}/login { email, senha, idioma }      → { token, empresaId, usuarioId, empresasVinculadas[] }
//   {api}/empresas/{empresa}/…                      cabeçalhos `token` e `App-Iss: app-web`
//     GET  obras-em-andamento?otimizar=true        as obras (com modelosDeRelatorios[] e o principal)
//     GET  obras/{obra}/relatorios?limite&ordem&dataInicio&dataFim   GET|PUT|DELETE obras/{obra}/relatorios/{id}
//     POST obras/{obra}/relatorios                 cria (devolve o relatório; relatorioJaExiste quando o dia já tem)
//     POST|PUT|DELETE obras/{obra}/relatorios/{id}/atividade[/{tarefaId}] , /ocorrencia[/{id}] , /comentario[/{id}]
//     PUT|DELETE obras/{obra}/relatorios/{id}/fotos/{arquivo}?salvarRelatorio=true&descricao=…
//     GET  equipamentos , mao-de-obra (padrao[])  POST equipamentos , mao-de-obra-padrao
//   POST {upload}/empresas/{empresa}/obras/{obra}/relatorios/{id}/fotos?salvarRelatorio=true&descricao=…  (multipart,
//        campo "arquivo")
//
// No ambiente local, DIARIO_OBRA_API_URL (e DIARIO_OBRA_UPLOAD_URL, que sem valor usa a mesma) apontam para o servidor
// falso (web/scripts/diario-local/api-falsa.mjs).

export const API_PADRAO = 'https://api.diariodeobra.app/v2/'
export const UPLOAD_PADRAO = 'https://upload.diariodeobra.app/v2/'
const TEMPO_LIMITE_MS = 25_000
const APP_ISS = 'app-web'

const comBarra = (u: string): string => (u.endsWith('/') ? u : `${u}/`)

/** A URL base da API (com a barra no fim). */
export function urlBase(): string {
  return comBarra((Deno.env.get('DIARIO_OBRA_API_URL') ?? '').trim() || API_PADRAO)
}

/** A URL base do envio de fotos. No ambiente local, sem DIARIO_OBRA_UPLOAD_URL, é a mesma da API. */
export function urlUpload(): string {
  const propria = (Deno.env.get('DIARIO_OBRA_UPLOAD_URL') ?? '').trim()
  if (propria) return comBarra(propria)
  return (Deno.env.get('DIARIO_OBRA_API_URL') ?? '').trim() ? urlBase() : UPLOAD_PADRAO
}

/** Erro da conversa com a API, já com a mensagem para o usuário e o status HTTP que a função devolve. */
export class ErroApi extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo: string,
    /** o status HTTP que a API de lá respondeu (sem resposta: undefined) */
    readonly http?: number
  ) {
    super(message)
  }
}

/** Falha que pode passar tentando de novo: sem conexão, tempo esgotado ou erro do servidor de lá (5xx). */
export const passageira = (e: unknown): boolean =>
  e instanceof ErroApi && (e.codigo === 'SEM_CONEXAO' || (e.http ?? 0) >= 500)

type Json = Record<string, unknown>

/** O texto de erro que a API mandou, se mandou ("mensagem", "message", "erro", "error"). */
function mensagemDe(corpo: unknown): string {
  if (typeof corpo === 'string') return corpo.slice(0, 200)
  if (!corpo || typeof corpo !== 'object') return ''
  const o = corpo as Json
  const m = o.mensagem ?? o.message ?? o.erro ?? o.error ?? o.msg
  return typeof m === 'string' ? m.slice(0, 200) : ''
}

async function buscar(url: URL, init: RequestInit): Promise<{ r: Response; corpo: unknown }> {
  const ctrl = new AbortController()
  const relogio = setTimeout(() => ctrl.abort(), TEMPO_LIMITE_MS)
  let r: Response
  try {
    r = await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    const abortou = e instanceof DOMException && e.name === 'AbortError'
    throw new ErroApi(
      abortou
        ? 'O sistema de diário de obra não respondeu em 25 segundos'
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
  return { r, corpo }
}

/** A recusa da API em erro com a frase para a tela. */
function recusa(status: number, corpo: unknown): ErroApi {
  const det = mensagemDe(corpo)
  const sufixo = det ? `: ${det}` : ''
  if (status === 401 || status === 403)
    return new ErroApi(
      `O sistema de diário de obra recusou o acesso${sufixo}. Confira se a conta conectada ainda entra lá e tem acesso à obra`,
      400,
      'SESSAO_RECUSADA'
    )
  if (status === 404) return new ErroApi(`Não encontrado no sistema de diário de obra${sufixo}`, 404, 'NAO_ENCONTRADO')
  if (status === 429)
    return new ErroApi('O sistema de diário de obra pediu para esperar (limite de chamadas): tente em alguns minutos', 429, 'LIMITE')
  return new ErroApi(`O sistema de diário de obra respondeu com erro (HTTP ${status})${sufixo}`, 502, 'ERRO_EXTERNO', status)
}

// ── Credencial e login ──────────────────────────────────────────────────────────────────────────────────────────

export interface Credencial {
  email: string
  senha: string
}

/** A credencial guardada no Vault (JSON { email, senha }); null se o segredo não tem esse formato. */
export function lerCredencial(segredo: string | null | undefined): Credencial | null {
  if (!segredo) return null
  try {
    const o = JSON.parse(segredo) as Partial<Credencial>
    return typeof o.email === 'string' && typeof o.senha === 'string' && o.email && o.senha
      ? { email: o.email, senha: o.senha }
      : null
  } catch {
    return null
  }
}

export interface EmpresaDeLa {
  id: string
  nome: string | null
}

export interface Sessao {
  token: string
  usuarioId: string | null
  /** a empresa em que o login caiu */
  empresaId: string | null
  /** as empresas que a conta acessa (pelo menos a do login) */
  empresas: EmpresaDeLa[]
}

const textoDe = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null

/** Entra na conta de lá. E-mail ou senha errados: LOGIN_RECUSADO (a credencial não é gravada). */
export async function entrar(c: Credencial): Promise<Sessao> {
  const { r, corpo } = await buscar(new URL('login', urlBase()), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'App-Iss': APP_ISS },
    body: JSON.stringify({ email: c.email, senha: c.senha, idioma: 'pt' })
  })
  if (r.status === 401 || r.status === 403)
    throw new ErroApi(
      'O sistema de diário de obra recusou o e-mail ou a senha. Confira entrando em web.diariodeobra.app com a mesma conta',
      400,
      'LOGIN_RECUSADO'
    )
  if (!r.ok) throw recusa(r.status, corpo)
  const o = (corpo && typeof corpo === 'object' ? corpo : {}) as Json
  const token = textoDe(o.token)
  if (!token) throw new ErroApi('O sistema de diário de obra não devolveu a sessão do login', 502, 'ERRO_EXTERNO')
  const empresaId = textoDe(o.empresaId)
  const vinculadas = Array.isArray(o.empresasVinculadas) ? (o.empresasVinculadas as Json[]) : []
  const empresas: EmpresaDeLa[] = []
  for (const e of vinculadas) {
    const id = textoDe(e?._id) ?? textoDe(e?.id) ?? textoDe(e?.empresaId)
    if (!id || empresas.some((x) => x.id === id)) continue
    empresas.push({ id, nome: textoDe(e?.nome) ?? textoDe(e?.nomeFantasia) ?? textoDe(e?.razaoSocial) })
  }
  if (empresaId && !empresas.some((x) => x.id === empresaId)) empresas.unshift({ id: empresaId, nome: null })
  return { token, usuarioId: textoDe(o.usuarioId), empresaId, empresas }
}

// ── Chamadas de uma empresa ─────────────────────────────────────────────────────────────────────────────────────

export type Consulta = Record<string, string | number | boolean | null | undefined>

/** As chamadas à API dentro de uma empresa de lá. O token nunca vai para log nem para a resposta. */
export class ClienteDiario {
  /** as chamadas feitas (método e caminho, sem corpo), para o histórico do envio */
  readonly chamadas: string[] = []

  constructor(
    private readonly sessao: Sessao,
    readonly empresaId: string
  ) {}

  private url(base: string, caminho: string, consulta?: Consulta): URL {
    const u = new URL(`empresas/${encodeURIComponent(this.empresaId)}/${caminho.replace(/^\/+/, '')}`, base)
    for (const [k, v] of Object.entries(consulta ?? {}))
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v))
    return u
  }

  async chamar<T = unknown>(
    metodo: 'GET' | 'POST' | 'PUT' | 'DELETE',
    caminho: string,
    opts: { corpo?: unknown; consulta?: Consulta } = {}
  ): Promise<T> {
    this.chamadas.push(`${metodo} ${caminho.split('?')[0]}`)
    const { r, corpo } = await buscar(this.url(urlBase(), caminho, opts.consulta), {
      method: metodo,
      headers: { token: this.sessao.token, 'App-Iss': APP_ISS, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: opts.corpo === undefined ? undefined : JSON.stringify(opts.corpo)
    })
    if (!r.ok) throw recusa(r.status, corpo)
    return corpo as T
  }

  get<T = unknown>(caminho: string, consulta?: Consulta): Promise<T> {
    return this.chamar<T>('GET', caminho, { consulta })
  }

  /**
   * Sobe uma foto para o relatório (multipart, campo "arquivo", como o app web de lá). Devolve o "arquivo" com que a
   * foto ficou lá. Falha passageira (rede, tempo, 5xx) tenta mais uma vez; resposta sem o "arquivo" é erro (sem ele
   * o próximo envio não saberia que a foto já está lá e a subiria de novo).
   */
  async enviarFoto(obra: string, relatorio: string, arquivo: Blob, nome: string, consulta: Consulta): Promise<string> {
    const caminho = `obras/${encodeURIComponent(obra)}/relatorios/${encodeURIComponent(relatorio)}/fotos`
    for (let tentativa = 1; ; tentativa++) {
      this.chamadas.push(`POST ${caminho} (foto)`)
      const form = new FormData()
      form.append('arquivo', arquivo, nome)
      try {
        const { r, corpo } = await buscar(this.url(urlUpload(), caminho, consulta), {
          method: 'POST',
          headers: { token: this.sessao.token, 'App-Iss': APP_ISS, Accept: 'application/json' },
          body: form
        })
        if (!r.ok) throw recusa(r.status, corpo)
        const o = (corpo && typeof corpo === 'object' ? corpo : {}) as Json
        const guardado = textoDe(o.arquivo)
        if (!guardado)
          throw new ErroApi(`O sistema de diário de obra não confirmou a foto ${nome}`, 502, 'ERRO_EXTERNO')
        return guardado
      } catch (e) {
        if (tentativa >= 2 || !passageira(e)) throw e
        await new Promise((ok) => setTimeout(ok, 1500))
      }
    }
  }
}

// ── Leitura das respostas ───────────────────────────────────────────────────────────────────────────────────────

/** A lista da resposta: a própria resposta, ou a primeira lista dentro dela (data, docs, itens, obras…). */
export function lista(corpo: unknown): Json[] {
  if (Array.isArray(corpo)) return corpo.filter((x) => x && typeof x === 'object') as Json[]
  if (corpo && typeof corpo === 'object') {
    const o = corpo as Json
    for (const k of ['data', 'dados', 'docs', 'itens', 'items', 'resultado', 'obras', 'relatorios', 'lista'])
      if (Array.isArray(o[k])) return lista(o[k])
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

export const idDe = (o: Json): string | null => textoDe(o._id) ?? textoDe(o.id)
export const nomeDe = (o: Json): string | null =>
  textoDe(o.nome) ?? textoDe(o.descricao) ?? textoDe(o.nomeFantasia) ?? textoDe(o.razaoSocial) ?? textoDe(o.titulo)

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

/** A obra de lá (de obras-em-andamento): id, nome, situação e o modelo de relatório principal. */
export interface ObraDeLa {
  id: string
  nome: string | null
  situacao: string | null
  modelo: { id: string; descricao: string | null } | null
}

export function obraDeLa(o: Json): ObraDeLa | null {
  const id = idDe(o)
  if (!id) return null
  const modelos = Array.isArray(o.modelosDeRelatorios) ? (o.modelosDeRelatorios as Json[]) : []
  const principal = modelos.find((m) => m?.principal === true) ?? modelos[0] ?? null
  const st = o.status
  return {
    id,
    nome: nomeDe(o),
    situacao: st && typeof st === 'object' ? textoDe((st as Json).descricao) : textoDe(st),
    modelo: principal && idDe(principal) ? { id: idDe(principal)!, descricao: textoDe(principal.descricao) } : null
  }
}
