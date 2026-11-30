// Pacote do Carreteiro para uso sem sinal (ação `carreteiro_pacote` da função siga-campo): numa conexão e num
// número fixo de consultas, tudo que as telas do Carreteiro leem do SIGA para montar uma ficha. É o que o app
// guarda no aparelho (`campo/src/core/offline/`), no lugar de uma chamada por obra e outra por caminhão.
//
// As leituras são as mesmas das ações `carreteiro_catalogo`, `carreteiro_caminhoes` e `carreteiro_servicos`, com as
// mesmas conferências de quem pode (perfil do cadastro do SIGA, projetos do chefe, obra do projeto ligado); muda só
// que os serviços de todos os caminhões saem de uma consulta e que os itens de contrato vêm com a vigência, numa
// janela que cobre os próximos dois meses: o aparelho filtra pela data da ficha, e a lista continua valendo amanhã e
// na virada do mês. O que depende da data (chefe da obra, caminhões do chefe, medição gerada) é o retrato de `dt`;
// o servidor confere tudo de novo no envio.

import { consultar, type ConexaoSiga } from './siga.ts'
import {
  destinosDoProjeto,
  locaisDeCarga,
  obrasDoProjeto,
  type DestinoSiga,
  type LocalCargaSiga,
  type ObraSiga
} from './siga-carreteiro-catalogo.ts'
import { adminDoCadastro, perfilTemMetodo, type PerfilSiga } from './siga-perfil.ts'
import {
  METODO_DO_CARRETEIRO,
  METODO_DO_CARRETEIRO_PROPRIO,
  autorizarObra,
  perfilDoCarreteiro
} from './monito/carreteiro-cabecalho.ts'
import { primeiroDiaDoMes, somarDias, ultimoDiaDoMes } from './monito/parte-diaria-regras.ts'
import {
  getCapacidadesCarga,
  getChefeObraNaData,
  getDiasRetroativoLancamento,
  getPlacasMves,
  listEquipamentosDeCarga,
  listMvesDoChefeNaData,
  type EquipamentoDeCarga,
  type UsuarioResumo
} from './monito/siga-db.ts'
import { listMvesParteDiaria } from './monito/siga-parte-diaria-db.ts'

type Linha = Record<string, unknown>
const txt = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim()
  return s === '' ? null : s
}
const numeroOuNulo = (v: unknown): number | null => {
  if (v == null || String(v).trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Dias à frente de `dt` que a janela dos itens de contrato cobre (a lista guardada vale pela virada do mês). */
export const DIAS_DA_JANELA_DE_CONTRATO = 62

/** Item de contrato de carreteiro do caminhão, com a vigência: o aparelho monta a lista de serviços da data. */
export interface ItemDeServicoDoCaminhao {
  /** o serviço executado */
  id: number
  nome: string
  inativo: boolean
  unidade: string | null
  material: string | null
  contratoItemId: number
  contratoGarantia: number | null
  contratoPreco: number | null
  contratoDtInicio: string
  contratoDtFinal: string
  bloqueioCubagem: boolean
}

export interface CaminhaoDoPacote {
  id: number
  prefixo: string | null
  placa: string | null
  marca: string | null
  modelo: string | null
  proprio: boolean
  capacidadeCarga: number | null
  /** alguma ficha do caminhão no mês de `dt` já tem a medição gerada (só o de terceiro: no próprio vale a da linha do dia) */
  medicaoGerada: boolean
  /** a última transferência cadastrada do caminhão */
  transferencia: { id: number; dt: string; destinoId: number } | null
  /** itens de contrato de carreteiro na janela, do serviço em ordem de nome e do item mais novo para o mais antigo */
  itens: ItemDeServicoDoCaminhao[]
}

export interface ObraDoPacote {
  /** o chefe do projeto da obra em `dt`; null = a obra não tem chefe na data (não recebe ficha) */
  chefe: UsuarioResumo | null
  /** a obra não é alcançada pelo perfil de quem lança (a mesma recusa de `carreteiro_caminhoes`) */
  recusa?: { code: string; message: string }
  /** ids em `caminhoes` */
  caminhoes: number[]
}

export interface PacoteCarreteiro {
  versao: 1
  projeto_id: number
  /** a data a que o retrato se refere */
  dt: string
  /** o que impede o usuário de lançar qualquer coisa (apoio sem chefe, perfil sem acesso); null = nada */
  sem_acesso: string | null
  /** quem lança, para a conferência local do cabeçalho quando não há rede */
  permissoes: {
    /** age como administrador no Carreteiro (pelo cadastro ou pelo administrador temporário do módulo) */
    admin: boolean
    /** o chefe cujas obras e caminhões valem para o usuário (null no administrador) */
    chefeSessao: number | null
    /** tem a permissão do formulário de Carreteiros (caminhão de terceiro) */
    terceiro: boolean
    /** tem a permissão do formulário da MVE (viagens do caminhão próprio) */
    proprio: boolean
    inibeRetroativo: boolean
    diasRetroativo: number | null
  }
  obras: ObraSiga[]
  locais_carga: LocalCargaSiga[]
  destinos_rodoviario: DestinoSiga[]
  destinos_urbana: DestinoSiga[]
  por_obra: Record<string, ObraDoPacote>
  caminhoes: CaminhaoDoPacote[]
  /** o que o SIGA web oferece em "PF Equip Carga" na viagem da ficha sem NF */
  equipamentos_carga: EquipamentoDeCarga[]
}

/**
 * Itens de contrato de carreteiro (forma 'C') de vários caminhões cuja vigência encosta em [desde, ate]. Os mesmos
 * filtros e a mesma ordem de `listServicosContratoMve` (serviço por nome, item mais novo primeiro), com a unidade e o
 * material do serviço na mesma consulta.
 */
async function itensDeServicoDosCaminhoes(
  con: ConexaoSiga,
  mveIds: number[],
  desde: string,
  ate: string
): Promise<Map<number, ItemDeServicoDoCaminhao[]>> {
  const out = new Map<number, ItemDeServicoDoCaminhao[]>()
  if (mveIds.length === 0) return out
  const linhas = await consultar<Linha>(
    con,
    `SELECT m.mve_id, s.servico_executado_id, s.servico_executado_nome, s.servico_executado_inativo,
            s.servico_executado_bloqueio_cubagem, u.unidade_nome, mt.material_nome,
            i.contrato_item_id, i.contrato_item_garantia, i.contrato_item_preco_unitario_produtivo,
            DATE_FORMAT(i.contrato_item_dt_inicio, '%Y-%m-%d') AS dt_inicio,
            DATE_FORMAT(i.contrato_item_dt_final, '%Y-%m-%d') AS dt_final
       FROM cdt_contrato_item i
       JOIN cdt_mve m                ON m.mve_id = i.contrato_item_mve_id
       JOIN cdt_subgrupo g           ON g.subgrupo_id = m.mve_subgrupo_id
       JOIN cdt_forma_remuneracao fr ON fr.forma_remuneracao_id = i.contrato_item_forma_remuneracao_id
       JOIN cdt_unidade_contrato uc  ON uc.unidade_contrato_id = fr.forma_remuneracao_unidade_contrato_id
       JOIN cdt_servico_executado s  ON s.servico_executado_id = i.contrato_item_servico_executado_id
       LEFT JOIN cdt_unidade u       ON u.unidade_id = s.servico_executado_unidade_id
       LEFT JOIN cdt_material mt     ON mt.material_id = s.servico_executado_material_id
      WHERE m.mve_id IN (?)
        AND m.mve_inativo = 'N' AND m.mve_deletado = 'N'
        AND i.contrato_item_inativo = 'N' AND i.contrato_item_deletado = 'N'
        AND fr.forma_remuneracao_tp = 'C'
        AND s.servico_executado_deletado = 'N'
        AND i.contrato_item_dt_final >= ? AND i.contrato_item_dt_inicio <= ?
      ORDER BY m.mve_id, s.servico_executado_nome, i.contrato_item_id DESC`,
    [mveIds, desde, ate]
  )
  for (const l of linhas) {
    const mveId = Number(l.mve_id)
    const lista = out.get(mveId) ?? []
    lista.push({
      id: Number(l.servico_executado_id),
      nome: String(l.servico_executado_nome).trim(),
      inativo: l.servico_executado_inativo === 'S',
      unidade: txt(l.unidade_nome),
      material: txt(l.material_nome),
      contratoItemId: Number(l.contrato_item_id),
      contratoGarantia: numeroOuNulo(l.contrato_item_garantia),
      contratoPreco: numeroOuNulo(l.contrato_item_preco_unitario_produtivo),
      contratoDtInicio: String(l.dt_inicio),
      contratoDtFinal: String(l.dt_final),
      bloqueioCubagem: l.servico_executado_bloqueio_cubagem === 'S'
    })
    out.set(mveId, lista)
  }
  return out
}

/** Caminhões com alguma ficha de medição gerada no mês de `dt` (`mveTemMedicaoGerada`, para vários de uma vez). */
async function caminhoesComMedicaoGerada(con: ConexaoSiga, mveIds: number[], dt: string): Promise<Set<number>> {
  if (mveIds.length === 0) return new Set()
  const linhas = await consultar<Linha>(
    con,
    `SELECT DISTINCT carreteiro_mve_id AS id FROM mvt_carreteiro
      WHERE carreteiro_deletado = 'N' AND carreteiro_mve_id IN (?)
        AND YEAR(carreteiro_dt_movimentacao) = YEAR(?) AND MONTH(carreteiro_dt_movimentacao) = MONTH(?)
        AND carreteiro_medicao_gerada = 'S'`,
    [mveIds, dt, dt]
  )
  return new Set(linhas.map((l) => Number(l.id)))
}

/** A última transferência cadastrada de cada caminhão (`getUltimaTransferenciaMve`, para vários de uma vez). */
async function ultimasTransferencias(
  con: ConexaoSiga,
  mveIds: number[]
): Promise<Map<number, { id: number; dt: string; destinoId: number }>> {
  const out = new Map<number, { id: number; dt: string; destinoId: number }>()
  if (mveIds.length === 0) return out
  const linhas = await consultar<Linha>(
    con,
    `SELECT t.mve_transferencia_mve_id AS mve_id, t.mve_transferencia_id AS id,
            DATE_FORMAT(t.mve_transferencia_dt, '%Y-%m-%d') AS dt,
            t.mve_transferencia_chefe_equipe_destino_id AS destino_id
       FROM cdt_mve_transferencia t
       JOIN (SELECT MAX(x.mve_transferencia_id) AS id FROM cdt_mve_transferencia x
              WHERE x.mve_transferencia_mve_id IN (?) GROUP BY x.mve_transferencia_mve_id) u
         ON u.id = t.mve_transferencia_id`,
    [mveIds]
  )
  for (const l of linhas) {
    if (l.dt == null) continue
    out.set(Number(l.mve_id), { id: Number(l.id), dt: String(l.dt), destinoId: Number(l.destino_id) })
  }
  return out
}

/**
 * Monta o pacote. Roda dentro de `comConexao` (as leituras portadas do Monito usam a conexão da requisição).
 * `perfil` é o de quem lança no Carreteiro; se não vier, é lido do cadastro do SIGA.
 */
export async function pacoteDoCarreteiro(
  con: ConexaoSiga,
  p: { projeto: number; usuarioSiga: number; dt: string; perfil?: PerfilSiga }
): Promise<PacoteCarreteiro> {
  const { projeto, dt } = p
  const perfil = p.perfil ?? (await perfilDoCarreteiro(p.usuarioSiga))
  const obras = await obrasDoProjeto(con, projeto, perfil)
  const locais = await locaisDeCarga(con, projeto)
  const rodoviario = await destinosDoProjeto(con, projeto, 'rodoviario')
  const urbana = await destinosDoProjeto(con, projeto, 'urbana')
  const admin = adminDoCadastro(perfil)
  const permissoes = {
    admin: perfil.papel === 'admin',
    chefeSessao: perfil.chefeEfetivo,
    terceiro: admin || (await perfilTemMetodo(con, perfil, METODO_DO_CARRETEIRO)),
    proprio: admin || (await perfilTemMetodo(con, perfil, METODO_DO_CARRETEIRO_PROPRIO)),
    inibeRetroativo: await perfilTemMetodo(con, perfil, 'mvtCarreteiroActionInibirDataRetroativa'),
    diasRetroativo: await getDiasRetroativoLancamento()
  }

  // Chefe e caminhões de cada obra. As obras são todas do projeto ligado, e o chefe é o do projeto na data: a
  // leitura dos caminhões é feita uma vez por chefe, não por obra.
  const porObra: Record<string, ObraDoPacote> = {}
  const caminhoes = new Map<number, Omit<CaminhaoDoPacote, 'medicaoGerada' | 'transferencia' | 'itens'>>()
  const doChefe = new Map<number, number[]>()
  for (const obra of obras) {
    const auth = await autorizarObra(perfil, obra.id)
    if ('recusa' in auth) {
      porObra[String(obra.id)] = { chefe: null, recusa: { code: auth.recusa.code, message: auth.recusa.message }, caminhoes: [] }
      continue
    }
    const chefe = await getChefeObraNaData(obra.id, dt)
    if (!chefe) {
      porObra[String(obra.id)] = { chefe: null, caminhoes: [] }
      continue
    }
    let ids = doChefe.get(chefe.id)
    if (!ids) {
      // terceiros (mve_tp 'C', contrato 'C') e frota própria ("M+C" do mês), como em `carreteiro_caminhoes`
      const terceiros = await listMvesDoChefeNaData(chefe.id, dt)
      const proprios = await listMvesParteDiaria(chefe.id, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt), { tipos: ['M+C'] })
      const placas = await getPlacasMves(proprios.map((m) => m.id))
      const capacidades = await getCapacidadesCarga(proprios.map((m) => m.id))
      for (const m of terceiros)
        caminhoes.set(m.id, {
          id: m.id, prefixo: m.prefixo, placa: m.placa, marca: m.marca, modelo: m.modelo, proprio: false, capacidadeCarga: m.capacidadeCarga
        })
      for (const m of proprios)
        if (!caminhoes.has(m.id))
          caminhoes.set(m.id, {
            id: m.id, prefixo: m.prefixo, placa: placas.get(m.id) ?? null, marca: m.marca, modelo: m.modelo, proprio: true,
            capacidadeCarga: capacidades.get(m.id) ?? null
          })
      // a mesma ordem de `carreteiro_caminhoes`: os de terceiro e, depois, os próprios
      ids = [...terceiros.map((m) => m.id), ...proprios.map((m) => m.id)]
      doChefe.set(chefe.id, ids)
    }
    porObra[String(obra.id)] = { chefe, caminhoes: ids }
  }

  const mveIds = [...caminhoes.keys()]
  const [itens, geradas, transferencias] = [
    await itensDeServicoDosCaminhoes(con, mveIds, somarDias(dt, -1), somarDias(dt, DIAS_DA_JANELA_DE_CONTRATO)),
    await caminhoesComMedicaoGerada(con, mveIds, dt),
    await ultimasTransferencias(con, mveIds)
  ]

  return {
    versao: 1,
    projeto_id: projeto,
    dt,
    sem_acesso: perfil.semAcesso,
    permissoes,
    obras,
    locais_carga: locais,
    destinos_rodoviario: rodoviario,
    destinos_urbana: urbana,
    por_obra: porObra,
    caminhoes: mveIds.map((id) => ({
      ...caminhoes.get(id)!,
      medicaoGerada: geradas.has(id),
      transferencia: transferencias.get(id) ?? null,
      itens: itens.get(id) ?? []
    })),
    // só os equipamentos da obra (com um chefe de equipe do projeto); o envio aceita qualquer um ativo, como o SIGA
    equipamentos_carga: await listEquipamentosDeCarga(undefined, projeto)
  }
}
