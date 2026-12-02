// POST /functions/v1/diario-obra — conector do sistema externo de diário de obra (diariodeobra.app) de uma empresa.
// Nenhuma tela fala com o sistema de diário: só esta função, com o token guardado no Vault (integracao tipo
// 'diario_obra'). A API de lá e o ponto único da gravação estão em api.ts.
//
// Da empresa (god informa empresa_id; adm usa a sua):
//   { acao: 'conectar', token }   testa o token (GET v1/empresa) e guarda no Vault
//   { acao: 'desconectar' }       apaga o token; os vínculos das obras saem junto
//   { acao: 'diagnostico' }       lê, sem gravar nada lá, a empresa, os cadastros, as obras e o desenho (chaves e
//                                 tipos) de um relatório de lá; guarda o resultado em integracao_execucao
//   { acao: 'status' }            a conexão
// Da obra (quem planeja a obra; informa obra_id):
//   { acao: 'status' }                                      a conexão, o vínculo da obra e as últimas execuções dela
//   { acao: 'obras' }                                       as obras de lá, com as que já estão ligadas
//   { acao: 'vincular', externo_obra_id }                   liga a obra à obra de lá (confere que ela existe lá)
//   { acao: 'desvincular' }                                 desliga
//   { acao: 'relatorios', limite?, ordem?, relatorio_id? }  os relatórios de lá da obra ligada (ou um), para conferir
//   { acao: 'enviar', diario_id }                           manda o diário aprovado. Enquanto a gravação não for
//                                                           confirmada (api.ts), responde 501 GRAVACAO_NAO_CONFIRMADA
// Cada envio (com ou sem sucesso) e cada diagnóstico ficam em integracao_execucao. A empresa precisa da capacidade
// `diario_obra` (status e desconectar respondem sem ela). A URL base vem de DIARIO_OBRA_API_URL (padrão: a oficial).

import { handlePreflight, json } from '../_shared/cors.ts'
import { assertRole, resolveCaller, type CallerContext } from '../_shared/auth.ts'
import {
  chamar,
  configuracaoDaGravacao,
  dataDe,
  ErroApi,
  esqueleto,
  gravarRelatorio,
  idDe,
  lista,
  montarRelatorio,
  nomeDe,
  objeto,
  situacaoDe,
  urlBase,
  type DiarioParaEnvio
} from './api.ts'

const TIPO = 'diario_obra'
const CAPACIDADE = 'diario_obra'
const SEM_CONEXAO = 'O sistema de diário de obra ainda não foi conectado: conecte em Gerencial › Integrações.'
const SEM_CAPACIDADE = 'O sistema de diário de obra não está habilitado para esta empresa.'
const SEM_VINCULO = 'Esta obra ainda não está ligada a uma obra do sistema de diário de obra (ação vincular).'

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

async function habilitada(admin: Admin, empresa: string): Promise<boolean> {
  const { data, error } = await admin.rpc('empresa_tem', { _empresa_id: empresa, _chave: CAPACIDADE, _padrao: false })
  if (error) throw new Error(error.message)
  return data === true
}

/** O token guardado da empresa, ou null se o sistema de diário não foi conectado. */
async function credencial(admin: Admin, empresa: string): Promise<{ integracao_id: string; token: string } | null> {
  const { data, error } = await admin.rpc('integracao_segredo', { _empresa_id: empresa, _tipo: TIPO }).maybeSingle()
  if (error) throw new Error(error.message)
  const d = data as { integracao_id: string; segredo: string } | null
  return d ? { integracao_id: d.integracao_id, token: d.segredo } : null
}

/** A obra, se quem chama planeja a obra (a regra é a do banco, perguntada com a sessão de quem chama). */
async function daObra(
  ctx: CallerContext,
  obraId: string
): Promise<{ id: string; empresa_id: string; nome: string; codigo: string | null } | Response> {
  if (!obraId) return json({ ok: false, error: 'Informe a obra' }, 400)
  const { data: pode, error } = await ctx.authed.rpc('pode_planejar_obra', { _obra_id: obraId })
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

/** Quantos itens tem cada cadastro de lá (sem os valores). */
function resumoDosCadastros(cad: unknown): Json {
  if (Array.isArray(cad)) return { itens: cad.length }
  const out: Json = {}
  for (const [k, v] of Object.entries(objeto(cad)).slice(0, 60))
    out[k] = Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v as Json).length : typeof v
  return out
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
      .select('externo_obra_id, externo_obra_nome, ativo, updated_at')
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
    gravacao_confirmada: configuracaoDaGravacao() !== null,
    conexao: i
      ? {
          empresa: i.config?.empresa ?? null,
          empresa_id_externo: i.config?.empresa_id_externo ?? null,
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
    const token = String(body.token ?? '').trim()
    if (!token) return json({ ok: false, error: 'Informe o token gerado no sistema de diário de obra' }, 400)
    if (token.length > 4000 || /\s/.test(token))
      return json({ ok: false, error: 'Token inválido: cole o token inteiro, sem espaços' }, 400)
    const emp = objeto(await chamar(token, 'v1/empresa'))
    const config = { empresa: nomeDe(emp), empresa_id_externo: idDe(emp), servidor: servidor() }
    const { error } = await admin.rpc('integracao_gravar', {
      _empresa_id: empresa,
      _tipo: TIPO,
      _config: config,
      _segredo: token,
      _por: caller.id
    })
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, conectada: true, empresa: { id: config.empresa_id_externo, nome: config.empresa } })
  }

  // diagnostico
  const cred = await credencial(admin, empresa)
  if (!cred) return json({ ok: false, error: SEM_CONEXAO }, 400)
  const iniciado = new Date().toISOString()
  const resumo: Json = { servidor: servidor() }
  try {
    const emp = objeto(await chamar(cred.token, 'v1/empresa'))
    resumo.empresa = { id: idDe(emp), nome: nomeDe(emp), campos: Object.keys(emp).slice(0, 60) }
    resumo.cadastros = resumoDosCadastros(await chamar(cred.token, 'v1/cadastros'))
    const obras = lista(await chamar(cred.token, 'v1/obras'))
    resumo.obras = {
      total: obras.length,
      amostra: obras.slice(0, 5).map((o) => ({ id: idDe(o), nome: nomeDe(o) })),
      campos: obras[0] ? Object.keys(obras[0]).slice(0, 60) : []
    }
    // um relatório que já existe lá, para ver o desenho (é por ele que a gravação vai ser ajustada): o da obra ligada
    // ou, sem vínculo, o da primeira obra
    const { data: vinc } = await admin
      .from('diario_obra_vinculo')
      .select('externo_obra_id')
      .eq('integracao_id', cred.integracao_id)
      .eq('ativo', true)
      .limit(1)
    const obraExt = (vinc?.[0]?.externo_obra_id as string | undefined) ?? (obras[0] ? idDe(obras[0]) : null)
    if (obraExt) {
      const rels = lista(
        await chamar(cred.token, `v1/obras/${enc(obraExt)}/relatorios`, { consulta: { limite: 1, ordem: 'desc' } })
      )
      const relId = rels[0] ? idDe(rels[0]) : null
      resumo.relatorio_exemplo = {
        obra_externa: obraExt,
        encontrados: rels.length,
        id: relId,
        esqueleto_da_lista: rels[0] ? esqueleto(rels[0]) : null,
        esqueleto: relId
          ? esqueleto(await chamar(cred.token, `v1/obras/${enc(obraExt)}/relatorios/${enc(relId)}`))
          : null
      }
    }
    const id = await registrar(admin, {
      integracao_id: cred.integracao_id,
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
      integracao_id: cred.integracao_id,
      empresa_id: empresa,
      acao: 'diagnostico',
      por: caller.id,
      iniciado,
      ok: false,
      resumo,
      erro: mensagem(err)
    })
    if (err instanceof ErroApi)
      return json({ ok: false, error: err.message, codigo: err.codigo, execucao_id: id }, err.status)
    throw err
  }
}

// ── ações da obra ──────────────────────────────────────────────────────────────────────────────────────────────
async function acaoDaObra(ctx: CallerContext, acao: string, body: Json): Promise<Response> {
  const { admin, caller } = ctx

  // enviar: a obra vem do diário
  let obraId = String(body.obra_id ?? '')
  let diario: Json | null = null
  if (acao === 'enviar') {
    const diarioId = String(body.diario_id ?? '')
    if (!diarioId) return json({ ok: false, error: 'Informe o diário (diario_id)' }, 400)
    const { data } = await admin.from('obra_diario').select('*').eq('id', diarioId).maybeSingle()
    if (!data) return json({ ok: false, error: 'Diário não encontrado' }, 404)
    if (obraId && obraId !== data.obra_id) return json({ ok: false, error: 'O diário é de outra obra' }, 400)
    diario = data as Json
    obraId = String(data.obra_id)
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
  if (diario && diario.situacao !== 'aprovado')
    return json({ ok: false, error: 'Aprove o diário antes de enviar ao sistema de diário de obra' }, 400)
  const cred = await credencial(admin, obra.empresa_id)
  if (!cred) return json({ ok: false, error: SEM_CONEXAO }, 400)

  if (acao === 'obras') {
    const obras = lista(await chamar(cred.token, 'v1/obras'))
    const { data: vincs } = await admin
      .from('diario_obra_vinculo')
      .select('obra_id, externo_obra_id')
      .eq('integracao_id', cred.integracao_id)
      .eq('ativo', true)
    const ids = [...new Set((vincs ?? []).map((v) => v.obra_id as string))]
    const { data: nossas } = ids.length
      ? await admin.from('obras').select('id, codigo, nome').in('id', ids)
      : { data: [] as Json[] }
    const porId = new Map((nossas ?? []).map((o) => [o.id as string, o]))
    const ligadas = new Map(
      (vincs ?? []).map((v) => [v.externo_obra_id as string, porId.get(v.obra_id as string) ?? { id: v.obra_id }])
    )
    return json({
      ok: true,
      obras: obras.map((o) => {
        const id = idDe(o)
        return { id, nome: nomeDe(o), situacao: situacaoDe(o), vinculada_a: id ? ligadas.get(id) ?? null : null }
      }),
      vinculo_atual: (vincs ?? []).find((v) => v.obra_id === obra.id)?.externo_obra_id ?? null
    })
  }

  if (acao === 'vincular') {
    const ext = String(body.externo_obra_id ?? '').trim()
    if (!ext) return json({ ok: false, error: 'Informe a obra do sistema de diário (externo_obra_id)' }, 400)
    if (ext.length > 100) return json({ ok: false, error: 'Código da obra do sistema de diário longo demais' }, 400)
    let obraExt: Json
    try {
      obraExt = objeto(await chamar(cred.token, `v1/obras/${enc(ext)}`))
    } catch (e) {
      if (e instanceof ErroApi && e.codigo === 'NAO_ENCONTRADO')
        return json(
          { ok: false, error: `A obra ${ext} não foi encontrada no sistema de diário de obra`, codigo: 'NAO_ENCONTRADO' },
          404
        )
      throw e
    }
    const nome = (nomeDe(obraExt) ?? (body.externo_obra_nome ? String(body.externo_obra_nome) : null))?.slice(0, 300) ?? null
    const { data: outra } = await admin
      .from('diario_obra_vinculo')
      .select('obra_id')
      .eq('integracao_id', cred.integracao_id)
      .eq('externo_obra_id', ext)
      .eq('ativo', true)
      .neq('obra_id', obra.id)
      .maybeSingle()
    if (outra) {
      const { data: o2 } = await admin.from('obras').select('codigo, nome').eq('id', outra.obra_id).maybeSingle()
      return json(
        {
          ok: false,
          error: `Esta obra do sistema de diário já está ligada à obra ${[o2?.codigo, o2?.nome].filter(Boolean).join(' — ')}`
        },
        409
      )
    }
    const { error } = await admin.from('diario_obra_vinculo').upsert(
      {
        obra_id: obra.id,
        integracao_id: cred.integracao_id,
        externo_obra_id: ext,
        externo_obra_nome: nome,
        ativo: true,
        vinculado_por: caller.id
      },
      { onConflict: 'obra_id' }
    )
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, vinculada: true, vinculo: { externo_obra_id: ext, externo_obra_nome: nome } })
  }

  // relatorios e enviar: a obra precisa estar ligada (à integração atual)
  const { data: vinc } = await admin
    .from('diario_obra_vinculo')
    .select('externo_obra_id, externo_obra_nome, integracao_id, ativo')
    .eq('obra_id', obra.id)
    .maybeSingle()
  if (!vinc?.ativo || vinc.integracao_id !== cred.integracao_id) return json({ ok: false, error: SEM_VINCULO }, 400)
  const ext = String(vinc.externo_obra_id)
  const obraExterna = { id: ext, nome: vinc.externo_obra_nome ?? null }

  if (acao === 'relatorios') {
    const rid = String(body.relatorio_id ?? '').trim()
    if (rid) {
      const r = await chamar(cred.token, `v1/obras/${enc(ext)}/relatorios/${enc(rid)}`)
      const o = objeto(r)
      return json({
        ok: true,
        obra_externa: obraExterna,
        relatorio: { id: idDe(o), data: dataDe(o), numero: o.numero ?? null, situacao: situacaoDe(o) },
        conteudo: r
      })
    }
    const limite = Math.min(100, Math.max(1, Math.trunc(Number(body.limite ?? 10)) || 10))
    const ordem = body.ordem === 'asc' ? 'asc' : 'desc'
    const rels = lista(await chamar(cred.token, `v1/obras/${enc(ext)}/relatorios`, { consulta: { limite, ordem } }))
    return json({
      ok: true,
      obra_externa: obraExterna,
      limite,
      ordem,
      relatorios: rels.map((o) => ({ id: idDe(o), data: dataDe(o), numero: o.numero ?? null, situacao: situacaoDe(o) }))
    })
  }

  // enviar
  const d = diario as Json & DiarioParaEnvio & { externo: Json | null; obra_id: string }
  if (d.externo && typeof d.externo === 'object' && d.externo.id)
    return json(
      {
        ok: false,
        error: `Este diário já foi enviado ao sistema de diário (relatório ${d.externo.id}): a atualização de um relatório enviado ainda não foi confirmada`,
        codigo: 'JA_ENVIADO'
      },
      409
    )
  const { data: fotos } = await admin
    .from('vw_obra_diario_foto')
    .select('legenda, storage_key, ordem')
    .eq('diario_id', d.id)
    .eq('excluida', false)
    .order('ordem')
  const relatorio = montarRelatorio(d, (fotos ?? []) as Array<{ legenda: string | null; storage_key: string | null }>)
  const iniciado = new Date().toISOString()
  const base = { diario_id: d.id, data: d.data, obra_externa: ext }
  try {
    const r = await gravarRelatorio(cred.token, ext, relatorio)
    const execucao = await registrar(admin, {
      integracao_id: cred.integracao_id,
      empresa_id: obra.empresa_id,
      obra_id: obra.id,
      acao: 'envio',
      por: caller.id,
      iniciado,
      ok: true,
      resumo: { ...base, externo_id: r.id, resposta: r.resposta }
    })
    const externo = {
      id: r.id,
      situacao: r.situacao ?? 'enviado',
      enviado_em: new Date().toISOString(),
      obra_externa: ext,
      ultima_tentativa: { em: new Date().toISOString(), ok: true, execucao_id: execucao }
    }
    await admin.from('obra_diario').update({ externo }).eq('id', d.id)
    return json({ ok: true, enviado: true, externo, execucao_id: execucao })
  } catch (e) {
    const codigo = e instanceof ErroApi ? e.codigo : 'ERRO'
    const erro = mensagem(e)
    const execucao = await registrar(admin, {
      integracao_id: cred.integracao_id,
      empresa_id: obra.empresa_id,
      obra_id: obra.id,
      acao: 'envio',
      por: caller.id,
      iniciado,
      ok: false,
      resumo: { ...base, codigo, relatorio },
      erro
    })
    const externo = {
      ...((d.externo as Json | null) ?? {}),
      ultima_tentativa: { em: new Date().toISOString(), ok: false, codigo, erro, execucao_id: execucao }
    }
    await admin.from('obra_diario').update({ externo }).eq('id', d.id)
    return json(
      {
        ok: false,
        enviado: false,
        codigo,
        error: erro,
        execucao_id: execucao,
        ...(codigo === 'GRAVACAO_NAO_CONFIRMADA' ? { relatorio } : {})
      },
      e instanceof ErroApi ? e.status : 500
    )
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
    if (['obras', 'vincular', 'desvincular', 'relatorios', 'enviar'].includes(acao)) return await acaoDaObra(ctx, acao, body)
    return json({ ok: false, error: 'Ação desconhecida' }, 400)
  } catch (e) {
    if (e instanceof ErroApi) return json({ ok: false, error: e.message, codigo: e.codigo }, e.status)
    return json({ ok: false, error: mensagem(e) }, 500)
  }
})
