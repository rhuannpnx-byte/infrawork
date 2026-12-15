// Biblioteca de equipes (0117): a faixa que avisa que a pessoa está na biblioteca, com a volta para a obra, e o guarda
// das telas que a biblioteca não tem (planilha, aditivos, indireto, cronograma, acompanhamento).
import type { ReactNode } from 'react'
import { ArrowLeft, LibraryBig } from 'lucide-react'
import { EmptyState } from '@/components/layout/EmptyState'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useAuthStore } from '@/stores/auth-store'
import { useObraStore } from '@/stores/obra-store'
import { podeDescartarTudo } from '@/stores/alteracoes-nao-salvas'
import { sairDaBiblioteca, usePodeEditarBiblioteca } from '../hooks/biblioteca'

/** Nome da obra de onde a pessoa veio (para o botão de volta), se ainda estiver na lista dela. */
function useObraDeVolta(): { id: string; nome: string } | null {
  const id = useObraStore((s) => s.obraAntesDaBiblioteca)
  const obras = useAuthStore((s) => s.obras)
  const o = id ? obras.find((x) => x.id === id) : undefined
  return o ? { id: o.id, nome: o.nome } : null
}

async function voltar(): Promise<void> {
  if (!(await podeDescartarTudo())) return
  sairDaBiblioteca()
}

/** Faixa no topo das telas do Orçamento quando a obra do escopo é a biblioteca. */
export function FaixaBiblioteca(): ReactNode {
  const { ehBiblioteca } = useCurrentScope()
  const podeEditar = usePodeEditarBiblioteca()
  const deVolta = useObraDeVolta()
  if (!ehBiblioteca) return null
  return (
    <div
      role="status"
      className="mx-5 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-text"
    >
      <LibraryBig size={14} aria-hidden className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1 basis-64">
        <strong className="font-semibold">Biblioteca de equipes da empresa.</strong>{' '}
        {podeEditar
          ? 'O que mudar aqui vale para as próximas obras que trouxerem a equipe; as obras que já trouxeram não mudam.'
          : 'Só o administrador da empresa edita a biblioteca. Para usar uma equipe, traga-a para a obra em Composições.'}
      </span>
      <button
        type="button"
        className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded font-semibold text-accent underline underline-offset-2 hover:text-accent-hover hover:no-underline"
        onClick={() => void voltar()}
      >
        <ArrowLeft size={14} aria-hidden />
        {deVolta ? `Voltar para a obra ${deVolta.nome}` : 'Sair da biblioteca'}
      </button>
    </div>
  )
}

/** Layout do Orçamento: na biblioteca, a faixa fica acima da tela; na obra comum, nada muda. */
export function ComFaixaBiblioteca({ children }: { children: ReactNode }): ReactNode {
  const { ehBiblioteca } = useCurrentScope()
  if (!ehBiblioteca) return <>{children}</>
  return (
    <div className="flex flex-col h-full">
      <FaixaBiblioteca />
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  )
}

/**
 * Guarda das telas que a biblioteca não tem. Na obra comum, mostra a tela; na biblioteca, explica e leva para as
 * Composições ou de volta para a obra.
 */
export function ForaDaBiblioteca({
  titulo,
  children
}: {
  /** Título da tela, para o cabeçalho do aviso. */
  titulo?: string
  children: ReactNode
}): ReactNode {
  const { ehBiblioteca } = useCurrentScope()
  const deVolta = useObraDeVolta()
  if (!ehBiblioteca) return <>{children}</>
  return (
    <div className="flex flex-col h-full">
      {titulo ? <PageHeader title={titulo} /> : null}
      <div className="flex-1 flex items-center justify-center">
        <EmptyState
          icon="library-big"
          title="Esta tela não existe na biblioteca"
          description="A biblioteca de equipes guarda só recursos, serviços e composições. Planilha, cronograma e acompanhamento ficam nas obras."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="secondary"
                onClick={() => navigateActiveTab('/orcamento/composicoes')}
              >
                Ir para Composições
              </Button>
              <Button onClick={() => void voltar()}>
                {deVolta ? `Voltar para a obra ${deVolta.nome}` : 'Sair da biblioteca'}
              </Button>
            </div>
          }
        />
      </div>
    </div>
  )
}
