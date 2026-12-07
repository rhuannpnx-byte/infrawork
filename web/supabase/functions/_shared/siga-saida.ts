// Gravação no SIGA: lê o próximo lote da fila de saída (siga_saida_lote), monta a linha de pnj_controle_producao
// (web/docs/siga/MAPEAMENTO.md) e grava. O encarregado, a prioridade e o material saem do cadastro do SIGA, como
// o SIGA web os grava (siga-producao-regras.ts). Em simulação monta e guarda o que gravaria, sem tocar no SIGA.
// Nada é apagado lá: excluir é marcar deletado = 'S'.
// Serviço com forma de medir (siga-obs-medida.ts): o número é o da medida escolhida no de-para, a chuva é a do
// lançamento, a observação começa pelo resumo do que o SIGA não tem e a posição única vai só como estaca inicial.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { consultar, executar, motivoDoErroSiga, type ConexaoSiga } from './siga.ts'
import { estacaDoLancamento, faixaDaEstaca, type EixoDoLocal } from './siga-estaca.ts'
import {
  comporObs,
  faltaParaMedida,
  quantidadeParaSiga,
  type MedidaDoSiga
} from './siga-obs-medida.ts'
import { perfilNoSiga, temProjeto, type PerfilSiga } from './siga-perfil.ts'
import {
  colunasQueMudam,
  encarregadoDaLinha,
  materialDaLinha,
  prioridadeDaLinha,
  type CodigoENome,
  type ServicoDoCatalogo
} from './siga-producao-regras.ts'
import { usuarioPorId } from './siga-usuario.ts'

interface ItemDaFila {
  id: number
  obra_id: string
  projeto_id: number
  operacao: 'gravar' | 'excluir'
  simulacao: boolean
  registro_id: string
  externo_id: number | null
  nasceu_no_siga: boolean
  usuario: { externo_id: number; nome: string; ativo: boolean } | null
  producao: {
    data: string
    quantidade: number
    fator_conversao: number | null
    obs: string | null
    estaca_inicial: string | null
    estaca_final: string | null
    /** o texto da estaca como está no SIGA (lançamento que veio de lá) */
    externo_estaca: string | null
    posicao_inicio_m: number | null
    posicao_fim_m: number | null
    /** a do lançamento daqui; a do que nasceu no SIGA é a de lá */
    chuva: boolean
    lado?: string | null
    lado_rotulo?: string | null
    faixa?: string | null
    comprimento_m?: number | null
    largura_m?: number | null
    espessura_m?: number | null
    equipamento?: { apelido: string | null; prefixo: string | null } | null
    frente?: string | null
    contrato?: string | null
  } | null
  servico: {
    externo_id: number
    fator: number | null
    /** o número que vai ao SIGA (de-para); sem ele, a quantidade */
    medida?: MedidaDoSiga | null
    /** a forma de medir do serviço daqui */
    modo_medicao?: string | null
  } | null
  equipe: { externo_id: number; nome: string } | null
  encarregado: { externo_id: number; nome: string } | null
  local: { externo_id: number; nome: string; eixo: EixoDoLocal | null } | null
  material: { nome: string; quantidade: number; unidade: string | null } | null
}

export interface ResumoEnvio {
  enviados: number
  simulados: number
  erros: number
  falhas: Array<{ id: number; erro: string }>
}

/** Recusa que não adianta tentar de novo sem alguém corrigir o cadastro. */
class Recusa extends Error {}

const corte = (v: unknown, n: number): string | null => {
  const s = v == null ? '' : String(v).trim()
  return s === '' ? null : s.slice(0, n)
}
const cod = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** O que o conector precisa do cadastro do SIGA, lido uma vez por rodada. */
function catalogo(con: ConexaoSiga) {
  const servicos = new Map<number, ServicoDoCatalogo | null>()
  const nomes = new Map<string, string | null>()
  const usuarios = new Map<number, { ativo: boolean; perfil: PerfilSiga | null }>()
  const encarregados = new Map<string, CodigoENome | null>()
  const prioridades = new Map<string, 'S' | 'N'>()
  const nome = async (chave: string, sql: string, id: number): Promise<string | null> => {
    const k = `${chave}:${id}`
    if (!nomes.has(k)) {
      const l = await consultar<{ nome: unknown }>(con, sql, [id])
      nomes.set(k, corte(l[0]?.nome, 255))
    }
    return nomes.get(k) ?? null
  }
  return {
    async servico(id: number): Promise<ServicoDoCatalogo | null> {
      if (!servicos.has(id)) {
        const l = await consultar<Record<string, unknown>>(
          con,
          `select s.servico_executado_unidade_id as unidade_id, u.unidade_nome as unidade,
                  s.servico_executado_material_id as material_id, m.material_nome as material,
                  m.material_unidade_id as material_unidade_id, mu.unidade_nome as material_unidade
             from cdt_servico_executado s
             left join cdt_unidade u on u.unidade_id = s.servico_executado_unidade_id
             left join cdt_material m on m.material_id = s.servico_executado_material_id
             left join cdt_unidade mu on mu.unidade_id = m.material_unidade_id
            where s.servico_executado_id = ? limit 1`,
          [id]
        )
        servicos.set(
          id,
          l[0]
            ? {
                unidade_id: cod(l[0].unidade_id),
                unidade: corte(l[0].unidade, 60),
                material_id: cod(l[0].material_id),
                material: corte(l[0].material, 255),
                material_unidade_id: cod(l[0].material_unidade_id),
                material_unidade: corte(l[0].material_unidade, 60)
              }
            : null
        )
      }
      return servicos.get(id) ?? null
    },
    equipe: (id: number) => nome('equipe', 'select equipe_nome as nome from cdt_equipe where equipe_id = ? limit 1', id),
    encarregado: (id: number) =>
      nome('encarregado', 'select encarregado_nome as nome from cdt_encarregado where encarregado_id = ? limit 1', id),
    // "techo" é o nome real da coluna no SIGA
    trecho: (id: number) =>
      nome('trecho', 'select projeto_tem_techo_trecho as nome from cdt_projeto_tem_trecho where projeto_tem_trecho_id = ? limit 1', id),
    /** O encarregado da equipe naquele projeto, como o SIGA web o lê ao gravar (a primeira linha, sem ordem). */
    async encarregadoDaEquipe(projeto: number, equipe: number): Promise<CodigoENome | null> {
      const k = `${projeto}:${equipe}`
      if (!encarregados.has(k)) {
        const l = await consultar<{ id: unknown; nome: unknown }>(
          con,
          `select ce.encarregado_id as id, ce.encarregado_nome as nome
             from cdt_projeto_tem_equipe cpte
             join cdt_encarregado ce on ce.encarregado_id = cpte.projeto_tem_equipe_encarregado_id
            where cpte.projeto_tem_equipe_projeto_id = ? and cpte.projeto_tem_equipe_equipe_id = ?
            limit 1`,
          [projeto, equipe]
        )
        const id = cod(l[0]?.id)
        encarregados.set(k, id != null ? { id, nome: corte(l[0].nome, 50) } : null)
      }
      return encarregados.get(k) ?? null
    },
    /** A prioridade do serviço no projeto (cdt_projeto_tem_servico_executado); 'N' se o serviço não está ligado. */
    async prioridade(projeto: number, servico: number): Promise<'S' | 'N'> {
      const k = `${projeto}:${servico}`
      if (!prioridades.has(k)) {
        const l = await consultar<{ prioridade: unknown }>(
          con,
          `select projeto_tem_servico_executado_prioridade as prioridade
             from cdt_projeto_tem_servico_executado
            where projeto_tem_servico_executado_projeto_id = ?
              and projeto_tem_servico_executado_servico_executado_id = ?
            limit 1`,
          [projeto, servico]
        )
        prioridades.set(k, prioridadeDaLinha(l[0]?.prioridade))
      }
      return prioridades.get(k)!
    },
    /** Confere de novo, no SIGA, se quem lançou continua ativo e qual é o perfil dele. */
    async usuario(id: number): Promise<{ ativo: boolean; perfil: PerfilSiga | null }> {
      if (!usuarios.has(id)) {
        const u = await usuarioPorId(con, id)
        usuarios.set(id, u ? { ativo: true, perfil: await perfilNoSiga(con, id) } : { ativo: false, perfil: null })
      }
      return usuarios.get(id)!
    }
  }
}

type Catalogo = ReturnType<typeof catalogo>

interface LinhaMontada {
  linha: Record<string, unknown>
  /** a posição lançada aqui não é a que o texto do SIGA já diz (só interessa no lançamento que nasceu lá) */
  estacaMudou: boolean
  /** o encarregado da linha é o da equipe no projeto, lido do cadastro do SIGA */
  encarregadoDaEquipe: boolean
  /** o lançamento tem material aplicado */
  temMaterial: boolean
}

/** A linha de pnj_controle_producao (sem o prefixo das colunas) para um lançamento do InfraWork. */
async function montarLinha(item: ItemDaFila, cat: Catalogo): Promise<LinhaMontada> {
  const p = item.producao
  if (!p) throw new Recusa('O lançamento não existe mais no InfraWork.')
  if (!item.servico) throw new Recusa('O serviço do lançamento não está ligado a um serviço do SIGA.')
  const servico = await cat.servico(item.servico.externo_id)
  if (!servico || servico.unidade_id == null || !servico.unidade)
    throw new Recusa(`O serviço ${item.servico.externo_id} não foi encontrado no SIGA ou está sem unidade.`)

  // o número: a quantidade daqui ÷ o fator do de-para ou, em serviço com forma de medir, a medida escolhida
  const medida = item.servico.medida ?? 'quantidade'
  const comMedida = !!item.servico.modo_medicao && item.servico.modo_medicao !== 'quantidade'
  const quantidade = quantidadeParaSiga(medida, p, item.servico.fator)
  if (quantidade == null)
    throw new Recusa(
      `Falta ${faltaParaMedida(medida, p)} no lançamento para calcular ${
        medida === 'comprimento' ? 'o comprimento' : medida === 'area' ? 'a área' : 'o volume'
      } que vai ao SIGA (medida escolhida no vínculo do serviço).`
    )

  // a estaca vai como o SIGA a escreve; sem posição no eixo, vai o texto digitado
  let inicial = corte(p.estaca_inicial, 255)
  let final = corte(p.estaca_final, 255)
  let estaca = inicial && final ? `${inicial} - ${final}` : (inicial ?? final)
  const eixo = item.local?.eixo
  let estacaMudou = false
  const pelaPosicao = eixo ? estacaDoLancamento(p.posicao_inicio_m, p.posicao_fim_m, eixo, comMedida) : null
  if (eixo && pelaPosicao) {
    const doTexto = faixaDaEstaca({ estaca: p.externo_estaca, inicial, final }, eixo)
    estacaMudou =
      !doTexto ||
      Math.abs(doTexto.inicio_m - Number(p.posicao_inicio_m)) >= 1 ||
      Math.abs(doTexto.fim_m - Number(p.posicao_fim_m)) >= 1
    ;({ estaca, inicial, final } = pelaPosicao)
  }

  // o encarregado é o da equipe naquele projeto; o do lançamento só vai quando o SIGA não tem esse vínculo
  const daEquipe = item.equipe ? await cat.encarregadoDaEquipe(Number(item.projeto_id), item.equipe.externo_id) : null
  const encarregado = encarregadoDaLinha(
    daEquipe,
    !daEquipe && item.encarregado
      ? {
          id: item.encarregado.externo_id,
          nome: (await cat.encarregado(item.encarregado.externo_id)) ?? item.encarregado.nome
        }
      : null
  )
  const linha = {
    projeto_id: item.projeto_id,
    servico_executado_id: item.servico.externo_id,
    dt: p.data,
    equipe_id: item.equipe?.externo_id ?? null,
    equipe_nome: item.equipe ? corte((await cat.equipe(item.equipe.externo_id)) ?? item.equipe.nome, 30) : null,
    encarregado_id: encarregado.id,
    encarregado_nome: corte(encarregado.nome, 50),
    servico_executado_qtd: quantidade,
    servico_executado_prioridade: await cat.prioridade(Number(item.projeto_id), item.servico.externo_id),
    servico_executado_unidade_id: servico.unidade_id,
    servico_executado_unidade_nome: servico.unidade,
    ...materialDaLinha(servico, item.material ? Number(item.material.quantidade) : null),
    trecho_id: item.local?.externo_id ?? null,
    trecho_nome: item.local ? corte((await cat.trecho(item.local.externo_id)) ?? item.local.nome, 255) : null,
    estaca: corte(estaca, 255),
    estaca_inicial: inicial,
    estaca_final: final,
    chuva: p.chuva ? 'S' : 'N',
    // o lançamento que nasceu aqui leva, no começo, o resumo do que o SIGA não tem (lado, largura, equipamento…)
    obs: comporObs(p, !item.nasceu_no_siga)
  }
  return { linha, estacaMudou, encarregadoDaEquipe: encarregado.daEquipe, temMaterial: item.material != null }
}

const COL = (c: string): string => `controle_producao_${c}`

async function gravarLinha(
  con: ConexaoSiga,
  item: ItemDaFila,
  montada: LinhaMontada,
  quem: string
): Promise<{ id: number; mudou?: Record<string, [unknown, unknown]> }> {
  const { linha } = montada
  const colunas = Object.keys(linha)
  if (item.nasceu_no_siga) {
    // O lançamento nasceu no SIGA: muda pelo número dele e só no que foi alterado aqui (colunasQueMudam). O que o
    // usuário não mexeu (texto da estaca, material, quem cadastrou) fica como está lá.
    if (!item.externo_id) throw new Recusa('Lançamento do SIGA sem o número dele.')
    const lidas = await consultar<Record<string, unknown>>(
      con,
      `select * from pnj_controle_producao
        where ${COL('id')} = ? and ${COL('projeto_id')} = ? and ${COL('deletado')} = 'N' limit 1`,
      [item.externo_id, item.projeto_id]
    )
    const atual = lidas[0]
    if (!atual) throw new Recusa('O lançamento não existe mais no SIGA (foi excluído lá).')
    const mudar = colunasQueMudam((c) => atual[COL(c)], linha, montada)
    const mudou: Record<string, [unknown, unknown]> = {}
    for (const c of mudar) mudou[c] = [atual[COL(c)] ?? null, linha[c] ?? null]
    if (mudar.length > 0)
      await executar(
        con,
        `update pnj_controle_producao
            set ${mudar.map((c) => `${COL(c)} = ?`).join(', ')},
                ${COL('alterador_nome')} = ?, ${COL('alterador_dh')} = now()
          where ${COL('id')} = ? and ${COL('projeto_id')} = ? and ${COL('deletado')} = 'N'`,
        [...mudar.map((c) => linha[c]), quem, item.externo_id, item.projeto_id]
      )
    return { id: item.externo_id, mudou }
  }
  // o lançamento nasceu aqui: a chave é o nosso id no app_uuid, então repetir o envio não duplica
  const naAlteracao = colunas.filter((c) => c !== 'projeto_id')
  await executar(
    con,
    `insert into pnj_controle_producao
       (${COL('app_uuid')}, ${colunas.map(COL).join(', ')}, ${COL('cadastrador_nome')}, ${COL('cadastrador_dh')})
     values (?, ${colunas.map(() => '?').join(', ')}, ?, now())
     on duplicate key update
       ${naAlteracao.map((c) => `${COL(c)} = values(${COL(c)})`).join(', ')},
       ${COL('alterador_nome')} = values(${COL('cadastrador_nome')}), ${COL('alterador_dh')} = now()`,
    [item.registro_id, ...colunas.map((c) => linha[c]), quem]
  )
  const gravada = await consultar<{ id: unknown; projeto: unknown }>(
    con,
    `select ${COL('id')} as id, ${COL('projeto_id')} as projeto from pnj_controle_producao
      where ${COL('app_uuid')} = ? limit 1`,
    [item.registro_id]
  )
  if (!gravada[0]) throw new Error('O SIGA aceitou a gravação, mas o lançamento não foi encontrado em seguida.')
  return { id: Number(gravada[0].id) }
}

async function excluirLinha(con: ConexaoSiga, item: ItemDaFila, quem: string): Promise<void> {
  await executar(
    con,
    `update pnj_controle_producao
        set ${COL('deletado')} = 'S', ${COL('excluidor_nome')} = ?, ${COL('excluidor_dh')} = now(),
            ${COL('alterador_nome')} = ?, ${COL('alterador_dh')} = now()
      where ${COL('projeto_id')} = ? and ${COL('deletado')} = 'N'
        and (${COL('app_uuid')} = ? or ${COL('id')} = ?)`,
    [quem, quem, item.projeto_id, item.registro_id, item.externo_id ?? 0]
  )
}

/**
 * Envia o que está na fila (de uma integração ou de uma obra). Uma linha com problema não para as outras: fica
 * com o motivo e é tentada de novo na próxima rodada.
 */
export async function enviarFila(
  admin: SupabaseClient,
  con: ConexaoSiga,
  filtro: { integracao_id?: string; obra_id?: string }
): Promise<ResumoEnvio> {
  const resumo: ResumoEnvio = { enviados: 0, simulados: 0, erros: 0, falhas: [] }
  const cat = catalogo(con)
  // um lote por rodada: o que falhar não é tentado de novo na mesma chamada (gastaria as tentativas de uma vez)
  {
    const { data, error } = await admin.rpc('siga_saida_lote', {
      _integracao_id: filtro.integracao_id ?? null,
      _obra_id: filtro.obra_id ?? null,
      _limite: 200
    })
    if (error) throw new Error(error.message)
    const lote = (data ?? []) as ItemDaFila[]
    for (const item of lote) {
      const concluir = async (
        estado: 'enviado' | 'simulado' | 'erro',
        extra: { externo_id?: number | null; enviado?: unknown; erro?: string } = {}
      ): Promise<void> => {
        const { error: e } = await admin.rpc('siga_saida_concluir', {
          _id: item.id,
          _estado: estado,
          _externo_id: extra.externo_id ?? null,
          _enviado: extra.enviado ?? null,
          _erro: extra.erro ?? null
        })
        if (e) throw new Error(e.message)
      }
      try {
        if (!item.usuario) throw new Recusa('Quem lançou não está ligado a um usuário do SIGA.')
        // Quem pode: o usuário ativo, com perfil para lançar e com o projeto da obra (o dele, ou o do chefe dele).
        // A permissão do método da tela de produção do SIGA web não é exigida: o app de campo é o canal de
        // lançamento de produção combinado com a empresa, e quase nenhum chefe de equipe tem a permissão daquela tela.
        const noSiga = await cat.usuario(item.usuario.externo_id)
        if (!noSiga.ativo || !noSiga.perfil) throw new Recusa(`O usuário ${item.usuario.nome} está inativo no SIGA.`)
        if (noSiga.perfil.semAcesso)
          throw new Recusa(`O usuário ${item.usuario.nome} não pode lançar no SIGA. ${noSiga.perfil.semAcesso}`)
        if (!temProjeto(noSiga.perfil, Number(item.projeto_id)))
          throw new Recusa(`O usuário ${item.usuario.nome} não tem o projeto desta obra no SIGA.`)
        const quem = corte(item.usuario.nome, 100)!

        if (item.operacao === 'excluir') {
          const chave = { app_uuid: item.registro_id, id: item.externo_id, projeto_id: item.projeto_id }
          if (item.simulacao) {
            await concluir('simulado', { enviado: { excluir: chave, excluidor_nome: quem } })
            resumo.simulados++
          } else {
            await excluirLinha(con, item, quem)
            await concluir('enviado', { enviado: { excluir: chave, excluidor_nome: quem } })
            resumo.enviados++
          }
        } else {
          const montada = await montarLinha(item, cat)
          const { linha } = montada
          const cabecalho = item.nasceu_no_siga
            ? { id: item.externo_id, alterador_nome: quem }
            : { app_uuid: item.registro_id, cadastrador_nome: quem }
          if (item.simulacao) {
            await concluir('simulado', { enviado: { ...cabecalho, ...linha } })
            resumo.simulados++
          } else {
            const gravado = await gravarLinha(con, item, montada, quem)
            // do lançamento que nasceu no SIGA fica registrado só o que mudou: [antes, depois]
            await concluir('enviado', {
              externo_id: gravado.id,
              enviado: gravado.mudou ? { ...cabecalho, mudou: gravado.mudou } : { ...cabecalho, ...linha }
            })
            resumo.enviados++
          }
        }
      } catch (e) {
        const erro =
          e instanceof Recusa
            ? e.message
            : (e as { code?: string })?.code
              ? motivoDoErroSiga(e)
              : e instanceof Error
                ? e.message
                : String(e)
        resumo.erros++
        if (resumo.falhas.length < 20) resumo.falhas.push({ id: item.id, erro })
        await concluir('erro', { erro }).catch(() => undefined)
        // conexão perdida: as próximas falhariam pelo mesmo motivo e gastariam as tentativas
        if (!(e instanceof Recusa) && (e as { fatal?: boolean })?.fatal) return resumo
      }
    }
  }
  return resumo
}
