// O conector do SIGA no nível da obra: os projetos e cadastros de lá (para vincular) e a leitura da produção.
// Só LÊ o SIGA. As colunas são as reais, conferidas pelo diagnóstico (web/docs/siga/MAPEAMENTO.md).

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { consultar, type ConexaoSiga } from './siga.ts'
import { faixaDaEstaca, type EixoDoLocal } from './siga-estaca.ts'
import { separarObs } from './siga-obs-medida.ts'

const VIVO = `p.controle_producao_deletado = 'N' and p.controle_producao_inativo = 'N'`
const LOTE = 1500

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
/** Código do SIGA: zero e vazio são "sem". */
const cod = (v: unknown): number | null => {
  const n = num(v)
  return n && n > 0 ? n : null
}
const txt = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim()
  return s === '' ? null : s
}

/**
 * As viagens do Carreteiro de um projeto, uma linha por viagem: do terceiro (filhas de mvt_carreteiro) e da frota
 * própria (filhas da linha do dia em mvt_mve), rodoviárias e urbanas. Só o que não está excluído.
 */
const VIAGENS_DO_PROJETO = ['rodoviario', 'urbana']
  .flatMap((t) => [
    `select c.carreteiro_dt_movimentacao as dt, v.carreteiro_${t}_servico_executado_id as servico_id,
            v.carreteiro_${t}_volume as volume
       from mvt_carreteiro_${t} v
       join mvt_carreteiro c on c.carreteiro_id = v.carreteiro_${t}_carreteiro_id and c.carreteiro_deletado = 'N'
       join cdt_obra o on o.obra_id = c.carreteiro_obra_id
      where o.obra_projeto_id = ? and v.carreteiro_${t}_deletado = 'N'`,
    `select m.mve_dt_movimentacao as dt, v.carreteiro_${t}_servico_executado_id as servico_id,
            v.carreteiro_${t}_volume as volume
       from mvt_carreteiro_${t} v
       join mvt_mve m on m.mve_id = v.carreteiro_${t}_mvt_mve_id and m.mve_deletado = 'N'
       join cdt_obra o on o.obra_id = m.mve_obra_id
      where o.obra_projeto_id = ? and v.carreteiro_${t}_deletado = 'N'`
  ])
  .join('\n union all\n')
const PROJETO_4X = (projeto: number): number[] => [projeto, projeto, projeto, projeto]

export interface ProjetoSiga {
  id: number
  codigo: string
  obras: string | null
}

/** Os projetos ativos do SIGA, com as obras de cada um (para reconhecer na hora de vincular). */
export async function listarProjetos(con: ConexaoSiga): Promise<ProjetoSiga[]> {
  const linhas = await consultar<{ id: number; codigo: string; obras: string | null }>(
    con,
    `select p.projeto_id as id, p.projeto_codigo as codigo,
            (select group_concat(distinct o.obra_nome order by o.obra_nome separator ' | ')
               from cdt_obra o
              where o.obra_projeto_id = p.projeto_id and o.obra_deletado = 'N' and o.obra_inativo = 'N') as obras
       from cdt_projeto p
      where p.projeto_inativo = 'N' and p.projeto_deletado = 'N'
      order by p.projeto_codigo`
  )
  return linhas.map((l) => ({
    id: Number(l.id),
    codigo: String(l.codigo ?? '').trim(),
    obras: txt(l.obras)?.slice(0, 160) ?? null
  }))
}

export interface CadastroSiga {
  id: number
  nome: string
  /** quantos lançamentos do projeto usam este registro */
  lancamentos: number
  ultimo: string | null
}
export interface CadastrosSiga {
  servicos: Array<
    CadastroSiga & {
      unidade: string | null
      material: string | null
      material_unidade: string | null
      /** serviço do Carreteiro (viagens), e não da Produção: `lancamentos` conta as viagens */
      carreteiro?: boolean
      /** os trechos do SIGA em que o serviço foi lançado (para o vínculo por local), do mais usado ao menos */
      locais?: Array<{ id: number; lancamentos: number }>
    }
  >
  equipes: Array<CadastroSiga & { encarregado_id: number | null; encarregado: string | null }>
  encarregados: CadastroSiga[]
  locais: CadastroSiga[]
}

/**
 * O que o projeto usa no SIGA: o que está no cadastro do projeto e o que já apareceu em algum lançamento dele
 * (o histórico tem equipe e trecho que saíram do cadastro).
 */
export async function listarCadastros(con: ConexaoSiga, projeto: number): Promise<CadastrosSiga> {
  const uso = async (coluna: string): Promise<Map<number, { n: number; ultimo: string | null; nome: string | null }>> => {
    const nome = coluna.replace(/_id$/, '_nome')
    const temNome = coluna !== 'controle_producao_servico_executado_id'
    const linhas = await consultar<{ id: number; n: number; ultimo: string | null; nome: string | null }>(
      con,
      `select p.${coluna} as id, count(*) as n, max(p.controle_producao_dt) as ultimo,
              ${temNome ? `max(p.${nome})` : 'null'} as nome
         from pnj_controle_producao p
        where p.controle_producao_projeto_id = ? and ${VIVO} and p.${coluna} is not null
        group by p.${coluna}`,
      [projeto]
    )
    return new Map(
      linhas
        .filter((l) => cod(l.id) != null)
        .map((l) => [Number(l.id), { n: Number(l.n), ultimo: txt(l.ultimo), nome: txt(l.nome) }])
    )
  }
  const [usoServico, usoEquipe, usoEnc, usoLocal] = [
    await uso('controle_producao_servico_executado_id'),
    await uso('controle_producao_equipe_id'),
    await uso('controle_producao_encarregado_id'),
    await uso('controle_producao_trecho_id')
  ]
  // em que trechos cada serviço foi lançado: o vínculo do serviço pode ter uma regra por trecho
  const usoServicoLocal = await consultar<{ sv: unknown; tr: unknown; n: unknown }>(
    con,
    `select p.controle_producao_servico_executado_id as sv, p.controle_producao_trecho_id as tr, count(*) as n
       from pnj_controle_producao p
      where p.controle_producao_projeto_id = ? and ${VIVO}
        and p.controle_producao_servico_executado_id is not null and p.controle_producao_trecho_id is not null
      group by p.controle_producao_servico_executado_id, p.controle_producao_trecho_id`,
    [projeto]
  )
  const locaisDoServico = new Map<number, Array<{ id: number; lancamentos: number }>>()
  for (const l of usoServicoLocal) {
    const sv = cod(l.sv)
    const tr = cod(l.tr)
    if (sv == null || tr == null) continue
    const lista = locaisDoServico.get(sv) ?? []
    lista.push({ id: tr, lancamentos: Number(l.n ?? 0) })
    locaisDoServico.set(sv, lista)
  }
  for (const lista of locaisDoServico.values()) lista.sort((a, b) => b.lancamentos - a.lancamentos || a.id - b.id)
  const ids = (m: Map<number, unknown>): number[] => (m.size > 0 ? [...m.keys()] : [0])
  const comUso = <T extends { id: number; nome: string }>(
    cadastro: T[],
    usados: Map<number, { n: number; ultimo: string | null; nome: string | null }>
  ): Array<T & CadastroSiga> => {
    const porId = new Map(cadastro.map((c) => [c.id, c]))
    // o que só existe no histórico entra com o nome que ficou gravado no lançamento
    for (const [id, u] of usados)
      if (!porId.has(id)) porId.set(id, { id, nome: u.nome ?? `(código ${id})` } as T)
    return [...porId.values()]
      .map((c) => ({ ...c, lancamentos: usados.get(c.id)?.n ?? 0, ultimo: usados.get(c.id)?.ultimo ?? null }))
      .sort((a, b) => b.lancamentos - a.lancamentos || a.nome.localeCompare(b.nome))
  }

  const servicos = await consultar<Record<string, unknown>>(
    con,
    `select s.servico_executado_id as id, s.servico_executado_nome as nome, u.unidade_nome as unidade,
            m.material_nome as material, mu.unidade_nome as material_unidade
       from cdt_servico_executado s
       left join cdt_unidade u on u.unidade_id = s.servico_executado_unidade_id
       left join cdt_material m on m.material_id = s.servico_executado_material_id
       left join cdt_unidade mu on mu.unidade_id = m.material_unidade_id
      where s.servico_executado_id in (?)
         or s.servico_executado_id in (
              select ps.projeto_tem_servico_executado_servico_executado_id
                from cdt_projeto_tem_servico_executado ps
               where ps.projeto_tem_servico_executado_projeto_id = ?)`,
    [ids(usoServico), projeto]
  )
  const equipes = await consultar<Record<string, unknown>>(
    con,
    `select e.equipe_id as id, e.equipe_nome as nome,
            pe.projeto_tem_equipe_encarregado_id as encarregado_id, en.encarregado_nome as encarregado
       from cdt_equipe e
       left join cdt_projeto_tem_equipe pe
              on pe.projeto_tem_equipe_equipe_id = e.equipe_id and pe.projeto_tem_equipe_projeto_id = ?
       left join cdt_encarregado en on en.encarregado_id = pe.projeto_tem_equipe_encarregado_id
      where e.equipe_id in (?) or pe.projeto_tem_equipe_equipe_id is not null`,
    [projeto, ids(usoEquipe)]
  )
  const encarregados = await consultar<Record<string, unknown>>(
    con,
    `select en.encarregado_id as id, en.encarregado_nome as nome
       from cdt_encarregado en
      where en.encarregado_id in (?)
         or en.encarregado_id in (
              select pe.projeto_tem_equipe_encarregado_id from cdt_projeto_tem_equipe pe
               where pe.projeto_tem_equipe_projeto_id = ?)`,
    [ids(usoEnc), projeto]
  )
  const locais = await consultar<Record<string, unknown>>(
    con,
    // "techo" é o nome real da coluna no SIGA
    `select t.projeto_tem_trecho_id as id, t.projeto_tem_techo_trecho as nome
       from cdt_projeto_tem_trecho t
      where t.projeto_tem_trecho_projeto_id = ?
        and t.projeto_tem_trecho_inativo = 'N' and t.projeto_tem_trecho_deletado = 'N'`,
    [projeto]
  )

  const limpo = <T extends Record<string, unknown>>(linhas: T[]): Array<T & { id: number; nome: string }> => {
    const vistos = new Set<number>()
    const out: Array<T & { id: number; nome: string }> = []
    for (const l of linhas) {
      const id = cod(l.id)
      if (id == null || vistos.has(id)) continue
      vistos.add(id)
      out.push({ ...l, id, nome: txt(l.nome) ?? `(código ${id})` })
    }
    return out
  }
  // Serviços do Carreteiro do projeto: os que têm item de contrato de carreteiro e os que já tiveram viagem. Ligados
  // a um serviço do orçamento marcado como "lançado por viagens", as viagens deles viram produção. Se as tabelas
  // de movimentação não puderem ser lidas, a lista vem sem eles (a tela dos outros vínculos não para por isso).
  let doCarreteiro: Array<Record<string, unknown>> = []
  try {
    doCarreteiro = await consultar<Record<string, unknown>>(
      con,
      `select s.servico_executado_id as id, s.servico_executado_nome as nome, u.unidade_nome as unidade,
              coalesce(x.n, 0) as n, x.ultimo
         from cdt_servico_executado s
         left join cdt_unidade u on u.unidade_id = s.servico_executado_unidade_id
         left join (select y.servico_id, count(*) as n, max(y.dt) as ultimo
                      from (${VIAGENS_DO_PROJETO}) y group by y.servico_id) x on x.servico_id = s.servico_executado_id
        where x.servico_id is not null
           or s.servico_executado_id in (
                select i.contrato_item_servico_executado_id
                  from cdt_contrato_item i
                  join cdt_forma_remuneracao fr on fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
                 where i.contrato_item_projeto_id = ? and i.contrato_item_deletado = 'N' and fr.forma_remuneracao_tp = 'C')`,
      [...PROJETO_4X(projeto), projeto]
    )
  } catch { /* SIGA sem as tabelas do carreteiro, ou sem acesso a elas */ }
  const daProducao = comUso(limpo(servicos), usoServico)
  const jaListados = new Set(daProducao.map((s) => s.id))

  return {
    servicos: [
      ...daProducao.map((s) => ({
        id: s.id,
        nome: s.nome,
        lancamentos: s.lancamentos,
        ultimo: s.ultimo,
        unidade: txt(s.unidade),
        material: txt(s.material),
        material_unidade: txt(s.material_unidade),
        locais: locaisDoServico.get(s.id) ?? []
      })),
      ...limpo(doCarreteiro)
        .filter((s) => !jaListados.has(s.id))
        .map((s) => ({
          id: s.id,
          nome: s.nome,
          lancamentos: Number(s.n ?? 0),
          ultimo: txt(s.ultimo),
          unidade: txt(s.unidade),
          material: null,
          material_unidade: null,
          carreteiro: true
        }))
        .sort((a, b) => b.lancamentos - a.lancamentos || a.nome.localeCompare(b.nome))
    ],
    equipes: comUso(limpo(equipes), usoEquipe).map((e) => ({
      id: e.id,
      nome: e.nome,
      lancamentos: e.lancamentos,
      ultimo: e.ultimo,
      encarregado_id: cod(e.encarregado_id),
      encarregado: txt(e.encarregado)
    })),
    encarregados: comUso(limpo(encarregados), usoEnc).map((e) => ({
      id: e.id,
      nome: e.nome,
      lancamentos: e.lancamentos,
      ultimo: e.ultimo
    })),
    locais: comUso(limpo(locais), usoLocal).map((l) => ({
      id: l.id,
      nome: l.nome,
      lancamentos: l.lancamentos,
      ultimo: l.ultimo
    }))
  }
}

export interface VinculoObra {
  obra_id: string
  integracao_id: string
  externo_projeto_id: number
  data_corte: string | null
}

export interface ResumoSync {
  lidos: number
  novos: number
  alterados: number
  iguais: number
  removidos: number
  erros: Array<{ externo_id: number; erro: string }>
  /** Produção que veio das viagens do carreteiro (serviços marcados como lançados por viagens). */
  viagens?: { novos: number; alterados: number; removidos: number } | { erro: string }
  /**
   * Fichas de carreteiro de frota própria que esperavam a parte diária do dia (quem preenche é a função siga, depois
   * da leitura): as que entraram no SIGA nesta rodada, as que continuam esperando, as que expiraram ou foram
   * recusadas e as que não puderam ser tentadas.
   */
  frota_propria?: { anexadas: number; aguardando: number; recusadas: number; erros: number } | { erro: string }
}

async function assinar(o: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(o))
  const hash = await crypto.subtle.digest('SHA-1', bytes)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Lê os lançamentos do projeto no SIGA e aplica no InfraWork (siga_aplicar_producao). */
export async function sincronizarObra(
  admin: SupabaseClient,
  con: ConexaoSiga,
  v: VinculoObra
): Promise<ResumoSync> {
  // os locais vinculados a um eixo, para a estaca virar posição
  const [{ data: dePara }, { data: trechos }] = await Promise.all([
    admin.from('integracao_de_para').select('externo_id, interno_id').eq('obra_id', v.obra_id).eq('tipo', 'local'),
    admin
      .from('obra_trecho')
      .select('id, tipo, unidade_espaco_padrao, marcador_valor_inicial, geometry_sentido')
      .eq('obra_id', v.obra_id)
  ])
  const eixos = new Map<number, EixoDoLocal>()
  for (const d of dePara ?? []) {
    const t = (trechos ?? []).find((x) => x.id === d.interno_id)
    if (!t || t.tipo !== 'eixo') continue
    eixos.set(Number(d.externo_id), {
      unidade: t.unidade_espaco_padrao,
      marcador_inicial: Number(t.marcador_valor_inicial ?? 0),
      sentido: t.geometry_sentido === 'invertido' ? 'invertido' : 'natural'
    })
  }

  const filtros = ['p.controle_producao_projeto_id = ?']
  const params: unknown[] = [v.externo_projeto_id]
  if (v.data_corte) {
    filtros.push('p.controle_producao_dt >= ?')
    params.push(v.data_corte)
  }
  const lidas = await consultar<Record<string, unknown>>(
    con,
    `select p.controle_producao_id as id, p.controle_producao_app_uuid as app_uuid, p.controle_producao_dt as dt,
            p.controle_producao_servico_executado_id as servico_id, s.servico_executado_nome as servico,
            p.controle_producao_servico_executado_qtd as qtd,
            p.controle_producao_servico_executado_unidade_nome as unidade,
            p.controle_producao_equipe_id as equipe_id, p.controle_producao_equipe_nome as equipe,
            p.controle_producao_encarregado_id as encarregado_id, p.controle_producao_encarregado_nome as encarregado,
            p.controle_producao_material_nome as material, p.controle_producao_material_qtd as material_qtd,
            p.controle_producao_material_unidade_nome as material_unidade,
            p.controle_producao_trecho_id as trecho_id, p.controle_producao_trecho_nome as trecho,
            p.controle_producao_estaca as estaca, p.controle_producao_estaca_inicial as estaca_inicial,
            p.controle_producao_estaca_final as estaca_final, p.controle_producao_chuva as chuva,
            p.controle_producao_obs as obs, p.controle_producao_cadastrador_nome as cadastrador,
            p.controle_producao_inativo as inativo, p.controle_producao_deletado as deletado
       from pnj_controle_producao p
       left join cdt_servico_executado s on s.servico_executado_id = p.controle_producao_servico_executado_id
      where ${filtros.join(' and ')}
      order by p.controle_producao_id`,
    params
  )

  const vivos: number[] = []
  const linhas: Array<Record<string, unknown>> = []
  for (const l of lidas) {
    const externo_id = Number(l.id)
    const excluido = l.deletado === 'S' || l.inativo === 'S'
    if (excluido) {
      linhas.push({ externo_id, app_uuid: txt(l.app_uuid), excluido: true })
      continue
    }
    vivos.push(externo_id)
    const trecho_id = cod(l.trecho_id)
    const eixo = trecho_id != null ? eixos.get(trecho_id) : undefined
    const faixa = eixo
      ? faixaDaEstaca({ estaca: txt(l.estaca), inicial: txt(l.estaca_inicial), final: txt(l.estaca_final) }, eixo)
      : null
    const material = txt(l.material)
    const linha = {
      externo_id,
      app_uuid: txt(l.app_uuid),
      data: txt(l.dt),
      servico_id: cod(l.servico_id),
      servico: txt(l.servico),
      unidade: txt(l.unidade),
      quantidade: num(l.qtd) ?? 0,
      equipe_id: cod(l.equipe_id),
      equipe: txt(l.equipe),
      encarregado_id: cod(l.encarregado_id),
      encarregado: txt(l.encarregado),
      trecho_id,
      trecho: txt(l.trecho),
      estaca: txt(l.estaca),
      estaca_inicial: txt(l.estaca_inicial),
      estaca_final: txt(l.estaca_final),
      pos_inicio_m: faixa?.inicio_m ?? null,
      pos_fim_m: faixa?.fim_m ?? null,
      obs: txt(l.obs),
      cadastrador: txt(l.cadastrador),
      chuva: l.chuva === 'S',
      material: material
        ? { nome: material, quantidade: num(l.material_qtd) ?? 0, unidade: txt(l.material_unidade) }
        : null
    }
    // A observação também vai separada do resumo que o conector põe no começo ("[Sul · 4,00 m · TP 03] texto"): o
    // banco usa o texto sem o resumo no lançamento que nasceu aqui e tem o que entra nele. Fora da assinatura, que
    // continua a mesma de antes (a linha que não mudou no SIGA não é reaplicada).
    const obs = separarObs(linha.obs)
    linhas.push({ ...linha, obs_texto: obs.texto, obs_resumo: obs.resumo, assinatura: await assinar(linha) })
  }

  const resumo: ResumoSync = { lidos: lidas.length, novos: 0, alterados: 0, iguais: 0, removidos: 0, erros: [] }
  for (let i = 0; i < Math.max(linhas.length, 1); i += LOTE) {
    const ultimo = i + LOTE >= linhas.length
    const { data, error } = await admin.rpc('siga_aplicar_producao', {
      _obra_id: v.obra_id,
      _linhas: linhas.slice(i, i + LOTE),
      _vivos: ultimo ? vivos : null
    })
    if (error) throw new Error(error.message)
    const r = data as Omit<ResumoSync, 'lidos'>
    resumo.novos += r.novos
    resumo.alterados += r.alterados
    resumo.iguais += r.iguais
    resumo.removidos += r.removidos
    resumo.erros.push(...(r.erros ?? []))
  }
  // Viagens do carreteiro que viram produção: só dos serviços do SIGA ligados a um serviço do orçamento marcado
  // como "lançado por viagens". O conjunto inteiro é trocado a cada leitura (a ficha excluída no SIGA sai daqui).
  try {
    const { data: marcados, error: mErr } = await admin
      .from('integracao_de_para')
      .select('externo_id, interno_id')
      .eq('obra_id', v.obra_id)
      .eq('tipo', 'servico')
      .eq('ignorado', false)
      .not('interno_id', 'is', null)
    if (mErr) throw new Error(mErr.message)
    const itens = [...new Set((marcados ?? []).map((m) => m.interno_id as string))]
    const { data: porViagem, error: pErr } = itens.length
      ? await admin.from('servico_parametro').select('item_orcamentario_id').eq('modo_lancamento', 'viagens').in('item_orcamentario_id', itens)
      : { data: [], error: null }
    if (pErr) throw new Error(pErr.message)
    const deViagem = new Set((porViagem ?? []).map((x) => x.item_orcamentario_id as string))
    const servicos = [...new Set((marcados ?? []).filter((m) => deViagem.has(m.interno_id as string)).map((m) => Number(m.externo_id)))]
    const linhasViagens = servicos.length
      ? await consultar<Record<string, unknown>>(
          con,
          `select date_format(x.dt, '%Y-%m-%d') as data, x.servico_id, sum(x.volume) as volume, count(*) as viagens
             from (${VIAGENS_DO_PROJETO}) x
            where x.dt is not null and x.servico_id in (?) ${v.data_corte ? 'and x.dt >= ?' : ''}
            group by x.dt, x.servico_id`,
          [...PROJETO_4X(v.externo_projeto_id), servicos, ...(v.data_corte ? [v.data_corte] : [])]
        )
      : []
    const { data: aplicado, error: aErr } = await admin.rpc('siga_aplicar_viagens', {
      _obra_id: v.obra_id,
      _linhas: linhasViagens.map((l) => ({
        data: txt(l.data),
        servico_id: Number(l.servico_id),
        volume: num(l.volume) ?? 0,
        viagens: Number(l.viagens ?? 0)
      }))
    })
    if (aErr) throw new Error(aErr.message)
    const a = aplicado as { novos: number; alterados: number; removidos: number }
    if (a.novos + a.alterados + a.removidos > 0 || servicos.length > 0) resumo.viagens = a
  } catch (e) {
    // a leitura da produção vale mesmo que a das viagens falhe
    resumo.viagens = { erro: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) }
  }
  return resumo
}
