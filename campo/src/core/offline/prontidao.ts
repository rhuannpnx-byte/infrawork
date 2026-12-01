import type { CatCatalogo, CatEixo } from '@/core/db/entities'
import { locaisComEixo, precisaDosEixos } from '@/lib/frentes'
import { NOME_DO_MODULO, moduloLigado, type ModuloPacote, type PacoteEstado } from './pacotes'

/**
 * A obra está pronta para trabalhar sem internet? Lógica pura, para a tela inicial dizer a verdade.
 *
 * O que os cartões de uma obra precisam: o catálogo geral dela (Produção, Viagens e Fotos), na obra que usa o km
 * pela posição do celular (a conserva) o eixo de cada local com traçado e, na obra ligada ao SIGA, o pacote de cada
 * módulo do SIGA que está ligado ou em simulação (Carreteiro e Parte Diária). "Funciona sem sinal" só vale com TUDO
 * isso guardado no aparelho. Um eixo guardado de versão anterior continua valendo (como o pacote antigo) até o novo
 * chegar.
 */

/** O que as telas de um módulo precisam saber sobre as listas do SIGA guardadas. */
export interface SituacaoDasListas {
  /** ainda lendo do aparelho */
  lendo: boolean
  /** há um pacote guardado */
  tem: boolean
  baixando: boolean
  /** quando o pacote guardado foi baixado */
  guardadoEm: number | null
  /** a data a que o pacote guardado se refere */
  dataRef: string | null
  /** o pacote guardado é de hoje */
  deHoje: boolean
  /** o servidor recusou a última tentativa de baixar (usuário sem vínculo com o SIGA, sem permissão…) */
  recusa: string | null
  /** a última tentativa de baixar falhou por falta de rede (ou servidor fora) */
  semRede: boolean
}

/** `estado`: undefined = ainda lendo; null = o pacote nunca foi baixado nem tentado. */
export function situacaoDoEstado(
  estado: PacoteEstado | null | undefined,
  baixando: boolean,
  hoje: string,
): SituacaoDasListas {
  return {
    lendo: estado === undefined,
    tem: estado?.baixadoEm != null,
    baixando,
    guardadoEm: estado?.baixadoEm ?? null,
    dataRef: estado?.dataRef ?? null,
    deHoje: estado?.baixadoEm != null && estado.dataRef === hoje,
    recusa: estado?.erro?.tipo === 'recusa' ? estado.erro.mensagem : null,
    semRede: estado?.erro?.tipo === 'rede',
  }
}

export type ChaveDaPeca = 'catalogo' | 'eixos' | ModuloPacote

export interface PecaDaObra {
  chave: ChaveDaPeca
  /** para a frase "falta baixar …" */
  nome: string
  /** quando foi guardada; null = ainda não está no aparelho */
  guardadoEm: number | null
  baixando: boolean
  /** por que não está (o servidor recusou); null quando é só falta de rede ou ainda não tentou */
  motivo: string | null
}

export interface ProntidaoDaObra {
  /** pronto = tudo guardado; baixando = falta algo e o download está em curso; faltando = falta e não está baixando */
  situacao: 'pronto' | 'baixando' | 'faltando'
  pecas: PecaDaObra[]
  /** a mais antiga das peças guardadas: é de quando são os dados */
  desde: number | null
  /** algo já guardado está sendo renovado agora */
  atualizando: boolean
}

const NOME_DA_PECA: Record<ModuloPacote, string> = {
  carreteiro: 'as listas do Carreteiro',
  parte_diaria: 'as listas da Parte Diária',
}

export function prontidaoDaObra(p: {
  /** null = ainda não baixado; undefined = lendo do aparelho */
  catalogo: CatCatalogo | null | undefined
  estados: PacoteEstado[]
  /** o catálogo está sendo baixado agora */
  baixandoCatalogo: boolean
  /** o pacote do módulo está sendo baixado agora (ou na fila desta rodada) */
  baixando: (modulo: ModuloPacote) => boolean
  /** os eixos guardados no aparelho (de todas as obras; vale o da obra do catálogo) */
  eixos?: Pick<CatEixo, 'obraId' | 'trechoId' | 'fetchedAt'>[]
}): ProntidaoDaObra {
  const { catalogo } = p
  const pecas: PecaDaObra[] = [
    {
      chave: 'catalogo',
      nome: 'os dados da obra',
      guardadoEm: catalogo?.fetchedAt ?? null,
      baixando: p.baixandoCatalogo,
      motivo: null,
    },
  ]
  if (catalogo && precisaDosEixos(catalogo)) {
    // o eixo de cada local com traçado (o km pela posição do celular)
    const locais = locaisComEixo(catalogo)
    if (locais.length) {
      const guardados = (p.eixos ?? []).filter((e) => e.obraId === catalogo.obraId)
      const deCada = locais.map((l) => guardados.find((e) => e.trechoId === l.id)?.fetchedAt ?? null)
      pecas.push({
        chave: 'eixos',
        nome: locais.length === 1 ? 'o eixo da rodovia' : 'os eixos das rodovias',
        guardadoEm: deCada.some((x) => x == null) ? null : Math.min(...(deCada as number[])),
        baixando: p.baixandoCatalogo,
        motivo: null,
      })
    }
  }
  if (catalogo) {
    for (const modulo of ['carreteiro', 'parte_diaria'] as const) {
      // módulo desligado na obra (ou obra que não é do SIGA): não faz parte do que ela precisa
      if (!moduloLigado(catalogo, modulo)) continue
      const estado = p.estados.find((e) => e.obraId === catalogo.obraId && e.modulo === modulo)
      pecas.push({
        chave: modulo,
        nome: NOME_DA_PECA[modulo],
        guardadoEm: estado?.baixadoEm ?? null,
        baixando: p.baixando(modulo),
        motivo:
          estado?.erro?.tipo === 'recusa'
            ? `${NOME_DO_MODULO[modulo]}: ${estado.erro.mensagem}`
            : null,
      })
    }
  }
  const faltam = pecas.filter((x) => x.guardadoEm == null)
  const guardadas = pecas.filter((x) => x.guardadoEm != null)
  return {
    situacao:
      faltam.length === 0 ? 'pronto' : faltam.some((x) => x.baixando) ? 'baixando' : 'faltando',
    pecas,
    desde: guardadas.length ? Math.min(...guardadas.map((x) => x.guardadoEm as number)) : null,
    atualizando: guardadas.some((x) => x.baixando),
  }
}
