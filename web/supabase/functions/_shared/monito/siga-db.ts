// Portado do Monito Mobile (backend/src/db/sigaWrite.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou só o encanamento (imports e conexão).
// Aqui só o que o Carreteiro usa. No Monito há um pool; aqui cada requisição abre a sua conexão com a credencial
// da empresa (Vault) e `pool()` devolve a conexão da requisição em curso.
import type mysql from 'npm:mysql2@3.11.5/promise'
import { agoraNoSiga, pool, withTransaction } from './ctx.ts'
import type { ResultadoCalculo } from './carreteiro-regras.ts'

export { withTransaction }

/** Verifica se o usuário tem permissão no projeto (SELECT no sys_usuario_tem_projeto). */
export async function userHasProjeto(usuarioId: number, projetoId: number): Promise<boolean> {
  // Admins veem todos os projetos — replicamos a regra do auth.service.ts:
  // se não tem nenhuma linha em sys_usuario_tem_projeto, é admin.
  const [vinculos] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM sys_usuario_tem_projeto WHERE usuario_tem_projeto_usuario_id = ? LIMIT 1`,
    [usuarioId],
  )
  if (vinculos.length === 0) return true // admin
  const [match] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM sys_usuario_tem_projeto
      WHERE usuario_tem_projeto_usuario_id = ? AND usuario_tem_projeto_projeto_id = ?
      LIMIT 1`,
    [usuarioId, projetoId],
  )
  return match.length > 0
}

/** Resolve o projeto_id de uma obra (usado em authz de endpoints que recebem obra_id). */
export async function getProjetoIdByObra(obraId: number): Promise<number | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT obra_projeto_id FROM cdt_obra WHERE obra_id = ? LIMIT 1`,
    [obraId],
  )
  const r = rows[0]
  return r ? Number(r.obra_projeto_id) : null
}

export interface ObraResumo {
  obraId: number
  projetoId: number
  chefeAdminId: number | null
  chefeAdminNome: string | null
}

/**
 * Resumo da obra (projeto + chefe admin) — usado pelo /sync/carreteiro pra
 * autorização e pra fallback do chefe_equipe quando o app envia um ID inválido.
 */
export async function getObraResumo(obraId: number): Promise<ObraResumo | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT o.obra_projeto_id, o.obra_chefe_administrativo_id,
            u.usuario_nome AS chefe_admin_nome
       FROM cdt_obra o
  LEFT JOIN sys_usuario u ON u.usuario_id = o.obra_chefe_administrativo_id
      WHERE o.obra_id = ? LIMIT 1`,
    [obraId],
  )
  const r = rows[0]
  if (!r) return null
  return {
    obraId,
    projetoId: Number(r.obra_projeto_id),
    chefeAdminId: r.obra_chefe_administrativo_id != null ? Number(r.obra_chefe_administrativo_id) : null,
    chefeAdminNome: r.chefe_admin_nome ? String(r.chefe_admin_nome).trim() : null,
  }
}

/**
 * Confirma que um usuario_id existe em sys_usuario (não-deletado). Usado pelo
 * /sync/carreteiro pra validar chefe_equipe_id antes de tentar INSERT (a FK
 * mvt_carreteiro.carreteiro_chefe_equipe_id falharia silenciosamente do app
 * mas estoura no MySQL).
 */
export async function usuarioExiste(usuarioId: number): Promise<boolean> {
  if (!Number.isInteger(usuarioId) || usuarioId <= 0) return false
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM sys_usuario WHERE usuario_id = ? AND usuario_deletado = 'N' LIMIT 1`,
    [usuarioId],
  )
  return rows.length > 0
}

// ============================================================================
//  Transações
// ============================================================================

// ============================================================================
//  Carreteiro — leituras das regras do SIGA web
//  (APP-CARRETEIRO-ALINHAMENTO-SIGA.md, seções 3, 4 e 6). Datas em 'YYYY-MM-DD'.
// ============================================================================

export type Executor = mysql.Connection

export interface AcessoUsuario {
  empresaId: number
  /** AS=adm sistema, AC=adm contratante, CE=chefe de equipe, SU=suporte, AD/UC=outros */
  tpAcesso: string
}

/** Cada usuário do SIGA está em uma única empresa (conferido em 2026-09-14). */
export async function getAcessoUsuario(usuarioId: number): Promise<AcessoUsuario | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT empresa_tem_usuario_empresa_id AS empresa_id, empresa_tem_usuario_tp_acesso AS tp
       FROM sys_empresa_tem_usuario
      WHERE empresa_tem_usuario_usuario_id = ?
      LIMIT 1`,
    [usuarioId],
  )
  const r = rows[0]
  return r ? { empresaId: Number(r.empresa_id), tpAcesso: String(r.tp) } : null
}

/** Chefe a quem o suporte está vinculado (sessaoId do SIGA para perfil SU). */
export async function getChefeVinculadoAoSuporte(usuarioId: number): Promise<number | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT usuario_tem_usuario_chefe_equipe_id AS chefe_id
       FROM sys_usuario_tem_usuario
      WHERE usuario_tem_usuario_usuario_id = ?
      LIMIT 1`,
    [usuarioId],
  )
  return rows[0]?.chefe_id != null ? Number(rows[0].chefe_id) : null
}

/** Permissão `mvtCarreteiroActionInibirDataRetroativa` (mesma consulta de sysUsuarioModel). */
export async function temPermissaoInibirRetroativo(usuarioId: number, empresaId: number): Promise<boolean> {
  return temPermissaoMetodo(usuarioId, empresaId, "mvtCarreteiroActionInibirDataRetroativa")
}

/** Usuário tem o método (sys_metodo.metodo_nome) no plano de permissões da empresa (A.13). */
export async function temPermissaoMetodo(usuarioId: number, empresaId: number, metodoNome: string): Promise<boolean> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1
       FROM sys_plano_tem_permissao ptp
       JOIN sys_permissao p               ON p.permissao_id = ptp.plano_tem_permissao_permissao_id
       JOIN sys_usuario_tem_permissao utp ON utp.usuario_tem_permissao_permissao_id = ptp.plano_tem_permissao_permissao_id
       JOIN sys_permissao_tem_metodo ptm  ON ptm.permissao_tem_metodo_permissao_id = utp.usuario_tem_permissao_permissao_id
       JOIN sys_metodo me                 ON me.metodo_id = ptm.permissao_tem_metodo_metodo_id
       JOIN sys_modulo mo                 ON mo.modulo_id = me.metodo_modulo_id
       JOIN sys_pacote pa                 ON pa.pacote_id = mo.modulo_pacote_id
       JOIN sys_plano pl                  ON pl.plano_id = ptp.plano_tem_permissao_plano_id
       JOIN sys_empresa em                ON em.empresa_id = utp.usuario_tem_permissao_empresa_id
      WHERE utp.usuario_tem_permissao_usuario_id = ?
        AND utp.usuario_tem_permissao_empresa_id = ?
        AND em.empresa_inativo = 'N' AND em.empresa_deletado = 'N'
        AND p.permissao_inativo = 'N' AND p.permissao_deletado = 'N'
        AND mo.modulo_inativo = 'N' AND mo.modulo_deletado = 'N'
        AND me.metodo_deletado = 'N'
        AND pa.pacote_inativo = 'N' AND pa.pacote_deletado = 'N'
        AND me.metodo_nome = ?
      LIMIT 1`,
    [usuarioId, empresaId, metodoNome],
  )
  return rows.length > 0
}

/** Dias de prazo retroativo (sys_configuracao). null = sem configuração ativa. */
export async function getDiasRetroativoLancamento(): Promise<number | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT configuracao_valor AS v
       FROM sys_configuracao
      WHERE configuracao_deletado = 'N' AND configuracao_inativo = 'N'
        AND configuracao_chave = 'MVT_PADRAO_QUANTIDADE_DIA_RETROATIVO_LANCAMENTO'
      LIMIT 1`,
  )
  const n = rows[0] ? parseInt(String(rows[0].v), 10) : NaN
  return Number.isFinite(n) ? n : null
}

export interface UsuarioResumo {
  id: number
  nome: string
}

/** Chefe do projeto da obra na data (histórico de sys_usuario_tem_projeto). */
export async function getChefeObraNaData(obraId: number, dt: string): Promise<UsuarioResumo | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT u.usuario_id AS id, u.usuario_nome AS nome
       FROM vw_sys_usuario_tem_projeto_historico h
       JOIN sys_usuario u ON u.usuario_id = h.usuario_tem_projeto_historico_chefe_equipe_id
      WHERE ? BETWEEN h.usuario_tem_projeto_historico_dt_inicial AND h.usuario_tem_projeto_historico_dt_final
        AND h.usuario_tem_projeto_historico_projeto_id = (SELECT o.obra_projeto_id FROM cdt_obra o WHERE o.obra_id = ?)
      LIMIT 1`,
    [dt, obraId],
  )
  const r = rows[0]
  return r ? { id: Number(r.id), nome: String(r.nome).trim() } : null
}

/** Chefe atual do caminhão — alternativa do SIGA quando a obra não tem chefe no histórico. */
export async function getChefeAtualDoMve(mveId: number): Promise<UsuarioResumo | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT u.usuario_id AS id, u.usuario_nome AS nome
       FROM cdt_mve m
       JOIN sys_usuario u ON u.usuario_id = m.mve_chefe_equipe_id
      WHERE m.mve_id = ?`,
    [mveId],
  )
  const r = rows[0]
  return r ? { id: Number(r.id), nome: String(r.nome).trim() } : null
}

export interface MveCarreteiroRow {
  id: number
  prefixo: string | null
  placa: string | null
  marca: string | null
  modelo: string | null
}

/**
 * Caminhões do chefe na data (lst_mve_chefe_equipe.sql do SIGA, com a janela do
 * mês trocada pela data da ficha): destino da transferência vigente + contrato
 * vigente + todos os itens vigentes do caminhão com forma de remuneração 'C'.
 * A view de transferência não filtra situação — o SIGA também não.
 */
export async function listMvesDoChefeNaData(
  chefeId: number,
  dt: string,
  mveId?: number,
): Promise<MveCarreteiroRow[]> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT DISTINCT m.mve_id, m.mve_prefixo, m.mve_chassi, m.mve_marca, m.mve_modelo
       FROM vw_cdt_mve_transferencia t
       JOIN cdt_contrato_item i ON i.contrato_item_mve_id = t.mve_id
       JOIN cdt_mve m           ON m.mve_id = i.contrato_item_mve_id
      WHERE m.mve_inativo = 'N' AND m.mve_deletado = 'N'
        AND m.mve_tp = 'C'
        AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
        AND t.mve_transferencia_chefe_equipe_destino_id = ?
        AND ? BETWEEN t.mve_transferencia_dt_inicial AND t.mve_transferencia_dt_final
        AND ? BETWEEN i.contrato_item_dt_inicio AND i.contrato_item_dt_final
        ${mveId != null ? 'AND m.mve_id = ?' : ''}
        AND (
          SELECT REPLACE(GROUP_CONCAT(DISTINCT fr.forma_remuneracao_tp), ',', '')
            FROM cdt_contrato_item ii
            JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = ii.contrato_item_forma_remuneracao_id
           WHERE ii.contrato_item_mve_id = i.contrato_item_mve_id
             AND ii.contrato_item_deletado = 'N'
             AND ? BETWEEN ii.contrato_item_dt_inicio AND ii.contrato_item_dt_final
        ) = 'C'
      ORDER BY m.mve_prefixo`,
    mveId != null ? [chefeId, dt, dt, mveId, dt] : [chefeId, dt, dt, dt],
  )
  return rows.map((r) => ({
    id: Number(r.mve_id),
    prefixo: r.mve_prefixo ?? null,
    placa: r.mve_chassi ? String(r.mve_chassi).toUpperCase().trim() : null,
    marca: r.mve_marca ?? null,
    modelo: r.mve_modelo ?? null,
  }))
}

export interface ServicoContratoRow {
  servicoExecutadoId: number
  nome: string
  inativo: boolean
  contratoItemId: number
  garantia: number | null
  precoProdutivo: number | null
  dtInicio: string
  dtFinal: string
}

/**
 * Itens de contrato forma 'C' vigentes do caminhão na data — a mesma consulta
 * com que o SIGA aceita a viagem (classPadraoModel). Ordem: serviço, depois
 * item mais recente primeiro (quem consome pega o primeiro de cada serviço).
 */
export async function listServicosContratoMve(
  mveId: number,
  dt: string,
  servicoId?: number,
  conn?: mysql.Connection,
): Promise<ServicoContratoRow[]> {
  const exec: Executor = conn ?? pool()
  const [rows] = await exec.query<mysql.RowDataPacket[]>(
    `SELECT s.servico_executado_id, s.servico_executado_nome, s.servico_executado_inativo,
            i.contrato_item_id, i.contrato_item_garantia, i.contrato_item_preco_unitario_produtivo,
            DATE_FORMAT(i.contrato_item_dt_inicio, '%Y-%m-%d') AS dt_inicio,
            DATE_FORMAT(i.contrato_item_dt_final, '%Y-%m-%d') AS dt_final
       FROM cdt_contrato_item i
       JOIN cdt_mve m                ON m.mve_id = i.contrato_item_mve_id
       JOIN cdt_subgrupo g           ON g.subgrupo_id = m.mve_subgrupo_id
       JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
       JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
       JOIN cdt_servico_executado s  ON s.servico_executado_id = i.contrato_item_servico_executado_id
      WHERE m.mve_id = ?
        AND m.mve_inativo = 'N' AND m.mve_deletado = 'N'
        AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
        AND fr.forma_remuneracao_tp = 'C'
        AND s.servico_executado_deletado = 'N'
        AND ? BETWEEN i.contrato_item_dt_inicio AND i.contrato_item_dt_final
        ${servicoId != null ? 'AND s.servico_executado_id = ?' : ''}
      ORDER BY s.servico_executado_nome, i.contrato_item_id DESC`,
    servicoId != null ? [mveId, dt, servicoId] : [mveId, dt],
  )
  return rows.map((r) => ({
    servicoExecutadoId: Number(r.servico_executado_id),
    nome: String(r.servico_executado_nome).trim(),
    inativo: r.servico_executado_inativo === 'S',
    contratoItemId: Number(r.contrato_item_id),
    garantia: r.contrato_item_garantia != null ? Number(r.contrato_item_garantia) : null,
    precoProdutivo:
      r.contrato_item_preco_unitario_produtivo != null ? Number(r.contrato_item_preco_unitario_produtivo) : null,
    dtInicio: String(r.dt_inicio),
    dtFinal: String(r.dt_final),
  }))
}

/** "Gerar medição" marca todas as fichas do caminhão no mês com medicao_gerada='S'. */
export async function mveTemMedicaoGerada(mveId: number, dt: string): Promise<boolean> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM mvt_carreteiro
      WHERE carreteiro_deletado = 'N' AND carreteiro_mve_id = ?
        AND YEAR(carreteiro_dt_movimentacao) = YEAR(?) AND MONTH(carreteiro_dt_movimentacao) = MONTH(?)
        AND carreteiro_medicao_gerada = 'S'
      LIMIT 1`,
    [mveId, dt, dt],
  )
  return rows.length > 0
}

export interface TransferenciaResumo {
  id: number
  dt: string
  destinoId: number
}

/** Última transferência cadastrada do caminhão (sem filtro de situação, como o SIGA). */
export async function getUltimaTransferenciaMve(
  mveId: number,
  conn?: mysql.Connection,
): Promise<TransferenciaResumo | null> {
  const exec: Executor = conn ?? pool()
  const [rows] = await exec.query<mysql.RowDataPacket[]>(
    `SELECT mve_transferencia_id AS id,
            DATE_FORMAT(mve_transferencia_dt, '%Y-%m-%d') AS dt,
            mve_transferencia_chefe_equipe_destino_id AS destino_id
       FROM cdt_mve_transferencia
      WHERE mve_transferencia_mve_id = ?
      ORDER BY mve_transferencia_id DESC
      LIMIT 1`,
    [mveId],
  )
  const r = rows[0]
  if (!r || r.dt == null) return null
  return { id: Number(r.id), dt: String(r.dt), destinoId: Number(r.destino_id) }
}

/** Vigência do cabeçalho: algum item de contrato do caminhão cobre a data. */
export async function mveTemContratoVigente(mveId: number, dt: string): Promise<boolean> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT 1 FROM cdt_contrato_item
      WHERE contrato_item_mve_id = ? AND contrato_item_dt_inicio <= ? AND contrato_item_dt_final >= ?
      LIMIT 1`,
    [mveId, dt, dt],
  )
  return rows.length > 0
}

function idsUnicos(ids: Array<number | null | undefined>): number[] {
  return Array.from(new Set(ids.filter((id): id is number => Number.isInteger(id) && (id as number) > 0)))
}

/** local_carga_origem por id ('P' = pista etc.) — validação de estacas. */
export async function getOrigensLocaisCarga(ids: Array<number | null>): Promise<Map<number, string | null>> {
  const uniq = idsUnicos(ids)
  const map = new Map<number, string | null>()
  if (uniq.length === 0) return map
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT local_carga_id AS id, local_carga_origem AS origem FROM cdt_local_carga WHERE local_carga_id IN (?)`,
    [uniq],
  )
  for (const r of rows) map.set(Number(r.id), r.origem ?? null)
  return map
}

/** Depósito do destino por id — posição permitida e estacas. */
export async function getDepositosLocaisDescarga(
  tipo: 'R' | 'U',
  ids: Array<number | null>,
): Promise<Map<number, string | null>> {
  const uniq = idsUnicos(ids)
  const map = new Map<number, string | null>()
  if (uniq.length === 0) return map
  const tabela = tipo === 'R' ? 'rodoviario' : 'urbana'
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT local_descarga_pavimento_${tabela}_id AS id, local_descarga_pavimento_${tabela}_deposito AS deposito
       FROM cdt_local_descarga_pavimento_${tabela}
      WHERE local_descarga_pavimento_${tabela}_id IN (?)`,
    [uniq],
  )
  for (const r of rows) map.set(Number(r.id), r.deposito ?? null)
  return map
}

/** Nome e flag de inativo dos serviços — validação "km" e serviço inativo. */
export async function getServicosRegra(
  ids: Array<number | null>,
): Promise<Map<number, { nome: string; inativo: boolean }>> {
  const uniq = idsUnicos(ids)
  const map = new Map<number, { nome: string; inativo: boolean }>()
  if (uniq.length === 0) return map
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT servico_executado_id AS id, servico_executado_nome AS nome, servico_executado_inativo AS inativo
       FROM cdt_servico_executado
      WHERE servico_executado_id IN (?) AND servico_executado_deletado = 'N'`,
    [uniq],
  )
  for (const r of rows) map.set(Number(r.id), { nome: String(r.nome).trim(), inativo: r.inativo === 'S' })
  return map
}

// ============================================================================
//  Carreteiro — escrita em mvt_carreteiro + mvt_carreteiro_{rodoviario,urbana}
// ============================================================================

/**
 * Gera o próximo `carreteiro_ficha` (numeração da ficha física) por (obra, ano).
 *
 * Lógica: SIGA não auto-numera — operador preenche manualmente o número da ficha
 * de papel. Como o app não dá UI pra isso, geramos automaticamente baseado no
 * padrão observado em fichas reais (obra 1199 / 05.2026: 01001, 01002, 01003…).
 *
 * Retorna string zero-padded em 5 dígitos. Ex.: 01001, 03937.
 *
 * A série é UMA SÓ por obra/ano para terceiro (`carreteiro_ficha`) e frota
 * própria (`mvt_mve.mve_ficha`): no papel os dois saem do mesmo bloco de fichas
 * (mesmo formato de 5 dígitos, mesmas faixas por obra), então o próximo número
 * olha as duas tabelas para não repetir o número de uma na outra.
 *
 * Concorrência: dois envios simultâneos na mesma obra/ano podem ler o mesmo MAX
 * e gerar o mesmo número. Não há UNIQUE em `carreteiro_ficha` no SIGA (fichas
 * duplicadas já existem no histórico), então o insert não falha.
 */
export async function nextCarreteiroFicha(
  conn: mysql.Connection,
  obraId: number,
  ano: number,
): Promise<string> {
  const [rows] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT MAX(CAST(carreteiro_ficha AS UNSIGNED)) AS max_f
       FROM mvt_carreteiro
      WHERE carreteiro_obra_id = ?
        AND YEAR(carreteiro_dt_movimentacao) = ?
        AND carreteiro_ficha IS NOT NULL
        AND carreteiro_ficha REGEXP '^[0-9]+$'`,
    [obraId, ano],
  )
  const [proprio] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT MAX(CAST(mve_ficha AS UNSIGNED)) AS max_f
       FROM mvt_mve
      WHERE mve_obra_id = ?
        AND YEAR(mve_dt_movimentacao) = ?
        AND mve_deletado = 'N'
        AND mve_ficha IS NOT NULL
        AND TRIM(mve_ficha) REGEXP '^[0-9]+$'`,
    [obraId, ano],
  )
  const maxF = Math.max(
    rows[0]?.max_f != null ? Number(rows[0].max_f) : 0,
    proprio[0]?.max_f != null ? Number(proprio[0].max_f) : 0,
  )
  const next = maxF + 1
  return String(next).padStart(5, '0')
}

export interface CarreteiroHeaderInput {
  obraId: number
  mveId: number
  chefeEquipeId: number
  chefeEquipeNome: string
  dtMovimentacao: string // YYYY-MM-DD
  kmInicial: number | null
  kmFinal: number | null
  chapaEncarregado: string | null
  /** Flag da ficha — todas as viagens têm o mesmo `concreto`. */
  fichaConcreto: 'N' | 'S'
  /**
   * Admin: 2. Demais: id da última transferência do caminhão (NULL se não há).
   * Vai nas duas colunas (_id e _insercao_id), como o SIGA web.
   */
  transferenciaId: number | null
  /** Número de 5 dígitos zero-padded gerado via `nextCarreteiroFicha`. */
  ficha: string | null
  /** Σ vpgcar sem arredondar, arredondado no total (`valorFicha` das regras). */
  valorFicha: number
  cadastradorNome: string
}

/**
 * INSERT em mvt_carreteiro (header). valor_ficha já vem calculado; os demais
 * valores monetários ficam zerados até o SIGA gerar a medição.
 * `carreteiro_chapa_motorista` vai NULL (removido do app).
 *
 * Não existe coluna `carreteiro_cadastrador_id` no SIGA (conferido 2026-09-14) —
 * o cadastrador fica só pelo nome.
 */
export async function insertCarreteiro(
  conn: mysql.Connection,
  data: CarreteiroHeaderInput,
): Promise<number> {
  const sql = `
    INSERT INTO mvt_carreteiro (
      carreteiro_obra_id,
      carreteiro_mve_id,
      carreteiro_chefe_equipe_id,
      carreteiro_chefe_equipe_nome,
      carreteiro_transferencia_id,
      carreteiro_transferencia_insercao_id,
      carreteiro_dt_movimentacao,
      carreteiro_ficha,
      carreteiro_km_inicial,
      carreteiro_km_final,
      carreteiro_chapa_encarregado,
      carreteiro_chapa_motorista,
      carreteiro_valor_ficha,
      carreteiro_valor_ficha_liquida,
      carreteiro_descontado,
      carreteiro_nao_descontado,
      carreteiro_ficha_concreto,
      carreteiro_medicao_gerada,
      carreteiro_cadastrador_nome,
      carreteiro_cadastrador_dh,
      carreteiro_deletado
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0.00, 0.0000, 0.0000, ?, 'N', ?, NOW(), 'N')
  `
  const params = [
    data.obraId,
    data.mveId,
    data.chefeEquipeId,
    data.chefeEquipeNome.slice(0, 40),
    data.transferenciaId,
    data.transferenciaId,
    data.dtMovimentacao,
    data.ficha,
    data.kmInicial,
    data.kmFinal,
    data.chapaEncarregado,
    data.valorFicha,
    data.fichaConcreto,
    data.cadastradorNome.slice(0, 100),
  ]
  const [result] = await conn.query<mysql.ResultSetHeader>(sql, params)
  return result.insertId
}

/**
 * Viagem pronta para gravar: já normalizada (`normalizarViagem`), com contrato
 * resolvido pelo servidor e cálculo arredondado (`arredondarParaGravar`).
 */
/**
 * A quem a viagem se pendura. Terceiro: ficha em `mvt_carreteiro`
 * (`carreteiro_*_carreteiro_id`). Frota própria: linha do dia em `mvt_mve`
 * (`carreteiro_*_mvt_mve_id`, com `carreteiro_id` NULL — é assim que estão as
 * 212 mil viagens rodoviárias do próprio em produção).
 */
export type PaiDaViagem = 'carreteiro' | 'mvtMve'

export interface ViagemGravar {
  servicoExecutadoId: number
  contratoItemId: number
  localCargaId: number | null
  localDescargaId: number | null
  concreto: 'N' | 'S'
  nf: string | null
  volume: number
  cargaHora: string | null
  cargaDtFixo: number
  cargaEstacaOrigem: string | null
  cargaChapaApontador: string | null
  descargaHora: string | null
  descargaEstacaDescarga: string | null
  descargaBairro: string | null
  descargaRua: string | null
  descargaLargura: number | null
  descargaComprimento: number | null
  descargaPosicao: string | null
  descargaChapaApontador: string | null
  calc: ResultadoCalculo
}

export async function insertViagensRodoviario(
  conn: mysql.Connection,
  /** id da ficha (`mvt_carreteiro`, terceiro) ou da linha do dia (`mvt_mve`, frota própria). */
  carreteiroId: number,
  viagens: ViagemGravar[],
  cadastradorNome: string,
  pai: PaiDaViagem = 'carreteiro',
): Promise<number> {
  if (viagens.length === 0) return 0
  // Bulk insert — uma query, N row sets. Mais barato que N statements.
  const sql = `
    INSERT INTO mvt_carreteiro_rodoviario (
      carreteiro_rodoviario_carreteiro_id,
      carreteiro_rodoviario_servico_executado_id,
      carreteiro_rodoviario_mve_id,
      carreteiro_rodoviario_contrato_item_id,
      carreteiro_rodoviario_local_carga_id,
      carreteiro_rodoviario_local_descarga_pavimento_rodoviario_id,
      carreteiro_rodoviario_concreto,
      carreteiro_rodoviario_nf,
      carreteiro_rodoviario_volume,
      carreteiro_rodoviario_carga_hora,
      carreteiro_rodoviario_carga_dt_fixo,
      carreteiro_rodoviario_carga_estaca_origem,
      carreteiro_rodoviario_carga_chapa_apontador,
      carreteiro_rodoviario_descarga_hora,
      carreteiro_rodoviario_descarga_estaca_descarga,
      carreteiro_rodoviario_descarga_largura,
      carreteiro_rodoviario_descarga_comprimento,
      carreteiro_rodoviario_descarga_posicao,
      carreteiro_rodoviario_descarga_chapa_apontador,
      carreteiro_rodoviario_qde_vg,
      carreteiro_rodoviario_producao,
      carreteiro_rodoviario_dtcalc,
      carreteiro_rodoviario_dtpg,
      carreteiro_rodoviario_vpgcar,
      carreteiro_rodoviario_mtransp,
      carreteiro_rodoviario_cadastrador_nome,
      carreteiro_rodoviario_cadastrador_dh,
      carreteiro_rodoviario_deletado
    ) VALUES ?
  `
  const cadastrador = cadastradorNome.slice(0, 100)
  const agora = await agoraNoSiga(conn)
  const values = viagens.map((v) => [
    carreteiroId,
    v.servicoExecutadoId,
    // mve_id da viagem fica NULL: o caminhão está no cabeçalho (padrão do
    // histórico — 16/16 fichas rodoviárias reais conferidas).
    null,
    v.contratoItemId,
    v.localCargaId,
    v.localDescargaId,
    v.concreto,
    v.nf,
    v.volume,
    v.cargaHora,
    v.cargaDtFixo,
    v.cargaEstacaOrigem,
    v.cargaChapaApontador,
    v.descargaHora,
    v.descargaEstacaDescarga,
    v.descargaLargura ?? 0,
    v.descargaComprimento ?? 0,
    v.descargaPosicao,
    v.descargaChapaApontador,
    v.calc.qdeVg,
    v.calc.producao,
    v.calc.dtcalc,
    v.calc.dtpg,
    v.calc.vpgcar,
    v.calc.mtransp ?? 0,
    cadastrador,
    agora,
    'N',
  ])
  const sqlPai = pai === 'mvtMve' ? sql.replace('carreteiro_rodoviario_carreteiro_id,', 'carreteiro_rodoviario_mvt_mve_id,') : sql
  const [result] = await conn.query<mysql.ResultSetHeader>(sqlPai, [values])
  return result.affectedRows
}

export async function insertViagensUrbana(
  conn: mysql.Connection,
  carreteiroId: number,
  viagens: ViagemGravar[],
  cadastradorNome: string,
  pai: PaiDaViagem = 'carreteiro',
): Promise<number> {
  if (viagens.length === 0) return 0
  const sql = `
    INSERT INTO mvt_carreteiro_urbana (
      carreteiro_urbana_carreteiro_id,
      carreteiro_urbana_servico_executado_id,
      carreteiro_urbana_mve_id,
      carreteiro_urbana_contrato_item_id,
      carreteiro_urbana_local_carga_id,
      carreteiro_urbana_local_descarga_pavimento_urbana_id,
      carreteiro_urbana_concreto,
      carreteiro_urbana_nf,
      carreteiro_urbana_volume,
      carreteiro_urbana_carga_hora,
      carreteiro_urbana_carga_dt_fixo,
      carreteiro_urbana_carga_chapa_apontador,
      carreteiro_urbana_descarga_hora,
      carreteiro_urbana_descarga_bairro,
      carreteiro_urbana_descarga_rua,
      carreteiro_urbana_descarga_largura,
      carreteiro_urbana_descarga_comprimento,
      carreteiro_urbana_descarga_posicao,
      carreteiro_urbana_descarga_chapa_apontador,
      carreteiro_urbana_qde_vg,
      carreteiro_urbana_producao,
      carreteiro_urbana_dtcalc,
      carreteiro_urbana_dtpg,
      carreteiro_urbana_vpgcar,
      carreteiro_urbana_cadastrador_nome,
      carreteiro_urbana_cadastrador_dh,
      carreteiro_urbana_deletado
    ) VALUES ?
  `
  const cadastrador = cadastradorNome.slice(0, 100)
  const agora = await agoraNoSiga(conn)
  // Urbana não tem carga_estaca_origem nem mtransp.
  const values = viagens.map((v) => [
    carreteiroId,
    v.servicoExecutadoId,
    null, // mve_id da viagem: NULL, caminhão no cabeçalho
    v.contratoItemId,
    v.localCargaId,
    v.localDescargaId,
    v.concreto,
    v.nf,
    v.volume,
    v.cargaHora,
    v.cargaDtFixo,
    v.cargaChapaApontador,
    v.descargaHora,
    v.descargaBairro,
    v.descargaRua,
    v.descargaLargura ?? 0,
    v.descargaComprimento ?? 0,
    v.descargaPosicao,
    v.descargaChapaApontador,
    v.calc.qdeVg,
    v.calc.producao,
    v.calc.dtcalc,
    v.calc.dtpg,
    v.calc.vpgcar,
    cadastrador,
    agora,
    'N',
  ])
  const sqlPai = pai === 'mvtMve' ? sql.replace('carreteiro_urbana_carreteiro_id,', 'carreteiro_urbana_mvt_mve_id,') : sql
  const [result] = await conn.query<mysql.ResultSetHeader>(sqlPai, [values])
  return result.affectedRows
}

// ============================================================================
//  Carreteiro — reenvio seguro (duplicata reconhecida pelo conteúdo)
// ============================================================================

export interface ViagemAssinatura {
  servicoExecutadoId: number
  localCargaId?: number | null
  localDescargaId?: number | null
  cargaHora?: string | null
  descargaHora?: string | null
}

const assinaturaViagem = (v: ViagemAssinatura) =>
  [v.servicoExecutadoId, v.localCargaId ?? '', v.localDescargaId ?? '', String(v.cargaHora ?? '').slice(0, 5), String(v.descargaHora ?? '').slice(0, 5)].join('|')

/**
 * Procura uma ficha JÁ GRAVADA com o mesmo conteúdo: mesma obra, caminhão, data
 * e cadastrador, e exatamente as mesmas viagens (serviço, origem, destino e
 * horas de carga/descarga). O SIGA não tem coluna para o UUID do app; sem isto,
 * uma resposta perdida (sinal caiu depois do INSERT) virava ficha em dobro no
 * reenvio automático do outbox.
 */
export async function findFichaCarreteiroJaGravada(p: {
  tipo: 'R' | 'U'
  obraId: number
  mveId: number
  dtMovimentacao: string
  cadastradorNome: string
  viagens: ViagemAssinatura[]
}): Promise<{ carreteiroId: number; numeroFicha: string | null } | null> {
  const exec = pool()
  const [fichas] = await exec.query<mysql.RowDataPacket[]>(
    `SELECT carreteiro_id, carreteiro_ficha FROM mvt_carreteiro
      WHERE carreteiro_obra_id = ? AND carreteiro_mve_id = ? AND carreteiro_dt_movimentacao = ?
        AND carreteiro_cadastrador_nome = ? AND carreteiro_deletado = 'N'
      ORDER BY carreteiro_id DESC LIMIT 30`,
    [p.obraId, p.mveId, p.dtMovimentacao, p.cadastradorNome.slice(0, 100)],
  )
  if (fichas.length === 0) return null
  const alvo = p.viagens.map(assinaturaViagem).sort().join('#')
  const t = p.tipo === 'R' ? 'rodoviario' : 'urbana'
  const destino = p.tipo === 'R' ? 'local_descarga_pavimento_rodoviario_id' : 'local_descarga_pavimento_urbana_id'
  for (const f of fichas) {
    const [vs] = await exec.query<mysql.RowDataPacket[]>(
      `SELECT carreteiro_${t}_servico_executado_id AS servico, carreteiro_${t}_local_carga_id AS carga,
              carreteiro_${t}_${destino} AS descarga,
              TIME_FORMAT(carreteiro_${t}_carga_hora, '%H:%i') AS carga_hora,
              TIME_FORMAT(carreteiro_${t}_descarga_hora, '%H:%i') AS descarga_hora
         FROM mvt_carreteiro_${t}
        WHERE carreteiro_${t}_carreteiro_id = ? AND carreteiro_${t}_deletado = 'N'`,
      [f.carreteiro_id],
    )
    if (vs.length !== p.viagens.length) continue
    const gravada = vs
      .map((v) =>
        assinaturaViagem({
          servicoExecutadoId: Number(v.servico),
          localCargaId: v.carga != null ? Number(v.carga) : null,
          localDescargaId: v.descarga != null ? Number(v.descarga) : null,
          cargaHora: v.carga_hora,
          descargaHora: v.descarga_hora,
        }),
      )
      .sort()
      .join('#')
    if (gravada === alvo) {
      return { carreteiroId: Number(f.carreteiro_id), numeroFicha: f.carreteiro_ficha != null ? String(f.carreteiro_ficha) : null }
    }
  }
  return null
}

// ============================================================================
//  Carreteiro de frota própria — viagens filhas da linha do dia (mvt_mve)
// ============================================================================

export async function getMveTp(mveId: number): Promise<string | null> {
  const [rows] = await pool().query<mysql.RowDataPacket[]>('SELECT mve_tp FROM cdt_mve WHERE mve_id = ? LIMIT 1', [mveId])
  return rows[0]?.mve_tp != null ? String(rows[0].mve_tp) : null
}

/** Placas (mve_chassi) — o catálogo da Parte Diária não traz; o operador acha o caminhão pela placa. */
export async function getPlacasMves(ids: number[]): Promise<Map<number, string | null>> {
  const out = new Map<number, string | null>()
  if (ids.length === 0) return out
  const [rows] = await pool().query<mysql.RowDataPacket[]>('SELECT mve_id, mve_chassi FROM cdt_mve WHERE mve_id IN (?)', [ids])
  for (const r of rows) out.set(Number(r.mve_id), r.mve_chassi ? String(r.mve_chassi).toUpperCase().trim() : null)
  return out
}

export interface LinhaDoDiaParaFicha {
  sigaMveId: number
  obraId: number | null
  obraCodigo: string | null
  projetoId: number | null
  /** cdt_obra.obra_obra_tp_projeto_id: 1 = urbana, outro = rodoviária, null = obra sem tipo (não aceita viagem). */
  obraTpProjetoId: number | null
  servicoGrupoId: number | null
  ficha: string | null
  fichaConcreto: 'S' | 'N' | null
  medicaoGerada: boolean
  /** Viagens não deletadas já penduradas na linha (rodoviárias + urbanas). */
  qtdViagens: number
}

/** Linhas do dia de uma MVE, com o que decide se a linha pode receber uma ficha de viagens. */
export async function listLinhasDoDiaParaFicha(
  mveId: number,
  dt: string,
  conn?: mysql.Connection,
  sigaMveId?: number,
): Promise<LinhaDoDiaParaFicha[]> {
  const exec: Executor = conn ?? pool()
  const [rows] = await exec.query<mysql.RowDataPacket[]>(
    `SELECT mm.mve_id, mm.mve_obra_id, o.obra_codigo, o.obra_projeto_id, o.obra_obra_tp_projeto_id,
            se.servico_executado_grupo_id, mm.mve_ficha, mm.mve_ficha_concreto, mm.mve_medicao_gerada,
            (SELECT COUNT(*) FROM mvt_carreteiro_rodoviario r
              WHERE r.carreteiro_rodoviario_mvt_mve_id = mm.mve_id AND r.carreteiro_rodoviario_deletado = 'N')
          + (SELECT COUNT(*) FROM mvt_carreteiro_urbana u
              WHERE u.carreteiro_urbana_mvt_mve_id = mm.mve_id AND u.carreteiro_urbana_deletado = 'N') AS qtd_viagens
       FROM mvt_mve mm
       LEFT JOIN cdt_obra o ON o.obra_id = mm.mve_obra_id
       LEFT JOIN cdt_servico_executado se ON se.servico_executado_id = mm.mve_servico_executado_id
      WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = ? AND mm.mve_dt_movimentacao = ?
        ${sigaMveId != null ? 'AND mm.mve_id = ?' : ''}
      ORDER BY mm.mve_id ASC
      ${conn && sigaMveId != null ? 'FOR UPDATE' : ''}`,
    sigaMveId != null ? [mveId, dt, sigaMveId] : [mveId, dt],
  )
  return rows.map((r) => ({
    sigaMveId: Number(r.mve_id),
    obraId: r.mve_obra_id != null ? Number(r.mve_obra_id) : null,
    obraCodigo: r.obra_codigo != null ? String(r.obra_codigo).trim() : null,
    projetoId: r.obra_projeto_id != null ? Number(r.obra_projeto_id) : null,
    obraTpProjetoId: r.obra_obra_tp_projeto_id != null ? Number(r.obra_obra_tp_projeto_id) : null,
    servicoGrupoId: r.servico_executado_grupo_id != null ? Number(r.servico_executado_grupo_id) : null,
    ficha: r.mve_ficha != null ? String(r.mve_ficha).trim() : null,
    fichaConcreto: r.mve_ficha_concreto === 'S' ? 'S' : r.mve_ficha_concreto === 'N' ? 'N' : null,
    medicaoGerada: r.mve_medicao_gerada === 'S',
    qtdViagens: Number(r.qtd_viagens ?? 0),
  }))
}

/** O que o web faz ao abrir as viagens pela Parte Diária: grava o nº da ficha e o tipo (normal/concreto) na linha. */
export async function marcarFichaNaLinha(
  conn: mysql.Connection,
  sigaMveId: number,
  ficha: string,
  concreto: 'S' | 'N',
  alteradorNome: string,
): Promise<void> {
  await conn.query(
    `UPDATE mvt_mve SET mve_ficha = ?, mve_ficha_concreto = ?, mve_alterador_nome = ?, mve_alterador_dh = NOW()
      WHERE mve_id = ? AND mve_deletado = 'N'`,
    [ficha.slice(0, 10), concreto, alteradorNome.slice(0, 100), sigaMveId],
  )
}

/**
 * Reenvio seguro do próprio: procura, nas linhas do dia da MVE, uma que já
 * tenha exatamente estas viagens (mesma assinatura usada no terceiro).
 */
export async function findViagensProprioJaGravadas(p: {
  tipo: 'R' | 'U'
  mveId: number
  dtMovimentacao: string
  viagens: ViagemAssinatura[]
}): Promise<{ sigaMveId: number; ficha: string | null } | null> {
  const t = p.tipo === 'R' ? 'rodoviario' : 'urbana'
  const destino = p.tipo === 'R' ? 'local_descarga_pavimento_rodoviario_id' : 'local_descarga_pavimento_urbana_id'
  const [rows] = await pool().query<mysql.RowDataPacket[]>(
    `SELECT mm.mve_id, mm.mve_ficha,
            v.carreteiro_${t}_servico_executado_id AS servico, v.carreteiro_${t}_local_carga_id AS carga,
            v.carreteiro_${t}_${destino} AS descarga,
            TIME_FORMAT(v.carreteiro_${t}_carga_hora, '%H:%i') AS carga_hora,
            TIME_FORMAT(v.carreteiro_${t}_descarga_hora, '%H:%i') AS descarga_hora
       FROM mvt_mve mm
       JOIN mvt_carreteiro_${t} v ON v.carreteiro_${t}_mvt_mve_id = mm.mve_id AND v.carreteiro_${t}_deletado = 'N'
      WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = ? AND mm.mve_dt_movimentacao = ?`,
    [p.mveId, p.dtMovimentacao],
  )
  if (rows.length === 0) return null
  const alvo = p.viagens.map(assinaturaViagem).sort().join('#')
  const porLinha = new Map<number, { ficha: string | null; ass: string[] }>()
  for (const r of rows) {
    const id = Number(r.mve_id)
    const item = porLinha.get(id) ?? { ficha: r.mve_ficha != null ? String(r.mve_ficha).trim() : null, ass: [] }
    item.ass.push(
      assinaturaViagem({
        servicoExecutadoId: Number(r.servico),
        localCargaId: r.carga != null ? Number(r.carga) : null,
        localDescargaId: r.descarga != null ? Number(r.descarga) : null,
        cargaHora: r.carga_hora,
        descargaHora: r.descarga_hora,
      }),
    )
    porLinha.set(id, item)
  }
  for (const [id, item] of porLinha) {
    if (item.ass.length === p.viagens.length && item.ass.sort().join('#') === alvo) return { sigaMveId: id, ficha: item.ficha }
  }
  return null
}
