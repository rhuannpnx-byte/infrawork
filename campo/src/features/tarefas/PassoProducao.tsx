import { ChevronRight, Plus } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { cn } from '@/lib/cn'
import { formatarQuantidade } from '@/lib/medida'
import { contar } from '@/lib/texto'
import { quantidadeDaLinha, rotuloDaLinha } from './linhas'
import { Passo } from './TelaTarefa'
import { LINHAS_NO_PASSO, totalLancado, type EnvioDaLinha, type LinhaDeProducao } from './regras'

type Lado = NonNullable<LinhaDeProducao['lado']>

const NOME_DO_ENVIO: Record<EnvioDaLinha, string> = {
  enviado: 'Enviado',
  aguardando: 'Aguardando',
  recusado: 'Recusado',
}
const TOM_DO_ENVIO: Record<EnvioDaLinha, string> = {
  enviado: 'bg-ok/15 text-ok',
  aguardando: 'bg-warn/15 text-warn',
  recusado: 'bg-bad/15 text-bad',
}

/**
 * Passo 1 da tarefa: a produção. Cada lançamento numa linha (o lado, a quantidade e se já foi enviado), os lados da
 * tarefa que ainda faltam e o botão de lançar. A mesma tarefa aceita vários lançamentos. O que ainda não foi enviado
 * abre para corrigir; o enviado, não. Com mais linhas do que cabem, fica o total e a última.
 */
export function PassoProducao({
  numero,
  atual,
  servico,
  linhas,
  faltam,
  nomeDoLado,
  onLancar,
  motivo,
  onAbrir,
  onVerTodos,
  comDia = false,
}: {
  numero: number
  atual: boolean
  /** "Poda de árvores · un" */
  servico: string | null
  linhas: LinhaDeProducao[]
  /** os lados da tarefa ainda sem lançamento */
  faltam: Lado[]
  nomeDoLado: (lado: Lado) => string
  onLancar: () => void
  /** por que não dá para lançar (o botão fica desabilitado e o texto aparece embaixo) */
  motivo: string | null
  onAbrir: (linha: LinhaDeProducao) => void
  onVerTodos: () => void
  /** o dia da semana na frente de cada linha (o trecho programado recebe lançamentos em vários dias) */
  comDia?: boolean
}) {
  const cabem = linhas.length + faltam.length <= LINHAS_NO_PASSO
  const faltamNaTela = cabem ? faltam : faltam.slice(0, LINHAS_NO_PASSO - 1)
  const linhasNaTela = cabem
    ? linhas
    : linhas.slice(linhas.length - Math.max(0, LINHAS_NO_PASSO - 1 - faltamNaTela.length))
  const total = totalLancado(linhas)
  const unidade = linhas.find((l) => l.unidade)?.unidade ?? ''

  return (
    <Passo
      numero={numero}
      titulo="Produção"
      detalhe={servico}
      feito={linhas.some((l) => l.envio !== 'recusado')}
      atual={atual}
      testId="passo-producao"
    >
      {(linhas.length > 0 || faltam.length > 0) && (
        <ul className="mb-2 divide-y divide-border" data-testid="linhas-da-producao">
          {!cabem && (
            <li>
              <button
                type="button"
                onClick={onVerTodos}
                className="flex min-h-[36px] w-full items-center gap-2 py-1 text-left text-sm"
                data-testid="ver-todos-os-lancamentos"
              >
                <span className="min-w-0 flex-1 truncate font-medium text-on-surface">
                  {contar(linhas.length, 'lançamento', 'lançamentos')}
                  {total != null ? ` · ${formatarQuantidade(total)} ${unidade}`.trimEnd() : ''}
                </span>
                <span className="text-xs font-semibold text-accent">Ver todos</span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-muted" aria-hidden />
              </button>
            </li>
          )}
          {linhasNaTela.map((l) => (
            <li key={l.id}>
              <LinhaDoLancamento
                linha={l}
                nomeDoLado={nomeDoLado}
                onAbrir={onAbrir}
                comDia={comDia}
              />
            </li>
          ))}
          {faltamNaTela.map((lado) => (
            <li
              key={lado}
              className="flex min-h-[36px] items-center gap-2 py-1 text-sm"
              data-testid="lado-que-falta"
              data-lado={lado}
            >
              <span className="min-w-0 flex-1 truncate font-medium text-on-surface">{nomeDoLado(lado)}</span>
              <span className="selo bg-on-surface/5 text-on-surface-dim">Falta lançar</span>
            </li>
          ))}
        </ul>
      )}
      <Button
        variant={atual ? 'primary' : 'outline'}
        className="w-full"
        onClick={onLancar}
        disabled={!!motivo}
        data-testid="lancar-producao"
      >
        <Plus className="h-5 w-5" aria-hidden />
        Lançar produção
      </Button>
      {motivo && <p className="mt-1 text-xs text-on-surface-dim">{motivo}.</p>}
    </Passo>
  )
}

/** A linha de um lançamento. O que ainda não foi enviado é um botão (abre para corrigir ou excluir). */
export function LinhaDoLancamento({
  linha,
  nomeDoLado,
  onAbrir,
  comDia = false,
}: {
  linha: LinhaDeProducao
  nomeDoLado: (lado: Lado) => string
  onAbrir: (linha: LinhaDeProducao) => void
  comDia?: boolean
}) {
  const rotulo = rotuloDaLinha(linha, nomeDoLado, comDia)
  const conteudo = (
    <>
      <span className="min-w-0 flex-1 truncate font-medium text-on-surface">{rotulo}</span>
      <span className="tabular flex-shrink-0 font-semibold text-on-surface" data-quantidade={linha.quantidade ?? ''}>
        {quantidadeDaLinha(linha)}
      </span>
      <span className={cn('selo flex-shrink-0', TOM_DO_ENVIO[linha.envio])}>{NOME_DO_ENVIO[linha.envio]}</span>
    </>
  )
  const atributos = {
    'data-testid': 'linha-de-producao',
    'data-envio': linha.envio,
    'data-lado': linha.lado ?? '',
  }
  if (!linha.editavel)
    return (
      <div className="flex min-h-[36px] items-center gap-2 py-1 text-sm" {...atributos}>
        {conteudo}
      </div>
    )
  return (
    <button
      type="button"
      onClick={() => onAbrir(linha)}
      className="flex min-h-[36px] w-full items-center gap-2 py-1 text-left text-sm"
      {...atributos}
    >
      {conteudo}
      {/* o nome do botão é o que está escrito na linha, mais o que o toque faz */}
      <span className="sr-only">, corrigir</span>
      <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-muted" aria-hidden />
    </button>
  )
}
