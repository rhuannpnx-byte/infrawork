/**
 * Nova demanda (o pedido que chega por mensagem) ou edição de uma demanda: tipo, número, quem mandou, quando chegou,
 * prazo e os itens (local, km, lado, elemento, ação, detalhe, prazo próprio, equipe ou frente e a foto de evidência).
 * Grava por `demanda_salvar`, numa transação; na edição só vai o que mudou.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ImagePlus, Plus, Trash2, Undo2 } from 'lucide-react'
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
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { parseNumero } from '@/lib/format'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { contar, rotuloDemandaItemSituacao, rotuloLado } from '@/lib/rotulos'
import { posicaoDoKm } from '@/lib/xlsx/conserva/layouts'
import { momentoLocal } from '@/lib/xlsx/demandas/montar'
import { LADOS, type Lado } from '@/types/conserva'
import type {
  DemandaEntrada,
  DemandaFotoEntrada,
  DemandaItemEntrada,
  DemandaItemSituacao,
  DemandaResumo
} from '@/types/demandas'
import { obraTemOrganograma, opcoesDeEquipe, type EquipeDaObra } from '../equipes-da-obra'
import { descartarArquivos, subirArquivos } from '../fotos'
import { carregarItens, useSalvarDemanda, type TipoDemandaComUso } from '../hooks'
import { agoraCampoDataHora, paraCampoDataHora } from '../prazo'
import { kmDoItem, type NumeracaoDoLocal } from '../resposta'
import { AREA_TEXTO } from './AtenderDialog'

export interface LocalDoForm extends NumeracaoDoLocal {
  nome: string
  tipo: 'eixo' | 'area'
  lado_rotulos?: Partial<Record<Lado, string>> | null
}

interface ItemForm {
  chave: string
  id?: string
  situacao?: DemandaItemSituacao
  producoes?: number
  fotosEvidencia?: number
  kmComoVeio?: string | null
  remover?: boolean
  grupo: string
  equipe_id: string
  frente_id: string
  trecho_id: string
  lado: '' | Lado
  km_ini: string
  km_fim: string
  elemento: string
  acao: string
  detalhe: string
  prazo: string
  arquivos: File[]
}

const novoItem = (base?: Partial<ItemForm>): ItemForm => ({
  chave: crypto.randomUUID(),
  grupo: '',
  equipe_id: '',
  frente_id: '',
  trecho_id: '',
  lado: '',
  km_ini: '',
  km_fim: '',
  elemento: '',
  acao: '',
  detalhe: '',
  prazo: '',
  arquivos: [],
  ...base
})

/** Os campos do item que a edição compara com o que veio do banco. */
type CampoItem =
  | 'grupo'
  | 'equipe_id'
  | 'frente_id'
  | 'trecho_id'
  | 'lado'
  | 'km_ini'
  | 'km_fim'
  | 'elemento'
  | 'acao'
  | 'detalhe'
  | 'prazo'

export function DemandaDialog({
  obra,
  demanda,
  tipos,
  locais,
  equipes,
  frentes,
  onClose
}: {
  obra: { id: string; empresa_id: string }
  /** null = nova */
  demanda: DemandaResumo | null
  tipos: TipoDemandaComUso[]
  locais: LocalDoForm[]
  equipes: EquipeDaObra[]
  frentes: { id: string; nome: string }[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarDemanda()
  const itensBanco = useQuery({
    queryKey: ['conserva', 'demandas', 'itens-da-demanda', demanda?.id],
    enabled: !!demanda,
    queryFn: () => carregarItens(obra.id, { demandaIds: [demanda!.id] })
  })
  const original = useMemo(
    () =>
      (itensBanco.data ?? [])
        .sort((a, b) => a.ordem - b.ordem)
        .map((i): ItemForm => {
          const km = kmDoItem(i, locais)
          return novoItem({
            chave: i.id,
            id: i.id,
            situacao: i.situacao,
            producoes: i.producoes,
            fotosEvidencia: i.fotos_evidencia,
            kmComoVeio: i.km_texto,
            grupo: i.grupo ?? '',
            equipe_id: i.equipe_id ?? '',
            frente_id: i.frente_id ?? '',
            trecho_id: i.trecho_id ?? '',
            lado: i.lado ?? '',
            km_ini: numeroParaCampo(km.ini, 3),
            km_fim: numeroParaCampo(km.fim, 3),
            elemento: i.elemento ?? '',
            acao: i.acao ?? '',
            detalhe: i.detalhe ?? '',
            prazo: paraCampoDataHora(i.prazo_em)
          })
        }),
    [itensBanco.data, locais]
  )
  const ativos = tipos.filter((t) => t.ativo || t.id === demanda?.tipo_id)
  const cab0 = useMemo(
    () => ({
      tipo_id: demanda?.tipo_id ?? ativos[0]?.id ?? '',
      numero: demanda?.numero ?? '',
      origem: demanda?.origem ?? '',
      recebida: demanda ? paraCampoDataHora(demanda.recebida_em) : agoraCampoDataHora(),
      prazo: demanda ? paraCampoDataHora(demanda.prazo_em) : '',
      descricao: demanda?.descricao ?? ''
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [demanda?.id]
  )
  const [cab, setCab] = useState(cab0)
  const [itens, setItens] = useState<ItemForm[]>(() => (demanda ? [] : [novoItem()]))
  const carregou = useRef(false)
  useEffect(() => {
    if (demanda && itensBanco.data && !carregou.current) {
      carregou.current = true
      setItens(original)
    }
  }, [demanda, itensBanco.data, original])
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState<string | null>(null)

  const mudar = (chave: string, p: Partial<ItemForm>): void =>
    setItens((l) => l.map((i) => (i.chave === chave ? { ...i, ...p } : i)))

  // validação
  const errosCab: Record<string, string> = {}
  if (!cab.tipo_id)
    errosCab.tipo =
      'Escolha o tipo da demanda (cadastre os tipos em Planejamento › Parametrização).'
  if (!cab.numero.trim()) errosCab.numero = 'Informe o número da demanda.'
  if (!cab.recebida) errosCab.recebida = 'Informe quando a demanda chegou.'
  const errosItem = (i: ItemForm): Record<string, string> => {
    const r: Record<string, string> = {}
    if (i.remover) return r
    if (!i.elemento.trim() && !i.acao.trim() && !i.detalhe.trim())
      r.elemento = 'Diga o elemento, a ação ou o detalhe do item.'
    const ini = i.km_ini.trim() ? parseNumero(i.km_ini) : null
    const fim = i.km_fim.trim() ? parseNumero(i.km_fim) : null
    if (i.km_ini.trim() && ini == null) r.km_ini = 'Número inválido.'
    if (i.km_fim.trim() && fim == null) r.km_fim = 'Número inválido.'
    if (fim != null && ini == null) r.km_ini = 'Informe o km inicial.'
    const local = locais.find((l) => l.id === i.trecho_id)
    if (local?.tipo === 'eixo') {
      const comp = Number(local.comprimento_m ?? 0)
      for (const [k, v] of [
        ['km_ini', ini],
        ['km_fim', fim]
      ] as const) {
        if (v == null) continue
        const p = posicaoDoKm(v, local)
        if (p < -0.005 || (comp > 0 && p > comp + 0.005)) r[k] = `Fora do local ${local.nome}.`
      }
    }
    if (i.lado && !(local?.lado_rotulos && i.lado in local.lado_rotulos))
      r.lado = 'O local não tem esse lado.'
    return r
  }
  const vivos = itens.filter((i) => !i.remover)
  const algumErroItem = itens.some((i) => Object.keys(errosItem(i)).length > 0)
  const semItem = !demanda && vivos.length === 0

  const entradaDoItem = (
    i: ItemForm,
    o: ItemForm | undefined,
    fotos: DemandaFotoEntrada[]
  ): DemandaItemEntrada | null => {
    if (i.remover) return i.id ? { id: i.id, remover: true } : null
    const mudou = (k: CampoItem): boolean => !o || o[k] !== i[k]
    const out: DemandaItemEntrada = i.id ? { id: i.id } : {}
    const texto = (v: string): string | null => v.trim() || null
    if (mudou('grupo')) out.grupo = texto(i.grupo)
    if (mudou('equipe_id')) out.equipe_id = i.equipe_id || null
    if (mudou('frente_id')) out.frente_id = i.frente_id || null
    const posMudou = mudou('trecho_id') || mudou('km_ini') || mudou('km_fim') || mudou('lado')
    if (posMudou) {
      out.trecho_id = i.trecho_id || null
      out.lado = i.lado || null
      const ini = i.km_ini.trim() ? parseNumero(i.km_ini) : null
      const fim = i.km_fim.trim() ? parseNumero(i.km_fim) : null
      if (ini != null) {
        // o banco converte pela numeração do local e compõe o texto do km
        out.km_inicial = ini
        out.km_final = fim
      } else if (mudou('km_ini') || mudou('km_fim') || mudou('trecho_id')) {
        out.posicao_inicio_m = null
        out.posicao_fim_m = null
        if (o && (mudou('km_ini') || mudou('km_fim'))) out.km_texto = null
      }
    }
    if (mudou('elemento')) out.elemento = texto(i.elemento)
    if (mudou('acao')) out.acao = texto(i.acao)
    if (mudou('detalhe')) out.detalhe = texto(i.detalhe)
    if (mudou('prazo')) out.prazo_em = i.prazo ? momentoLocal(i.prazo) : null
    if (fotos.length) out.evidencias = fotos
    return Object.keys(out).length > (i.id ? 1 : 0) ? out : null
  }

  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(errosCab).length || algumErroItem || semItem) return
    const subidas: string[] = []
    try {
      const comFotos = itens.filter((i) => !i.remover && i.arquivos.length)
      const total = comFotos.reduce((s, i) => s + i.arquivos.length, 0)
      const fotosDe = new Map<string, DemandaFotoEntrada[]>()
      let feitas = 0
      for (const i of comFotos) {
        const f = await subirArquivos(obra, i.arquivos, () => {
          feitas++
          setEnviando(`Enviando as fotos: ${feitas} de ${total}`)
        })
        subidas.push(...f.map((x) => x.storage_key))
        fotosDe.set(i.chave, f)
      }
      setEnviando('Gravando…')
      const porId = new Map(original.map((o) => [o.chave, o]))
      const itensEntrada = itens
        .map((i) =>
          entradaDoItem(i, i.id ? porId.get(i.chave) : undefined, fotosDe.get(i.chave) ?? [])
        )
        .filter((x): x is DemandaItemEntrada => !!x)
      const dados: DemandaEntrada = demanda
        ? {
            id: demanda.id,
            ...(cab.tipo_id !== cab0.tipo_id ? { tipo_id: cab.tipo_id } : {}),
            ...(cab.numero.trim() !== cab0.numero ? { numero: cab.numero.trim() } : {}),
            ...(cab.origem !== cab0.origem ? { origem: cab.origem.trim() || null } : {}),
            ...(cab.recebida !== cab0.recebida ? { recebida_em: momentoLocal(cab.recebida) } : {}),
            ...(cab.prazo !== cab0.prazo
              ? { prazo_em: cab.prazo ? momentoLocal(cab.prazo) : null }
              : {}),
            ...(cab.descricao !== cab0.descricao
              ? { descricao: cab.descricao.trim() || null }
              : {}),
            ...(itensEntrada.length ? { itens: itensEntrada } : {})
          }
        : {
            tipo_id: cab.tipo_id,
            numero: cab.numero.trim(),
            origem: cab.origem.trim() || null,
            recebida_em: momentoLocal(cab.recebida),
            prazo_em: cab.prazo ? momentoLocal(cab.prazo) : null,
            descricao: cab.descricao.trim() || null,
            itens: itensEntrada
          }
      await salvar.mutateAsync({ obra_id: obra.id, dados })
      const tipoNome = tipos.find((t) => t.id === cab.tipo_id)?.nome ?? ''
      toast.success(
        demanda
          ? `${tipoNome} ${cab.numero.trim()} salva.`
          : `${tipoNome} ${cab.numero.trim()} criada.`
      )
      onClose()
    } catch (x) {
      await descartarArquivos(subidas)
      setErro(`Não foi possível salvar a demanda. ${(x as Error).message}`)
    } finally {
      setEnviando(null)
    }
  }

  const ocupado = enviando != null
  const ec = (k: string): string | undefined => (tentou ? errosCab[k] : undefined)
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      disableDismiss={ocupado}
      manterAoClicarFora
    >
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="flex max-h-[90vh] flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {demanda ? `Demanda ${demanda.tipo_nome} ${demanda.numero}` : 'Nova demanda'}
          </DialogTitle>
          <DialogDescription>
            O pedido do cliente com prazo. Sem prazo na demanda nem no item, vale a chegada mais o
            prazo do tipo.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo rotulo="Tipo" obrigatorio erro={ec('tipo')}>
              <Select
                value={cab.tipo_id}
                onChange={(e) => setCab({ ...cab, tipo_id: e.target.value })}
                data-foco-inicial=""
              >
                {ativos.length === 0 ? <option value="">Nenhum tipo cadastrado</option> : null}
                {ativos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                    {t.prazo_horas ? ` (${t.prazo_horas} h)` : ''}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo rotulo="Número" obrigatorio erro={ec('numero')}>
              <Input
                value={cab.numero}
                maxLength={60}
                onChange={(e) => setCab({ ...cab, numero: e.target.value })}
                placeholder="Ex.: 23112026"
              />
            </Campo>
            <Campo rotulo="Quem mandou">
              <Input
                value={cab.origem}
                onChange={(e) => setCab({ ...cab, origem: e.target.value })}
                placeholder="Ex.: fiscal, centro de operação"
              />
            </Campo>
            <Campo rotulo="Recebida em" obrigatorio erro={ec('recebida')}>
              <Input
                type="datetime-local"
                value={cab.recebida}
                onChange={(e) => setCab({ ...cab, recebida: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Prazo da demanda" dica="Vazio: a chegada mais o prazo do tipo.">
              <Input
                type="datetime-local"
                value={cab.prazo}
                onChange={(e) => setCab({ ...cab, prazo: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Descrição">
              <Input
                value={cab.descricao}
                onChange={(e) => setCab({ ...cab, descricao: e.target.value })}
                placeholder="Ex.: placas e vegetação"
              />
            </Campo>
          </div>

          <section aria-label="Itens da demanda" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-md font-semibold text-text">
                Itens{' '}
                <span className="text-sm font-normal text-text-muted">
                  ({contar(vivos.length, 'item', 'itens')})
                </span>
              </h3>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={ocupado}
                onClick={() => {
                  const ultimo = vivos[vivos.length - 1]
                  setItens((l) => [
                    ...l,
                    novoItem({
                      grupo: ultimo?.grupo ?? '',
                      equipe_id: ultimo?.equipe_id ?? '',
                      frente_id: ultimo?.frente_id ?? '',
                      trecho_id: ultimo?.trecho_id ?? ''
                    })
                  ])
                }}
              >
                <Plus size={12} /> Adicionar item
              </Button>
            </div>
            {semItem && tentou ? (
              <p role="alert" className="text-sm font-medium text-danger">
                Inclua ao menos um item.
              </p>
            ) : null}
            {demanda && itensBanco.isLoading ? <Carregando texto="Carregando os itens…" /> : null}
            {demanda && itensBanco.error ? (
              <ErroConsulta
                erro={itensBanco.error}
                oQue="os itens"
                aoTentar={() => void itensBanco.refetch()}
              />
            ) : null}
            {itens.map((i, n) => (
              <ItemCampos
                key={i.chave}
                n={n + 1}
                item={i}
                erros={tentou ? errosItem(i) : {}}
                locais={locais}
                equipes={equipes}
                frentes={frentes}
                ocupado={ocupado}
                aoMudar={(p) => mudar(i.chave, p)}
                aoTirar={() =>
                  i.id
                    ? mudar(i.chave, { remover: !i.remover })
                    : setItens((l) => l.filter((x) => x.chave !== i.chave))
                }
              />
            ))}
          </section>
          {enviando ? (
            <p role="status" className="text-sm text-text-muted">
              {enviando}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter className="shrink-0">
          <Button type="button" variant="secondary" onClick={onClose} disabled={ocupado}>
            Cancelar
          </Button>
          <Button type="submit" disabled={ocupado || (!!demanda && itensBanco.isLoading)}>
            {ocupado ? 'Salvando…' : demanda ? 'Salvar a demanda' : 'Criar a demanda'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

function ItemCampos({
  n,
  item: i,
  erros,
  locais,
  equipes,
  frentes,
  ocupado,
  aoMudar,
  aoTirar
}: {
  n: number
  item: ItemForm
  erros: Record<string, string>
  locais: LocalDoForm[]
  equipes: EquipeDaObra[]
  frentes: { id: string; nome: string }[]
  ocupado: boolean
  aoMudar: (p: Partial<ItemForm>) => void
  aoTirar: () => void
}): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  const organograma = obraTemOrganograma(equipes)
  const opcoesEquipe = useMemo(() => opcoesDeEquipe(equipes, frentes), [equipes, frentes])
  const local = locais.find((l) => l.id === i.trecho_id)
  const lados = local?.lado_rotulos ? LADOS.filter((l) => l in local.lado_rotulos!) : []
  const travado = !!i.id && (i.situacao !== 'aberto' || (i.producoes ?? 0) > 0)
  if (i.remover)
    return (
      <div className="flex items-center justify-between gap-2 rounded border border-dashed border-border px-3 py-2 text-sm text-text-muted">
        <span>
          Item {n} ({[i.elemento, i.acao].filter(Boolean).join(' — ') || 'sem descrição'}) será
          excluído ao salvar.
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={aoTirar}>
          <Undo2 size={12} /> Manter
        </Button>
      </div>
    )
  return (
    <fieldset className="space-y-3 rounded border border-border p-3">
      <legend className="flex w-full items-center gap-2 px-1 text-sm font-medium text-text">
        Item {n}
        {i.situacao ? (
          <span className="text-xs font-normal text-text-muted">
            · {rotuloDemandaItemSituacao(i.situacao)}
          </span>
        ) : null}
        <IconButton
          size="sm"
          variant="danger"
          aria-label={`Excluir o item ${n}`}
          disabled={ocupado || travado}
          title={travado ? 'Item com atendimento não é excluído: cancele-o' : undefined}
          onClick={aoTirar}
          className="ml-auto"
        >
          <Trash2 size={14} />
        </IconButton>
      </legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Campo rotulo="Grupo" dica="A quem o pedido foi endereçado, como veio.">
          <Input
            value={i.grupo}
            maxLength={120}
            onChange={(e) => aoMudar({ grupo: e.target.value })}
          />
        </Campo>
        <Campo rotulo="Equipe" dica={organograma ? 'O tipo do serviço sai da equipe.' : undefined}>
          <Select value={i.equipe_id} onChange={(e) => aoMudar({ equipe_id: e.target.value })}>
            <option value="">Sem equipe</option>
            {opcoesEquipe.map((q) => (
              <option key={q.id} value={q.id}>
                {q.rotulo}
              </option>
            ))}
          </Select>
        </Campo>
        {organograma ? null : (
          <Campo rotulo="Frente">
            <Select value={i.frente_id} onChange={(e) => aoMudar({ frente_id: e.target.value })}>
              <option value="">Sem frente</option>
              {frentes.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </Select>
          </Campo>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Campo rotulo="Local" className="col-span-2 sm:col-span-1">
          <Select
            value={i.trecho_id}
            onChange={(e) => aoMudar({ trecho_id: e.target.value, lado: '' })}
          >
            <option value="">Sem local</option>
            {locais.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nome}
              </option>
            ))}
          </Select>
        </Campo>
        <Campo
          rotulo="KM inicial"
          erro={erros.km_ini}
          dica={!i.trecho_id && i.kmComoVeio ? `Como veio: ${i.kmComoVeio}` : undefined}
        >
          <Input
            mascara="decimal"
            casas={3}
            value={i.km_ini}
            onChange={(e) => aoMudar({ km_ini: e.target.value })}
            className="text-right tabular"
          />
        </Campo>
        <Campo rotulo="KM final" erro={erros.km_fim} dica="Vazio: um ponto.">
          <Input
            mascara="decimal"
            casas={3}
            value={i.km_fim}
            onChange={(e) => aoMudar({ km_fim: e.target.value })}
            className="text-right tabular"
          />
        </Campo>
        <Campo rotulo="Lado" erro={erros.lado}>
          <Select
            value={i.lado}
            onChange={(e) => aoMudar({ lado: e.target.value as '' | Lado })}
            disabled={lados.length === 0}
            title={
              lados.length === 0
                ? i.trecho_id
                  ? 'O local não tem lados cadastrados'
                  : 'Escolha o local antes'
                : undefined
            }
          >
            <option value="">Sem lado</option>
            {lados.map((l) => (
              <option key={l} value={l}>
                {rotuloLado(l, local?.lado_rotulos)}
              </option>
            ))}
          </Select>
        </Campo>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo rotulo="Elemento" erro={erros.elemento}>
          <Input
            value={i.elemento}
            maxLength={300}
            onChange={(e) => aoMudar({ elemento: e.target.value })}
            placeholder="Ex.: placa, vegetação alta, canaleta"
          />
        </Campo>
        <Campo rotulo="Ação">
          <Input
            value={i.acao}
            maxLength={300}
            onChange={(e) => aoMudar({ acao: e.target.value })}
            placeholder="Ex.: substituir, roçar, limpar"
          />
        </Campo>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_16rem]">
        <Campo rotulo="Detalhe">
          <textarea
            value={i.detalhe}
            rows={1}
            maxLength={2000}
            onChange={(e) => aoMudar({ detalhe: e.target.value })}
            className={AREA_TEXTO}
          />
        </Campo>
        <Campo rotulo="Prazo do item" dica="Vazio: o prazo da demanda.">
          <Input
            type="datetime-local"
            value={i.prazo}
            onChange={(e) => aoMudar({ prazo: e.target.value })}
          />
        </Campo>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={ocupado}
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={12} /> Foto de evidência
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-label={`Fotos de evidência do item ${n}`}
          onChange={(e) => {
            const fs = [...(e.target.files ?? [])]
            if (fs.length) aoMudar({ arquivos: [...i.arquivos, ...fs] })
            e.target.value = ''
          }}
        />
        <span>
          {i.fotosEvidencia
            ? `${contar(i.fotosEvidencia, 'foto', 'fotos')} já anexada${i.fotosEvidencia > 1 ? 's' : ''}`
            : null}
          {i.fotosEvidencia && i.arquivos.length ? ' · ' : null}
          {i.arquivos.length
            ? `${contar(i.arquivos.length, 'nova', 'novas')}: ${i.arquivos.map((a) => a.name).join(', ')}`
            : null}
          {!i.fotosEvidencia && !i.arquivos.length ? 'Sem foto.' : null}
        </span>
        {i.arquivos.length ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => aoMudar({ arquivos: [] })}>
            Tirar as novas
          </Button>
        ) : null}
      </div>
    </fieldset>
  )
}
