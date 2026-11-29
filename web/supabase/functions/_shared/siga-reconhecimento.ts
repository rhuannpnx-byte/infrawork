// Reconhecimento do SIGA para o Carreteiro e a Parte Diária: a estrutura real das tabelas de movimentação
// (mvt_*), das visões e dos cadastros que esses módulos usam, e uma amostra dos cadastros de um projeto, para
// montar a cópia local de teste. Só LEITURA. Nada de senha, CPF ou e-mail sai daqui.

import { consultar, type ConexaoSiga } from './siga.ts'

type Linha = Record<string, unknown>

/** Tabelas cuja estrutura interessa aos dois módulos (as mvt_* entram todas). */
const TABELAS = [
  'cdt_mve', 'cdt_mve_transferencia', 'cdt_mve_tem_mve', 'cdt_contrato', 'cdt_contrato_item', 'cdt_forma_remuneracao',
  'cdt_unidade_contrato', 'cdt_local_carga', 'cdt_local_descarga_pavimento_rodoviario',
  'cdt_local_descarga_pavimento_urbana', 'cdt_obra', 'cdt_obra_tp_projeto', 'cdt_obra_tem_servico_executado',
  'cdt_subgrupo', 'cdt_subgrupo_tem_servico_executado', 'cdt_grupo', 'cdt_fornecedor', 'cdt_formulario',
  'cdt_projeto', 'cdt_servico_executado', 'cdt_unidade', 'cdt_material', 'cdt_equipe', 'cdt_encarregado',
  'cdt_projeto_tem_equipe', 'sys_pessoa', 'sys_empresa', 'sys_empresa_tem_usuario', 'sys_usuario',
  'sys_usuario_tem_usuario', 'sys_usuario_tem_projeto', 'sys_usuario_tem_projeto_historico', 'sys_configuracao',
  'sys_metodo', 'sys_modulo', 'sys_pacote', 'sys_plano', 'sys_permissao', 'sys_permissao_tem_metodo',
  'sys_plano_tem_permissao', 'sys_usuario_tem_permissao'
]
const VISOES = [
  'vw_cdt_mve_transferencia', 'vw_sys_usuario_tem_projeto_historico', 'vw_mvt_medicao_gerada',
  'mvt_movimentacao_historico'
]
/** Colunas que nunca saem do SIGA, em tabela nenhuma. */
const SENSIVEL = /(senha|password|cpf|cnpj|rg\b|email|e_mail|telefone|celular|token|hash|salt|endereco|cep\b|nascimento)/i

const tentar = async <T>(f: () => Promise<T>): Promise<T | { erro: string }> => {
  try {
    return await f()
  } catch (e) {
    return { erro: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300) }
  }
}

/** Tira as colunas sensíveis e encurta texto e binário, para a amostra não carregar o que não precisa. */
function limpar(linhas: Linha[]): Linha[] {
  return linhas.map((l) =>
    Object.fromEntries(
      Object.entries(l)
        .filter(([k]) => !SENSIVEL.test(k))
        .map(([k, v]) => [
          k,
          v instanceof Uint8Array ? `(binário, ${v.length} bytes)` : typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v
        ])
    )
  )
}

/** A estrutura das tabelas de movimentação e dos cadastros delas, as visões, os gatilhos e o fuso do servidor. */
export async function estruturaDaMovimentacao(con: ConexaoSiga): Promise<Record<string, unknown>> {
  const mvt = await consultar<{ tabela: string; tipo: string; linhas: string | null }>(
    con,
    `select table_name as tabela, table_type as tipo, table_rows as linhas
       from information_schema.tables
      where table_schema = database() and (table_name like 'mvt\\_%' or table_name like 'vw\\_%')
      order by table_name`
  )
  const nomes = [...new Set([...TABELAS, ...VISOES, ...mvt.filter((t) => t.tabela.startsWith('mvt_')).map((t) => t.tabela)])]
  const colunas = await consultar<Linha>(
    con,
    `select table_name as tabela, column_name as coluna, ordinal_position as ordem, column_type as tipo,
            is_nullable as nulo, column_default as padrao, column_key as chave, extra as extra
       from information_schema.columns
      where table_schema = database() and table_name in (?)
      order by table_name, ordinal_position`,
    [nomes]
  )
  const indices = await tentar(() =>
    consultar<Linha>(
      con,
      `select table_name as tabela, index_name as indice, non_unique as nao_unico,
              group_concat(column_name order by seq_in_index) as colunas
         from information_schema.statistics
        where table_schema = database() and table_name like 'mvt\\_%'
        group by table_name, index_name, non_unique`
    )
  )
  const chaves = await tentar(() =>
    consultar<Linha>(
      con,
      `select table_name as tabela, column_name as coluna, referenced_table_name as ref_tabela,
              referenced_column_name as ref_coluna
         from information_schema.key_column_usage
        where table_schema = database() and referenced_table_name is not null and table_name like 'mvt\\_%'`
    )
  )
  const gatilhos = await tentar(() =>
    consultar<Linha>(
      con,
      `select event_object_table as tabela, trigger_name as gatilho, action_timing as quando,
              event_manipulation as evento, left(action_statement, 1500) as corpo
         from information_schema.triggers
        where trigger_schema = database() and (event_object_table like 'mvt\\_%' or event_object_table in (?))`,
      [TABELAS]
    )
  )
  const visoes = await tentar(() =>
    consultar<Linha>(
      con,
      `select table_name as visao, left(view_definition, 6000) as definicao
         from information_schema.views where table_schema = database() and table_name in (?)`,
      [VISOES]
    )
  )
  const rotinas = await tentar(() =>
    consultar<Linha>(
      con,
      `select routine_name as rotina, routine_type as tipo,
              case when routine_name in ('proc_km_real_atualiza') then left(routine_definition, 4000) end as corpo
         from information_schema.routines
        where routine_schema = database() and (routine_name like '%mvt%' or routine_name like '%carreteiro%'
              or routine_name like '%km_real%' or routine_name like '%medicao%')`
    )
  )
  // o fuso define o que NOW() grava em *_cadastrador_dh; o modo SQL diz se texto longo demais é erro ou é cortado
  const servidor = await tentar(() =>
    consultar<Linha>(
      con,
      `select @@session.time_zone as fuso_sessao, @@global.time_zone as fuso_global, @@system_time_zone as fuso_sistema,
              date_format(now(), '%Y-%m-%d %H:%i:%s') as agora, date_format(utc_timestamp(), '%Y-%m-%d %H:%i:%s') as agora_utc,
              @@session.sql_mode as modo_sql`
    )
  )
  const faltam = nomes.filter((n) => !colunas.some((c) => c.tabela === n))
  return { tabelas_mvt: mvt, colunas, indices, chaves_estrangeiras: chaves, gatilhos, visoes, rotinas, servidor, nao_encontradas: faltam }
}

/**
 * Os cadastros de um projeto que o Carreteiro e a Parte Diária usam, e os últimos lançamentos dele. Cada bloco é
 * lido por conta própria: um nome de coluna diferente do esperado vira `{ erro }` naquele bloco e os outros seguem.
 */
export async function amostraDoProjeto(con: ConexaoSiga, projeto: number): Promise<Record<string, unknown>> {
  const ler = (sql: string, params: unknown[] = []) => tentar(async () => limpar(await consultar<Linha>(con, sql, params)))
  const ids = (r: unknown, coluna: string): number[] => {
    const v = Array.isArray(r) ? [...new Set(r.map((l) => Number((l as Linha)[coluna])).filter((n) => n > 0))] : []
    return v.length > 0 ? v : [0]
  }

  const obras = await ler('select * from cdt_obra where obra_projeto_id = ? limit 300', [projeto])
  const obraIds = ids(obras, 'obra_id')
  const itens = await ler(
    `select * from cdt_contrato_item where contrato_item_projeto_id = ? and contrato_item_deletado = 'N'
      order by contrato_item_id desc limit 1500`,
    [projeto]
  )
  const mveIds = ids(itens, 'contrato_item_mve_id')
  const servicoIds = ids(itens, 'contrato_item_servico_executado_id')
  const historico = await ler(
    'select * from sys_usuario_tem_projeto_historico where usuario_tem_projeto_historico_projeto_id = ? limit 300',
    [projeto]
  )
  const doProjeto = await ler('select * from sys_usuario_tem_projeto where usuario_tem_projeto_projeto_id = ? limit 500', [projeto])
  const usuarioIds = [
    ...new Set([...ids(historico, 'usuario_tem_projeto_historico_chefe_equipe_id'), ...ids(doProjeto, 'usuario_tem_projeto_usuario_id')])
  ]
  const fichas = await ler(
    `select * from mvt_carreteiro where carreteiro_obra_id in (?) order by carreteiro_id desc limit 60`,
    [obraIds]
  )
  const fichaIds = ids(fichas, 'carreteiro_id')
  const linhasMve = await ler('select * from mvt_mve where mve_obra_id in (?) order by mve_id desc limit 250', [obraIds])

  return {
    projeto,
    cdt_projeto: await ler('select * from cdt_projeto where projeto_id = ?', [projeto]),
    cdt_obra: obras,
    cdt_obra_tp_projeto: await ler('select * from cdt_obra_tp_projeto limit 50'),
    cdt_contrato_item: itens,
    cdt_forma_remuneracao: await ler('select * from cdt_forma_remuneracao limit 200'),
    cdt_unidade_contrato: await ler('select * from cdt_unidade_contrato limit 200'),
    cdt_mve: await ler('select * from cdt_mve where mve_id in (?) limit 800', [mveIds]),
    cdt_mve_transferencia: await ler(
      'select * from cdt_mve_transferencia where mve_transferencia_mve_id in (?) order by mve_transferencia_id desc limit 2500',
      [mveIds]
    ),
    cdt_local_carga: await ler('select * from cdt_local_carga where local_carga_projeto_id = ? limit 500', [projeto]),
    cdt_local_descarga_pavimento_rodoviario: await ler(
      'select * from cdt_local_descarga_pavimento_rodoviario where local_descarga_pavimento_rodoviario_projeto_id = ? limit 500',
      [projeto]
    ),
    cdt_local_descarga_pavimento_urbana: await ler(
      'select * from cdt_local_descarga_pavimento_urbana where local_descarga_pavimento_urbana_projeto_id = ? limit 500',
      [projeto]
    ),
    cdt_servico_executado: await ler('select * from cdt_servico_executado where servico_executado_id in (?) limit 800', [servicoIds]),
    cdt_obra_tem_servico_executado: await ler(
      'select * from cdt_obra_tem_servico_executado where obra_tem_servico_executado_obra_id in (?) limit 3000',
      [obraIds]
    ),
    cdt_subgrupo: await ler('select * from cdt_subgrupo limit 500'),
    cdt_subgrupo_tem_servico_executado: await ler('select * from cdt_subgrupo_tem_servico_executado limit 4000'),
    cdt_grupo: await ler('select * from cdt_grupo limit 200'),
    sys_usuario_tem_projeto: doProjeto,
    sys_usuario_tem_projeto_historico: historico,
    // do usuário só o que identifica: nada de senha, documento ou contato
    sys_usuario: await ler(
      `select usuario_id, usuario_login, usuario_nome, usuario_inativo, usuario_deletado
         from sys_usuario where usuario_id in (?) limit 600`,
      [usuarioIds]
    ),
    sys_usuario_tem_usuario: await ler(
      `select * from sys_usuario_tem_usuario
        where usuario_tem_usuario_usuario_id in (?) or usuario_tem_usuario_chefe_equipe_id in (?) limit 800`,
      [usuarioIds, usuarioIds]
    ),
    sys_empresa_tem_usuario: await ler(
      'select * from sys_empresa_tem_usuario where empresa_tem_usuario_usuario_id in (?) limit 800',
      [usuarioIds]
    ),
    sys_configuracao: await ler(
      `select configuracao_chave, configuracao_valor, configuracao_inativo, configuracao_deletado
         from sys_configuracao where configuracao_chave like 'MVT\\_%' limit 50`
    ),
    sys_metodo: await ler(`select * from sys_metodo where metodo_nome like 'mvt%' limit 300`),
    mvt_carreteiro: fichas,
    mvt_carreteiro_rodoviario: await ler(
      'select * from mvt_carreteiro_rodoviario where carreteiro_rodoviario_carreteiro_id in (?) limit 800',
      [fichaIds]
    ),
    mvt_carreteiro_urbana: await ler(
      'select * from mvt_carreteiro_urbana where carreteiro_urbana_carreteiro_id in (?) limit 400',
      [fichaIds]
    ),
    mvt_mve: linhasMve,
    mvt_equipamento_pequeno: await ler(
      'select * from mvt_equipamento_pequeno where equipamento_pequeno_obra_id in (?) order by equipamento_pequeno_id desc limit 80',
      [obraIds]
    )
  }
}
