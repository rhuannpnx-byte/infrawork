import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/core/db/dexie'
import { hojeSP } from '@/features/parteDiariaSiga/parteDiariaRegras'
import type { ModuloPacote, PacoteEstado } from './pacotes'
import { INTERVALO, sincronizarPacotes, usePacotesAndamento } from './pacotesSync'
import { situacaoDoEstado, type SituacaoDasListas } from './prontidao'

export type { SituacaoDasListas }

/**
 * Leituras reativas dos pacotes do SIGA guardados no aparelho (`pacotes.ts`). As telas dos módulos leem SEMPRE
 * daqui: não há consulta ao SIGA para abrir um seletor. Quando o pacote é trocado por um mais novo, a tela se
 * atualiza sozinha.
 */

/** Uma parte do pacote. `undefined` enquanto lê; `null` quando não há. `ativo: false` não lê (parte grande). */
export function useParteDoPacote<T>(
  obraId: string | null | undefined,
  modulo: ModuloPacote,
  parte: string | null | undefined,
  ativo = true,
): T | null | undefined {
  return useLiveQuery(async (): Promise<T | null> => {
    if (!obraId || !parte || !ativo) return null
    const row = await db.pacote_siga.get([obraId, modulo, parte])
    return row ? (row.valor as T) : null
  }, [obraId, modulo, parte, ativo])
}

/** Estado do pacote. `undefined` enquanto lê; `null` quando o pacote nunca foi baixado nem tentado. */
export function useEstadoDoPacote(
  obraId: string | null | undefined,
  modulo: ModuloPacote,
): PacoteEstado | null | undefined {
  return useLiveQuery(async (): Promise<PacoteEstado | null> => {
    if (!obraId) return null
    return (await db.pacote_estado.get([obraId, modulo])) ?? null
  }, [obraId, modulo])
}

/** Os estados de todos os pacotes guardados (para a tela que mostra o que está no aparelho). */
export function useEstadosDosPacotes(): PacoteEstado[] | undefined {
  return useLiveQuery(() => db.pacote_estado.toArray(), [])
}

/** O pacote deste módulo nesta obra está sendo baixado (ou na fila desta rodada)? */
export function useBaixando(obraId: string | null | undefined, modulo: ModuloPacote): boolean {
  return usePacotesAndamento(
    (s) => s.rodando && s.fila.some((a) => a.obraId === obraId && a.modulo === modulo),
  )
}

export function useSituacaoDasListas(
  obraId: string | null | undefined,
  modulo: ModuloPacote,
): SituacaoDasListas {
  const estado = useEstadoDoPacote(obraId, modulo)
  const baixando = useBaixando(obraId, modulo)
  return situacaoDoEstado(estado, baixando, hojeSP())
}

/**
 * Ao abrir um módulo, com rede: baixa o pacote se ele ainda não existe e renova o que tem mais de 15 minutos. Sem
 * rede não faz nada (as telas usam o que está guardado).
 */
export function useRenovarAoAbrir(
  obraId: string | null | undefined,
  modulo: ModuloPacote,
  ativo: boolean,
): void {
  useEffect(() => {
    if (!obraId || !ativo) return
    void sincronizarPacotes({
      obraId,
      modulos: [modulo],
      idadeMaximaMs: INTERVALO.aoAbrirOModulo,
      motivo: `abriu ${modulo}`,
    })
  }, [obraId, modulo, ativo])
}
