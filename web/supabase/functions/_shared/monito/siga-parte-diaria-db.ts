// Portado do Monito Mobile (backend/src/db/sigaParteDiaria.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou só o encanamento (imports e conexão).
// No Monito há um pool; aqui cada requisição abre a sua conexão com a credencial da empresa (Vault) e `pool()`
// devolve a conexão da requisição em curso. A hora de cadastro continua sendo o NOW() do servidor do SIGA.
// O que não é do original: `listItensContratoMes`, que traz todos os itens de contrato do mês com o projeto de cada
// um, para a linha escolher o do projeto da obra (`escolherItemDeContrato`, nas regras).
/**
 * Leituras e escritas da Parte Diária no SIGA (mvt_mve / mvt_equipamento_pequeno).
 *
 * Mesma disciplina de `sigaWrite.ts`: só funções nomeadas por intenção, nada de
 * `query(sql)` genérico. O SQL é o do Anexo A de ESTUDO-LANCAMENTO-MVE-EPP-APP.md
 * (referências A.x nos comentários), com os parâmetros de sessão do web
 * trocados por parâmetros de função. Datas entram e saem como 'YYYY-MM-DD'.
 */
import type mysql from 'npm:mysql2@3.11.5/promise'
import { pool } from './ctx.ts'
import type { Executor } from './siga-db.ts'
import type { ConfigParteDiaria, FormularioMedicao, MveTp, SN, TipoParte } from './parte-diaria-regras.ts'

type Row = mysql.RowDataPacket

const num = (v: unknown): number | null => (v == null ? null : Number(v))
const str = (v: unknown): string | null => (v == null ? null : String(v).trim())
const sn = (v: unknown): boolean => v === 'S'

async function q(exec: Executor, sql: string, params: Record<string, unknown>): Promise<Row[]> {
  const [rows] = await exec.query<Row[]>({ sql, namedPlaceholders: true, values: params } as unknown as mysql.QueryOptions)
  return rows
}

// ============================================================================
//  Configurações / permissões
// ============================================================================

/** A.14 — sys_configuracao. Chave inativa/ausente = null = regra desligada. */
export async function getConfiguracoesParteDiaria(): Promise<ConfigParteDiaria> {
  const rows = await q(
    pool(),
    `SELECT configuracao_chave AS chave, configuracao_valor AS valor
       FROM sys_configuracao
      WHERE configuracao_deletado = 'N' AND configuracao_inativo = 'N'
        AND configuracao_chave IN ('MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_KM',
                                   'MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_HORA',
                                   'MVT_MVE_CONSISTENCIA_CAMPO_HORA_INICIO_FIM',
                                   'MVT_PADRAO_QUANTIDADE_DIA_RETROATIVO_LANCAMENTO')`,
    {},
  )
  const map = new Map<string, number | null>()
  for (const r of rows) {
    const n = parseFloat(String(r.valor))
    map.set(String(r.chave), Number.isFinite(n) ? n : null)
  }
  return {
    difKm: map.get('MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_KM') ?? null,
    difHora: map.get('MVT_MVE_CONSISTENCIA_CAMPO_DIFERENCA_HORA') ?? null,
    horaInicioFim: map.get('MVT_MVE_CONSISTENCIA_CAMPO_HORA_INICIO_FIM') ?? null,
    diasRetroativo: map.get('MVT_PADRAO_QUANTIDADE_DIA_RETROATIVO_LANCAMENTO') ?? null,
  }
}

// ============================================================================
//  MVEs do módulo (A.1 ∪ A.2)
// ============================================================================

export interface MveParteDiariaRow {
  id: number
  prefixo: string | null
  marca: string | null
  modelo: string | null
  subgrupo: string | null
  tipo: TipoParte
  apresentarFicha: boolean
  mveTp: MveTp
  primeiroHorimetro: number
  enviaKmRabbot: boolean
  chefeEquipeCadastralId: number | null
  /** Destino da transferência da lista ("campo oculto" mve_chefe_equipe_id do web). */
  chefeEquipeListaId: number | null
  transferenciaListaId: number | null
  transferenciaDtInicial: string | null
  transferenciaDtFinal: string | null
  /** 'S' se o chefe tem linhas no mês e todas as linhas da MVE no mês estão geradas. */
  medicaoGerada: boolean
  qtdMovimentacao: number
}

function parteListaMves(tipo: TipoParte, comChefe: boolean, comMve: boolean): string {
  const epp = tipo === 'E'
  const tiposEsperados = tipo === 'M+C' ? 'CMVE' : tipo === 'M' ? 'MVE' : 'EPP'
  const apresentar = tipo === 'M+C' ? 'S' : 'N'
  const janelaExtra = epp ? ' OR t.mve_transferencia_dt_final BETWEEN :ini AND :fim' : ''
  const janelaItemExtra = epp ? ' OR ii.contrato_item_dt_final BETWEEN :ini AND :fim' : ''
  const chefeLinha = comChefe
    ? epp
      ? ' AND e.equipamento_pequeno_chefe_equipe_id = :chefe'
      : ' AND mm.mve_chefe_equipe_id = :chefe'
    : ''
  const geradaSub = epp
    ? `(SELECT IF(COUNT(*) > 0 AND (SELECT COUNT(*) FROM mvt_equipamento_pequeno ee
                 WHERE ee.equipamento_pequeno_deletado = 'N' AND ee.equipamento_pequeno_mve_id = t.mve_id
                   AND ee.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim)
              = (SELECT COUNT(*) FROM mvt_equipamento_pequeno ee
                 WHERE ee.equipamento_pequeno_deletado = 'N' AND ee.equipamento_pequeno_mve_id = t.mve_id
                   AND ee.equipamento_pequeno_medicao_gerada = 'S'
                   AND ee.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim), 'S', 'N')
         FROM mvt_equipamento_pequeno e
        WHERE e.equipamento_pequeno_deletado = 'N' AND e.equipamento_pequeno_mve_id = t.mve_id
          AND e.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim${chefeLinha})`
    : `(SELECT IF(COUNT(*) > 0 AND (SELECT COUNT(*) FROM mvt_mve mmm
                 WHERE mmm.mve_deletado = 'N' AND mmm.mve_mve_id = t.mve_id
                   AND mmm.mve_dt_movimentacao BETWEEN :ini AND :fim)
              = (SELECT COUNT(*) FROM mvt_mve mmm
                 WHERE mmm.mve_deletado = 'N' AND mmm.mve_mve_id = t.mve_id AND mmm.mve_medicao_gerada = 'S'
                   AND mmm.mve_dt_movimentacao BETWEEN :ini AND :fim), 'S', 'N')
         FROM mvt_mve mm
        WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = t.mve_id
          AND mm.mve_dt_movimentacao BETWEEN :ini AND :fim${chefeLinha})`
  const qtdSub = epp
    ? `(SELECT COUNT(*) FROM mvt_equipamento_pequeno e
        WHERE e.equipamento_pequeno_deletado = 'N' AND e.equipamento_pequeno_mve_id = t.mve_id
          AND e.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim${chefeLinha})`
    : `(SELECT COUNT(*) FROM mvt_mve mm
        WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = t.mve_id
          AND mm.mve_dt_movimentacao BETWEEN :ini AND :fim${chefeLinha})`
  return `
    SELECT t.mve_id AS id,
           MAX(t.mve_transferencia_id) AS transferencia_id,
           '${tipo}' AS tipo,
           '${apresentar}' AS apresentar_ficha,
           MAX(m.mve_chefe_equipe_id) AS chefe_cadastral_id,
           MAX(t.mve_transferencia_chefe_equipe_destino_id) AS chefe_lista_id,
           MAX(m.mve_prefixo) AS prefixo, MAX(m.mve_marca) AS marca, MAX(m.mve_modelo) AS modelo,
           MAX(t.subgrupo_nome) AS subgrupo, MAX(m.mve_tp) AS mve_tp,
           MAX(m.mve_primeiro_horimetro) AS primeiro_horimetro, MAX(m.envia_km_rabbot) AS envia_km_rabbot,
           DATE_FORMAT(MIN(t.mve_transferencia_dt_inicial), '%Y-%m-%d') AS tr_dt_inicial,
           DATE_FORMAT(MAX(t.mve_transferencia_dt_final), '%Y-%m-%d') AS tr_dt_final,
           ${geradaSub} AS medicao_gerada,
           ${qtdSub} AS qtd_movimentacao
      FROM vw_cdt_mve_transferencia t
      JOIN cdt_contrato_item i ON i.contrato_item_mve_id = t.mve_id
      JOIN cdt_mve m           ON m.mve_id = i.contrato_item_mve_id
     WHERE m.mve_inativo = 'N' AND m.mve_deletado = 'N' AND m.mve_tp != 'C'
       AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
       AND t.mve_transferencia_situacao = 'S'
       ${comChefe ? 'AND t.mve_transferencia_chefe_equipe_destino_id = :chefe' : ''}
       ${comMve ? 'AND t.mve_id = :mveId' : ''}
       AND (   :ini BETWEEN t.mve_transferencia_dt_inicial AND t.mve_transferencia_dt_final
            OR :fim BETWEEN t.mve_transferencia_dt_inicial AND t.mve_transferencia_dt_final
            OR t.mve_transferencia_dt_inicial BETWEEN :ini AND :fim${janelaExtra})
       AND (   :ini BETWEEN i.contrato_item_dt_inicio AND i.contrato_item_dt_final
            OR :fim BETWEEN i.contrato_item_dt_inicio AND i.contrato_item_dt_final
            OR i.contrato_item_dt_inicio BETWEEN :ini AND :fim${janelaExtra})
       AND (SELECT REPLACE(GROUP_CONCAT(DISTINCT fr.forma_remuneracao_tp ORDER BY fr.forma_remuneracao_tp ASC), ',', '')
              FROM cdt_contrato_item ii
              JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = ii.contrato_item_forma_remuneracao_id
             WHERE ii.contrato_item_mve_id = i.contrato_item_mve_id
               AND ii.contrato_item_deletado = 'N'
               AND (   :ini BETWEEN ii.contrato_item_dt_inicio AND ii.contrato_item_dt_final
                    OR :fim BETWEEN ii.contrato_item_dt_inicio AND ii.contrato_item_dt_final
                    OR ii.contrato_item_dt_inicio BETWEEN :ini AND :fim${janelaItemExtra})) = '${tiposEsperados}'
     GROUP BY t.mve_id`
}

/**
 * A.1 (M+C ∪ M) ∪ A.2 (E), por chefe destino e mês. `chefeId` null = admin
 * (lst_mve_administrador: mesma consulta sem o filtro de destino).
 */
export async function listMvesParteDiaria(
  chefeId: number | null,
  diaInicial: string,
  diaFinal: string,
  opts: { mveId?: number; tipos?: TipoParte[] } = {},
): Promise<MveParteDiariaRow[]> {
  const tipos = opts.tipos ?? ['M+C', 'M', 'E']
  const partes = tipos.map((t) => `(${parteListaMves(t, chefeId != null, opts.mveId != null)})`)
  const sql = `${partes.join('\nUNION ALL\n')}\nORDER BY prefixo ASC, id ASC`
  const rows = await q(pool(), sql, { chefe: chefeId, ini: diaInicial, fim: diaFinal, mveId: opts.mveId ?? null })
  return rows.map((r) => ({
    id: Number(r.id),
    prefixo: str(r.prefixo),
    marca: str(r.marca),
    modelo: str(r.modelo),
    subgrupo: str(r.subgrupo),
    tipo: String(r.tipo) as TipoParte,
    apresentarFicha: sn(r.apresentar_ficha),
    mveTp: String(r.mve_tp) as MveTp,
    primeiroHorimetro: Number(r.primeiro_horimetro ?? 0),
    enviaKmRabbot: sn(r.envia_km_rabbot),
    chefeEquipeCadastralId: num(r.chefe_cadastral_id),
    chefeEquipeListaId: num(r.chefe_lista_id),
    transferenciaListaId: num(r.transferencia_id),
    transferenciaDtInicial: str(r.tr_dt_inicial),
    transferenciaDtFinal: str(r.tr_dt_final),
    medicaoGerada: sn(r.medicao_gerada),
    qtdMovimentacao: Number(r.qtd_movimentacao ?? 0),
  }))
}

export interface MveCadastro {
  id: number
  prefixo: string | null
  marca: string | null
  modelo: string | null
  mveTp: MveTp
  subgrupoId: number | null
  chefeEquipeId: number | null
  primeiroHorimetro: number
  enviaKmRabbot: boolean
  inativo: boolean
}

export async function getMveCadastro(mveId: number): Promise<MveCadastro | null> {
  const rows = await q(
    pool(),
    `SELECT mve_id, mve_prefixo, mve_marca, mve_modelo, mve_tp, mve_subgrupo_id, mve_chefe_equipe_id,
            mve_primeiro_horimetro, envia_km_rabbot, mve_inativo
       FROM cdt_mve WHERE mve_id = :mveId AND mve_deletado = 'N' LIMIT 1`,
    { mveId },
  )
  const r = rows[0]
  if (!r) return null
  return {
    id: Number(r.mve_id),
    prefixo: str(r.mve_prefixo),
    marca: str(r.mve_marca),
    modelo: str(r.mve_modelo),
    mveTp: String(r.mve_tp) as MveTp,
    subgrupoId: num(r.mve_subgrupo_id),
    chefeEquipeId: num(r.mve_chefe_equipe_id),
    primeiroHorimetro: Number(r.mve_primeiro_horimetro ?? 0),
    enviaKmRabbot: sn(r.envia_km_rabbot),
    inativo: sn(r.mve_inativo),
  }
}

// ============================================================================
//  Contratos (A.3, A.4, A.16)
// ============================================================================

export interface ContratoMesRow {
  contratoItemId: number
  garantia: number | null
  pup: number | null
  pui: number | null
  formularioMedicao: FormularioMedicao
  unidade: string | null
  formaRemuneracaoNome: string | null
  /** MIN/MAX entre todos os itens do tipo que sobrepõem o mês. */
  dtInicio: string | null
  dtFinal: string | null
}

const CONTRATO_SELECT = `
  SELECT i.contrato_item_id, i.contrato_item_garantia, i.contrato_item_preco_unitario_produtivo,
         i.contrato_item_preco_unitario_improdutivo, fr.forma_remuneracao_formulario_medicao,
         fr.forma_remuneracao_nome, uc.unidade_contrato_nome,
         DATE_FORMAT(i.contrato_item_dt_inicio, '%Y-%m-%d') AS dt_inicio,
         DATE_FORMAT(i.contrato_item_dt_final, '%Y-%m-%d') AS dt_final
    FROM cdt_contrato_item i
    JOIN cdt_mve m                ON m.mve_id = i.contrato_item_mve_id
    JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
    JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
   WHERE m.mve_inativo = 'N' AND m.mve_deletado = 'N' AND m.mve_id = :mveId
     AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
     AND fr.forma_remuneracao_tp = :tp`

function mapContrato(r: Row, dtInicio: unknown, dtFinal: unknown): ContratoMesRow {
  return {
    contratoItemId: Number(r.contrato_item_id),
    garantia: num(r.contrato_item_garantia),
    pup: num(r.contrato_item_preco_unitario_produtivo),
    pui: num(r.contrato_item_preco_unitario_improdutivo),
    formularioMedicao: r.forma_remuneracao_formulario_medicao === 'P' ? 'P' : 'MVE',
    unidade: str(r.unidade_contrato_nome),
    formaRemuneracaoNome: str(r.forma_remuneracao_nome),
    dtInicio: str(dtInicio),
    dtFinal: str(dtFinal),
  }
}

/** A.3 — um item do tipo que sobrepõe o mês (LIMIT 1) + MIN/MAX das datas de todos. */
export async function getContratoMesMve(
  mveId: number,
  diaInicial: string,
  diaFinal: string,
  tp: 'MVE' | 'EPP',
): Promise<ContratoMesRow | null> {
  const janela = `AND (   (i.contrato_item_dt_inicio BETWEEN :ini AND :fim)
                       OR (i.contrato_item_dt_final BETWEEN :ini AND :fim)
                       OR (i.contrato_item_dt_inicio <= :ini AND i.contrato_item_dt_final >= :fim))`
  const params = { mveId, tp, ini: diaInicial, fim: diaFinal }
  const [base, range] = await Promise.all([
    q(pool(), `${CONTRATO_SELECT} ${janela} ORDER BY i.contrato_item_id ASC LIMIT 1`, params),
    q(
      pool(),
      `SELECT DATE_FORMAT(MIN(i.contrato_item_dt_inicio), '%Y-%m-%d') AS dt_inicio,
              DATE_FORMAT(MAX(i.contrato_item_dt_final), '%Y-%m-%d') AS dt_final
         FROM cdt_contrato_item i
         JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
        WHERE i.contrato_item_mve_id = :mveId
          AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
          AND fr.forma_remuneracao_tp = :tp ${janela}`,
      params,
    ),
  ])
  const r = base[0]
  if (!r) return null
  return mapContrato(r, range[0]?.dt_inicio, range[0]?.dt_final)
}

export interface ItemContratoRow extends ContratoMesRow {
  /** cdt_contrato_item.contrato_item_projeto_id */
  projetoId: number | null
  /** cdt_projeto.projeto_cmve do projeto do item (projeto da central de máquinas) */
  projetoCmve: boolean
  /** contrato_item_servico_executado_id (o item de locação não tem) */
  servicoId: number | null
}

/**
 * Todos os itens de contrato do tipo que encostam no mês (ativos, não excluídos), com o projeto e o serviço de cada
 * um e as datas da própria vigência. É entre os vigentes na data que a linha escolhe o seu item, pelo projeto da
 * obra (`escolherItemDeContrato`): o equipamento que trabalha em obras de projetos diferentes tem um item por
 * projeto.
 */
export async function listItensContratoMes(
  mveId: number,
  diaInicial: string,
  diaFinal: string,
  tp: 'MVE' | 'EPP',
): Promise<ItemContratoRow[]> {
  const rows = await q(
    pool(),
    `SELECT i.contrato_item_id, i.contrato_item_garantia, i.contrato_item_preco_unitario_produtivo,
            i.contrato_item_preco_unitario_improdutivo, fr.forma_remuneracao_formulario_medicao,
            fr.forma_remuneracao_nome, uc.unidade_contrato_nome,
            DATE_FORMAT(i.contrato_item_dt_inicio, '%Y-%m-%d') AS dt_inicio,
            DATE_FORMAT(i.contrato_item_dt_final, '%Y-%m-%d') AS dt_final,
            i.contrato_item_projeto_id, i.contrato_item_servico_executado_id, cp.projeto_cmve
       FROM cdt_contrato_item i
       JOIN cdt_mve m                ON m.mve_id = i.contrato_item_mve_id
       JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
       JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
       LEFT JOIN cdt_projeto cp      ON cp.projeto_id = i.contrato_item_projeto_id
      WHERE m.mve_inativo = 'N' AND m.mve_deletado = 'N' AND m.mve_id = :mveId
        AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
        AND fr.forma_remuneracao_tp = :tp
        AND (   (i.contrato_item_dt_inicio BETWEEN :ini AND :fim)
             OR (i.contrato_item_dt_final BETWEEN :ini AND :fim)
             OR (i.contrato_item_dt_inicio <= :ini AND i.contrato_item_dt_final >= :fim))
      ORDER BY i.contrato_item_id ASC`,
    { mveId, tp, ini: diaInicial, fim: diaFinal },
  )
  return rows.map((r) => ({
    ...mapContrato(r, r.dt_inicio, r.dt_final),
    projetoId: num(r.contrato_item_projeto_id),
    projetoCmve: sn(r.projeto_cmve),
    servicoId: num(r.contrato_item_servico_executado_id),
  }))
}

/**
 * A.4 — item do tipo vigente na data (primeira linha por id, ≈ "ordem física" do web). É o contrato "do dia" que o
 * contexto mostra antes de a obra ser escolhida; o que vale no envio é o da linha (`listItensContratoMes`).
 */
export async function getContratoPorData(
  mveId: number,
  dt: string,
  tp: 'MVE' | 'EPP',
  conn?: Executor,
): Promise<ContratoMesRow | null> {
  const rows = await q(
    conn ?? pool(),
    `${CONTRATO_SELECT} AND :dt BETWEEN i.contrato_item_dt_inicio AND i.contrato_item_dt_final
     ORDER BY i.contrato_item_id ASC LIMIT 1`,
    { mveId, tp, dt },
  )
  const r = rows[0]
  return r ? mapContrato(r, r.dt_inicio, r.dt_final) : null
}

/** A.16 — itens de contrato de OUTRO tipo vigentes no mês (aviso do SIGA, não bloqueia). */
export async function listAvisosContratoOutroTipo(
  mveId: number,
  diaInicial: string,
  diaFinal: string,
  modulo: 'MVE' | 'EPP',
): Promise<string[]> {
  const filtro = modulo === 'MVE' ? "NOT IN ('MVE', 'C')" : "!= 'EPP'"
  const rows = await q(
    pool(),
    `SELECT DISTINCT cm.mve_prefixo, cfr.forma_remuneracao_tp AS tp
       FROM cdt_contrato_item cci
       JOIN cdt_mve cm ON cm.mve_id = cci.contrato_item_mve_id
       JOIN cdt_forma_remuneracao cfr ON cfr.forma_remuneracao_id = cci.contrato_item_forma_remuneracao_id
      WHERE cci.contrato_item_inativo = 'N' AND cci.contrato_item_deletado = 'N' AND cm.mve_id = :mveId
        AND cfr.forma_remuneracao_tp ${filtro}
        AND cm.mve_tp != 'C'
        AND (   :ini BETWEEN cci.contrato_item_dt_inicio AND cci.contrato_item_dt_final
             OR :fim BETWEEN cci.contrato_item_dt_inicio AND cci.contrato_item_dt_final
             OR cci.contrato_item_dt_inicio BETWEEN :ini AND :fim
             OR cci.contrato_item_dt_final BETWEEN :ini AND :fim)`,
    { mveId, ini: diaInicial, fim: diaFinal },
  )
  return rows.map(
    (r) => `Existem mais de um item de contrato ativos nas MVE's: ${str(r.mve_prefixo) ?? mveId} (${String(r.tp)})`,
  )
}

// ============================================================================
//  Transferência (A.5, A.8)
// ============================================================================

export interface TransferenciaCompleta {
  id: number
  dt: string
  destinoId: number
  origemId: number | null
  origemDt: string | null
  origemAnteriorId: number | null
  origemAnteriorDt: string | null
}

/** A.5 — maior mve_transferencia_id da MVE, com remetente e remetente anterior. */
export async function getUltimaTransferenciaCompleta(
  mveId: number,
  conn?: Executor,
): Promise<TransferenciaCompleta | null> {
  const rows = await q(
    conn ?? pool(),
    `SELECT t.mve_transferencia_id AS id,
            DATE_FORMAT(t.mve_transferencia_dt, '%Y-%m-%d') AS dt,
            t.mve_transferencia_chefe_equipe_destino_id AS destino_id,
            t2.mve_transferencia_chefe_equipe_destino_id AS origem_id,
            DATE_FORMAT(t2.mve_transferencia_dt, '%Y-%m-%d') AS origem_dt,
            t3.mve_transferencia_chefe_equipe_destino_id AS origem_anterior_id,
            DATE_FORMAT(t3.mve_transferencia_dt, '%Y-%m-%d') AS origem_anterior_dt
       FROM cdt_mve_transferencia t
       LEFT JOIN cdt_mve_transferencia t2 ON t2.mve_transferencia_id =
            (SELECT MAX(x.mve_transferencia_id) FROM cdt_mve_transferencia x
              WHERE x.mve_transferencia_mve_id = t.mve_transferencia_mve_id AND x.mve_transferencia_id < t.mve_transferencia_id)
       LEFT JOIN cdt_mve_transferencia t3 ON t3.mve_transferencia_id =
            (SELECT MAX(y.mve_transferencia_id) FROM cdt_mve_transferencia y
              WHERE y.mve_transferencia_mve_id = t.mve_transferencia_mve_id AND y.mve_transferencia_id < t2.mve_transferencia_id)
      WHERE t.mve_transferencia_mve_id = :mveId
      ORDER BY t.mve_transferencia_id DESC
      LIMIT 1`,
    { mveId },
  )
  const r = rows[0]
  if (!r || r.dt == null) return null
  return {
    id: Number(r.id),
    dt: String(r.dt),
    destinoId: Number(r.destino_id),
    origemId: num(r.origem_id),
    origemDt: str(r.origem_dt),
    origemAnteriorId: num(r.origem_anterior_id),
    origemAnteriorDt: str(r.origem_anterior_dt),
  }
}

/** A.8 — hodômetro de transferência ativa NA data (§3.5 #12). */
export async function getHodometroTransferenciaNoDia(mveId: number, dt: string): Promise<number | null> {
  const rows = await q(
    pool(),
    `SELECT mve_transferencia_ultimo_hodometro AS h FROM cdt_mve_transferencia
      WHERE mve_transferencia_mve_id = :mveId AND mve_transferencia_situacao = 'S'
        AND mve_transferencia_dt = :dt
      ORDER BY mve_transferencia_id DESC LIMIT 1`,
    { mveId, dt },
  )
  return num(rows[0]?.h)
}

/** A.8 — hodômetro de transferência ativa no dia SEGUINTE (§3.5 #13). */
export async function getHodometroTransferenciaDiaSeguinte(mveId: number, dt: string): Promise<number | null> {
  const rows = await q(
    pool(),
    `SELECT mve_transferencia_ultimo_hodometro AS h FROM cdt_mve_transferencia
      WHERE mve_transferencia_mve_id = :mveId AND mve_transferencia_situacao = 'S'
        AND DATE_SUB(mve_transferencia_dt, INTERVAL 1 DAY) = :dt
      ORDER BY mve_transferencia_id DESC LIMIT 1`,
    { mveId, dt },
  )
  return num(rows[0]?.h)
}

/** A.8 — linhas de OUTRO chefe na data (regra do dia da transferência, §3.6). */
export async function contarLancamentosOutroChefeNoDia(
  mveId: number,
  dt: string,
  chefeId: number,
  conn?: Executor,
): Promise<number> {
  const rows = await q(
    conn ?? pool(),
    `SELECT COUNT(*) AS qtd FROM mvt_mve mm
      WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = :mveId
        AND mm.mve_dt_movimentacao = :dt AND mm.mve_chefe_equipe_id != :chefeId`,
    { mveId, dt, chefeId },
  )
  return Number(rows[0]?.qtd ?? 0)
}

// ============================================================================
//  Obras, serviços, equipes (A.6, A.10, A.10b)
// ============================================================================

export interface ObraParteDiariaRow {
  id: number
  codigo: string
  nome: string | null
  projetoId: number
  projetoCmve: boolean
  tipoProjetoId: number | null
}

/** A.6 — obras ativas; CE/SU só as de projetos do chefe. `chefeId` null = admin. */
export async function listObrasDoChefe(chefeId: number | null): Promise<ObraParteDiariaRow[]> {
  const rows = await q(
    pool(),
    `SELECT co.obra_id, co.obra_codigo, co.obra_nome, co.obra_projeto_id, co.obra_obra_tp_projeto_id, cp.projeto_cmve
       FROM cdt_obra co
       JOIN cdt_projeto cp ON cp.projeto_id = co.obra_projeto_id
      WHERE co.obra_inativo = 'N' AND co.obra_deletado = 'N' AND co.obra_status = 'A'
        ${chefeId != null ? 'AND co.obra_projeto_id IN (SELECT utp.usuario_tem_projeto_projeto_id FROM sys_usuario_tem_projeto utp WHERE utp.usuario_tem_projeto_usuario_id = :chefeId)' : ''}
      ORDER BY co.obra_codigo ASC`,
    { chefeId },
  )
  return rows.map((r) => ({
    id: Number(r.obra_id),
    codigo: String(r.obra_codigo).trim(),
    nome: str(r.obra_nome),
    projetoId: Number(r.obra_projeto_id),
    projetoCmve: sn(r.projeto_cmve),
    tipoProjetoId: num(r.obra_obra_tp_projeto_id),
  }))
}

export async function getProjetoDaObra(
  obraId: number,
): Promise<{ projetoId: number; cmve: boolean; tipoProjetoId: number | null } | null> {
  const rows = await q(
    pool(),
    `SELECT co.obra_projeto_id, co.obra_obra_tp_projeto_id, cp.projeto_cmve
       FROM cdt_obra co JOIN cdt_projeto cp ON cp.projeto_id = co.obra_projeto_id
      WHERE co.obra_id = :obraId LIMIT 1`,
    { obraId },
  )
  const r = rows[0]
  if (!r) return null
  return { projetoId: Number(r.obra_projeto_id), cmve: sn(r.projeto_cmve), tipoProjetoId: num(r.obra_obra_tp_projeto_id) }
}

export interface ServicoParteDiariaRow {
  id: number
  nome: string
  isento: boolean
  grupoId: number | null
  grupoNome: string | null
  inativo: boolean
  coringa: boolean
  tp: string | null
}

const SERVICO_COLS = `se.servico_executado_id AS id, se.servico_executado_nome AS nome, se.servico_executado_isento AS isento,
         se.servico_executado_grupo_id AS grupo_id, g.grupo_nome, se.servico_executado_inativo AS inativo,
         se.servico_executado_servico_coringa AS coringa, se.servico_executado_tp AS tp`

function mapServico(r: Row): ServicoParteDiariaRow {
  return {
    id: Number(r.id),
    nome: String(r.nome).trim(),
    isento: sn(r.isento),
    grupoId: num(r.grupo_id),
    grupoNome: str(r.grupo_nome),
    inativo: sn(r.inativo),
    coringa: sn(r.coringa),
    tp: str(r.tp),
  }
}

/**
 * A.10 (versão do AJAX, sem filtro de tp — serve MVE e EPP): serviços do
 * subgrupo da MVE vinculados à obra ∪ coringas / improdutividade / manutenção.
 */
export async function listServicosMveObra(mveId: number, obraId: number): Promise<ServicoParteDiariaRow[]> {
  const rows = await q(
    pool(),
    `SELECT ${SERVICO_COLS}
       FROM cdt_subgrupo_tem_servico_executado stse
       JOIN cdt_subgrupo cs ON cs.subgrupo_id = stse.subgrupo_tem_servico_executado_subgrupo_id
       JOIN cdt_servico_executado se ON se.servico_executado_id = stse.subgrupo_tem_servico_executado_servico_executado_id
       LEFT JOIN cdt_grupo g ON g.grupo_id = se.servico_executado_grupo_id
       JOIN cdt_mve cm ON cm.mve_subgrupo_id = cs.subgrupo_id
      WHERE se.servico_executado_inativo = 'N' AND se.servico_executado_deletado = 'N'
        AND cm.mve_id = :mveId
        AND se.servico_executado_id IN (SELECT otse.obra_tem_servico_executado_servico_executado_id
                                          FROM cdt_obra_tem_servico_executado otse
                                         WHERE otse.obra_tem_servico_executado_obra_id = :obraId)
     UNION
     SELECT ${SERVICO_COLS}
       FROM cdt_servico_executado se
       JOIN cdt_grupo g ON g.grupo_id = se.servico_executado_grupo_id
      WHERE se.servico_executado_inativo = 'N' AND se.servico_executado_deletado = 'N'
        AND (se.servico_executado_servico_coringa = 'S' OR g.grupo_nome IN ('improdutividade', 'manutencao-e-mecanica'))
     ORDER BY nome ASC`,
    { mveId, obraId },
  )
  return rows.map(mapServico)
}

/** Serviço por id (validação de inativo; como o web, não filtra deletado). */
export async function getServicoParteDiaria(servicoId: number): Promise<ServicoParteDiariaRow | null> {
  const rows = await q(
    pool(),
    `SELECT ${SERVICO_COLS} FROM cdt_servico_executado se
       LEFT JOIN cdt_grupo g ON g.grupo_id = se.servico_executado_grupo_id
      WHERE se.servico_executado_id = :servicoId LIMIT 1`,
    { servicoId },
  )
  return rows[0] ? mapServico(rows[0]) : null
}

export interface EquipeParteRow {
  id: number
  nome: string
  /** Encarregado da equipe NESTE projeto (cdt_projeto_tem_equipe.projeto_tem_equipe_encarregado_id, NOT NULL). */
  encarregadoId: number | null
  encarregadoNome: string | null
}

/**
 * A.10b — equipes ativas do projeto da obra, com o encarregado de cada uma.
 * O vínculo equipe↔encarregado é por projeto (não há coluna em cdt_equipe);
 * o app usa isso só para filtrar a lista — mvt_mve não grava encarregado.
 */
export async function listEquipesPorObra(obraId: number): Promise<EquipeParteRow[]> {
  const rows = await q(
    pool(),
    `SELECT e.equipe_id AS id, e.equipe_nome AS nome,
            ope.projeto_tem_equipe_encarregado_id AS encarregado_id,
            en.encarregado_nome
       FROM cdt_projeto_tem_equipe ope
       JOIN cdt_equipe e ON e.equipe_id = ope.projeto_tem_equipe_equipe_id
       LEFT JOIN cdt_encarregado en ON en.encarregado_id = ope.projeto_tem_equipe_encarregado_id
      WHERE ope.projeto_tem_equipe_projeto_id = (SELECT co.obra_projeto_id FROM cdt_obra co WHERE co.obra_id = :obraId)
        AND e.equipe_inativo = 'N' AND e.equipe_deletado = 'N'
      ORDER BY en.encarregado_nome ASC, e.equipe_nome ASC`,
    { obraId },
  )
  return rows.map((r) => ({
    id: Number(r.id),
    nome: String(r.nome).trim(),
    encarregadoId: r.encarregado_id != null ? Number(r.encarregado_id) : null,
    encarregadoNome: r.encarregado_nome != null ? String(r.encarregado_nome).trim() : null,
  }))
}

// ============================================================================
//  MVE — linhas do mês, horímetro, km real, inserção (A.7, A.8, §3.4.3)
// ============================================================================

export interface LinhaMveRow {
  sigaMveId: number
  dt: string
  dia: number
  obraId: number | null
  obraCodigo: string | null
  servicoId: number | null
  servicoNome: string | null
  servicoGrupoId: number | null
  inicio: number
  termino: number
  chapa: string | null
  equipeId: number | null
  hInicio: string | null
  hFim: string | null
  ficha: string | null
  chefeEquipeId: number | null
  chefeEquipeNome: string | null
  transferenciaId: number | null
  medicaoGerada: SN
  observacao: string | null
  kmReal: number
  contratoItemId: number | null
}

/** A.7 — linhas do mês, ordem dt/id. LEFT JOIN em obra/serviço para não esconder linha com NULL. */
export async function listLinhasMesMve(mveId: number, diaInicial: string, diaFinal: string, conn?: Executor): Promise<LinhaMveRow[]> {
  const rows = await q(
    conn ?? pool(),
    `SELECT m.mve_id, DATE_FORMAT(m.mve_dt_movimentacao, '%Y-%m-%d') AS dt, DAY(m.mve_dt_movimentacao) AS dia,
            m.mve_obra_id, o.obra_codigo, m.mve_servico_executado_id, s.servico_executado_nome, s.servico_executado_grupo_id,
            m.mve_medicao_inicio, m.mve_medicao_termino, m.mve_chapa, m.mve_equipe_id,
            DATE_FORMAT(m.mve_h_inicio, '%H:%i') AS h_inicio, DATE_FORMAT(m.mve_h_fim, '%H:%i') AS h_fim,
            m.mve_ficha, m.mve_chefe_equipe_id, m.mve_chefe_equipe_nome, m.mve_transferencia_id,
            m.mve_medicao_gerada, m.mve_observacao, m.mve_km_real, m.mve_contrato_item_id
       FROM mvt_mve m
       LEFT JOIN cdt_servico_executado s ON s.servico_executado_id = m.mve_servico_executado_id
       LEFT JOIN cdt_obra o ON o.obra_id = m.mve_obra_id
      WHERE m.mve_mve_id = :mveId AND m.mve_deletado = 'N'
        AND m.mve_dt_movimentacao BETWEEN :ini AND :fim
      ORDER BY m.mve_dt_movimentacao ASC, m.mve_id ASC`,
    { mveId, ini: diaInicial, fim: diaFinal },
  )
  return rows.map((r) => ({
    sigaMveId: Number(r.mve_id),
    dt: String(r.dt),
    dia: Number(r.dia),
    obraId: num(r.mve_obra_id),
    obraCodigo: str(r.obra_codigo),
    servicoId: num(r.mve_servico_executado_id),
    servicoNome: str(r.servico_executado_nome),
    servicoGrupoId: num(r.servico_executado_grupo_id),
    inicio: Number(r.mve_medicao_inicio ?? 0),
    termino: Number(r.mve_medicao_termino ?? 0),
    chapa: str(r.mve_chapa),
    equipeId: num(r.mve_equipe_id),
    hInicio: str(r.h_inicio),
    hFim: str(r.h_fim),
    ficha: str(r.mve_ficha),
    chefeEquipeId: num(r.mve_chefe_equipe_id),
    chefeEquipeNome: str(r.mve_chefe_equipe_nome),
    transferenciaId: num(r.mve_transferencia_id),
    medicaoGerada: r.mve_medicao_gerada === 'S' ? 'S' : 'N',
    observacao: str(r.mve_observacao),
    kmReal: Number(r.mve_km_real ?? 0),
    contratoItemId: num(r.mve_contrato_item_id),
  }))
}

/** A.7 — último lançamento do chefe na MVE (qualquer mês): decide se pode fracionar (§3.3.2 #16). */
export async function getUltimoLancamentoDoChefe(
  mveId: number,
  chefeId: number,
  conn?: Executor,
): Promise<{ dt: string; id: number } | null> {
  const rows = await q(
    conn ?? pool(),
    `SELECT mm.mve_id AS id, DATE_FORMAT(mm.mve_dt_movimentacao, '%Y-%m-%d') AS dt
       FROM mvt_mve mm
      WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id = :mveId AND mm.mve_chefe_equipe_id = :chefeId
      ORDER BY mm.mve_dt_movimentacao DESC, mm.mve_id DESC LIMIT 1`,
    { mveId, chefeId },
  )
  const r = rows[0]
  return r ? { dt: String(r.dt), id: Number(r.id) } : null
}

/** A.7 (cauda) — bases do horímetro sugerido (§3.3.4); a regra max/trunc/fallback é pura. */
export async function getHorimetroSugeridoBase(
  mveId: number,
  dt: string,
  conn?: Executor,
): Promise<{ ultimoTermino: number | null; hodometroTransferencia: number | null }> {
  const exec = conn ?? pool()
  const [t, h] = await Promise.all([
    q(
      exec,
      `SELECT m.mve_medicao_termino AS v FROM mvt_mve m
        WHERE m.mve_deletado = 'N' AND m.mve_mve_id = :mveId AND m.mve_dt_movimentacao <= :dt
        ORDER BY m.mve_dt_movimentacao DESC, m.mve_id DESC LIMIT 1`,
      { mveId, dt },
    ),
    q(
      exec,
      `SELECT mve_transferencia_ultimo_hodometro AS v FROM cdt_mve_transferencia
        WHERE mve_transferencia_mve_id = :mveId AND mve_transferencia_situacao = 'S'
          AND mve_transferencia_dt <= :dt AND mve_transferencia_ultimo_hodometro > 0
        ORDER BY mve_transferencia_id DESC LIMIT 1`,
      { mveId, dt },
    ),
  ])
  return { ultimoTermino: num(t[0]?.v), hodometroTransferencia: num(h[0]?.v) }
}

/** A.8 — km_real da linha anterior (só MVE com envia_km_rabbot='S'); null = sem histórico. */
export async function getKmRealAnterior(
  mveId: number,
  dt: string,
  modo: 'INSERCAO' | 'FRACAO',
  conn: Executor,
): Promise<number | null> {
  const cmp = modo === 'INSERCAO' ? '<' : '='
  const rows = await q(
    conn,
    `SELECT h.mve_km_real AS v
       FROM mvt_movimentacao_historico h
       JOIN cdt_mve cm ON cm.mve_id = h.mve_mve_id
      WHERE h.mve_mve_id = :mveId AND h.mve_dt_movimentacao ${cmp} :dt AND cm.envia_km_rabbot = 'S'
      ORDER BY h.mve_dt_movimentacao DESC, h.mve_id DESC LIMIT 1`,
    { mveId, dt },
  )
  return num(rows[0]?.v)
}

export interface MvtMveInsertInput {
  mveId: number
  contratoItemId: number
  obraId: number
  ficha: string | null
  chefeEquipeId: number
  chefeEquipeNome: string
  transferenciaId: number | null
  transferenciaInsercaoId: number | null
  servicoExecutadoId: number
  dtMovimentacao: string
  medicaoInicio: number
  medicaoTermino: number
  kmReal: number
  /** já normalizada ('000000' quando vazia) */
  chapa: string
  equipeId: number | null
  hInicio: string | null
  hFim: string | null
  /** já sem acento */
  observacao: string | null
  cadastradorNome: string
}

/** §3.4.3 — INSERT em mvt_mve. Colunas de cálculo (mve_ca…mve_vr) ficam no default. */
export async function insertMvtMve(conn: mysql.Connection, d: MvtMveInsertInput): Promise<number> {
  const [res] = await conn.query<mysql.ResultSetHeader>(
    `INSERT INTO mvt_mve (
       mve_mve_id, mve_contrato_item_id, mve_obra_id, mve_ficha, mve_chefe_equipe_id, mve_chefe_equipe_nome,
       mve_transferencia_id, mve_transferencia_insercao_id, mve_servico_executado_id, mve_dt_movimentacao,
       mve_medicao_inicio, mve_medicao_termino, mve_km_real, mve_chapa, mve_equipe_id, mve_h_inicio, mve_h_fim,
       mve_observacao, mve_medicao_gerada, mve_cadastrador_nome, mve_cadastrador_dh, mve_deletado
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'N', ?, NOW(), 'N')`,
    [
      d.mveId,
      d.contratoItemId,
      d.obraId,
      d.ficha,
      d.chefeEquipeId,
      d.chefeEquipeNome.slice(0, 40),
      d.transferenciaId,
      d.transferenciaInsercaoId,
      d.servicoExecutadoId,
      d.dtMovimentacao,
      d.medicaoInicio,
      d.medicaoTermino,
      d.kmReal,
      d.chapa.slice(0, 10),
      d.equipeId,
      d.hInicio,
      d.hFim,
      d.observacao,
      d.cadastradorNome.slice(0, 100),
    ],
  )
  return Number(res.insertId)
}

// ============================================================================
//  EPP — linhas do mês, inserção, recálculo (A.15, §4.6, §4.7)
// ============================================================================

export interface LinhaEppRow {
  sigaEppId: number
  obraId: number
  obraCodigo: string | null
  servicoId: number
  servicoNome: string | null
  dtInicial: string
  dtFinal: string
  valor: number
  qr: number
  chefeEquipeId: number | null
  chefeEquipeNome: string | null
  transferenciaId: number | null
  medicaoGerada: SN
  observacao: string | null
  contratoItemId: number | null
  /** do serviço da linha */
  isento: boolean
  /** Pup do item de contrato da linha (null se o item sumiu — fica fora do cálculo, como o INNER JOIN do web) */
  pup: number | null
}

/** A.15 — linhas do mês (por dt_inicial), com isento e Pup do item da própria linha. */
export async function listLinhasMesEpp(mveId: number, diaInicial: string, diaFinal: string, conn?: Executor): Promise<LinhaEppRow[]> {
  const rows = await q(
    conn ?? pool(),
    `SELECT ep.equipamento_pequeno_id AS id, ep.equipamento_pequeno_obra_id AS obra_id, o.obra_codigo,
            ep.equipamento_pequeno_servico_executado_id AS servico_id, cse.servico_executado_nome AS servico_nome,
            cse.servico_executado_isento AS isento,
            DATE_FORMAT(ep.equipamento_pequeno_dt_inicial, '%Y-%m-%d') AS dt_inicial,
            DATE_FORMAT(ep.equipamento_pequeno_dt_final, '%Y-%m-%d') AS dt_final,
            ep.equipamento_valor AS valor, ep.equipamento_pequeno_qr AS qr,
            ep.equipamento_pequeno_chefe_equipe_id AS chefe_id, ep.equipamento_pequeno_chefe_equipe_nome AS chefe_nome,
            ep.equipamento_pequeno_transferencia_id AS transferencia_id,
            ep.equipamento_pequeno_medicao_gerada AS gerada, ep.equipamento_pequeno_observacao AS observacao,
            ep.equipamento_pequeno_contrato_item_id AS contrato_item_id,
            cci.contrato_item_preco_unitario_produtivo AS pup
       FROM mvt_equipamento_pequeno ep
       LEFT JOIN cdt_obra o ON o.obra_id = ep.equipamento_pequeno_obra_id
       LEFT JOIN cdt_servico_executado cse ON cse.servico_executado_id = ep.equipamento_pequeno_servico_executado_id
       LEFT JOIN cdt_contrato_item cci ON cci.contrato_item_id = ep.equipamento_pequeno_contrato_item_id
      WHERE ep.equipamento_pequeno_mve_id = :mveId AND ep.equipamento_pequeno_deletado = 'N'
        AND ep.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim
      ORDER BY ep.equipamento_pequeno_dt_inicial ASC, ep.equipamento_pequeno_id ASC`,
    { mveId, ini: diaInicial, fim: diaFinal },
  )
  return rows.map((r) => ({
    sigaEppId: Number(r.id),
    obraId: Number(r.obra_id),
    obraCodigo: str(r.obra_codigo),
    servicoId: Number(r.servico_id),
    servicoNome: str(r.servico_nome),
    dtInicial: String(r.dt_inicial),
    dtFinal: String(r.dt_final),
    valor: Number(r.valor ?? 0),
    qr: Number(r.qr ?? 0),
    chefeEquipeId: num(r.chefe_id),
    chefeEquipeNome: str(r.chefe_nome),
    transferenciaId: num(r.transferencia_id),
    medicaoGerada: r.gerada === 'S' ? 'S' : 'N',
    observacao: str(r.observacao),
    contratoItemId: num(r.contrato_item_id),
    isento: sn(r.isento),
    pup: num(r.pup),
  }))
}

/** A.15 — MAX(dt_final) de outro chefe no mês (§4.5 inserção #7). */
export async function getUltimaDtFinalOutroChefeEpp(
  mveId: number,
  diaInicial: string,
  diaFinal: string,
  chefeId: number,
  conn?: Executor,
): Promise<string | null> {
  const rows = await q(
    conn ?? pool(),
    `SELECT DATE_FORMAT(MAX(ep.equipamento_pequeno_dt_final), '%Y-%m-%d') AS v
       FROM mvt_equipamento_pequeno ep
      WHERE ep.equipamento_pequeno_mve_id = :mveId AND ep.equipamento_pequeno_deletado = 'N'
        AND ep.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim
        AND ep.equipamento_pequeno_chefe_equipe_id != :chefeId`,
    { mveId, ini: diaInicial, fim: diaFinal, chefeId },
  )
  return str(rows[0]?.v)
}

export interface EppInsertInput {
  mveId: number
  contratoItemId: number
  obraId: number
  servicoExecutadoId: number
  chefeEquipeId: number
  chefeEquipeNome: string
  transferenciaId: number | null
  transferenciaInsercaoId: number | null
  dtInicial: string
  dtFinal: string
  observacao: string | null
  cadastradorNome: string
}

/** §4.6 — INSERT em mvt_equipamento_pequeno; valor/qr provisórios 0, o recálculo do mês ajusta. */
export async function insertEquipamentoPequeno(conn: mysql.Connection, d: EppInsertInput): Promise<number> {
  const [res] = await conn.query<mysql.ResultSetHeader>(
    `INSERT INTO mvt_equipamento_pequeno (
       equipamento_pequeno_mve_id, equipamento_pequeno_contrato_item_id, equipamento_pequeno_obra_id,
       equipamento_pequeno_servico_executado_id, equipamento_pequeno_chefe_equipe_id, equipamento_pequeno_chefe_equipe_nome,
       equipamento_pequeno_transferencia_id, equipamento_pequeno_transferencia_insercao_id,
       equipamento_pequeno_dt_inicial, equipamento_pequeno_dt_final, equipamento_valor, equipamento_pequeno_qr,
       equipamento_pequeno_observacao, equipamento_pequeno_medicao_gerada,
       equipamento_pequeno_cadastrador_nome, equipamento_pequeno_cadastrador_dh, equipamento_pequeno_deletado
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'N', ?, NOW(), 'N')`,
    [
      d.mveId,
      d.contratoItemId,
      d.obraId,
      d.servicoExecutadoId,
      d.chefeEquipeId,
      d.chefeEquipeNome.slice(0, 40),
      d.transferenciaId,
      d.transferenciaInsercaoId,
      d.dtInicial,
      d.dtFinal,
      d.observacao,
      d.cadastradorNome.slice(0, 100),
    ],
  )
  return Number(res.insertId)
}

/** §4.7 — grava equipamento_valor / equipamento_pequeno_qr recalculados do mês. */
export async function updateValoresEpp(
  conn: mysql.Connection,
  linhas: Array<{ sigaEppId: number; valor: number; qr: number }>,
): Promise<void> {
  for (const l of linhas) {
    await conn.query(
      `UPDATE mvt_equipamento_pequeno SET equipamento_valor = ?, equipamento_pequeno_qr = ? WHERE equipamento_pequeno_id = ?`,
      [l.valor, l.qr, l.sigaEppId],
    )
  }
}

// ============================================================================
//  Pacote offline — tudo que o formulário precisa, de uma vez
// ============================================================================

export interface ResumoDiaMve {
  /** Mesmo valor de `contexto.dia.horimetroSugerido` (null em formulário P ou sem contrato no mês). */
  horimetroSugerido: number | null
  formularioMedicao: FormularioMedicao | null
  /** Linhas já gravadas no SIGA em `dt` (> 0 = o app lança frações). */
  linhasHoje: number
}

/**
 * Horímetro inicial + modo do dia de TODAS as MVEs de uma vez (1 query). Mesmas
 * bases de `getHorimetroSugeridoBase` + A.3 (1º item de contrato 'MVE' que
 * sobrepõe o mês, por id) via subconsultas correlatas — semântica idêntica à do
 * contexto individual (conferido em scripts/smoke-parte-diaria-pacote.ts).
 */
export async function getResumoDiaMves(
  mveIds: number[],
  dt: string,
  diaInicial: string,
  diaFinal: string,
): Promise<Record<string, ResumoDiaMve>> {
  const out: Record<string, ResumoDiaMve> = {}
  if (mveIds.length === 0) return out
  const rows = await q(
    pool(),
    `SELECT cm.mve_id, cm.mve_primeiro_horimetro AS primeiro,
            (SELECT m.mve_medicao_termino FROM mvt_mve m
              WHERE m.mve_deletado = 'N' AND m.mve_mve_id = cm.mve_id AND m.mve_dt_movimentacao <= :dt
              ORDER BY m.mve_dt_movimentacao DESC, m.mve_id DESC LIMIT 1) AS ultimo_termino,
            (SELECT t.mve_transferencia_ultimo_hodometro FROM cdt_mve_transferencia t
              WHERE t.mve_transferencia_mve_id = cm.mve_id AND t.mve_transferencia_situacao = 'S'
                AND t.mve_transferencia_dt <= :dt AND t.mve_transferencia_ultimo_hodometro > 0
              ORDER BY t.mve_transferencia_id DESC LIMIT 1) AS hod_transferencia,
            (SELECT COUNT(*) FROM mvt_mve m2
              WHERE m2.mve_deletado = 'N' AND m2.mve_mve_id = cm.mve_id AND m2.mve_dt_movimentacao = :dt) AS linhas_hoje,
            (SELECT fr.forma_remuneracao_formulario_medicao
               FROM cdt_contrato_item i
               JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
               JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
              WHERE i.contrato_item_mve_id = cm.mve_id
                AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
                AND fr.forma_remuneracao_tp = 'MVE'
                AND (   (i.contrato_item_dt_inicio BETWEEN :ini AND :fim)
                     OR (i.contrato_item_dt_final BETWEEN :ini AND :fim)
                     OR (i.contrato_item_dt_inicio <= :ini AND i.contrato_item_dt_final >= :fim))
              ORDER BY i.contrato_item_id ASC LIMIT 1) AS formulario
       FROM cdt_mve cm
      WHERE cm.mve_inativo = 'N' AND cm.mve_deletado = 'N' AND cm.mve_id IN (:mveIds)`,
    { mveIds, dt, ini: diaInicial, fim: diaFinal },
  )
  for (const r of rows) {
    const temContrato = r.formulario != null
    const formulario: FormularioMedicao | null = temContrato ? (r.formulario === 'P' ? 'P' : 'MVE') : null
    let horimetro: number | null = null
    if (formulario === 'MVE') {
      const v = Math.trunc(Math.max(Number(r.ultimo_termino ?? 0), Number(r.hod_transferencia ?? 0)))
      horimetro = v > 0 ? v : Math.trunc(Number(r.primeiro ?? 0))
    }
    out[String(r.mve_id)] = { horimetroSugerido: horimetro, formularioMedicao: formulario, linhasHoje: Number(r.linhas_hoje ?? 0) }
  }
  return out
}

export interface PacoteOfflineParteDiaria {
  /** Catálogo dos serviços citados em `universais` e `servicosPorObra`. */
  servicos: ServicoParteDiariaRow[]
  /** Coringas / improdutividade / manutenção — valem para qualquer MVE e obra. */
  universais: number[]
  /** subgrupoId → serviços ativos do subgrupo. */
  servicosPorSubgrupo: Record<string, number[]>
  /** obraId → serviços vinculados à obra (só os que aparecem em algum subgrupo do pacote). */
  servicosPorObra: Record<string, number[]>
  /** mveId → subgrupoId. */
  subgrupoPorMve: Record<string, number | null>
  /** projetoId → equipes ativas com encarregado (mesmo conteúdo de listEquipesPorObra). */
  equipesPorProjeto: Record<string, EquipeParteRow[]>
}

/**
 * Decompõe `listServicosMveObra` para o app montar a lista de QUALQUER par
 * (MVE, obra) sem rede: serviços(mve, obra) = (subgrupo(mve) ∩ obra) ∪ universais.
 * É a mesma consulta A.10, só que fatorada — o servidor continua validando o
 * serviço no envio. Evita o produto cartesiano de requests (116 MVEs × N obras).
 */
export async function getPacoteOfflineParteDiaria(
  mveIds: number[],
  obras: Array<{ id: number; projetoId: number }>,
): Promise<PacoteOfflineParteDiaria> {
  const subgrupoPorMve: Record<string, number | null> = {}
  if (mveIds.length > 0) {
    const rows = await q(pool(), `SELECT mve_id, mve_subgrupo_id FROM cdt_mve WHERE mve_id IN (:mveIds)`, { mveIds })
    for (const r of rows) subgrupoPorMve[String(r.mve_id)] = num(r.mve_subgrupo_id)
  }
  const subgrupoIds = [...new Set(Object.values(subgrupoPorMve).filter((v): v is number => v != null))]

  const servicosPorSubgrupo: Record<string, number[]> = {}
  const idsDeSubgrupo = new Set<number>()
  if (subgrupoIds.length > 0) {
    const rows = await q(
      pool(),
      `SELECT stse.subgrupo_tem_servico_executado_subgrupo_id AS sg, se.servico_executado_id AS id
         FROM cdt_subgrupo_tem_servico_executado stse
         JOIN cdt_subgrupo cs ON cs.subgrupo_id = stse.subgrupo_tem_servico_executado_subgrupo_id
         JOIN cdt_servico_executado se ON se.servico_executado_id = stse.subgrupo_tem_servico_executado_servico_executado_id
        WHERE se.servico_executado_inativo = 'N' AND se.servico_executado_deletado = 'N'
          AND stse.subgrupo_tem_servico_executado_subgrupo_id IN (:subgrupoIds)`,
      { subgrupoIds },
    )
    for (const r of rows) {
      const id = Number(r.id)
      ;(servicosPorSubgrupo[String(r.sg)] ??= []).push(id)
      idsDeSubgrupo.add(id)
    }
  }

  const obraIds = obras.map((o) => o.id)
  const servicosPorObra: Record<string, number[]> = {}
  if (obraIds.length > 0 && idsDeSubgrupo.size > 0) {
    const rows = await q(
      pool(),
      `SELECT otse.obra_tem_servico_executado_obra_id AS obra_id, otse.obra_tem_servico_executado_servico_executado_id AS id
         FROM cdt_obra_tem_servico_executado otse
        WHERE otse.obra_tem_servico_executado_obra_id IN (:obraIds)
          AND otse.obra_tem_servico_executado_servico_executado_id IN (:ids)`,
      { obraIds, ids: [...idsDeSubgrupo] },
    )
    for (const r of rows) (servicosPorObra[String(r.obra_id)] ??= []).push(Number(r.id))
  }

  const universaisRows = await q(
    pool(),
    `SELECT ${SERVICO_COLS}
       FROM cdt_servico_executado se
       JOIN cdt_grupo g ON g.grupo_id = se.servico_executado_grupo_id
      WHERE se.servico_executado_inativo = 'N' AND se.servico_executado_deletado = 'N'
        AND (se.servico_executado_servico_coringa = 'S' OR g.grupo_nome IN ('improdutividade', 'manutencao-e-mecanica'))`,
    {},
  )
  const universais = universaisRows.map(mapServico)

  // Catálogo: só o que pode aparecer em alguma lista (subgrupo ∩ alguma obra) + universais.
  const usados = new Set<number>()
  for (const ids of Object.values(servicosPorObra)) for (const id of ids) usados.add(id)
  const catalogo = new Map<number, ServicoParteDiariaRow>(universais.map((s) => [s.id, s]))
  const faltam = [...usados].filter((id) => !catalogo.has(id))
  if (faltam.length > 0) {
    const rows = await q(
      pool(),
      `SELECT ${SERVICO_COLS}
         FROM cdt_servico_executado se
         LEFT JOIN cdt_grupo g ON g.grupo_id = se.servico_executado_grupo_id
        WHERE se.servico_executado_id IN (:ids)`,
      { ids: faltam },
    )
    for (const r of rows) catalogo.set(Number(r.id), mapServico(r))
  }

  const equipesPorProjeto: Record<string, EquipeParteRow[]> = {}
  const projetoIds = [...new Set(obras.map((o) => o.projetoId))]
  if (projetoIds.length > 0) {
    const rows = await q(
      pool(),
      `SELECT ope.projeto_tem_equipe_projeto_id AS projeto_id, e.equipe_id AS id, e.equipe_nome AS nome,
              ope.projeto_tem_equipe_encarregado_id AS encarregado_id, en.encarregado_nome
         FROM cdt_projeto_tem_equipe ope
         JOIN cdt_equipe e ON e.equipe_id = ope.projeto_tem_equipe_equipe_id
         LEFT JOIN cdt_encarregado en ON en.encarregado_id = ope.projeto_tem_equipe_encarregado_id
        WHERE ope.projeto_tem_equipe_projeto_id IN (:projetoIds)
          AND e.equipe_inativo = 'N' AND e.equipe_deletado = 'N'
        ORDER BY en.encarregado_nome ASC, e.equipe_nome ASC`,
      { projetoIds },
    )
    for (const r of rows) {
      ;(equipesPorProjeto[String(r.projeto_id)] ??= []).push({
        id: Number(r.id),
        nome: String(r.nome).trim(),
        encarregadoId: r.encarregado_id != null ? Number(r.encarregado_id) : null,
        encarregadoNome: r.encarregado_nome != null ? String(r.encarregado_nome).trim() : null,
      })
    }
  }

  return {
    servicos: [...catalogo.values()].sort((a, b) => a.nome.localeCompare(b.nome)),
    universais: universais.map((s) => s.id),
    servicosPorSubgrupo,
    servicosPorObra,
    subgrupoPorMve,
    equipesPorProjeto,
  }
}
