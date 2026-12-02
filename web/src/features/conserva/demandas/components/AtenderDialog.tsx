/**
 * Atender (com as fotos de correção, a observação, quando foi feito e o lançamento que atendeu) ou cancelar um item
 * de demanda (com o motivo). As fotos são convertidas para JPEG e sobem antes; o banco grava quem e quando.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ImagePlus, Loader2, X } from 'lucide-react'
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
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { addDiasISO, hojeLocalISO } from '@/lib/format/local-date'
import { formatNumber } from '@/lib/format'
import { contar } from '@/lib/rotulos'
import type { DemandaItemVista } from '@/types/demandas'
import { descartarArquivos, subirArquivos } from '../fotos'
import { useAtenderItem, useLancamentosParaLigar } from '../hooks'
import { agoraCampoDataHora } from '../prazo'
import { momentoLocal } from '@/lib/xlsx/demandas/montar'

export const AREA_TEXTO =
  'w-full rounded border border-border-strong bg-bg-panel px-2.5 py-2 text-sm text-text placeholder:text-text-dim focus-visible:outline-none focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent aria-[invalid=true]:border-danger'

export function AtenderDialog({
  obra,
  item,
  modo,
  onClose
}: {
  obra: { id: string; empresa_id: string }
  item: DemandaItemVista
  modo: 'atender' | 'cancelar'
  onClose: () => void
}): ReactNode {
  const atender = useAtenderItem()
  const [arquivos, setArquivos] = useState<File[]>([])
  const [obs, setObs] = useState('')
  const [quando, setQuando] = useState(agoraCampoDataHora)
  const [producao, setProducao] = useState('')
  const [enviando, setEnviando] = useState<string | null>(null)
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const lancs = useLancamentosParaLigar(
    obra.id,
    item.trecho_id,
    addDiasISO(hojeLocalISO(), -30),
    modo === 'atender'
  )
  const previas = useMemo(() => arquivos.map((a) => URL.createObjectURL(a)), [arquivos])
  useEffect(() => () => previas.forEach((u) => URL.revokeObjectURL(u)), [previas])
  const rotulo = `${item.tipo_nome} ${item.numero} · item ${item.ordem}`
  const agora = agoraCampoDataHora()

  const erros: Record<string, string> = {}
  if (modo === 'cancelar' && !obs.trim()) erros.obs = 'Diga por que o item foi cancelado.'
  if (modo === 'atender' && !quando) erros.quando = 'Informe quando o item foi atendido.'
  if (modo === 'atender' && quando > agora)
    erros.quando = 'A data do atendimento não pode ser no futuro.'
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)

  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    let subidas: Awaited<ReturnType<typeof subirArquivos>> = []
    try {
      if (arquivos.length) {
        setEnviando(`Enviando as fotos: 0 de ${arquivos.length}`)
        subidas = await subirArquivos(obra, arquivos, (f, t) =>
          setEnviando(`Enviando as fotos: ${f} de ${t}`)
        )
      }
      setEnviando('Gravando…')
      await atender.mutateAsync({
        item_id: item.id,
        dados:
          modo === 'cancelar'
            ? { situacao: 'cancelado', obs: obs.trim() }
            : {
                situacao: 'atendido',
                ...(obs.trim() ? { obs: obs.trim() } : {}),
                atendido_em: new Date(momentoLocal(quando)).toISOString(),
                ...(producao ? { producao_id: producao } : {}),
                ...(subidas.length ? { fotos: subidas } : {})
              }
      })
      toast.success(modo === 'cancelar' ? 'Item cancelado.' : `${rotulo} atendido.`)
      onClose()
    } catch (x) {
      await descartarArquivos(subidas.map((s) => s.storage_key))
      setErro(
        `Não foi possível ${modo === 'cancelar' ? 'cancelar' : 'gravar o atendimento'}. ${(x as Error).message}`
      )
    } finally {
      setEnviando(null)
    }
  }

  const ocupado = enviando != null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={ocupado}>
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>
            {modo === 'cancelar' ? `Cancelar ${rotulo}` : `Atender ${rotulo}`}
          </DialogTitle>
          <DialogDescription>
            {[item.elemento, item.acao].filter(Boolean).join(' — ') || 'Item da demanda'}
            {item.trecho_nome || item.local_texto
              ? ` · ${item.trecho_nome ?? item.local_texto}`
              : ''}
            {item.km_texto ? ` km ${item.km_texto}` : ''}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          {modo === 'atender' ? (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-text">Fotos da correção</legend>
                <div className="flex flex-wrap gap-2">
                  {previas.map((url, i) => (
                    <div
                      key={url}
                      className="relative h-20 w-28 overflow-hidden rounded border border-border"
                    >
                      <img
                        src={url}
                        alt={`Foto da correção ${i + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <IconButton
                        size="sm"
                        aria-label={`Tirar a foto ${i + 1}`}
                        className="absolute right-0.5 top-0.5 bg-[color:var(--sobre-foto)] text-[color:var(--na-foto)]"
                        disabled={ocupado}
                        onClick={() => setArquivos((l) => l.filter((_, j) => j !== i))}
                      >
                        <X size={13} />
                      </IconButton>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-20 w-28 flex-col"
                    disabled={ocupado}
                    onClick={() => input.current?.click()}
                  >
                    <ImagePlus size={16} aria-hidden /> Escolher fotos
                  </Button>
                </div>
                <input
                  ref={input}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  aria-label="Fotos da correção"
                  onChange={(x) => {
                    const fs = [...(x.target.files ?? [])]
                    if (fs.length) setArquivos((l) => [...l, ...fs])
                    x.target.value = ''
                  }}
                />
                <p className="text-xs text-text-muted">
                  JPEG ou PNG; viram JPEG com o lado maior até 1.920 px. Sem foto, o item conta como
                  atendido sem foto.
                </p>
              </fieldset>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Campo rotulo="Atendido em" obrigatorio erro={e('quando')}>
                  <Input
                    type="datetime-local"
                    value={quando}
                    max={agora}
                    onChange={(x) => setQuando(x.target.value)}
                  />
                </Campo>
                <Campo
                  rotulo="Lançamento que atendeu"
                  dica={
                    item.trecho_id
                      ? 'Lançamentos dos últimos 30 dias no mesmo local, ainda sem demanda.'
                      : 'Lançamentos dos últimos 30 dias, ainda sem demanda.'
                  }
                >
                  <Select
                    value={producao}
                    onChange={(x) => setProducao(x.target.value)}
                    disabled={ocupado}
                  >
                    <option value="">Nenhum</option>
                    {(lancs.data ?? []).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.data.split('-').reverse().join('/')} · {l.servico_display_nome} ·{' '}
                        {formatNumber(l.qtd, 2)} {l.unidade ?? ''} · {l.equipe_display_nome}
                      </option>
                    ))}
                  </Select>
                </Campo>
              </div>
            </>
          ) : null}
          <Campo
            rotulo={modo === 'cancelar' ? 'Motivo do cancelamento' : 'Observação'}
            obrigatorio={modo === 'cancelar'}
            erro={e('obs')}
          >
            <textarea
              value={obs}
              onChange={(x) => setObs(x.target.value)}
              rows={3}
              maxLength={2000}
              className={AREA_TEXTO}
              placeholder={modo === 'cancelar' ? 'Ex.: fora do contrato' : 'Ex.: placa trocada'}
            />
          </Campo>
          {enviando ? (
            <p role="status" className="flex items-center gap-2 text-sm text-text-muted">
              <Loader2 size={14} className="animate-spin" aria-hidden /> {enviando}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={ocupado}>
            Voltar
          </Button>
          <Button
            type="submit"
            variant={modo === 'cancelar' ? 'danger' : 'default'}
            disabled={ocupado}
          >
            {modo === 'cancelar'
              ? 'Cancelar o item'
              : arquivos.length
                ? `Atender com ${contar(arquivos.length, 'foto', 'fotos')}`
                : 'Atender sem foto'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
