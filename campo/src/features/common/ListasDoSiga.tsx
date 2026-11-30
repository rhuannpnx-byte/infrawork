import { quandoGuardado } from '@/core/offline/pacotes'
import type { SituacaoDasListas } from '@/core/offline/usePacotes'

/**
 * Situação das listas do SIGA de um módulo (Carreteiro ou Parte Diária), no pé da lista do módulo: se o aparelho já
 * tem as listas para trabalhar sem sinal, de quando elas são e, quando faltam, o que fazer. As listas ficam no
 * aparelho (`core/offline`) e são baixadas sozinhas; aqui só se diz a verdade sobre elas.
 */
export function ListasDoSiga({
  listas,
  itens,
}: {
  listas: SituacaoDasListas
  /** o que o pacote guardado tem, para a frase ("58 caminhões de 3 obras") */
  itens?: string | null
}) {
  if (listas.lendo) return null
  const quando = listas.guardadoEm != null ? quandoGuardado(listas.guardadoEm) : null
  return (
    <div className="space-y-1 text-xs text-on-surface-dim" data-testid="listas-do-siga">
      {!listas.tem && listas.baixando && <p>Baixando as listas do SIGA para usar sem sinal…</p>}
      {!listas.tem && !listas.baixando && !listas.recusa && (
        <p className="text-warn">
          As listas do SIGA ainda não estão neste aparelho. Conecte-se à internet para baixá-las:
          sem elas não dá para começar um lançamento.
        </p>
      )}
      {listas.tem && listas.deHoje && (
        <p>
          Pronto para usar sem sinal: {itens ? `${itens}, ` : ''}listas do SIGA guardadas em{' '}
          {quando}.
        </p>
      )}
      {listas.tem && !listas.deHoje && (
        <p className="text-warn">
          Usando as listas do SIGA guardadas em {quando}
          {itens ? ` (${itens})` : ''}. Dá para lançar: o SIGA confere tudo no envio.
        </p>
      )}
      {listas.tem && listas.baixando && <p>Atualizando as listas do SIGA…</p>}
    </div>
  )
}
