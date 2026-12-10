/**
 * Importa a planilha do organograma (tipo, número, encarregado, fiscal, equipamento, atividades e contrato de cada
 * equipe) com prévia: cada contrato, tipo, serviço, encarregado e equipe aponta o que já existe na obra ou nasce. A
 * gravação é uma transação só (conserva_organograma_importar).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import { loadWorkbook } from '@/lib/xlsx/download'
import { cellText } from '@/lib/xlsx/parse-sheet'
import { contar, rotuloFrenteExecutor, rotuloFrenteLayout, rotuloModoMedicao } from '@/lib/rotulos'
import type { ObraContrato } from '@/types/conserva'
import type { EquipamentoObra, FrenteComServicos, ServicoConserva } from '../../hooks'
import { useImportarOrganograma, type Organograma } from '../hooks'
import {
  acharCabecalho,
  chave,
  frentesADesativar,
  lerOrganograma,
  montarPrevia,
  payloadDaPrevia,
  type PlanilhaOrganograma,
  type Previa
} from '../planilha'

const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'
const CRIA = ''

function Tabela({
  titulo,
  nota,
  children
}: {
  titulo: string
  nota?: string
  children: ReactNode
}): ReactNode {
  return (
    <section className="rounded border border-border">
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
        <h3 className="text-sm font-semibold text-text">{titulo}</h3>
        {nota ? <span className="text-xs text-text-muted">{nota}</span> : null}
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">{children}</table>
      </div>
    </section>
  )
}

export function ImportarOrganogramaDialog({
  obraId,
  org,
  contratos,
  tipos,
  servicos,
  equipamentos,
  onClose
}: {
  obraId: string
  org: Organograma
  contratos: ObraContrato[]
  tipos: FrenteComServicos[]
  servicos: ServicoConserva[]
  equipamentos: EquipamentoObra[]
  onClose: () => void
}): ReactNode {
  const importar = useImportarOrganograma()
  const [lendo, setLendo] = useState(false)
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [lida, setLida] = useState<PlanilhaOrganograma | null>(null)
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [manter, setManter] = useState<Set<string>>(new Set())
  const [erro, setErro] = useState<string | null>(null)

  const existentes = useMemo(
    () => ({
      contratos: contratos.map((c) => ({ id: c.id, numero: c.numero, nome: c.nome })),
      servicos: servicos.map((s) => ({
        id: s.id,
        descricao: s.descricao,
        unidade: s.unidade,
        apelidos: tipos.flatMap((f) =>
          f.servicos
            .filter((x) => x.item_orcamentario_id === s.id && x.rotulo)
            .map((x) => x.rotulo!)
        )
      })),
      frentes: tipos.map((f) => ({ id: f.id, nome: f.nome, ativa: f.ativa })),
      encarregados: org.encarregados.map((e) => ({ id: e.id, nome: e.nome, ativo: e.ativo })),
      equipes: org.equipes.map((q) => ({ id: q.id, nome: q.nome, ativo: q.ativo })),
      equipamentos: equipamentos.map((e) => ({ id: e.id, apelido: e.apelido }))
    }),
    [contratos, servicos, tipos, org, equipamentos]
  )

  const escolher = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      const wb = await loadWorkbook(await f.arrayBuffer())
      const grades = wb.worksheets.map((ws) => {
        const linhas: string[][] = []
        ws.eachRow({ includeEmpty: true }, (row, n) => {
          const l: string[] = []
          for (let c = 1; c <= Math.max(row.cellCount, 12); c++) l.push(cellText(row.getCell(c)))
          linhas[n - 1] = l
        })
        return { nome: ws.name, linhas: Array.from(linhas, (l) => l ?? []) }
      })
      const aba =
        grades.find((g) => chave(g.nome).includes('parametro') && acharCabecalho(g.linhas)) ??
        grades.find((g) => acharCabecalho(g.linhas))
      if (!aba) {
        setErro(
          'Nenhuma aba do arquivo tem as colunas Equipe, Encarregado e Fiscal. Confira o arquivo.'
        )
        return
      }
      const p = lerOrganograma(aba.linhas)
      if (!p.equipes.length) {
        setErro(p.avisos.join(' ') || 'Nenhuma equipe lida.')
        return
      }
      setLida(p)
      setPrevia(montarPrevia(p, existentes))
      setManter(new Set())
    } catch (e) {
      setErro(
        `Não foi possível ler o arquivo. ${(e as Error).message || 'Confira se é uma planilha .xlsx.'}`
      )
    } finally {
      setLendo(false)
    }
  }

  const trocar = <K extends 'contratos' | 'servicos' | 'tipos' | 'encarregados' | 'equipes'>(
    lista: K,
    ref: string,
    id: string
  ): void =>
    setPrevia((p) =>
      p
        ? {
            ...p,
            [lista]: (p[lista] as { ref: string; id: string | null }[]).map((x) =>
              x.ref === ref ? { ...x, id: id || null } : x
            )
          }
        : p
    )

  // as frentes antigas que nenhum tipo usa saem do lançamento (a menos que você as mantenha)
  const desativaveis = previa ? frentesADesativar(previa.tipos, existentes.frentes) : []
  const desativar = desativaveis.filter((id) => !manter.has(id))

  // conferências antes de gravar
  const problemas: string[] = []
  if (previa) {
    const dupl = (ids: (string | null)[], oQue: string, nomeDe: (id: string) => string): void => {
      const vistos = new Set<string>()
      for (const id of ids) {
        if (!id) continue
        if (vistos.has(id))
          problemas.push(`${oQue} ${nomeDe(id)} foi escolhido para duas linhas da planilha.`)
        vistos.add(id)
      }
    }
    dupl(
      previa.tipos.map((t) => t.id),
      'O tipo',
      (id) => tipos.find((t) => t.id === id)?.nome ?? ''
    )
    dupl(
      previa.equipes.map((q) => q.id),
      'A equipe',
      (id) => org.equipes.find((q) => q.id === id)?.nome ?? ''
    )
    dupl(
      previa.encarregados.map((e) => e.id),
      'O encarregado',
      (id) => org.encarregados.find((e) => e.id === id)?.nome ?? ''
    )
    for (const t of previa.tipos)
      if (!t.id && tipos.some((f) => chave(f.nome) === chave(t.nome)))
        problemas.push(`Já existe um tipo chamado ${t.nome}: escolha-o em vez de criar outro.`)
    // nomes das equipes depois da importação: as renomeadas e as que ficam como estão
    const tocadas = new Set(previa.equipes.map((q) => q.id).filter(Boolean))
    const nomes = new Map<string, string>()
    for (const q of org.equipes) if (!tocadas.has(q.id)) nomes.set(chave(q.nome), q.nome)
    for (const q of previa.equipes) {
      if (nomes.has(chave(q.nome)))
        problemas.push(
          `Já existe uma equipe chamada ${nomes.get(chave(q.nome))}: escolha-a na linha de ${q.nome}.`
        )
      nomes.set(chave(q.nome), q.nome)
    }
  }

  const gravar = (): void => {
    if (!previa || problemas.length) return
    setErro(null)
    importar.mutate(
      { obra_id: obraId, dados: payloadDaPrevia({ ...previa, desativar }) },
      {
        onSuccess: (r) => {
          toast.success(
            `Organograma importado: ${contar(r.equipes, 'equipe', 'equipes')}, ${contar(r.tipos, 'tipo novo', 'tipos novos')}, ${contar(r.servicos, 'serviço novo', 'serviços novos')}, ${contar(r.encarregados, 'encarregado novo', 'encarregados novos')}.`
          )
          onClose()
        },
        onError: (e) => setErro(`Não foi possível importar. ${e.message}`)
      }
    )
  }

  const nomeEquipe = (id: string | null): string => org.equipes.find((q) => q.id === id)?.nome ?? ''
  const criaN = previa
    ? {
        contratos: previa.contratos.filter((x) => !x.id).length,
        servicos: previa.servicos.filter((x) => !x.id).length,
        tipos: previa.tipos.filter((x) => !x.id).length,
        encarregados: previa.encarregados.filter((x) => !x.id).length,
        equipes: previa.equipes.filter((x) => !x.id).length
      }
    : null

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      disableDismiss={importar.isPending}
    >
      <div className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>Importar a planilha do organograma</DialogTitle>
          <DialogDescription>
            {previa
              ? `${arquivo}: confira o que já existe na obra e o que vai nascer.`
              : 'Uma linha por equipe com o tipo, o número, o encarregado, o fiscal, o equipamento, as atividades e o contrato.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          {!previa ? (
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded border border-dashed border-border-strong px-4 py-8 text-center text-sm text-text-muted hover:bg-bg-hover">
              <FileUp size={20} aria-hidden />
              {lendo ? 'Lendo…' : 'Escolha a planilha (.xlsx)'}
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                aria-label="Planilha do organograma (.xlsx)"
                disabled={lendo}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void escolher(f)
                }}
              />
            </label>
          ) : (
            <>
              {lida?.avisos.length ? (
                <ul className="rounded border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-text">
                  {lida.avisos.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              ) : null}

              <Tabela titulo="Contratos" nota="Pelo número do contrato.">
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5">Na planilha</th>
                    <th className="w-72 px-3 py-1.5">Na obra</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.contratos.map((c) => (
                    <tr key={c.ref} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-1 text-text">{c.nome}</td>
                      <td className="px-3 py-1">
                        <Select
                          value={c.id ?? CRIA}
                          onChange={(e) => trocar('contratos', c.ref, e.target.value)}
                          aria-label={`Contrato ${c.nome} na obra`}
                          className="h-7"
                        >
                          <option value={CRIA}>Criar o contrato {c.numero}</option>
                          {contratos.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.numero}
                              {x.nome ? ` · ${x.nome}` : ''}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Tabela>

              <Tabela titulo="Tipos de equipe" nota="O pacote do tipo passa a ser o da planilha.">
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5">Na planilha</th>
                    <th className="px-3 py-1.5">Lançamento</th>
                    <th className="px-3 py-1.5 text-right">Serviços</th>
                    <th className="w-72 px-3 py-1.5">Na obra</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.tipos.map((t) => (
                    <tr key={t.ref} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-1 font-medium text-text">{t.nome}</td>
                      <td className="px-3 py-1 text-text-muted">
                        {t.id
                          ? 'o do tipo'
                          : `${rotuloFrenteLayout(t.layout)} · ${rotuloFrenteExecutor(t.executor).toLowerCase()}`}
                      </td>
                      <td className="px-3 py-1 text-right tabular text-text-muted">
                        {t.servicos.length}
                      </td>
                      <td className="px-3 py-1">
                        <Select
                          value={t.id ?? CRIA}
                          onChange={(e) => trocar('tipos', t.ref, e.target.value)}
                          aria-label={`Tipo ${t.nome} na obra`}
                          className="h-7"
                        >
                          <option value={CRIA}>Criar o tipo</option>
                          {tipos.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.nome}
                              {!x.ativa ? ' (inativo)' : ''}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Tabela>

              <Tabela
                titulo="Serviços"
                nota="O serviço novo nasce com a forma de medir pela unidade; ajuste em Locais e serviços. Ligue-o ao SIGA para lançar."
              >
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5">Atividade</th>
                    <th className="px-3 py-1.5">Unidade</th>
                    <th className="w-80 px-3 py-1.5">Na obra</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.servicos.map((s) => {
                    const ex = servicos.find((x) => x.id === s.id)
                    return (
                      <tr key={s.ref} className="border-b border-border last:border-b-0">
                        <td className="px-3 py-1 text-text">{s.nome}</td>
                        <td className="px-3 py-1 text-text-muted">
                          {s.unidade}
                          {ex && ex.unidade && chave(ex.unidade) !== chave(s.unidade) ? (
                            <span className="text-warn"> (na obra: {ex.unidade})</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-1">
                          <Select
                            value={s.id ?? CRIA}
                            onChange={(e) => trocar('servicos', s.ref, e.target.value)}
                            aria-label={`Serviço ${s.nome} na obra`}
                            className="h-7"
                          >
                            <option value={CRIA}>
                              Criar ({rotuloModoMedicao(s.modo).toLowerCase()})
                            </option>
                            {servicos.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.codigo} · {x.descricao} ({x.unidade ?? '—'})
                              </option>
                            ))}
                          </Select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </Tabela>

              <Tabela titulo="Encarregados">
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5">Na planilha</th>
                    <th className="w-80 px-3 py-1.5">Na obra</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.encarregados.map((e) => (
                    <tr key={e.ref} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-1 text-text">{e.nome}</td>
                      <td className="px-3 py-1">
                        <Select
                          value={e.id ?? CRIA}
                          onChange={(x) => trocar('encarregados', e.ref, x.target.value)}
                          aria-label={`Encarregado ${e.nome} na obra`}
                          className="h-7"
                        >
                          <option value={CRIA}>Criar o encarregado</option>
                          {org.encarregados.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.nome}
                              {!x.ativo ? ' (inativo)' : ''}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Tabela>

              <Tabela
                titulo="Equipes"
                nota="A equipe da obra escolhida passa a ter o nome da planilha; os lançamentos dela continuam."
              >
                <thead>
                  <tr className={CAB}>
                    <th className="px-3 py-1.5">Na planilha</th>
                    <th className="px-3 py-1.5">Encarregado</th>
                    <th className="px-3 py-1.5">Fiscais</th>
                    <th className="w-64 px-3 py-1.5">Na obra</th>
                  </tr>
                </thead>
                <tbody>
                  {previa.equipes.map((q) => (
                    <tr key={q.ref} className="border-b border-border align-top last:border-b-0">
                      <td className="px-3 py-1 font-medium text-text">{q.nome}</td>
                      <td className="px-3 py-1 text-text-muted">
                        {previa.encarregados.find((e) => e.ref === q.encarregado)?.nome ?? '—'}
                      </td>
                      <td className="px-3 py-1 text-text-muted">
                        {q.fiscais
                          .map((f) => (f.equipamento ? `${f.nome} (${f.equipamento})` : f.nome))
                          .join(', ') || '—'}
                        {q.semEquipamento.length ? (
                          <span className="block text-xs text-warn">
                            Sem {q.semEquipamento.join(', ')} na obra: o fiscal fica sem
                            equipamento.
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-1">
                        <Select
                          value={q.id ?? CRIA}
                          onChange={(e) => trocar('equipes', q.ref, e.target.value)}
                          aria-label={`Equipe ${q.nome} na obra`}
                          className="h-7"
                        >
                          <option value={CRIA}>Criar a equipe</option>
                          {org.equipes.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.nome}
                              {!x.ativo ? ' (inativa)' : ''}
                            </option>
                          ))}
                        </Select>
                        {q.id && nomeEquipe(q.id) !== q.nome ? (
                          <span className="block text-xs text-text-muted">
                            {nomeEquipe(q.id)} → {q.nome}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Tabela>

              {desativaveis.length ? (
                <section className="rounded border border-border px-3 py-2">
                  <h3 className="text-sm font-semibold text-text">Frentes que não viraram tipo</h3>
                  <p className="text-xs text-text-muted">
                    Marcadas saem do lançamento (ficam inativas); os lançamentos delas continuam.
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {desativaveis.map((id) => (
                      <li key={id}>
                        <label className="flex items-center gap-2 text-sm text-text">
                          <input
                            type="checkbox"
                            checked={!manter.has(id)}
                            onChange={(e) =>
                              setManter((s) => {
                                const n = new Set(s)
                                if (e.target.checked) n.delete(id)
                                else n.add(id)
                                return n
                              })
                            }
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          {tipos.find((t) => t.id === id)?.nome}
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {problemas.length ? (
                <ul
                  role="alert"
                  className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                >
                  {problemas.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          {criaN ? (
            <span className="mr-auto text-xs text-text-muted">
              Nascem: {contar(criaN.equipes, 'equipe', 'equipes')},{' '}
              {contar(criaN.tipos, 'tipo', 'tipos')},{' '}
              {contar(criaN.servicos, 'serviço', 'serviços')},{' '}
              {contar(criaN.encarregados, 'encarregado', 'encarregados')}
              {criaN.contratos ? `, ${contar(criaN.contratos, 'contrato', 'contratos')}` : ''}.
            </span>
          ) : null}
          <Button type="button" variant="secondary" onClick={onClose} disabled={importar.isPending}>
            Cancelar
          </Button>
          {previa ? (
            <Button
              type="button"
              onClick={gravar}
              disabled={importar.isPending || problemas.length > 0}
              title={problemas.length ? 'Resolva os pontos em vermelho antes' : undefined}
            >
              {importar.isPending ? 'Importando…' : 'Importar'}
            </Button>
          ) : null}
        </DialogFooter>
      </div>
    </Dialog>
  )
}
