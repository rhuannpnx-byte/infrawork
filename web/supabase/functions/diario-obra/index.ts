// POST /functions/v1/diario-obra — conector do sistema externo de diário de obra (diariodeobra.app) de uma empresa.
// Nenhuma tela fala com o sistema de diário: só esta função, com o e-mail e a senha da conta de lá guardados no Vault
// (integracao tipo 'diario_obra'). A API de lá está em api.ts; o relatório montado do diário, em
// _shared/diario-app.ts.
//
// Da empresa (god informa empresa_id; adm usa a sua):
//   { acao: 'conectar', email, senha }   entra lá com a conta e guarda no Vault (e-mail ou senha errados: nada grava)
//   { acao: 'desconectar' }              apaga a credencial; os vínculos das obras saem junto
//   { acao: 'diagnostico' }              lê, sem gravar nada lá, as empresas, as obras, os cadastros e o desenho
//                                        (chaves e tipos) de um relatório de lá; guarda em integracao_execucao
//   { acao: 'status' }                   a conexão
// Da obra (quem planeja a obra; informa obra_id):
//   { acao: 'status' }                                   a conexão, o vínculo da obra e as últimas execuções dela
//   { acao: 'empresas' }                                 as empresas que a conta acessa lá
//   { acao: 'obras', externo_empresa_id? }               as obras em andamento da empresa de lá, com as já ligadas
//   { acao: 'vincular', externo_empresa_id, externo_obra_id }   liga a obra à obra de lá (confere que existe lá)
//   { acao: 'desvincular' }                              desliga
//   { acao: 'relatorios', limite?, ordem?, relatorio_id? }  os relatórios de lá da obra ligada (ou um, com o conteúdo)
//   { acao: 'previa', data | diario_id }                 o relatório como vai lá (do diário salvo ou, sem ele, da
//                                                        proposta dos lançamentos, com todas as fotos do dia), com o
//                                                        que o cadastro de lá já tem, o relatório que já existe lá no
//                                                        dia, o que o modelo não tem e as fotos do dia que não estão
//                                                        no diário (fotos_fora: não vão; a tela oferece incluir)
//   { acao: 'enviar', diario_id | data, aprovar?, existente?, continuar?, max_fotos? }
//        grava o diário aprovado lá: cria o relatório do dia (ou atualiza o que este diário já criou), as atividades,
//        as ocorrências, os comentários, as fotos e, no relatório, o horário, o clima, a mão de obra e os
//        equipamentos (o que falta no cadastro de lá é criado). Com aprovar: true, o diário do dia é salvo da proposta
//        (se ainda não existe) e aprovado antes, com a sessão de quem pediu (as regras do banco valem). Se o dia já tem
//        relatório lá feito por outro caminho, responde 409 RELATORIO_EXISTENTE; existente: 'usar' completa esse
//        relatório e 'novo' cria outro no mesmo dia. As fotos sobem até o prazo da rodada (a função tem tempo
//        limitado) ou até max_fotos: o que faltar volta em fotos_pendentes, e continuar: true sobe o resto sem refazer
//        as atividades, as ocorrências e os comentários.
// Cada envio (com ou sem sucesso) e cada diagnóstico ficam em integracao_execucao. A empresa precisa da capacidade
// `diario_obra` (status e desconectar respondem sem ela). A URL base vem de DIARIO_OBRA_API_URL (padrão: a oficial).

import { handlePreflight, json } from '../_shared/cors.ts'
import { assertRole, resolveCaller, type CallerContext } from '../_shared/auth.ts'
import {
  corpoDaAtividade,
  corpoDaCriacao,
  corpoDaOcorrencia,
  chaveDaLinha,
  corpoDoCadastro,
  corpoDoComentario,
  foraDoModelo,
  itensDoCadastro,
  montarRelatorioDoApp,
  prepararParaSalvar,
  relatorioAtualizado,
  resumoDoRelatorio,
  secoesDoModelo,
  FOTOS_DA_PROPOSTA,
  type DiarioDoDia,
  type FotoDoDiario,
  type ItemDoCadastro,
  type RelatorioDoApp
} from '../_shared/diario-app.ts'
import {
  ClienteDiario,
  entrar,
  ErroApi,
  esqueleto,
  idDe,
  lerCredencial,
  lista,
  nomeDe,
  objeto,
  obraDeLa,
  urlBase,
  type Credencial,
  type ObraDeLa,
  type Sessao
} from './api.ts'

const TIPO = 'diario_obra'
/**
 * Até quando (desde o começo do envio) uma rodada ainda começa a subir outra foto. A chamada da Edge Function cai em
 * 150 s; o que passar daqui fica para a próxima rodada (continuar).
 */
const PRAZO_DAS_FOTOS_MS = 100_000
const CAPACIDADE = 'diario_obra'
const SEM_CONEXAO = 'O sistema de diário de obra ainda não foi conectado: conecte em Gerencial › Integrações.'
const SEM_CAPACIDADE = 'O sistema de diário de obra não está habilitado para esta empresa.'
const SEM_VINCULO = 'Esta obra ainda não está ligada a uma obra do sistema de diário de obra (ação vincular).'
const SALVAR_SO_O_RELATORIO = {
  salvarItem: false,
  salvarVideo: false,
  salvarAnexo: false,
  salvarComentario: false
}

type Admin = CallerContext['admin']
type Json = Record<string, unknown>

const servidor = (): string => {
  try {
    return new URL(urlBase()).host
  } catch {
    return urlBase()
  }
}
const enc = (s: string) => encodeURIComponent(s)
const mensagem = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500)
const dataValida = (v: unknown): string | null =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null

async function habilitada(admin: Admin, empresa: string): Promise<boolean> {
  const { data, error } = await admin.rpc('empresa_tem', { _empresa_id: empresa, _chave: CAPACIDADE, _padrao: false })
  if (error) throw new Error(error.message)
  return data === true
}

/** A credencial guardada da empresa, ou null se o sistema de diário não foi conectado. */
async function credencial(admin: Admin, empresa: string): Promise<{ integracao_id: string; cred: Credencial } | null> {
  const { data, error } = await admin.rpc('integracao_segredo', { _empresa_id: empresa, _tipo: TIPO }).maybeSingle()
  if (error) throw new Error(error.message)
  const d = data as { integracao_id: string; segredo: string } | null
  const cred = lerCredencial(d?.segredo)
  return d && cred ? { integracao_id: d.integracao_id, cred } : null
}

/** A obra, se quem chama é editor do Acompanhamento dela (a regra é a do banco, perguntada com a sessão de quem chama). */
async function daObra(
  ctx: CallerContext,
  obraId: string
): Promise<{ id: string; empresa_id: string; nome: string; codigo: string | null } | Response> {
  if (!obraId) return json({ ok: false, error: 'Informe a obra' }, 400)
  const { data: pode, error } = await ctx.authed.rpc('pode_gerir_acompanhamento', { _obra_id: obraId })
  if (error) return json({ ok: false, error: `Permissão: ${error.message}` }, 500)
  if (pode !== true) return json({ ok: false, error: 'Sem permissão para o diário de obra desta obra' }, 403)
  const { data: obra } = await ctx.admin.from('obras').select('id, empresa_id, nome, codigo').eq('id', obraId).maybeSingle()
  if (!obra) return json({ ok: false, error: 'Obra não encontrada' }, 404)
  return obra as { id: string; empresa_id: string; nome: string; codigo: string | null }
}

/** A empresa das ações da empresa: god informa, adm usa a sua. */
function empresaDoPedido(ctx: CallerContext, body: Json): string | Response {
  const negado = assertRole(ctx.caller, ['god', 'adm'])
  if (negado) return negado
  const empresa = ctx.caller.role === 'god' ? String(body.empresa_id ?? '') : ctx.caller.empresa_id
  if (!empresa) return json({ ok: false, error: 'Informe a empresa' }, 400)
  return empresa
}

/** Registra uma rodada do conector (diagnóstico ou envio) no histórico da integração. */
async function registrar(
  admin: Admin,
  r: {
    integracao_id: string
    empresa_id: string
    obra_id?: string | null
    acao: 'diagnostico' | 'envio'
    por: string
    iniciado: string
    ok: boolean
    resumo: Json
    erro?: string | null
  }
): Promise<string | null> {
  const { data } = await admin
    .from('integracao_execucao')
    .insert({
      integracao_id: r.integracao_id,
      empresa_id: r.empresa_id,
      obra_id: r.obra_id ?? null,
      acao: r.acao,
      origem: 'manual',
      iniciado_em: r.iniciado,
      terminado_em: new Date().toISOString(),
      ok: r.ok,
      resumo: r.resumo,
      erro: r.erro ?? null,
      iniciado_por: r.por
    })
    .select('id')
    .single()
  return (data?.id as string | undefined) ?? null
}

interface Vinculo {
  externo_obra_id: string
  externo_obra_nome: string | null
  externo_empresa_id: string | null
  externo_empresa_nome: string | null
  integracao_id: string
  ativo: boolean
}

async function vinculoDaObra(admin: Admin, obraId: string): Promise<Vinculo | null> {
  const { data } = await admin
    .from('diario_obra_vinculo')
    .select('externo_obra_id, externo_obra_nome, externo_empresa_id, externo_empresa_nome, integracao_id, ativo')
    .eq('obra_id', obraId)
    .maybeSingle()
  return (data as Vinculo | null) ?? null
}

/** A empresa de lá do pedido: a informada, senão a do vínculo, senão a do login. Precisa ser uma que a conta acessa. */
function empresaDeLa(sessao: Sessao, pedida: unknown, doVinculo?: string | null): string | Response {
  const id = (typeof pedida === 'string' && pedida.trim()) || doVinculo || sessao.empresaId || sessao.empresas[0]?.id
  if (!id) return json({ ok: false, error: 'A conta do sistema de diário não tem empresa' }, 400)
  if (!sessao.empresas.some((e) => e.id === id))
    return json({ ok: false, error: 'A conta conectada não acessa esta empresa no sistema de diário', codigo: 'NAO_ENCONTRADO' }, 404)
  return id
}

/** As obras em andamento da empresa de lá. */
async function obrasDeLa(cliente: ClienteDiario): Promise<ObraDeLa[]> {
  return lista(await cliente.get('obras-em-andamento', { otimizar: true }))
    .map(obraDeLa)
    .filter((o): o is ObraDeLa => !!o)
}

// ── status ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function acaoStatus(ctx: CallerContext, body: Json): Promise<Response> {
  let empresa: string
  let obraId: string | null = null
  if (body.obra_id) {
    const o = await daObra(ctx, String(body.obra_id))
    if (o instanceof Response) return o
    empresa = o.empresa_id
    obraId = o.id
  } else {
    const e = empresaDoPedido(ctx, body)
    if (e instanceof Response) return e
    empresa = e
  }
  const { admin } = ctx
  const [hab, integ] = await Promise.all([
    habilitada(admin, empresa),
    admin
      .from('integracao')
      .select('id, config, ativa, conectado_em')
      .eq('empresa_id', empresa)
      .eq('tipo', TIPO)
      .maybeSingle()
  ])
  const i = integ.data as { id: string; config: Json; ativa: boolean; conectado_em: string } | null
  let vinculo: Json | null = null
  if (obraId) {
    const { data } = await admin
      .from('diario_obra_vinculo')
      .select('externo_obra_id, externo_obra_nome, externo_empresa_id, externo_empresa_nome, ativo, updated_at')
      .eq('obra_id', obraId)
      .maybeSingle()
    vinculo = data as Json | null
  }
  let execucoes: Json[] = []
  if (i) {
    let q = admin
      .from('integracao_execucao')
      .select('id, acao, ok, erro, obra_id, iniciado_em, terminado_em')
      .eq('integracao_id', i.id)
      .order('iniciado_em', { ascending: false })
      .limit(5)
    if (obraId) q = q.eq('obra_id', obraId)
    execucoes = ((await q).data ?? []) as Json[]
  }
  return json({
    ok: true,
    habilitada: hab,
    conectada: !!i?.ativa,
    servidor: servidor(),
    conexao: i
      ? {
          email: i.config?.email ?? null,
          empresas: Array.isArray(i.config?.empresas) ? i.config.empresas : [],
          conectado_em: i.conectado_em
        }
      : null,
    vinculo,
    execucoes
  })
}

// ── ações da empresa ───────────────────────────────────────────────────────────────────────────────────────────
async function acaoDaEmpresa(ctx: CallerContext, acao: string, body: Json): Promise<Response> {
  const e = empresaDoPedido(ctx, body)
  if (e instanceof Response) return e
  const empresa = e
  const { admin, caller } = ctx

  if (acao === 'desconectar') {
    const { error } = await admin.rpc('integracao_remover', { _empresa_id: empresa, _tipo: TIPO })
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, conectada: false })
  }

  if (!(await habilitada(admin, empresa))) return json({ ok: false, error: SEM_CAPACIDADE }, 403)

  if (acao === 'conectar') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const senha = String(body.senha ?? '')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
      return json({ ok: false, error: 'Informe o e-mail da conta do sistema de diário de obra' }, 400)
    if (!senha || senha.length > 200) return json({ ok: false, error: 'Informe a senha da conta do sistema de diário' }, 400)
    const sessao = await entrar({ email, senha })
    const config = { email, empresas: sessao.empresas, servidor: servidor() }
    const { error } = await admin.rpc('integracao_gravar', {
      _empresa_id: empresa,
      _tipo: TIPO,
      _config: config,
      _segredo: JSON.stringify({ email, senha }),
      _por: caller.id
    })
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, conectada: true, email, empresas: sessao.empresas })
  }

  // diagnostico
  const c = await credencial(admin, empresa)
  if (!c) return json({ ok: false, error: SEM_CONEXAO }, 400)
  const iniciado = new Date().toISOString()
  const resumo: Json = { servidor: servidor() }
  try {
    const sessao = await entrar(c.cred)
    resumo.empresas = sessao.empresas
    const { data: vinc } = await admin
      .from('diario_obra_vinculo')
      .select('externo_empresa_id, externo_obra_id')
      .eq('integracao_id', c.integracao_id)
      .eq('ativo', true)
      .limit(1)
    const empExt = (vinc?.[0]?.externo_empresa_id as string | undefined) ?? sessao.empresaId ?? sessao.empresas[0]?.id
    if (empExt) {
      const cliente = new ClienteDiario(sessao, empExt)
      const obras = await obrasDeLa(cliente)
      resumo.obras = {
        empresa: empExt,
        total: obras.length,
        amostra: obras.slice(0, 5).map((o) => ({ id: o.id, nome: o.nome, modelo: o.modelo?.descricao ?? null }))
      }
      resumo.cadastros = {
        equipamentos: itensDoCadastro(await cliente.get('equipamentos')).length,
        mao_de_obra: itensDoCadastro(await cliente.get('mao-de-obra'), 'padrao').length
      }
      const obraExt = (vinc?.[0]?.externo_obra_id as string | undefined) ?? obras[0]?.id ?? null
      if (obraExt) {
        const rels = lista(await cliente.get(`obras/${enc(obraExt)}/relatorios`, { limite: 1, ordem: 'desc' }))
        const relId = rels[0] ? idDe(rels[0]) : null
        resumo.relatorio_exemplo = {
          obra_externa: obraExt,
          encontrados: rels.length,
          id: relId,
          esqueleto: relId ? esqueleto(objeto(await cliente.get(`obras/${enc(obraExt)}/relatorios/${enc(relId)}`))) : null
        }
      }
    }
    const id = await registrar(admin, {
      integracao_id: c.integracao_id,
      empresa_id: empresa,
      acao: 'diagnostico',
      por: caller.id,
      iniciado,
      ok: true,
      resumo
    })
    return json({ ok: true, execucao_id: id, resumo })
  } catch (err) {
    const id = await registrar(admin, {
      integracao_id: c.integracao_id,
      empresa_id: empresa,
      acao: 'diagnostico',
      por: caller.id,
      iniciado,
      ok: false,
      resumo,
      erro: mensagem(err)
    })
    if (err instanceof ErroApi) return json({ ok: false, error: err.message, codigo: err.codigo, execucao_id: id }, err.status)
    throw err
  }
}

// ── o diário do dia ─────────────────────────────────────────────────────────────────────────────────────────────

interface LinhaDiario extends Json {
  id: string
  obra_id: string
  data: string
  situacao: 'rascunho' | 'aprovado'
  externo: Json | null
  retrato: Json | null
}

/** O diário salvo (pelo id ou pela data), ou null. */
async function diarioSalvo(admin: Admin, obraId: string, diarioId: string | null, data: string | null): Promise<LinhaDiario | null> {
  let q = admin.from('obra_diario').select('*')
  q = diarioId ? q.eq('id', diarioId) : q.eq('obra_id', obraId).eq('data', data!)
  const { data: d } = await q.maybeSingle()
  return (d as LinhaDiario | null) ?? null
}

/** A proposta do dia (diario_montar, com a sessão de quem pediu: só a equipe interna monta). */
async function proposta(ctx: CallerContext, obraId: string, data: string): Promise<Json> {
  const { data: p, error } = await ctx.authed.rpc('diario_montar', { _obra_id: obraId, _data: data })
  if (error) throw new ErroApi(error.message, 400, 'DIARIO')
  return (p ?? {}) as Json
}

interface FotoParaEnvio extends FotoDoDiario {
  storage_bucket: string | null
  storage_key: string | null
  mime: string | null
}

/** As fotos da proposta que vão quando o diário nasce aqui: as primeiras, na ordem da hora, com a legenda sugerida. */
function fotosDaProposta(p: Json): FotoParaEnvio[] {
  const cand = Array.isArray(p.fotos) ? (p.fotos as Json[]) : []
  return cand.slice(0, FOTOS_DA_PROPOSTA).map((f, i) => ({
    foto_id: String(f.foto_id),
    legenda: (f.legenda_sugerida as string | null) ?? null,
    ordem: i,
    storage_bucket: (f.storage_bucket as string | null) ?? null,
    storage_key: (f.storage_key as string | null) ?? null,
    mime: (f.mime as string | null) ?? null
  }))
}

/** Uma foto do dia que não está no diário (não vai no envio; a tela oferece incluir no diário). */
interface FotoFora {
  foto_id: string
  legenda_sugerida: string | null
  storage_bucket: string | null
  storage_key: string | null
  hora: string | null
}

const fotosFora = (cand: Json[]): FotoFora[] =>
  cand.map((f) => ({
    foto_id: String(f.foto_id),
    legenda_sugerida: (f.legenda_sugerida as string | null) ?? null,
    storage_bucket: (f.storage_bucket as string | null) ?? null,
    storage_key: (f.storage_key as string | null) ?? null,
    hora: (f.hora as string | null) ?? null
  }))

async function fotosDoDiario(admin: Admin, diarioId: string): Promise<FotoParaEnvio[]> {
  const { data } = await admin
    .from('vw_obra_diario_foto')
    .select('foto_id, legenda, ordem, storage_bucket, storage_key, mime')
    .eq('diario_id', diarioId)
    .eq('excluida', false)
    .order('ordem')
  return (data ?? []) as FotoParaEnvio[]
}

/**
 * O diário do dia no formato da montagem: o salvo (com as demandas do retrato ou da proposta) ou a proposta. `fora`
 * são as fotos do dia que não vão: as que não estão no diário salvo ou, na proposta, as que passam do limite.
 */
async function diarioDoDia(
  ctx: CallerContext,
  obraId: string,
  salvo: LinhaDiario | null,
  data: string
): Promise<{ dia: DiarioDoDia; fotos: FotoParaEnvio[]; fora: FotoFora[]; avisos: string[]; origem: 'diario' | 'proposta' }> {
  if (salvo) {
    const retratoDemandas = (salvo.retrato as Json | null)?.demandas
    const doRetrato = salvo.situacao === 'aprovado' && Array.isArray(retratoDemandas)
    // a proposta do dia dá as demandas do rascunho e as fotos do dia (para dizer as que ficaram fora do diário)
    const avisos: string[] = []
    let p: Json | null = null
    try {
      p = await proposta(ctx, obraId, data)
    } catch (e) {
      if (!doRetrato) throw e
      avisos.push(`Não foi possível conferir se há fotos do dia fora do diário: ${mensagem(e)}`)
    }
    const fotos = await fotosDoDiario(ctx.admin, salvo.id)
    const no = new Set(fotos.map((f) => f.foto_id))
    const cand = Array.isArray(p?.fotos) ? (p?.fotos as Json[]) : []
    return {
      dia: {
        ...(salvo as unknown as DiarioDoDia),
        demandas: doRetrato ? (retratoDemandas as Json[]) : ((p?.demandas as Json[] | undefined) ?? [])
      },
      fotos,
      fora: fotosFora(cand.filter((f) => !no.has(String(f.foto_id)))),
      avisos,
      origem: 'diario'
    }
  }
  const p = await proposta(ctx, obraId, data)
  const cand = Array.isArray(p.fotos) ? (p.fotos as Json[]) : []
  const dia: DiarioDoDia = {
    id: null,
    data,
    clima: (p.clima as DiarioDoDia['clima']) ?? null,
    chuva_mm: (p.chuva_mm as number | null) ?? null,
    expediente_inicio: (p.expediente_inicio as string | null) ?? null,
    expediente_fim: (p.expediente_fim as string | null) ?? null,
    efetivo: (p.efetivo as DiarioDoDia['efetivo']) ?? [],
    equipamentos: (p.equipamentos as DiarioDoDia['equipamentos']) ?? [],
    atividades: (p.atividades as Json[]) ?? [],
    ocorrencias: null,
    comentarios: null,
    demandas: (p.demandas as Json[]) ?? []
  }
  return {
    dia,
    fotos: fotosDaProposta(p),
    fora: fotosFora(cand.slice(FOTOS_DA_PROPOSTA)),
    avisos: Array.isArray(p.avisos) ? (p.avisos as string[]) : [],
    origem: 'proposta'
  }
}

/** Foto escolhida no diário cujo arquivo não existe mais no InfraWork: não tem o que subir. */
const avisoSemArquivo = (n: number): string[] =>
  n
    ? [
        `${n === 1 ? 'Uma foto do diário está' : `${n} fotos do diário estão`} sem o arquivo no sistema e não ${n === 1 ? 'vai' : 'vão'} ao sistema de diário.`
      ]
    : []

/** Avisos da prévia sobre o conteúdo (o que fica de fora ou falta). */
function avisosDoConteudo(
  dia: DiarioDoDia,
  r: RelatorioDoApp,
  origem: 'diario' | 'proposta',
  fotosQueVao: number,
  fotosFora: number,
  cadastroLido: boolean
): string[] {
  const avisos: string[] = []
  // zero vai como zero (quem faltou no dia); só a função sem número fica de fora
  const semQtd = (dia.efetivo ?? []).filter(
    (e) => e?.funcao && (e.quantidade == null || e.quantidade === '' || !(Number(e.quantidade) >= 0))
  ).length
  if (semQtd)
    avisos.push(
      `${semQtd === 1 ? 'Uma função' : `${semQtd} funções`} do efetivo sem quantidade não ${semQtd === 1 ? 'vai' : 'vão'} para a mão de obra: informe no diário do dia.`
    )
  const semCategoria = cadastroLido ? r.maoDeObra.filter((l) => !l.cadastro && !l.categoria).length : 0
  if (semCategoria)
    avisos.push(
      `${semCategoria === 1 ? 'Uma função nova' : `${semCategoria} funções novas`} sem categoria: o cadastro de mão de obra do sistema de diário não tem categoria para copiar. Cadastre lá antes de enviar.`
    )
  if (origem === 'proposta') {
    const fotos = !fotosQueVao
      ? ''
      : fotosFora
        ? ` e leva as ${fotosQueVao} primeiras das ${fotosQueVao + fotosFora} fotos do dia (o limite de um diário)`
        : ` e leva ${fotosQueVao === 1 ? 'a foto do dia' : `as ${fotosQueVao} fotos do dia`}`
    avisos.push(
      `O diário deste dia ainda não foi salvo: a prévia é a proposta dos lançamentos${fotos}. Ajuste no Diário antes, se precisar.`
    )
  }
  if (!r.atividades.length) avisos.push('Nenhuma atividade no dia.')
  return avisos
}

// ── leitura do lado de lá para a prévia e o envio ─────────────────────────────────────────────────────────────

interface LadoDeLa {
  cliente: ClienteDiario
  obra: ObraDeLa
  cadastros: { maoDeObra: ItemDoCadastro[]; equipamentos: ItemDoCadastro[] }
}

async function ladoDeLa(admin: Admin, empresaObra: string, vinc: Vinculo): Promise<LadoDeLa> {
  const c = await credencial(admin, empresaObra)
  if (!c) throw new ErroApi(SEM_CONEXAO, 400, 'SEM_CONEXAO')
  if (vinc.integracao_id !== c.integracao_id) throw new ErroApi(SEM_VINCULO, 400, 'SEM_VINCULO')
  const sessao = await entrar(c.cred)
  const empresaExt = vinc.externo_empresa_id ?? sessao.empresaId ?? sessao.empresas[0]?.id
  if (!empresaExt) throw new ErroApi('A conta do sistema de diário não tem empresa', 400, 'SEM_VINCULO')
  const cliente = new ClienteDiario(sessao, empresaExt)
  const [obras, eqp, mao] = await Promise.all([obrasDeLa(cliente), cliente.get('equipamentos'), cliente.get('mao-de-obra')])
  const obra = obras.find((o) => o.id === vinc.externo_obra_id)
  if (!obra)
    throw new ErroApi(
      `A obra ${vinc.externo_obra_nome ?? vinc.externo_obra_id} não está entre as obras em andamento do sistema de diário`,
      404,
      'NAO_ENCONTRADO'
    )
  return {
    cliente,
    obra,
    cadastros: { equipamentos: itensDoCadastro(eqp), maoDeObra: itensDoCadastro(mao, 'padrao') }
  }
}

/** Os relatórios de lá na data (AAAA-MM-DD). */
async function relatoriosDoDia(cliente: ClienteDiario, obraExt: string, data: string): Promise<Json[]> {
  const rels = lista(
    await cliente.get(`obras/${enc(obraExt)}/relatorios`, { limite: 10, ordem: 'desc', dataInicio: data, dataFim: data })
  )
  // a API pode ignorar o filtro: fica só o que é do dia
  return rels.filter((r) => resumoDoRelatorio(r).data === data)
}

/** As seções do modelo de relatório da obra lá (null = não deu para saber). */
async function secoesDaObra(cliente: ClienteDiario, obra: ObraDeLa) {
  if (!obra.modelo) return null
  try {
    const modelos = lista(await cliente.get(`obras/${enc(obra.id)}/modelos-de-relatorios`))
    const m = modelos.find((x) => idDe(x) === obra.modelo!.id) ?? null
    return secoesDoModelo(m)
  } catch {
    return null
  }
}

// ── ações da obra ──────────────────────────────────────────────────────────────────────────────────────────────
async function acaoDaObra(ctx: CallerContext, acao: string, body: Json): Promise<Response> {
  const { admin, caller } = ctx

  // previa e enviar: a obra pode vir do diário
  let obraId = String(body.obra_id ?? '')
  const diarioId = body.diario_id ? String(body.diario_id) : null
  let salvo: LinhaDiario | null = null
  if ((acao === 'previa' || acao === 'enviar') && diarioId) {
    salvo = await diarioSalvo(admin, obraId, diarioId, null)
    if (!salvo) return json({ ok: false, error: 'Diário não encontrado' }, 404)
    if (obraId && obraId !== salvo.obra_id) return json({ ok: false, error: 'O diário é de outra obra' }, 400)
    obraId = salvo.obra_id
  }
  const obra = await daObra(ctx, obraId)
  if (obra instanceof Response) return obra

  if (acao === 'desvincular') {
    const { error } = await admin
      .from('diario_obra_vinculo')
      .update({ ativo: false, vinculado_por: caller.id })
      .eq('obra_id', obra.id)
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, vinculada: false })
  }

  if (!(await habilitada(admin, obra.empresa_id))) return json({ ok: false, error: SEM_CAPACIDADE }, 403)

  if (acao === 'previa' || acao === 'enviar') {
    const data = salvo?.data ?? dataValida(body.data)
    if (!data) return json({ ok: false, error: 'Informe o dia (data AAAA-MM-DD) ou o diário (diario_id)' }, 400)
    if (!salvo) salvo = await diarioSalvo(admin, obra.id, null, data)
    return acao === 'previa' ? await previa(ctx, obra, data, salvo) : await enviar(ctx, obra, data, salvo, body)
  }

  const c = await credencial(admin, obra.empresa_id)
  if (!c) return json({ ok: false, error: SEM_CONEXAO }, 400)
  const sessao = await entrar(c.cred)
  const vinc = await vinculoDaObra(admin, obra.id)

  if (acao === 'empresas') return json({ ok: true, empresas: sessao.empresas, empresa_login: sessao.empresaId })

  if (acao === 'obras') {
    const emp = empresaDeLa(sessao, body.externo_empresa_id, vinc?.ativo ? vinc.externo_empresa_id : null)
    if (emp instanceof Response) return emp
    const obras = await obrasDeLa(new ClienteDiario(sessao, emp))
    const { data: vincs } = await admin
      .from('diario_obra_vinculo')
      .select('obra_id, externo_obra_id, externo_empresa_id')
      .eq('integracao_id', c.integracao_id)
      .eq('ativo', true)
    const daEmpresa = (vincs ?? []).filter((v) => !v.externo_empresa_id || v.externo_empresa_id === emp)
    const ids = [...new Set(daEmpresa.map((v) => v.obra_id as string))]
    const { data: nossas } = ids.length
      ? await admin.from('obras').select('id, codigo, nome').in('id', ids)
      : { data: [] as Json[] }
    const porId = new Map((nossas ?? []).map((o) => [o.id as string, o]))
    const ligadas = new Map(daEmpresa.map((v) => [v.externo_obra_id as string, porId.get(v.obra_id as string) ?? { id: v.obra_id }]))
    return json({
      ok: true,
      empresa: sessao.empresas.find((e) => e.id === emp) ?? { id: emp, nome: null },
      obras: obras.map((o) => ({
        id: o.id,
        nome: o.nome,
        situacao: o.situacao,
        modelo: o.modelo?.descricao ?? null,
        vinculada_a: ligadas.get(o.id) ?? null
      })),
      vinculo_atual: vinc?.ativo ? vinc.externo_obra_id : null
    })
  }

  if (acao === 'vincular') {
    const emp = empresaDeLa(sessao, body.externo_empresa_id)
    if (emp instanceof Response) return emp
    const ext = String(body.externo_obra_id ?? '').trim()
    if (!ext) return json({ ok: false, error: 'Informe a obra do sistema de diário (externo_obra_id)' }, 400)
    if (ext.length > 100) return json({ ok: false, error: 'Código da obra do sistema de diário longo demais' }, 400)
    const obraExt = (await obrasDeLa(new ClienteDiario(sessao, emp))).find((o) => o.id === ext)
    if (!obraExt)
      return json(
        { ok: false, error: `A obra ${ext} não foi encontrada entre as obras em andamento do sistema de diário`, codigo: 'NAO_ENCONTRADO' },
        404
      )
    const { data: outra } = await admin
      .from('diario_obra_vinculo')
      .select('obra_id')
      .eq('integracao_id', c.integracao_id)
      .eq('externo_obra_id', ext)
      .eq('ativo', true)
      .neq('obra_id', obra.id)
      .maybeSingle()
    if (outra) {
      const { data: o2 } = await admin.from('obras').select('codigo, nome').eq('id', outra.obra_id).maybeSingle()
      return json(
        { ok: false, error: `Esta obra do sistema de diário já está ligada à obra ${[o2?.codigo, o2?.nome].filter(Boolean).join(' — ')}` },
        409
      )
    }
    const empNome = sessao.empresas.find((e) => e.id === emp)?.nome ?? null
    const { error } = await admin.from('diario_obra_vinculo').upsert(
      {
        obra_id: obra.id,
        integracao_id: c.integracao_id,
        externo_empresa_id: emp,
        externo_empresa_nome: empNome?.slice(0, 300) ?? null,
        externo_obra_id: ext,
        externo_obra_nome: obraExt.nome?.slice(0, 300) ?? null,
        ativo: true,
        vinculado_por: caller.id
      },
      { onConflict: 'obra_id' }
    )
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({
      ok: true,
      vinculada: true,
      vinculo: { externo_empresa_id: emp, externo_empresa_nome: empNome, externo_obra_id: ext, externo_obra_nome: obraExt.nome }
    })
  }

  // relatorios: a obra precisa estar ligada (à integração atual)
  if (!vinc?.ativo || vinc.integracao_id !== c.integracao_id) return json({ ok: false, error: SEM_VINCULO }, 400)
  const emp = empresaDeLa(sessao, null, vinc.externo_empresa_id)
  if (emp instanceof Response) return emp
  const cliente = new ClienteDiario(sessao, emp)
  const ext = vinc.externo_obra_id
  const obraExterna = { id: ext, nome: vinc.externo_obra_nome ?? null, empresa: vinc.externo_empresa_nome ?? null }
  const rid = String(body.relatorio_id ?? '').trim()
  if (rid) {
    const o = objeto(await cliente.get(`obras/${enc(ext)}/relatorios/${enc(rid)}`))
    return json({ ok: true, obra_externa: obraExterna, relatorio: resumoDoRelatorio(o), conteudo: o })
  }
  const limite = Math.min(100, Math.max(1, Math.trunc(Number(body.limite ?? 10)) || 10))
  const ordem = body.ordem === 'asc' ? 'asc' : 'desc'
  const rels = lista(await cliente.get(`obras/${enc(ext)}/relatorios`, { limite, ordem }))
  return json({ ok: true, obra_externa: obraExterna, limite, ordem, relatorios: rels.map(resumoDoRelatorio) })
}

// ── prévia ──────────────────────────────────────────────────────────────────────────────────────────────────────
async function previa(
  ctx: CallerContext,
  obra: { id: string; empresa_id: string },
  data: string,
  salvo: LinhaDiario | null
): Promise<Response> {
  const { admin } = ctx
  const { dia, fotos, fora: fotosForaDoDia, avisos, origem } = await diarioDoDia(ctx, obra.id, salvo, data)
  const vinc = await vinculoDaObra(admin, obra.id)
  let externo: Json | null = null
  let cadastros: LadoDeLa['cadastros'] = { maoDeObra: [], equipamentos: [] }
  let fora: string[] = []
  const avisosDeLa: string[] = []
  let relatorio = montarRelatorioDoApp(dia, fotos, cadastros)
  if (vinc?.ativo) {
    try {
      const la = await ladoDeLa(admin, obra.empresa_id, vinc)
      cadastros = la.cadastros
      relatorio = montarRelatorioDoApp(dia, fotos, cadastros)
      const doDia = (await relatoriosDoDia(la.cliente, la.obra.id, data)).map(resumoDoRelatorio)
      const idEnviado = (salvo?.externo as Json | null)?.id ?? null
      fora = foraDoModelo(relatorio, await secoesDaObra(la.cliente, la.obra))
      externo = {
        empresa: { id: la.cliente.empresaId, nome: vinc.externo_empresa_nome },
        obra: { id: la.obra.id, nome: la.obra.nome ?? vinc.externo_obra_nome },
        modelo: la.obra.modelo,
        relatorios_do_dia: doDia.map((r) => ({ ...r, deste_diario: !!idEnviado && r.id === idEnviado }))
      }
    } catch (e) {
      if (!(e instanceof ErroApi)) throw e
      avisosDeLa.push(`Não foi possível ler o sistema de diário: ${e.message}`)
    }
  }
  return json({
    ok: true,
    data,
    origem,
    diario: salvo
      ? { id: salvo.id, situacao: salvo.situacao, aprovado_em: salvo.aprovado_em ?? null, externo: salvo.externo ?? null }
      : null,
    vinculada: !!vinc?.ativo,
    externo,
    relatorio,
    fotos: fotos.map((f) => ({ foto_id: f.foto_id, descricao: f.legenda, storage_bucket: f.storage_bucket, storage_key: f.storage_key })),
    // as fotos do dia que não estão no diário: não vão (a tela oferece incluir no diário antes de enviar)
    fotos_fora: origem === 'diario' ? fotosForaDoDia : [],
    fora_do_modelo: fora,
    avisos: [
      ...avisosDoConteudo(dia, relatorio, origem, fotos.length, fotosForaDoDia.length, !!externo),
      ...avisoSemArquivo(fotos.filter((f) => !f.storage_bucket || !f.storage_key).length),
      ...avisos,
      ...avisosDeLa
    ]
  })
}

// ── envio ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** O que o envio criou lá (para atualizar sem duplicar na próxima vez). */
interface ItensEnviados {
  atividades: string[]
  ocorrencias: string[]
  comentarios: string[]
  /** foto_id do InfraWork → "arquivo" da foto lá */
  fotos: Record<string, string>
}

const semItens = (): ItensEnviados => ({ atividades: [], ocorrencias: [], comentarios: [], fotos: {} })

function itensAnteriores(externo: Json | null, relatorioId: string): ItensEnviados {
  const it = externo?.itens as Partial<ItensEnviados> | undefined
  if (!it || externo?.id !== relatorioId) return semItens()
  return {
    atividades: Array.isArray(it.atividades) ? it.atividades.map(String) : [],
    ocorrencias: Array.isArray(it.ocorrencias) ? it.ocorrencias.map(String) : [],
    comentarios: Array.isArray(it.comentarios) ? it.comentarios.map(String) : [],
    fotos: it.fotos && typeof it.fotos === 'object' ? { ...(it.fotos as Record<string, string>) } : {}
  }
}

/** Apaga lá um item que o envio anterior criou (o que já não existe lá não é erro). */
async function apagar(cliente: ClienteDiario, caminho: string, consulta?: Record<string, string | boolean>): Promise<void> {
  try {
    await cliente.chamar('DELETE', caminho, { consulta })
  } catch (e) {
    if (!(e instanceof ErroApi && e.codigo === 'NAO_ENCONTRADO')) throw e
  }
}

/** Salva o diário do dia (da proposta, se ainda não existe) e aprova, com a sessão de quem pediu. */
async function salvarEAprovar(ctx: CallerContext, obraId: string, data: string, salvo: LinhaDiario | null): Promise<LinhaDiario> {
  let id = salvo?.id ?? null
  if (!id) {
    const p = await proposta(ctx, obraId, data)
    const dados = {
      data,
      clima: p.clima ?? null,
      chuva_mm: p.chuva_mm ?? null,
      expediente_inicio: p.expediente_inicio ?? null,
      expediente_fim: p.expediente_fim ?? null,
      efetivo: p.efetivo ?? [],
      equipamentos: p.equipamentos ?? [],
      atividades: p.atividades ?? [],
      fotos: fotosDaProposta(p).map((f, i) => ({ foto_id: f.foto_id, legenda: f.legenda, ordem: i }))
    }
    const { data: novo, error } = await ctx.authed.rpc('diario_salvar', { _obra_id: obraId, _dados: dados })
    if (error) throw new ErroApi(`Não foi possível salvar o diário do dia: ${error.message}`, 400, 'DIARIO')
    id = String(novo)
  }
  const atual = salvo?.id ? salvo : await diarioSalvo(ctx.admin, obraId, id, null)
  if (atual?.situacao !== 'aprovado') {
    const { error } = await ctx.authed.rpc('diario_aprovar', { _diario_id: id })
    if (error) throw new ErroApi(`Não foi possível aprovar o diário do dia: ${error.message}`, 400, 'DIARIO')
  }
  const d = await diarioSalvo(ctx.admin, obraId, id, null)
  if (!d) throw new ErroApi('Diário não encontrado depois de aprovar', 500, 'DIARIO')
  return d
}

async function enviar(
  ctx: CallerContext,
  obra: { id: string; empresa_id: string },
  data: string,
  salvoAntes: LinhaDiario | null,
  body: Json
): Promise<Response> {
  const { admin, caller } = ctx
  const comeco = Date.now()
  const existente = body.existente === 'usar' || body.existente === 'novo' ? body.existente : null
  // continuar: a rodada anterior deixou fotos pendentes; esta sobe o resto sem refazer atividades e textos
  const continuar = body.continuar === true
  const maxFotos =
    typeof body.max_fotos === 'number' && Number.isInteger(body.max_fotos) && body.max_fotos > 0 ? body.max_fotos : Infinity
  const vinc = await vinculoDaObra(admin, obra.id)
  const c = await credencial(admin, obra.empresa_id)
  if (!c) return json({ ok: false, error: SEM_CONEXAO }, 400)
  if (!vinc?.ativo || vinc.integracao_id !== c.integracao_id) return json({ ok: false, error: SEM_VINCULO }, 400)

  let salvo = salvoAntes
  if (body.aprovar === true) salvo = await salvarEAprovar(ctx, obra.id, data, salvo)
  if (!salvo) return json({ ok: false, error: 'Este dia ainda não tem diário: salve e aprove antes de enviar' }, 400)
  if (salvo.situacao !== 'aprovado')
    return json({ ok: false, error: 'Aprove o diário antes de enviar ao sistema de diário de obra' }, 400)

  const iniciado = new Date().toISOString()
  const externoAntes = (salvo.externo as Json | null) ?? null
  const base: Json = { diario_id: salvo.id, data, obra_externa: vinc.externo_obra_id, empresa_externa: vinc.externo_empresa_id }
  // o que já foi feito lá nesta rodada (vai para o diário mesmo se a rodada falhar no meio)
  let relatorioId: string | null = null
  let numero: unknown = null
  const feitos = semItens()
  let cliente: ClienteDiario | null = null
  const criados = { equipamentos: 0, maoDeObra: 0 }

  try {
    const la = await ladoDeLa(admin, obra.empresa_id, vinc)
    cliente = la.cliente
    const { dia, fotos } = await diarioDoDia(ctx, obra.id, salvo, data)
    const r = montarRelatorioDoApp(dia, fotos, la.cadastros)
    const obraExt = la.obra.id
    const rota = (s = '') => `obras/${enc(obraExt)}/relatorios${s}`

    // 1. o relatório: o que este diário criou antes, um do dia (se pedido) ou um novo
    let anteriores = semItens()
    const idAnterior = typeof externoAntes?.id === 'string' && externoAntes.obra_externa === obraExt ? externoAntes.id : null
    if (idAnterior) {
      try {
        await cliente.get(rota(`/${enc(idAnterior)}`))
        relatorioId = idAnterior
        anteriores = itensAnteriores(externoAntes, idAnterior)
      } catch (e) {
        if (!(e instanceof ErroApi && e.codigo === 'NAO_ENCONTRADO')) throw e
      }
    }
    if (!relatorioId) {
      const doDia = await relatoriosDoDia(cliente, obraExt, data)
      if (doDia.length && !existente) {
        return json(
          {
            ok: false,
            codigo: 'RELATORIO_EXISTENTE',
            error: `O dia ${r.data} já tem relatório no sistema de diário (${doDia
              .map((x) => `nº ${String(resumoDoRelatorio(x).numero ?? '?')}`)
              .join(', ')}). Escolha completar esse relatório ou criar outro.`,
            relatorios: doDia.map(resumoDoRelatorio)
          },
          409
        )
      }
      if (doDia.length && existente === 'usar') relatorioId = idDe(doDia[0])
      else {
        if (!la.obra.modelo) throw new ErroApi('A obra de lá não tem modelo de relatório', 400, 'SEM_MODELO')
        const criado = objeto(
          await cliente.chamar('POST', rota(), {
            corpo: corpoDaCriacao(r, la.obra.modelo.id),
            consulta: existente === 'novo' ? { 'criar-novo': true } : undefined
          })
        )
        if (criado.relatorioJaExiste && existente !== 'usar')
          throw new ErroApi(`O dia ${r.data} já tem relatório no sistema de diário`, 409, 'RELATORIO_EXISTENTE')
        relatorioId = idDe(criado)
        numero = criado.numero ?? null
      }
      if (!relatorioId) throw new ErroApi('O sistema de diário não devolveu o relatório criado', 502, 'ERRO_EXTERNO')
    }
    const rel = (s = '') => rota(`/${enc(relatorioId!)}${s}`)
    // continuação de um envio com fotos pendentes no mesmo relatório: atividades, ocorrências e comentários ficam
    const soFotos = continuar && !!idAnterior && relatorioId === idAnterior

    // 2. os itens que este diário criou antes saem (as fotos ficam e são conferidas abaixo)
    if (soFotos) {
      feitos.atividades = [...anteriores.atividades]
      feitos.ocorrencias = [...anteriores.ocorrencias]
      feitos.comentarios = [...anteriores.comentarios]
    } else {
      for (const id of anteriores.atividades) await apagar(cliente, rel(`/atividade/${enc(id)}`))
      for (const id of anteriores.ocorrencias) await apagar(cliente, rel(`/ocorrencia/${enc(id)}`))
      for (const id of anteriores.comentarios) await apagar(cliente, rel(`/comentario/${enc(id)}`))
    }
    feitos.fotos = { ...anteriores.fotos }

    // 3. o que falta no cadastro de lá
    const itens = { maoDeObra: new Map<string, ItemDoCadastro>(), equipamentos: new Map<string, ItemDoCadastro>() }
    for (const [tipo, linhas, rotaCad] of [
      ['maoDeObra', r.maoDeObra, 'mao-de-obra-padrao'],
      ['equipamentos', r.equipamentos, 'equipamentos']
    ] as const) {
      for (const l of linhas) {
        let item = l.cadastro
        if (!item) {
          const novo = objeto(
            await cliente.chamar('POST', rotaCad, {
              corpo: corpoDoCadastro(tipo === 'equipamentos' ? 'equipamento' : 'maoDeObra', l.descricao, l.categoria)
            })
          )
          const id = idDe(novo)
          if (!id) throw new ErroApi(`O sistema de diário não devolveu o cadastro de ${l.descricao}`, 502, 'ERRO_EXTERNO')
          item = { _id: id, descricao: nomeDe(novo) ?? l.descricao, categoria: (novo.categoria as Json | null) ?? null }
          criados[tipo]++
        }
        itens[tipo].set(chaveDaLinha(l), item)
      }
    }

    // 4. atividades, ocorrências e comentários
    if (!soFotos) {
      for (const a of r.atividades) {
        const tarefaId = crypto.randomUUID()
        await cliente.chamar('POST', rel('/atividade'), { corpo: corpoDaAtividade(a, tarefaId) })
        feitos.atividades.push(tarefaId)
      }
      for (const o of r.ocorrencias) {
        const id = crypto.randomUUID()
        await cliente.chamar('POST', rel('/ocorrencia'), { corpo: corpoDaOcorrencia(o, id) })
        feitos.ocorrencias.push(id)
      }
      for (const t of r.comentarios) {
        const resp = objeto(await cliente.chamar('POST', rel('/comentario'), { corpo: corpoDoComentario(t) }))
        const id = idDe(resp)
        if (id) feitos.comentarios.push(id)
      }
    }

    // 5. fotos: a que saiu do diário sai de lá; a que ficou tem a legenda conferida (na continuação já foi); a nova
    //    sobe. A rodada para no prazo (ou em max_fotos), sempre depois de subir pelo menos uma: o que faltar fica em
    //    fotos_pendentes e o envio seguinte, com continuar, sobe o resto.
    const vao = new Map(r.fotos.map((f) => [f.foto_id, f.descricao]))
    for (const [fotoId, arquivo] of Object.entries(feitos.fotos)) {
      if (vao.has(fotoId)) {
        if (soFotos) continue
        const d = vao.get(fotoId)
        await cliente.chamar('PUT', rel(`/fotos/${enc(arquivo)}`), {
          consulta: { salvarRelatorio: true, ...(d ? { descricao: d } : {}) }
        })
      } else {
        await apagar(cliente, rel(`/fotos/${enc(arquivo)}`), { salvarRelatorio: true })
        delete feitos.fotos[fotoId]
      }
    }
    const porId = new Map(fotos.map((f) => [f.foto_id, f]))
    let subidas = 0
    let pendentes = 0
    let semArquivo = 0
    for (const f of r.fotos) {
      if (feitos.fotos[f.foto_id]) continue
      const origem = porId.get(f.foto_id)
      if (!origem?.storage_bucket || !origem.storage_key) {
        semArquivo++
        continue
      }
      if (subidas >= maxFotos || (subidas > 0 && Date.now() - comeco > PRAZO_DAS_FOTOS_MS)) {
        pendentes++
        continue
      }
      const { data: blob, error } = await admin.storage.from(origem.storage_bucket).download(origem.storage_key)
      if (error || !blob) throw new ErroApi(`Não foi possível ler a foto ${f.descricao ?? f.foto_id}`, 500, 'FOTO')
      const nome = origem.storage_key.split('/').pop() || `${f.foto_id}.jpg`
      feitos.fotos[f.foto_id] = await cliente.enviarFoto(obraExt, relatorioId, blob, nome, {
        salvarRelatorio: true,
        ...(f.descricao ? { descricao: f.descricao } : {})
      })
      subidas++
    }

    // 6. o relatório (lido de novo, com os itens): horário, clima, mão de obra e equipamentos
    const atual = objeto(await cliente.get(rel()))
    numero = atual.numero ?? numero
    await cliente.chamar('PUT', rel(), {
      corpo: prepararParaSalvar(relatorioAtualizado(atual, r, itens)),
      consulta: SALVAR_SO_O_RELATORIO
    })

    const execucao = await registrar(admin, {
      integracao_id: vinc.integracao_id,
      empresa_id: obra.empresa_id,
      obra_id: obra.id,
      acao: 'envio',
      por: caller.id,
      iniciado,
      ok: true,
      resumo: {
        ...base,
        externo_id: relatorioId,
        numero,
        atualizado: relatorioId === idAnterior,
        atividades: feitos.atividades.length,
        ocorrencias: feitos.ocorrencias.length,
        comentarios: feitos.comentarios.length,
        fotos: Object.keys(feitos.fotos).length,
        fotos_nesta_rodada: subidas,
        fotos_pendentes: pendentes,
        fotos_sem_arquivo: semArquivo,
        continuacao: soFotos,
        cadastros_criados: criados,
        chamadas: cliente.chamadas
      }
    })
    const agora = new Date().toISOString()
    const externo = {
      id: relatorioId,
      numero,
      situacao: 'enviado',
      enviado_em: agora,
      obra_externa: obraExt,
      empresa_externa: la.cliente.empresaId,
      itens: feitos,
      // fotos que ainda não subiram (o prazo da rodada acabou) e as do diário sem arquivo no InfraWork
      fotos_pendentes: pendentes,
      fotos_sem_arquivo: semArquivo,
      ultima_tentativa: { em: agora, ok: true, execucao_id: execucao }
    }
    await admin.from('obra_diario').update({ externo }).eq('id', salvo.id)
    return json({
      ok: true,
      enviado: true,
      externo,
      execucao_id: execucao,
      cadastros_criados: criados,
      fotos_enviadas: Object.keys(feitos.fotos).length,
      fotos_pendentes: pendentes,
      fotos_sem_arquivo: semArquivo
    })
  } catch (e) {
    const codigo = e instanceof ErroApi ? e.codigo : 'ERRO'
    const erro = mensagem(e)
    const execucao = await registrar(admin, {
      integracao_id: vinc.integracao_id,
      empresa_id: obra.empresa_id,
      obra_id: obra.id,
      acao: 'envio',
      por: caller.id,
      iniciado,
      ok: false,
      resumo: { ...base, codigo, externo_id: relatorioId, chamadas: cliente?.chamadas ?? [] },
      erro
    })
    // o que ficou feito lá entra no diário: o próximo envio atualiza o mesmo relatório em vez de duplicar
    const agora = new Date().toISOString()
    const externo = {
      ...(externoAntes ?? {}),
      ...(relatorioId
        ? { id: relatorioId, numero, obra_externa: vinc.externo_obra_id, empresa_externa: cliente?.empresaId ?? null, itens: feitos }
        : {}),
      ultima_tentativa: { em: agora, ok: false, codigo, erro, execucao_id: execucao }
    }
    await admin.from('obra_diario').update({ externo }).eq('id', salvo.id)
    return json({ ok: false, enviado: false, codigo, error: erro, execucao_id: execucao }, e instanceof ErroApi ? e.status : 500)
  }
}

Deno.serve(async (req) => {
  const pre = handlePreflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  let body: Json = {}
  try {
    body = await req.json()
  } catch { /* sem corpo */ }
  const acao = String(body.acao ?? '')

  const ctx = await resolveCaller(req)
  if (ctx instanceof Response) return ctx

  try {
    if (acao === 'status') return await acaoStatus(ctx, body)
    if (['conectar', 'desconectar', 'diagnostico'].includes(acao)) return await acaoDaEmpresa(ctx, acao, body)
    if (['empresas', 'obras', 'vincular', 'desvincular', 'relatorios', 'previa', 'enviar'].includes(acao))
      return await acaoDaObra(ctx, acao, body)
    return json({ ok: false, error: 'Ação desconhecida' }, 400)
  } catch (e) {
    if (e instanceof ErroApi) return json({ ok: false, error: e.message, codigo: e.codigo }, e.status)
    return json({ ok: false, error: mensagem(e) }, 500)
  }
})
