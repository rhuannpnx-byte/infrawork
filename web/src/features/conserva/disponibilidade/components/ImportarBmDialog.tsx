/**
 * Importação do boletim de medição do cliente (BMS em .xlsx) num contrato medido por disponibilidade, com prévia:
 * o cabeçalho (contrato, vigência, período, nº do boletim e dias úteis), os grupos e itens, as equipes extras, os
 * materiais, os totais lidos ao lado dos do arquivo e os avisos da leitura. Grava por `contrato_bm_importar`: a
 * planilha do contrato no orçamento, os itens, a presença do período, os materiais e a medição (aberta, para
 * conferir e fechar). O rateio por município do boletim (percentual ou pelos km de cada município) troca o do contrato
 * quando o usuário marca; a linha por km procura o local pelo nome da rodovia.
 */
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { FileUp, Loader2 } from 'lucide-react'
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
import { FaixaIndicadores, Indicador } from '@/components/ui/indicador'
import { dataBR } from '@/lib/format/local-date'
import { fmtBRL } from '@/lib/money'
import { contar } from '@/lib/rotulos'
import {
  lerBoletimBm,
  payloadImportacao,
  type BoletimBm
} from '@/lib/xlsx/medicao-conserva/bm-importar'
import type { ObraContrato } from '@/types/conserva'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { useImportarBm, useSalvarRateio, type ResultadoImportacaoBm } from '../hooks'

const soLetras = (t: string | null | undefined): string =>
  (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

type Passo = 'arquivo' | 'previa' | 'gravando' | 'resultado'
const CAB =
  'border-y border-border bg-bg-elevated text-left text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim'

export function ImportarBmDialog({
  obraId,
  contrato,
  temFechadas,
  open,
  onOpenChange,
  aoImportar
}: {
  obraId: string
  contrato: Pick<ObraContrato, 'id' | 'numero' | 'nome' | 'vigencia_inicio' | 'vigencia_fim'>
  /** o contrato já tem medição fechada: o acumulado do boletim não vira saldo inicial */
  temFechadas: boolean
  open: boolean
  onOpenChange: (v: boolean) => void
  /** a medição criada ou atualizada */
  aoImportar?: (medicaoId: string | null) => void
}): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  const importar = useImportarBm()
  const salvarRateio = useSalvarRateio()
  const { data: trechos = [] } = useObraTrechos(obraId)
  const [trocarRateio, setTrocarRateio] = useState(false)
  const [passo, setPasso] = useState<Passo>('arquivo')
  const [arquivo, setArquivo] = useState<string | null>(null)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [bm, setBm] = useState<BoletimBm | null>(null)
  const [saldoInicial, setSaldoInicial] = useState(!temFechadas)
  const [orcamento, setOrcamento] = useState(true)
  const [vigencia, setVigencia] = useState(true)
  const [resultado, setResultado] = useState<ResultadoImportacaoBm | null>(null)

  const fechar = (v: boolean): void => {
    if (passo === 'gravando') return
    onOpenChange(v)
  }
  const escolher = async (f: File): Promise<void> => {
    setErro(null)
    setLendo(true)
    setArquivo(f.name)
    try {
      const b = await lerBoletimBm(await f.arrayBuffer())
      setBm(b)
      setTrocarRateio(!!b.rateio?.linhas.length)
      setVigencia(
        !!b.contrato.vigencia_inicio &&
          (b.contrato.vigencia_inicio !== contrato.vigencia_inicio ||
            b.contrato.vigencia_fim !== contrato.vigencia_fim)
      )
      setPasso('previa')
    } catch (e) {
      setErro(`Não foi possível ler o boletim. ${(e as Error).message}`)
    } finally {
      setLendo(false)
    }
  }
  const gravar = async (): Promise<void> => {
    if (!bm) return
    setErro(null)
    setPasso('gravando')
    try {
      const r = await importar.mutateAsync({
        contrato_id: contrato.id,
        dados: payloadImportacao(bm, { acumuladoInicial: saldoInicial, orcamento, vigencia })
      })
      if (trocarRateio && bm.rateio?.linhas.length) {
        const modo = bm.rateio.modo
        await salvarRateio.mutateAsync({
          contrato_id: contrato.id,
          modo,
          linhas: bm.rateio.linhas.map((l) => ({
            municipio: l.municipio,
            rodovia: l.rodovia,
            centro_custo: l.centro_custo,
            percentual: modo === 'percentual' ? l.percentual : null,
            trecho_id: modo === 'producao' ? (trechoDaRodovia(l.rodovia) ?? null) : null,
            km_inicial: modo === 'producao' ? (l.km_inicial ?? null) : null,
            km_final: modo === 'producao' ? (l.km_final ?? null) : null
          }))
        })
      }
      setResultado(r)
      setPasso('resultado')
      toast.success('Boletim importado.')
      aoImportar?.(r.medicao_id)
    } catch (e) {
      setErro(`Não foi possível importar. ${(e as Error).message}`)
      setPasso('previa')
    }
  }

  /** o local cujo nome tem a rodovia da linha ("BR-452" acha "BR-452 Itumbiara") */
  function trechoDaRodovia(rodovia: string | null): string | undefined {
    const r = soLetras(rodovia)
    return r ? trechos.find((t) => soLetras(t.nome).includes(r))?.id : undefined
  }
  const semLocal =
    bm?.rateio?.modo === 'producao'
      ? bm.rateio.linhas.filter((l) => !trechoDaRodovia(l.rodovia)).length
      : 0
  const doContrato = bm?.grupos.filter((g) => !g.extra) ?? []
  const extras = bm?.grupos.filter((g) => g.extra) ?? []
  const nItens = doContrato.reduce((s, g) => s + g.itens.length, 0)
  const nExtras = extras.reduce((s, g) => s + g.itens.length, 0)
  const confere = (calc: number, arq: number | null): ReactNode =>
    arq == null ? null : Math.abs(Math.round(calc * 100) - Math.round(arq * 100)) <= 1 ? (
      <span>igual ao arquivo</span>
    ) : (
      <span className="text-danger">o arquivo mostra {fmtBRL(arq)}</span>
    )

  return (
    <Dialog
      open={open}
      onOpenChange={fechar}
      size={passo === 'arquivo' ? 'md' : 'lg'}
      disableDismiss={passo === 'gravando'}
      manterAoClicarFora
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>Importar o boletim · contrato {contrato.numero}</DialogTitle>
        <DialogDescription>
          {passo === 'arquivo'
            ? 'Envie o boletim de medição do cliente (.xlsx) com a planilha do contrato e a memória diária.'
            : passo === 'previa'
              ? 'Confira o que foi lido. Nada é gravado antes de importar.'
              : passo === 'gravando'
                ? 'Gravando, sem fechar a janela.'
                : 'Resultado da importação.'}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <DialogErrorBanner message={erro} />
        {passo === 'arquivo' ? (
          <div className="space-y-3 rounded border border-border bg-bg-panel p-3">
            <p className="text-sm text-text-muted">
              São lidas as abas Planilha, Memoria, a memória das equipes extras, MATERIAIS e as de
              rateio. Os grupos e itens do contrato entram no orçamento da obra; a presença do mês
              vira a medição do período, aberta para você conferir e fechar.
            </p>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => input.current?.click()} disabled={lendo}>
                {lendo ? <Loader2 size={12} className="animate-spin" /> : <FileUp size={12} />}
                {lendo ? 'Lendo o arquivo…' : 'Escolher arquivo'}
              </Button>
              {arquivo ? <span className="truncate text-sm text-text-muted">{arquivo}</span> : null}
            </div>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xlsm"
              className="hidden"
              aria-label="Boletim de medição do cliente (.xlsx)"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void escolher(f)
                e.target.value = ''
              }}
            />
          </div>
        ) : null}

        {(passo === 'previa' || passo === 'gravando') && bm ? (
          <>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div className="flex gap-2">
                <dt className="text-text-muted">Contrato no arquivo</dt>
                <dd className="text-text">{bm.contrato.numero ?? '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-text-muted">Boletim</dt>
                <dd className="text-text">
                  {bm.periodo.numero ? `nº ${bm.periodo.numero}` : '—'} ·{' '}
                  {dataBR(bm.periodo.inicio)} a {dataBR(bm.periodo.fim)}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-text-muted">Vigência</dt>
                <dd className="text-text">
                  {bm.contrato.vigencia_inicio
                    ? `${dataBR(bm.contrato.vigencia_inicio)} a ${dataBR(bm.contrato.vigencia_fim)}`
                    : '—'}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-text-muted">Dias úteis</dt>
                <dd className="text-text">{bm.periodo.dias_uteis ?? '—'}</dd>
              </div>
            </dl>

            <FaixaIndicadores rotulo="Totais lidos">
              <Indicador
                rotulo="Contrato no período"
                valor={fmtBRL(bm.totais.periodo)}
                tamanho="sm"
              >
                {confere(bm.totais.periodo, bm.totais_boletim.periodo)}
              </Indicador>
              <Indicador rotulo="Acumulado" valor={fmtBRL(bm.totais.acumulado)} tamanho="sm">
                {confere(bm.totais.acumulado, bm.totais_boletim.acumulado)}
              </Indicador>
              <Indicador
                rotulo="Valor do contrato"
                valor={fmtBRL(bm.totais.contratado)}
                tamanho="sm"
              >
                {confere(bm.totais.contratado, bm.totais_boletim.contratado)}
              </Indicador>
              <Indicador rotulo="Extras e materiais" valor={fmtBRL(bm.totais.extra)} tamanho="sm">
                <span>
                  {contar(nExtras, 'item extra', 'itens extras')} ·{' '}
                  {contar(bm.materiais.length, 'material', 'materiais')}
                </span>
              </Indicador>
            </FaixaIndicadores>

            {bm.avisos.length ? (
              <ul className="space-y-1 text-sm text-warn" aria-label="Avisos da leitura">
                {bm.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            ) : null}

            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label="Grupos lidos do boletim"
            >
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className={CAB}>
                    <th className="px-2 py-2 font-semibold">Grupo</th>
                    <th className="px-2 py-2 font-semibold">Projeto</th>
                    <th className="px-2 py-2 text-right font-semibold">Itens</th>
                    <th className="px-2 py-2 text-right font-semibold">Valor do período</th>
                  </tr>
                </thead>
                <tbody>
                  {bm.grupos.map((g, i) => (
                    <tr key={i} className="border-b border-border">
                      <td className="px-2 py-1.5 text-text">
                        {g.extra ? (
                          <span className="text-text-muted">Extra · </span>
                        ) : (
                          <span className="tabular text-text-dim">{g.codigo} </span>
                        )}
                        {g.nome}
                      </td>
                      <td className="px-2 py-1.5 text-text-muted">{g.apropriacao ?? '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular">{g.itens.length}</td>
                      <td className="px-2 py-1.5 text-right tabular">
                        {fmtBRL(g.itens.reduce((s, it) => s + it.periodo * it.preco_unitario, 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <fieldset className="space-y-2 rounded border border-border p-3">
              <legend className="px-1 text-sm font-medium text-text">Ao importar</legend>
              <label className="flex items-start gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={orcamento}
                  onChange={(e) => setOrcamento(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <span>
                  Criar a planilha do contrato no orçamento da obra (
                  {contar(doContrato.length, 'grupo', 'grupos')}, {contar(nItens, 'item', 'itens')}
                  ). O que já existe com o mesmo número só é ligado.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={saldoInicial}
                  disabled={temFechadas}
                  onChange={(e) => setSaldoInicial(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <span>
                  Gravar o acumulado anterior do boletim ({fmtBRL(bm.totais.anterior)}) como o
                  medido antes do sistema
                  {temFechadas ? (
                    <span className="block text-xs text-text-muted">
                      O contrato já tem medição fechada: o anterior vem dela.
                    </span>
                  ) : null}
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={vigencia}
                  disabled={!bm.contrato.vigencia_inicio}
                  onChange={(e) => setVigencia(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <span>Gravar no contrato a vigência do boletim</span>
              </label>
              {bm.rateio?.linhas.length ? (
                <label className="flex items-start gap-2 text-sm text-text">
                  <input
                    type="checkbox"
                    checked={trocarRateio}
                    onChange={(e) => setTrocarRateio(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>
                    Trocar o rateio por município do contrato pelo do boletim (
                    {contar(bm.rateio.linhas.length, 'linha', 'linhas')},{' '}
                    {bm.rateio.modo === 'producao'
                      ? 'pelos km de cada município'
                      : 'percentual fixo'}
                    )
                    {semLocal ? (
                      <span className="block text-xs text-warn">
                        {contar(semLocal, 'linha fica', 'linhas ficam')} sem local (nenhum com o
                        nome da rodovia): ajuste em Cadastro › Itens da medição.
                      </span>
                    ) : null}
                  </span>
                </label>
              ) : null}
            </fieldset>
          </>
        ) : null}

        {passo === 'resultado' && resultado ? (
          <div className="space-y-2 text-sm text-text">
            <p>
              {contar(resultado.grupos, 'grupo', 'grupos')} e{' '}
              {contar(resultado.itens, 'item', 'itens')} gravados,{' '}
              {contar(resultado.presencas, 'dia de presença', 'dias de presença')} e{' '}
              {contar(resultado.materiais, 'material', 'materiais')}.
              {resultado.receitas_criadas
                ? ` ${contar(resultado.receitas_criadas, 'receita criada', 'receitas criadas')} no orçamento.`
                : ''}
            </p>
            <p className="text-text-muted">
              A medição do período está aberta: confira o boletim ao lado do arquivo e feche-a.
            </p>
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter className="shrink-0">
        {passo === 'previa' ? (
          <>
            <Button variant="secondary" onClick={() => setPasso('arquivo')}>
              Voltar
            </Button>
            <Button onClick={() => void gravar()}>Importar o boletim</Button>
          </>
        ) : passo === 'resultado' ? (
          <Button onClick={() => fechar(false)}>Fechar</Button>
        ) : (
          <Button variant="secondary" onClick={() => fechar(false)} disabled={passo === 'gravando'}>
            {passo === 'gravando' ? 'Gravando…' : 'Cancelar'}
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  )
}
