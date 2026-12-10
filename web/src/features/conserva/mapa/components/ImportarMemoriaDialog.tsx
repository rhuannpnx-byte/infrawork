/**
 * Importar a memória de quantidades da planilha do cliente: as abas com uma linha por km (a área de cada coluna) vão
 * cada uma para um local; cada coluna para um lado (pelo nome do lado no local, com a escolha na prévia); o serviço
 * é opcional (sem ele, é a memória geral do local, a que o mapa usa); a linha Meta/Dia vai para a meta por dia do
 * serviço escolhido. A prévia mostra o que entra, o que fica fora do local e os totais, e avisa quando a memória do
 * local vai ser trocada.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileSpreadsheet, Upload } from 'lucide-react'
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
import { Select } from '@/components/ui/select'
import { formatNumber } from '@/lib/format'
import { contar, rotuloLado } from '@/lib/rotulos'
import {
  ladoDaColuna,
  lerPlanilhaMemoria,
  montarMemoria,
  sugerirLocal,
  type AbaMemoria,
  type LocalMemoria,
  type MapeamentoAba
} from '@/lib/xlsx/memoria/ler'
import type { Lado } from '@/types/conserva'
import type { ObraTrechoMemoria } from '@/types/conserva-mapa'
import { useSalvarMemoria } from '../hooks'

interface EscolhaAba extends MapeamentoAba {
  importar: boolean
  /** o serviço que recebe a meta (vazio = nenhum) */
  servico_meta: string
}

const ORDEM: Lado[] = ['LD', 'CC', 'LE']

export function ImportarMemoriaDialog({
  obraId,
  locais,
  servicos,
  memoria,
  onClose
}: {
  obraId: string
  locais: LocalMemoria[]
  servicos: { id: string; descricao: string; unidade: string | null; modo_medicao?: string }[]
  memoria: ObraTrechoMemoria[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarMemoria()
  const arquivo = useRef<HTMLInputElement>(null)
  const [nome, setNome] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [abas, setAbas] = useState<AbaMemoria[]>([])
  const [outras, setOutras] = useState<string[]>([])
  const [esc, setEsc] = useState<EscolhaAba[]>([])
  const [tentou, setTentou] = useState(false)
  const [gravando, setGravando] = useState(false)
  const eixos = locais.filter((l) => l.tipo === 'eixo')
  // a meta da planilha é em m² por dia: vai para um serviço medido em área
  const servicosArea = servicos.filter((s) => s.modo_medicao === 'extensao_largura')

  const ler = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setNome(f.name)
    try {
      const p = await lerPlanilhaMemoria(await f.arrayBuffer())
      if (!p.abas.length) {
        setErro(
          'Nenhuma aba com a memória de quantidades: a aba precisa da linha de títulos (Tarefa, Canteiro, …) e de uma linha por km com o km na coluna A.'
        )
        setAbas([])
        return
      }
      setAbas(p.abas)
      setOutras(p.outras)
      setEsc(
        p.abas.map((a) => {
          const trecho = sugerirLocal(a.nome, eixos)
          const local = eixos.find((l) => l.id === trecho) ?? null
          return {
            importar: !!trecho,
            trecho_id: trecho,
            lados: a.colunas.map((c) => ladoDaColuna(c.rotulo, local?.lado_rotulos ?? null)),
            item_orcamentario_id: null,
            servico_meta: ''
          }
        })
      )
    } catch (e) {
      setErro(`Não foi possível ler a planilha. ${(e as Error).message}`)
    } finally {
      setLendo(false)
    }
  }

  const resultados = useMemo(
    () =>
      abas.map((a, i) => {
        const e = esc[i]
        const local = eixos.find((l) => l.id === e?.trecho_id)
        return e && local ? montarMemoria(a, local, e) : null
      }),
    [abas, esc, eixos]
  )

  // conferências da prévia
  const errosAba = esc.map((e, i) => {
    if (!e.importar) return null
    if (!e.trecho_id) return 'Escolha o local desta aba.'
    if (!e.lados.some(Boolean)) return 'Associe ao menos uma coluna a um lado.'
    const r = resultados[i]
    if (r?.ladosRepetidos.length)
      return `Duas colunas no mesmo lado (${r.ladosRepetidos.map((l) => rotuloLado(l, locais.find((x) => x.id === e.trecho_id)?.lado_rotulos)).join(', ')}).`
    if (r && !r.linhas.length) return 'Nenhuma faixa desta aba cai dentro do local.'
    const dup = esc.findIndex(
      (o, j) =>
        j !== i &&
        o.importar &&
        o.trecho_id === e.trecho_id &&
        o.item_orcamentario_id === e.item_orcamentario_id
    )
    if (dup >= 0) return `A aba ${abas[dup]!.nome} vai para o mesmo local e serviço.`
    return null
  })
  const metasPorServico = new Map<string, string>()
  esc.forEach((e, i) => {
    if (!e.importar || !e.servico_meta || !resultados[i]?.meta) return
    const t = JSON.stringify(resultados[i]!.meta)
    const ja = metasPorServico.get(e.servico_meta)
    if (ja && ja !== t) errosAba[i] ??= 'Outra aba manda uma meta diferente para o mesmo serviço.'
    metasPorServico.set(e.servico_meta, t)
  })
  const algum = esc.some((e) => e.importar)
  const valido = algum && errosAba.every((x) => !x)

  const mudar = (i: number, p: Partial<EscolhaAba>): void =>
    setEsc((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)))

  const gravar = async (): Promise<void> => {
    setTentou(true)
    setErro(null)
    if (!valido) return
    setGravando(true)
    let faixas = 0
    try {
      for (let i = 0; i < abas.length; i++) {
        const e = esc[i]!
        const r = resultados[i]
        if (!e.importar || !r || !e.trecho_id) continue
        faixas += await salvar.mutateAsync({
          trecho_id: e.trecho_id,
          linhas: r.linhas,
          substituir: true,
          meta:
            e.servico_meta && r.meta
              ? { obra_id: obraId, servico_id: e.servico_meta, meta_diaria: r.meta }
              : null
        })
      }
      toast.success(`Memória de quantidades gravada: ${contar(faixas, 'faixa', 'faixas')}.`)
      onClose()
    } catch (er) {
      setErro(`Não foi possível gravar a memória. ${(er as Error).message}`)
    } finally {
      setGravando(false)
    }
  }

  const m2 = (v: number): string => `${formatNumber(v, 0)} m²`
  const ha = (v: number): string => `${formatNumber(v / 10000, 2)} ha`

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" disableDismiss={gravando}>
      <DialogHeader>
        <DialogTitle>Importar memória de quantidades</DialogTitle>
        <DialogDescription>
          A área de cada km e lado, da planilha com uma linha por km. Ela é a base do % coberto no
          diagrama da rodovia.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <DialogErrorBanner message={erro} />
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={arquivo}
            type="file"
            accept=".xlsx,.xlsm"
            className="hidden"
            aria-label="Planilha com a memória de quantidades"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void ler(f)
              e.target.value = ''
            }}
          />
          <Button
            variant="secondary"
            disabled={lendo || gravando}
            onClick={() => arquivo.current?.click()}
            data-foco-inicial=""
          >
            <Upload size={14} /> {nome ? 'Trocar planilha' : 'Escolher planilha'}
          </Button>
          {nome ? (
            <span className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted">
              <FileSpreadsheet size={14} className="shrink-0" />
              <span className="truncate">{lendo ? `Lendo ${nome}…` : nome}</span>
            </span>
          ) : (
            <span className="text-sm text-text-muted">
              Uma aba por rodovia: títulos (Tarefa, Canteiro, …), Unidade, Quantidade, Meta/Dia e um
              km por linha.
            </span>
          )}
        </div>
        {outras.length && abas.length ? (
          <p className="text-xs text-text-muted">
            {contar(abas.length, 'aba de memória encontrada', 'abas de memória encontradas')}; as
            outras {contar(outras.length, 'aba', 'abas')} da planilha não entram.
          </p>
        ) : null}

        {abas.map((a, i) => {
          const e = esc[i]!
          const local = eixos.find((l) => l.id === e.trecho_id)
          const r = resultados[i]
          const existentes = memoria.filter(
            (m) => m.trecho_id === e.trecho_id && m.item_orcamentario_id === e.item_orcamentario_id
          ).length
          const ladosDoLocal = ORDEM.filter((l) => local?.lado_rotulos?.[l])
          const erroAba = tentou ? errosAba[i] : null
          return (
            <section
              key={a.nome}
              aria-label={`Aba ${a.nome}`}
              className="space-y-3 rounded border border-border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold text-text">
                  <input
                    type="checkbox"
                    checked={e.importar}
                    onChange={(x) => mudar(i, { importar: x.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Aba {a.nome}
                </label>
                <span className="text-xs text-text-muted">
                  {contar(a.linhas.length, 'linha de km', 'linhas de km')} (km{' '}
                  {formatNumber(a.linhas[0]!.km, 3)} a {formatNumber(a.linhas.at(-1)!.km, 3)}),
                  passo de {formatNumber(a.passo, 3)} km
                </span>
              </div>
              {e.importar ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Campo rotulo="Local" erro={erroAba && !e.trecho_id ? erroAba : null}>
                      <Select
                        value={e.trecho_id ?? ''}
                        onChange={(x) => {
                          const novo = eixos.find((l) => l.id === x.target.value) ?? null
                          mudar(i, {
                            trecho_id: novo?.id ?? null,
                            lados: a.colunas.map((c) =>
                              ladoDaColuna(c.rotulo, novo?.lado_rotulos ?? null)
                            )
                          })
                        }}
                      >
                        <option value="">Escolha…</option>
                        {eixos.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.nome}
                          </option>
                        ))}
                      </Select>
                    </Campo>
                    <Campo rotulo="Serviço" dica="Vazio: a memória geral do local (a do diagrama).">
                      <Select
                        value={e.item_orcamentario_id ?? ''}
                        onChange={(x) => mudar(i, { item_orcamentario_id: x.target.value || null })}
                      >
                        <option value="">Memória geral do local</option>
                        {servicos.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.descricao}
                          </option>
                        ))}
                      </Select>
                    </Campo>
                    <Campo
                      rotulo="Meta por dia vai para o serviço"
                      dica={
                        r?.meta
                          ? `Meta da aba: ${ORDEM.filter((l) => r.meta?.[l])
                              .map(
                                (l) =>
                                  `${rotuloLado(l, local?.lado_rotulos)} ${formatNumber(r.meta![l]!, 0)}`
                              )
                              .join(', ')} m²/dia`
                          : 'A aba não tem a linha Meta/Dia nas colunas associadas.'
                      }
                    >
                      <Select
                        value={e.servico_meta}
                        disabled={!r?.meta}
                        onChange={(x) => mudar(i, { servico_meta: x.target.value })}
                      >
                        <option value="">Não gravar a meta</option>
                        {servicosArea.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.descricao}
                          </option>
                        ))}
                      </Select>
                    </Campo>
                  </div>

                  <div
                    className="overflow-x-auto"
                    tabIndex={0}
                    role="region"
                    aria-label={`Colunas da aba ${a.nome}`}
                  >
                    <table className="w-full min-w-[560px] text-sm" data-sem-ajuste>
                      <thead>
                        <tr className="border-y border-border bg-bg-elevated text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
                          <th className="px-2 py-1.5 text-left font-semibold">
                            Coluna da planilha
                          </th>
                          <th className="px-2 py-1.5 text-right font-semibold">
                            Total na planilha
                          </th>
                          <th className="px-2 py-1.5 text-right font-semibold">Meta/dia</th>
                          <th className="px-2 py-1.5 text-left font-semibold">Lado no local</th>
                          <th className="px-2 py-1.5 text-right font-semibold">Vai gravar</th>
                        </tr>
                      </thead>
                      <tbody>
                        {a.colunas.map((c, k) => {
                          const lado = e.lados[k] ?? null
                          const vai = lado ? r?.porLado[lado] : null
                          return (
                            <tr key={c.coluna} className="border-b border-border last:border-b-0">
                              <td className="px-2 py-1.5 text-text">
                                {c.rotulo}
                                {c.unidade ? (
                                  <span className="text-text-muted"> ({c.unidade})</span>
                                ) : null}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular text-text-muted">
                                {c.quantidade == null ? '—' : m2(c.quantidade)}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular text-text-muted">
                                {c.meta == null ? '—' : formatNumber(c.meta, 0)}
                              </td>
                              <td className="px-2 py-1">
                                <Select
                                  aria-label={`Lado da coluna ${c.rotulo}`}
                                  value={lado ?? ''}
                                  disabled={!local}
                                  onChange={(x) =>
                                    mudar(i, {
                                      lados: e.lados.map((v, j) =>
                                        j === k ? ((x.target.value || null) as Lado | null) : v
                                      )
                                    })
                                  }
                                  className="h-7 w-44"
                                >
                                  <option value="">Não importar</option>
                                  {ladosDoLocal.map((l) => (
                                    <option key={l} value={l}>
                                      {rotuloLado(l, local?.lado_rotulos)} ({l})
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-2 py-1.5 text-right tabular text-text">
                                {vai
                                  ? `${m2(vai.area_m2)} em ${contar(vai.faixas, 'faixa', 'faixas')}`
                                  : '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {r ? (
                    <div className="space-y-1 text-sm">
                      <p className="text-text">
                        Vai gravar{' '}
                        <strong className="tabular">
                          {m2(r.area_total_m2)} ({ha(r.area_total_m2)})
                        </strong>{' '}
                        em {contar(r.linhas.length, 'faixa', 'faixas')} no local {local?.nome} (km{' '}
                        {formatNumber(r.kmLocal[0], 3)} a {formatNumber(r.kmLocal[1], 3)}).
                      </p>
                      {r.fora.length ? (
                        <p className="text-warn">
                          {contar(r.fora.length, 'linha fica fora', 'linhas ficam fora')} do local
                          (km{' '}
                          {r.fora
                            .slice(0, 6)
                            .map((k) => formatNumber(k, 3))
                            .join(', ')}
                          {r.fora.length > 6 ? '…' : ''}) e não{' '}
                          {r.fora.length === 1 ? 'entra' : 'entram'}.
                        </p>
                      ) : null}
                      {r.cortadas.length ? (
                        <p className="text-warn">
                          {contar(r.cortadas.length, 'linha passa', 'linhas passam')} do fim do
                          local (km {r.cortadas.map((k) => formatNumber(k, 3)).join(', ')}): a faixa
                          foi cortada e a área, reduzida na mesma proporção.
                        </p>
                      ) : null}
                      {r.vazias ? (
                        <p className="text-text-muted">
                          {contar(r.vazias, 'linha sem área', 'linhas sem área')} nas colunas
                          associadas.
                        </p>
                      ) : null}
                      {existentes ? (
                        <p className="flex items-center gap-2 text-text-muted">
                          <Badge variant="warn">Troca</Badge>A{' '}
                          {e.item_orcamentario_id ? 'memória deste serviço' : 'memória geral'} do
                          local tem {contar(existentes, 'faixa gravada', 'faixas gravadas')}, que{' '}
                          {existentes === 1 ? 'será trocada' : 'serão trocadas'} pelas da planilha.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {erroAba ? (
                    <p role="alert" className="text-sm text-danger">
                      {erroAba}
                    </p>
                  ) : null}
                </>
              ) : null}
            </section>
          )
        })}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={gravando}>
          Cancelar
        </Button>
        <Button
          onClick={() => void gravar()}
          disabled={!abas.length || gravando || (tentou && !valido)}
          title={
            !abas.length
              ? 'Escolha a planilha antes'
              : tentou && !valido
                ? 'Corrija o que está apontado nas abas'
                : undefined
          }
        >
          {gravando ? 'Gravando…' : 'Gravar memória'}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
