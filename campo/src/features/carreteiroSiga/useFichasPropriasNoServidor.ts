import { useEffect, useState } from 'react'
import { consultarFichasProprias } from './carreteiroSigaRepo'
import type { FichasPropriasNoServidor } from './tipos'

/**
 * Fichas de frota própria que já saíram do aparelho e ainda não entraram no SIGA: o servidor guarda cada uma até
 * existir a parte diária daquele caminhão naquele dia, e grava sozinho. Ao abrir a lista do módulo o app pergunta
 * ao servidor como elas estão (ele tenta gravar antes de responder) e acerta as do aparelho.
 *
 * `null` enquanto não há resposta (ou sem rede): a tela mostra o que o aparelho sabe. `consultar: false` não
 * pergunta (módulo desligado e nada esperando: não há o que o servidor dizer).
 */
export function useFichasPropriasNoServidor(
  obraId: string | null | undefined,
  consultar: boolean,
): FichasPropriasNoServidor | null {
  const [dados, setDados] = useState<{ obraId: string; servidor: FichasPropriasNoServidor } | null>(
    null,
  )

  useEffect(() => {
    if (!obraId || !consultar) return
    let vivo = true
    void consultarFichasProprias(obraId).then((servidor) => {
      if (vivo && servidor) setDados({ obraId, servidor })
    })
    return () => {
      vivo = false
    }
  }, [obraId, consultar])

  // a resposta é da obra em que foi pedida: trocou de obra, não vale mais
  return dados && dados.obraId === obraId ? dados.servidor : null
}
