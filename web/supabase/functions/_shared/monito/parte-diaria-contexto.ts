// Portado do Monito Mobile (backend/src/parteDiaria/contexto.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou o encanamento (imports e conexão) e, para
// ficar igual ao SIGA web, a sessão:
//  - o perfil vem de _shared/siga-perfil.ts (a mesma leitura da entrada no app, da produção e do Carreteiro);
//  - a sessão é por módulo, porque quem tem `mvtMveActionAdministradorTemporario` ou
//    `mvtEquipamentoPequenoActionAdministradorTemporario` age como administrador só naquele módulo;
//  - a permissão exigida de máquina e veículo é a do formulário (`mvtMveActionIncluirFormulario`), que é a barreira
//    do SIGA web: o método que grava (`mvtMveActionInserir`) não é conferido lá.
// E o que cada linha leva:
//  - o item de contrato é o da LINHA (o do projeto da obra dela), não um só para o dia: `escolherItemDeContrato`,
//    nas regras, sobre os itens do mês que o contexto traz (`contratos`);
//  - sem chefe do projeto da obra na data, vale o chefe do cadastro do equipamento, como no SIGA web
//    (padraoSvcRecuperarChefeDeEquipePorObraID); só sem nenhum dos dois o lançamento é recusado;
//  - a equipe é obrigatória em toda linha (as regras cobram).
/**
 * Contexto e avaliação de inserção da Parte Diária (MVE e EPP) — a parte das
 * regras que depende do banco (equivalente ao `carreteiro/cabecalho.ts`).
 *
 * `carregarContexto` é usado pelo `GET /parte-diaria/contexto` (lista todos os
 * bloqueios) e pelos `POST /sync/parte-diaria/*` (param no primeiro). As
 * regras puras ficam em `regras.ts` (cópia idêntica no app).
 */
import type { Connection } from 'npm:mysql2@3.11.5/promise'
import { autorizarObra } from './carreteiro-cabecalho.ts'
import { getChefeAtualDoMve, getChefeObraNaData, type UsuarioResumo } from './siga-db.ts'
import { pool } from './ctx.ts'
import {
  perfilNoModulo,
  perfilNoSiga,
  perfilTemMetodo,
  recusaDoPerfil,
  tpAcessoEfetivo,
  type PerfilSiga,
} from '../siga-perfil.ts'
import {
  contarLancamentosOutroChefeNoDia,
  getConfiguracoesParteDiaria,
  getContratoMesMve,
  getContratoPorData,
  getHodometroTransferenciaDiaSeguinte,
  getHodometroTransferenciaNoDia,
  getHorimetroSugeridoBase,
  getKmRealAnterior,
  getMveCadastro,
  getUltimaDtFinalOutroChefeEpp,
  getUltimaTransferenciaCompleta,
  getUltimoLancamentoDoChefe,
  listAvisosContratoOutroTipo,
  listEquipesPorObra,
  listItensContratoMes,
  listLinhasMesEpp,
  listLinhasMesMve,
  listMvesParteDiaria,
  listObrasDoChefe,
  listServicosMveObra,
  type ContratoMesRow,
  type EppInsertInput,
  type ItemContratoRow,
  type LinhaEppRow,
  type LinhaMveRow,
  type MveParteDiariaRow,
  type MvtMveInsertInput,
  type ObraParteDiariaRow,
  type ServicoParteDiariaRow,
  type TransferenciaCompleta,
} from './siga-parte-diaria-db.ts'
import {
  bloquearMovimentacaoMve,
  calcularHorimetroSugerido,
  calcularKmReal,
  classificarModoDia,
  dataBR,
  dataDoLancamentoValida,
  diasNoMes,
  encadearInicios,
  escolherItemDeContrato,
  foraDoPrazoRetroativo,
  hojeSP,
  itensVigentesNaData,
  mensagemBloqueio,
  mesDe,
  normalizarChapa,
  primeiroDiaDoMes,
  removerAcento,
  transferenciaIdParaInsercao,
  ultimoDiaDoMes,
  validarLinhaMve,
  validarPeriodoEpp,
  type ConfigParteDiaria,
  type ContextoBloqueioMve,
  type CriterioContrato,
  type EscolhaContrato,
  type LinhaBloqueio,
  type ModoDia,
  type ModuloParte,
  type MotivoBloqueio,
  type Perfil,
  type ServicoParte,
  type SessaoBloqueio,
} from './parte-diaria-regras.ts'
import type { LancamentoEppDto, LancamentoMveDto } from './parte-diaria-schema.ts'

export interface Recusa {
  status: number
  code: string
  message: string
  extra?: Record<string, unknown>
}

const recusa = (status: number, code: string, message: string, extra?: Record<string, unknown>): { recusa: Recusa } => ({
  recusa: { status, code, message, extra },
})

// ============================================================================
//  Sessão (A.12, A.13)
// ============================================================================

export interface SessaoParte {
  usuarioId: number
  nome: string
  /** O perfil que vale no módulo: o do cadastro, ou AS para quem tem o administrador temporário dele. */
  perfil: Perfil
  admin: boolean
  empresaId: number
  /** CE = o próprio; SU = chefe vinculado; admin = null. */
  chefeSessaoId: number | null
  permissoes: { inserirMve: boolean; inserirEpp: boolean; inibirRetroativo: boolean }
  /** O perfil do SIGA por trás da sessão: é dele que saem os projetos em que o usuário pode lançar. */
  perfilSiga: PerfilSiga
}

/** A sessão em cada módulo da Parte Diária. É a mesma nos dois, a não ser para o administrador temporário de um deles. */
export type SessoesParte = Record<ModuloParte, SessaoParte | { recusa: Recusa }>

const CONTROLLER: Record<ModuloParte, 'mvtMve' | 'mvtEquipamentoPequeno'> = { MVE: 'mvtMve', EPP: 'mvtEquipamentoPequeno' }

/**
 * Quem é o usuário para o SIGA em cada módulo. Apoio sem chefe e perfil que o SIGA não deixa lançar vêm como recusa.
 * As permissões são as do usuário: o SIGA as confere antes de olhar o perfil, de todos, inclusive do administrador.
 */
export async function resolverSessoes(usuarioId: number, nome: string): Promise<SessoesParte> {
  const con = pool()
  const cadastro = await perfilNoSiga(con, usuarioId)
  const [inserirMve, inserirEpp, inibirRetroativo] = await Promise.all([
    perfilTemMetodo(con, cadastro, 'mvtMveActionIncluirFormulario'),
    perfilTemMetodo(con, cadastro, 'mvtEquipamentoPequenoActionInserir'),
    perfilTemMetodo(con, cadastro, 'mvtMveActionInibirDataRetroativa'),
  ])
  const permissoes = { inserirMve, inserirEpp, inibirRetroativo }
  const sessao = async (modulo: ModuloParte): Promise<SessaoParte | { recusa: Recusa }> => {
    const p = await perfilNoModulo(con, cadastro, CONTROLLER[modulo])
    const semPerfil = recusaDoPerfil(p)
    if (semPerfil) return { recusa: semPerfil }
    return {
      usuarioId,
      nome,
      perfil: tpAcessoEfetivo(p) as Perfil,
      admin: p.papel === 'admin',
      empresaId: p.empresaId as number,
      chefeSessaoId: p.chefeEfetivo,
      permissoes,
      perfilSiga: p,
    }
  }
  return { MVE: await sessao('MVE'), EPP: await sessao('EPP') }
}

/** A sessão que responde pelas listas dos dois módulos, ou a recusa de quem não lança em nenhum. */
export function sessaoDasListas(sessoes: SessoesParte): SessaoParte | { recusa: Recusa } {
  return 'recusa' in sessoes.MVE ? sessoes.EPP : sessoes.MVE
}

/**
 * Os equipamentos do mês como o usuário os vê: cada módulo com a sua sessão (os do chefe; todos, para o
 * administrador). Com a mesma sessão nos dois módulos é uma leitura só.
 */
export async function listarMvesDasSessoes(
  sessoes: SessoesParte,
  diaInicial: string,
  diaFinal: string,
  opts: { mveId?: number } = {},
): Promise<MveParteDiariaRow[]> {
  const { MVE, EPP } = sessoes
  const mve = 'recusa' in MVE ? null : MVE
  const epp = 'recusa' in EPP ? null : EPP
  if (mve && epp && mve.chefeSessaoId === epp.chefeSessaoId) {
    return listMvesParteDiaria(mve.chefeSessaoId, diaInicial, diaFinal, opts)
  }
  const itens: MveParteDiariaRow[] = []
  if (mve) itens.push(...(await listMvesParteDiaria(mve.chefeSessaoId, diaInicial, diaFinal, { ...opts, tipos: ['M+C', 'M'] })))
  if (epp) itens.push(...(await listMvesParteDiaria(epp.chefeSessaoId, diaInicial, diaFinal, { ...opts, tipos: ['E'] })))
  return itens.sort((a, b) => (a.prefixo ?? '').localeCompare(b.prefixo ?? '') || a.id - b.id)
}

export function sessaoPublica(s: SessaoParte) {
  return { usuarioId: s.usuarioId, perfil: s.perfil, admin: s.admin, chefeSessaoId: s.chefeSessaoId, permissoes: s.permissoes }
}

const sessaoBloqueio = (s: SessaoParte): SessaoBloqueio => ({
  perfil: s.perfil,
  usuarioId: s.usuarioId,
  chefeEquipeId: s.perfil === 'SU' ? s.chefeSessaoId : null,
})

// ============================================================================
//  Contexto
// ============================================================================

export interface DiaGrade {
  dt: string
  dia: number
  bloqueado: boolean
  motivo: MotivoBloqueio | null
  passo: number
  qtdLinhas: number
}

interface ContextoBase {
  hoje: string
  dt: string
  mes: string
  diaInicial: string
  diaFinal: string
  diasNoMes: number
  sessao: ReturnType<typeof sessaoPublica>
  mve: MveParteDiariaRow
  contratoMes: ContratoMesRow | null
  /**
   * Todos os itens de contrato do tipo do módulo que encostam no mês, com o projeto de cada um. O item de cada
   * linha sai daqui, pelo projeto da obra dela; `contratoMes` e `dia.contratoDia` continuam sendo o retrato "do
   * mês" e "do dia" de antes de a obra ser escolhida.
   */
  contratos: ItemContratoRow[]
  transferencia: TransferenciaCompleta | null
  obras: ObraParteDiariaRow[]
  avisos: string[]
  bloqueios: Array<{ code: string; message: string }>
}

export interface ContextoMve extends ContextoBase {
  tipo: 'MVE'
  configs: ConfigParteDiaria
  linhasMes: Array<LinhaMveRow & { bloqueado: boolean; motivo: MotivoBloqueio | null }>
  dias: DiaGrade[]
  dia: {
    modo: ModoDia | 'BLOQUEADO'
    motivo: MotivoBloqueio | null
    message: string | null
    linhasHoje: LinhaMveRow[]
    horimetroSugerido: number | null
    contratoDia: ContratoMesRow | null
    hodometroTransferenciaNoDia: number | null
    hodometroTransferenciaDiaSeguinte: number | null
    ultimoDtChefe: string | null
  }
}

export interface ContextoEpp extends ContextoBase {
  tipo: 'EPP'
  linhasMes: Array<LinhaEppRow & { bloqueado: boolean; motivo: MotivoBloqueio | null }>
  valorRealizadoMes: number
  podeInserir: boolean
  motivo: MotivoBloqueio | null
  message: string | null
  ultimaDtFinalOutroChefe: string | null
}

export type Contexto = ContextoMve | ContextoEpp

/**
 * De quem são as obras oferecidas no formulário. CE/SU: do chefe da sessão
 * (A.6). Administrador não tem chefe na sessão — no SIGA web ele vê TODAS as
 * obras do sistema (centenas), o que no celular é inutilizável; aqui ele vê as
 * obras do chefe responsável pelo equipamento (destino da última transferência).
 * Só sem responsável conhecido cai na lista completa. O envio continua aceitando
 * qualquer obra para o admin — isto é só o que o combo oferece.
 */
export function chefeParaObras(sessao: SessaoParte, chefeDoEquipamento: number | null): number | null {
  return sessao.chefeSessaoId ?? chefeDoEquipamento
}

export async function carregarContexto(
  sessoes: SessoesParte,
  mveId: number,
  dt: string,
): Promise<Contexto | { recusa: Recusa }> {
  const semSessao = sessaoDasListas(sessoes)
  if ('recusa' in semSessao) return semSessao
  const diaInicial = primeiroDiaDoMes(dt)
  const diaFinal = ultimoDiaDoMes(dt)
  const [item] = await listarMvesDasSessoes(sessoes, diaInicial, diaFinal, { mveId })
  if (!item) {
    const cad = await getMveCadastro(mveId)
    if (!cad) return recusa(404, 'MVE_NAO_ENCONTRADA', `MVE ${mveId} não encontrada.`)
    return recusa(
      422,
      'MVE_FORA_DA_LISTA',
      'A MVE não possui contrato deste período ou o chefe não possui permissão para acessar esta máquina neste período.',
    )
  }
  const modulo = item.tipo === 'E' ? 'EPP' : 'MVE'
  // o equipamento veio da lista do módulo dele: a sessão desse módulo existe
  const sessao = sessoes[modulo] as SessaoParte
  const [contratoMes, contratos, transferencia, avisos] = await Promise.all([
    getContratoMesMve(mveId, diaInicial, diaFinal, modulo),
    listItensContratoMes(mveId, diaInicial, diaFinal, modulo),
    getUltimaTransferenciaCompleta(mveId),
    listAvisosContratoOutroTipo(mveId, diaInicial, diaFinal, modulo),
  ])
  const obras = await listObrasDoChefe(chefeParaObras(sessao, transferencia?.destinoId ?? item.chefeEquipeListaId ?? item.chefeEquipeCadastralId))
  const base: ContextoBase = {
    hoje: hojeSP(),
    dt,
    mes: mesDe(dt),
    diaInicial,
    diaFinal,
    diasNoMes: diasNoMes(Number(dt.slice(0, 4)), Number(dt.slice(5, 7))),
    sessao: sessaoPublica(sessao),
    mve: item,
    contratoMes,
    contratos,
    transferencia,
    obras,
    avisos,
    bloqueios: [],
  }
  const permitido = modulo === 'MVE' ? sessao.permissoes.inserirMve : sessao.permissoes.inserirEpp
  if (!permitido) {
    base.bloqueios.push({
      code: 'SEM_PERMISSAO_METODO',
      message:
        modulo === 'MVE'
          ? 'Seu usuário não tem permissão para lançar parte diária no SIGA: falta a permissão Inserir, Editar ou Clonar da tela MVE. Peça ao administrador do SIGA.'
          : 'Seu usuário não tem permissão para lançar pequeno porte no SIGA: falta a permissão Inserir ou Clonar da tela Equipamento pequeno porte. Peça ao administrador do SIGA.',
    })
  }
  if (!contratoMes) {
    base.bloqueios.push({ code: 'SEM_CONTRATO_NO_MES', message: 'Não existe nenhum contrato nesta data de vigência!' })
  }
  if (item.medicaoGerada) {
    base.bloqueios.push({ code: 'MEDICAO_GERADA', message: 'A medição do mês já foi gerada.' })
  }
  return modulo === 'MVE' ? contextoMve(sessao, base) : contextoEpp(sessao, base)
}

async function contextoMve(sessao: SessaoParte, base: ContextoBase): Promise<ContextoMve> {
  const { mve, dt, diaInicial, diaFinal } = base
  const [configs, linhas, hodNoDia, hodDiaSeguinte, contratoDia, horBase, ultimo] = await Promise.all([
    getConfiguracoesParteDiaria(),
    listLinhasMesMve(mve.id, diaInicial, diaFinal),
    getHodometroTransferenciaNoDia(mve.id, dt),
    getHodometroTransferenciaDiaSeguinte(mve.id, dt),
    getContratoPorData(mve.id, dt, 'MVE'),
    getHorimetroSugeridoBase(mve.id, dt),
    sessao.chefeSessaoId != null ? getUltimoLancamentoDoChefe(mve.id, sessao.chefeSessaoId) : Promise.resolve(null),
  ])
  const ctxB: ContextoBloqueioMve = {
    mveId: mve.id,
    mveChefeEquipeId: mve.chefeEquipeListaId,
    ultimaTransferenciaId: base.transferencia?.id ?? null,
    transferenciaDtUltima: base.transferencia?.dt ?? null,
    destinoId: base.transferencia?.destinoId ?? null,
    origemId: base.transferencia?.origemId ?? null,
    origemDt: base.transferencia?.origemDt ?? null,
    origemAnteriorId: base.transferencia?.origemAnteriorId ?? null,
    origemAnteriorDt: base.transferencia?.origemAnteriorDt ?? null,
    contratoDtInicio: base.contratoMes?.dtInicio ?? null,
    contratoDtFinal: base.contratoMes?.dtFinal ?? null,
  }
  const sB = sessaoBloqueio(sessao)
  const chefeSessao = sessao.chefeSessaoId
  const qtdOutroChefe = (d: string) =>
    chefeSessao == null ? 0 : linhas.filter((l) => l.dt === d && l.chefeEquipeId !== chefeSessao).length
  const comoBloqueio = (l: LinhaMveRow): LinhaBloqueio => ({
    data: l.dt,
    transferenciaId: l.transferenciaId,
    medicaoGerada: l.medicaoGerada,
    chefeEquipeId: l.chefeEquipeId,
  })
  const vazia = (d: string): LinhaBloqueio => ({ data: d, transferenciaId: null, medicaoGerada: null, chefeEquipeId: null })

  const linhasMes = linhas.map((l) => {
    const r = bloquearMovimentacaoMve(sB, ctxB, comoBloqueio(l), qtdOutroChefe(l.dt), base.hoje)
    return { ...l, bloqueado: r.bloqueado, motivo: r.motivo }
  })
  const dias: DiaGrade[] = []
  for (let d = 1; d <= base.diasNoMes; d++) {
    const iso = `${base.mes}-${String(d).padStart(2, '0')}`
    const doDia = linhas.filter((l) => l.dt === iso)
    const principal = doDia[0]
    const r = bloquearMovimentacaoMve(sB, ctxB, principal ? comoBloqueio(principal) : vazia(iso), qtdOutroChefe(iso), base.hoje)
    dias.push({ dt: iso, dia: d, bloqueado: r.bloqueado, motivo: r.motivo, passo: r.passo, qtdLinhas: doDia.length })
  }

  const linhasHoje = linhas.filter((l) => l.dt === dt)
  const hoje = dias.find((x) => x.dt === dt)
  let modo: ContextoMve['dia']['modo'] = linhasHoje.length > 0 ? 'FRACOES' : 'DIA_NOVO'
  let motivo: MotivoBloqueio | null = null
  let message: string | null = null
  if (hoje?.bloqueado) {
    modo = 'BLOQUEADO'
    motivo = hoje.motivo
    message = mensagemBloqueio(hoje.motivo, dt)
  } else if (modo === 'FRACOES') {
    const m = classificarModoDia({
      modo: 'FRACOES',
      dt,
      linhasHoje: linhasHoje.map(comoBloqueio),
      chefeSessaoId: chefeSessao,
      admin: sessao.admin,
      ultimoDtChefe: ultimo?.dt ?? null,
    })
    if (!m.ok) {
      modo = 'BLOQUEADO'
      motivo = 'OUTRO_CHEFE'
      message = m.message
    }
  }
  if (base.contratoMes && !contratoDia) {
    base.bloqueios.push({ code: 'SEM_CONTRATO_NA_DATA', message: `Não existe nenhum contrato vigente na data ${dataBR(dt)}` })
  }
  const horimetroSugerido = base.contratoMes
    ? calcularHorimetroSugerido({
        ultimoTermino: horBase.ultimoTermino,
        hodometroTransferencia: horBase.hodometroTransferencia,
        primeiroHorimetro: mve.primeiroHorimetro,
        formularioMedicao: base.contratoMes.formularioMedicao,
      })
    : null

  return {
    ...base,
    tipo: 'MVE',
    configs,
    linhasMes,
    dias,
    dia: {
      modo,
      motivo,
      message,
      linhasHoje,
      horimetroSugerido,
      contratoDia,
      hodometroTransferenciaNoDia: hodNoDia,
      hodometroTransferenciaDiaSeguinte: hodDiaSeguinte,
      ultimoDtChefe: ultimo?.dt ?? null,
    },
  }
}

async function contextoEpp(sessao: SessaoParte, base: ContextoBase): Promise<ContextoEpp> {
  const { mve, diaInicial, diaFinal } = base
  const [linhas, ultimaOutro] = await Promise.all([
    listLinhasMesEpp(mve.id, diaInicial, diaFinal),
    sessao.chefeSessaoId != null
      ? getUltimaDtFinalOutroChefeEpp(mve.id, diaInicial, diaFinal, sessao.chefeSessaoId)
      : Promise.resolve(null),
  ])
  const t = base.transferencia
  const algumaGerada = linhas.some((l) => l.medicaoGerada === 'S')
  // §4.4 — bloqueio por linha (informativo; o app não edita)
  const linhasMes = linhas.map((l) => {
    let motivo: MotivoBloqueio | null = null
    if (!sessao.admin) {
      if (l.medicaoGerada === 'S' || algumaGerada) motivo = 'MEDICAO_GERADA'
      else if (t && t.dt > l.dtFinal) motivo = 'TRANSFERENCIA'
      else if (t && l.chefeEquipeId !== sessao.chefeSessaoId) motivo = 'OUTRO_CHEFE'
    }
    return { ...l, bloqueado: motivo != null, motivo }
  })
  let podeInserir = base.bloqueios.length === 0
  let motivo: MotivoBloqueio | null = null
  let message: string | null = null
  if (podeInserir && algumaGerada) {
    podeInserir = false
    motivo = 'MEDICAO_GERADA'
    message = 'Existe período com medição gerada neste mês; não é possível inserir.'
  } else if (podeInserir && !sessao.admin && t && t.destinoId !== sessao.chefeSessaoId) {
    podeInserir = false
    motivo = 'OUTRO_CHEFE'
    message = 'A MVE foi transferida para outro chefe de equipe.'
  } else if (!podeInserir) {
    message = base.bloqueios[0]?.message ?? null
  }
  return {
    ...base,
    tipo: 'EPP',
    linhasMes,
    valorRealizadoMes: linhas.reduce((a, l) => a + l.valor, 0),
    podeInserir,
    motivo,
    message,
    ultimaDtFinalOutroChefe: ultimaOutro,
  }
}

// ============================================================================
//  Avaliação da inserção — MVE
// ============================================================================

const paraServicoParte = (s: ServicoParteDiariaRow): ServicoParte => ({
  id: s.id,
  nome: s.nome,
  isento: s.isento,
  grupoId: s.grupoId,
  grupoNome: s.grupoNome,
  inativo: s.inativo,
})

async function autorizarObraDoModulo(
  sessao: SessaoParte,
  ctx: ContextoBase,
  obraId: number,
  extra: Record<string, unknown>,
): Promise<ObraParteDiariaRow | { recusa: Recusa }> {
  const auth = await autorizarObra(sessao.perfilSiga, obraId)
  if ('recusa' in auth) return recusa(auth.recusa.status, auth.recusa.code, auth.recusa.message, extra)
  const obra = ctx.obras.find((o) => o.id === obraId)
  if (!obra) return recusa(422, 'OBRA_NAO_PERMITIDA', `A obra ${obraId} não está disponível para ${sessao.admin ? 'lançamento' : 'o chefe de equipe'}.`, extra)
  return obra
}

/**
 * Como o item de contrato de uma linha foi escolhido, para o registro do envio: só é guardado quando havia mais de
 * um item vigente na data, que é quando a simulação precisa ser conferida.
 */
export interface ContratoDaLinha {
  criterio: CriterioContrato
  candidatos: Array<{
    contratoItemId: number
    projetoId: number | null
    projetoCmve: boolean
    servicoId: number | null
    dtInicio: string | null
    dtFinal: string | null
    pup: number | null
  }>
}

function contratoDaLinha(e: EscolhaContrato<ItemContratoRow>): ContratoDaLinha | undefined {
  if (e.vigentes.length < 2) return undefined
  return {
    criterio: e.criterio,
    candidatos: e.vigentes.map((i) => ({
      contratoItemId: i.contratoItemId,
      projetoId: i.projetoId,
      projetoCmve: i.projetoCmve,
      servicoId: i.servicoId,
      dtInicio: i.dtInicio,
      dtFinal: i.dtFinal,
      pup: i.pup,
    })),
  }
}

export interface LinhaPreparada {
  linhaId: string
  papel: 'PRINCIPAL' | 'FRACAO'
  input: Omit<MvtMveInsertInput, 'kmReal'>
  /** os candidatos e o critério, quando o equipamento tinha mais de um item de contrato vigente na data */
  contrato?: ContratoDaLinha
}

export async function avaliarInsercaoMve(
  sessao: SessaoParte,
  ctx: ContextoMve,
  p: LancamentoMveDto,
): Promise<
  | { linhas: LinhaPreparada[]; chefe: UsuarioResumo; horimetroInicial: number | null; avisos: string[] }
  | { recusa: Recusa }
> {
  const dt = p.dtMovimentacao
  if (!dataDoLancamentoValida(dt, p.capturedAt, hojeSP())) {
    return recusa(422, 'DATA_INVALIDA', 'A parte diária só pode ser lançada para o dia da captura ou o dia anterior, nunca no futuro.')
  }
  const b = ctx.bloqueios[0]
  if (b) return recusa(b.code === 'SEM_PERMISSAO_METODO' ? 403 : 422, b.code, b.message)
  if (ctx.dia.modo === 'BLOQUEADO') {
    return recusa(422, 'DIA_BLOQUEADO', ctx.dia.message ?? mensagemBloqueio(ctx.dia.motivo, dt), { motivo: ctx.dia.motivo })
  }
  const modo = classificarModoDia({
    modo: p.modo,
    dt,
    linhasHoje: ctx.dia.linhasHoje.map((l) => ({
      data: l.dt,
      transferenciaId: l.transferenciaId,
      medicaoGerada: l.medicaoGerada,
      chefeEquipeId: l.chefeEquipeId,
    })),
    chefeSessaoId: sessao.chefeSessaoId,
    admin: sessao.admin,
    ultimoDtChefe: ctx.dia.ultimoDtChefe,
  })
  if (!modo.ok) return recusa(modo.code === 'FRACAO_NAO_PERMITIDA' ? 422 : 409, modo.code, modo.message)

  // Retroativo (§1.9) — referência é a captura; com "ontem + hoje" só dispara em envio muito atrasado
  if (!sessao.admin && !sessao.permissoes.inibirRetroativo) {
    const dias = ctx.configs.diasRetroativo
    if (foraDoPrazoRetroativo(dt, hojeSP(), dias) && foraDoPrazoRetroativo(dt, hojeSP(new Date(p.capturedAt)), dias)) {
      return recusa(422, 'PRAZO_RETROATIVO', `Você possui ${dias} dias de prazo para realizar seus lançamentos das movimentações. Contate o administrador!`)
    }
  }

  // O contrato "do dia" só responde se há contrato na data e qual é o formulário do equipamento (horímetro ou
  // produção). O item de contrato gravado é o de cada linha, escolhido mais abaixo pela obra e pelo serviço dela.
  const contrato = ctx.dia.contratoDia ?? ctx.contratoMes
  if (!contrato) return recusa(422, 'SEM_CONTRATO_NA_DATA', `Não existe nenhum contrato vigente na data ${dataBR(dt)}`)
  const formulario = ctx.contratoMes?.formularioMedicao ?? contrato.formularioMedicao

  // Horímetro inicial: o servidor manda; se o operador viu outro valor, ele precisa rever o término
  const sugerido = ctx.dia.horimetroSugerido
  if (formulario === 'MVE' && p.horimetroInicialEsperado != null && sugerido != null && p.horimetroInicialEsperado !== sugerido) {
    return recusa(
      409,
      'HORIMETRO_INICIAL_DIVERGENTE',
      `O horímetro/km inicial mudou no SIGA (esperado ${p.horimetroInicialEsperado}, atual ${sugerido}). Confira o término e envie de novo.`,
      { esperado: p.horimetroInicialEsperado, atual: sugerido, campo: 'medicaoInicio' },
    )
  }
  const inicio0 = formulario === 'P' ? 0 : (sugerido ?? 0)
  const inicios = encadearInicios(inicio0, p.linhas.map((l) => l.medicaoTermino))

  const servicosPorObra = new Map<number, ServicoParteDiariaRow[]>()
  const equipesPorObra = new Map<number, Array<{ id: number; nome: string }>>()
  const chefePorObra = new Map<number, UsuarioResumo | null>()
  const preparadas: LinhaPreparada[] = []
  const avisos: string[] = []
  let chefeLinha: UsuarioResumo | null = null
  const dia = Number(dt.slice(8, 10))
  // os itens de contrato do equipamento vigentes no dia: cada linha escolhe o seu, pela obra e pelo serviço dela
  const itensDoDia = itensVigentesNaData(ctx.contratos, dt)

  for (const [i, l] of p.linhas.entries()) {
    const extra = { linhaId: l.id }
    const papel: 'PRINCIPAL' | 'FRACAO' = p.modo === 'DIA_NOVO' && i === 0 ? 'PRINCIPAL' : 'FRACAO'

    const obra = await autorizarObraDoModulo(sessao, ctx, l.obraId, { ...extra, campo: 'obra' })
    if ('recusa' in obra) return obra

    if (!servicosPorObra.has(l.obraId)) servicosPorObra.set(l.obraId, await listServicosMveObra(ctx.mve.id, l.obraId))
    const servicoRow = servicosPorObra.get(l.obraId)!.find((s) => s.id === l.servicoExecutadoId)
    if (!servicoRow) {
      return recusa(422, 'SERVICO_NAO_PERMITIDO', `Linha ${i + 1}: o serviço não está disponível para esta MVE e obra.`, { ...extra, campo: 'servico' })
    }
    if (l.equipeId != null) {
      if (!equipesPorObra.has(l.obraId)) equipesPorObra.set(l.obraId, await listEquipesPorObra(l.obraId))
      if (!equipesPorObra.get(l.obraId)!.some((e) => e.id === l.equipeId)) {
        return recusa(422, 'EQUIPE_NAO_PERMITIDA', `Linha ${i + 1}: a equipe não pertence ao projeto da obra.`, { ...extra, campo: 'equipe' })
      }
    }

    const erro = validarLinhaMve(
      {
        obraId: l.obraId,
        servicoExecutadoId: l.servicoExecutadoId,
        equipeId: l.equipeId ?? null,
        medicaoInicio: inicios[i] ?? 0,
        medicaoTermino: l.medicaoTermino,
        chapa: l.chapa ?? null,
        hInicio: l.hInicio,
        hFim: l.hFim,
      },
      {
        papel,
        dia,
        projetoCmve: obra.projetoCmve,
        configs: ctx.configs,
        servico: paraServicoParte(servicoRow),
        hodometroTransferenciaNoDia: ctx.dia.hodometroTransferenciaNoDia,
        hodometroTransferenciaDiaSeguinte: i === p.linhas.length - 1 ? ctx.dia.hodometroTransferenciaDiaSeguinte : null,
      },
    )[0]
    if (erro) return recusa(422, erro.code, `Linha ${i + 1}: ${erro.mensagem}`, { ...extra, campo: erro.campo })

    // §1.6 — chefe do projeto da obra na data; se o projeto não tem chefe na data, o chefe do cadastro do
    // equipamento, como o SIGA web grava. Só sem nenhum dos dois o lançamento é recusado.
    if (!chefePorObra.has(l.obraId)) {
      chefePorObra.set(l.obraId, (await getChefeObraNaData(l.obraId, dt)) ?? (await getChefeAtualDoMve(ctx.mve.id)))
    }
    const chefe = chefePorObra.get(l.obraId) ?? null
    if (!chefe) {
      return recusa(422, 'OBRA_SEM_CHEFE', `A obra selecionada não possue chefe de equipe vinculado, no dia ${dia}`, { ...extra, campo: 'obra' })
    }
    chefeLinha = chefe

    // Item de contrato da linha: o do projeto da obra (ou o da central de máquinas), entre os vigentes no dia
    const escolha = escolherItemDeContrato('MVE', itensDoDia, {
      projetoId: obra.projetoId,
      projetoCmve: obra.projetoCmve,
      servicoId: l.servicoExecutadoId,
    })
    if (!escolha) return recusa(422, 'SEM_CONTRATO_NA_DATA', `Não existe nenhum contrato vigente na data ${dataBR(dt)}`, extra)
    if (escolha.aviso) avisos.push(`Linha ${i + 1}: ${escolha.aviso}`)

    const transferenciaId = transferenciaIdParaInsercao(sessao.admin, ctx.transferencia?.id ?? null)
    preparadas.push({
      linhaId: l.id,
      papel,
      contrato: contratoDaLinha(escolha),
      input: {
        mveId: ctx.mve.id,
        contratoItemId: escolha.item.contratoItemId,
        obraId: l.obraId,
        ficha: ctx.mve.apresentarFicha && l.ficha ? l.ficha.trim().slice(0, 10) : null,
        chefeEquipeId: chefe.id,
        chefeEquipeNome: chefe.nome,
        transferenciaId,
        transferenciaInsercaoId: transferenciaId,
        servicoExecutadoId: l.servicoExecutadoId,
        dtMovimentacao: dt,
        medicaoInicio: Math.trunc(inicios[i] ?? 0),
        medicaoTermino: formulario === 'MVE' ? Math.trunc(l.medicaoTermino) : l.medicaoTermino,
        chapa: normalizarChapa(l.chapa),
        equipeId: l.equipeId ?? null,
        hInicio: l.hInicio,
        hFim: l.hFim,
        observacao: l.observacao ? removerAcento(l.observacao.trim()) || null : null,
        cadastradorNome: sessao.nome,
      },
    })
  }
  return { linhas: preparadas, chefe: chefeLinha!, horimetroInicial: formulario === 'P' ? null : inicio0, avisos }
}

/** Grava as linhas do dia na ordem, calculando km_real com a linha anterior (A.8) já dentro da transação. */
export async function gravarLinhasMve(
  conn: Connection,
  ctx: ContextoMve,
  linhas: LinhaPreparada[],
  insert: (conn: Connection, d: MvtMveInsertInput) => Promise<number>,
): Promise<Array<{ linhaId: string; sigaMveId: number; kmReal: number }>> {
  const out: Array<{ linhaId: string; sigaMveId: number; kmReal: number }> = []
  for (const l of linhas) {
    const anterior = ctx.mve.enviaKmRabbot
      ? await getKmRealAnterior(ctx.mve.id, l.input.dtMovimentacao, l.papel === 'PRINCIPAL' ? 'INSERCAO' : 'FRACAO', conn)
      : null
    const kmReal = calcularKmReal(anterior, l.input.medicaoInicio, l.input.medicaoTermino, ctx.mve.enviaKmRabbot)
    const sigaMveId = await insert(conn, { ...l.input, kmReal })
    out.push({ linhaId: l.linhaId, sigaMveId, kmReal })
  }
  return out
}

// ============================================================================
//  Avaliação da inserção — EPP
// ============================================================================

export async function avaliarInsercaoEpp(
  sessao: SessaoParte,
  ctx: ContextoEpp,
  p: LancamentoEppDto,
): Promise<
  | {
      input: EppInsertInput
      chefe: UsuarioResumo
      /** o item de contrato do período, com o preço dele */
      item: ItemContratoRow
      /** os candidatos e o critério, quando havia mais de um item vigente */
      contrato?: ContratoDaLinha
      avisos: string[]
    }
  | { recusa: Recusa }
> {
  const capturada = new Date(p.capturedAt)
  if (Number.isNaN(capturada.getTime())) return recusa(422, 'DATA_INVALIDA', 'Data de captura inválida.')
  const hojeRef = hojeSP(capturada)
  if (mesDe(hojeRef) !== ctx.mes) {
    return recusa(422, 'PERIODO_FORA_DO_MES', 'O período precisa ser do mês em que a parte diária foi capturada.')
  }
  const b = ctx.bloqueios[0]
  if (b) return recusa(b.code === 'SEM_PERMISSAO_METODO' ? 403 : 422, b.code, b.message)
  if (!ctx.podeInserir) {
    return recusa(422, ctx.motivo === 'MEDICAO_GERADA' ? 'MEDICAO_GERADA' : 'NAO_E_DESTINO', ctx.message ?? 'Inserção não permitida.', { motivo: ctx.motivo })
  }

  const obra = await autorizarObraDoModulo(sessao, ctx, p.obraId, { campo: 'obra' })
  if ('recusa' in obra) return obra

  const servicos = await listServicosMveObra(ctx.mve.id, p.obraId)
  const servicoRow = servicos.find((s) => s.id === p.servicoExecutadoId) ?? null

  const erro = validarPeriodoEpp(
    { obraId: p.obraId, servicoExecutadoId: p.servicoExecutadoId, dtInicial: p.dtInicial, dtFinal: p.dtFinal },
    {
      hojeRef,
      existentes: ctx.linhasMes.map((l) => ({ dtInicial: l.dtInicial, dtFinal: l.dtFinal })),
      admin: sessao.admin,
      transferenciaDtUltima: ctx.transferencia?.dt ?? null,
      ultimaDtFinalOutroChefe: ctx.ultimaDtFinalOutroChefe,
      servico: servicoRow ? paraServicoParte(servicoRow) : null,
    },
  )[0]
  if (erro) return recusa(422, erro.code, erro.mensagem, { campo: erro.campo })
  if (!servicoRow) return recusa(422, 'SERVICO_NAO_PERMITIDO', 'O serviço não está disponível para esta MVE e obra.', { campo: 'servico' })

  // §4.5 #2/#3 — contrato EPP vigente nas duas datas e mesmo item. O item é o do projeto da obra do período,
  // escolhido em cada ponta entre os vigentes nela.
  const linhaDoContrato = { projetoId: obra.projetoId, projetoCmve: obra.projetoCmve, servicoId: p.servicoExecutadoId }
  const cIni = escolherItemDeContrato('EPP', itensVigentesNaData(ctx.contratos, p.dtInicial), linhaDoContrato)
  const cFim = escolherItemDeContrato('EPP', itensVigentesNaData(ctx.contratos, p.dtFinal), linhaDoContrato)
  if (!cIni) return recusa(422, 'SEM_CONTRATO_NA_DATA', `Não existe nenhum contrato vigente na data ${dataBR(p.dtInicial)}`, { campo: 'dtInicial' })
  if (!cFim) return recusa(422, 'SEM_CONTRATO_NA_DATA', `Não existe nenhum contrato vigente na data ${dataBR(p.dtFinal)}`, { campo: 'dtFinal' })
  if (cIni.item.contratoItemId !== cFim.item.contratoItemId) {
    return recusa(422, 'CONTRATOS_DIFERENTES_NO_PERIODO', 'MVE possui dois ou mais contratos vigentes no período de medição. Divida o período.', { campo: 'dtFinal' })
  }

  // chefe do projeto da obra na data inicial; sem ele, o chefe do cadastro do equipamento, como no SIGA web
  const chefe = (await getChefeObraNaData(p.obraId, p.dtInicial)) ?? (await getChefeAtualDoMve(ctx.mve.id))
  if (!chefe) {
    return recusa(422, 'OBRA_SEM_CHEFE', `A obra selecionada não possue chefe de equipe vinculado, no período ${dataBR(p.dtInicial)} a ${dataBR(p.dtFinal)}`, { campo: 'obra' })
  }
  const transferenciaId = transferenciaIdParaInsercao(sessao.admin, ctx.transferencia?.id ?? null)
  return {
    chefe,
    item: cIni.item,
    contrato: contratoDaLinha(cIni),
    avisos: cIni.aviso ? [cIni.aviso] : [],
    input: {
      mveId: ctx.mve.id,
      contratoItemId: cIni.item.contratoItemId,
      obraId: p.obraId,
      servicoExecutadoId: p.servicoExecutadoId,
      chefeEquipeId: chefe.id,
      chefeEquipeNome: chefe.nome,
      transferenciaId,
      transferenciaInsercaoId: transferenciaId,
      dtInicial: p.dtInicial,
      dtFinal: p.dtFinal,
      observacao: p.observacao ? removerAcento(p.observacao.trim()) || null : null,
      cadastradorNome: sessao.nome,
    },
  }
}

/** Mantém a assinatura de contarLancamentosOutroChefeNoDia disponível para diagnósticos. */
export { contarLancamentosOutroChefeNoDia }
