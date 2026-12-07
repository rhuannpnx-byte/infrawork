import { type ReactNode, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Secao } from '@/components/ui/secao'
import { EstadoConsulta } from '@/components/ui/estado'
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { useConsumoMateriais } from '@/features/acompanhamento/hooks/consumo'
import {
  diferencaPct,
  tomDiferenca,
  type ConsumoAtivo,
  type ConsumoCombustivel,
  type ConsumoMaterial
} from '@/features/acompanhamento/lib/consumo'

interface Props {
  obraId: string
  de: string
  ate: string
}

const qtd = (v: number): string =>
  formatNumber(v, Number.isInteger(v) || Math.abs(v) >= 100 ? 0 : 2)

const TOM = { neutro: 'text-text-muted', atencao: 'text-warn', alerta: 'text-danger' } as const

const TH = 'px-2 py-1.5 text-right font-medium'
const TD = 'px-2 py-1.5 text-right tabular'

function Diferenca({ valor, base }: { valor: number | null; base: number | null }): ReactNode {
  const p = diferencaPct(valor, base)
  if (p === null) return <span className="text-text-dim">—</span>
  const txt = `${p > 0 ? '+' : ''}${formatNumber(p, 1)}%`
  return <span className={cn('font-semibold', TOM[tomDiferenca(p)])}>{txt}</span>
}

function Nada({ children, titulo }: { children: ReactNode; titulo: string }): ReactNode {
  return (
    <span className="text-xs text-text-dim" title={titulo}>
      {children}
    </span>
  )
}

function BotaoAbrir({
  aberto,
  aoAlternar,
  rotulo
}: {
  aberto: boolean
  aoAlternar: () => void
  rotulo: string
}): ReactNode {
  const Icone = aberto ? ChevronDown : ChevronRight
  return (
    <button
      type="button"
      onClick={aoAlternar}
      aria-expanded={aberto}
      aria-label={`${aberto ? 'Fechar' : 'Abrir'} o detalhe de ${rotulo}`}
      className="flex size-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-hover hover:text-text"
    >
      <Icone className="size-4" aria-hidden />
    </button>
  )
}

/** Saída de um tanque ou depósito, na unidade do recurso, com o que não converteu. */
function SaidaAtivo({ a, unidade }: { a: ConsumoAtivo; unidade: string }): ReactNode {
  if (a.sem_conversao > 0)
    return (
      <span title="Tanque sem densidade: a saída em litros não vira massa. Informe a densidade no tanque ou na saída.">
        {a.convertido > 0 ? `${qtd(a.convertido)} ${unidade} + ` : ''}
        <span className="text-warn">
          {qtd(a.sem_conversao)} {a.unidade} sem densidade
        </span>
      </span>
    )
  return <>{qtd(a.convertido)}</>
}

/** "Tanque 1" ou "Depósito Pilha 2"; sem repetir o tipo quando o nome já começa por ele. */
function rotuloAtivo(a: ConsumoAtivo): string {
  const tipo = a.tipo === 'tanque' ? 'Tanque' : 'Depósito'
  return a.nome.toLowerCase().startsWith(tipo.toLowerCase()) ? a.nome : `${tipo} ${a.nome}`
}

function LinhaAtivo({
  a,
  unidade,
  colunasAntes,
  colunasDepois
}: {
  a: ConsumoAtivo
  unidade: string
  colunasAntes: number
  colunasDepois: number
}): ReactNode {
  return (
    <tr className="border-b border-border bg-bg-elevated/40 text-text-muted last:border-b-0">
      <td className="py-1.5 pl-11 pr-2">
        <span className="truncate">{rotuloAtivo(a)}</span>
      </td>
      <td className="px-2 py-1.5" />
      {Array.from({ length: colunasAntes }, (_, i) => (
        <td key={i} className={TD} />
      ))}
      <td className={TD}>
        <SaidaAtivo a={a} unidade={unidade} />
      </td>
      {Array.from({ length: colunasDepois }, (_, i) => (
        <td key={i} className={TD} />
      ))}
    </tr>
  )
}

function Materiais({ itens }: { itens: ConsumoMaterial[] }): ReactNode {
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternar = (id: string): void =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <div tabIndex={0} role="region" aria-label="Consumo de materiais" className="overflow-x-auto">
      <table className="w-full min-w-[820px] table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-14" />
          <col className="w-32" />
          <col className="w-28" />
          <col className="w-40" />
          <col className="w-24" />
          <col className="w-28" />
        </colgroup>
        <thead className="bg-bg-panel text-xs text-text-muted">
          <tr>
            <th scope="col" rowSpan={2} className="px-4 py-1.5 text-left align-bottom font-medium">
              Material
            </th>
            <th scope="col" rowSpan={2} className="px-2 py-1.5 text-left align-bottom font-medium">
              Un.
            </th>
            <th scope="col" rowSpan={2} className={cn(TH, 'align-bottom')}>
              Pela composição
            </th>
            <th scope="col" rowSpan={2} className={cn(TH, 'align-bottom')}>
              Lançado
            </th>
            <th scope="col" rowSpan={2} className={cn(TH, 'align-bottom')}>
              Saiu do estoque
            </th>
            <th
              scope="colgroup"
              colSpan={2}
              className="border-b border-border px-4 pt-1.5 pb-1 text-right font-medium"
            >
              Diferença sobre a composição
            </th>
          </tr>
          <tr className="border-b border-border">
            <th scope="col" className={TH}>
              Lançado
            </th>
            <th scope="col" className={cn(TH, 'pr-4')}>
              Estoque
            </th>
          </tr>
        </thead>
        <tbody>
          {itens.map((m) => {
            const aberto = abertos.has(m.recurso_id)
            const temDetalhe =
              m.servicos.length > 0 || m.outros.composicao > 0 || m.ativos.length > 0
            return (
              <MaterialLinhas
                key={m.recurso_id}
                m={m}
                aberto={aberto && temDetalhe}
                aoAlternar={temDetalhe ? () => alternar(m.recurso_id) : null}
              />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function MaterialLinhas({
  m,
  aberto,
  aoAlternar
}: {
  m: ConsumoMaterial
  aberto: boolean
  aoAlternar: (() => void) | null
}): ReactNode {
  const linhaServico = 'border-b border-border bg-bg-elevated/40'
  return (
    <>
      <tr className="border-b border-border last:border-b-0 hover:bg-bg-hover">
        <td className="px-4 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {aoAlternar ? (
              <BotaoAbrir aberto={aberto} aoAlternar={aoAlternar} rotulo={m.nome} />
            ) : (
              <span className="size-5 shrink-0" aria-hidden />
            )}
            <span className="truncate font-medium text-text" title={m.nome}>
              {m.nome}
            </span>
          </div>
        </td>
        <td className="truncate px-2 py-1.5 text-text-muted">{m.unidade}</td>
        <td className={cn(TD, 'text-text')}>
          {m.composicao === null ? (
            m.servicos.length === 0 ? (
              <Nada titulo="Nenhum serviço que controla este material produziu no período.">
                sem produção
              </Nada>
            ) : (
              <Nada titulo="A composição dos serviços produzidos não tem este material.">
                fora da composição
              </Nada>
            )
          ) : (
            qtd(m.composicao)
          )}
        </td>
        <td className={cn(TD, 'font-semibold text-text')}>{qtd(m.lancado)}</td>
        <td className={cn(TD, 'font-semibold text-text')}>
          {m.estoque === null ? (
            <Nada titulo="Nenhum tanque ou depósito deste material na obra.">sem estoque</Nada>
          ) : (
            qtd(m.estoque)
          )}
        </td>
        <td className={TD}>
          <Diferenca valor={m.lancado} base={m.composicao} />
        </td>
        <td className={cn(TD, 'pr-4')}>
          <Diferenca valor={m.estoque} base={m.composicao} />
        </td>
      </tr>
      {aberto ? (
        <>
          {m.servicos.map((s) => (
            <tr key={s.item_orcamentario_id} className={linhaServico}>
              <td className="py-1.5 pl-11 pr-2">
                <div
                  className="flex min-w-0 items-baseline gap-2"
                  title={`${s.codigo} · ${s.descricao}`}
                >
                  <span className="shrink-0 text-text-muted tabular">{s.codigo}</span>
                  <span className="truncate text-text">{s.descricao}</span>
                </div>
                <div className="text-xs text-text-muted">
                  {qtd(s.produzido)} {s.unidade ?? ''} produzidos ·{' '}
                  {contar(s.producoes, 'lançamento', 'lançamentos')}
                  {s.producoes_sem_material > 0 ? (
                    <span className="text-warn">
                      {' '}
                      · {contar(s.producoes_sem_material, 'sem o material', 'sem o material')}
                    </span>
                  ) : null}
                  {!s.controla ? ' · não controla este material' : null}
                </div>
              </td>
              <td className="px-2 py-1.5" />
              <td className={cn(TD, 'text-text-muted')}>
                {s.composicao === null ? (
                  <Nada titulo="A composição deste serviço não tem este material.">
                    fora da composição
                  </Nada>
                ) : (
                  qtd(s.composicao)
                )}
              </td>
              <td className={cn(TD, 'text-text-muted')}>
                {qtd(s.lancado)}
                {s.lancado_sem_conversao.length > 0 ? (
                  <div
                    className="text-xs text-warn"
                    title="Lançado numa unidade que não converte para a do material."
                  >
                    +{' '}
                    {s.lancado_sem_conversao
                      .map((x) => `${qtd(x.quantidade)} ${x.unidade}`)
                      .join(', ')}
                  </div>
                ) : null}
              </td>
              <td className={TD} />
              <td className={TD}>
                <Diferenca valor={s.lancado} base={s.composicao} />
              </td>
              <td className={cn(TD, 'pr-4')} />
            </tr>
          ))}
          {m.outros.composicao > 0 ? (
            <tr className={linhaServico}>
              <td className="py-1.5 pl-11 pr-2 text-text-muted">
                Outros serviços pela composição
                <div className="text-xs">
                  {contar(m.outros.servicos, 'serviço', 'serviços')} sem controle deste material
                </div>
              </td>
              <td className="px-2 py-1.5" />
              <td className={cn(TD, 'text-text-muted')}>{qtd(m.outros.composicao)}</td>
              <td className={TD} />
              <td className={TD} />
              <td className={TD} />
              <td className={cn(TD, 'pr-4')} />
            </tr>
          ) : null}
          {m.ativos.map((a) => (
            <LinhaAtivo key={a.id} a={a} unidade={m.unidade} colunasAntes={2} colunasDepois={2} />
          ))}
        </>
      ) : null}
    </>
  )
}

function Combustiveis({ itens }: { itens: ConsumoCombustivel[] }): ReactNode {
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternar = (id: string): void =>
    setAbertos((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const linhaServico = 'border-b border-border bg-bg-elevated/40'

  return (
    <div tabIndex={0} role="region" aria-label="Consumo de combustível" className="overflow-x-auto">
      <table className="w-full min-w-[640px] table-fixed text-sm">
        <thead className="bg-bg-panel text-xs text-text-muted">
          <tr className="border-b border-border">
            <th scope="col" className="px-4 py-1.5 text-left font-medium">
              Combustível
            </th>
            <th scope="col" className="w-14 px-2 py-1.5 text-left font-medium">
              Un.
            </th>
            <th scope="col" className={cn(TH, 'w-36')}>
              Pelas composições
            </th>
            <th scope="col" className={cn(TH, 'w-36')}>
              Saiu do estoque
            </th>
            <th scope="col" className={cn(TH, 'w-28 pr-4')}>
              Diferença
            </th>
          </tr>
        </thead>
        <tbody>
          {itens.map((c) => {
            const temDetalhe = c.servicos.length > 0 || c.ativos.length > 0
            const aberto = temDetalhe && abertos.has(c.recurso_id)
            return (
              <CombustivelLinhas
                key={c.recurso_id}
                c={c}
                aberto={aberto}
                aoAlternar={temDetalhe ? () => alternar(c.recurso_id) : null}
                linhaServico={linhaServico}
              />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function CombustivelLinhas({
  c,
  aberto,
  aoAlternar,
  linhaServico
}: {
  c: ConsumoCombustivel
  aberto: boolean
  aoAlternar: (() => void) | null
  linhaServico: string
}): ReactNode {
  return (
    <>
      <tr className="border-b border-border last:border-b-0 hover:bg-bg-hover">
        <td className="px-4 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {aoAlternar ? (
              <BotaoAbrir aberto={aberto} aoAlternar={aoAlternar} rotulo={c.nome} />
            ) : (
              <span className="size-5 shrink-0" aria-hidden />
            )}
            <span className="truncate font-medium text-text" title={c.nome}>
              {c.nome}
            </span>
          </div>
        </td>
        <td className="truncate px-2 py-1.5 text-text-muted">{c.unidade}</td>
        <td className={cn(TD, 'text-text')}>{qtd(c.composicao)}</td>
        <td className={cn(TD, 'font-semibold text-text')}>
          {c.estoque === null ? (
            <Nada titulo="Nenhum tanque deste combustível na obra.">sem tanque</Nada>
          ) : (
            qtd(c.estoque)
          )}
        </td>
        <td className={cn(TD, 'pr-4')}>
          <Diferenca valor={c.estoque} base={c.composicao} />
        </td>
      </tr>
      {aberto ? (
        <>
          {c.servicos.map((s, i) => (
            <tr key={s.item_orcamentario_id ?? `s${i}`} className={linhaServico}>
              <td className="py-1.5 pl-11 pr-2">
                <div
                  className="flex min-w-0 items-baseline gap-2"
                  title={`${s.codigo ?? ''} · ${s.descricao ?? ''}`}
                >
                  <span className="shrink-0 text-text-muted tabular">{s.codigo}</span>
                  <span className="truncate text-text">{s.descricao}</span>
                </div>
                <div className="text-xs text-text-muted">
                  {qtd(s.produzido)} {s.unidade ?? ''} produzidos
                </div>
              </td>
              <td className="px-2 py-1.5" />
              <td className={cn(TD, 'text-text-muted')}>{qtd(s.composicao)}</td>
              <td className={TD} />
              <td className={cn(TD, 'pr-4')} />
            </tr>
          ))}
          {c.ativos.map((a) => (
            <LinhaAtivo key={a.id} a={a} unidade={c.unidade} colunasAntes={1} colunasDepois={1} />
          ))}
        </>
      ) : null}
    </>
  )
}

/**
 * Consumo de materiais e combustível do período do dashboard. Material: só os serviços com controle de material
 * (Planejamento › Parametrização). Combustível: as composições de todos os serviços produzidos.
 */
export function ConsumoMateriaisPainel({ obraId, de, ate }: Props): ReactNode {
  const consulta = useConsumoMateriais(obraId, de, ate)
  const materiais = consulta.data?.materiais ?? []
  const combustiveis = consulta.data?.combustiveis ?? []

  return (
    <>
      <Secao
        titulo="Materiais"
        nota="o que o produzido pede pela composição, o lançado na produção e o que saiu do estoque"
        semRecuo
      >
        <EstadoConsulta
          consulta={consulta}
          oQue="o consumo de materiais"
          vazio={materiais.length === 0}
          textoVazio="Nenhum serviço controla material. Marque o controle de material do serviço em Planejamento › Parametrização."
          className="px-4"
        >
          <Materiais itens={materiais} />
        </EstadoConsulta>
      </Secao>
      <Secao
        titulo="Combustível"
        nota="o que as composições dos serviços produzidos pedem e o que saiu dos tanques"
        semRecuo
      >
        <EstadoConsulta
          consulta={consulta}
          oQue="o consumo de combustível"
          vazio={combustiveis.length === 0}
          textoVazio="Nenhuma composição produzida no período tem combustível e a obra não tem tanque de combustível. Cadastre o tanque em Acompanhamento › Estoque."
          className="px-4"
        >
          <Combustiveis itens={combustiveis} />
          <p className="border-t border-border px-4 py-2 text-xs text-text-muted">
            A saída dos tanques inclui o que não passa pela produção, como veículos de apoio e da
            administração.
          </p>
        </EstadoConsulta>
      </Secao>
    </>
  )
}
