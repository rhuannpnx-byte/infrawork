/**
 * A presença do período, item × dia, de um grupo do contrato por vez: quantos do item estavam à disposição em cada dia
 * (sábado, domingo e feriado marcados, com o peso do contrato). No modo "Peso", a célula é o peso próprio do dia
 * (a exceção, como 2 × 1,54); vazio = o peso do dia. Cada célula grava ao sair. "Preencher dias úteis" põe a equipe
 * completa (a quantidade mobilizada) nos dias úteis ainda vazios.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { CalendarCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CelulaNumerica, focarCelula } from '@/components/ui/grade-numerica'
import { EstadoConsulta } from '@/components/ui/estado'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DiaContrato, TipoDiaContrato } from '@/types/conserva-medicao'
import { usePreencherPresenca, usePresenca, useSalvarPresenca, type GrupoComItens } from '../hooks'

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const ROTULO_TIPO: Record<TipoDiaContrato, string> = {
  util: 'dia útil',
  sabado: 'sábado',
  domingo: 'domingo',
  feriado: 'feriado'
}

export function GradePresenca({
  contratoId,
  periodo,
  dias,
  diasUteis,
  grupos,
  editavel,
  motivo
}: {
  contratoId: string
  periodo: { de: string; ate: string }
  dias: DiaContrato[]
  diasUteis: number
  grupos: GrupoComItens[]
  editavel: boolean
  /** por que não edita (medição fechada, sem permissão) */
  motivo?: string
}): ReactNode {
  const presenca = usePresenca(contratoId, periodo)
  const salvar = useSalvarPresenca()
  const preencher = usePreencherPresenca()
  const confirm = useConfirm()
  const [grupoId, setGrupoId] = useState<string | null>(null)
  const [modo, setModo] = useState<'quantidade' | 'peso'>('quantidade')
  const raiz = useRef<HTMLTableElement>(null)
  const ativos = grupos.filter((g) => g.ativo && g.itens.length)
  const grupo = ativos.find((g) => g.id === grupoId) ?? ativos[0] ?? null
  const itens = (grupo?.itens ?? []).filter((i) => i.ativo)

  const mapa = useMemo(() => {
    const m = new Map<string, { quantidade: number; peso: number | null }>()
    for (const p of presenca.data ?? []) m.set(`${p.item_id}|${p.dia}`, p)
    return m
  }, [presenca.data])
  const pesoDia = useMemo(() => new Map(dias.map((d) => [d.dia, d.peso])), [dias])

  const gravar = (
    itemId: string,
    dia: string,
    quantidade: number | null,
    peso: number | null
  ): void => {
    salvar.mutate(
      { contrato_id: contratoId, linhas: [{ item_id: itemId, dia, quantidade, peso }] },
      { onError: (e) => toast.error(`Não foi possível gravar a presença. ${e.message}`) }
    )
  }
  const preencherDiasUteis = async (): Promise<void> => {
    if (!grupo) return
    const ok = await confirm({
      title: `Preencher os dias úteis de ${grupo.nome}?`,
      description:
        'Os dias úteis ainda vazios recebem a equipe completa (a quantidade mobilizada de cada item). O que já está lançado não muda.',
      confirmLabel: 'Preencher'
    })
    if (!ok) return
    try {
      const r = await preencher.mutateAsync({
        contrato_id: contratoId,
        de: periodo.de,
        ate: periodo.ate,
        itens: itens.map((i) => i.id)
      })
      toast.success(
        r.gravados ? `${r.gravados} dias preenchidos.` : 'Os dias úteis já estavam preenchidos.'
      )
    } catch (e) {
      toast.error(`Não foi possível preencher. ${(e as Error).message}`)
    }
  }

  if (!ativos.length)
    return (
      <p className="px-4 pb-4 text-sm text-text-muted">
        O contrato ainda não tem itens. Importe o boletim do cliente ou cadastre os grupos e itens
        em Conserva › Cadastro.
      </p>
    )

  return (
    <div className="space-y-3 px-4 pb-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-text">
          Grupo
          <Select
            value={grupo?.id ?? ''}
            onChange={(e) => setGrupoId(e.target.value)}
            className="w-80"
          >
            {ativos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.extra ? `Extra · ${g.nome}` : `${g.codigo ?? ''} ${g.nome}`.trim()}
              </option>
            ))}
          </Select>
        </label>
        <Segmentado
          rotulo="O que a célula mostra"
          valor={modo}
          aoMudar={setModo}
          tamanho="sm"
          opcoes={[
            { valor: 'quantidade', rotulo: 'Quantidade' },
            {
              valor: 'peso',
              rotulo: 'Peso do dia',
              titulo: 'O peso próprio do dia (vazio = o do contrato para o dia)'
            }
          ]}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={!editavel || preencher.isPending || !itens.length}
          title={motivo}
          onClick={() => void preencherDiasUteis()}
        >
          <CalendarCheck size={12} /> Preencher dias úteis
        </Button>
        <span className="text-xs text-text-muted">
          {diasUteis.toLocaleString('pt-BR')} dias úteis no período · as células gravam ao sair
        </span>
      </div>

      <EstadoConsulta consulta={presenca} oQue="a presença" vazio={false}>
        <div className="overflow-x-auto rounded border border-border" tabIndex={-1}>
          <table ref={raiz} className="w-max min-w-full border-collapse text-xs">
            <caption className="sr-only">
              Presença de {grupo?.nome} por dia, {modo === 'peso' ? 'peso do dia' : 'quantidade'}
            </caption>
            <thead>
              <tr className="bg-bg-elevated text-2xs uppercase tracking-[0.06em] text-text-dim">
                <th
                  scope="col"
                  className="sticky left-0 z-10 min-w-[240px] bg-bg-elevated px-2 py-1.5 text-left"
                >
                  Item
                </th>
                {dias.map((d) => {
                  const dt = new Date(`${d.dia}T12:00:00`)
                  return (
                    <th
                      key={d.dia}
                      scope="col"
                      title={`${ROTULO_TIPO[d.tipo]}${d.tipo === 'util' ? '' : `, peso ${formatNumber(d.peso, 2)}`}`}
                      className={cn(
                        'w-12 min-w-12 px-0.5 py-1 text-center font-semibold',
                        d.tipo !== 'util' && 'bg-bg-active text-warn'
                      )}
                    >
                      <span className="block tabular">{dt.getDate()}</span>
                      <span className="block font-normal normal-case">
                        {d.tipo === 'feriado' ? 'fer' : SEMANA[dt.getDay()]}
                      </span>
                    </th>
                  )
                })}
                <th scope="col" className="px-2 py-1 text-right">
                  Ponderado
                </th>
                <th scope="col" className="px-2 py-1 text-right">
                  Período
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((it, r) => {
                let soma = 0
                for (const d of dias) {
                  const p = mapa.get(`${it.id}|${d.dia}`)
                  if (p)
                    soma +=
                      it.modo === 'quantidade' ? p.quantidade : p.quantidade * (p.peso ?? d.peso)
                }
                const periodoItem =
                  it.modo === 'quantidade' ? soma : diasUteis > 0 ? soma / diasUteis : 0
                return (
                  <tr key={it.id} className="border-t border-border">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-bg-panel px-2 py-1 text-left font-normal text-text"
                    >
                      <span className="tabular text-text-dim">
                        {it.codigo ? `${it.codigo} ` : ''}
                      </span>
                      {it.descricao}
                      <span className="block text-2xs text-text-muted">
                        {it.modo === 'quantidade'
                          ? `por quantidade (${it.unidade})`
                          : `${formatNumber(it.mobilizada, 2)} mobilizado${it.mobilizada === 1 ? '' : 's'}`}
                      </span>
                    </th>
                    {dias.map((d, c) => {
                      const p = mapa.get(`${it.id}|${d.dia}`)
                      const proprio = p?.peso != null && p.peso !== pesoDia.get(d.dia)
                      const ehPeso = modo === 'peso'
                      const desabilitado = !editavel || (ehPeso && (it.modo === 'quantidade' || !p))
                      return (
                        <td
                          key={d.dia}
                          className={cn(
                            'border-l border-border p-0.5',
                            d.tipo !== 'util' && 'bg-bg-elevated',
                            proprio && !ehPeso && 'bg-warn/10'
                          )}
                          title={proprio ? `Peso próprio ${formatNumber(p!.peso!, 2)}` : undefined}
                        >
                          <CelulaNumerica
                            r={r}
                            c={c}
                            rotulo={`${it.descricao}, ${d.dia.split('-').reverse().join('/')}, ${ehPeso ? 'peso' : 'quantidade'}`}
                            valor={ehPeso ? (p?.peso ?? 0) : (p?.quantidade ?? 0)}
                            casas={ehPeso ? 4 : 6}
                            editavel={!desabilitado}
                            title={
                              !editavel
                                ? motivo
                                : ehPeso && !p
                                  ? 'Sem presença no dia'
                                  : ehPeso && it.modo === 'quantidade'
                                    ? 'Item por quantidade não tem peso'
                                    : undefined
                            }
                            setasLaterais
                            onNav={(dr, dc) => {
                              const nr = r + dr
                              const nc = c + dc
                              if (nr >= 0 && nr < itens.length && nc >= 0 && nc < dias.length)
                                focarCelula(raiz, nr, nc)
                            }}
                            onCommit={(v) =>
                              ehPeso
                                ? gravar(it.id, d.dia, p?.quantidade ?? 0, v)
                                : gravar(it.id, d.dia, v, v ? (p?.peso ?? null) : null)
                            }
                          />
                        </td>
                      )
                    })}
                    <td className="border-l border-border px-2 py-1 text-right tabular text-text-muted">
                      {formatNumber(soma, 2)}
                    </td>
                    <td className="px-2 py-1 text-right tabular font-medium text-text">
                      {formatNumber(periodoItem, 4)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </EstadoConsulta>
      <p className="text-xs text-text-muted">
        Quantidade do período = soma ponderada ÷ dias úteis. Colunas destacadas: sábado, domingo e
        feriado (com o peso do contrato). Célula marcada: peso próprio no dia.
      </p>
    </div>
  )
}
