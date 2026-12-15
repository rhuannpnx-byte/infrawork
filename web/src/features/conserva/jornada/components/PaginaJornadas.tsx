/**
 * A página "Jornada das equipes" da obra de conserva: num dia, quem abriu a jornada no app (a selfie da equipe e o
 * efetivo lançado, com as faltas sobre o padrão do tipo) e quem não abriu, separando quem trabalhou sem abrir. As
 * equipes ficam agrupadas por encarregado, como no organograma. O efetivo de quem abriu é o que vai ao diário.
 * Quem gere o acompanhamento lança a jornada de quem não abriu e edita ou exclui qualquer uma.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Camera, CircleCheck, ImageOff, MapPin, Plus, TriangleAlert, UserX } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { EstadoConsulta } from '@/components/ui/estado'
import { BarraFiltros, FiltroUnico } from '@/components/ui/filtros'
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { usePermissao } from '@/hooks/usePermissao'
import { hojeLocalISO } from '@/lib/format/local-date'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import {
  FILTRO_VAZIO,
  OPCOES_SITUACAO,
  SEM_ENCARREGADO,
  filtrar,
  opcoesDosFiltros,
  resumoDoDia,
  resumoDoEfetivo,
  situacao,
  textoDasFaltas,
  type EquipeDoDia,
  type FiltroJornadas,
  type FiltroSituacao
} from '../calculo'
import { useJornadasDoDia, useUrlsDasSelfies } from '../hooks'
import { EditorJornada } from './EditorJornada'
import { JornadaAmpliada } from './JornadaAmpliada'
import { SeletorDia } from './SeletorDia'

export function PaginaJornadas(): ReactNode {
  const { obraId, obra } = useCurrentScope()
  const podeEditar = usePermissao('acompanhamento').edita
  const [hoje] = useState(hojeLocalISO)
  const [dia, setDia] = useState(hoje)
  const [filtro, setFiltro] = useState<FiltroJornadas>(FILTRO_VAZIO)
  const [aberta, setAberta] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const consulta = useJornadasDoDia(obraId, dia, dia === hoje)
  const equipes = useMemo(() => consulta.data?.equipes ?? [], [consulta.data])
  const opcoes = useMemo(() => opcoesDosFiltros(equipes), [equipes])
  const visiveis = useMemo(() => filtrar(equipes, filtro), [equipes, filtro])
  const resumo = useMemo(() => resumoDoDia(visiveis), [visiveis])
  const fotos = useMemo(
    () => visiveis.flatMap((e) => (e.jornada?.foto ? [e.jornada.foto] : [])),
    [visiveis]
  )
  const miniaturas = useUrlsDasSelfies(fotos, 'miniatura')
  const grupos = useMemo(() => {
    const m = new Map<string, { titulo: string; equipes: EquipeDoDia[] }>()
    for (const e of visiveis) {
      const k = e.encarregado_id ?? SEM_ENCARREGADO
      const g = m.get(k) ?? { titulo: e.encarregado ?? 'Sem encarregado', equipes: [] }
      g.equipes.push(e)
      m.set(k, g)
    }
    return [...m.entries()]
  }, [visiveis])
  const abertas = useMemo(() => visiveis.filter((e) => e.jornada), [visiveis])
  const indiceAberta = aberta ? abertas.findIndex((e) => e.equipe_id === aberta) : -1
  const filtrando = !!(filtro.encarregado || filtro.tipo || filtro.situacao)
  const emEdicao = editando ? equipes.find((e) => e.equipe_id === editando) : undefined
  const obraRef = obra ? { id: obra.id, empresa_id: obra.empresa_id } : null

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Jornada das equipes"
        subtitle="Efetivo do dia e selfie de cada equipe, lançados no app ou pelo escritório. O efetivo de quem abriu é o que vai ao diário."
        actions={
          <SeletorDia
            dia={dia}
            hoje={hoje}
            aoMudar={(d) => {
              setDia(d)
              setAberta(null)
            }}
          />
        }
      />
      <BarraFiltros aoLimpar={filtrando ? () => setFiltro(FILTRO_VAZIO) : null}>
        <FiltroUnico
          rotulo="Encarregado"
          largura={220}
          opcoes={opcoes.encarregados}
          valor={filtro.encarregado}
          aoMudar={(v) => setFiltro((f) => ({ ...f, encarregado: v }))}
        />
        <FiltroUnico
          rotulo="Tipo de equipe"
          largura={220}
          opcoes={opcoes.tipos}
          valor={filtro.tipo}
          aoMudar={(v) => setFiltro((f) => ({ ...f, tipo: v }))}
        />
        <FiltroUnico
          rotulo="Situação"
          largura={200}
          opcoes={OPCOES_SITUACAO}
          valor={filtro.situacao}
          todos="Todas"
          aoMudar={(v) => setFiltro((f) => ({ ...f, situacao: v as FiltroSituacao | null }))}
        />
      </BarraFiltros>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
        <EstadoConsulta
          consulta={consulta}
          oQue="a jornada das equipes"
          vazio={!visiveis.length}
          textoVazio={
            equipes.length
              ? 'Nenhuma equipe com esses filtros.'
              : 'A obra não tem equipes ativas. Cadastre as equipes no organograma da conserva.'
          }
        >
          <FaixaIndicadores rotulo="Resumo do dia">
            <Indicador
              rotulo="Abriram a jornada"
              valor={`${resumo.abertas} de ${resumo.equipes}`}
              tom={resumo.abertas === resumo.equipes ? 'success' : 'neutro'}
            >
              {resumo.comFaltas ? (
                <span>{contar(resumo.comFaltas, 'com faltas', 'com faltas')}</span>
              ) : null}
            </Indicador>
            <Indicador
              rotulo="Pessoas"
              valor={
                resumo.pessoasPadrao && resumo.pessoas !== resumo.pessoasPadrao
                  ? `${resumo.pessoas} de ${resumo.pessoasPadrao}`
                  : resumo.pessoas
              }
              tom={resumo.pessoas < resumo.pessoasPadrao ? 'warn' : 'neutro'}
            >
              <span>das equipes que abriram</span>
            </Indicador>
            <Indicador
              rotulo="Equipamentos"
              valor={
                resumo.equipamentosPadrao && resumo.equipamentos !== resumo.equipamentosPadrao
                  ? `${resumo.equipamentos} de ${resumo.equipamentosPadrao}`
                  : resumo.equipamentos
              }
              tom={resumo.equipamentos < resumo.equipamentosPadrao ? 'warn' : 'neutro'}
            >
              <span>das equipes que abriram</span>
            </Indicador>
            <Indicador
              rotulo="Sem abertura"
              valor={resumo.semAbertura}
              tom={resumo.trabalhouSemAbrir ? 'warn' : 'neutro'}
            >
              {resumo.trabalhouSemAbrir ? (
                <span>
                  {contar(resumo.trabalhouSemAbrir, 'trabalhou sem abrir', 'trabalharam sem abrir')}
                </span>
              ) : null}
            </Indicador>
          </FaixaIndicadores>

          {grupos.map(([chave, g]) => {
            const abertasNoGrupo = g.equipes.filter((e) => e.jornada).length
            return (
              <section key={chave} aria-label={`Equipes de ${g.titulo}`} className="space-y-2">
                <h2 className="flex items-baseline gap-2 text-sm font-semibold text-text">
                  {g.titulo}
                  <span className="text-xs font-normal text-text-muted">
                    {abertasNoGrupo} de{' '}
                    {contar(g.equipes.length, 'equipe aberta', 'equipes abertas')}
                  </span>
                </h2>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
                  {g.equipes.map((e) => (
                    <li key={e.equipe_id}>
                      <CartaoEquipe
                        equipe={e}
                        url={
                          e.jornada?.foto?.storage_key
                            ? miniaturas.data?.[e.jornada.foto.storage_key]
                            : undefined
                        }
                        carregandoFoto={miniaturas.isLoading}
                        aoAbrir={() => setAberta(e.equipe_id)}
                        aoLancar={podeEditar ? () => setEditando(e.equipe_id) : null}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </EstadoConsulta>
      </div>

      {indiceAberta >= 0 ? (
        <JornadaAmpliada
          equipes={abertas}
          indice={indiceAberta}
          aoMudar={(i) => setAberta(abertas[i]?.equipe_id ?? null)}
          aoFechar={() => setAberta(null)}
          aoEditar={
            podeEditar
              ? (id) => {
                  setAberta(null)
                  setEditando(id)
                }
              : null
          }
        />
      ) : null}

      {emEdicao ? (
        <EditorJornada
          key={`${emEdicao.equipe_id}-${dia}`}
          equipe={emEdicao}
          dia={dia}
          hoje={hoje}
          obra={obraRef}
          aoFechar={() => setEditando(null)}
        />
      ) : null}
    </div>
  )
}

function CartaoEquipe({
  equipe: e,
  url,
  carregandoFoto,
  aoAbrir,
  aoLancar
}: {
  equipe: EquipeDoDia
  url: string | undefined
  carregandoFoto: boolean
  aoAbrir: () => void
  /** quem gere o acompanhamento: lança a jornada de quem não abriu */
  aoLancar: (() => void) | null
}): ReactNode {
  const s = situacao(e)
  const j = e.jornada
  const faltas = textoDasFaltas(e)
  const cabecalho = (
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-text" title={e.nome}>
        {e.nome}
      </p>
      {e.tipo ? <p className="truncate text-xs text-text-muted">{e.tipo}</p> : null}
    </div>
  )

  if (!j)
    return (
      <div
        className={cn(
          'flex h-full flex-col gap-2 rounded border p-3',
          s === 'trabalhou_sem_abrir' ? 'border-warn/50 bg-warn/10' : 'border-border bg-bg-panel'
        )}
        data-situacao={s}
      >
        {cabecalho}
        <div className="flex items-center gap-2 text-sm">
          <UserX
            size={16}
            className={s === 'trabalhou_sem_abrir' ? 'text-warn' : 'text-text-dim'}
          />
          <span
            className={s === 'trabalhou_sem_abrir' ? 'font-medium text-warn' : 'text-text-muted'}
          >
            Não abriu a jornada
          </span>
        </div>
        {s === 'trabalhou_sem_abrir' ? (
          <p className="text-xs text-text-muted">
            {[
              e.lancamentos ? contar(e.lancamentos, 'lançamento', 'lançamentos') : null,
              e.demandas ? contar(e.demandas, 'demanda atendida', 'demandas atendidas') : null
            ]
              .filter(Boolean)
              .join(' · ')}{' '}
            no dia: o diário usa o efetivo padrão
          </p>
        ) : null}
        <p className="mt-auto text-xs text-text-muted">{resumoDoEfetivo(e)}</p>
        {aoLancar ? (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={aoLancar}
            aria-label={`Lançar a jornada de ${e.nome}`}
          >
            <Plus size={14} /> Lançar jornada
          </Button>
        ) : null}
      </div>
    )

  return (
    <button
      type="button"
      onClick={aoAbrir}
      aria-label={`Ver a abertura de jornada de ${e.nome}`}
      className={cn(
        'group flex h-full w-full flex-col overflow-hidden rounded border text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent',
        s === 'completa'
          ? 'border-success/50 bg-success/10 hover:border-success/80'
          : 'border-warn/50 bg-warn/10 hover:border-warn/80'
      )}
      data-situacao={s}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-bg-elevated">
        {url ? (
          <img
            src={url}
            alt={`Selfie de ${e.nome}`}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-text-muted">
            {j.foto ? <Camera size={18} /> : <ImageOff size={18} />}
            {j.foto
              ? carregandoFoto
                ? 'Carregando a selfie…'
                : 'Sem a imagem'
              : j.origem === 'web'
                ? 'Lançada sem foto'
                : 'A selfie ainda não chegou'}
          </div>
        )}
        <span className="tabular absolute left-2 top-2 rounded bg-bg-panel/90 px-1.5 py-0.5 text-xs font-semibold text-text">
          {j.hora}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        {cabecalho}
        <p className="flex items-center gap-1.5 text-sm text-text">
          {s === 'completa' ? (
            <CircleCheck size={14} className="shrink-0 text-success" aria-hidden />
          ) : (
            <TriangleAlert size={14} className="shrink-0 text-warn" aria-hidden />
          )}
          <span className="sr-only">
            {s === 'completa' ? 'Efetivo completo: ' : 'Com faltas: '}
          </span>
          {resumoDoEfetivo(e)}
        </p>
        {faltas ? <p className="text-xs text-warn">{faltas}</p> : null}
        {j.origem === 'web' || j.editada_em ? (
          <p className="text-xs text-text-muted">
            {j.origem === 'web' ? 'Lançada pelo escritório' : 'Editada pelo escritório'}
          </p>
        ) : null}
        {j.local_texto ? (
          <p className="mt-auto flex items-center gap-1 text-xs text-text-muted">
            <MapPin size={12} className="shrink-0" />{' '}
            <span className="truncate">{j.local_texto}</span>
          </p>
        ) : null}
      </div>
    </button>
  )
}
