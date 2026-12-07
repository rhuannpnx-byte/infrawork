import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useSession } from '@/core/auth/SessionStore'
import { useEstoque, usePainel } from '@/core/db/daos'
import type { CatEstoque, CatPainel } from '@/core/db/entities'
import { ApiError } from '@/core/api/fetchClient'
import { PainelShell, Secao } from '@/features/painel/PainelShell'
import { SeletorPeriodo } from '@/features/painel/SeletorPeriodo'
import { idadeDados, pct, qtd, TOM_FUNDO, TOM_TEXTO, type Tom } from '@/features/painel/lib'
import { rotuloPeriodo, usePeriodo, type Periodo } from '@/features/painel/periodo'
import { refreshEstoque } from '@/features/estoque/estoqueSync'
import {
  diferencaPct,
  materialParado,
  ordenarAtivos,
  saidaPorDia,
  situacaoDoEstoque,
  SITUACAO_INFO,
  textoAutonomia,
  textoDiferenca,
  tomDiferenca,
} from '@/features/estoque/lib'
import { cn } from '@/lib/cn'
import { hojeLocal } from '@/lib/datas'
import { contar } from '@/lib/texto'
import type {
  AtivoEstoqueDto,
  ConsumoCombustivelDto,
  ConsumoMaterialDto,
} from '@/types/estoque'

/**
 * Visão estratégica › Estoque: os tanques e depósitos da obra com o nível, o saldo, a situação e a autonomia, e o
 * consumo de materiais e combustível no período escolhido (pela composição × lançado × saída do estoque), como no
 * dashboard do web. Só leitura; abre sem sinal com o último retrato guardado.
 */
export function PainelEstoqueRoute() {
  const session = useSession()
  const obraId = session?.obraAtualId ?? null
  const painel = usePainel(obraId)
  const hoje = painel?.hoje ?? hojeLocal()
  const periodo = usePeriodo(hoje, painel?.producao?.desde ?? hoje)
  const estoque = useEstoque(obraId)
  const [atualizando, setAtualizando] = useState(false)
  const [erro, setErro] = useState<{ msg: string; offline: boolean } | null>(null)

  const atualizar = useCallback(async () => {
    if (!obraId) return
    await refreshEstoque(obraId, periodo.de, periodo.ate)
  }, [obraId, periodo.de, periodo.ate])

  // busca ao abrir e quando o período muda; sem rede fica o que está guardado
  const temPainel = !!painel
  useEffect(() => {
    if (!temPainel) return
    let vivo = true
    setAtualizando(true)
    setErro(null)
    atualizar()
      .catch((e: unknown) => {
        if (!vivo) return
        const offline = e instanceof ApiError ? e.isOffline : !navigator.onLine
        setErro({ msg: e instanceof Error ? e.message : String(e), offline })
      })
      .finally(() => vivo && setAtualizando(false))
    return () => {
      vivo = false
    }
  }, [atualizar, temPainel])

  return (
    <PainelShell titulo="Estoque" aoAtualizar={atualizar}>
      {(p) => (
        <Estoque
          p={p}
          estoque={estoque}
          periodo={periodo}
          atualizando={atualizando}
          erro={erro}
        />
      )}
    </PainelShell>
  )
}

function Estoque({
  p,
  estoque,
  periodo,
  atualizando,
  erro,
}: {
  p: CatPainel
  estoque: CatEstoque | null | undefined
  periodo: Periodo
  atualizando: boolean
  erro: { msg: string; offline: boolean } | null
}) {
  if (estoque === undefined) return null
  if (estoque === null)
    return (
      <div className="mt-10 rounded-lg border border-border bg-bg-panel p-6 text-center">
        <p className="text-sm text-on-surface">
          {atualizando
            ? 'Baixando o estoque da obra…'
            : erro?.offline
              ? 'Sem conexão. Conecte-se à internet uma vez para baixar o estoque; depois ele abre sem sinal.'
              : (erro?.msg ?? 'Ainda não há dados guardados.')}
        </p>
      </div>
    )
  const idade = idadeDados(estoque.fetchedAt)
  const consumoDoPeriodo =
    estoque.consumo && estoque.consumo.de === periodo.de && estoque.consumo.ate === periodo.ate
  return (
    <div className="space-y-3">
      {erro && !erro.offline && (
        <p role="alert" className="text-xs text-bad">
          {erro.msg}
        </p>
      )}
      <p className={cn('text-xs', idade.antigo ? 'text-warn' : 'text-on-surface-dim')}>
        Estoque de {idade.texto}
        {erro?.offline ? ' · sem conexão, mostrando o último guardado' : ''}
      </p>

      <Secao titulo="Tanques e depósitos">
        {estoque.ativos.length === 0 ? (
          <p className="text-sm text-on-surface-dim">
            Nenhum tanque ou depósito em uso na obra. O cadastro fica no InfraWork Web, em Acompanhamento › Estoque.
          </p>
        ) : (
          <ul className="space-y-2">
            {ordenarAtivos(estoque.ativos).map((a) => (
              <CartaoAtivo key={a.id} a={a} />
            ))}
          </ul>
        )}
      </Secao>

      <Secao titulo="Consumo">
        <SeletorPeriodo hoje={p.hoje} desde={p.producao?.desde ?? p.hoje} />
        {!consumoDoPeriodo && (
          <p className="mt-2 text-xs text-warn">
            {atualizando
              ? 'Baixando o consumo do período…'
              : estoque.consumo
                ? `Sem o consumo deste período no aparelho: mostrando o de ${rotuloPeriodo(estoque.consumo)}. Conecte-se para ver o período escolhido.`
                : 'Sem o consumo deste período no aparelho. Conecte-se para ver.'}
          </p>
        )}
        {estoque.consumo && <Consumo c={estoque.consumo} />}
      </Secao>
    </div>
  )
}

function CartaoAtivo({ a }: { a: AtivoEstoqueDto }) {
  const s = situacaoDoEstoque(a)
  const info = SITUACAO_INFO[s]
  const nivel = a.nivel == null ? null : Math.max(0, Math.min(1, a.nivel))
  const porDia = saidaPorDia(a)
  return (
    <li className="rounded-md border border-border p-3" data-testid="estoque-ativo">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium text-on-surface">
            <span className={cn('h-2.5 w-2.5 flex-shrink-0 rounded-full', TOM_FUNDO[info.tom])} />
            <span className="truncate">{a.nome}</span>
          </p>
          <p className="truncate text-xs text-on-surface-dim">
            {a.tipo === 'tanque' ? 'Tanque' : 'Depósito'} · {a.material}
          </p>
        </div>
        <span className={cn('flex-shrink-0 text-xs font-medium', TOM_TEXTO[info.tom])}>
          {info.label}
        </span>
      </div>

      {nivel !== null && (
        <div className="mt-2 flex items-center gap-2">
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-bg-elevated" aria-hidden>
            <div
              className={cn('h-full rounded-full', TOM_FUNDO[info.tom])}
              style={{ width: `${nivel * 100}%` }}
            />
          </div>
          <span className="tabular w-12 text-right text-xs text-on-surface">{pct(a.nivel, 0)}</span>
        </div>
      )}

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-on-surface-dim">Saldo</dt>
        <dd className="tabular text-right text-on-surface">
          {a.saldo == null ? 'sem saldo' : `${qtd(a.saldo)} de ${qtd(a.capacidade, a.unidade)}`}
        </dd>
        {a.estoque_minimo > 0 && (
          <>
            <dt className="text-on-surface-dim">Mínimo</dt>
            <dd className="tabular text-right text-on-surface">{qtd(a.estoque_minimo, a.unidade)}</dd>
          </>
        )}
        <dt className="text-on-surface-dim">Autonomia</dt>
        <dd className="tabular text-right font-medium text-on-surface">
          {a.autonomia_dias != null
            ? textoAutonomia(a.autonomia_dias)
            : a.saidas_14d > 0
              ? '—'
              : 'sem saída em 14 dias'}
        </dd>
        {porDia !== null && (
          <>
            <dt className="text-on-surface-dim">Saída média</dt>
            <dd className="tabular text-right text-on-surface">{qtd(porDia, `${a.unidade}/dia`)}</dd>
          </>
        )}
        {a.leitura_momento && (
          <>
            <dt className="text-on-surface-dim">Última leitura</dt>
            <dd className="tabular text-right text-on-surface">
              {dataHora(a.leitura_momento)}
              {a.leitura_diferenca != null && a.leitura_diferenca !== 0
                ? ` (${a.leitura_diferenca > 0 ? '+' : '−'}${qtd(Math.abs(a.leitura_diferenca), a.unidade)})`
                : ''}
            </dd>
          </>
        )}
      </dl>
    </li>
  )
}

const dataHora = (iso: string): string =>
  new Date(iso)
    .toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    .replace(',', '')

function Consumo({ c }: { c: NonNullable<CatEstoque['consumo']> }) {
  if (c.materiais.length === 0 && c.combustiveis.length === 0)
    return (
      <p className="mt-3 text-sm text-on-surface-dim">
        Sem consumo para comparar no período. Ele aparece quando um serviço controla material (Planejamento ›
        Parametrização) ou quando a composição de um serviço produzido tem combustível.
      </p>
    )
  // material sem nada no período (sem produção, sem lançamento, sem saída) vai numa linha só, no fim
  const comMovimento = c.materiais.filter((m) => !materialParado(m))
  const parados = c.materiais.filter(materialParado)
  return (
    <div className="mt-3 space-y-4">
      {c.materiais.length > 0 && (
        <div>
          <h3 className="rotulo mb-1.5">Materiais</h3>
          <ul className="space-y-2">
            {comMovimento.map((m) => (
              <CartaoMaterial key={m.recurso_id} m={m} />
            ))}
          </ul>
          {parados.length > 0 && (
            <p className="mt-2 text-xs text-on-surface-dim" data-testid="consumo-parados">
              Sem produção, lançamento nem saída no período: {parados.map((m) => m.nome).join(', ')}.
            </p>
          )}
        </div>
      )}
      {c.combustiveis.length > 0 && (
        <div>
          <h3 className="rotulo mb-1.5">Combustível</h3>
          <ul className="space-y-2">
            {c.combustiveis.map((x) => (
              <CartaoCombustivel key={x.recurso_id} c={x} />
            ))}
          </ul>
          <p className="mt-2 text-xs text-on-surface-dim">
            A saída dos tanques inclui o que não passa pela produção, como veículos de apoio e da administração.
          </p>
        </div>
      )}
    </div>
  )
}

/** Uma linha "rótulo · valor · diferença sobre a composição". */
function Linha({
  rotulo,
  valor,
  diferenca,
  forte,
}: {
  rotulo: string
  valor: ReactNode
  diferenca?: number | null
  forte?: boolean
}) {
  const texto = textoDiferenca(diferenca ?? null)
  const tom: Tom = tomDiferenca(diferenca ?? null)
  return (
    <div className="flex items-baseline gap-2 text-xs">
      <span className="min-w-0 flex-1 text-on-surface-dim">{rotulo}</span>
      <span className={cn('tabular text-right text-on-surface', forte && 'font-medium')}>{valor}</span>
      <span
        className={cn(
          'tabular w-14 flex-shrink-0 text-right',
          tom === 'muted' ? 'text-on-surface-dim' : TOM_TEXTO[tom],
          tom !== 'muted' && 'font-medium',
        )}
      >
        {texto ?? ''}
      </span>
    </div>
  )
}

const Nada = ({ children }: { children: ReactNode }) => (
  <span className="font-normal italic text-on-surface-dim">{children}</span>
)

function CartaoMaterial({ m }: { m: ConsumoMaterialDto }) {
  const [aberto, setAberto] = useState(false)
  const pedeDetalhe = m.servicos.length > 0 || m.ativos.length > 0 || m.outros.composicao > 0
  return (
    <li className="rounded-md border border-border p-3" data-testid="consumo-material">
      <p className="mb-1.5 font-medium text-on-surface">
        {m.nome} <span className="text-xs font-normal text-on-surface-dim">({m.unidade})</span>
      </p>
      <div className="space-y-1">
        <Linha
          rotulo="Pela composição"
          valor={
            m.composicao === null ? (
              <Nada>{m.servicos.length === 0 ? 'sem produção' : 'fora da composição'}</Nada>
            ) : (
              qtd(m.composicao)
            )
          }
        />
        <Linha rotulo="Lançado" valor={qtd(m.lancado)} diferenca={diferencaPct(m.lancado, m.composicao)} forte />
        <Linha
          rotulo="Saiu do estoque"
          valor={m.estoque === null ? <Nada>sem estoque</Nada> : qtd(m.estoque)}
          diferenca={diferencaPct(m.estoque, m.composicao)}
          forte
        />
      </div>
      {pedeDetalhe && (
        <BotaoDetalhe aberto={aberto} nome={m.nome} onClick={() => setAberto((x) => !x)} />
      )}
      {aberto && (
        <div className="mt-2 space-y-2 border-t border-border pt-2">
          {m.servicos.map((s) => (
            <div key={s.item_orcamentario_id}>
              <p className="truncate text-xs text-on-surface">
                {s.codigo ? `${s.codigo} · ` : ''}
                {s.descricao}
              </p>
              <p className="text-xs text-on-surface-dim">
                {qtd(s.produzido, s.unidade)} produzidos · {contar(s.producoes, 'lançamento', 'lançamentos')}
                {s.producoes_sem_material > 0
                  ? ` (${s.producoes_sem_material} sem o material)`
                  : ''}
              </p>
              <div className="mt-0.5 space-y-0.5">
                <Linha
                  rotulo="Pela composição"
                  valor={s.composicao === null ? <Nada>fora da composição</Nada> : qtd(s.composicao)}
                />
                {s.controla && (
                  <Linha
                    rotulo="Lançado"
                    valor={qtd(s.lancado)}
                    diferenca={diferencaPct(s.lancado, s.composicao)}
                  />
                )}
                {s.lancado_sem_conversao.map((x) => (
                  <p key={x.unidade} className="text-xs text-warn">
                    Lançado em {x.unidade}, sem conversão para {m.unidade}: {qtd(x.quantidade, x.unidade)}
                  </p>
                ))}
              </div>
            </div>
          ))}
          {m.outros.composicao > 0 && (
            <Linha
              rotulo={`Outros serviços pela composição (${m.outros.servicos})`}
              valor={qtd(m.outros.composicao)}
            />
          )}
          {m.ativos.map((x) => (
            <Linha
              key={x.id}
              rotulo={`Saída: ${x.nome}`}
              valor={
                x.sem_conversao > 0 ? (
                  <span className="text-warn">{qtd(x.sem_conversao, x.unidade)} sem conversão</span>
                ) : (
                  qtd(x.convertido)
                )
              }
            />
          ))}
        </div>
      )}
    </li>
  )
}

function CartaoCombustivel({ c }: { c: ConsumoCombustivelDto }) {
  const [aberto, setAberto] = useState(false)
  const pedeDetalhe = c.servicos.length > 0 || c.ativos.length > 0
  return (
    <li className="rounded-md border border-border p-3" data-testid="consumo-combustivel">
      <p className="mb-1.5 font-medium text-on-surface">
        {c.nome} <span className="text-xs font-normal text-on-surface-dim">({c.unidade})</span>
      </p>
      <div className="space-y-1">
        <Linha
          rotulo="Pelas composições"
          valor={c.servicos.length === 0 ? <Nada>sem produção</Nada> : qtd(c.composicao)}
        />
        <Linha
          rotulo="Saiu do estoque"
          valor={c.estoque === null ? <Nada>sem tanque</Nada> : qtd(c.estoque)}
          diferenca={diferencaPct(c.estoque, c.composicao)}
          forte
        />
      </div>
      {pedeDetalhe && (
        <BotaoDetalhe aberto={aberto} nome={c.nome} onClick={() => setAberto((x) => !x)} />
      )}
      {aberto && (
        <div className="mt-2 space-y-1 border-t border-border pt-2">
          {c.servicos.map((s, i) => (
            <Linha
              key={s.item_orcamentario_id ?? i}
              rotulo={`${s.codigo ? `${s.codigo} · ` : ''}${s.descricao ?? ''} (${qtd(s.produzido, s.unidade)})`}
              valor={qtd(s.composicao)}
            />
          ))}
          {c.ativos.map((x) => (
            <Linha key={x.id} rotulo={`Saída: ${x.nome}`} valor={qtd(x.convertido)} />
          ))}
        </div>
      )}
    </li>
  )
}

function BotaoDetalhe({
  aberto,
  nome,
  onClick,
}: {
  aberto: boolean
  nome: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={aberto}
      className="mt-1 flex min-h-touch w-full items-center justify-center gap-1 text-xs font-medium text-accent"
    >
      {aberto ? 'Fechar o detalhe' : 'Por serviço e tanque'}
      <span className="sr-only"> de {nome}</span>
      <ChevronDown className={cn('h-4 w-4 transition-transform', aberto && 'rotate-180')} aria-hidden />
    </button>
  )
}
