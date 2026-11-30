// Catálogos do Carreteiro lidos do SIGA: as obras do projeto ligado, os locais de carga, os destinos e os serviços
// do caminhão por contrato. São as mesmas leituras do Monito (routes/catalogs), em SQL direto: aqui não há Prisma.

import { consultar, type ConexaoSiga } from './siga.ts'
import type { PerfilSiga } from './siga-perfil.ts'
import { getCapacidadeCargaMve, listServicosContratoMve } from './monito/siga-db.ts'

type Linha = Record<string, unknown>
const txt = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim()
  return s === '' ? null : s
}
const idOuNulo = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

export interface ObraSiga {
  id: number
  codigo: string | null
  nome: string
  /** R = rodoviária, U = urbana; null = tipo de obra que o Carreteiro não atende. */
  tipo: 'R' | 'U' | null
  tipoNome: string | null
}

/**
 * As obras que o SIGA oferece ao usuário, dentro do projeto ligado à obra do InfraWork: as ativas dos projetos do
 * chefe dele (ou dele mesmo, se for o chefe) em sys_usuario_tem_projeto; o administrador vê todas. O chefe
 * administrativo da obra (cdt_obra.obra_chefe_administrativo_id) é outro cargo e não entra na conta.
 */
export async function obrasDoProjeto(con: ConexaoSiga, projeto: number, perfil: PerfilSiga): Promise<ObraSiga[]> {
  if (perfil.semAcesso != null) return []
  const doChefe = perfil.papel !== 'admin'
  const linhas = await consultar<Linha>(
    con,
    `select o.obra_id as id, o.obra_codigo as codigo, o.obra_nome as nome,
            o.obra_obra_tp_projeto_id as tipo_id, t.obra_tp_projeto_nome as tipo_nome
       from cdt_obra o
       left join cdt_obra_tp_projeto t on t.obra_tp_projeto_id = o.obra_obra_tp_projeto_id
      where o.obra_projeto_id = ? and o.obra_inativo = 'N' and o.obra_deletado = 'N' and o.obra_status = 'A'
        ${
          doChefe
            ? `and o.obra_projeto_id in (select utp.usuario_tem_projeto_projeto_id from sys_usuario_tem_projeto utp
                                          where utp.usuario_tem_projeto_usuario_id = ?)`
            : ''
        }
      order by o.obra_nome`,
    doChefe ? [projeto, perfil.chefeEfetivo] : [projeto]
  )
  return linhas.map((l) => ({
    id: Number(l.id),
    codigo: txt(l.codigo),
    nome: txt(l.nome) ?? `Obra ${l.id}`,
    // 1 = pavimentação urbana, 2 = pavimentação rodoviária (cdt_obra_tp_projeto)
    tipo: Number(l.tipo_id) === 1 ? 'U' : Number(l.tipo_id) === 2 ? 'R' : null,
    tipoNome: txt(l.tipo_nome)
  }))
}

async function prefixosDosMves(con: ConexaoSiga, ids: Array<number | null>): Promise<Map<number, string>> {
  const unicos = [...new Set(ids.filter((v): v is number => v != null))]
  const out = new Map<number, string>()
  if (unicos.length === 0) return out
  const linhas = await consultar<Linha>(con, 'select mve_id as id, mve_prefixo as prefixo from cdt_mve where mve_id in (?)', [unicos])
  for (const l of linhas) out.set(Number(l.id), txt(l.prefixo) ?? '')
  return out
}

async function nomesDosFornecedores(con: ConexaoSiga, ids: Array<number | null>): Promise<Map<number, string>> {
  const unicos = [...new Set(ids.filter((v): v is number => v != null))]
  const out = new Map<number, string>()
  if (unicos.length === 0) return out
  const linhas = await consultar<Linha>(
    con,
    `select f.fornecedor_id as id, p.pessoa_nome_fantasia as fantasia, p.pessoa_nome as nome
       from cdt_fornecedor f join sys_pessoa p on p.pessoa_id = f.fornecedor_pessoa_id
      where f.fornecedor_id in (?)`,
    [unicos]
  )
  for (const l of linhas) {
    const nome = txt(l.fantasia) ?? txt(l.nome)
    if (nome) out.set(Number(l.id), nome)
  }
  return out
}

// As siglas são as constantes do SIGA web (cdtLocalCargaService, cdtLocalDescargaPavimentoRodoviarioService e
// cdtLocalDescargaPavimentoUrbanaService). A mesma sigla muda de sentido entre a origem e o destino: `A` é areial
// no local de carga e avenida no destino urbano. `T` e `BF` existem como origem no código de lá, fora da lista da
// tela.
const ORIGEM: Record<string, string> = {
  A: 'Areial', AV: 'Avenida', BF: 'Bota-fora', C: 'Cascalheira', CE: 'Caixa de empréstimo', D: 'Depósito',
  J: 'Jazida', O: 'Obra', P: 'Pista', PE: 'Pedreira', R: 'Rua', SE: 'Subempreiteiro', T: 'Terceiro', U: 'Usina'
}
/** Depósito do destino: rodoviário (P, U, D, BF, SE, CE, O) e urbano (BF, R, SE, A, D, O, U). */
const DEPOSITO: Record<string, string> = {
  A: 'Avenida', BF: 'Bota-fora', CE: 'Caixa de empréstimo', D: 'Depósito', O: 'Obra', P: 'Pista', R: 'Rua',
  SE: 'Subempreiteiro', U: 'Usina'
}

export interface LocalCargaSiga {
  id: number
  origem: string | null
  nome: string
}

/** Locais de carga do projeto. O nome sai da usina (prefixo), do fornecedor ou do complemento, nessa ordem. */
export async function locaisDeCarga(con: ConexaoSiga, projeto: number): Promise<LocalCargaSiga[]> {
  const linhas = await consultar<Linha>(
    con,
    `select local_carga_id as id, local_carga_origem as origem, local_carga_complemento as complemento,
            local_carga_mve_id as mve_id, local_carga_fornecedor_id as fornecedor_id
       from cdt_local_carga
      where local_carga_projeto_id = ? and local_carga_inativo = 'N' and local_carga_deletado = 'N'
      order by local_carga_id`,
    [projeto]
  )
  const prefixos = await prefixosDosMves(con, linhas.map((l) => idOuNulo(l.mve_id)))
  const fornecedores = await nomesDosFornecedores(con, linhas.map((l) => idOuNulo(l.fornecedor_id)))
  return linhas.map((l) => {
    const sigla = txt(l.origem) ?? ''
    const longo = ORIGEM[sigla] ?? sigla
    const complemento = txt(l.complemento)
    const prefixo = sigla === 'U' ? prefixos.get(Number(l.mve_id)) : undefined
    const fornecedor = fornecedores.get(Number(l.fornecedor_id))
    const nome = prefixo
      ? `${longo} — ${prefixo}`
      : fornecedor
        ? `${longo} — ${fornecedor}`
        : complemento
          ? longo
            ? `${longo} — ${complemento}`
            : complemento
          : `${longo || '?'} sem identificação`
    return { id: Number(l.id), origem: sigla || null, nome }
  })
}

export interface DestinoSiga {
  id: number
  nome: string
  deposito: string | null
  bairro?: string | null
  rua?: string | null
}

/** Destinos (locais de descarga) do projeto, rodoviários ou urbanos. */
export async function destinosDoProjeto(
  con: ConexaoSiga,
  projeto: number,
  modal: 'rodoviario' | 'urbana'
): Promise<DestinoSiga[]> {
  const p = `local_descarga_pavimento_${modal}`
  const linhas = await consultar<Linha>(
    con,
    `select ${p}_id as id, ${p}_complemento as complemento, ${p}_deposito as deposito,
            ${p}_mve_id as mve_id, ${p}_fornecedor_id as fornecedor_id
            ${modal === 'urbana' ? `, ${p}_bairro as bairro, ${p}_rua as rua` : ''}
       from cdt_${p}
      where ${p}_projeto_id = ? and ${p}_inativo = 'N' and ${p}_deletado = 'N'
      order by ${p}_complemento`,
    [projeto]
  )
  const prefixos = await prefixosDosMves(con, linhas.map((l) => idOuNulo(l.mve_id)))
  const fornecedores = await nomesDosFornecedores(con, linhas.map((l) => idOuNulo(l.fornecedor_id)))
  return linhas.map((l) => {
    const deposito = txt(l.deposito)
    const longo = deposito ? (DEPOSITO[deposito] ?? deposito) : ''
    const rua = txt(l.rua)
    const bairro = txt(l.bairro)
    const fornecedor = fornecedores.get(Number(l.fornecedor_id))
    const prefixo = prefixos.get(Number(l.mve_id))
    const nome =
      txt(l.complemento) ??
      (rua && bairro ? `${rua} — ${bairro}` : (rua ?? bairro)) ??
      (fornecedor ? `${longo} — ${fornecedor}` : prefixo ? `${longo} — ${prefixo}` : longo || '?')
    return modal === 'urbana'
      ? { id: Number(l.id), nome, deposito, bairro, rua }
      : { id: Number(l.id), nome, deposito }
  })
}

export interface ServicoDoCaminhao {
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
  /** Mais de um item de contrato vigente para o mesmo serviço: o SIGA usa o de maior número e avisa. */
  contratoItensVigentes: number
  /**
   * O serviço trava o volume na capacidade do caminhão (`servico_executado_bloqueio_cubagem = 'S'`): o app mostra
   * o volume preenchido e sem edição, e o servidor grava a capacidade seja o que for que vier.
   */
  bloqueioCubagem: boolean
  /**
   * Capacidade de carga do caminhão consultado (`cdt_mve.mve_capacidade_carga`), repetida em cada serviço para o
   * retrato do serviço guardado na viagem bastar sem sinal. Nula ou zero em serviço travado: a viagem é recusada.
   */
  capacidadeCarga: number | null
}

/** Serviços que o caminhão pode lançar na data: os dos itens de contrato de carreteiro vigentes. */
export async function servicosDoCaminhao(con: ConexaoSiga, mveId: number, dt: string): Promise<ServicoDoCaminhao[]> {
  const itens = await listServicosContratoMve(mveId, dt)
  const porServico = new Map<number, { item: (typeof itens)[number]; qtd: number }>()
  for (const i of itens) {
    const atual = porServico.get(i.servicoExecutadoId)
    if (atual) atual.qtd += 1
    else porServico.set(i.servicoExecutadoId, { item: i, qtd: 1 }) // a lista vem do maior item para o menor
  }
  if (porServico.size === 0) return []
  const capacidadeCarga = await getCapacidadeCargaMve(mveId)
  const extras = await consultar<Linha>(
    con,
    `select s.servico_executado_id as id, u.unidade_nome as unidade, m.material_nome as material
       from cdt_servico_executado s
       left join cdt_unidade u on u.unidade_id = s.servico_executado_unidade_id
       left join cdt_material m on m.material_id = s.servico_executado_material_id
      where s.servico_executado_id in (?)`,
    [[...porServico.keys()]]
  )
  const extra = new Map(extras.map((e) => [Number(e.id), e]))
  return [...porServico.values()]
    .map(({ item, qtd }) => ({
      id: item.servicoExecutadoId,
      nome: item.nome,
      inativo: item.inativo,
      unidade: txt(extra.get(item.servicoExecutadoId)?.unidade),
      material: txt(extra.get(item.servicoExecutadoId)?.material),
      contratoItemId: item.contratoItemId,
      contratoGarantia: item.garantia,
      contratoPreco: item.precoProdutivo,
      contratoDtInicio: item.dtInicio,
      contratoDtFinal: item.dtFinal,
      contratoItensVigentes: qtd,
      bloqueioCubagem: item.bloqueioCubagem,
      capacidadeCarga
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome))
}
