// Portado do Monito Mobile (backend/src/carreteiro/cabecalho.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou só o encanamento (imports e conexão).
/**
 * Regras de cabeçalho da ficha de carreteiro (seção 6.1–6.7 do
 * APP-CARRETEIRO-ALINHAMENTO-SIGA.md). Usadas pelo `POST /sync/carreteiro`
 * (para no primeiro bloqueio) e pelo `GET /carreteiro/precheck` (lista todos).
 */
import { listMvesParteDiaria } from './siga-parte-diaria-db.ts';
import { primeiroDiaDoMes, ultimoDiaDoMes } from './parte-diaria-regras.ts';
import {
  getAcessoUsuario,
  getChefeAtualDoMve,
  getChefeObraNaData,
  getChefeVinculadoAoSuporte,
  getDiasRetroativoLancamento,
  getObraResumo,
  getUltimaTransferenciaMve,
  listMvesDoChefeNaData,
  listServicosContratoMve,
  mveTemContratoVigente,
  mveTemMedicaoGerada,
  temPermissaoInibirRetroativo,
  userHasProjeto,
  type ObraResumo,
  type UsuarioResumo,
} from './siga-db.ts';
import { bloqueadoPorTransferencia, dataBR, hojeSP } from './carreteiro-regras.ts';

export interface Recusa {
  status: number;
  code: string;
  message: string;
}

/** 6.1 — obra existe e o usuário tem acesso ao projeto dela. */
export async function autorizarObra(
  user: { sub: number; projetos: number[] },
  obraId: number,
): Promise<{ obra: ObraResumo } | { recusa: Recusa }> {
  const obra = await getObraResumo(obraId);
  if (obra == null) {
    return { recusa: { status: 404, code: 'OBRA_NAO_ENCONTRADA', message: `Obra ${obraId} não encontrada.` } };
  }
  const cachedOk = user.projetos.length === 0 || user.projetos.includes(obra.projetoId);
  const dbOk = await userHasProjeto(user.sub, obra.projetoId);
  if (!cachedOk || !dbOk) {
    return {
      recusa: {
        status: 403,
        code: 'PROJETO_NAO_AUTORIZADO',
        message: `Sem permissão para projeto ${obra.projetoId}.`,
      },
    };
  }
  return { obra };
}

export interface AvaliacaoCabecalho {
  ehAdmin: boolean;
  chefe: UsuarioResumo | null;
  /** Valor para carreteiro_transferencia_id / _insercao_id. */
  transferenciaId: number | null;
  bloqueios: Recusa[];
  avisos: string[];
}

/** Soma dias a uma data 'YYYY-MM-DD' (negativo subtrai). */
function somarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) + dias * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

/**
 * 6.2–6.7. Admin (tp_acesso AS/AC) pula 6.4, 6.5 e 6.6, como no SIGA.
 * `capturedAt` é a referência do prazo retroativo (decisão (b) do documento:
 * quem lançou offline dentro do prazo não é punido pela demora do envio).
 */
export async function avaliarCabecalho(input: {
  usuarioId: number;
  obraId: number;
  mveId: number;
  dt: string;
  capturedAt?: string | null;
  pararNoPrimeiro: boolean;
  /**
   * Frota própria (MVE `mve_tp != 'C'`, "M+C" no mês): a viagem é filha da linha
   * do dia da Parte Diária. Caminhão vem da lista M+C do chefe; medição gerada e
   * transferência são as DA LINHA (conferidas ao anexar), não as do carreteiro.
   * O prazo retroativo continua sendo o do Carreteiro, como no web.
   */
  proprio?: boolean;
}): Promise<AvaliacaoCabecalho> {
  const { usuarioId, obraId, mveId, dt } = input;
  const res: AvaliacaoCabecalho = { ehAdmin: false, chefe: null, transferenciaId: null, bloqueios: [], avisos: [] };
  const bloquear = (status: number, code: string, message: string) => {
    res.bloqueios.push({ status, code, message });
    return input.pararNoPrimeiro;
  };
  const semPermissao = `Você não possui permissão para inserir movimentação no dia ${dataBR(dt)}.`;

  // 6.2 Chefe: histórico do projeto da obra na data; senão, chefe atual do caminhão.
  res.chefe = (await getChefeObraNaData(obraId, dt)) ?? (await getChefeAtualDoMve(mveId));
  if (res.chefe == null) {
    if (
      bloquear(422, 'CHEFE_EQUIPE_INVALIDO', `A obra selecionada não possue chefe de equipe vinculado, no dia ${dataBR(dt)}`)
    ) {
      return res;
    }
  }

  // 6.3 Caminhão vinculado ao chefe (transferência) e com contrato 'C' na data.
  if (res.chefe != null) {
    const mves = input.proprio
      ? await listMvesParteDiaria(res.chefe.id, primeiroDiaDoMes(dt), ultimoDiaDoMes(dt), { mveId, tipos: ['M+C'] })
      : await listMvesDoChefeNaData(res.chefe.id, dt, mveId);
    if (
      mves.length === 0 &&
      bloquear(
        422,
        'MVE_SEM_CONTRATO_OU_PERMISSAO',
        'A MVE não possui contrato deste período ou o chefe não possui permissão para acessar esta máquina neste período.',
      )
    ) {
      return res;
    }
  }

  const acesso = await getAcessoUsuario(usuarioId);
  res.ehAdmin = acesso != null && (acesso.tpAcesso === 'AS' || acesso.tpAcesso === 'AC');

  if (res.ehAdmin) {
    res.transferenciaId = 2; // mesmo valor que o SIGA web grava para admin
  } else {
    // 6.4 Medição do mês já gerada
    if (
      !input.proprio &&
      (await mveTemMedicaoGerada(mveId, dt)) &&
      bloquear(422, 'MEDICAO_GERADA', `${semPermissao} A medição do mês já foi gerada.`)
    ) {
      return res;
    }

    // 6.5 Transferência — "chefe da sessão" conforme o perfil
    let chefeSessao = res.chefe?.id ?? null;
    if (acesso?.tpAcesso === 'CE') chefeSessao = usuarioId;
    else if (acesso?.tpAcesso === 'SU') chefeSessao = (await getChefeVinculadoAoSuporte(usuarioId)) ?? chefeSessao;
    const ult = await getUltimaTransferenciaMve(mveId);
    res.transferenciaId = ult?.id ?? null;
    if (
      !input.proprio &&
      chefeSessao != null &&
      bloqueadoPorTransferencia(dt, ult, chefeSessao) &&
      bloquear(422, 'BLOQUEIO_TRANSFERENCIA', semPermissao)
    ) {
      return res;
    }

    // 6.6 Prazo retroativo — só CE/SU sem a permissão de inibir
    if (acesso != null && (acesso.tpAcesso === 'CE' || acesso.tpAcesso === 'SU')) {
      const dias = await getDiasRetroativoLancamento();
      if (dias != null && !(await temPermissaoInibirRetroativo(usuarioId, acesso.empresaId))) {
        const referencia = input.capturedAt ? hojeSP(new Date(input.capturedAt)) : hojeSP();
        if (
          dt < somarDias(referencia, -dias) &&
          bloquear(
            422,
            'PRAZO_RETROATIVO',
            `Você possui ${dias} dias de prazo para realizar seus lançamentos das movimentações. Contate o administrador!`,
          )
        ) {
          return res;
        }
      }
    }
  }

  // 6.7 Vigência do contrato do cabeçalho (vale também para admin)
  if (
    !(await mveTemContratoVigente(mveId, dt)) &&
    bloquear(422, 'FORA_VIGENCIA_CONTRATO', 'O período de lançamento está fora do período de vigência do contrato')
  ) {
    return res;
  }

  return res;
}

/** Aviso do SIGA quando o mesmo serviço tem mais de um item de contrato vigente. */
export async function avisosContratoDuplicado(mveId: number, dt: string): Promise<string[]> {
  const itens = await listServicosContratoMve(mveId, dt);
  const porServico = new Map<number, { nome: string; qtd: number }>();
  for (const i of itens) {
    const atual = porServico.get(i.servicoExecutadoId);
    if (atual) atual.qtd += 1;
    else porServico.set(i.servicoExecutadoId, { nome: i.nome, qtd: 1 });
  }
  return Array.from(porServico.values())
    .filter((s) => s.qtd > 1)
    .map((s) => `Existem mais de um item de contrato ativos para o serviço ${s.nome}`);
}
