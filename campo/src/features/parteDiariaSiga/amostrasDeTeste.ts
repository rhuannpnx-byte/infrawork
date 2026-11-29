import {
  normalizarEstado,
  type LinhaMveDraft,
  type ParteDiariaSigaState,
} from './parteDiariaSigaStore'
import type { ContextoEpp, ContextoMve, MveParte, ObraParte, ServicoParteDto } from './tipos'

/** Amostras para os testes da Parte Diária (só os testes importam este arquivo). */

export const DIA = '2026-11-29'

export const obraSiga: ObraParte = {
  id: 77,
  codigo: '6508-R',
  nome: 'Lote 1',
  projetoId: 12,
  projetoCmve: false,
}

export const servico: ServicoParteDto = {
  id: 901,
  nome: 'Escavação de vala',
  isento: false,
  grupoId: 1,
  grupoNome: 'Produção',
  inativo: false,
}

/** Serviço de parada (grupo de manutenção): a diferença tem de ser zero. */
export const servicoParada: ServicoParteDto = {
  id: 950,
  nome: 'Manutenção mecânica',
  isento: true,
  grupoId: 4,
  grupoNome: 'Manutenção e mecânica',
  inativo: false,
}

export const maquina: MveParte = {
  id: 501,
  prefixo: 'EH-501',
  marca: 'Cat',
  modelo: '320',
  subgrupo: 'Escavadeira',
  tipo: 'M',
  mveTp: 'M',
  medicaoGerada: false,
  qtdMovimentacao: 3,
}

export const pequenoPorte: MveParte = {
  id: 601,
  prefixo: 'EP-601',
  marca: 'Wacker',
  modelo: 'Placa',
  subgrupo: 'Compactador',
  tipo: 'E',
  mveTp: 'E',
  medicaoGerada: false,
  qtdMovimentacao: 1,
}

const sessao = { usuarioId: 9, perfil: 'CE', admin: false, chefeSessaoId: 9 }

export function contextoMve(
  p: Partial<ContextoMve> = {},
  dia: Partial<ContextoMve['dia']> = {},
): ContextoMve {
  return {
    tipo: 'MVE',
    modo: 'ligada',
    hoje: DIA,
    dt: DIA,
    mes: DIA.slice(0, 7),
    diasNoMes: 30,
    sessao,
    mve: maquina,
    contratoMes: {
      contratoItemId: 1,
      garantia: null,
      pup: null,
      formularioMedicao: 'MVE',
      unidade: 'h',
      dtInicio: '2026-01-01',
      dtFinal: '2026-12-31',
    },
    transferencia: null,
    obras: [obraSiga],
    avisos: [],
    bloqueios: [],
    configs: { difKm: null, difHora: null, horaInicioFim: 12, diasRetroativo: null },
    linhasMes: [],
    dia: {
      modo: 'DIA_NOVO',
      motivo: null,
      message: null,
      linhasHoje: [],
      horimetroSugerido: 1200,
      contratoDia: null,
      hodometroTransferenciaNoDia: null,
      hodometroTransferenciaDiaSeguinte: null,
      ...dia,
    },
    ...p,
  }
}

export function contextoEpp(p: Partial<ContextoEpp> = {}): ContextoEpp {
  return {
    tipo: 'EPP',
    modo: 'ligada',
    hoje: DIA,
    dt: DIA,
    mes: DIA.slice(0, 7),
    diasNoMes: 30,
    sessao,
    mve: pequenoPorte,
    contratoMes: {
      contratoItemId: 2,
      garantia: null,
      pup: 3000,
      formularioMedicao: 'MVE',
      unidade: 'mês',
      dtInicio: '2026-01-01',
      dtFinal: '2026-12-31',
    },
    transferencia: null,
    obras: [obraSiga],
    avisos: [],
    bloqueios: [],
    linhasMes: [],
    valorRealizadoMes: 0,
    podeInserir: true,
    motivo: null,
    message: null,
    ultimaDtFinalOutroChefe: null,
    ...p,
  }
}

let seq = 0
const proximo = (): string => String((seq += 1)).padStart(3, '0')

export function linha(p: Partial<LinhaMveDraft> = {}): LinhaMveDraft {
  return {
    id: `linha-${proximo()}`,
    obraId: obraSiga.id,
    obraNome: '6508-R · Lote 1',
    projetoCmve: false,
    servico,
    equipeId: 31,
    equipeNome: 'Equipe de terraplenagem',
    encarregadoId: null,
    encarregadoNome: null,
    medicaoTermino: 1208,
    chapa: null,
    hInicio: '07:00',
    hFim: '15:00',
    observacao: null,
    ...p,
  }
}

/** Lançamento do dia de uma máquina, com uma linha principal válida (1200 → 1208). */
export function lancamentoMve(p: Partial<ParteDiariaSigaState> = {}): ParteDiariaSigaState {
  return normalizarEstado({
    id: `pd-${proximo()}`,
    obraId: 'obra-1',
    obraCodigo: '6.508',
    dt: DIA,
    mveId: maquina.id,
    mvePrefixo: maquina.prefixo,
    mveDescricao: 'Cat · 320',
    mveTipo: 'M',
    mveTp: 'M',
    contexto: contextoMve(),
    contextoFonte: 'live',
    linhas: [linha()],
    ...p,
  })
}

/** Período de um equipamento de pequeno porte, válido (dias 1 a 10 do mês). */
export function lancamentoEpp(p: Partial<ParteDiariaSigaState> = {}): ParteDiariaSigaState {
  return normalizarEstado({
    id: `pd-${proximo()}`,
    obraId: 'obra-1',
    obraCodigo: '6.508',
    dt: DIA,
    mveId: pequenoPorte.id,
    mvePrefixo: pequenoPorte.prefixo,
    mveDescricao: 'Wacker · Placa',
    mveTipo: 'E',
    mveTp: 'E',
    contexto: contextoEpp(),
    contextoFonte: 'live',
    epp: {
      obraId: obraSiga.id,
      obraNome: '6508-R · Lote 1',
      servico,
      dtInicial: '2026-11-01',
      dtFinal: '2026-11-10',
      observacao: null,
    },
    ...p,
  })
}
