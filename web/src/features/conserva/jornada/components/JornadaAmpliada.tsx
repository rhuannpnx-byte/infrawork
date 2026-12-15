/**
 * A abertura de jornada de uma equipe, ampliada: a selfie grande e o efetivo completo (padrão × lançado), com a hora,
 * quem abriu (ou que o escritório lançou), o local, a correção e a edição, e o histórico das mudanças. Anterior e
 * próxima andam pelas equipes que abriram, na ordem da página. Quem gere o acompanhamento edita daqui.
 */
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { formatDateTimeShort } from '@/lib/format/date'
import { cn } from '@/lib/utils'
import {
  ROTULO_ACAO,
  comparar,
  resumoDaMudanca,
  totaisDaEquipe,
  type Comparacao,
  type EquipeDoDia
} from '../calculo'
import { useHistoricoJornada, useUrlsDasSelfies } from '../hooks'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function JornadaAmpliada({
  equipes,
  indice,
  aoMudar,
  aoFechar,
  aoEditar
}: {
  equipes: EquipeDoDia[]
  indice: number
  aoMudar: (i: number) => void
  aoFechar: () => void
  /** quem gere o acompanhamento: abre o editor desta jornada */
  aoEditar: ((equipeId: string) => void) | null
}): ReactNode {
  const e = equipes[indice]!
  const j = e.jornada!
  const grande = useUrlsDasSelfies(j.foto ? [j.foto] : [], 'grande')
  const url = j.foto?.storage_key ? grande.data?.[j.foto.storage_key] : undefined
  const linhas = comparar(e)
  const pessoas = linhas.filter((l) => l.categoria === 'mao_de_obra')
  const maquinas = linhas.filter((l) => l.categoria === 'equipamento')
  const t = totaisDaEquipe(e)
  const historico = useHistoricoJornada(j.id)
  const descricao = [
    e.encarregado ? `Encarregado ${e.encarregado}` : null,
    j.origem === 'web'
      ? `lançada pelo escritório${j.aberta_por ? ` (${j.aberta_por})` : ''}`
      : j.aberta_por
        ? `aberta por ${j.aberta_por}`
        : null,
    j.local_texto
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()} size="xl">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          {e.nome} · abertura às {j.hora}
          {j.origem === 'web' ? <Badge variant="outline">lançada pelo escritório</Badge> : null}
        </DialogTitle>
        {descricao ? <DialogDescription>{descricao}</DialogDescription> : null}
      </DialogHeader>
      <DialogBody className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-h-[16rem] items-center justify-center rounded bg-bg-elevated">
          {url ? (
            <img
              src={url}
              alt={`Selfie de ${e.nome} na abertura de jornada`}
              className="max-h-[60vh] max-w-full object-contain"
            />
          ) : (
            <p className="py-10 text-sm text-text-muted">
              {!j.foto
                ? j.origem === 'web'
                  ? 'Lançada sem foto.'
                  : 'A selfie ainda não chegou do aparelho.'
                : grande.isLoading
                  ? 'Carregando a selfie…'
                  : 'Sem a imagem.'}
            </p>
          )}
        </div>
        <div className="space-y-4">
          <TabelaEfetivo
            titulo="Pessoas"
            linhas={pessoas}
            total={t.pessoas}
            totalPadrao={t.pessoasPadrao}
          />
          {maquinas.length ? (
            <TabelaEfetivo
              titulo="Equipamentos"
              linhas={maquinas}
              total={t.equipamentos}
              totalPadrao={t.equipamentosPadrao}
            />
          ) : null}
          {j.corrigida_em ? (
            <p className="text-xs text-text-muted">
              Corrigida no app em {formatDateTimeShort(j.corrigida_em)}
              {j.corrigida_por ? ` por ${j.corrigida_por}` : ''}.
            </p>
          ) : null}
          {j.editada_em ? (
            <p className="text-xs text-text-muted">
              Editada pelo escritório em {formatDateTimeShort(j.editada_em)}
              {j.editada_por ? ` por ${j.editada_por}` : ''}.
            </p>
          ) : null}
          {historico.data?.length ? (
            <section aria-label="Histórico da jornada" className="space-y-1">
              <h3 className={CAB}>Histórico</h3>
              <ol className="space-y-1 text-xs">
                {historico.data.map((h, i) => {
                  const resumo = resumoDaMudanca(h)
                  return (
                    <li key={i} className="text-text-muted">
                      <span className="tabular text-text">{formatDateTimeShort(h.em)}</span> ·{' '}
                      {ROTULO_ACAO[h.acao]}
                      {h.por ? ` · ${h.por}` : ''}
                      {resumo ? <span className="block pl-2 text-text-dim">{resumo}</span> : null}
                    </li>
                  )
                })}
              </ol>
            </section>
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter>
        {aoEditar ? (
          <Button variant="outline" className="mr-auto" onClick={() => aoEditar(e.equipe_id)}>
            <Pencil size={14} /> Editar
          </Button>
        ) : null}
        <Button variant="ghost" disabled={indice === 0} onClick={() => aoMudar(indice - 1)}>
          <ChevronLeft size={14} /> Anterior
        </Button>
        <Button
          variant="ghost"
          disabled={indice >= equipes.length - 1}
          onClick={() => aoMudar(indice + 1)}
        >
          Próxima <ChevronRight size={14} />
        </Button>
        <Button onClick={aoFechar}>Fechar</Button>
      </DialogFooter>
    </Dialog>
  )
}

function TabelaEfetivo({
  titulo,
  linhas,
  total,
  totalPadrao
}: {
  titulo: string
  linhas: Comparacao[]
  total: number
  totalPadrao: number
}): ReactNode {
  return (
    <table className="w-full text-sm" data-sem-ajuste>
      <caption className="pb-1 text-left text-sm font-semibold text-text">{titulo}</caption>
      <thead className="border-b border-border">
        <tr>
          <th scope="col" className={cn(CAB, 'py-1 text-left')}>
            {titulo === 'Pessoas' ? 'Função' : 'Equipamento'}
          </th>
          <th scope="col" className={cn(CAB, 'w-16 py-1 text-right')}>
            Padrão
          </th>
          <th scope="col" className={cn(CAB, 'w-16 py-1 text-right')}>
            Hoje
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {linhas.map((l) => {
          const falta = l.lancado < l.padrao
          return (
            <tr key={l.descricao}>
              <td className="py-1 pr-2 text-text">{l.descricao}</td>
              <td className="tabular py-1 text-right text-text-muted">{l.padrao}</td>
              <td
                className={cn(
                  'tabular py-1 text-right font-medium',
                  falta ? 'text-warn' : 'text-text'
                )}
              >
                {l.lancado}
              </td>
            </tr>
          )
        })}
      </tbody>
      <tfoot className="border-t border-border-strong">
        <tr>
          <th scope="row" className="py-1 text-left text-xs font-semibold text-text-muted">
            Total
          </th>
          <td className="tabular py-1 text-right text-text-muted">{totalPadrao}</td>
          <td
            className={cn(
              'tabular py-1 text-right font-semibold',
              total < totalPadrao ? 'text-warn' : 'text-text'
            )}
          >
            {total}
          </td>
        </tr>
      </tfoot>
    </table>
  )
}
