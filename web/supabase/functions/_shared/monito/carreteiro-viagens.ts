// Portado do Monito Mobile (backend/src/carreteiro/viagens.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou o encanamento (imports e conexão) e, para
// ficar igual ao SIGA web:
//  - em serviço com a cubagem travada (`servico_executado_bloqueio_cubagem = 'S'`) o volume gravado é a capacidade
//    de carga do caminhão da ficha, seja o que for que o app mandou; caminhão sem capacidade no cadastro é recusado;
//  - o DT fixo que não foi informado é gravado NULL, não 0,00 (a conta é a mesma: vazio vale zero);
//  - na ficha sem NF a viagem pode levar o equipamento de carga (`equipamentoCargaId`), conferido contra a lista
//    que o SIGA web oferece (o cadastro de MVE ativo); em branco, e sempre na ficha com NF, a coluna vai NULL.
/**
 * Preparação das viagens de carreteiro — comum aos dois caminhos do SIGA:
 *  - terceiro: viagens filhas de uma ficha em `mvt_carreteiro`;
 *  - frota própria: viagens filhas da linha do dia em `mvt_mve`
 *    (ver CARRETEIRO-PROPRIO-X-TERCEIRO.md).
 *
 * As tabelas, as validações de campo, o contrato (forma 'C' do serviço na data)
 * e a fórmula são os mesmos; só o "pai" muda. Aqui ficam os passos 6.8–6.10 do
 * sync + normalização e cálculo, sem tocar no banco de escrita.
 */
import type { ViagemCarreteiroDto } from './carreteiro-schema.ts';
import {
  POSICOES_U,
  arredondarParaGravar,
  calcularViagem,
  concretoDivergente,
  dataBR,
  dec,
  normalizarViagem,
  validarViagem,
  type CtxRegras,
  type ResultadoCalculo,
  type SN,
  type ViagemRegra,
  vazio,
  volumeTravado,
} from './carreteiro-regras.ts';
import {
  getCapacidadeCargaMve,
  getDepositosLocaisDescarga,
  getOrigensLocaisCarga,
  getServicosRegra,
  listEquipamentosDeCarga,
  listServicosContratoMve,
  type ServicoContratoRow,
  type ViagemGravar,
} from './siga-db.ts';

export interface RecusaViagens {
  status: number;
  code: string;
  message: string;
  extra: { viagemId?: string; campo?: string };
}

export interface ViagensPreparadas {
  fichaConcreto: SN;
  gravar: ViagemGravar[];
  calculos: ResultadoCalculo[];
}

export async function prepararViagens(input: {
  tipo: 'R' | 'U';
  mveId: number;
  dt: string;
  viagens: ViagemCarreteiroDto[];
}): Promise<ViagensPreparadas | { recusa: RecusaViagens }> {
  const { tipo, mveId, dt, viagens } = input;
  const recusa = (status: number, code: string, message: string, extra: RecusaViagens['extra'] = {}) => ({
    recusa: { status, code, message, extra },
  });

  // 6.8 Concreto igual em todas as viagens. A flag da ficha é a das viagens;
  // outboxes antigos mandavam fichaConcreto='N' fixo, então não confiamos nela.
  const fichaConcreto: SN = viagens[0]?.concreto ?? 'N';
  const divergente = concretoDivergente(fichaConcreto, viagens);
  if (divergente >= 0) {
    return recusa(422, 'FICHA_CONCRETO_MISTA', 'Todas as viagens da ficha precisam ser com NF ou todas sem NF.', {
      viagemId: viagens[divergente]?.id,
    });
  }

  // 6.9 Validação de cada viagem com catálogos lidos do banco. A capacidade é a do caminhão da ficha (no terceiro,
  // o do cabeçalho; na frota própria, o da linha do dia): é o `mve_id` que o formulário do SIGA web usa.
  const [servicos, origens, depositos, capacidadeCarga] = await Promise.all([
    getServicosRegra(viagens.map((v) => v.servicoExecutadoId)),
    getOrigensLocaisCarga(viagens.map((v) => v.localCargaId ?? null)),
    getDepositosLocaisDescarga(tipo, viagens.map((v) => v.localDescargaId ?? null)),
    getCapacidadeCargaMve(mveId),
  ]);
  const ctx: CtxRegras = {
    servico: (id) => (id == null ? null : servicos.get(id)),
    localCarga: (id) => (id == null ? null : { origem: origens.get(id) ?? null }),
    localDescarga: (id) => (id == null ? null : { deposito: depositos.get(id) ?? null }),
    capacidadeCarga,
  };
  const regras = viagens.map((v) => paraViagemRegra(v, tipo));
  for (const [i, v] of regras.entries()) {
    const erro = validarViagem(tipo, v, ctx)[0];
    if (erro) {
      return recusa(422, 'VIAGEM_INVALIDA', `Viagem ${i + 1}: ${erro.mensagem}`, { viagemId: viagens[i]?.id, campo: erro.campo });
    }
  }

  // Equipamento de carga (só na ficha sem NF, opcional): tem de estar na lista que o SIGA web ofereceria, que é o
  // cadastro de MVE ativo e não excluído. Na ficha com NF o campo não existe lá, e o que vier é ignorado.
  const comEquipamento = fichaConcreto === 'N' ? viagens.filter((v) => v.equipamentoCargaId != null) : [];
  if (comEquipamento.length > 0) {
    const oferecidos = new Set((await listEquipamentosDeCarga(comEquipamento.map((v) => v.equipamentoCargaId!))).map((e) => e.id));
    const fora = viagens.findIndex((v) => fichaConcreto === 'N' && v.equipamentoCargaId != null && !oferecidos.has(v.equipamentoCargaId));
    if (fora >= 0) {
      return recusa(
        422,
        'EQUIPAMENTO_CARGA_INVALIDO',
        `Viagem ${fora + 1}: o equipamento de carga informado não está ativo no cadastro de equipamentos do SIGA. Escolha outro ou deixe em branco.`,
        { viagemId: viagens[fora]?.id, campo: 'equipamentoCarga' },
      );
    }
  }

  // 6.10 Contrato de cada serviço (o contratoItemId do app é ignorado)
  const contratos = new Map<number, ServicoContratoRow | null>();
  for (const v of viagens) {
    if (contratos.has(v.servicoExecutadoId)) continue;
    const itens = await listServicosContratoMve(mveId, dt, v.servicoExecutadoId);
    contratos.set(v.servicoExecutadoId, itens[0] ?? null); // maior contrato_item_id
  }
  const semContrato = viagens.findIndex((v) => contratos.get(v.servicoExecutadoId) == null);
  if (semContrato >= 0) {
    return recusa(422, 'SEM_CONTRATO_VIGENTE', `Viagem ${semContrato + 1}: Não existe nenhum contrato vigente na data ${dataBR(dt)}`, {
      viagemId: viagens[semContrato]?.id,
      campo: 'servico',
    });
  }

  // Normalização + cálculo. Em serviço com a cubagem travada a normalização já trocou o volume pela capacidade.
  const calculos: ResultadoCalculo[] = [];
  const gravar: ViagemGravar[] = regras.map((bruta, i) => {
    const v = normalizarViagem(tipo, fichaConcreto, bruta, ctx);
    const contrato = contratos.get(viagens[i]!.servicoExecutadoId)!;
    const calc = calcularViagem(tipo, v, { garantia: contrato.garantia, preco: contrato.precoProdutivo });
    calculos.push(calc);
    return {
      servicoExecutadoId: viagens[i]!.servicoExecutadoId,
      contratoItemId: contrato.contratoItemId,
      localCargaId: v.localCargaId,
      localDescargaId: v.localDescargaId,
      // o equipamento de carga só existe na ficha sem NF (com NF a coluna fica fora do INSERT do SIGA web)
      equipamentoCargaId: fichaConcreto === 'N' ? (viagens[i]!.equipamentoCargaId ?? null) : null,
      concreto: fichaConcreto,
      nf: v.nf,
      volume: dec(v.volume),
      ...(volumeTravado(v.servicoExecutadoId, ctx) ? { volumeTravado: true } : {}),
      cargaHora: v.cargaHora,
      // o SIGA web grava NULL quando o DT fixo não foi informado (na urbana ele é obrigatório e nunca chega vazio)
      cargaDtFixo: vazio(v.cargaDtFixo) ? null : dec(v.cargaDtFixo),
      cargaEstacaOrigem: v.cargaEstacaOrigem,
      cargaChapaApontador: v.cargaChapaApontador,
      descargaHora: v.descargaHora,
      descargaEstacaDescarga: v.descargaEstacaDescarga,
      descargaBairro: v.descargaBairro,
      descargaRua: v.descargaRua,
      descargaLargura: v.descargaLargura,
      descargaComprimento: v.descargaComprimento,
      descargaPosicao: v.descargaPosicao,
      descargaChapaApontador: v.descargaChapaApontador,
      calc: arredondarParaGravar(tipo, calc),
    };
  });
  return { fichaConcreto, gravar, calculos };
}

/** DTO → campos das regras. Posição urbana fora do enum U vira null. */
export function paraViagemRegra(v: ViagemCarreteiroDto, tipo: 'R' | 'U'): ViagemRegra {
  const posicao =
    v.descargaPosicao != null && tipo === 'U' && !(POSICOES_U as readonly string[]).includes(v.descargaPosicao)
      ? null
      : v.descargaPosicao ?? null;
  return {
    servicoExecutadoId: v.servicoExecutadoId,
    localCargaId: v.localCargaId ?? null,
    localDescargaId: v.localDescargaId ?? null,
    cargaHora: v.cargaHora?.trim() || null,
    descargaHora: v.descargaHora?.trim() || null,
    cargaDtFixo: v.cargaDtFixo ?? null,
    cargaEstacaOrigem: v.cargaEstacaOrigem?.trim() || null,
    descargaEstacaDescarga: v.descargaEstacaDescarga?.trim() || null,
    cargaChapaApontador: v.cargaChapaApontador?.trim() || null,
    descargaChapaApontador: v.descargaChapaApontador?.trim() || null,
    descargaBairro: v.descargaBairro?.trim() || null,
    descargaRua: v.descargaRua?.trim() || null,
    descargaLargura: v.descargaLargura ?? null,
    descargaComprimento: v.descargaComprimento ?? null,
    descargaPosicao: posicao,
    volume: v.volume ?? null,
    nf: v.nf?.trim() || null,
    concreto: v.concreto ?? 'N',
    qdeVg: v.qdeVg ?? null,
  };
}
