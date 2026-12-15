import { type ReactNode } from 'react'
import { toast } from 'sonner'
import { LibraryBig } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmptyState } from '@/components/layout/EmptyState'
import { Button } from '@/components/ui/button'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { Secao } from '@/components/ui/secao'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { useCpus } from '@/features/orcamento/hooks/cpus'
import { useRecursos } from '@/features/orcamento/hooks/recursos'
import {
  useAbrirBiblioteca,
  useBibliotecaId,
  usePodeEditarBiblioteca
} from '@/features/orcamento/hooks/biblioteca'
import { detalheDoErro } from '@/features/orcamento/lib/erro'
import { podeDescartarTudo } from '@/stores/alteracoes-nao-salvas'

/**
 * Biblioteca de equipes (0117): as composições padrão da empresa. Daqui a pessoa abre a biblioteca (o administrador
 * cria na primeira vez); na obra, a equipe chega por Composições › Trazer da biblioteca.
 */
export function BibliotecaPage(): ReactNode {
  const scope = useCurrentScope()
  const biblioteca = useBibliotecaId()
  const podeEditar = usePodeEditarBiblioteca()
  const abrir = useAbrirBiblioteca()
  const cpusQ = useCpus(biblioteca.id)
  const recursosQ = useRecursos(biblioteca.id)

  const entrar = async (): Promise<void> => {
    if (!(await podeDescartarTudo())) return
    try {
      const id = await abrir.mutateAsync()
      if (!id) {
        toast.error('A empresa ainda não tem biblioteca de equipes.')
        return
      }
      navigateActiveTab('/orcamento/composicoes')
    } catch (e) {
      toast.error(`Não foi possível abrir a biblioteca: ${detalheDoErro(e)}`)
    }
  }

  const cabecalho = (
    <PageHeader
      title="Biblioteca de equipes"
      subtitle="Equipes padrão da empresa, para trazer para as obras e adaptar"
    />
  )

  if (scope.precisaSelecionarEmpresa) {
    return (
      <div className="flex flex-col h-full">
        {cabecalho}
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon="library-big"
            title="Selecione uma empresa"
            description="Cada empresa tem a sua biblioteca de equipes."
          />
        </div>
      </div>
    )
  }

  if (biblioteca.carregando) {
    return (
      <div className="flex flex-col h-full">
        {cabecalho}
        <Carregando />
      </div>
    )
  }

  if (!biblioteca.id) {
    return (
      <div className="flex flex-col h-full">
        {cabecalho}
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon="library-big"
            title="A empresa ainda não tem biblioteca de equipes"
            description={
              podeEditar
                ? 'Monte aqui as equipes que se repetem de obra em obra (por exemplo, terraplenagem com 1 escavadeira e 4 caminhões). Nas obras, elas entram por Composições › Trazer da biblioteca.'
                : 'O administrador da empresa cria a biblioteca e monta as equipes padrão. Depois, elas entram nas obras por Composições › Trazer da biblioteca.'
            }
            action={
              podeEditar ? (
                <Button onClick={() => void entrar()} disabled={abrir.isPending}>
                  <LibraryBig size={14} aria-hidden /> Criar a biblioteca
                </Button>
              ) : undefined
            }
          />
        </div>
      </div>
    )
  }

  const consultas = [cpusQ, recursosQ]
  const comErro = consultas.find((q) => q.error)
  return (
    <div className="flex flex-col h-full">
      {cabecalho}
      <div className="flex-1 overflow-auto p-5 space-y-4">
        {comErro ? (
          <ErroConsulta
            erro={comErro.error}
            oQue="a biblioteca"
            aoTentar={() => consultas.forEach((q) => (q.error ? void q.refetch() : undefined))}
            compacto
          />
        ) : null}
        <FaixaIndicadores rotulo="Conteúdo da biblioteca">
          <Indicador
            rotulo="Equipes (composições)"
            valor={(cpusQ.data ?? []).filter((c) => !!c.servico_id).length.toLocaleString('pt-BR')}
            carregando={cpusQ.isLoading}
          >
            <span>Prontas para trazer para a obra</span>
          </Indicador>
          <Indicador
            rotulo="Recursos"
            valor={(recursosQ.data?.length ?? 0).toLocaleString('pt-BR')}
            carregando={recursosQ.isLoading}
          >
            <span>Mão de obra, equipamentos e materiais com preço de referência</span>
          </Indicador>
        </FaixaIndicadores>
        <Secao
          titulo="Como usar"
          acoes={
            <Button onClick={() => void entrar()} disabled={abrir.isPending}>
              <LibraryBig size={14} aria-hidden /> Abrir a biblioteca
            </Button>
          }
        >
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-text max-w-[75ch]">
            <li>
              {podeEditar
                ? 'Abra a biblioteca e monte as equipes em Composições, como numa obra. Os recursos ficam em Recursos, com o preço de referência.'
                : 'Abra a biblioteca para conferir as equipes. Só o administrador da empresa edita.'}
            </li>
            <li>
              Na obra, em Composições, use{' '}
              <strong className="font-semibold">Trazer da biblioteca</strong>. O recurso que a obra
              já tem, pelo código, fica com o preço da obra; o que falta entra com o preço da
              biblioteca.
            </li>
            <li>
              Depois de trazida, a equipe é da obra: mudar a obra não muda a biblioteca, e
              vice-versa.
            </li>
            {podeEditar ? (
              <li>
                Uma composição pronta numa obra vai para a biblioteca pelo botão{' '}
                <strong className="font-semibold">Enviar para a biblioteca</strong>, no editor da
                composição.
              </li>
            ) : null}
          </ol>
        </Secao>
      </div>
    </div>
  )
}
