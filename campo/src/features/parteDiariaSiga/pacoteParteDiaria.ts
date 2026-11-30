import {
  itens,
  lerConfigs,
  lerEquipe,
  lerIds,
  lerLinhaEpp,
  lerLinhaMve,
  lerMapa,
  lerModo,
  lerMve,
  lerObra,
  lerServico,
  lerSessao,
  numero,
  objeto,
  presentes,
  sim,
  texto,
} from './leitura'
import type { FormularioMedicao } from './parteDiariaRegras'
import type {
  ConfigParteDiariaDto,
  EquipeParte,
  LinhaEppSiga,
  LinhaMveSiga,
  ModoParteDiaria,
  MveParte,
  ObraParte,
  ResumoDiaMve,
  ServicoParteDto,
  SessaoParte,
} from './tipos'

/**
 * O pacote da Parte Diária (`parte_diaria_pacote`, versão 2) como o aparelho o guarda. Lógica pura, sem banco e sem
 * rede (este arquivo e o `contextoLocal.ts` só importam o que está nesta pasta: o roteiro de teste do conector os
 * usa para comparar o contexto montado no aparelho com o do servidor).
 *
 * O pacote tem as listas (equipamentos do mês, obras, serviços fatorados, equipes) e, para cada equipamento que tem
 * obra a lançar no projeto, o DETALHE: os itens de contrato com a vigência, as transferências, as últimas linhas (ou
 * os períodos do mês, no pequeno porte) e o último dia lançado pelo chefe. Com o detalhe e as regras (cópia idêntica
 * às do servidor), `montarContextoLocal` refaz no aparelho o que o servidor faz em `parte_diaria_contexto`.
 *
 * No banco local o pacote fica em partes (`partesDoPacote`): a base, a lista de equipamentos, o resumo do dia e um
 * detalhe por equipamento. A tela lê só a parte que usa, e o pacote de quem vê a empresa inteira não pesa.
 */

export const VERSAO_DO_PACOTE_PD = 2

/** A sessão de um módulo, com as permissões de quem lança. */
export interface SessaoDoPacote extends SessaoParte {
  permissoes: { inserirMve: boolean; inserirEpp: boolean; inibirRetroativo: boolean }
}

/** Equipamento da lista, com o que o contexto precisa do cadastro. */
export interface MveDoPacote extends MveParte {
  /** primeiro horímetro do cadastro: é o início quando o equipamento nunca foi lançado */
  primeiroHorimetro: number
  chefeEquipeCadastralId: number | null
  /** destino da transferência que pôs o equipamento na lista */
  chefeEquipeListaId: number | null
}

/** Item de contrato do equipamento, do tipo do módulo dele, com a vigência. */
export interface ContratoDoPacote {
  contratoItemId: number
  garantia: number | null
  pup: number | null
  formularioMedicao: FormularioMedicao
  unidade: string | null
  dtInicio: string | null
  dtFinal: string | null
  projetoId: number | null
  projetoCmve: boolean
  servicoId: number | null
}

export interface TransferenciaDoPacote {
  id: number
  dt: string
  destinoId: number | null
  origemId: number | null
  origemDt: string | null
  origemAnteriorId: number | null
  origemAnteriorDt: string | null
}

export interface TransferenciaAtiva {
  id: number
  dt: string
  hodometro: number | null
}

/** Linha de máquina ou veículo, com o que as regras de bloqueio leem. */
export interface LinhaMveDoPacote extends LinhaMveSiga {
  chefeEquipeId: number | null
  transferenciaId: number | null
  medicaoGerada: boolean
}

export interface PeriodoEppDoPacote extends LinhaEppSiga {
  chefeEquipeId: number | null
  medicaoGerada: boolean
}

export interface DetalheDoEquipamento {
  contratos: ContratoDoPacote[]
  /** aviso de contrato de outro tipo, do mês a que o pacote se refere */
  avisos: string[]
  transferencia: TransferenciaDoPacote | null
  hodometroBase: { id: number; hodometro: number } | null
  /** transferências ativas com data a partir da véspera da data do pacote */
  transferenciasRecentes: TransferenciaAtiva[]
  /** máquina e veículo: as linhas a partir da véspera da data do pacote e a última anterior, em ordem de data */
  linhas: LinhaMveDoPacote[]
  /** máquina e veículo: o último dia lançado pelo chefe da sessão */
  ultimoDtChefe: string | null
  /** pequeno porte: os períodos do mês da data do pacote */
  periodos: PeriodoEppDoPacote[]
}

/** Serviços fatorados: serviços(equipamento, obra) = (subgrupo do equipamento ∩ obra) ∪ universais. */
export interface ServicosFatorados {
  servicos: ServicoParteDto[]
  universais: number[]
  servicosPorSubgrupo: Record<string, number[]>
  servicosPorObra: Record<string, number[]>
  subgrupoPorMve: Record<string, number | null>
}

/** A parte `base` do pacote: tudo que não é por equipamento. */
export interface BaseDoPacotePd extends ServicosFatorados {
  /** 2 = com os detalhes por equipamento; 1 = servidor antigo, só as listas (o contexto depende do servidor) */
  versao: number
  modo: ModoParteDiaria
  /** o dia do servidor quando o pacote foi montado, e a data a que ele se refere */
  hoje: string
  dt: string
  sessoes: { MVE: SessaoDoPacote | null; EPP: SessaoDoPacote | null }
  /** por que o usuário não lança num módulo (apoio sem chefe, perfil sem acesso) */
  recusas: { MVE: string | null; EPP: string | null }
  configs: ConfigParteDiariaDto
  obras: ObraParte[]
  equipesPorProjeto: Record<string, EquipeParte[]>
  /** chefes que têm o projeto ligado: é deles a obra que o equipamento pode lançar aqui */
  chefesDoProjeto: number[]
  /** equipamentos com obra neste projeto que ficaram sem detalhe pelo teto do servidor */
  detalhesCortados: number
  /** equipamentos que o usuário vê no SIGA e que não têm obra para lançar neste projeto (não vêm no pacote) */
  foraDoProjeto: number
  /** até que data o pacote traz os contratos (o fim do mês seguinte ao da data dele); null em pacote sem detalhes */
  contratosAte: string | null
}

/** A parte `resumo`: horímetro inicial e situação do dia de cada equipamento, na data do pacote e na véspera. */
export interface ResumoDoPacote {
  dt: string
  porMve: Record<string, ResumoDiaMve>
  ontem: { dt: string; porMve: Record<string, ResumoDiaMve> } | null
}

export interface PacotePdLido {
  base: BaseDoPacotePd
  mves: MveDoPacote[]
  resumo: ResumoDoPacote | null
  detalhes: Record<string, DetalheDoEquipamento>
}

// ---------------------------------------------------------------------------
//  Leitura da resposta do servidor
// ---------------------------------------------------------------------------

function lerSessaoDoPacote(v: unknown): SessaoDoPacote | null {
  const s = objeto(v)
  // módulo em que o usuário não lança vem como { recusa }
  if (s.recusa != null || s.usuarioId == null) return null
  const p = objeto(s.permissoes)
  return {
    ...lerSessao(v),
    permissoes: {
      inserirMve: sim(p.inserirMve),
      inserirEpp: sim(p.inserirEpp),
      inibirRetroativo: sim(p.inibirRetroativo),
    },
  }
}

const motivoDaRecusa = (v: unknown): string | null => texto(objeto(objeto(v).recusa).message)

function lerMveDoPacote(v: unknown): MveDoPacote | null {
  const m = lerMve(v)
  if (!m) return null
  const o = objeto(v)
  return {
    ...m,
    primeiroHorimetro: numero(o.primeiroHorimetro) ?? 0,
    chefeEquipeCadastralId: numero(o.chefeEquipeCadastralId),
    chefeEquipeListaId: numero(o.chefeEquipeListaId),
  }
}

function lerContratoDoPacote(v: unknown): ContratoDoPacote | null {
  const c = objeto(v)
  const contratoItemId = numero(c.contratoItemId)
  if (contratoItemId == null) return null
  return {
    contratoItemId,
    garantia: numero(c.garantia),
    pup: numero(c.pup),
    formularioMedicao: c.formularioMedicao === 'P' ? 'P' : 'MVE',
    unidade: texto(c.unidade),
    dtInicio: texto(c.dtInicio),
    dtFinal: texto(c.dtFinal),
    projetoId: numero(c.projetoId),
    projetoCmve: sim(c.projetoCmve),
    servicoId: numero(c.servicoId),
  }
}

function lerTransferencia(v: unknown): TransferenciaDoPacote | null {
  const t = objeto(v)
  const id = numero(t.id)
  const dt = texto(t.dt)
  if (id == null || dt == null) return null
  return {
    id,
    dt,
    destinoId: numero(t.destinoId),
    origemId: numero(t.origemId),
    origemDt: texto(t.origemDt),
    origemAnteriorId: numero(t.origemAnteriorId),
    origemAnteriorDt: texto(t.origemAnteriorDt),
  }
}

function lerTransferenciaAtiva(v: unknown): TransferenciaAtiva | null {
  const t = objeto(v)
  const id = numero(t.id)
  const dt = texto(t.dt)
  return id == null || dt == null ? null : { id, dt, hodometro: numero(t.hodometro) }
}

function lerLinhaDoPacote(v: unknown): LinhaMveDoPacote | null {
  const l = lerLinhaMve(v)
  if (!l) return null
  const o = objeto(v)
  return {
    ...l,
    chefeEquipeId: numero(o.chefeEquipeId),
    transferenciaId: numero(o.transferenciaId),
    medicaoGerada: sim(o.medicaoGerada),
  }
}

function lerPeriodoDoPacote(v: unknown): PeriodoEppDoPacote | null {
  const l = lerLinhaEpp(v)
  if (!l) return null
  const o = objeto(v)
  return { ...l, chefeEquipeId: numero(o.chefeEquipeId), medicaoGerada: sim(o.medicaoGerada) }
}

function lerDetalhe(v: unknown): DetalheDoEquipamento {
  const d = objeto(v)
  const base = objeto(d.hodometroBase)
  const baseId = numero(base.id)
  const baseHod = numero(base.hodometro)
  return {
    contratos: presentes(itens(d.contratos).map(lerContratoDoPacote)).sort(
      (a, b) => a.contratoItemId - b.contratoItemId,
    ),
    avisos: itens(d.avisos).filter((a): a is string => typeof a === 'string' && a !== ''),
    transferencia: lerTransferencia(d.transferencia),
    hodometroBase: baseId != null && baseHod != null ? { id: baseId, hodometro: baseHod } : null,
    transferenciasRecentes: presentes(itens(d.transferenciasRecentes).map(lerTransferenciaAtiva)),
    linhas: presentes(itens(d.linhas).map(lerLinhaDoPacote)).sort(
      (a, b) => a.dt.localeCompare(b.dt) || a.sigaMveId - b.sigaMveId,
    ),
    ultimoDtChefe: texto(d.ultimoDtChefe),
    periodos: presentes(itens(d.periodos).map(lerPeriodoDoPacote)),
  }
}

function lerResumoDia(v: unknown): ResumoDiaMve {
  const r = objeto(v)
  const f = r.formularioMedicao
  return {
    horimetroSugerido: numero(r.horimetroSugerido),
    formularioMedicao: f === 'MVE' || f === 'P' ? f : null,
    linhasHoje: numero(r.linhasHoje) ?? 0,
  }
}

/**
 * Resposta de `parte_diaria_pacote` → o pacote do aparelho. Campo que não veio entra vazio; item sem o mínimo sai.
 * Servidor que ainda não manda os detalhes (versão 1) dá um pacote só com as listas.
 */
export function lerPacotePd(corpo: unknown): PacotePdLido {
  const r = objeto(corpo)
  const dt = texto(r.dt) ?? ''
  const sessoes = objeto(r.sessoes)
  const ontem = objeto(r.resumoOntem)
  const ontemDt = texto(ontem.dt)
  // servidor antigo: uma sessão só, sem as permissões (o contexto continua vindo do servidor)
  const unica = r.sessoes == null ? lerSessaoDoPacote({ ...objeto(r.sessao), permissoes: {} }) : null
  return {
    base: {
      versao: numero(r.versao) ?? 1,
      modo: lerModo(r.modo),
      hoje: texto(r.hoje) ?? dt,
      dt,
      sessoes: {
        MVE: r.sessoes == null ? unica : lerSessaoDoPacote(sessoes.MVE),
        EPP: r.sessoes == null ? unica : lerSessaoDoPacote(sessoes.EPP),
      },
      recusas: { MVE: motivoDaRecusa(sessoes.MVE), EPP: motivoDaRecusa(sessoes.EPP) },
      configs: lerConfigs(r.configs),
      obras: presentes(itens(r.obras).map(lerObra)),
      servicos: presentes(itens(r.servicos).map(lerServico)),
      universais: lerIds(r.universais),
      servicosPorSubgrupo: lerMapa(r.servicosPorSubgrupo, lerIds),
      servicosPorObra: lerMapa(r.servicosPorObra, lerIds),
      subgrupoPorMve: lerMapa(r.subgrupoPorMve, numero),
      equipesPorProjeto: lerMapa(r.equipesPorProjeto, (v) => presentes(itens(v).map(lerEquipe))),
      chefesDoProjeto: lerIds(r.chefesDoProjeto),
      detalhesCortados: numero(r.detalhesCortados) ?? 0,
      foraDoProjeto: numero(r.foraDoProjeto) ?? 0,
      contratosAte: texto(objeto(r.janela).contratosAte),
    },
    mves: presentes(itens(r.mves).map(lerMveDoPacote)),
    resumo:
      r.resumoDia != null && typeof r.resumoDia === 'object'
        ? {
            dt,
            porMve: lerMapa(r.resumoDia, lerResumoDia),
            ontem: ontemDt ? { dt: ontemDt, porMve: lerMapa(ontem.porMve, lerResumoDia) } : null,
          }
        : null,
    detalhes: lerMapa(r.detalhes, lerDetalhe),
  }
}

// ---------------------------------------------------------------------------
//  Partes guardadas e leituras sobre elas
// ---------------------------------------------------------------------------

export const PARTE_BASE = 'base'
export const PARTE_MVES = 'mves'
export const PARTE_RESUMO = 'resumo'
export const parteDoDetalhe = (mveId: number): string => `d:${mveId}`

/** O pacote em partes, como vai para o banco local. */
export function partesDoPacotePd(p: PacotePdLido): Array<{ parte: string; valor: unknown }> {
  return [
    { parte: PARTE_BASE, valor: p.base },
    { parte: PARTE_MVES, valor: p.mves },
    ...(p.resumo ? [{ parte: PARTE_RESUMO, valor: p.resumo }] : []),
    ...Object.entries(p.detalhes).map(([id, d]) => ({ parte: `d:${id}`, valor: d })),
  ]
}

/** Contagens do pacote, para a tela que mostra o que está guardado. */
export function itensDoPacotePd(p: PacotePdLido): Record<string, number> {
  return {
    equipamentos: p.mves.length,
    obras: p.base.obras.length,
    comDetalhe: Object.keys(p.detalhes).length,
    semDetalhe: p.base.detalhesCortados,
    foraDoProjeto: p.base.foraDoProjeto,
  }
}

/**
 * Serviços de (equipamento, obra do SIGA) montados dos serviços fatorados. null = o equipamento não fazia parte do
 * pacote (não dá para afirmar nada sobre a lista).
 */
export function servicosDoPar(
  f: ServicosFatorados,
  mveId: number,
  obraSigaId: number,
): ServicoParteDto[] | null {
  if (!(String(mveId) in f.subgrupoPorMve)) return null
  const subgrupo = f.subgrupoPorMve[String(mveId)]
  const doSubgrupo = new Set(
    subgrupo != null ? (f.servicosPorSubgrupo[String(subgrupo)] ?? []) : [],
  )
  const ids = new Set<number>(f.universais)
  for (const id of f.servicosPorObra[String(obraSigaId)] ?? []) if (doSubgrupo.has(id)) ids.add(id)
  return f.servicos.filter((s) => ids.has(s.id)).sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Equipes do projeto de uma obra do SIGA. null = a obra não está no pacote (ou não tem projeto conhecido). */
export function equipesDaObra(base: BaseDoPacotePd, obraSigaId: number): EquipeParte[] | null {
  const obra = base.obras.find((o) => o.id === obraSigaId)
  if (!obra || obra.projetoId == null) return null
  return base.equipesPorProjeto[String(obra.projetoId)] ?? []
}
