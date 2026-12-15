/**
 * O escritório lança a jornada da equipe que não abriu no app, ou edita a que existe (também a que veio do app): a
 * hora da abertura, o local, o efetivo (as quantidades e as linhas fora do padrão) e a foto, que pode ser trocada
 * por uma enviada do computador ou removida. Excluir tira a jornada do dia. Tudo fica no histórico da jornada.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ImagePlus, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  formMudou,
  formParaEditar,
  horaDoInstante,
  linhaExtra,
  rotuloDoDia,
  validarJornada,
  type CategoriaEfetivo,
  type EquipeDoDia,
  type FormJornada,
  type LinhaEdicao
} from '../calculo'
import { useExcluirJornada, useSalvarJornada, useUrlsDasSelfies } from '../hooks'

const CAB = 'text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const ACEITA = 'image/jpeg,image/png,image/webp'

export function EditorJornada({
  equipe: e,
  dia,
  hoje,
  obra,
  aoFechar
}: {
  equipe: EquipeDoDia
  dia: string
  hoje: string
  obra: { id: string; empresa_id: string } | null
  aoFechar: () => void
}): ReactNode {
  const j = e.jornada
  const ehHoje = dia === hoje
  const inicial = useMemo(
    () => formParaEditar(e, ehHoje ? horaDoInstante(new Date().toISOString()) : ''),
    // a partida é a do momento em que o diálogo abriu
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  const [form, setForm] = useState<FormJornada>(inicial)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [removerFoto, setRemoverFoto] = useState(false)
  const [erroFoto, setErroFoto] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const salvar = useSalvarJornada(obra)
  const excluir = useExcluirJornada(obra?.id)
  const confirmar = useConfirm()
  const atual = useUrlsDasSelfies(j?.foto ? [j.foto] : [], 'grande')
  const urlAtual = j?.foto?.storage_key ? atual.data?.[j.foto.storage_key] : undefined
  const ocupado = salvar.isPending || excluir.isPending
  const sujo = formMudou(form, inicial) || !!arquivo || removerFoto

  // a prévia da foto escolhida (o endereço local sai quando ela muda ou o diálogo fecha)
  const previa = useMemo(() => (arquivo ? URL.createObjectURL(arquivo) : null), [arquivo])
  useEffect(
    () => () => {
      if (previa) URL.revokeObjectURL(previa)
    },
    [previa]
  )

  const mudarLinha = (chave: string, mudanca: Partial<LinhaEdicao>): void =>
    setForm((f) => ({
      ...f,
      efetivo: f.efetivo.map((l) => (l.chave === chave ? { ...l, ...mudanca } : l))
    }))
  const incluir = (categoria: CategoriaEfetivo): void =>
    setForm((f) => ({ ...f, efetivo: [...f.efetivo, linhaExtra(categoria)] }))
  const tirar = (chave: string): void =>
    setForm((f) => ({ ...f, efetivo: f.efetivo.filter((l) => l.chave !== chave) }))

  const escolher = (lista: FileList | null): void => {
    const a = lista?.[0]
    if (!a) return
    if (!/^image\/(jpeg|png|webp)$/.test(a.type)) {
      setErroFoto('Envie uma foto em JPEG, PNG ou WebP')
      return
    }
    if (a.size > 25 * 1024 * 1024) {
      setErroFoto('A foto passa de 25 MB')
      return
    }
    setErroFoto(null)
    setArquivo(a)
    setRemoverFoto(false)
  }

  const gravar = async (): Promise<void> => {
    const agora = ehHoje ? horaDoInstante(new Date().toISOString()) : null
    const achados = validarJornada(form, agora)
    setErros(achados)
    if (Object.keys(achados).length) return
    try {
      await salvar.mutateAsync({
        equipeId: e.equipe_id,
        data: dia,
        form,
        arquivo,
        removerFoto
      })
      toast.success(j ? 'Jornada salva.' : 'Jornada lançada.')
      aoFechar()
    } catch (err) {
      toast.error(`Não foi possível salvar. ${(err as Error).message}`)
    }
  }

  const apagar = async (): Promise<void> => {
    if (!j) return
    const ok = await confirmar({
      title: 'Excluir a jornada?',
      description: `A jornada de ${e.nome} em ${rotuloDoDia(dia)} sai da página e da proposta do diário (o diário já salvo não muda). A foto fica marcada como excluída, e o histórico guarda o que havia.`,
      confirmLabel: 'Excluir',
      variant: 'danger'
    })
    if (!ok) return
    try {
      await excluir.mutateAsync(j.id)
      toast.success('Jornada excluída.')
      aoFechar()
    } catch (err) {
      toast.error(`Não foi possível excluir. ${(err as Error).message}`)
    }
  }

  const pessoas = form.efetivo.filter((l) => l.categoria === 'mao_de_obra')
  const maquinas = form.efetivo.filter((l) => l.categoria === 'equipamento')
  const fotoMostrada = previa ?? (removerFoto ? null : urlAtual)
  const temFoto = !!arquivo || (!!j?.foto && !removerFoto)
  const descricao = [
    rotuloDoDia(dia),
    e.encarregado ? `Encarregado ${e.encarregado}` : null,
    j
      ? j.origem === 'web'
        ? `lançada pelo escritório${j.aberta_por ? ` (${j.aberta_por})` : ''}`
        : `aberta no app às ${j.hora}${j.aberta_por ? ` por ${j.aberta_por}` : ''}`
      : 'a equipe não abriu a jornada no app'
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !ocupado && aoFechar()}
      size="xl"
      sujo={sujo}
      rotuloSujo="a jornada"
      disableDismiss={ocupado}
      className="flex max-h-[90vh] flex-col"
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>
          {j ? 'Editar jornada' : 'Lançar jornada'} · {e.nome}
        </DialogTitle>
        <DialogDescription>{descricao}</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid min-h-0 flex-1 gap-5 overflow-y-auto md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label="Foto da equipe" className="space-y-2 md:sticky md:top-0 md:self-start">
          <div className="flex aspect-square items-center justify-center overflow-hidden rounded bg-bg-elevated">
            {fotoMostrada ? (
              <img
                src={fotoMostrada}
                alt={arquivo ? 'Foto nova da equipe' : `Selfie de ${e.nome}`}
                className="h-full w-full object-contain"
              />
            ) : (
              <p className="px-4 text-center text-sm text-text-muted">
                {j?.foto && !removerFoto
                  ? atual.isLoading
                    ? 'Carregando a selfie…'
                    : 'Sem a imagem.'
                  : 'Sem foto. Envie a selfie da equipe, se tiver.'}
              </p>
            )}
          </div>
          <input
            ref={entrada}
            type="file"
            accept={ACEITA}
            className="sr-only"
            aria-label="Escolher a foto da equipe"
            tabIndex={-1}
            onChange={(ev) => {
              escolher(ev.target.files)
              ev.target.value = ''
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={ocupado}
              onClick={() => entrada.current?.click()}
            >
              <ImagePlus size={14} /> {temFoto ? 'Trocar foto' : 'Enviar foto'}
            </Button>
            {arquivo ? (
              <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => setArquivo(null)}>
                <X size={14} /> Desfazer a troca
              </Button>
            ) : j?.foto && !removerFoto ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={ocupado}
                onClick={() => setRemoverFoto(true)}
              >
                <Trash2 size={14} /> Remover foto
              </Button>
            ) : removerFoto ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={ocupado}
                onClick={() => setRemoverFoto(false)}
              >
                <X size={14} /> Manter a foto
              </Button>
            ) : null}
          </div>
          {erroFoto ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {erroFoto}
            </p>
          ) : j?.foto && (arquivo || removerFoto) ? (
            <p className="text-xs text-text-muted">
              Ao salvar, a foto atual sai da jornada e do diário.
            </p>
          ) : null}
        </section>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <Campo rotulo="Hora da abertura" obrigatorio erro={erros.hora}>
              <Input
                type="time"
                value={form.hora}
                disabled={ocupado}
                onChange={(ev) => setForm((f) => ({ ...f, hora: ev.target.value }))}
              />
            </Campo>
            <Campo rotulo="Local" dica="Onde a equipe estava. Ex.: BR-452 km 196,4">
              <Input
                value={form.local}
                maxLength={200}
                disabled={ocupado}
                onChange={(ev) => setForm((f) => ({ ...f, local: ev.target.value }))}
              />
            </Campo>
          </div>
          <TabelaEdicao
            titulo="Pessoas"
            coluna="Função"
            linhas={pessoas}
            erros={erros}
            ocupado={ocupado}
            aoMudar={mudarLinha}
            aoTirar={tirar}
            aoIncluir={() => incluir('mao_de_obra')}
            incluirRotulo="Incluir função"
          />
          <TabelaEdicao
            titulo="Equipamentos"
            coluna="Equipamento"
            linhas={maquinas}
            erros={erros}
            ocupado={ocupado}
            aoMudar={mudarLinha}
            aoTirar={tirar}
            aoIncluir={() => incluir('equipamento')}
            incluirRotulo="Incluir equipamento"
          />
          {erros.efetivo ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {erros.efetivo}
            </p>
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter className="shrink-0">
        {j ? (
          <Button variant="danger" className="mr-auto" disabled={ocupado} onClick={apagar}>
            <Trash2 size={14} /> Excluir jornada
          </Button>
        ) : null}
        <Button variant="ghost" disabled={ocupado} onClick={aoFechar}>
          Cancelar
        </Button>
        <Button onClick={gravar} disabled={ocupado || !obra}>
          {salvar.isPending ? 'Salvando…' : j ? 'Salvar' : 'Lançar jornada'}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

function TabelaEdicao({
  titulo,
  coluna,
  linhas,
  erros,
  ocupado,
  aoMudar,
  aoTirar,
  aoIncluir,
  incluirRotulo
}: {
  titulo: string
  coluna: string
  linhas: LinhaEdicao[]
  erros: Record<string, string>
  ocupado: boolean
  aoMudar: (chave: string, m: Partial<LinhaEdicao>) => void
  aoTirar: (chave: string) => void
  aoIncluir: () => void
  incluirRotulo: string
}): ReactNode {
  const total = linhas.reduce((s, l) => s + (Number(l.quantidade) || 0), 0)
  const totalPadrao = linhas.reduce((s, l) => s + (l.padrao ?? 0), 0)
  return (
    <div className="space-y-1.5">
      <table className="w-full text-sm" data-sem-ajuste>
        <caption className="pb-1 text-left text-sm font-semibold text-text">{titulo}</caption>
        <thead className="border-b border-border">
          <tr>
            <th scope="col" className={cn(CAB, 'py-1 text-left')}>
              {coluna}
            </th>
            <th scope="col" className={cn(CAB, 'w-16 py-1 text-right')}>
              Padrão
            </th>
            <th scope="col" className={cn(CAB, 'w-24 py-1 pl-2 text-right')}>
              Hoje
            </th>
            <th scope="col" className="w-9">
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {linhas.map((l) => {
            const erro = erros[`linha:${l.chave}`]
            const idErro = `erro-${l.chave}`
            const nome =
              l.descricao.trim() || (l.categoria === 'equipamento' ? 'equipamento' : 'função')
            const falta = l.padrao != null && Number(l.quantidade) < l.padrao
            return (
              <tr key={l.chave} className="align-middle">
                <td className="py-1 pr-2">
                  {l.extra ? (
                    <Input
                      value={l.descricao}
                      maxLength={120}
                      disabled={ocupado}
                      aria-label={
                        l.categoria === 'equipamento' ? 'Nome do equipamento' : 'Nome da função'
                      }
                      aria-invalid={erro ? true : undefined}
                      aria-describedby={erro ? idErro : undefined}
                      onChange={(ev) => aoMudar(l.chave, { descricao: ev.target.value })}
                    />
                  ) : (
                    <span className="block py-1 text-text">{l.descricao}</span>
                  )}
                  {erro ? (
                    <p id={idErro} role="alert" className="pt-0.5 text-xs font-medium text-danger">
                      {erro}
                    </p>
                  ) : null}
                </td>
                <td className="tabular py-1 text-right text-text-muted">{l.padrao ?? '—'}</td>
                <td className="py-1 pl-2">
                  <Input
                    mascara="inteiro"
                    value={l.quantidade}
                    disabled={ocupado}
                    aria-label={`Quantidade hoje: ${nome}`}
                    aria-invalid={erro ? true : undefined}
                    aria-describedby={erro ? idErro : undefined}
                    className={cn('ml-auto w-20 text-right tabular', falta && 'text-warn')}
                    onChange={(ev) => aoMudar(l.chave, { quantidade: ev.target.value })}
                  />
                </td>
                <td className="py-1 pl-1">
                  {l.extra ? (
                    <IconButton
                      aria-label={`Tirar ${nome}`}
                      disabled={ocupado}
                      onClick={() => aoTirar(l.chave)}
                    >
                      <X size={14} />
                    </IconButton>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
        {linhas.length ? (
          <tfoot className="border-t border-border-strong">
            <tr>
              <th scope="row" className="py-1 text-left text-xs font-semibold text-text-muted">
                Total
              </th>
              <td className="tabular py-1 text-right text-text-muted">{totalPadrao}</td>
              <td
                className={cn(
                  'tabular py-1 pr-3 text-right font-semibold',
                  total < totalPadrao ? 'text-warn' : 'text-text'
                )}
              >
                {total}
              </td>
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
      <Button variant="ghost" size="sm" disabled={ocupado} onClick={aoIncluir}>
        <Plus size={14} /> {incluirRotulo}
      </Button>
    </div>
  )
}
