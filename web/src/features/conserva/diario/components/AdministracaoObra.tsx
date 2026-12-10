/**
 * A administração da obra no diário: as pessoas (com o vínculo: própria ou de terceiros) e os equipamentos que entram
 * em todo diário e não são equipe de campo (gerência, engenharia, segurança, comboio, apoio…). É a estrutura padrão:
 * cada diário começa com ela e pode mudar no dia (quem faltou, o caminhão que parou). Grava a lista inteira
 * (`diario_administracao_salvar`).
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2 } from 'lucide-react'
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
import { Secao } from '@/components/ui/secao'
import { Select } from '@/components/ui/select'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { contar, rotuloDiarioVinculo } from '@/lib/rotulos'
import { DIARIO_VINCULOS, type DiarioAdministracaoItem, type DiarioVinculo } from '@/types/diario'
import { useAdministracaoDiario, useSalvarAdministracaoDiario } from '../hooks'
import { numeroDoCampo } from '../regras'

interface Linha {
  chave: number
  categoria: 'mao_de_obra' | 'equipamento'
  descricao: string
  vinculo: DiarioVinculo
  quantidade: string
}

let seq = 0

const linhaDe = (
  a: Partial<DiarioAdministracaoItem> & Pick<DiarioAdministracaoItem, 'categoria'>
): Linha => ({
  chave: ++seq,
  categoria: a.categoria,
  descricao: a.descricao ?? '',
  vinculo: a.vinculo ?? 'propria',
  quantidade: numeroParaCampo(a.quantidade ?? 1, 0)
})

export function AdministracaoDialog({
  obraId,
  itens,
  onClose
}: {
  obraId: string
  itens: DiarioAdministracaoItem[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarAdministracaoDiario()
  const [linhas, setLinhas] = useState<Linha[]>(() => itens.map(linhaDe))
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const erros: Record<string, string> = {}
  for (const l of linhas) {
    if (!l.descricao.trim())
      erros[`d${l.chave}`] =
        l.categoria === 'mao_de_obra' ? 'Informe a função.' : 'Informe o equipamento.'
    const q = numeroDoCampo(l.quantidade)
    if (q == null || q < 0) erros[`q${l.chave}`] = 'Zero ou mais.'
  }
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)
  const mudar = (chave: number, parcial: Partial<Linha>): void =>
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...parcial } : l)))

  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        obraId,
        itens: [
          ...linhas.filter((l) => l.categoria === 'mao_de_obra'),
          ...linhas.filter((l) => l.categoria === 'equipamento')
        ].map((l) => ({
          categoria: l.categoria,
          descricao: l.descricao.trim(),
          quantidade: numeroDoCampo(l.quantidade) ?? 0,
          vinculo: l.categoria === 'mao_de_obra' ? l.vinculo : null
        }))
      },
      {
        onSuccess: () => {
          toast.success('Administração da obra salva: vale para os próximos diários.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar a administração. ${er.message}`)
      }
    )
  }

  const bloco = (categoria: Linha['categoria']): ReactNode => {
    const ls = linhas.filter((l) => l.categoria === categoria)
    const pessoa = categoria === 'mao_de_obra'
    return (
      <fieldset className="rounded border border-border">
        <legend className="px-2 text-sm font-medium text-text">
          {pessoa ? 'Pessoas' : 'Equipamentos'}
        </legend>
        {ls.length === 0 ? (
          <p className="px-3 pb-2 text-sm text-text-muted">
            {pessoa
              ? 'Ex.: gerente de contrato, engenheiro, técnico de segurança, lubrificador.'
              : 'Ex.: caminhão comboio, caminhão de apoio, carreta prancha.'}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {ls.map((l, i) => (
              <li
                key={l.chave}
                className={`grid grid-cols-1 items-start gap-2 px-3 py-2 ${pessoa ? 'sm:grid-cols-[1fr_8rem_6rem_auto]' : 'sm:grid-cols-[1fr_6rem_auto]'}`}
              >
                <Campo
                  rotulo={pessoa ? `Função ${i + 1}` : `Equipamento ${i + 1}`}
                  obrigatorio
                  erro={e(`d${l.chave}`)}
                >
                  <Input
                    value={l.descricao}
                    maxLength={200}
                    onChange={(x) => mudar(l.chave, { descricao: x.target.value })}
                    placeholder={pessoa ? 'Ex.: Engenheiro' : 'Ex.: Caminhão comboio'}
                  />
                </Campo>
                {pessoa ? (
                  <Campo rotulo="Vínculo">
                    <Select
                      value={l.vinculo}
                      onChange={(x) => mudar(l.chave, { vinculo: x.target.value as DiarioVinculo })}
                    >
                      {DIARIO_VINCULOS.map((v) => (
                        <option key={v} value={v}>
                          {rotuloDiarioVinculo(v)}
                        </option>
                      ))}
                    </Select>
                  </Campo>
                ) : null}
                <Campo rotulo="Quantidade" obrigatorio erro={e(`q${l.chave}`)}>
                  <Input
                    mascara="inteiro"
                    value={l.quantidade}
                    onChange={(x) => mudar(l.chave, { quantidade: x.target.value })}
                    className="text-right tabular"
                  />
                </Campo>
                <IconButton
                  size="sm"
                  variant="danger"
                  aria-label={`Tirar ${l.descricao || (pessoa ? `a função ${i + 1}` : `o equipamento ${i + 1}`)}`}
                  className="mt-6"
                  onClick={() => setLinhas((x) => x.filter((y) => y.chave !== l.chave))}
                >
                  <Trash2 size={14} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <div className="px-3 pb-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setLinhas((x) => [...x, linhaDe({ categoria, quantidade: 1 })])}
          >
            <Plus size={12} /> {pessoa ? 'Função' : 'Equipamento'}
          </Button>
        </div>
      </fieldset>
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>Administração da obra no diário</DialogTitle>
          <DialogDescription>
            Quem e o que entra em todo diário sem ser equipe de campo. Cada diário começa com esta
            lista e pode mudar no dia.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          {bloco('mao_de_obra')}
          {bloco('equipamento')}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar a administração'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

/** A administração da obra na Parametrização: a lista e o botão de editar. */
export function SecaoAdministracaoObra({ obraId, ro }: { obraId: string; ro: boolean }): ReactNode {
  const adm = useAdministracaoDiario(obraId)
  const [editando, setEditando] = useState(false)
  const itens = adm.data ?? []
  const pessoas = itens.filter((i) => i.categoria === 'mao_de_obra')
  const equipamentos = itens.filter((i) => i.categoria === 'equipamento')
  const total = pessoas.reduce((s, i) => s + i.quantidade, 0)
  return (
    <Secao
      titulo="Administração da obra"
      nota="Quem e o que entra em todo diário sem ser equipe de campo. As equipes de campo entram no diário com os recursos do tipo."
      acoes={
        <Button
          size="sm"
          onClick={() => setEditando(true)}
          disabled={ro || adm.isLoading}
          title={ro ? 'Só quem planeja a obra altera a administração' : undefined}
        >
          <Pencil size={12} /> Editar
        </Button>
      }
    >
      <EstadoConsulta consulta={adm} oQue="a administração da obra">
        {itens.length === 0 ? (
          <p className="text-sm text-text-muted">
            Nenhuma pessoa nem equipamento ainda. Sem a administração, o diário traz só as equipes
            de campo.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-1 text-sm font-semibold text-text">
                Pessoas{' '}
                <span className="font-normal text-text-muted">
                  · {contar(total, 'pessoa', 'pessoas')}
                </span>
              </h4>
              <ul className="divide-y divide-border rounded border border-border text-sm">
                {pessoas.map((p, i) => (
                  <li
                    key={`${p.descricao}-${i}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5"
                  >
                    <span className="text-text">{p.descricao}</span>
                    <span className="shrink-0 text-text-muted">
                      {rotuloDiarioVinculo(p.vinculo)} ·{' '}
                      <span className="tabular text-text">{p.quantidade}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="mb-1 text-sm font-semibold text-text">Equipamentos</h4>
              {equipamentos.length ? (
                <ul className="divide-y divide-border rounded border border-border text-sm">
                  {equipamentos.map((p, i) => (
                    <li
                      key={`${p.descricao}-${i}`}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span className="text-text">{p.descricao}</span>
                      <span className="tabular shrink-0 text-text">{p.quantidade}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-text-muted">Sem equipamentos.</p>
              )}
            </div>
          </div>
        )}
      </EstadoConsulta>
      {editando ? (
        <AdministracaoDialog obraId={obraId} itens={itens} onClose={() => setEditando(false)} />
      ) : null}
    </Secao>
  )
}
