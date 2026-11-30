// Portado do Monito Mobile (backend/src/carreteiro/proprio.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou só o encanamento (imports e conexão).
// O que mudou do original:
//  - a guarda das fichas que esperam a parte diária não está aqui. No Monito ela fica em arquivos (storage do
//    backend: guardarPendente, listarDoUsuario, processarPendentes); aqui fica em integracao_documento, com o estado
//    'aguardando', e quem a lê e reprocessa é _shared/siga-frota-propria.ts;
//  - `tentarAnexar` foi partida em duas (`avaliarAnexo` e a transação), com as mesmas instruções na mesma ordem: a
//    simulação do InfraWork para depois da primeira metade, sem gravar;
//  - o resultado devolve também as viagens preparadas, que vão para o registro do envio;
//  - `escolherLinha` é exportada, para o teste, e a conta da validade (que lá está dentro de `processarPendentes`)
//    virou `esperaExpirada`;
//  - o número da ficha vem da série da frota própria (o maior `mvt_mve.mve_ficha` da obra no ano, mais um), que não
//    olha as fichas de terceiro: no SIGA as duas numerações não têm relação.
/**
 * Carreteiro de FROTA PRÓPRIA — ver CARRETEIRO-PROPRIO-X-TERCEIRO.md.
 *
 * No SIGA a viagem do caminhão próprio (MVE `mve_tp != 'C'` com contratos de
 * locação + produção no mês, o "M+C") não tem ficha em `mvt_carreteiro`: ela é
 * filha da LINHA DO DIA da Parte Diária (`mvt_mve`), via
 * `carreteiro_*_mvt_mve_id`, e o número da ficha vai em `mve_ficha`. O operador
 * NÃO digita o número: o servidor numera ao anexar, na série da frota própria da
 * obra no ano (`nextCarreteiroFicha`, série `proprio`).
 *
 * No app o operador lança tudo no módulo Carreteiro (decisão 2026-09-21, para
 * não espalhar viagem em dois módulos). Como a linha do dia pode ainda não
 * existir — o apontador lança as viagens durante o dia, o chefe lança a Parte
 * Diária à noite ou no dia seguinte — o servidor:
 *   1. valida a ficha na hora (mesmas regras do terceiro);
 *   2. tenta ANEXAR à linha do dia; se não há linha elegível, GUARDA a ficha
 *      (não no SIGA: nada provisório em tabela de medição);
 *   3. anexa sozinho depois: ao gravar uma Parte Diária pelo app, a cada nova
 *      ficha, e numa varredura periódica (cobre linha lançada no SIGA web).
 */
import type { FichaCarreteiroDto } from './carreteiro-schema.ts'
import { dataBR, valorFicha } from './carreteiro-regras.ts'
import { prepararViagens, type ViagensPreparadas } from './carreteiro-viagens.ts'
import {
  insertViagensRodoviario,
  insertViagensUrbana,
  listLinhasDoDiaParaFicha,
  marcarFichaNaLinha,
  nextCarreteiroFicha,
  withTransaction,
  type LinhaDoDiaParaFicha,
  type ViagemGravar,
} from './siga-db.ts'

const GRUPOS_SEM_VIAGEM = [3, 4] // improdutividade, manutenção-e-mecânica: dia parado não tem viagem
export const VALIDADE_DIAS = 60

/** A ficha guardada há mais de `VALIDADE_DIAS` dias sem a parte diária do dia expirou. */
export function esperaExpirada(recebidaEm: string, agora: number = Date.now()): boolean {
  return agora - Date.parse(recebidaEm) > VALIDADE_DIAS * 86_400_000
}

export interface UsuarioFicha {
  sub: number
  nome: string
}

export type ResultadoAnexo =
  | {
      estado: 'ANEXADA'
      sigaMveId: number
      viagensInseridas: number
      valorFicha: number
      fichaConcreto: 'S' | 'N'
      numeroFicha: string
      viagens: ViagemGravar[]
    }
  | { estado: 'AGUARDANDO'; motivo: string; valorFicha: number; fichaConcreto: 'S' | 'N'; viagens: ViagemGravar[] }
  | { estado: 'IMPOSSIVEL'; status: number; code: string; message: string; extra?: { viagemId?: string; campo?: string } }

/**
 * Número digitado pelo operador (`mve_ficha` char(10); o web usa máscara inteira).
 * Só chega de app antigo (≤ 0.1.11) ou de ficha já guardada — é respeitado; sem
 * ele o servidor numera ao anexar.
 */
export function numeroFichaValido(ficha: string | null | undefined): string | null {
  const s = (ficha ?? '').trim()
  return /^\d{1,10}$/.test(s) ? s : null
}

const tipoDaObra = (tpProjetoId: number | null): 'R' | 'U' | null => (tpProjetoId == null ? null : tpProjetoId === 1 ? 'U' : 'R')

/** Linha que pode receber ESTA ficha: mesma obra (ou mesmo projeto e tipo), serviço produtivo, sem viagens e sem outra ficha. */
export function escolherLinha(
  linhas: LinhaDoDiaParaFicha[],
  ficha: Pick<FichaCarreteiroDto, 'obraId' | 'tipo' | 'dtMovimentacao'>,
  numero: string | null,
): { linha: LinhaDoDiaParaFicha } | { motivo: string } | { gerada: true } {
  if (linhas.length === 0) {
    return { motivo: `A parte diária deste caminhão em ${dataBR(ficha.dtMovimentacao)} ainda não foi lançada.` }
  }
  const daObra = linhas.filter((l) => l.obraId === ficha.obraId)
  const projeto = linhas.find((l) => l.obraId === ficha.obraId)?.projetoId ?? null
  const mesmoProjeto = projeto != null ? linhas.filter((l) => l.projetoId === projeto) : daObra
  const candidatas = (daObra.length > 0 ? daObra : mesmoProjeto).filter((l) => tipoDaObra(l.obraTpProjetoId) === ficha.tipo)
  if (candidatas.length === 0) {
    const obras = [...new Set(linhas.map((l) => l.obraCodigo ?? `obra ${l.obraId}`))].join(', ')
    return { motivo: `A parte diária do dia foi lançada em outra obra (${obras}). As viagens entram quando houver linha na obra desta ficha.` }
  }
  const produtivas = candidatas.filter((l) => l.servicoGrupoId == null || !GRUPOS_SEM_VIAGEM.includes(l.servicoGrupoId))
  if (produtivas.length === 0) {
    return { motivo: 'A linha do dia está como improdutividade/manutenção, que não aceita viagens. Falta uma linha (fração) produtiva.' }
  }
  // Sem número digitado, linha sem viagens que já traz um nº (posto no SIGA web) serve: o nº dela é mantido.
  const livres = produtivas.filter((l) => l.qtdViagens === 0 && (numero == null || l.ficha == null || l.ficha.trim() === '' || l.ficha.trim() === numero))
  if (livres.length === 0) {
    return { motivo: 'As linhas do dia já têm outra ficha de viagens. Falta uma fração para esta ficha.' }
  }
  const abertas = livres.filter((l) => !l.medicaoGerada)
  if (abertas.length === 0) return { gerada: true }
  return { linha: abertas[0]! }
}

export type AvaliacaoAnexo =
  | { estado: 'IMPOSSIVEL'; status: number; code: string; message: string; extra?: { viagemId?: string; campo?: string } }
  | { estado: 'AGUARDANDO'; motivo: string; prep: ViagensPreparadas }
  | { estado: 'LINHA'; linha: LinhaDoDiaParaFicha; numero: string | null; prep: ViagensPreparadas }

/** A primeira metade de `tentarAnexar`: prepara as viagens e escolhe a linha do dia. Não grava nada. */
export async function avaliarAnexo(ficha: FichaCarreteiroDto): Promise<AvaliacaoAnexo> {
  const numero = numeroFichaValido(ficha.ficha)
  const prep = await prepararViagens({ tipo: ficha.tipo, mveId: ficha.mveId, dt: ficha.dtMovimentacao, viagens: ficha.viagens })
  if ('recusa' in prep) return { estado: 'IMPOSSIVEL', ...prep.recusa }

  const escolha = escolherLinha(await listLinhasDoDiaParaFicha(ficha.mveId, ficha.dtMovimentacao), ficha, numero)
  if ('gerada' in escolha) {
    return { estado: 'IMPOSSIVEL', status: 422, code: 'MEDICAO_GERADA', message: `A medição do mês já foi gerada; não é possível incluir viagens em ${dataBR(ficha.dtMovimentacao)}.` }
  }
  if ('motivo' in escolha) return { estado: 'AGUARDANDO', motivo: escolha.motivo, prep }
  return { estado: 'LINHA', linha: escolha.linha, numero, prep }
}

/** Tenta pendurar a ficha na linha do dia. Não grava nada se não houver linha elegível. */
export async function tentarAnexar(ficha: FichaCarreteiroDto, usuario: UsuarioFicha): Promise<ResultadoAnexo> {
  const av = await avaliarAnexo(ficha)
  if (av.estado === 'IMPOSSIVEL') return av
  const { prep } = av
  const total = valorFicha(prep.calculos)
  if (av.estado === 'AGUARDANDO') {
    return { estado: 'AGUARDANDO', motivo: av.motivo, valorFicha: total, fichaConcreto: prep.fichaConcreto, viagens: prep.gravar }
  }
  const numero = av.numero

  const sigaMveId = av.linha.sigaMveId
  const gravado = await withTransaction(async (conn) => {
    // Revalida DENTRO da transação: outra ficha (ou o web) pode ter ocupado a linha.
    const atual = (await listLinhasDoDiaParaFicha(ficha.mveId, ficha.dtMovimentacao, conn, sigaMveId))[0]
    const naLinha = atual?.ficha?.trim() || null
    if (!atual || atual.qtdViagens > 0 || atual.medicaoGerada || (numero != null && naLinha != null && naLinha !== numero)) {
      return null
    }
    // Número: o digitado (app antigo) → o que já está na linha → próximo da série da frota própria da obra no ano.
    const numeroFicha =
      numero ?? naLinha ?? (await nextCarreteiroFicha(conn, atual.obraId ?? ficha.obraId, Number(ficha.dtMovimentacao.slice(0, 4)), 'proprio'))
    await marcarFichaNaLinha(conn, sigaMveId, numeroFicha, prep.fichaConcreto, usuario.nome)
    const viagens =
      ficha.tipo === 'R'
        ? await insertViagensRodoviario(conn, sigaMveId, prep.gravar, usuario.nome, 'mvtMve')
        : await insertViagensUrbana(conn, sigaMveId, prep.gravar, usuario.nome, 'mvtMve')
    return { viagens, numeroFicha }
  })
  if (gravado == null) {
    return {
      estado: 'AGUARDANDO',
      motivo: 'A linha do dia foi ocupada por outra ficha; aguardando outra linha.',
      valorFicha: total,
      fichaConcreto: prep.fichaConcreto,
      viagens: prep.gravar,
    }
  }
  return {
    estado: 'ANEXADA',
    sigaMveId,
    viagensInseridas: gravado.viagens,
    valorFicha: total,
    fichaConcreto: prep.fichaConcreto,
    numeroFicha: gravado.numeroFicha,
    viagens: prep.gravar,
  }
}
