/**
 * O relatório do dia como vai ficar no sistema de diário de obra: as mesmas seções e o mesmo vocabulário de lá
 * (Horário de trabalho, Condição climática, Mão de obra, Equipamentos, Atividades, Ocorrências, Comentários e Galeria de
 * fotos), na ordem do relatório de lá. É só leitura: o que muda, muda no Diário da obra.
 */
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Cloud, CloudRain, ImageOff, Sun } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { fmtQtd } from '@/lib/money'
import { contar, rotuloDiarioVinculo } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { DiarioClimaDoApp, DiarioPreviaApp } from '@/types/diario'
import { urlsAssinadas } from '../imagens'
import { dataBR, diaSemanaIso, nomeDiaSemana } from '../regras'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const TH = `${CAB} px-4 py-1.5 text-left font-semibold`

/** O número do relatório lá: o que este diário já criou, senão "novo". */
function numeroDoRelatorio(p: DiarioPreviaApp): string {
  const deste = p.externo?.relatorios_do_dia.find((r) => r.deste_diario)
  const n = deste?.numero ?? p.diario?.externo?.numero
  return n != null && n !== '' ? `Nº ${String(n)}` : 'Relatório novo'
}

function Bloco({
  titulo,
  contagem,
  fora,
  acoes,
  children
}: {
  titulo: string
  contagem?: number
  /** a seção está desligada no modelo de relatório de lá */
  fora?: boolean
  acoes?: ReactNode
  children: ReactNode
}): ReactNode {
  return (
    <section aria-label={titulo} className="border-t border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-bg-elevated px-4 py-1.5">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-text-muted">
          {titulo}
          {contagem != null ? <span className="tabular text-text-dim">({contagem})</span> : null}
        </h3>
        <span className="flex items-center gap-2">
          {acoes}
          {fora ? (
            <Badge
              variant="warn"
              title="O modelo de relatório da obra de lá não tem esta seção: lá ela não aparece no relatório."
            >
              Fora do modelo de lá
            </Badge>
          ) : null}
        </span>
      </div>
      <div className={cn(fora && 'opacity-70')}>{children}</div>
    </section>
  )
}

const Nada = ({ children = 'Nada neste dia.' }: { children?: ReactNode }): ReactNode => (
  <p className="px-4 py-3 text-sm text-text-muted">{children}</p>
)

function Campo({ rotulo, valor }: { rotulo: string; valor: ReactNode }): ReactNode {
  return (
    <div className="min-w-0">
      <dt className={CAB}>{rotulo}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-text tabular">{valor ?? '—'}</dd>
    </div>
  )
}

const ICONE_CLIMA = { Claro: Sun, Nublado: Cloud, Chuvoso: CloudRain } as const

function Periodo({ nome, c }: { nome: string; c: DiarioClimaDoApp }): ReactNode {
  const Icone = ICONE_CLIMA[c.clima] ?? Cloud
  return (
    <div className="flex min-w-0 items-center gap-3 rounded border border-border bg-bg-panel px-3 py-2">
      {c.ativo ? (
        <Icone
          size={22}
          strokeWidth={1.5}
          className={cn('shrink-0', c.clima === 'Chuvoso' ? 'text-accent' : 'text-text-muted')}
          aria-hidden
        />
      ) : (
        <span
          className="h-[22px] w-[22px] shrink-0 rounded-full border border-dashed border-border-strong"
          aria-hidden
        />
      )}
      <div className="min-w-0">
        <p className={CAB}>{nome}</p>
        {c.ativo ? (
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-text">
            {c.clima}
            <Badge variant={c.condicao === 'Impraticável' ? 'danger' : 'success'}>
              {c.condicao}
            </Badge>
          </p>
        ) : (
          <p className="text-sm text-text-muted">Não informado</p>
        )}
      </div>
    </div>
  )
}

const NovoNoCadastro = ({ categoria }: { categoria?: string | null }): ReactNode => (
  <Badge
    variant="accent"
    title={`Ainda não existe no cadastro do sistema de diário: o envio cria o item lá com este nome${categoria ? `, na categoria ${categoria}` : ''}.`}
  >
    {categoria ? `Novo no cadastro · ${categoria}` : 'Novo no cadastro'}
  </Badge>
)

export function RelatorioDoApp({ previa }: { previa: DiarioPreviaApp }): ReactNode {
  const r = previa.relatorio
  const fora = new Set(previa.fora_do_modelo)
  // sem a leitura de lá (obra não ligada ou falha), não dá para saber o que já está no cadastro
  const cadastroLido = !!previa.externo
  const arquivos = new Map(previa.fotos.map((f) => [f.foto_id, f]))
  const fotos = r.fotos.map((f) => ({ ...f, arquivo: arquivos.get(f.foto_id) ?? null }))
  const chaves = fotos.map((f) => f.arquivo?.storage_key ?? '').join(',')
  const urls = useQuery({
    queryKey: ['diario-obra', 'previa-fotos', chaves],
    enabled: fotos.length > 0,
    staleTime: 30 * 60_000,
    queryFn: () =>
      urlsAssinadas(
        fotos.flatMap((f) => (f.arquivo ? [f.arquivo] : [])),
        'miniatura'
      )
  })
  const totalPessoas = r.maoDeObra.reduce((s, l) => s + l.quantidade, 0)
  const h = r.horarioDeTrabalho

  return (
    <article
      aria-label={`Relatório de ${dataBR(previa.data)} como vai ao sistema de diário`}
      className="overflow-hidden rounded border border-border-strong bg-bg-panel"
      data-testid="relatorio-do-app"
    >
      <header className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className={CAB}>
            {previa.externo?.modelo?.descricao ?? 'Relatório Diário de Obra (RDO)'}
          </p>
          <h2 className="mt-1 text-xl font-semibold text-text tabular">
            {dataBR(previa.data)}
            <span className="ml-2 text-base font-normal text-text-muted">
              {nomeDiaSemana(diaSemanaIso(previa.data))}
            </span>
          </h2>
          <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <Campo
              rotulo="Obra"
              valor={previa.externo?.obra.nome ?? previa.externo?.obra.id ?? '—'}
            />
            <Campo
              rotulo="Empresa"
              valor={previa.externo?.empresa.nome ?? previa.externo?.empresa.id ?? '—'}
            />
          </dl>
        </div>
        <div className="self-start rounded border border-border px-3 py-2 text-right">
          <p className={CAB}>Relatório</p>
          <p className="text-lg font-semibold text-text tabular">{numeroDoRelatorio(previa)}</p>
        </div>
      </header>

      <Bloco titulo="Horário de trabalho" fora={fora.has('Horário de trabalho')}>
        {h.expedienteInicio || h.expedienteFim ? (
          <dl className="grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-4">
            <Campo rotulo="Entrada" valor={h.expedienteInicio} />
            <Campo rotulo="Saída" valor={h.expedienteFim} />
            <Campo rotulo="Intervalo" valor="—" />
            <Campo rotulo="Horas trabalhadas" valor={h.horasTrabalhadas} />
          </dl>
        ) : (
          <Nada>Sem expediente no diário do dia.</Nada>
        )}
      </Bloco>

      <Bloco
        titulo="Condição climática"
        fora={fora.has('Condição climática')}
        acoes={
          r.clima.indicePluviometrico != null ? (
            <span className="text-xs text-text-muted tabular">
              Índice pluviométrico {fmtQtd(r.clima.indicePluviometrico)} mm
            </span>
          ) : null
        }
      >
        <div className="grid gap-2 px-4 py-3 sm:grid-cols-3">
          <Periodo nome="Manhã" c={r.clima.manha} />
          <Periodo nome="Tarde" c={r.clima.tarde} />
          <Periodo nome="Noite" c={r.clima.noite} />
        </div>
      </Bloco>

      <Bloco
        titulo="Mão de obra"
        contagem={totalPessoas || undefined}
        fora={fora.has('Mão de obra')}
      >
        {r.maoDeObra.length ? (
          <table className="w-full text-sm" data-sem-ajuste>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={TH}>
                  Função
                </th>
                <th scope="col" className={`${TH} w-28 text-right`}>
                  Quantidade
                </th>
              </tr>
            </thead>
            <tbody>
              {r.maoDeObra.map((l) => (
                <tr
                  key={`${l.descricao}|${l.vinculo ?? ''}`}
                  className="border-b border-border last:border-b-0"
                >
                  <td className="px-4 py-1.5 text-text">
                    <span className="mr-2">{l.descricao}</span>
                    {l.vinculo === 'terceiros' ? (
                      <span className="mr-2 text-xs text-text-muted">
                        {rotuloDiarioVinculo(l.vinculo)}
                      </span>
                    ) : null}
                    {cadastroLido && !l.cadastro ? (
                      <NovoNoCadastro categoria={l.categoria?.descricao} />
                    ) : null}
                  </td>
                  <td className="px-4 py-1.5 text-right tabular text-text">{l.quantidade}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Nada>Sem efetivo no diário do dia.</Nada>
        )}
      </Bloco>

      <Bloco
        titulo="Equipamentos"
        contagem={r.equipamentos.length || undefined}
        fora={fora.has('Equipamentos')}
      >
        {r.equipamentos.length ? (
          <table className="w-full text-sm" data-sem-ajuste>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={TH}>
                  Equipamento
                </th>
                <th scope="col" className={`${TH} w-28 text-right`}>
                  Quantidade
                </th>
                <th scope="col" className={`${TH} w-28 text-right`}>
                  Horas
                </th>
              </tr>
            </thead>
            <tbody>
              {r.equipamentos.map((l) => (
                <tr key={l.descricao} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-1.5 text-text">
                    <span className="mr-2">{l.descricao}</span>
                    {cadastroLido && !l.cadastro ? <NovoNoCadastro /> : null}
                  </td>
                  <td className="px-4 py-1.5 text-right tabular text-text">{l.quantidade}</td>
                  <td className="px-4 py-1.5 text-right tabular text-text-muted">
                    {l.horas != null ? `${fmtQtd(l.horas)} h` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Nada>Sem equipamentos no diário do dia.</Nada>
        )}
      </Bloco>

      <Bloco
        titulo="Atividades"
        contagem={r.atividades.length || undefined}
        fora={fora.has('Atividades')}
      >
        {r.atividades.length ? (
          <ol className="divide-y divide-border">
            {r.atividades.map((a, i) => (
              <li
                key={i}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-line text-sm text-text">{a.descricao}</p>
                  {a.observacao ? (
                    <p className="mt-0.5 text-xs text-text-muted">{a.observacao}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {a.realizado != null ? (
                    <span className="text-sm tabular text-text">
                      {fmtQtd(a.realizado)}
                      {a.unidade ? ` ${a.unidade}` : ''}
                    </span>
                  ) : null}
                  <Badge variant={a.status === 3 ? 'success' : 'accent'}>
                    {a.status === 3 ? 'Concluída' : 'Em andamento'}
                  </Badge>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <Nada />
        )}
      </Bloco>

      <Bloco
        titulo="Ocorrências"
        contagem={r.ocorrencias.length || undefined}
        fora={fora.has('Ocorrências')}
      >
        {r.ocorrencias.length ? (
          <ul className="divide-y divide-border">
            {r.ocorrencias.map((t, i) => (
              <li key={i} className="max-w-[75ch] px-4 py-2 text-sm text-text">
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <Nada />
        )}
      </Bloco>

      <Bloco
        titulo="Comentários"
        contagem={r.comentarios.length || undefined}
        fora={fora.has('Comentários')}
      >
        {r.comentarios.length ? (
          <ul className="divide-y divide-border">
            {r.comentarios.map((t, i) => (
              <li key={i} className="max-w-[75ch] px-4 py-2 text-sm text-text">
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <Nada />
        )}
      </Bloco>

      <Bloco
        titulo="Galeria de fotos"
        contagem={fotos.length || undefined}
        fora={fora.has('Galeria de fotos')}
      >
        {fotos.length ? (
          <ul
            className="grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-3 2xl:grid-cols-4"
            aria-label={contar(fotos.length, 'foto', 'fotos')}
          >
            {fotos.map((f, i) => {
              const url = f.arquivo?.storage_key ? urls.data?.[f.arquivo.storage_key] : undefined
              return (
                <li key={f.foto_id} className="min-w-0">
                  <figure>
                    <div className="aspect-[4/3] overflow-hidden rounded border border-border bg-bg-elevated">
                      {url ? (
                        <img
                          src={url}
                          // a legenda já está logo abaixo (figcaption)
                          alt={f.descricao ? '' : `Foto ${i + 1} do dia`}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-text-dim">
                          {urls.isLoading ? (
                            <span className="text-xs">Carregando…</span>
                          ) : (
                            <ImageOff size={18} aria-label="Foto sem arquivo para mostrar" />
                          )}
                        </div>
                      )}
                    </div>
                    <figcaption className="mt-1 line-clamp-2 text-xs text-text-muted">
                      {f.descricao || 'Sem legenda'}
                    </figcaption>
                  </figure>
                </li>
              )
            })}
          </ul>
        ) : (
          <Nada>Sem fotos no diário do dia.</Nada>
        )}
      </Bloco>
    </article>
  )
}
