import { bloqueadoPorTransferencia, dataBR } from './carreteiroRegras'
import type {
  CaminhaoSiga,
  CatalogoCarreteiro,
  ChefeSiga,
  DestinoSiga,
  LocalCargaSiga,
  ModoCarreteiro,
  ObraSiga,
  ServicoCarreteiro,
} from './tipos'

/**
 * O pacote do Carreteiro (`carreteiro_pacote`) como o aparelho o guarda. Lógica pura, sem banco e sem rede (só
 * importa o que está nesta pasta: o roteiro de teste do conector a usa para comparar com as leituras do servidor).
 *
 * O pacote traz, de uma vez, o que as telas liam em três consultas (catálogo, caminhões da obra e serviços do
 * caminhão): as obras do SIGA, o chefe e os caminhões de cada obra, os itens de contrato de cada caminhão COM A
 * VIGÊNCIA, os locais de carga, os destinos e os equipamentos de carga. A lista de serviços de um caminhão numa data
 * é montada aqui (`servicosDoCaminhaoNaData`), pela mesma regra do servidor: por isso a lista guardada continua
 * valendo amanhã e na virada do mês.
 *
 * No banco local fica em três partes: a base, os caminhões e os equipamentos de carga (lidos só quando o seletor abre).
 */

export const VERSAO_DO_PACOTE_CARRETEIRO = 1

/** Item de contrato de carreteiro do caminhão, com a vigência. */
export interface ItemDeServico {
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

export interface CaminhaoDoPacote extends CaminhaoSiga {
  capacidadeCarga: number | null
  /** alguma ficha do caminhão no mês do pacote já tem a medição gerada (só o de terceiro) */
  medicaoGerada: boolean
  /** a última transferência cadastrada do caminhão */
  transferencia: { id: number; dt: string; destinoId: number } | null
  itens: ItemDeServico[]
}

export interface ObraDoPacote {
  /** o chefe do projeto da obra na data do pacote; null = a obra não tinha chefe na data */
  chefe: ChefeSiga | null
  /** o servidor não deixa o usuário lançar nesta obra */
  recusa: string | null
  caminhoes: number[]
}

export interface PermissoesDoCarreteiro {
  admin: boolean
  chefeSessao: number | null
  terceiro: boolean
  proprio: boolean
  inibeRetroativo: boolean
  diasRetroativo: number | null
}

/** A parte `base` do pacote: o catálogo, quem lança e o chefe e os caminhões de cada obra. */
export interface BaseDoPacoteCarreteiro extends CatalogoCarreteiro {
  versao: number
  /** a data a que o pacote se refere */
  dt: string
  /** o que impede o usuário de lançar qualquer coisa (apoio sem chefe, perfil sem acesso) */
  semAcesso: string | null
  permissoes: PermissoesDoCarreteiro
  porObra: Record<string, ObraDoPacote>
}

/** O que o SIGA web oferece em "PF Equip Carga": o cadastro de equipamentos ativo. */
export interface EquipamentoDeCarga {
  id: number
  prefixo: string
  /** marca e modelo */
  descricao: string | null
}

export interface PacoteCarreteiroLido {
  base: BaseDoPacoteCarreteiro
  caminhoes: CaminhaoDoPacote[]
  equipamentos: EquipamentoDeCarga[]
}

// ---------------------------------------------------------------------------
//  Leitura da resposta do servidor
// ---------------------------------------------------------------------------

type Bruto = Record<string, unknown>
const objeto = (v: unknown): Bruto =>
  v != null && typeof v === 'object' && !Array.isArray(v) ? (v as Bruto) : {}
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
function numero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}
const presentes = <T>(l: (T | null)[]): T[] => l.filter((x): x is T => x != null)
const modoDe = (v: unknown): ModoCarreteiro =>
  v === 'simulacao' || v === 'ligada' ? v : 'desligada'

function lerItem(v: unknown): ItemDeServico | null {
  const i = objeto(v)
  const id = numero(i.id)
  const contratoItemId = numero(i.contratoItemId)
  const inicio = texto(i.contratoDtInicio)
  const fim = texto(i.contratoDtFinal)
  if (id == null || contratoItemId == null || !inicio || !fim) return null
  return {
    id,
    nome: texto(i.nome) ?? `Serviço ${id}`,
    inativo: i.inativo === true,
    unidade: texto(i.unidade),
    material: texto(i.material),
    contratoItemId,
    contratoGarantia: numero(i.contratoGarantia),
    contratoPreco: numero(i.contratoPreco),
    contratoDtInicio: inicio,
    contratoDtFinal: fim,
    bloqueioCubagem: i.bloqueioCubagem === true,
  }
}

function lerCaminhao(v: unknown): CaminhaoDoPacote | null {
  const c = objeto(v)
  const id = numero(c.id)
  if (id == null) return null
  const t = objeto(c.transferencia)
  const tId = numero(t.id)
  const tDt = texto(t.dt)
  const tDestino = numero(t.destinoId)
  return {
    id,
    prefixo: texto(c.prefixo),
    placa: texto(c.placa)?.toUpperCase().trim() ?? null,
    marca: texto(c.marca),
    modelo: texto(c.modelo),
    proprio: c.proprio === true,
    capacidadeCarga: numero(c.capacidadeCarga),
    medicaoGerada: c.medicaoGerada === true,
    transferencia:
      tId != null && tDt != null && tDestino != null
        ? { id: tId, dt: tDt, destinoId: tDestino }
        : null,
    itens: presentes(lista(c.itens).map(lerItem)),
  }
}

function lerObraDoPacote(v: unknown): ObraDoPacote {
  const o = objeto(v)
  const chefe = objeto(o.chefe)
  const chefeId = numero(chefe.id)
  return {
    chefe: chefeId != null ? { id: chefeId, nome: texto(chefe.nome) ?? `Chefe ${chefeId}` } : null,
    recusa: texto(objeto(o.recusa).message),
    caminhoes: presentes(lista(o.caminhoes).map(numero)),
  }
}

function lerEquipamento(v: unknown): EquipamentoDeCarga | null {
  const e = objeto(v)
  const id = numero(e.id)
  if (id == null) return null
  return { id, prefixo: texto(e.prefixo) ?? `Equipamento ${id}`, descricao: texto(e.descricao) }
}

/** Resposta de `carreteiro_pacote` → o pacote do aparelho. Lista que não veio entra vazia; item sem o mínimo sai. */
export function lerPacoteCarreteiro(corpo: unknown): PacoteCarreteiroLido {
  const r = objeto(corpo)
  const p = objeto(r.permissoes)
  const porObra: Record<string, ObraDoPacote> = {}
  for (const [id, o] of Object.entries(objeto(r.por_obra))) porObra[id] = lerObraDoPacote(o)
  const dt = texto(r.dt) ?? texto(r.hoje) ?? ''
  return {
    base: {
      versao: numero(r.versao) ?? 1,
      projeto_id: numero(r.projeto_id) ?? 0,
      modo: modoDe(r.modo),
      hoje: texto(r.hoje) ?? dt,
      dt,
      semAcesso: texto(r.sem_acesso),
      permissoes: {
        admin: p.admin === true,
        chefeSessao: numero(p.chefeSessao),
        terceiro: p.terceiro === true,
        proprio: p.proprio === true,
        inibeRetroativo: p.inibeRetroativo === true,
        diasRetroativo: numero(p.diasRetroativo),
      },
      obras: lista(r.obras) as ObraSiga[],
      locais_carga: lista(r.locais_carga) as LocalCargaSiga[],
      destinos_rodoviario: lista(r.destinos_rodoviario) as DestinoSiga[],
      destinos_urbana: lista(r.destinos_urbana) as DestinoSiga[],
      porObra,
    },
    caminhoes: presentes(lista(r.caminhoes).map(lerCaminhao)),
    equipamentos: presentes(lista(r.equipamentos_carga).map(lerEquipamento)),
  }
}

// ---------------------------------------------------------------------------
//  Partes guardadas
// ---------------------------------------------------------------------------

export const PARTE_BASE = 'base'
export const PARTE_CAMINHOES = 'caminhoes'
export const PARTE_EQUIPAMENTOS = 'equip_carga'

export function partesDoPacoteCarreteiro(
  p: PacoteCarreteiroLido,
): Array<{ parte: string; valor: unknown }> {
  return [
    { parte: PARTE_BASE, valor: p.base },
    { parte: PARTE_CAMINHOES, valor: p.caminhoes },
    { parte: PARTE_EQUIPAMENTOS, valor: p.equipamentos },
  ]
}

/** Contagens do pacote, para a tela que mostra o que está guardado. */
export function itensDoPacoteCarreteiro(p: PacoteCarreteiroLido): Record<string, number> {
  return {
    obras: p.base.obras.filter((o) => o.tipo != null).length,
    caminhoes: p.caminhoes.length,
    equipamentosDeCarga: p.equipamentos.length,
  }
}

// ---------------------------------------------------------------------------
//  Leituras sobre o pacote
// ---------------------------------------------------------------------------

const vigenteEm = (i: ItemDeServico, dt: string): boolean =>
  i.contratoDtInicio.slice(0, 10) <= dt && dt <= i.contratoDtFinal.slice(0, 10)

/**
 * Serviços que o caminhão pode lançar na data: os dos itens de contrato de carreteiro vigentes nela, um por serviço
 * (o item de maior número, como o SIGA usa), com a contagem dos itens vigentes do mesmo serviço e a capacidade do
 * caminhão. É a regra de `servicosDoCaminhao`, no servidor.
 */
export function servicosDoCaminhaoNaData(c: CaminhaoDoPacote, dt: string): ServicoCarreteiro[] {
  const porServico = new Map<number, { item: ItemDeServico; qtd: number }>()
  for (const i of c.itens) {
    if (!vigenteEm(i, dt)) continue
    const atual = porServico.get(i.id)
    if (!atual) porServico.set(i.id, { item: i, qtd: 1 })
    else {
      atual.qtd += 1
      if (i.contratoItemId > atual.item.contratoItemId) atual.item = i
    }
  }
  return [...porServico.values()]
    .map(({ item, qtd }) => ({
      id: item.id,
      nome: item.nome,
      inativo: item.inativo,
      unidade: item.unidade,
      material: item.material,
      contratoItemId: item.contratoItemId,
      contratoGarantia: item.contratoGarantia,
      contratoPreco: item.contratoPreco,
      contratoDtInicio: item.contratoDtInicio,
      contratoDtFinal: item.contratoDtFinal,
      contratoItensVigentes: qtd,
      bloqueioCubagem: item.bloqueioCubagem,
      capacidadeCarga: c.capacidadeCarga,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Só os ativos com contrato vigente na data, em ordem de nome: o que o seletor de serviço oferece. */
export function servicosNaData(items: ServicoCarreteiro[], dt: string): ServicoCarreteiro[] {
  return items
    .filter((s) => !s.inativo)
    .filter(
      (s) =>
        (s.contratoDtInicio == null || s.contratoDtInicio.slice(0, 10) <= dt) &&
        (s.contratoDtFinal == null || s.contratoDtFinal.slice(0, 10) >= dt),
    )
    .sort((a, b) => a.nome.localeCompare(b.nome))
}

export interface CaminhoesDaObra {
  /** a obra faz parte do pacote guardado */
  naLista: boolean
  chefe: ChefeSiga | null
  caminhoes: CaminhaoDoPacote[]
  /** a obra não tinha chefe na data do pacote: a frase do SIGA, com a data da ficha */
  semChefe: string | null
  recusa: string | null
}

/** Chefe e caminhões de uma obra do SIGA, do pacote. A frase de obra sem chefe é a do servidor. */
export function caminhoesDaObra(
  base: BaseDoPacoteCarreteiro,
  caminhoes: CaminhaoDoPacote[],
  obraSigaId: number,
  dt: string,
): CaminhoesDaObra {
  const vazio: CaminhoesDaObra = {
    naLista: false,
    chefe: null,
    caminhoes: [],
    semChefe: null,
    recusa: null,
  }
  const o = base.porObra[String(obraSigaId)]
  if (!o) return vazio
  if (o.recusa) return { ...vazio, naLista: true, recusa: o.recusa }
  if (!o.chefe) {
    return {
      ...vazio,
      naLista: true,
      semChefe: `A obra selecionada não possue chefe de equipe vinculado, no dia ${dataBR(dt)}`,
    }
  }
  const porId = new Map(caminhoes.map((c) => [c.id, c]))
  return {
    ...vazio,
    naLista: true,
    chefe: o.chefe,
    caminhoes: presentes(o.caminhoes.map((id) => porId.get(id) ?? null)).sort((a, b) =>
      (a.prefixo ?? '').localeCompare(b.prefixo ?? ''),
    ),
  }
}

const GUARDADO = 'Pelo que está guardado no aparelho'

/**
 * Conferência do cabeçalho com o que está guardado, para quando não há rede: os avisos do que o SIGA deve recusar no
 * envio (permissão da tela, medição do mês gerada, caminhão transferido, contrato fora da vigência). São AVISOS: o
 * retrato pode ter mudado, e quem decide é o servidor, no envio.
 */
export function conferenciaLocal(
  base: BaseDoPacoteCarreteiro,
  caminhao: CaminhaoDoPacote | null | undefined,
  dt: string,
): string[] {
  const avisos: string[] = []
  if (base.semAcesso) avisos.push(base.semAcesso)
  if (!caminhao) return avisos
  const p = base.permissoes
  if (caminhao.proprio ? !p.proprio : !p.terceiro) {
    avisos.push(
      caminhao.proprio
        ? 'Seu usuário não tem permissão para lançar viagens de caminhão próprio no SIGA: falta a permissão Inserir, Editar ou Clonar da tela MVE. Peça ao administrador do SIGA.'
        : 'Seu usuário não tem permissão para lançar Carreteiro no SIGA: falta a permissão Inserir, Editar ou Clonar da tela Carreteiros. Peça ao administrador do SIGA.',
    )
  }
  // medição gerada e transferência valem para o caminhão de terceiro de quem não é administrador
  if (!p.admin && !caminhao.proprio) {
    if (caminhao.medicaoGerada && dt.slice(0, 7) === base.dt.slice(0, 7)) {
      avisos.push(
        `${GUARDADO}, a medição do mês deste caminhão já foi gerada: o SIGA deve recusar a ficha.`,
      )
    }
    if (
      p.chefeSessao != null &&
      bloqueadoPorTransferencia(dt, caminhao.transferencia, p.chefeSessao)
    ) {
      avisos.push(
        `${GUARDADO}, o caminhão foi transferido e o SIGA não deve aceitar ficha sua em ${dataBR(dt)}.`,
      )
    }
  }
  if (!caminhao.itens.some((i) => vigenteEm(i, dt))) {
    avisos.push(
      `${GUARDADO}, o caminhão não tem contrato de carreteiro vigente em ${dataBR(dt)}.`,
    )
  }
  return avisos
}
