import { useEffect, useId } from 'react'
import { useAbaAtual } from '@/app/tab-context'
import {
  abaLiberada,
  alteracoesDaAba,
  confirmarDescarte,
  desmarcarAlteracao,
  liberarAba,
  marcarAlteracao
} from '@/stores/alteracoes-nao-salvas'

/**
 * Marca a tela (ou o diálogo) como tendo alteração não salva enquanto `sujo` for verdadeiro. Com isso, navegar
 * para outra página da aba, fechar a aba, trocar de obra, sair da conta, voltar do navegador e fechar a janela
 * perguntam antes. `rotulo` (com o artigo: "a composição") entra na pergunta: "Há alterações não salvas na composição".
 */
export function useAlteracaoNaoSalva(sujo: boolean, rotulo: string): void {
  const aba = useAbaAtual()
  const chave = useId()
  const abaId = aba?.id ?? null
  const router = aba?.router ?? null

  useEffect(() => {
    if (!sujo) return
    marcarAlteracao(chave, abaId, rotulo)
    return () => desmarcarAlteracao(chave)
  }, [sujo, rotulo, abaId, chave])

  useEffect(() => {
    if (!sujo || !abaId || !router) return
    return router.history.block({
      enableBeforeUnload: false,
      // verdadeiro = bloqueia. Mudar só a busca da mesma página (filtros na URL) não perde nada.
      blockerFn: async ({ currentLocation, nextLocation }) => {
        if (currentLocation.pathname === nextLocation.pathname) return false
        if (abaLiberada(abaId)) return false
        const ok = await confirmarDescarte(alteracoesDaAba(abaId))
        if (ok) liberarAba(abaId)
        return !ok
      }
    })
  }, [sujo, abaId, router])
}
