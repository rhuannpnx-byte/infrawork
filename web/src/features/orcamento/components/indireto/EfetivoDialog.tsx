/**
 * Efetivo do mês da obra, que as linhas calculadas pelo efetivo usam (refeição, alojamento, ônibus, EPI…):
 *   diretos    mão de obra das equipes no plano (média de pessoas do mês, gravada quando o plano é calculado)
 *   indiretos  linhas de pessoas das composições mês a mês (cadastro de mão de obra; em horas, ÷ 220)
 *
 * Aqui se vê o efetivo de cada mês e se marca quem come na obra (função direta ou linha) e se uma linha conta como
 * pessoas. As marcas valem para a obra toda; as linhas calculadas só mudam com "Atualizar" na grade.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Carregando, ErroConsulta } from '@/components/ui/estado'
import { formatNumber } from '@/lib/format'
import { formatDateTimeShort } from '@/lib/format/date'
import { rotuloMes, type AncoraMeses } from '@/lib/indireto/meses'
import { contar } from '@/lib/rotulos'
import {
  useEfetivoIndireto,
  useMarcarEfetivo,
  type EfetivoIndireto,
  type LinhaEfetivo
} from '../../hooks/indireto'
import { detalheDoErro } from '../../lib/erro'

type Conta = 'auto' | 'sim' | 'nao'
const contaDe = (v: boolean | null): Conta => (v === null ? 'auto' : v ? 'sim' : 'nao')
const contaPara = (c: Conta): boolean | null => (c === 'auto' ? null : c === 'sim')

export function EfetivoDialog({
  open,
  onOpenChange,
  indiretoId,
  obraId,
  meses,
  ancora,
  podeEditar,
  motivo
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  indiretoId: string
  obraId: string
  meses: number
  ancora: AncoraMeses | null
  podeEditar: boolean
  motivo?: string
}): ReactNode {
  const consulta = useEfetivoIndireto(open ? indiretoId : null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="xl">
      <DialogHeader>
        <DialogTitle>Efetivo do mês</DialogTitle>
        <p className="text-sm text-text-muted">
          Média de pessoas em cada mês: a mão de obra das equipes no plano (diretos) mais as linhas
          de pessoas das composições mês a mês (indiretos). É a base das linhas calculadas pelo
          efetivo, como refeição e alojamento.
        </p>
      </DialogHeader>
      {consulta.isLoading ? (
        <DialogBody>
          <Carregando texto="Carregando o efetivo…" />
        </DialogBody>
      ) : consulta.error ? (
        <DialogBody>
          <ErroConsulta
            erro={consulta.error}
            oQue="o efetivo da obra"
            aoTentar={() => void consulta.refetch()}
          />
        </DialogBody>
      ) : consulta.data ? (
        <Conteudo
          key={consulta.dataUpdatedAt}
          dados={consulta.data}
          obraId={obraId}
          meses={meses}
          ancora={ancora}
          podeEditar={podeEditar}
          motivo={motivo}
          fechar={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  )
}

function Conteudo({
  dados,
  obraId,
  meses,
  ancora,
  podeEditar,
  motivo,
  fechar
}: {
  dados: EfetivoIndireto
  obraId: string
  meses: number
  ancora: AncoraMeses | null
  podeEditar: boolean
  motivo?: string
  fechar: () => void
}): ReactNode {
  const marcar = useMarcarEfetivo()
  const [comeRecurso, setComeRecurso] = useState<Record<string, boolean>>({})
  const [comeLinha, setComeLinha] = useState<Record<string, boolean>>({})
  const [contaLinha, setContaLinha] = useState<Record<string, Conta>>({})

  const linhasMes = Array.from({ length: meses }, (_, i) => i + 1)
  const totais = linhasMes.reduce(
    (s, k) => {
      const m = dados.meses[String(k)]
      return {
        diretos: s.diretos + (m?.diretos ?? 0),
        indiretos: s.indiretos + (m?.indiretos ?? 0),
        todos: s.todos + (m?.todos ?? 0),
        comem: s.comem + (m?.comem ?? 0)
      }
    },
    { diretos: 0, indiretos: 0, todos: 0, comem: 0 }
  )
  // efetivo de meses que a grade não tem (o plano vai além dela)
  const foraDaGrade = Object.keys(dados.meses).filter((k) => Number(k) > meses).length

  const linhasPorItem = useMemo(() => {
    const m = new Map<string, LinhaEfetivo[]>()
    for (const l of dados.linhas) {
      const chave = `${l.item} ${l.item_descricao}`
      m.set(chave, [...(m.get(chave) ?? []), l])
    }
    return [...m]
  }, [dados.linhas])

  const mudancas = {
    recursos: Object.entries(comeRecurso)
      .filter(([id, v]) => dados.funcoes.find((f) => f.recurso_id === id)?.come_na_obra !== v)
      .map(([id, v]) => ({ id, come_na_obra: v })),
    linhas: dados.linhas.flatMap((l) => {
      const conta = contaLinha[l.insumo_id]
      const come = comeLinha[l.insumo_id]
      const e: { insumo_id: string; conta_efetivo?: boolean | null; come_na_obra?: boolean } = {
        insumo_id: l.insumo_id
      }
      if (conta !== undefined && contaPara(conta) !== l.conta_efetivo)
        e.conta_efetivo = contaPara(conta)
      if (come !== undefined && come !== l.come_na_obra) e.come_na_obra = come
      return Object.keys(e).length > 1 ? [e] : []
    })
  }
  const nMudancas = mudancas.recursos.length + mudancas.linhas.length

  const salvar = async (): Promise<void> => {
    try {
      await marcar.mutateAsync({ obra_id: obraId, ...mudancas })
      toast.success(
        dados.tem_regras
          ? 'Marcas gravadas. Se o efetivo mudou, use Atualizar na grade para refazer as linhas calculadas.'
          : 'Marcas gravadas.'
      )
      fechar()
    } catch (e) {
      toast.error(`Não foi possível gravar as marcas. ${detalheDoErro(e) ?? 'Tente de novo.'}`)
    }
  }

  const plano = dados.plano
  const semDiretos = totais.diretos <= 0
  const th = 'px-2 py-1 font-medium'
  return (
    <>
      <DialogBody className="max-h-[65vh] space-y-4 overflow-y-auto">
        <p className="text-sm text-text">
          {plano ? (
            <>
              Diretos: mão de obra das equipes{' '}
              {plano.linha_de_base ? 'na linha de base' : 'no plano'} &quot;{plano.nome}&quot;
              {plano.calculado_em
                ? `, calculado em ${formatDateTimeShort(plano.calculado_em)}.`
                : ', ainda não calculado.'}
            </>
          ) : (
            'A obra ainda não tem plano: só as linhas de pessoas do indireto entram no efetivo.'
          )}
        </p>
        {plano && semDiretos ? (
          <p className="rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text">
            O plano não trouxe mão de obra direta. Abra o cronograma e calcule o plano: a média de
            pessoas das equipes de cada mês é gravada no cálculo. Plano calculado antes desta versão
            precisa ser calculado de novo.
          </p>
        ) : null}

        <section aria-labelledby="efetivo-meses" className="space-y-1">
          <h3 id="efetivo-meses" className="text-sm font-semibold text-text">
            Pessoas por mês
          </h3>
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full text-xs">
              <thead className="bg-bg-elevated text-text-muted">
                <tr>
                  <th scope="col" className={`${th} text-left`}>
                    Mês
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Diretos
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Indiretos
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Efetivo
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Comem na obra
                  </th>
                </tr>
              </thead>
              <tbody className="tabular">
                {linhasMes.map((k) => {
                  const m = dados.meses[String(k)]
                  return (
                    <tr key={k} className="border-t border-border">
                      <th scope="row" className="px-2 py-1 text-left font-normal text-text">
                        {rotuloMes(k, ancora)}
                      </th>
                      <td className="px-2 py-1 text-right text-text-muted">
                        {m?.diretos ? formatNumber(m.diretos, 2) : '—'}
                      </td>
                      <td className="px-2 py-1 text-right text-text-muted">
                        {m?.indiretos ? formatNumber(m.indiretos, 2) : '—'}
                      </td>
                      <td className="px-2 py-1 text-right font-medium text-text">
                        {m?.todos ? formatNumber(m.todos, 2) : '—'}
                      </td>
                      <td className="px-2 py-1 text-right text-text-muted">
                        {m?.comem ? formatNumber(m.comem, 2) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-bg-elevated tabular text-text">
                <tr className="border-t border-border">
                  <th scope="row" className={`${th} text-left`} title="Soma das médias dos meses">
                    Pessoas × mês
                  </th>
                  <td className="px-2 py-1 text-right">{formatNumber(totais.diretos, 2)}</td>
                  <td className="px-2 py-1 text-right">{formatNumber(totais.indiretos, 2)}</td>
                  <td className="px-2 py-1 text-right font-semibold">
                    {formatNumber(totais.todos, 2)}
                  </td>
                  <td className="px-2 py-1 text-right">{formatNumber(totais.comem, 2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {foraDaGrade > 0 ? (
            <p className="text-xs text-text-muted">
              O plano tem efetivo em {contar(foraDaGrade, 'mês', 'meses')} depois do último mês da
              grade. Use &quot;Ajustar ao plano&quot; para a grade ir até lá.
            </p>
          ) : null}
        </section>

        <section aria-labelledby="efetivo-funcoes" className="space-y-1">
          <h3 id="efetivo-funcoes" className="text-sm font-semibold text-text">
            Funções das equipes (diretos)
          </h3>
          {dados.funcoes.length === 0 ? (
            <p className="text-sm text-text-muted">
              Nenhuma função de mão de obra no plano calculado.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded border border-border">
              {dados.funcoes.map((f) => {
                const come = comeRecurso[f.recurso_id] ?? f.come_na_obra
                return (
                  <li key={f.recurso_id} className="flex items-center gap-3 px-2.5 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 truncate text-text">
                      {f.codigo ? (
                        <span className="tabular text-text-muted">{f.codigo} </span>
                      ) : null}
                      {f.nome}
                    </span>
                    <span
                      className="shrink-0 tabular text-xs text-text-muted"
                      title="Soma das médias dos meses"
                    >
                      {formatNumber(f.pessoas_mes, 2)} pessoas × mês
                    </span>
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-text">
                      <input
                        type="checkbox"
                        checked={come}
                        disabled={!podeEditar}
                        title={motivo}
                        aria-label={`Come na obra: ${f.nome}`}
                        onChange={(e) =>
                          setComeRecurso((s) => ({ ...s, [f.recurso_id]: e.target.checked }))
                        }
                        className="size-4 accent-[var(--accent)]"
                      />
                      Come na obra
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="efetivo-linhas" className="space-y-1">
          <h3 id="efetivo-linhas" className="text-sm font-semibold text-text">
            Linhas das composições mês a mês (indiretos)
          </h3>
          <p className="text-xs text-text-muted">
            Sem marca, conta a linha do cadastro de mão de obra. Marque &quot;Sim&quot; numa linha
            avulsa de pessoas (unidade mês ou un; em horas, ÷ 220) ou &quot;Não&quot; numa de mão de
            obra que não é gente na obra.
          </p>
          {dados.linhas.length === 0 ? (
            <p className="text-sm text-text-muted">Nenhuma linha nas composições mês a mês.</p>
          ) : (
            <div className="space-y-2">
              {linhasPorItem.map(([item, linhas]) => (
                <div key={item} className="rounded border border-border">
                  <div className="border-b border-border bg-bg-elevated px-2.5 py-1 text-xs font-semibold text-text">
                    {item}
                  </div>
                  <ul className="divide-y divide-border">
                    {linhas.map((l) => {
                      const conta = contaLinha[l.insumo_id] ?? contaDe(l.conta_efetivo)
                      const noEfetivo = conta === 'auto' ? l.automatico : conta === 'sim'
                      const come = comeLinha[l.insumo_id] ?? l.come_na_obra
                      const rotulo = `${l.codigo ? `${l.codigo} ` : ''}${l.nome}`
                      return (
                        <li
                          key={l.insumo_id}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5 text-sm"
                        >
                          <span className="min-w-0 flex-1 text-text">
                            <span className="block truncate" title={rotulo}>
                              {rotulo}
                            </span>
                            <span className="block truncate text-xs text-text-muted">
                              {l.grupo ?? 'Sem grupo'} · {l.unidade}
                              {noEfetivo
                                ? ` · ${formatNumber(l.pessoas_mes, 2)} pessoas × mês`
                                : ''}
                            </span>
                          </span>
                          <label className="flex shrink-0 items-center gap-1.5 text-xs text-text">
                            Conta no efetivo
                            <span className="w-36">
                              <Select
                                value={conta}
                                disabled={!podeEditar}
                                title={motivo}
                                aria-label={`Conta no efetivo: ${rotulo}`}
                                onChange={(e) =>
                                  setContaLinha((s) => ({
                                    ...s,
                                    [l.insumo_id]: e.target.value as Conta
                                  }))
                                }
                              >
                                <option value="auto">
                                  {l.automatico ? 'Automático (sim)' : 'Automático (não)'}
                                </option>
                                <option value="sim">Sim</option>
                                <option value="nao">Não</option>
                              </Select>
                            </span>
                          </label>
                          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-text">
                            <input
                              type="checkbox"
                              checked={come}
                              disabled={!podeEditar || !noEfetivo}
                              aria-label={`Come na obra: ${rotulo}`}
                              title={
                                !podeEditar
                                  ? motivo
                                  : !noEfetivo
                                    ? 'Só vale para linha que conta no efetivo'
                                    : undefined
                              }
                              onChange={(e) =>
                                setComeLinha((s) => ({ ...s, [l.insumo_id]: e.target.checked }))
                              }
                              className="size-4 accent-[var(--accent)]"
                            />
                            Come na obra
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={fechar}>
          {podeEditar ? 'Cancelar' : 'Fechar'}
        </Button>
        {podeEditar ? (
          <Button
            type="button"
            onClick={() => void salvar()}
            disabled={nMudancas === 0 || marcar.isPending}
            title={nMudancas === 0 ? 'Nenhuma marca foi mudada.' : undefined}
          >
            {marcar.isPending ? 'Gravando…' : 'Gravar as marcas'}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  )
}
