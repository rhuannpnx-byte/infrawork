import { type ReactNode, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireRole } from '@/components/layout/RequireRole'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Carregando, ErroConsulta, Vazio } from '@/components/ui/estado'
import { Secao } from '@/components/ui/secao'
import { Select } from '@/components/ui/select'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { formatDateTimeShort } from '@/lib/format/date'
import {
  DESCRICAO_NIVEL,
  MODULOS_PERMISSAO,
  ROTULO_MODULO,
  ROTULO_NIVEL,
  type ModuloPermissao,
  type NivelPermissao
} from '@/lib/permissoes'
import { usePermissoesEmpresa, useSalvarPermissoes } from '@/features/gerencial/permissoes/hooks'
import {
  PERFIS_MATRIZ,
  ROTULO_PERFIL_MATRIZ,
  celula,
  celulasParaSalvar,
  chaveCelula,
  descreverMudanca,
  foraDoPadrao,
  mudancas,
  rascunhoDaMatriz,
  rascunhoPadrao,
  type CelulaPermissao,
  type MatrizPermissoes,
  type PerfilMatriz,
  type Rascunho
} from '@/features/gerencial/permissoes/matriz'

/**
 * Permissões por perfil da empresa: o nível do Engenheiro e do Apoio em cada módulo. Vale no menu, nas telas, no
 * banco, no app de campo e no MCP. O Administrador fica no máximo; Cliente e Apontador não mudam.
 */
export function GerencialPermissoesPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm']} pageTitle="Permissões">
      <Inner />
    </RequireRole>
  )
}

function Inner(): ReactNode {
  const empresaId = useCurrentScope().empresaId
  const { data, isLoading, error, refetch } = usePermissoesEmpresa(empresaId)

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Permissões"
        subtitle="O que cada perfil faz em cada módulo, nesta empresa."
      />
      <div className="flex-1 space-y-5 overflow-auto p-5">
        {!empresaId ? (
          <Vazio>Escolha a empresa no alto da tela para ver as permissões dela.</Vazio>
        ) : isLoading ? (
          <Carregando />
        ) : error || !data ? (
          <ErroConsulta erro={error} oQue="as permissões" aoTentar={() => void refetch()} />
        ) : (
          <Matriz key={empresaId} matriz={data} />
        )}
      </div>
    </div>
  )
}

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

function Matriz({ matriz }: { matriz: MatrizPermissoes }): ReactNode {
  const salvar = useSalvarPermissoes()
  // null = igual ao gravado; vira objeto na primeira escolha
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const atual = rascunho ?? rascunhoDaMatriz(matriz)
  const lista = useMemo(() => mudancas(matriz, atual), [matriz, atual])
  const fora = foraDoPadrao(matriz, atual)
  const ultima = useMemo(() => ultimaAlteracao(matriz.celulas), [matriz.celulas])

  const escolher = (perfil: PerfilMatriz, modulo: ModuloPermissao, nivel: NivelPermissao): void =>
    setRascunho({ ...atual, [chaveCelula(perfil, modulo)]: nivel })

  const gravar = (): void => {
    if (lista.length === 0) return
    salvar.mutate(
      { empresa_id: matriz.empresa_id, celulas: celulasParaSalvar(lista) },
      {
        onSuccess: () => {
          setRascunho(null)
          toast.success(
            lista.length === 1
              ? 'Permissão salva. Já vale; o menu de quem está conectado se ajusta ao voltar para a janela.'
              : `${lista.length} permissões salvas. Já valem; o menu de quem está conectado se ajusta ao voltar para a janela.`
          )
        },
        onError: (e) => void toast.error(`Não foi possível salvar. ${e.message}`)
      }
    )
  }

  return (
    <>
      <Secao
        titulo="Por perfil"
        nota={
          ultima
            ? `Última alteração: ${ultima.nome ?? 'sem nome'}, ${formatDateTimeShort(ultima.em)}.`
            : 'A empresa segue o padrão do sistema.'
        }
        acoes={
          <Button
            variant="secondary"
            size="sm"
            disabled={fora === 0 || salvar.isPending}
            title={fora === 0 ? 'Tudo já está no padrão do sistema.' : undefined}
            onClick={() => setRascunho(rascunhoPadrao(matriz))}
          >
            Restaurar o padrão
          </Button>
        }
        semRecuo
      >
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Permissões por perfil e módulo"
        >
          <table className="w-full min-w-[760px] text-sm" data-sem-ajuste>
            <thead className="border-y border-border bg-bg-elevated">
              <tr className={CAB}>
                <th scope="col" className="w-40 px-4 py-2 text-left font-semibold">
                  Módulo
                </th>
                {PERFIS_MATRIZ.map((p) => (
                  <th key={p} scope="col" className="px-3 py-2 text-left font-semibold">
                    {ROTULO_PERFIL_MATRIZ[p]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODULOS_PERMISSAO.map((modulo) => (
                <tr key={modulo} className="border-b border-border last:border-b-0">
                  <th scope="row" className="px-4 py-3 text-left align-top font-semibold text-text">
                    {ROTULO_MODULO[modulo]}
                  </th>
                  {PERFIS_MATRIZ.map((perfil) => {
                    const c = celula(matriz, perfil, modulo)
                    if (!c) return <td key={perfil} />
                    return (
                      <td key={perfil} className="px-3 py-3 align-top">
                        {c.editavel ? (
                          <CelulaEditavel
                            celula={c}
                            niveis={matriz.niveis[modulo]}
                            nivel={atual[chaveCelula(perfil, modulo)] ?? c.nivel}
                            desabilitada={salvar.isPending}
                            aoEscolher={(n) => escolher(perfil, modulo, n)}
                          />
                        ) : (
                          <CelulaFixa celula={c} />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-1.5 border-t border-border px-4 py-3 text-sm text-text-muted">
          <p>
            O <span className="font-semibold text-text">Administrador</span> fica sempre no máximo,
            para a empresa não ficar sem quem configure.{' '}
            <span className="font-semibold text-text">Cliente</span> consulta o Acompanhamento das
            obras liberadas para ele, sem lançar.{' '}
            <span className="font-semibold text-text">Apontador</span> lança pelo app de campo nas
            obras em que foi liberado. Esses dois perfis não se configuram.
          </p>
          <p>
            &quot;Sem acesso&quot; tira o módulo do menu e recusa as gravações dele, na tela, no app
            de campo e no MCP. Não esconde valores que outro módulo mostra, como o Acompanhamento em
            R$.
          </p>
        </div>
      </Secao>

      <Secao
        titulo="O que muda ao salvar"
        nota={lista.length === 0 ? 'Nada mudou.' : undefined}
        acoes={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={lista.length === 0 || salvar.isPending}
              title={lista.length === 0 ? 'Não há alteração para descartar.' : undefined}
              onClick={() => setRascunho(null)}
            >
              Descartar
            </Button>
            <Button
              size="sm"
              disabled={lista.length === 0 || salvar.isPending}
              title={
                lista.length === 0
                  ? 'Escolha um nível diferente do gravado para salvar.'
                  : salvar.isPending
                    ? 'Salvando…'
                    : undefined
              }
              onClick={gravar}
            >
              {salvar.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </>
        }
      >
        {lista.length > 0 ? (
          <ul className="space-y-1 text-sm text-text" aria-live="polite">
            {lista.map((m) => (
              <li key={chaveCelula(m.perfil, m.modulo)}>{descreverMudanca(m)}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">
            Escolha o nível na tabela acima; a alteração só vale depois de salvar.
          </p>
        )}
      </Secao>
    </>
  )
}

function CelulaEditavel({
  celula: c,
  niveis,
  nivel,
  desabilitada,
  aoEscolher
}: {
  celula: CelulaPermissao
  niveis: NivelPermissao[]
  nivel: NivelPermissao
  desabilitada: boolean
  aoEscolher: (n: NivelPermissao) => void
}): ReactNode {
  const id = `perm-${c.perfil}-${c.modulo}`
  const alterada = nivel !== c.nivel
  return (
    <div className="max-w-64 space-y-1.5">
      <Select
        id={id}
        aria-label={`${ROTULO_PERFIL_MATRIZ[c.perfil]} em ${ROTULO_MODULO[c.modulo]}`}
        aria-describedby={`${id}-desc`}
        value={nivel}
        disabled={desabilitada}
        title={desabilitada ? 'Aguarde: salvando as permissões.' : undefined}
        onChange={(e) => aoEscolher(e.target.value as NivelPermissao)}
      >
        {niveis.map((n) => (
          <option key={n} value={n}>
            {ROTULO_NIVEL[n]}
          </option>
        ))}
      </Select>
      <p id={`${id}-desc`} className="text-xs leading-snug text-text-muted">
        {DESCRICAO_NIVEL[c.modulo][nivel] ?? ''}
      </p>
      {alterada || nivel !== c.padrao ? (
        <div className="flex flex-wrap gap-1">
          {alterada ? <Badge variant="accent">Não salvo</Badge> : null}
          {nivel !== c.padrao ? (
            <Badge variant="outline">Padrão: {ROTULO_NIVEL[c.padrao]}</Badge>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function CelulaFixa({ celula: c }: { celula: CelulaPermissao }): ReactNode {
  return (
    <div className="max-w-64 space-y-1">
      <p className="font-medium text-text">{ROTULO_NIVEL[c.nivel]}</p>
      {c.perfil === 'apoio' ? (
        <p className="text-xs leading-snug text-text-muted">O Apoio não entra no Gerencial.</p>
      ) : null}
    </div>
  )
}

function ultimaAlteracao(celulas: CelulaPermissao[]): { nome: string | null; em: string } | null {
  let r: { nome: string | null; em: string } | null = null
  for (const c of celulas) {
    if (c.alterado_em && (!r || c.alterado_em > r.em))
      r = { nome: c.alterado_por, em: c.alterado_em }
  }
  return r
}
