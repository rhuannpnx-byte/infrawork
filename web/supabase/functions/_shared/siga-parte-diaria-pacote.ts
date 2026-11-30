// O que o pacote da Parte Diária (`parte_diaria_pacote`) leva por equipamento, para o app montar NO APARELHO o
// contexto de qualquer equipamento da lista, em qualquer data permitida, sem falar com o servidor: os itens de
// contrato com a vigência, as transferências, as últimas linhas (ou os períodos do mês, no pequeno porte) e o último
// dia lançado pelo chefe. Com isso, mais as regras que o app tem em cópia idêntica (`parte-diaria-regras.ts`), o
// aparelho refaz o que `carregarContexto` faz aqui: contrato do mês e do dia, horímetro inicial, dia novo ou
// frações, dias bloqueados e os bloqueios. O servidor continua conferindo tudo no envio.
//
// São as mesmas leituras de `_shared/monito/siga-parte-diaria-db.ts`, feitas para vários equipamentos de uma vez
// (um número fixo de consultas, não uma por equipamento) e sem recorte de mês onde o aparelho precisa atravessar a
// virada do mês:
//   - contratos: os itens do tipo do módulo (MVE ou EPP) cuja vigência encosta na janela [1º dia do mês da véspera,
//     último dia do mês seguinte]. O contrato "do mês" e "do dia" saem deles, como em getContratoMesMve,
//     listItensContratoMes e getContratoPorData;
//   - transferências: a última com as duas anteriores (getUltimaTransferenciaCompleta) e, das ativas, a base do
//     hodômetro e as recentes (getHorimetroSugeridoBase, getHodometroTransferenciaNoDia e ...DiaSeguinte);
//   - linhas de máquina e veículo: todas a partir da véspera de `dt` e a última anterior a ela (a "cauda": dá o
//     horímetro inicial, as linhas do dia e o que a próxima linha herda);
//   - períodos de pequeno porte: os do mês de `dt` (listLinhasMesEpp).
//
// Quem entra no pacote (versão 2): o equipamento que tem obra para lançar neste projeto. Para o chefe e o apoio são
// todos os da lista; para o administrador, que no SIGA vê a empresa inteira (mais de mil equipamentos), só os que
// estão com um chefe que tem o projeto ligado: os outros não têm obra a escolher nesta obra do InfraWork, e o envio
// deles seria recusado (`OBRA_NAO_PERMITIDA`). O pacote diz quantos ficaram de fora (`foraDoProjeto`). Há um teto de
// detalhes (`MAX_DETALHES`): acima dele ficam os de mais lançamentos no mês, e os outros vêm só na lista.
// SQL compatível com MySQL 5.7 (sem funções de janela).

import type mysql from 'npm:mysql2@3.11.5/promise'
import { pool } from './monito/ctx.ts'
import type { SessaoParte, SessoesParte } from './monito/parte-diaria-contexto.ts'
import { primeiroDiaDoMes, somarDias, ultimoDiaDoMes, type SN } from './monito/parte-diaria-regras.ts'
import type { ItemContratoRow, MveParteDiariaRow, TransferenciaCompleta } from './monito/siga-parte-diaria-db.ts'

type Row = mysql.RowDataPacket

const num = (v: unknown): number | null => (v == null ? null : Number(v))
const str = (v: unknown): string | null => (v == null ? null : String(v).trim())
const sn = (v: unknown): boolean => v === 'S'

/** Equipamentos com detalhe, no máximo. Acima disso o pacote passaria de alguns megabytes (ver docs/INTEGRACOES.md). */
export const MAX_DETALHES = 600

async function q(sql: string, params: Record<string, unknown>): Promise<Row[]> {
  const [rows] = await pool().query<Row[]>({ sql, namedPlaceholders: true, values: params } as unknown as mysql.QueryOptions)
  return rows
}

export interface ContratoDoPacote extends ItemContratoRow {
  /** forma de remuneração do item: `MVE` (máquina e veículo) ou `EPP` (pequeno porte) */
  tp: 'MVE' | 'EPP'
}

export interface TransferenciaAtiva {
  id: number
  dt: string
  hodometro: number | null
}

export interface LinhaMveDoPacote {
  sigaMveId: number
  dt: string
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
  chefeEquipeId: number | null
  transferenciaId: number | null
  medicaoGerada: SN
}

export interface PeriodoEppDoPacote {
  sigaEppId: number
  obraId: number
  obraCodigo: string | null
  servicoId: number
  servicoNome: string | null
  dtInicial: string
  dtFinal: string
  valor: number
  isento: boolean
  pup: number | null
  chefeEquipeId: number | null
  transferenciaId: number | null
  medicaoGerada: SN
}

export interface DetalheDoEquipamento {
  /** itens de contrato do tipo do módulo do equipamento, na janela do pacote, do menor número para o maior */
  contratos: ContratoDoPacote[]
  /** itens de contrato de outro tipo no mês de `dt` (aviso do SIGA; não bloqueia) */
  avisos: string[]
  transferencia: TransferenciaCompleta | null
  /** a transferência ativa de maior número com data anterior à véspera de `dt` e hodômetro maior que zero */
  hodometroBase: { id: number; hodometro: number } | null
  /** as transferências ativas com data a partir da véspera de `dt` */
  transferenciasRecentes: TransferenciaAtiva[]
  /** máquina e veículo: as linhas a partir da véspera de `dt` e a última anterior a ela */
  linhas?: LinhaMveDoPacote[]
  /** máquina e veículo: o último dia lançado pelo chefe da sessão no equipamento (qualquer mês) */
  ultimoDtChefe?: string | null
  /** pequeno porte: os períodos do mês de `dt` */
  periodos?: PeriodoEppDoPacote[]
}

export interface DetalhesDoPacote {
  /** chefes que têm o projeto ligado em sys_usuario_tem_projeto: é deles a obra que o equipamento pode lançar aqui */
  chefesDoProjeto: number[]
  /** a janela de vigência dos itens de contrato e a véspera a partir da qual vêm as linhas */
  janela: { contratosDesde: string; contratosAte: string; linhasDesde: string }
  detalhes: Record<string, DetalheDoEquipamento>
  /** equipamentos com obra neste projeto que ficaram sem detalhe pelo teto */
  detalhesCortados: number
  /** os equipamentos que têm obra para lançar neste projeto: são os que o pacote lista */
  comObra: Set<number>
}

const chefeDaSessao = (sessoes: SessoesParte, m: MveParteDiariaRow): SessaoParte | null => {
  const s = sessoes[m.tipo === 'E' ? 'EPP' : 'MVE']
  return 'recusa' in s ? null : s
}

/**
 * Os detalhes dos equipamentos que têm obra para lançar no projeto ligado. `obras` são as do pacote (já só as do
 * projeto): sem nenhuma, não há o que lançar e nenhum equipamento recebe detalhe.
 */
export async function detalhesDoPacote(p: {
  sessoes: SessoesParte
  mves: MveParteDiariaRow[]
  projeto: number
  temObras: boolean
  dt: string
}): Promise<DetalhesDoPacote> {
  const { sessoes, mves, projeto, dt } = p
  const ontem = somarDias(dt, -1)
  const janela = {
    contratosDesde: primeiroDiaDoMes(ontem),
    contratosAte: ultimoDiaDoMes(somarDias(ultimoDiaDoMes(dt), 1)),
    linhasDesde: ontem,
  }
  const chefesDoProjeto = (
    await q(
      `SELECT DISTINCT usuario_tem_projeto_usuario_id AS id FROM sys_usuario_tem_projeto
        WHERE usuario_tem_projeto_projeto_id = :projeto`,
      { projeto },
    )
  ).map((r) => Number(r.id))
  const vazio: DetalhesDoPacote = { chefesDoProjeto, janela, detalhes: {}, detalhesCortados: 0, comObra: new Set() }
  if (mves.length === 0 || !p.temObras) return vazio

  // A última transferência de cada equipamento (a de maior número), para saber com quem ele está.
  const todos = mves.map((m) => m.id)
  const ultimas = new Map<number, { dt: string | null; destinoId: number | null }>()
  for (const r of await q(
    `SELECT t.mve_transferencia_mve_id AS mve_id, DATE_FORMAT(t.mve_transferencia_dt, '%Y-%m-%d') AS dt,
            t.mve_transferencia_chefe_equipe_destino_id AS destino_id
       FROM cdt_mve_transferencia t
       JOIN (SELECT MAX(x.mve_transferencia_id) AS id FROM cdt_mve_transferencia x
              WHERE x.mve_transferencia_mve_id IN (:todos) GROUP BY x.mve_transferencia_mve_id) u
         ON u.id = t.mve_transferencia_id`,
    { todos },
  )) {
    ultimas.set(Number(r.mve_id), { dt: str(r.dt), destinoId: num(r.destino_id) })
  }
  // As obras oferecidas são as do chefe da sessão; o administrador vê as do chefe responsável pelo equipamento
  // (destino da última transferência, senão o da lista, senão o do cadastro), como em `carregarContexto`.
  const temObraAqui = (m: MveParteDiariaRow): boolean => {
    const sessao = chefeDaSessao(sessoes, m)
    if (!sessao) return false
    const ult = ultimas.get(m.id)
    const responsavel = (ult?.dt != null ? ult.destinoId : null) ?? m.chefeEquipeListaId ?? m.chefeEquipeCadastralId
    const chefe = sessao.chefeSessaoId ?? responsavel
    return chefe == null || chefesDoProjeto.includes(chefe)
  }
  const comObra = mves.filter(temObraAqui)
  const escolhidos =
    comObra.length <= MAX_DETALHES
      ? comObra
      : [...comObra]
          .sort((a, b) => b.qtdMovimentacao - a.qtdMovimentacao || (a.prefixo ?? '').localeCompare(b.prefixo ?? '') || a.id - b.id)
          .slice(0, MAX_DETALHES)
  if (escolhidos.length === 0) return vazio
  const ids = escolhidos.map((m) => m.id)
  const idsMve = escolhidos.filter((m) => m.tipo !== 'E').map((m) => m.id)
  const idsEpp = escolhidos.filter((m) => m.tipo === 'E').map((m) => m.id)
  const detalhes: Record<string, DetalheDoEquipamento> = {}
  for (const m of escolhidos) {
    detalhes[String(m.id)] = {
      contratos: [],
      avisos: [],
      transferencia: null,
      hodometroBase: null,
      transferenciasRecentes: [],
      ...(m.tipo === 'E' ? { periodos: [] } : { linhas: [], ultimoDtChefe: null }),
    }
  }
  const tipoDe = new Map(escolhidos.map((m) => [m.id, m.tipo === 'E' ? 'EPP' : 'MVE'] as const))
  const prefixoDe = new Map(escolhidos.map((m) => [m.id, m.prefixo]))

  // ── contratos ──
  for (const r of await q(
    `SELECT i.contrato_item_mve_id AS mve_id, i.contrato_item_id, i.contrato_item_garantia,
            i.contrato_item_preco_unitario_produtivo, i.contrato_item_preco_unitario_improdutivo,
            fr.forma_remuneracao_formulario_medicao, fr.forma_remuneracao_nome, fr.forma_remuneracao_tp AS tp,
            uc.unidade_contrato_nome,
            DATE_FORMAT(i.contrato_item_dt_inicio, '%Y-%m-%d') AS dt_inicio,
            DATE_FORMAT(i.contrato_item_dt_final, '%Y-%m-%d') AS dt_final,
            i.contrato_item_projeto_id, i.contrato_item_servico_executado_id, cp.projeto_cmve
       FROM cdt_contrato_item i
       JOIN cdt_mve m                ON m.mve_id = i.contrato_item_mve_id
       JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
       JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
       LEFT JOIN cdt_projeto cp      ON cp.projeto_id = i.contrato_item_projeto_id
      WHERE m.mve_inativo = 'N' AND m.mve_deletado = 'N' AND m.mve_id IN (:ids)
        AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
        AND fr.forma_remuneracao_tp IN ('MVE', 'EPP')
        AND i.contrato_item_dt_inicio <= :ate AND i.contrato_item_dt_final >= :desde
      ORDER BY i.contrato_item_id ASC`,
    { ids, desde: janela.contratosDesde, ate: janela.contratosAte },
  )) {
    const mveId = Number(r.mve_id)
    const tp = String(r.tp) === 'EPP' ? 'EPP' : 'MVE'
    // só os do tipo do módulo do equipamento (o de outro tipo vira aviso, abaixo)
    if (tipoDe.get(mveId) !== tp) continue
    detalhes[String(mveId)]?.contratos.push({
      contratoItemId: Number(r.contrato_item_id),
      garantia: num(r.contrato_item_garantia),
      pup: num(r.contrato_item_preco_unitario_produtivo),
      pui: num(r.contrato_item_preco_unitario_improdutivo),
      formularioMedicao: r.forma_remuneracao_formulario_medicao === 'P' ? 'P' : 'MVE',
      unidade: str(r.unidade_contrato_nome),
      formaRemuneracaoNome: str(r.forma_remuneracao_nome),
      dtInicio: str(r.dt_inicio),
      dtFinal: str(r.dt_final),
      projetoId: num(r.contrato_item_projeto_id),
      projetoCmve: sn(r.projeto_cmve),
      servicoId: num(r.contrato_item_servico_executado_id),
      tp,
    })
  }

  // ── aviso de contrato de outro tipo no mês (A.16) ──
  for (const r of await q(
    `SELECT DISTINCT cm.mve_id, cfr.forma_remuneracao_tp AS tp
       FROM cdt_contrato_item cci
       JOIN cdt_mve cm ON cm.mve_id = cci.contrato_item_mve_id
       JOIN cdt_forma_remuneracao cfr ON cfr.forma_remuneracao_id = cci.contrato_item_forma_remuneracao_id
      WHERE cci.contrato_item_inativo = 'N' AND cci.contrato_item_deletado = 'N' AND cm.mve_id IN (:ids)
        AND cm.mve_tp != 'C'
        AND (   :ini BETWEEN cci.contrato_item_dt_inicio AND cci.contrato_item_dt_final
             OR :fim BETWEEN cci.contrato_item_dt_inicio AND cci.contrato_item_dt_final
             OR cci.contrato_item_dt_inicio BETWEEN :ini AND :fim
             OR cci.contrato_item_dt_final BETWEEN :ini AND :fim)
      ORDER BY cm.mve_id, cfr.forma_remuneracao_tp`,
    { ids, ini: primeiroDiaDoMes(dt), fim: ultimoDiaDoMes(dt) },
  )) {
    const mveId = Number(r.mve_id)
    const tp = String(r.tp)
    const outroTipo = tipoDe.get(mveId) === 'MVE' ? tp !== 'MVE' && tp !== 'C' : tp !== 'EPP'
    if (!outroTipo) continue
    detalhes[String(mveId)]?.avisos.push(
      `Existem mais de um item de contrato ativos nas MVE's: ${prefixoDe.get(mveId) ?? mveId} (${tp})`,
    )
  }

  // ── transferências: a última com as duas anteriores, a base do hodômetro e as ativas recentes ──
  const porMve = new Map<number, Array<{ id: number; dt: string | null; destinoId: number | null; ativa: boolean; hodometro: number | null }>>()
  for (const r of await q(
    `SELECT mve_transferencia_id AS id, mve_transferencia_mve_id AS mve_id,
            DATE_FORMAT(mve_transferencia_dt, '%Y-%m-%d') AS dt,
            mve_transferencia_chefe_equipe_destino_id AS destino_id, mve_transferencia_situacao AS situacao,
            mve_transferencia_ultimo_hodometro AS hodometro
       FROM cdt_mve_transferencia
      WHERE mve_transferencia_mve_id IN (:ids)
      ORDER BY mve_transferencia_mve_id ASC, mve_transferencia_id ASC`,
    { ids },
  )) {
    const mveId = Number(r.mve_id)
    const lista = porMve.get(mveId) ?? []
    lista.push({ id: Number(r.id), dt: str(r.dt), destinoId: num(r.destino_id), ativa: sn(r.situacao), hodometro: num(r.hodometro) })
    porMve.set(mveId, lista)
  }
  for (const [mveId, lista] of porMve) {
    const d = detalhes[String(mveId)]
    if (!d) continue
    const [t3, t2, t] = [lista[lista.length - 3], lista[lista.length - 2], lista[lista.length - 1]]
    if (t && t.dt != null) {
      d.transferencia = {
        id: t.id,
        dt: t.dt,
        destinoId: Number(t.destinoId),
        origemId: t2?.destinoId ?? null,
        origemDt: t2?.dt ?? null,
        origemAnteriorId: t3?.destinoId ?? null,
        origemAnteriorDt: t3?.dt ?? null,
      }
    }
    for (const x of lista) {
      if (!x.ativa || x.dt == null) continue
      if (x.dt >= ontem) d.transferenciasRecentes.push({ id: x.id, dt: x.dt, hodometro: x.hodometro })
      else if ((x.hodometro ?? 0) > 0) d.hodometroBase = { id: x.id, hodometro: Number(x.hodometro) } // a de maior número fica
    }
  }

  // ── máquina e veículo: as linhas a partir da véspera e a última anterior a ela; o último dia do chefe ──
  if (idsMve.length > 0) {
    const COLUNAS = `m.mve_id, m.mve_mve_id, DATE_FORMAT(m.mve_dt_movimentacao, '%Y-%m-%d') AS dt,
            m.mve_obra_id, o.obra_codigo, m.mve_servico_executado_id, s.servico_executado_nome, s.servico_executado_grupo_id,
            m.mve_medicao_inicio, m.mve_medicao_termino, m.mve_chapa, m.mve_equipe_id,
            DATE_FORMAT(m.mve_h_inicio, '%H:%i') AS h_inicio, DATE_FORMAT(m.mve_h_fim, '%H:%i') AS h_fim,
            m.mve_chefe_equipe_id, m.mve_transferencia_id, m.mve_medicao_gerada`
    const linha = (r: Row): LinhaMveDoPacote => ({
      sigaMveId: Number(r.mve_id),
      dt: String(r.dt),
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
      chefeEquipeId: num(r.mve_chefe_equipe_id),
      transferenciaId: num(r.mve_transferencia_id),
      medicaoGerada: r.mve_medicao_gerada === 'S' ? 'S' : 'N',
    })
    // a última linha anterior à véspera: a de maior data e, nela, a de maior número (a ordem do horímetro sugerido)
    const anteriores = await q(
      `SELECT ${COLUNAS}
         FROM mvt_mve m
         JOIN (SELECT MAX(x.mve_id) AS id
                 FROM mvt_mve x
                 JOIN (SELECT y.mve_mve_id, MAX(y.mve_dt_movimentacao) AS dt
                         FROM mvt_mve y
                        WHERE y.mve_deletado = 'N' AND y.mve_mve_id IN (:ids) AND y.mve_dt_movimentacao < :ontem
                        GROUP BY y.mve_mve_id) z
                   ON z.mve_mve_id = x.mve_mve_id AND z.dt = x.mve_dt_movimentacao
                WHERE x.mve_deletado = 'N'
                GROUP BY x.mve_mve_id) u ON u.id = m.mve_id
         LEFT JOIN cdt_servico_executado s ON s.servico_executado_id = m.mve_servico_executado_id
         LEFT JOIN cdt_obra o ON o.obra_id = m.mve_obra_id`,
      { ids: idsMve, ontem },
    )
    const recentes = await q(
      `SELECT ${COLUNAS}
         FROM mvt_mve m
         LEFT JOIN cdt_servico_executado s ON s.servico_executado_id = m.mve_servico_executado_id
         LEFT JOIN cdt_obra o ON o.obra_id = m.mve_obra_id
        WHERE m.mve_mve_id IN (:ids) AND m.mve_deletado = 'N' AND m.mve_dt_movimentacao >= :ontem
        ORDER BY m.mve_dt_movimentacao ASC, m.mve_id ASC`,
      { ids: idsMve, ontem },
    )
    for (const r of [...anteriores, ...recentes]) detalhes[String(r.mve_mve_id)]?.linhas?.push(linha(r))

    // o último dia lançado pelo chefe da sessão (só quem tem chefe na sessão; o administrador fraciona qualquer dia)
    const sessaoMve = sessoes.MVE
    const chefe = 'recusa' in sessaoMve ? null : sessaoMve.chefeSessaoId
    if (chefe != null) {
      for (const r of await q(
        `SELECT mm.mve_mve_id AS mve_id, DATE_FORMAT(MAX(mm.mve_dt_movimentacao), '%Y-%m-%d') AS dt
           FROM mvt_mve mm
          WHERE mm.mve_deletado = 'N' AND mm.mve_mve_id IN (:ids) AND mm.mve_chefe_equipe_id = :chefe
          GROUP BY mm.mve_mve_id`,
        { ids: idsMve, chefe },
      )) {
        const d = detalhes[String(r.mve_id)]
        if (d) d.ultimoDtChefe = str(r.dt)
      }
    }
  }

  // ── pequeno porte: os períodos do mês de `dt` (A.15) ──
  if (idsEpp.length > 0) {
    for (const r of await q(
      `SELECT ep.equipamento_pequeno_mve_id AS mve_id, ep.equipamento_pequeno_id AS id,
              ep.equipamento_pequeno_obra_id AS obra_id, o.obra_codigo,
              ep.equipamento_pequeno_servico_executado_id AS servico_id, cse.servico_executado_nome AS servico_nome,
              cse.servico_executado_isento AS isento,
              DATE_FORMAT(ep.equipamento_pequeno_dt_inicial, '%Y-%m-%d') AS dt_inicial,
              DATE_FORMAT(ep.equipamento_pequeno_dt_final, '%Y-%m-%d') AS dt_final,
              ep.equipamento_valor AS valor,
              ep.equipamento_pequeno_chefe_equipe_id AS chefe_id,
              ep.equipamento_pequeno_transferencia_id AS transferencia_id,
              ep.equipamento_pequeno_medicao_gerada AS gerada,
              cci.contrato_item_preco_unitario_produtivo AS pup
         FROM mvt_equipamento_pequeno ep
         LEFT JOIN cdt_obra o ON o.obra_id = ep.equipamento_pequeno_obra_id
         LEFT JOIN cdt_servico_executado cse ON cse.servico_executado_id = ep.equipamento_pequeno_servico_executado_id
         LEFT JOIN cdt_contrato_item cci ON cci.contrato_item_id = ep.equipamento_pequeno_contrato_item_id
        WHERE ep.equipamento_pequeno_mve_id IN (:ids) AND ep.equipamento_pequeno_deletado = 'N'
          AND ep.equipamento_pequeno_dt_inicial BETWEEN :ini AND :fim
        ORDER BY ep.equipamento_pequeno_dt_inicial ASC, ep.equipamento_pequeno_id ASC`,
      { ids: idsEpp, ini: primeiroDiaDoMes(dt), fim: ultimoDiaDoMes(dt) },
    )) {
      detalhes[String(r.mve_id)]?.periodos?.push({
        sigaEppId: Number(r.id),
        obraId: Number(r.obra_id),
        obraCodigo: str(r.obra_codigo),
        servicoId: Number(r.servico_id),
        servicoNome: str(r.servico_nome),
        dtInicial: String(r.dt_inicial),
        dtFinal: String(r.dt_final),
        valor: Number(r.valor ?? 0),
        isento: sn(r.isento),
        pup: num(r.pup),
        chefeEquipeId: num(r.chefe_id),
        transferenciaId: num(r.transferencia_id),
        medicaoGerada: r.gerada === 'S' ? 'S' : 'N',
      })
    }
  }

  return {
    chefesDoProjeto,
    janela,
    detalhes,
    detalhesCortados: comObra.length - escolhidos.length,
    comObra: new Set(comObra.map((m) => m.id)),
  }
}
