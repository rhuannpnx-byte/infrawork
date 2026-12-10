/** Os diálogos do cadastro da conserva: contrato, frente de serviço, serviço e equipamento. */
import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { Segmentado } from '@/components/ui/segmentado'
import { Select } from '@/components/ui/select'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { parseNumero } from '@/lib/format'
import { MODOS_MEDICAO, type ModoMedicao } from '@/lib/medida/calculo'
import { LAYOUTS } from '@/lib/xlsx/conserva/layouts'
import {
  DESCRICAO_MODO_MEDICAO,
  ROTULO_FRENTE_EXECUTOR,
  rotuloFrenteLayout,
  rotuloLado,
  rotuloModoMedicao
} from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { TIPO_VEICULO_LABEL, type TipoVeiculo } from '@/features/acompanhamento/hooks/viagens'
import { useObraTrechos } from '@/features/planejamento/hooks/trechos'
import { AREA_TEXTO } from '@/features/conserva/demandas/components/AtenderDialog'
import type { MetaDiaria } from '@/types/conserva-mapa'
import { chavesMeta, nomesDosLados, unidadeMeta, type ChaveMeta } from '../meta'
import {
  FRENTE_LAYOUTS,
  type FrenteExecutor,
  type FrenteLayout,
  type ObraContrato
} from '@/types/conserva'
import {
  useSalvarContrato,
  useSalvarEquipamento,
  useSalvarFrente,
  useSalvarServicoConserva,
  type EquipamentoObra,
  type FrenteComServicos,
  type ServicoConserva,
  type VeiculoFrota
} from '../hooks'

export const rotuloVeiculo = (
  v: Pick<VeiculoFrota, 'prefixo' | 'placa' | 'tipo' | 'modelo'> | null
): string =>
  v
    ? [v.prefixo, v.placa, TIPO_VEICULO_LABEL[v.tipo as TipoVeiculo] ?? v.tipo, v.modelo]
        .filter(Boolean)
        .join(' · ')
    : 'Sem veículo fixo'

// ── Contrato ───────────────────────────────────────────────────────────────────────────────────────────────

export function ContratoDialog({
  obraId,
  contrato,
  onClose
}: {
  obraId: string
  contrato: ObraContrato | null
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarContrato()
  const [f, setF] = useState({
    numero: contrato?.numero ?? '',
    nome: contrato?.nome ?? '',
    cliente: contrato?.cliente ?? '',
    vigencia_inicio: contrato?.vigencia_inicio ?? '',
    vigencia_fim: contrato?.vigencia_fim ?? '',
    ativo: contrato?.ativo ?? true
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erros: Partial<Record<keyof typeof f, string>> = {}
  if (!f.numero.trim()) erros.numero = 'Informe o número do contrato.'
  if (f.vigencia_inicio && f.vigencia_fim && f.vigencia_fim < f.vigencia_inicio)
    erros.vigencia_fim = 'O fim não pode ser antes do início.'
  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        id: contrato?.id,
        obra_id: obraId,
        numero: f.numero.trim(),
        nome: f.nome.trim() || null,
        cliente: f.cliente.trim() || null,
        vigencia_inicio: f.vigencia_inicio || null,
        vigencia_fim: f.vigencia_fim || null,
        ativo: f.ativo
      },
      {
        onSuccess: () => {
          toast.success(contrato ? 'Contrato salvo.' : 'Contrato criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o contrato. ${er.message}`)
      }
    )
  }
  const e = (k: keyof typeof f): string | undefined => (tentou ? erros[k] : undefined)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>{contrato ? `Contrato ${contrato.numero}` : 'Novo contrato'}</DialogTitle>
          <DialogDescription>
            Cada frente de serviço aponta o contrato dela; a planilha de produção sai por contrato.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo rotulo="Número" obrigatorio erro={e('numero')}>
              <Input
                value={f.numero}
                onChange={(x) => setF({ ...f, numero: x.target.value })}
                placeholder="Ex.: 010-26"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Nome" className="sm:col-span-2">
              <Input
                value={f.nome}
                onChange={(x) => setF({ ...f, nome: x.target.value })}
                placeholder="Ex.: Conserva rotineira"
              />
            </Campo>
          </div>
          <Campo rotulo="Cliente">
            <Input
              value={f.cliente}
              onChange={(x) => setF({ ...f, cliente: x.target.value })}
              placeholder="Ex.: concessionária"
            />
          </Campo>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo rotulo="Início da vigência">
              <Input
                type="date"
                value={f.vigencia_inicio}
                onChange={(x) => setF({ ...f, vigencia_inicio: x.target.value })}
              />
            </Campo>
            <Campo rotulo="Fim da vigência" erro={e('vigencia_fim')}>
              <Input
                type="date"
                value={f.vigencia_fim}
                onChange={(x) => setF({ ...f, vigencia_fim: x.target.value })}
              />
            </Campo>
            <label className="flex items-center gap-2 self-end pb-1.5 text-sm text-text">
              <input
                type="checkbox"
                checked={f.ativo}
                onChange={(x) => setF({ ...f, ativo: x.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Contrato ativo
            </label>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar contrato'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Frente ─────────────────────────────────────────────────────────────────────────────────────────────────

export function FrenteDialog({
  obraId,
  frente,
  contratos,
  servicos,
  proximaOrdem,
  onClose
}: {
  obraId: string
  frente: FrenteComServicos | null
  contratos: ObraContrato[]
  servicos: ServicoConserva[]
  proximaOrdem: number
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarFrente()
  const [nome, setNome] = useState(frente?.nome ?? '')
  const [contratoId, setContratoId] = useState(frente?.contrato_id ?? contratos[0]?.id ?? '')
  const [layout, setLayout] = useState<FrenteLayout>(frente?.layout ?? 'area_lado')
  const [executor, setExecutor] = useState<FrenteExecutor>(frente?.executor ?? 'equipe')
  const [ordem, setOrdem] = useState(String(frente?.ordem ?? proximaOrdem))
  const [ativa, setAtiva] = useState(frente?.ativa ?? true)
  const [escolhidos, setEscolhidos] = useState<{ item_orcamentario_id: string; rotulo: string }[]>(
    () =>
      frente?.servicos.map((s) => ({
        item_orcamentario_id: s.item_orcamentario_id,
        rotulo: s.rotulo ?? ''
      })) ?? []
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erroNome =
    tentou && !nome.trim() ? 'Informe o nome da frente (o nome da aba da planilha).' : undefined
  const marcado = (id: string): boolean => escolhidos.some((s) => s.item_orcamentario_id === id)
  const alternar = (id: string): void =>
    setEscolhidos((l) =>
      marcado(id)
        ? l.filter((s) => s.item_orcamentario_id !== id)
        : [...l, { item_orcamentario_id: id, rotulo: '' }]
    )

  const enviar = (e: FormEvent): void => {
    e.preventDefault()
    setTentou(true)
    setErro(null)
    if (!nome.trim()) return
    salvar.mutate(
      {
        id: frente?.id,
        obra_id: obraId,
        nome: nome.trim(),
        contrato_id: contratoId || null,
        layout,
        executor,
        ordem: Number(ordem) || 0,
        ativa,
        servicos: escolhidos.map((s) => ({
          item_orcamentario_id: s.item_orcamentario_id,
          rotulo: s.rotulo.trim() || null
        }))
      },
      {
        onSuccess: () => {
          toast.success(frente ? 'Frente salva.' : 'Frente criada.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar a frente. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>{frente ? `Frente ${frente.nome}` : 'Nova frente de serviço'}</DialogTitle>
          <DialogDescription>
            A frente agrupa os serviços lançados juntos e é uma aba da planilha de produção do
            contrato.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_12rem_6rem]">
            <Campo
              rotulo="Nome"
              obrigatorio
              erro={erroNome}
              dica="Como a aba da planilha (até 31 caracteres na exportação)."
            >
              <Input
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex.: Roçada mecanizada"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Contrato">
              <Select value={contratoId} onChange={(e) => setContratoId(e.target.value)}>
                <option value="">Sem contrato</option>
                {contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.numero}
                    {c.nome ? ` · ${c.nome}` : ''}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo rotulo="Ordem">
              <Input
                mascara="inteiro"
                value={ordem}
                onChange={(e) => setOrdem(e.target.value)}
                className="text-right tabular"
              />
            </Campo>
          </div>
          <Campo
            rotulo="Layout da aba"
            dica={`As colunas da aba na planilha de produção. Uso típico: ${LAYOUTS[layout].exemplo}.`}
          >
            <Select value={layout} onChange={(e) => setLayout(e.target.value as FrenteLayout)}>
              {FRENTE_LAYOUTS.map((l) => (
                <option key={l} value={l}>
                  {rotuloFrenteLayout(l)} ({LAYOUTS[l].exemplo})
                </option>
              ))}
            </Select>
          </Campo>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-text" id="frente-executor">
                O lançamento escolhe
              </span>
              <Segmentado
                rotulo="O lançamento escolhe"
                valor={executor}
                aoMudar={setExecutor}
                opcoes={(['equipe', 'equipamento'] as FrenteExecutor[]).map((v) => ({
                  valor: v,
                  rotulo: ROTULO_FRENTE_EXECUTOR[v]
                }))}
              />
            </div>
            <label className="flex items-center gap-2 pb-1.5 text-sm text-text">
              <input
                type="checkbox"
                checked={ativa}
                onChange={(e) => setAtiva(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Frente ativa
            </label>
          </div>
          <fieldset className="rounded border border-border">
            <legend className="px-2 text-sm font-medium text-text">Serviços da frente</legend>
            {servicos.length === 0 ? (
              <p className="px-3 pb-3 text-sm text-text-muted">
                Cadastre os serviços antes (bloco Serviços).
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {servicos.map((s) => {
                  const esc = escolhidos.find((x) => x.item_orcamentario_id === s.id)
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-text">
                        <input
                          type="checkbox"
                          checked={!!esc}
                          onChange={() => alternar(s.id)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        <span className="truncate">{s.descricao}</span>
                        <span className="shrink-0 text-text-muted">
                          {s.unidade ?? ''} · {rotuloModoMedicao(s.modo_medicao)}
                        </span>
                      </label>
                      {esc ? (
                        <Input
                          value={esc.rotulo}
                          onChange={(e) =>
                            setEscolhidos((l) =>
                              l.map((x) =>
                                x.item_orcamentario_id === s.id
                                  ? { ...x, rotulo: e.target.value }
                                  : x
                              )
                            )
                          }
                          aria-label={`Nome de ${s.descricao} na planilha`}
                          placeholder="Nome na planilha (opcional)"
                          className="h-7 w-56"
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar frente'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Serviço ────────────────────────────────────────────────────────────────────────────────────────────────

/** Atalhos do fator: a medida em metros, m² ou m³ levada à unidade do serviço. */
export const ATALHOS_FATOR: { rotulo: string; unidade: string; fator: number; titulo: string }[] = [
  { rotulo: 'ha', unidade: 'ha', fator: 0.0001, titulo: 'Área em hectares: m² × 0,0001' },
  { rotulo: 'km', unidade: 'km', fator: 0.001, titulo: 'Extensão em km: m × 0,001' },
  {
    rotulo: 't (2,4 t/m³)',
    unidade: 't',
    fator: 2.4,
    titulo: 'Massa asfáltica em toneladas: m³ × 2,4'
  },
  { rotulo: 'm²', unidade: 'm²', fator: 1, titulo: 'Área em m²' },
  { rotulo: 'm', unidade: 'm', fator: 1, titulo: 'Extensão em metros' }
]

export function ServicoDialog({
  obraId,
  servico,
  onClose
}: {
  obraId: string
  servico: ServicoConserva | null
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarServicoConserva()
  const [descricao, setDescricao] = useState(servico?.descricao ?? '')
  const [unidade, setUnidade] = useState(servico?.unidade ?? '')
  const [codigo, setCodigo] = useState(servico?.servico_codigo ?? '')
  const [quantidade, setQuantidade] = useState(
    numeroParaCampo(servico?.quantidade_referencia ?? null)
  )
  const [modo, setModo] = useState<ModoMedicao>(servico?.modo_medicao ?? 'extensao_largura')
  const [fator, setFator] = useState(numeroParaCampo(servico?.medida_fator ?? 0.0001))
  const [pede, setPede] = useState({
    pede_lado: servico?.pede_lado ?? true,
    pede_faixa: servico?.pede_faixa ?? false,
    pede_chuva: servico?.pede_chuva ?? true,
    pede_gps: servico?.pede_gps ?? true
  })
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const { data: trechos = [] } = useObraTrechos(obraId)
  const ladosLocais = trechos.filter((t) => t.tipo === 'eixo').map((t) => t.lado_rotulos ?? null)
  const [meta, setMeta] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(servico?.meta_diaria ?? {}).map(([k, v]) => [k, numeroParaCampo(v ?? null, 3)])
    )
  )
  const [textoDiario, setTextoDiario] = useState(servico?.texto_diario ?? '')
  const fatorNum = parseNumero(fator)
  const qtdNum = quantidade.trim() ? parseNumero(quantidade) : null
  const usaFator = modo !== 'quantidade' && modo !== 'contagem'
  const chaves = chavesMeta(
    modo !== 'quantidade' && pede.pede_lado,
    ladosLocais,
    servico?.meta_diaria
  )
  const nomesLados = nomesDosLados(ladosLocais)
  const unMeta = unidadeMeta(modo, unidade)
  const metaNum = (k: ChaveMeta): number | null =>
    (meta[k] ?? '').trim() ? parseNumero(meta[k]!) : null
  const erros: Record<string, string> = {}
  if (!descricao.trim()) erros.descricao = 'Informe a descrição do serviço.'
  if (!unidade.trim()) erros.unidade = 'Informe a unidade (ha, km, t, m, un…).'
  if (usaFator && (fatorNum == null || fatorNum <= 0))
    erros.fator = 'O fator é um número maior que zero.'
  if (quantidade.trim() && (qtdNum == null || qtdNum < 0))
    erros.quantidade = 'A quantidade não pode ser negativa.'
  for (const k of chaves) {
    const n = metaNum(k)
    if ((meta[k] ?? '').trim() && (n == null || n <= 0))
      erros[`meta_${k}`] = 'A meta é um número maior que zero (vazio: sem meta).'
  }
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)
  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    const metaDiaria: MetaDiaria = {}
    for (const k of chaves) {
      const n = metaNum(k)
      if (n != null && n > 0) metaDiaria[k] = n
    }
    salvar.mutate(
      {
        obra_id: obraId,
        servico: {
          ...(servico ? { id: servico.id } : {}),
          descricao: descricao.trim(),
          unidade: unidade.trim(),
          ...(codigo.trim() ? { codigo: codigo.trim() } : {}),
          ...(qtdNum != null ? { quantidade: qtdNum } : {}),
          modo_medicao: modo,
          medida_fator: usaFator ? fatorNum! : 1,
          ...(modo === 'quantidade'
            ? { pede_lado: false, pede_faixa: false, pede_chuva: false, pede_gps: false }
            : pede),
          meta_diaria: Object.keys(metaDiaria).length ? metaDiaria : null,
          texto_diario: textoDiario.trim() || null
        }
      },
      {
        onSuccess: () => {
          toast.success(servico ? 'Serviço salvo.' : 'Serviço criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o serviço. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>{servico ? servico.descricao : 'Novo serviço'}</DialogTitle>
          <DialogDescription>
            O serviço lançável da conserva, com a forma de medir. O preço de venda fica na planilha
            de venda.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_8rem]">
            <Campo rotulo="Descrição" obrigatorio erro={e('descricao')}>
              <Input
                value={descricao}
                onChange={(x) => setDescricao(x.target.value)}
                placeholder="Ex.: Roçada mecanizada"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Unidade" obrigatorio erro={e('unidade')}>
              <Input
                value={unidade}
                onChange={(x) => setUnidade(x.target.value)}
                placeholder="ha"
              />
            </Campo>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="Código" dica="Sem código, o sistema numera (CS001, CS002…).">
              <Input value={codigo} onChange={(x) => setCodigo(x.target.value)} />
            </Campo>
            <Campo rotulo="Quantidade do contrato" erro={e('quantidade')} dica="Opcional.">
              <Input
                mascara="decimal"
                casas={4}
                value={quantidade}
                onChange={(x) => setQuantidade(x.target.value)}
                className="text-right tabular"
              />
            </Campo>
          </div>
          <Campo rotulo="Forma de medir" dica={DESCRICAO_MODO_MEDICAO[modo]}>
            <Select value={modo} onChange={(x) => setModo(x.target.value as ModoMedicao)}>
              {MODOS_MEDICAO.map((m) => (
                <option key={m} value={m}>
                  {rotuloModoMedicao(m)}
                </option>
              ))}
            </Select>
          </Campo>
          {usaFator ? (
            <div className="space-y-1.5">
              <Campo
                rotulo="Fator"
                erro={e('fator')}
                dica="Multiplica a medida em metros, m² ou m³ para dar a unidade do serviço."
              >
                <Input
                  mascara="decimal"
                  casas={6}
                  value={fator}
                  onChange={(x) => setFator(x.target.value)}
                  className="w-40 text-right tabular"
                />
              </Campo>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Atalhos do fator"
              >
                {ATALHOS_FATOR.map((a) => (
                  <Button
                    key={a.rotulo}
                    type="button"
                    size="sm"
                    variant="outline"
                    title={a.titulo}
                    onClick={() => {
                      setFator(numeroParaCampo(a.fator))
                      if (
                        !unidade.trim() ||
                        ATALHOS_FATOR.some((x) => x.unidade === unidade.trim())
                      )
                        setUnidade(a.unidade)
                    }}
                  >
                    {a.rotulo}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          {modo !== 'quantidade' ? (
            <fieldset className="rounded border border-border px-3 pb-2 pt-1">
              <legend className="px-1 text-sm font-medium text-text">O lançamento pede</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {(
                  [
                    ['pede_lado', 'Lado (LD, CC, LE)'],
                    ['pede_faixa', 'Faixa da pista'],
                    ['pede_chuva', 'Chuva'],
                    ['pede_gps', 'Posição do celular']
                  ] as const
                ).map(([k, rot]) => (
                  <label key={k} className="flex items-center gap-2 text-sm text-text">
                    <input
                      type="checkbox"
                      checked={pede[k]}
                      onChange={(x) => setPede({ ...pede, [k]: x.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    {rot}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <fieldset className="rounded border border-border px-3 pb-3 pt-1">
            <legend className="px-1 text-sm font-medium text-text">Meta por dia</legend>
            <p className="mb-2 text-xs text-text-muted">
              A produção esperada por dia de trabalho, em {unMeta}. Vazio: sem meta.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {chaves.map((k) => (
                <Campo
                  key={k}
                  rotulo={
                    k === 'total'
                      ? chaves.length === 1
                        ? `Meta (${unMeta}/dia)`
                        : `Total (${unMeta}/dia)`
                      : `${rotuloLado(k, null)}${nomesLados.get(k)?.length ? ` (${nomesLados.get(k)!.join(', ')})` : ''}`
                  }
                  erro={e(`meta_${k}`)}
                >
                  <Input
                    mascara="decimal"
                    casas={3}
                    value={meta[k] ?? ''}
                    onChange={(x) => setMeta({ ...meta, [k]: x.target.value })}
                    placeholder="Sem meta"
                    className="text-right tabular"
                  />
                </Campo>
              ))}
            </div>
          </fieldset>
          <Campo
            rotulo="Texto no diário"
            dica="O parágrafo que descreve o serviço no diário de obra, entre o nome do serviço e o trecho. Vazio: só o nome e o trecho."
          >
            <textarea
              value={textoDiario}
              onChange={(x) => setTextoDiario(x.target.value)}
              rows={3}
              maxLength={4000}
              className={AREA_TEXTO}
              placeholder="Ex.: Roçada mecanizada da faixa de domínio, com trator e roçadeira, mantendo a vegetação baixa."
            />
          </Campo>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar serviço'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Equipamento ────────────────────────────────────────────────────────────────────────────────────────────

export function EquipamentoDialog({
  obraId,
  equipamento,
  veiculos,
  usados,
  equipes,
  onClose
}: {
  obraId: string
  equipamento: EquipamentoObra | null
  veiculos: VeiculoFrota[]
  /** veículos que já ocupam outra vaga da obra */
  usados: Set<string>
  equipes: { id: string; nome: string }[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarEquipamento()
  const [veiculoId, setVeiculoId] = useState(equipamento?.veiculo_id ?? '')
  const [apelido, setApelido] = useState(equipamento?.apelido ?? '')
  const [equipeId, setEquipeId] = useState(equipamento?.equipe_id ?? '')
  const [ativo, setAtivo] = useState(equipamento?.ativo ?? true)
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erros: Record<string, string> = {}
  if (!apelido.trim()) erros.apelido = 'Informe como o campo chama o equipamento (ex.: TP 01).'
  else if (apelido.trim().length > 30) erros.apelido = 'Até 30 caracteres.'
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)
  const lista = veiculos.filter((v) => v.id === equipamento?.veiculo_id || !usados.has(v.id))
  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        id: equipamento?.id,
        obra_id: obraId,
        veiculo_id: veiculoId || null,
        apelido: apelido.trim(),
        equipe_id: equipeId || null,
        ativo
      },
      {
        onSuccess: () => {
          toast.success(equipamento ? 'Equipamento salvo.' : 'Equipamento incluído na obra.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o equipamento. ${er.message}`)
      }
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {equipamento ? `Equipamento ${equipamento.apelido}` : 'Novo equipamento da obra'}
          </DialogTitle>
          <DialogDescription>
            A vaga do equipamento na equipe, pelo nome usado no campo. O trator que ocupa a vaga
            pode mudar (manutenção, troca): o lançamento fica no TP.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="Apelido no campo" obrigatorio erro={e('apelido')}>
              <Input
                value={apelido}
                onChange={(x) => setApelido(x.target.value)}
                placeholder="TP 01"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Equipe">
              <Select value={equipeId} onChange={(x) => setEquipeId(x.target.value)}>
                <option value="">Sem equipe</option>
                {equipes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.nome}
                  </option>
                ))}
              </Select>
            </Campo>
          </div>
          <Campo
            rotulo="Veículo da frota"
            dica="Opcional. Deixe sem veículo quando o trator da vaga muda."
          >
            <Select value={veiculoId} onChange={(x) => setVeiculoId(x.target.value)}>
              <option value="">Sem veículo fixo</option>
              {lista.map((v) => (
                <option key={v.id} value={v.id}>
                  {rotuloVeiculo(v)}
                </option>
              ))}
            </Select>
          </Campo>
          <label className={cn('flex items-center gap-2 text-sm text-text')}>
            <input
              type="checkbox"
              checked={ativo}
              onChange={(x) => setAtivo(x.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Ativo nesta obra (o inativo não aparece no lançamento)
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar equipamento'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
