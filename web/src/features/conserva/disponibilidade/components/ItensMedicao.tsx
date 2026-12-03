/**
 * Cadastro da medição por disponibilidade, no Cadastro da conserva: os grupos do contrato (com a equipe que lança a
 * produção e a apropriação do rateio por projeto), os itens (pessoa, equipamento ou kit, com a quantidade mobilizada,
 * o preço exato, o contratado e o medido antes do sistema), as equipes extras e o rateio por município. A carga
 * inteira vem da importação do boletim do cliente na Medição; aqui se ajusta item a item.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { EstadoConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { InputMascara } from '@/components/ui/input-mascara'
import { Secao } from '@/components/ui/secao'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useEquipes } from '@/features/planejamento/hooks/equipes'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { formatNumber, parseNumero } from '@/lib/format'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { fmtBRL } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { ObraContrato } from '@/types/conserva'
import type {
  ContratoMedicaoItem,
  ContratoRateioLinha,
  ModoItemMedicao
} from '@/types/conserva-medicao'
import {
  useItensMedicao,
  useRateioContrato,
  useSalvarItensMedicao,
  useSalvarRateio,
  type GrupoComItens
} from '../hooks'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

type Dialogo =
  | { tipo: 'grupo'; extra: boolean; grupo: GrupoComItens | null }
  | { tipo: 'item'; grupo: GrupoComItens; item: ContratoMedicaoItem | null }
  | { tipo: 'rateio' }

export function SecaoItensMedicao({
  obraId,
  contratos,
  podeGravar
}: {
  obraId: string
  contratos: ObraContrato[]
  podeGravar: boolean
}): ReactNode {
  const disp = contratos.filter((c) => c.forma_medicao === 'disponibilidade')
  const [contratoId, setContratoId] = useState<string | null>(null)
  const contrato = disp.find((c) => c.id === contratoId) ?? disp[0] ?? null
  const itens = useItensMedicao(contrato?.id)
  const rateio = useRateioContrato(contrato?.id)
  const { data: equipes = [] } = useEquipes(obraId)
  const salvar = useSalvarItensMedicao()
  const confirm = useConfirm()
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const motivo = podeGravar
    ? undefined
    : 'Só quem cuida do orçamento da obra altera os itens da medição'

  if (!contrato) return null
  const grupos = itens.data ?? []
  const nomeEquipe = (id: string | null): string | null =>
    equipes.find((e) => e.id === id)?.nome ?? null

  const remover = async (
    titulo: string,
    descricao: string,
    dados: Parameters<typeof salvar.mutateAsync>[0]['dados']
  ): Promise<void> => {
    if (
      !(await confirm({
        title: titulo,
        description: descricao,
        confirmLabel: 'Excluir',
        variant: 'danger'
      }))
    )
      return
    try {
      await salvar.mutateAsync({ contrato_id: contrato.id, dados })
      toast.success('Excluído.')
    } catch (e) {
      toast.error(`Não foi possível excluir. ${(e as Error).message}`)
    }
  }

  return (
    <Secao
      titulo="Itens da medição"
      nota="Contrato medido por disponibilidade: grupos, itens, equipes extras e rateio. A importação do boletim (em Medição) carrega tudo de uma vez."
      semRecuo
      acoes={
        <div className="flex flex-wrap items-center gap-2">
          {disp.length > 1 ? (
            <Select
              aria-label="Contrato"
              value={contrato.id}
              onChange={(e) => setContratoId(e.target.value)}
              className="w-64"
            >
              {disp.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome ?? c.numero}
                </option>
              ))}
            </Select>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={!podeGravar}
            title={motivo}
            onClick={() => setDialogo({ tipo: 'grupo', extra: false, grupo: null })}
          >
            <Plus size={12} /> Grupo
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!podeGravar}
            title={motivo}
            onClick={() => setDialogo({ tipo: 'grupo', extra: true, grupo: null })}
          >
            <Plus size={12} /> Equipe extra
          </Button>
        </div>
      }
    >
      <EstadoConsulta
        consulta={itens}
        oQue="os itens da medição"
        vazio={grupos.length === 0}
        textoVazio="O contrato ainda não tem itens. Importe o boletim do cliente em Medição ou cadastre os grupos aqui."
        className="px-4 pb-4"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <caption className="sr-only">
              Grupos e itens da medição do contrato {contrato.nome ?? contrato.numero}
            </caption>
            <thead>
              <tr className={CAB}>
                <th scope="col" className="px-4 py-2 font-semibold">
                  Grupo e item
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  Unid.
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Mobilizado
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Preço unitário
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Contratado
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  Medido antes
                </th>
                <th scope="col" className="w-28 px-2 py-2">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <GrupoLinhas
                  key={g.id}
                  g={g}
                  equipe={nomeEquipe(g.equipe_id)}
                  podeGravar={podeGravar}
                  aoEditar={() => setDialogo({ tipo: 'grupo', extra: g.extra, grupo: g })}
                  aoNovoItem={() => setDialogo({ tipo: 'item', grupo: g, item: null })}
                  aoEditarItem={(it) => setDialogo({ tipo: 'item', grupo: g, item: it })}
                  aoExcluir={() =>
                    void remover(
                      `Excluir o grupo ${g.nome}?`,
                      `Sai com ${contar(g.itens.length, 'item', 'itens')} e a presença deles. Medição fechada guarda o retrato e não muda.`,
                      { grupos: [{ id: g.id, remover: true }] }
                    )
                  }
                  aoExcluirItem={(it) =>
                    void remover(
                      `Excluir o item ${it.descricao}?`,
                      'Sai com a presença dele. Medição fechada guarda o retrato e não muda.',
                      { grupos: [{ id: g.id, itens: [{ id: it.id, remover: true }] }] }
                    )
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      </EstadoConsulta>

      <div className="border-t border-border px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-text">
            <span className="font-medium">Rateio por município</span>{' '}
            <span className="text-text-muted">
              {contrato.rateio_municipio === 'producao'
                ? 'pela produção lançada no trecho de cada município'
                : 'por percentual fixo'}
            </span>
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={!podeGravar}
            title={motivo}
            onClick={() => setDialogo({ tipo: 'rateio' })}
          >
            <Pencil size={12} /> Editar rateio
          </Button>
        </div>
        <EstadoConsulta
          consulta={rateio}
          oQue="o rateio"
          vazio={(rateio.data ?? []).length === 0}
          textoVazio="Sem rateio por município."
        >
          <ul className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-xs text-text-muted sm:grid-cols-2 xl:grid-cols-3">
            {(rateio.data ?? []).map((l) => (
              <li
                key={l.id ?? `${l.municipio}${l.centro_custo}`}
                className="flex justify-between gap-2"
              >
                <span className="truncate text-text">
                  {l.municipio}
                  {l.rodovia ? ` · ${l.rodovia}` : ''}
                </span>
                <span className="tabular">
                  {contrato.rateio_municipio === 'producao'
                    ? l.km_inicial != null
                      ? `km ${formatNumber(l.km_inicial, 3)} a ${formatNumber(l.km_final ?? 0, 3)}`
                      : '—'
                    : l.percentual != null
                      ? `${formatNumber(l.percentual * 100, 4)}%`
                      : '—'}
                </span>
              </li>
            ))}
          </ul>
        </EstadoConsulta>
      </div>

      {dialogo?.tipo === 'grupo' ? (
        <GrupoMedicaoDialog
          contratoId={contrato.id}
          extra={dialogo.extra}
          grupo={dialogo.grupo}
          equipes={equipes.filter((e) => e.ativo)}
          proximaOrdem={(grupos.length + 1) * 10}
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {dialogo?.tipo === 'item' ? (
        <ItemMedicaoDialog
          contratoId={contrato.id}
          grupo={dialogo.grupo}
          item={dialogo.item}
          onClose={() => setDialogo(null)}
        />
      ) : null}
      {dialogo?.tipo === 'rateio' ? (
        <RateioMunicipioDialog
          obraId={obraId}
          contrato={contrato}
          linhas={rateio.data ?? []}
          onClose={() => setDialogo(null)}
        />
      ) : null}
    </Secao>
  )
}

function GrupoLinhas({
  g,
  equipe,
  podeGravar,
  aoEditar,
  aoNovoItem,
  aoEditarItem,
  aoExcluir,
  aoExcluirItem
}: {
  g: GrupoComItens
  equipe: string | null
  podeGravar: boolean
  aoEditar: () => void
  aoNovoItem: () => void
  aoEditarItem: (it: ContratoMedicaoItem) => void
  aoExcluir: () => void
  aoExcluirItem: (it: ContratoMedicaoItem) => void
}): ReactNode {
  const contratado = g.itens.reduce(
    (s, i) => s + (i.quantidade_contratada ?? 0) * i.preco_unitario,
    0
  )
  return (
    <>
      <tr className={cn('border-b border-border bg-bg-elevated', !g.ativo && 'opacity-60')}>
        <th scope="row" colSpan={4} className="px-4 py-1.5 text-left font-semibold text-text">
          {g.extra ? (
            <Badge variant="warn">Extra</Badge>
          ) : (
            <span className="tabular text-text-dim">{g.codigo}</span>
          )}{' '}
          {g.nome}
          <span className="ml-2 text-xs font-normal text-text-muted">
            {[equipe ? `equipe ${equipe}` : null, g.apropriacao, !g.ativo ? 'inativo' : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </th>
        <td className="px-2 py-1.5 text-right tabular font-medium text-text">
          {g.extra ? '—' : fmtBRL(contratado)}
        </td>
        <td />
        <td className="whitespace-nowrap px-2 py-1.5 text-right">
          {podeGravar ? (
            <>
              <IconButton
                size="sm"
                variant="accent"
                aria-label={`Novo item em ${g.nome}`}
                onClick={aoNovoItem}
              >
                <Plus size={14} />
              </IconButton>
              <IconButton
                size="sm"
                variant="accent"
                aria-label={`Editar o grupo ${g.nome}`}
                onClick={aoEditar}
              >
                <Pencil size={14} />
              </IconButton>
              <IconButton
                size="sm"
                variant="danger"
                aria-label={`Excluir o grupo ${g.nome}`}
                onClick={aoExcluir}
              >
                <Trash2 size={14} />
              </IconButton>
            </>
          ) : null}
        </td>
      </tr>
      {g.itens.map((it) => (
        <tr
          key={it.id}
          className={cn('border-b border-border last:border-b-0', !it.ativo && 'opacity-60')}
        >
          <td className="py-1 pl-8 pr-2 text-text">
            <span className="tabular text-text-dim">{it.codigo ? `${it.codigo} ` : ''}</span>
            {it.descricao}
            {it.modo === 'quantidade' ? (
              <span className="ml-1 text-xs text-text-muted">(por quantidade)</span>
            ) : null}
          </td>
          <td className="px-2 py-1 text-text-muted">{it.unidade}</td>
          <td className="px-2 py-1 text-right tabular text-text-muted">
            {it.modo === 'quantidade' ? '—' : formatNumber(it.mobilizada, 2)}
          </td>
          <td className="px-2 py-1 text-right tabular text-text">
            {formatNumber(it.preco_unitario, 6)}
          </td>
          <td className="px-2 py-1 text-right tabular text-text-muted">
            {it.quantidade_contratada == null ? '—' : formatNumber(it.quantidade_contratada, 4)}
          </td>
          <td className="px-2 py-1 text-right tabular text-text-muted">
            {it.acumulado_inicial ? formatNumber(it.acumulado_inicial, 6) : '—'}
          </td>
          <td className="whitespace-nowrap px-2 py-1 text-right">
            {podeGravar ? (
              <>
                <IconButton
                  size="sm"
                  variant="accent"
                  aria-label={`Editar o item ${it.descricao}`}
                  onClick={() => aoEditarItem(it)}
                >
                  <Pencil size={14} />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="danger"
                  aria-label={`Excluir o item ${it.descricao}`}
                  onClick={() => aoExcluirItem(it)}
                >
                  <Trash2 size={14} />
                </IconButton>
              </>
            ) : null}
          </td>
        </tr>
      ))}
    </>
  )
}

// ── Grupo ──────────────────────────────────────────────────────────────────────────────────────────────────

export function GrupoMedicaoDialog({
  contratoId,
  extra,
  grupo,
  equipes,
  proximaOrdem,
  onClose
}: {
  contratoId: string
  extra: boolean
  grupo: GrupoComItens | null
  equipes: { id: string; nome: string }[]
  proximaOrdem: number
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarItensMedicao()
  const [f, setF] = useState({
    nome: grupo?.nome ?? '',
    codigo: grupo?.codigo ?? '',
    equipe_id: grupo?.equipe_id ?? '',
    apropriacao: grupo?.apropriacao ?? '',
    ativo: grupo?.ativo ?? true
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erroNome = tentou && !f.nome.trim() ? 'Informe o nome.' : undefined
  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (!f.nome.trim()) return
    salvar.mutate(
      {
        contrato_id: contratoId,
        dados: {
          grupos: [
            {
              ...(grupo ? { id: grupo.id } : { ordem: proximaOrdem }),
              nome: f.nome.trim(),
              extra,
              codigo: extra ? null : f.codigo.trim() || null,
              equipe_id: f.equipe_id || null,
              apropriacao: f.apropriacao.trim() || null,
              ativo: f.ativo
            }
          ]
        }
      },
      {
        onSuccess: () => {
          toast.success(grupo ? 'Grupo salvo.' : 'Grupo criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o grupo. ${er.message}`)
      }
    )
  }
  const titulo = grupo ? grupo.nome : extra ? 'Nova equipe extra' : 'Novo grupo'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            {extra
              ? 'Equipe cobrada à parte do contrato, com preço próprio, na mesma regra de presença.'
              : 'Grupo da planilha do contrato (uma equipe). A equipe liga a produção lançada ao valor medido no painel.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            {!extra ? (
              <Campo rotulo="Número">
                <Input
                  value={f.codigo}
                  onChange={(x) => setF({ ...f, codigo: x.target.value })}
                  placeholder="Ex.: 1"
                />
              </Campo>
            ) : null}
            <Campo
              rotulo="Nome"
              obrigatorio
              erro={erroNome}
              className={extra ? 'sm:col-span-4' : 'sm:col-span-3'}
            >
              <Input
                value={f.nome}
                onChange={(x) => setF({ ...f, nome: x.target.value })}
                placeholder={extra ? 'Ex.: Limpa rodas' : 'Ex.: Equipe de roçada manual'}
                data-foco-inicial=""
              />
            </Campo>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="Equipe que lança a produção">
              <Select
                value={f.equipe_id}
                onChange={(x) => setF({ ...f, equipe_id: x.target.value })}
              >
                <option value="">Nenhuma</option>
                {equipes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.nome}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo rotulo="Apropriação (rateio por projeto)" dica="Ex.: 6.509.01 CON.MAN.01">
              <Input
                value={f.apropriacao}
                onChange={(x) => setF({ ...f, apropriacao: x.target.value })}
              />
            </Campo>
          </div>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={f.ativo}
              onChange={(x) => setF({ ...f, ativo: x.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Grupo ativo (inativo some da grade de presença)
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar grupo'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Item ───────────────────────────────────────────────────────────────────────────────────────────────────

export function ItemMedicaoDialog({
  contratoId,
  grupo,
  item,
  onClose
}: {
  contratoId: string
  grupo: GrupoComItens
  item: ContratoMedicaoItem | null
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarItensMedicao()
  const [f, setF] = useState({
    codigo: item?.codigo ?? '',
    descricao: item?.descricao ?? '',
    unidade: item?.unidade ?? 'vb/mês',
    modo: (item?.modo ?? 'disponibilidade') as ModoItemMedicao,
    mobilizada: numeroParaCampo(item?.mobilizada ?? 1, 4),
    preco: numeroParaCampo(item?.preco_unitario ?? null, 6),
    contratada: numeroParaCampo(item?.quantidade_contratada ?? null, 6),
    acumulado: numeroParaCampo(item?.acumulado_inicial ?? 0, 6),
    ativo: item?.ativo ?? true
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const preco = parseNumero(f.preco)
  const mobilizada = parseNumero(f.mobilizada)
  const erros: Partial<Record<'descricao' | 'unidade' | 'preco' | 'mobilizada', string>> = {}
  if (!f.descricao.trim()) erros.descricao = 'Informe a descrição.'
  if (!f.unidade.trim()) erros.unidade = 'Informe a unidade.'
  if (preco == null || preco < 0) erros.preco = 'Informe o preço unitário.'
  if (f.modo === 'disponibilidade' && (mobilizada == null || mobilizada <= 0))
    erros.mobilizada = 'Quantos ficam à disposição (maior que zero).'
  const e = (k: keyof typeof erros): string | undefined => (tentou ? erros[k] : undefined)
  const doOrcamento = !!item?.receita_id
  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        contrato_id: contratoId,
        dados: {
          grupos: [
            {
              id: grupo.id,
              itens: [
                {
                  ...(item ? { id: item.id } : { ordem: (grupo.itens.length + 1) * 10 }),
                  codigo: grupo.extra ? null : f.codigo.trim() || null,
                  descricao: f.descricao.trim(),
                  unidade: f.unidade.trim(),
                  modo: f.modo,
                  mobilizada: mobilizada ?? 1,
                  preco_unitario: preco ?? 0,
                  ...(grupo.extra || doOrcamento
                    ? {}
                    : { quantidade_contratada: parseNumero(f.contratada) }),
                  acumulado_inicial: parseNumero(f.acumulado) ?? 0,
                  ativo: f.ativo
                }
              ]
            }
          ]
        }
      },
      {
        onSuccess: () => {
          toast.success(item ? 'Item salvo.' : 'Item criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o item. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>{item ? item.descricao : `Novo item em ${grupo.nome}`}</DialogTitle>
          <DialogDescription>
            Por disponibilidade: a presença dia a dia, ponderada, dividida pelos dias úteis do mês,
            vezes o preço. Por quantidade (km, un): a soma do período vezes o preço.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            {!grupo.extra ? (
              <Campo rotulo="Número">
                <Input
                  value={f.codigo}
                  onChange={(x) => setF({ ...f, codigo: x.target.value })}
                  placeholder="Ex.: 1.1"
                />
              </Campo>
            ) : null}
            <Campo
              rotulo="Descrição"
              obrigatorio
              erro={e('descricao')}
              className={grupo.extra ? 'sm:col-span-3' : 'sm:col-span-2'}
            >
              <Input
                value={f.descricao}
                onChange={(x) => setF({ ...f, descricao: x.target.value })}
                placeholder="Ex.: Encarregado"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Unidade" obrigatorio erro={e('unidade')}>
              <Input value={f.unidade} onChange={(x) => setF({ ...f, unidade: x.target.value })} />
            </Campo>
          </div>
          <Segmentado
            rotulo="Como mede"
            valor={f.modo}
            aoMudar={(v) => setF({ ...f, modo: v })}
            tamanho="sm"
            opcoes={[
              { valor: 'disponibilidade', rotulo: 'Por disponibilidade' },
              { valor: 'quantidade', rotulo: 'Por quantidade' }
            ]}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Campo
              rotulo="Mobilizado"
              obrigatorio={f.modo === 'disponibilidade'}
              erro={e('mobilizada')}
              dica="A equipe completa"
            >
              <Input
                mascara="decimal"
                casas={4}
                value={f.mobilizada}
                onChange={(x) => setF({ ...f, mobilizada: x.target.value })}
                className="text-right tabular"
                disabled={f.modo === 'quantidade'}
                title={
                  f.modo === 'quantidade' ? 'Item por quantidade não tem mobilização' : undefined
                }
              />
            </Campo>
            <Campo
              rotulo="Preço unitário (R$)"
              obrigatorio
              erro={e('preco')}
              dica="Até 6 casas, como o contrato"
            >
              <Input
                mascara="decimal"
                casas={6}
                value={f.preco}
                onChange={(x) => setF({ ...f, preco: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
            <Campo
              rotulo="Quantidade contratada"
              dica={
                grupo.extra
                  ? 'Extra não tem contratado'
                  : doOrcamento
                    ? 'Vem do orçamento (aditivos)'
                    : 'Unidades × meses'
              }
            >
              <Input
                mascara="decimal"
                casas={6}
                value={f.contratada}
                onChange={(x) => setF({ ...f, contratada: x.target.value })}
                className="text-right tabular"
                disabled={grupo.extra || doOrcamento}
                title={
                  grupo.extra
                    ? 'Equipe extra não tem quantidade contratada'
                    : doOrcamento
                      ? 'O contratado segue a receita do orçamento; mude por aditivo'
                      : undefined
                }
              />
            </Campo>
            <Campo rotulo="Medido antes do sistema" dica="Quantidade dos boletins anteriores">
              <Input
                mascara="decimal"
                casas={6}
                value={f.acumulado}
                onChange={(x) => setF({ ...f, acumulado: x.target.value })}
                className="text-right tabular"
              />
            </Campo>
          </div>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={f.ativo}
              onChange={(x) => setF({ ...f, ativo: x.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Item ativo
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar item'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Rateio por município ───────────────────────────────────────────────────────────────────────────────────

interface LinhaRateioForm {
  chave: number
  municipio: string
  rodovia: string
  centro_custo: string
  percentual: string
  trecho_id: string
  km_inicial: string
  km_final: string
}

export function RateioMunicipioDialog({
  obraId,
  contrato,
  linhas,
  onClose
}: {
  obraId: string
  contrato: ObraContrato
  linhas: ContratoRateioLinha[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarRateio()
  const { data: trechos = [] } = useObraTrechos(obraId)
  const [modo, setModo] = useState(contrato.rateio_municipio)
  const [chave, setChave] = useState(linhas.length + 1)
  const [ls, setLs] = useState<LinhaRateioForm[]>(() =>
    linhas.map((l, i) => ({
      chave: i,
      municipio: l.municipio,
      rodovia: l.rodovia ?? '',
      centro_custo: l.centro_custo ?? '',
      percentual: numeroParaCampo(l.percentual == null ? null : l.percentual * 100, 6),
      trecho_id: l.trecho_id ?? '',
      km_inicial: numeroParaCampo(l.km_inicial, 3),
      km_final: numeroParaCampo(l.km_final, 3)
    }))
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const producao = modo === 'producao'
  const soma = ls.reduce((s, l) => s + (parseNumero(l.percentual) ?? 0), 0)
  const semNome = ls.some((l) => !l.municipio.trim())
  const somaErrada = !producao && ls.length > 0 && Math.abs(soma - 100) > 0.0001
  const semKm =
    producao &&
    ls.some(
      (l) => !l.trecho_id || parseNumero(l.km_inicial) == null || parseNumero(l.km_final) == null
    )
  const muda = (chaveLinha: number, p: Partial<LinhaRateioForm>): void =>
    setLs((xs) => xs.map((l) => (l.chave === chaveLinha ? { ...l, ...p } : l)))
  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (semNome || somaErrada || semKm) return
    salvar.mutate(
      {
        contrato_id: contrato.id,
        modo,
        linhas: ls.map((l) => ({
          municipio: l.municipio.trim(),
          rodovia: l.rodovia.trim() || null,
          centro_custo: l.centro_custo.trim() || null,
          percentual: producao ? null : (parseNumero(l.percentual) ?? 0) / 100,
          trecho_id: producao ? l.trecho_id || null : null,
          km_inicial: producao ? parseNumero(l.km_inicial) : null,
          km_final: producao ? parseNumero(l.km_final) : null
        }))
      },
      {
        onSuccess: () => {
          toast.success('Rateio salvo.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o rateio. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>Rateio por município</DialogTitle>
          <DialogDescription>
            Como o valor do contrato se divide entre os municípios (e os centros de custo do
            cliente) no boletim.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <Segmentado
            rotulo="Como rateia"
            valor={modo}
            aoMudar={setModo}
            tamanho="sm"
            opcoes={[
              { valor: 'percentual', rotulo: 'Percentual fixo' },
              { valor: 'producao', rotulo: 'Pela produção no trecho' }
            ]}
          />
          <p className="text-xs text-text-muted">
            {producao
              ? 'Cada município é um intervalo de km de um local; a parte dele é a proporção dos dias com produção lançada no intervalo.'
              : 'Cada município recebe o seu percentual do valor do período. A soma precisa dar 100%.'}
          </p>
          <div className="max-h-[50vh] overflow-auto rounded border border-border">
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">Linhas do rateio por município</caption>
              <thead>
                <tr className={CAB}>
                  <th scope="col" className="px-2 py-1.5">
                    Município
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    Rodovia
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    Centro de custo
                  </th>
                  {producao ? (
                    <>
                      <th scope="col" className="px-2 py-1.5">
                        Local
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-right">
                        km inicial
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-right">
                        km final
                      </th>
                    </>
                  ) : (
                    <th scope="col" className="px-2 py-1.5 text-right">
                      %
                    </th>
                  )}
                  <th scope="col" className="w-10 px-2 py-1.5">
                    <span className="sr-only">Remover</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {ls.map((l, i) => (
                  <tr key={l.chave} className="border-b border-border last:border-b-0">
                    <td className="p-1">
                      <Input
                        aria-label={`Município da linha ${i + 1}`}
                        aria-invalid={tentou && !l.municipio.trim() ? true : undefined}
                        value={l.municipio}
                        onChange={(x) => muda(l.chave, { municipio: x.target.value })}
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        aria-label={`Rodovia da linha ${i + 1}`}
                        value={l.rodovia}
                        onChange={(x) => muda(l.chave, { rodovia: x.target.value })}
                        className="w-28"
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        aria-label={`Centro de custo da linha ${i + 1}`}
                        value={l.centro_custo}
                        onChange={(x) => muda(l.chave, { centro_custo: x.target.value })}
                        className="w-40"
                      />
                    </td>
                    {producao ? (
                      <>
                        <td className="p-1">
                          <Select
                            aria-label={`Local da linha ${i + 1}`}
                            value={l.trecho_id}
                            onChange={(x) => muda(l.chave, { trecho_id: x.target.value })}
                            className="w-40"
                          >
                            <option value="">Escolha</option>
                            {trechos.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.nome}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="p-1">
                          <InputMascara
                            mascara="decimal"
                            casas={3}
                            aria-label={`km inicial da linha ${i + 1}`}
                            value={l.km_inicial}
                            onChange={(x) => muda(l.chave, { km_inicial: x.target.value })}
                            className="w-24 text-right tabular"
                          />
                        </td>
                        <td className="p-1">
                          <InputMascara
                            mascara="decimal"
                            casas={3}
                            aria-label={`km final da linha ${i + 1}`}
                            value={l.km_final}
                            onChange={(x) => muda(l.chave, { km_final: x.target.value })}
                            className="w-24 text-right tabular"
                          />
                        </td>
                      </>
                    ) : (
                      <td className="p-1">
                        <InputMascara
                          mascara="decimal"
                          casas={6}
                          aria-label={`Percentual da linha ${i + 1}`}
                          value={l.percentual}
                          onChange={(x) => muda(l.chave, { percentual: x.target.value })}
                          className="w-28 text-right tabular"
                        />
                      </td>
                    )}
                    <td className="p-1 text-right">
                      <IconButton
                        size="sm"
                        variant="danger"
                        aria-label={`Remover a linha ${i + 1}`}
                        onClick={() => setLs((xs) => xs.filter((x) => x.chave !== l.chave))}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setLs((xs) => [
                  ...xs,
                  {
                    chave,
                    municipio: '',
                    rodovia: '',
                    centro_custo: '',
                    percentual: '',
                    trecho_id: '',
                    km_inicial: '',
                    km_final: ''
                  }
                ])
                setChave(chave + 1)
              }}
            >
              <Plus size={12} /> Linha
            </Button>
            {!producao ? (
              <span
                className={cn(
                  'text-sm tabular',
                  somaErrada ? 'font-medium text-danger' : 'text-text-muted'
                )}
              >
                Soma {formatNumber(soma, 4)}%
              </span>
            ) : null}
          </div>
          {tentou && (semNome || somaErrada || semKm) ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {semNome
                ? 'Toda linha precisa do município.'
                : somaErrada
                  ? 'Os percentuais precisam somar 100%.'
                  : 'Toda linha precisa do local e dos km inicial e final.'}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar rateio'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
