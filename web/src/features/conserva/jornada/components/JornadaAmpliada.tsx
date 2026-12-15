/**
 * A abertura de jornada de uma equipe, ampliada: a selfie grande e o efetivo completo (padrão × lançado), com a hora,
 * quem abriu, o local e a correção, se houve. Anterior e próxima andam pelas equipes que abriram, na ordem da página.
 */
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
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
import { comparar, totaisDaEquipe, type Comparacao, type EquipeDoDia } from '../calculo'
import { useUrlsDasSelfies } from '../hooks'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function JornadaAmpliada({
  equipes,
  indice,
  aoMudar,
  aoFechar
}: {
  equipes: EquipeDoDia[]
  indice: number
  aoMudar: (i: number) => void
  aoFechar: () => void
}): ReactNode {
  const e = equipes[indice]!
  const j = e.jornada!
  const grande = useUrlsDasSelfies(j.foto ? [j.foto] : [], 'grande')
  const url = j.foto?.storage_key ? grande.data?.[j.foto.storage_key] : undefined
  const linhas = comparar(e)
  const pessoas = linhas.filter((l) => l.categoria === 'mao_de_obra')
  const maquinas = linhas.filter((l) => l.categoria === 'equipamento')
  const t = totaisDaEquipe(e)
  const descricao = [
    e.encarregado ? `Encarregado ${e.encarregado}` : null,
    j.aberta_por ? `aberta por ${j.aberta_por}` : null,
    j.local_texto
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Dialog open onOpenChange={(o) => !o && aoFechar()} size="xl">
      <DialogHeader>
        <DialogTitle>
          {e.nome} · abertura às {j.hora}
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
                ? 'A selfie ainda não chegou do aparelho.'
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
              Corrigida em {formatDateTimeShort(j.corrigida_em)}
              {j.corrigida_por ? ` por ${j.corrigida_por}` : ''}.
            </p>
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter>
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
