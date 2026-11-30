import type {
  BaseDoPacotePd,
  ContratoDoPacote,
  DetalheDoEquipamento,
  LinhaMveDoPacote,
  MveDoPacote,
  PeriodoEppDoPacote,
  SessaoDoPacote,
} from './pacoteParteDiaria'
import {
  bloquearMovimentacaoMve,
  calcularHorimetroSugerido,
  classificarModoDia,
  dataBR,
  diasNoMes,
  mensagemBloqueio,
  mesDe,
  primeiroDiaDoMes,
  somarDias,
  ultimoDiaDoMes,
  type ContextoBloqueioMve,
  type LinhaBloqueio,
  type MotivoBloqueio,
  type Perfil,
  type SessaoBloqueio,
} from './parteDiariaRegras'
import type {
  ContextoEpp,
  ContextoMve,
  ContextoParteDiaria,
  ContratoMes,
  LinhaEppSiga,
  LinhaMveSiga,
  ObraParte,
} from './tipos'

/**
 * O contexto de um equipamento numa data, montado NO APARELHO com o pacote guardado: o que o servidor responde em
 * `parte_diaria_contexto` (`carregarContexto`, em `web/supabase/functions/_shared/monito/parte-diaria-contexto.ts`),
 * feito com as mesmas regras (`parteDiariaRegras.ts`, cópia idêntica às de lá) e os dados do detalhe do equipamento.
 * Lógica pura; o roteiro `web/scripts/siga-local/pacotes-teste.mjs` confere que os dois dão o mesmo resultado.
 *
 * O contexto vale para qualquer data a partir da véspera da data do pacote: hoje, amanhã, a virada do mês. O que o
 * pacote só sabe do mês dele (medição gerada, aviso de contrato de outro tipo, períodos de pequeno porte) não é
 * levado para outro mês. Os contratos vêm até o fim do mês seguinte ao do pacote (`base.contratosAte`): depois disso
 * o aparelho não sabe se há contrato e pede para atualizar as listas. O servidor confere tudo de novo no envio.
 */

// As frases são as do servidor (parte-diaria-contexto.ts): a tela mostra a mesma mensagem com rede e sem ela.
const SEM_PERMISSAO: Record<'MVE' | 'EPP', string> = {
  MVE: 'Seu usuário não tem permissão para lançar parte diária no SIGA: falta a permissão Inserir, Editar ou Clonar da tela MVE. Peça ao administrador do SIGA.',
  EPP: 'Seu usuário não tem permissão para lançar pequeno porte no SIGA: falta a permissão Inserir ou Clonar da tela Equipamento pequeno porte. Peça ao administrador do SIGA.',
}

export interface PedidoDeContexto {
  base: BaseDoPacotePd
  mve: MveDoPacote
  detalhe: DetalheDoEquipamento
  /** a data do lançamento */
  dt: string
  /** hoje, no fuso de São Paulo */
  hoje: string
}

/** Os itens de contrato que encostam no mês de `dt`, do menor número para o maior. */
function contratosDoMes(contratos: ContratoDoPacote[], dt: string): ContratoDoPacote[] {
  const ini = primeiroDiaDoMes(dt)
  const fim = ultimoDiaDoMes(dt)
  return contratos.filter(
    (c) => c.dtInicio != null && c.dtFinal != null && c.dtInicio <= fim && c.dtFinal >= ini,
  )
}

const comoContrato = (
  c: ContratoDoPacote,
  dtInicio: string | null,
  dtFinal: string | null,
): ContratoMes => ({
  contratoItemId: c.contratoItemId,
  garantia: c.garantia,
  pup: c.pup,
  formularioMedicao: c.formularioMedicao,
  unidade: c.unidade,
  dtInicio,
  dtFinal,
})

/** O contrato "do mês": o item de menor número que encosta no mês, com a vigência de todos (a menor e a maior data). */
function contratoDoMes(doMes: ContratoDoPacote[]): ContratoMes | null {
  const primeiro = doMes[0]
  if (!primeiro) return null
  const inicios = doMes.map((c) => c.dtInicio ?? '').sort()
  const finais = doMes.map((c) => c.dtFinal ?? '').sort()
  return comoContrato(primeiro, inicios[0] ?? null, finais[finais.length - 1] ?? null)
}

/**
 * As obras oferecidas: as do chefe da sessão; para o administrador, as do chefe responsável pelo equipamento (destino
 * da última transferência, senão o da lista, senão o do cadastro). Dentro do projeto ligado, o chefe tem todas as
 * obras do pacote ou nenhuma.
 */
function obrasDoEquipamento(p: PedidoDeContexto, sessao: SessaoDoPacote): ObraParte[] {
  const { base, mve, detalhe } = p
  const responsavel =
    detalhe.transferencia?.destinoId ?? mve.chefeEquipeListaId ?? mve.chefeEquipeCadastralId
  const chefe = sessao.chefeSessaoId ?? responsavel
  return chefe == null || base.chefesDoProjeto.includes(chefe) ? base.obras : []
}

const comoBloqueio = (l: LinhaMveDoPacote): LinhaBloqueio => ({
  data: l.dt,
  transferenciaId: l.transferenciaId,
  medicaoGerada: l.medicaoGerada ? 'S' : 'N',
  chefeEquipeId: l.chefeEquipeId,
})

const linhaDaTela = (l: LinhaMveDoPacote): LinhaMveSiga => ({
  sigaMveId: l.sigaMveId,
  dt: l.dt,
  obraId: l.obraId,
  obraCodigo: l.obraCodigo,
  servicoId: l.servicoId,
  servicoNome: l.servicoNome,
  servicoGrupoId: l.servicoGrupoId,
  inicio: l.inicio,
  termino: l.termino,
  chapa: l.chapa,
  equipeId: l.equipeId,
  hInicio: l.hInicio,
  hFim: l.hFim,
})

const periodoDaTela = (l: PeriodoEppDoPacote): LinhaEppSiga => ({
  sigaEppId: l.sigaEppId,
  obraId: l.obraId,
  obraCodigo: l.obraCodigo,
  servicoId: l.servicoId,
  servicoNome: l.servicoNome,
  dtInicial: l.dtInicial,
  dtFinal: l.dtFinal,
  valor: l.valor,
  isento: l.isento,
  pup: l.pup,
})

/** A transferência ativa de maior número entre as que passam no filtro. */
function maiorTransferencia<T extends { id: number }>(lista: T[]): T | null {
  return lista.reduce<T | null>((a, t) => (a == null || t.id > a.id ? t : a), null)
}

/**
 * Monta o contexto. null quando o usuário não lança no módulo do equipamento (aí quem explica é a lista, com a
 * recusa do SIGA).
 */
export function montarContextoLocal(p: PedidoDeContexto): ContextoParteDiaria | null {
  const { base, mve, detalhe, dt, hoje } = p
  const modulo = mve.tipo === 'E' ? 'EPP' : 'MVE'
  const sessao = base.sessoes[modulo]
  if (!sessao) return null
  const noMesDoPacote = mesDe(dt) === mesDe(base.dt)
  const doMes = contratosDoMes(detalhe.contratos, dt)
  const contratoMes = contratoDoMes(doMes)
  const t = detalhe.transferencia

  const bloqueios: { code: string; message: string }[] = []
  const permitido = modulo === 'MVE' ? sessao.permissoes.inserirMve : sessao.permissoes.inserirEpp
  if (!permitido) bloqueios.push({ code: 'SEM_PERMISSAO_METODO', message: SEM_PERMISSAO[modulo] })
  if (!contratoMes) {
    // depois da janela de contratos do pacote o aparelho não sabe se há contrato: diz isso, em vez da frase do SIGA
    bloqueios.push(
      base.contratosAte != null && dt > base.contratosAte
        ? {
            code: 'LISTAS_NAO_COBREM_A_DATA',
            message: `As listas guardadas no aparelho trazem os contratos até ${dataBR(base.contratosAte)}. Conecte-se à internet para atualizar as listas e lançar esta data.`,
          }
        : { code: 'SEM_CONTRATO_NO_MES', message: 'Não existe nenhum contrato nesta data de vigência!' },
    )
  }
  // a medição gerada que a lista diz é a do mês do pacote
  if (mve.medicaoGerada && noMesDoPacote) {
    bloqueios.push({ code: 'MEDICAO_GERADA', message: 'A medição do mês já foi gerada.' })
  }

  const comum = {
    modo: base.modo,
    hoje,
    dt,
    mes: mesDe(dt),
    diasNoMes: diasNoMes(Number(dt.slice(0, 4)), Number(dt.slice(5, 7))),
    sessao: {
      usuarioId: sessao.usuarioId,
      perfil: sessao.perfil,
      admin: sessao.admin,
      chefeSessaoId: sessao.chefeSessaoId,
    },
    mve,
    contratoMes,
    contratos: doMes.map((c) => ({
      contratoItemId: c.contratoItemId,
      projetoId: c.projetoId,
      projetoCmve: c.projetoCmve,
      servicoId: c.servicoId,
      dtInicio: c.dtInicio,
      dtFinal: c.dtFinal,
      pup: c.pup,
    })),
    transferencia: t ? { id: t.id, dt: t.dt } : null,
    obras: obrasDoEquipamento(p, sessao),
    avisos: noMesDoPacote ? detalhe.avisos : [],
    bloqueios,
  }
  return modulo === 'MVE' ? contextoMve(p, sessao, comum) : contextoEpp(p, sessao, comum)
}

type Comum = Omit<ContextoMve, 'tipo' | 'configs' | 'linhasMes' | 'dia'>

function contextoMve(p: PedidoDeContexto, sessao: SessaoDoPacote, comum: Comum): ContextoMve {
  const { base, mve, detalhe, dt, hoje } = p
  const t = detalhe.transferencia
  const chefeSessao = sessao.chefeSessaoId
  const linhas = detalhe.linhas
  const ctxB: ContextoBloqueioMve = {
    mveId: mve.id,
    mveChefeEquipeId: mve.chefeEquipeListaId,
    ultimaTransferenciaId: t?.id ?? null,
    transferenciaDtUltima: t?.dt ?? null,
    destinoId: t?.destinoId ?? null,
    origemId: t?.origemId ?? null,
    origemDt: t?.origemDt ?? null,
    origemAnteriorId: t?.origemAnteriorId ?? null,
    origemAnteriorDt: t?.origemAnteriorDt ?? null,
    contratoDtInicio: comum.contratoMes?.dtInicio ?? null,
    contratoDtFinal: comum.contratoMes?.dtFinal ?? null,
  }
  const sB: SessaoBloqueio = {
    perfil: (sessao.perfil ?? 'CE') as Perfil,
    usuarioId: sessao.usuarioId ?? 0,
    chefeEquipeId: sessao.perfil === 'SU' ? chefeSessao : null,
  }
  const linhasHoje = linhas.filter((l) => l.dt === dt)
  const deOutroChefe =
    chefeSessao == null ? 0 : linhasHoje.filter((l) => l.chefeEquipeId !== chefeSessao).length
  const principal = linhasHoje[0]
  const bloqueio = bloquearMovimentacaoMve(
    sB,
    ctxB,
    principal
      ? comoBloqueio(principal)
      : { data: dt, transferenciaId: null, medicaoGerada: null, chefeEquipeId: null },
    deOutroChefe,
    hoje,
  )

  let modo: ContextoMve['dia']['modo'] = linhasHoje.length > 0 ? 'FRACOES' : 'DIA_NOVO'
  let motivo: MotivoBloqueio | null = null
  let message: string | null = null
  if (bloqueio.bloqueado) {
    modo = 'BLOQUEADO'
    motivo = bloqueio.motivo
    message = mensagemBloqueio(bloqueio.motivo, dt)
  } else if (modo === 'FRACOES') {
    const m = classificarModoDia({
      modo: 'FRACOES',
      dt,
      linhasHoje: linhasHoje.map(comoBloqueio),
      chefeSessaoId: chefeSessao,
      admin: sessao.admin,
      ultimoDtChefe: detalhe.ultimoDtChefe,
    })
    if (!m.ok) {
      modo = 'BLOQUEADO'
      motivo = 'OUTRO_CHEFE'
      message = m.message
    }
  }

  // o contrato "do dia": o item de menor número vigente na data
  const noDia = detalhe.contratos.find(
    (c) => c.dtInicio != null && c.dtFinal != null && c.dtInicio <= dt && dt <= c.dtFinal,
  )
  const contratoDia = noDia ? comoContrato(noDia, noDia.dtInicio, noDia.dtFinal) : null
  const bloqueios = [...comum.bloqueios]
  if (comum.contratoMes && !contratoDia) {
    bloqueios.push({
      code: 'SEM_CONTRATO_NA_DATA',
      message: `Não existe nenhum contrato vigente na data ${dataBR(dt)}`,
    })
  }

  // horímetro inicial: o maior entre o último término até a data e o hodômetro da última transferência ativa
  const ativas = detalhe.transferenciasRecentes
  const ultimaLinha = [...linhas].reverse().find((l) => l.dt <= dt)
  const comHodometro = maiorTransferencia([
    ...(detalhe.hodometroBase ? [detalhe.hodometroBase] : []),
    ...ativas
      .filter((x) => x.dt <= dt && (x.hodometro ?? 0) > 0)
      .map((x) => ({ id: x.id, hodometro: x.hodometro ?? 0 })),
  ])
  const horimetroSugerido = comum.contratoMes
    ? calcularHorimetroSugerido({
        ultimoTermino: ultimaLinha?.termino ?? null,
        hodometroTransferencia: comHodometro?.hodometro ?? null,
        primeiroHorimetro: mve.primeiroHorimetro,
        formularioMedicao: comum.contratoMes.formularioMedicao,
      })
    : null
  const amanha = somarDias(dt, 1)

  return {
    ...comum,
    bloqueios,
    tipo: 'MVE',
    configs: base.configs,
    // as últimas linhas que o aparelho conhece até a data (a próxima herda da mais recente)
    linhasMes: linhas.filter((l) => l.dt <= dt).map(linhaDaTela),
    dia: {
      modo,
      motivo,
      message,
      linhasHoje: linhasHoje.map(linhaDaTela),
      horimetroSugerido,
      contratoDia,
      hodometroTransferenciaNoDia:
        maiorTransferencia(ativas.filter((x) => x.dt === dt))?.hodometro ?? null,
      hodometroTransferenciaDiaSeguinte:
        maiorTransferencia(ativas.filter((x) => x.dt === amanha))?.hodometro ?? null,
    },
  }
}

function contextoEpp(p: PedidoDeContexto, sessao: SessaoDoPacote, comum: Comum): ContextoEpp {
  const { base, detalhe, dt } = p
  const t = detalhe.transferencia
  const chefeSessao = sessao.chefeSessaoId
  // os períodos que o pacote tem são os do mês dele; em outro mês o aparelho não conhece nenhum
  const periodos = mesDe(dt) === mesDe(base.dt) ? detalhe.periodos : []
  const algumaGerada = periodos.some((l) => l.medicaoGerada)
  const deOutroChefe =
    chefeSessao == null
      ? []
      : periodos.filter((l) => l.chefeEquipeId != null && l.chefeEquipeId !== chefeSessao)
  let podeInserir = comum.bloqueios.length === 0
  let motivo: MotivoBloqueio | null = null
  let message: string | null = null
  if (podeInserir && algumaGerada) {
    podeInserir = false
    motivo = 'MEDICAO_GERADA'
    message = 'Existe período com medição gerada neste mês; não é possível inserir.'
  } else if (podeInserir && !sessao.admin && t && t.destinoId !== chefeSessao) {
    podeInserir = false
    motivo = 'OUTRO_CHEFE'
    message = 'A MVE foi transferida para outro chefe de equipe.'
  } else if (!podeInserir) {
    message = comum.bloqueios[0]?.message ?? null
  }
  return {
    ...comum,
    tipo: 'EPP',
    linhasMes: periodos.map(periodoDaTela),
    valorRealizadoMes: periodos.reduce((a, l) => a + l.valor, 0),
    podeInserir,
    motivo,
    message,
    ultimaDtFinalOutroChefe: deOutroChefe.reduce<string | null>(
      (a, l) => (a == null || l.dtFinal > a ? l.dtFinal : a),
      null,
    ),
  }
}
