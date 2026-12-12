/**
 * Novo item da programação ou edição de um item: frente, executor coerente com a frente (equipamento ou equipe; vazio
 * = a frente toda; no organograma, a equipe, de onde sai o tipo, e o equipamento dela, opcional), o item de demanda que ele atende (preenche local, km e lado), local, lados com os nomes do local,
 * km de/até na numeração do local e na ordem do trabalho, dias, área, interdição e observação. O serviço é um dos do
 * pacote do tipo da equipe (obrigatório no organograma) e a quantidade prevista vem calculada pelo banco (a prévia de
 * `programacao_item_prever`) ou é digitada; "Recalcular" volta à calculada. Grava por `programacao_salvar` (a semana é
 * criada no primeiro item).
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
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
import { ListaPesquisavel } from '@/components/ui/lista-pesquisavel'
import { Select } from '@/components/ui/select'
import { kmDoItem } from '@/features/conserva/demandas/resposta'
import { numeroParaCampo } from '@/lib/mascara/numero'
import { prazoBR } from '@/features/conserva/demandas/prazo'
import { ROTULO_DIA_SEMANA_CURTO, rotuloDemandaItemSituacao, rotuloLado } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import { DIAS_SEMANA, type DiaSemana, type ProgramacaoItemExecucao } from '@/types/programacao'
import type { DemandaItemVista } from '@/types/demandas'
import { usePreviaQuantidade, useSalvarProgramacao } from '../hooks'
import { quantidadeTexto } from '../execucao'
import {
  entradaDaPrevia,
  entradaDoItem,
  errosDoItem,
  faixaDoLocal,
  formComDemanda,
  formComEquipe,
  formDoItem,
  formVazio,
  ladosDoLocal,
  quantidadeDigitada,
  rotuloDemanda,
  rotuloEquipe,
  servicoNaFrente,
  servicosDaFrente,
  temOrganograma,
  type Cadastro,
  type ItemForm
} from '../itens'
import { rotuloSemana } from '../semana'

/** Caixa de marcar com cara de botão (lados e dias). */
const MARCA =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded border border-border-strong bg-bg-panel px-2 text-sm text-text has-[:checked]:border-accent-line has-[:checked]:bg-accent-glow has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent'

export function ItemProgramacaoDialog({
  obraId,
  semana,
  item,
  frenteInicial,
  cad,
  demandas,
  interdicoes,
  onClose
}: {
  obraId: string
  semana: { id: string | null; inicio: string }
  /** null = novo */
  item: ProgramacaoItemExecucao | null
  frenteInicial?: string | null
  cad: Cadastro
  /** itens de demanda pendentes da obra */
  demandas: readonly DemandaItemVista[]
  interdicoes: readonly string[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarProgramacao()
  const original = useMemo(() => (item ? formDoItem(item) : undefined), [item])
  const [f, setF] = useState<ItemForm>(
    () =>
      original ?? formVazio({ frente_id: frenteInicial ?? '', interdicao: interdicoes[0] ?? '' })
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  // o campo da quantidade fica vazio enquanto se apaga para digitar outra (ao sair, volta a calculada)
  const [apagandoQtd, setApagandoQtd] = useState(false)
  const ocupado = salvar.isPending

  const frente = cad.frentes.find((x) => x.id === f.frente_id) ?? null
  const local = cad.locais.find((x) => x.id === f.trecho_id) ?? null
  const ladosLocal = ladosDoLocal(local)
  const erros = tentou ? errosDoItem(f, cad) : {}
  const mudar = (p: Partial<ItemForm>): void => setF((x) => ({ ...x, ...p }))

  // as opções aceitam o que o item já tem, mesmo inativo
  const frentes = cad.frentes.filter((x) => x.ativa || x.id === original?.frente_id)
  const org = temOrganograma(cad)
  const equipeOrg = org ? (cad.equipes.find((x) => x.id === f.equipe_id) ?? null) : null
  const equipesOrg = cad.equipes
    .filter((x) => x.ativo !== false || x.id === original?.equipe_id)
    .map((x) => ({ id: x.id, nome: rotuloEquipe(x, cad) }))
  const equipamentosDaEquipe = cad.equipamentos.filter(
    (x) => x.equipe_id === f.equipe_id && (x.ativo || x.id === original?.executor_id)
  )
  const executores =
    frente?.executor === 'equipamento'
      ? cad.equipamentos
          .filter((x) => x.ativo || x.id === original?.executor_id)
          .map((x) => ({
            id: x.id,
            nome: `${x.apelido}${x.equipe_id ? ` (${cad.equipes.find((q) => q.id === x.equipe_id)?.nome ?? 'equipe'})` : ''}`
          }))
      : cad.equipes
          .filter((x) => x.ativo !== false || x.id === original?.executor_id)
          .map((x) => ({ id: x.id, nome: x.nome }))
  // serviço e quantidade prevista
  const servicos = servicosDaFrente(f.frente_id, cad)
  const servico = servicos.find((x) => x.id === f.servico_id) ?? null
  const previaEntrada = useMemo(
    () => entradaDaPrevia(f, cad),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só o que entra na prévia
    [f.servico_id, f.trecho_id, f.km_ini, f.km_fim, f.lados, cad]
  )
  const previa = usePreviaQuantidade(obraId, previaEntrada)
  const calculada = previaEntrada ? (previa.data?.quantidade ?? null) : null
  const digitada = quantidadeDigitada(f)
  const unidade = servico?.unidade ?? null
  const dicaQtd = !f.servico_id
    ? 'Escolha o serviço: a quantidade é na unidade dele.'
    : digitada
      ? `Digitada.${calculada != null ? ` O sistema calcula ${quantidadeTexto(calculada, unidade)}.` : ''}`
      : calculada != null
        ? /^(m|km)$/i.test(unidade ?? '')
          ? 'Calculada: a extensão do trecho × os lados.'
          : 'Calculada pelas quantidades do local (Locais e serviços).'
        : previaEntrada && previa.isLoading
          ? 'Calculando…'
          : 'Sem cálculo para este serviço e trecho: digite, ou o avanço fica pelos lançamentos.'

  const opcoesDemanda = useMemo(() => {
    const ops = demandas.map((d) => {
      const k = kmDoItem(d, cad.locais)
      const onde = [d.trecho_nome, k.texto ? `km ${k.texto}` : null, d.lado_rotulo ?? d.lado_texto]
        .filter(Boolean)
        .join(' ')
      return {
        id: d.id,
        rotulo: [
          rotuloDemanda(d),
          onde || null,
          d.prazo_efetivo ? `prazo ${prazoBR(d.prazo_efetivo)}` : null
        ]
          .filter(Boolean)
          .join(' · ')
      }
    })
    if (item?.demanda_item_id && !ops.some((o) => o.id === item.demanda_item_id))
      ops.unshift({
        id: item.demanda_item_id,
        rotulo: `${item.demanda_tipo ?? 'Demanda'} ${item.demanda_numero ?? ''} (${rotuloDemandaItemSituacao(item.demanda_situacao ?? '').toLowerCase()})`
      })
    return ops
  }, [demandas, cad.locais, item])

  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(errosDoItem(f, cad)).length) return
    try {
      await salvar.mutateAsync({
        obra_id: obraId,
        dados: {
          ...(semana.id ? { id: semana.id } : { inicio: semana.inicio }),
          itens: [entradaDoItem(f, cad, original)]
        }
      })
      toast.success(item ? 'Item salvo.' : 'Item acrescentado à semana.')
      onClose()
    } catch (x) {
      setErro(`Não foi possível salvar o item. ${(x as Error).message}`)
    }
  }

  const cabGrupo = 'text-sm font-medium text-text'
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      disableDismiss={ocupado}
      manterAoClicarFora
    >
      <form onSubmit={(ev) => void enviar(ev)} noValidate className="flex max-h-[90vh] flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>{item ? 'Item da programação' : 'Novo item da programação'}</DialogTitle>
          <DialogDescription>
            Semana de {rotuloSemana(semana.inicio)}. O km vai na numeração do local e na ordem do
            trabalho: do km 393,6 ao 385 é o sentido decrescente.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          {org ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo
                rotulo="Equipe"
                obrigatorio
                erro={erros.equipe_id}
                dica={
                  equipeOrg?.frente_id
                    ? `Tipo: ${frente?.nome ?? '—'}.`
                    : 'O tipo do serviço sai da equipe.'
                }
              >
                <Select
                  value={f.equipe_id}
                  data-foco-inicial=""
                  onChange={(e) => setF((x) => formComEquipe(x, e.target.value, cad))}
                >
                  <option value="">Escolha a equipe</option>
                  {equipesOrg.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome}
                    </option>
                  ))}
                </Select>
              </Campo>
              {equipeOrg && !equipeOrg.frente_id ? (
                <Campo rotulo="Tipo de serviço" obrigatorio erro={erros.frente_id}>
                  <Select
                    value={f.frente_id}
                    onChange={(e) => {
                      const nova = cad.frentes.find((x) => x.id === e.target.value)
                      mudar({
                        frente_id: e.target.value,
                        executor_id: nova?.executor === 'equipe' ? f.equipe_id : '',
                        servico_id: servicoNaFrente(f.servico_id, e.target.value, cad)
                      })
                    }}
                  >
                    <option value="">Escolha o tipo</option>
                    {frentes.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.nome}
                        {x.ativa ? '' : ' (inativo)'}
                      </option>
                    ))}
                  </Select>
                </Campo>
              ) : frente?.executor === 'equipamento' ? (
                <Campo
                  rotulo="Equipamento"
                  erro={erros.executor_id}
                  dica={
                    equipamentosDaEquipe.length
                      ? 'Vazio: a equipe toda.'
                      : 'A equipe não tem equipamento: vai a equipe toda.'
                  }
                >
                  <Select
                    value={f.executor_id}
                    disabled={equipamentosDaEquipe.length === 0}
                    title={
                      equipamentosDaEquipe.length === 0 ? 'A equipe não tem equipamento' : undefined
                    }
                    onChange={(e) => mudar({ executor_id: e.target.value })}
                  >
                    <option value="">A equipe toda</option>
                    {equipamentosDaEquipe.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.apelido}
                        {x.ativo ? '' : ' (inativo)'}
                      </option>
                    ))}
                  </Select>
                </Campo>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo rotulo="Frente de serviço" obrigatorio erro={erros.frente_id}>
                <Select
                  value={f.frente_id}
                  data-foco-inicial=""
                  onChange={(e) => {
                    const nova = cad.frentes.find((x) => x.id === e.target.value)
                    mudar({
                      frente_id: e.target.value,
                      executor_id: nova?.executor === frente?.executor ? f.executor_id : '',
                      servico_id: servicoNaFrente(f.servico_id, e.target.value, cad)
                    })
                  }}
                >
                  <option value="">Escolha a frente</option>
                  {frentes.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome}
                      {x.ativa ? '' : ' (inativa)'}
                    </option>
                  ))}
                </Select>
              </Campo>
              <Campo
                rotulo={
                  frente?.executor === 'equipamento'
                    ? 'Equipamento'
                    : frente
                      ? 'Equipe'
                      : 'Executor'
                }
                erro={erros.executor_id}
                dica={
                  frente?.executor === 'equipamento'
                    ? 'A equipe vem do equipamento.'
                    : frente
                      ? undefined
                      : 'Escolha a frente antes.'
                }
              >
                <Select
                  value={f.executor_id}
                  disabled={!frente}
                  title={frente ? undefined : 'Escolha a frente antes'}
                  onChange={(e) => mudar({ executor_id: e.target.value })}
                >
                  <option value="">A frente toda</option>
                  {executores.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome}
                    </option>
                  ))}
                </Select>
              </Campo>
            </div>
          )}

          <Campo
            rotulo="Serviço"
            obrigatorio={org}
            erro={erros.servico_id}
            dica={
              !frente
                ? org
                  ? 'Escolha a equipe: os serviços são os do tipo dela.'
                  : 'Escolha a frente: os serviços são os dela.'
                : servicos.length === 0
                  ? 'A obra não tem serviço lançável: cadastre em Planejamento › Locais e serviços.'
                  : 'O que a equipe lança no trecho. O avanço é medido pela quantidade dele.'
            }
          >
            <Select
              value={f.servico_id}
              disabled={!frente || servicos.length === 0}
              title={
                !frente
                  ? org
                    ? 'Escolha a equipe antes'
                    : 'Escolha a frente antes'
                  : servicos.length === 0
                    ? 'A obra não tem serviço lançável'
                    : undefined
              }
              onChange={(e) => mudar({ servico_id: e.target.value })}
            >
              <option value="">{org ? 'Escolha o serviço' : 'Sem serviço'}</option>
              {servicos.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.rotulo}
                </option>
              ))}
              {f.servico_id && !servico ? (
                <option value={f.servico_id}>
                  {item?.servico_nome ?? 'Serviço'} (fora do tipo)
                </option>
              ) : null}
            </Select>
          </Campo>

          <Campo
            rotulo="Demanda que o item atende"
            dica={
              opcoesDemanda.length
                ? 'Escolher a demanda preenche o local, o km e o lado.'
                : 'Nenhum item de demanda pendente na obra.'
            }
          >
            <Select
              value={f.demanda_item_id}
              disabled={opcoesDemanda.length === 0}
              title={
                opcoesDemanda.length === 0 ? 'Nenhum item de demanda pendente na obra' : undefined
              }
              onChange={(e) => {
                const d = demandas.find((x) => x.id === e.target.value)
                setF((x) =>
                  d ? formComDemanda(x, d, cad) : { ...x, demanda_item_id: e.target.value }
                )
              }}
            >
              <option value="">Sem demanda</option>
              {opcoesDemanda.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rotulo}
                </option>
              ))}
            </Select>
          </Campo>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
            <Campo
              rotulo="Local"
              obrigatorio
              erro={erros.trecho_id}
              className="col-span-2 sm:col-span-1"
            >
              <Select
                value={f.trecho_id}
                onChange={(e) => {
                  const novo = cad.locais.find((x) => x.id === e.target.value)
                  const lados = ladosDoLocal(novo)
                  mudar({
                    trecho_id: e.target.value,
                    lados: f.lados.filter((l) => lados.includes(l)),
                    ...(novo?.tipo === 'area' ? { km_ini: '', km_fim: '' } : {})
                  })
                }}
              >
                <option value="">Escolha o local</option>
                {cad.locais.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo
              rotulo="Km inicial"
              obrigatorio={local?.tipo !== 'area'}
              erro={erros.km_ini}
              dica={
                local?.tipo === 'eixo' ? faixaDoLocal(local) : local ? 'Área: sem km.' : undefined
              }
            >
              <Input
                mascara="decimal"
                casas={3}
                value={f.km_ini}
                disabled={local?.tipo === 'area'}
                title={local?.tipo === 'area' ? 'O local é uma área: sem km' : undefined}
                onChange={(e) => mudar({ km_ini: e.target.value })}
                className="text-right tabular"
              />
            </Campo>
            <Campo rotulo="Km final" erro={erros.km_fim} dica="Vazio: um ponto.">
              <Input
                mascara="decimal"
                casas={3}
                value={f.km_fim}
                disabled={local?.tipo === 'area'}
                title={local?.tipo === 'area' ? 'O local é uma área: sem km' : undefined}
                onChange={(e) => mudar({ km_fim: e.target.value })}
                className="text-right tabular"
              />
            </Campo>
          </div>

          <fieldset
            className="space-y-1"
            aria-describedby={erros.lados ? 'prog-lados-erro' : undefined}
          >
            <legend className={cabGrupo}>
              Lados
              {ladosLocal.length ? (
                <span className="text-danger" aria-hidden>
                  {' '}
                  *
                </span>
              ) : null}
            </legend>
            {ladosLocal.length ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {ladosLocal.map((l) => (
                  <label key={l} className={MARCA}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={f.lados.includes(l)}
                      onChange={(e) =>
                        mudar({
                          lados: e.target.checked ? [...f.lados, l] : f.lados.filter((x) => x !== l)
                        })
                      }
                    />
                    {rotuloLado(l, local?.lado_rotulos)}
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-muted">
                {local
                  ? 'O local não tem lados cadastrados.'
                  : 'Escolha o local para ver os lados.'}
              </p>
            )}
            {erros.lados ? (
              <span id="prog-lados-erro" role="alert" className="text-xs font-medium text-danger">
                {erros.lados}
              </span>
            ) : null}
          </fieldset>

          <div className="flex flex-wrap items-start gap-2">
            <Campo
              rotulo={`Quantidade prevista${unidade ? ` (${unidade})` : ''}`}
              erro={erros.qtd_prevista}
              dica={dicaQtd}
              className="min-w-[14rem] flex-1 sm:max-w-[22rem]"
            >
              <Input
                mascara="decimal"
                casas={3}
                value={digitada ? f.qtd_prevista : apagandoQtd ? '' : numeroParaCampo(calculada, 3)}
                disabled={!f.servico_id}
                title={f.servico_id ? undefined : 'Escolha o serviço antes'}
                onChange={(e) => {
                  const t = e.target.value
                  setApagandoQtd(t.trim() === '')
                  mudar({ qtd_prevista: t, qtd_manual: t.trim() !== '' })
                }}
                onBlur={() => setApagandoQtd(false)}
                className="text-right tabular"
              />
            </Campo>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-6"
              disabled={!digitada}
              title={digitada ? undefined : 'A quantidade já é a calculada pelo sistema'}
              onClick={() => mudar({ qtd_prevista: '', qtd_manual: false })}
            >
              Recalcular
            </Button>
          </div>

          <fieldset className="space-y-1">
            <legend className={cabGrupo}>Dias</legend>
            <div className="flex flex-wrap gap-2 pt-1">
              {DIAS_SEMANA.map((d) => (
                <label key={d} className={MARCA}>
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--accent)]"
                    checked={f.dias.includes(d)}
                    onChange={(e) =>
                      mudar({
                        dias: (e.target.checked
                          ? [...f.dias, d]
                          : f.dias.filter((x) => x !== d)
                        ).sort((a, b) => a - b) as DiaSemana[]
                      })
                    }
                  />
                  {ROTULO_DIA_SEMANA_CURTO[d]}
                </label>
              ))}
            </div>
            <p className="text-xs text-text-muted">Nenhum marcado: a semana toda.</p>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Área"
              erro={erros.area}
              dica="Como o centro de operação classifica o serviço."
            >
              <Input
                value={f.area}
                maxLength={60}
                onChange={(e) => mudar({ area: e.target.value })}
              />
            </Campo>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-sm font-medium text-text" aria-hidden>
                Interdição
              </span>
              <ListaPesquisavel
                rotulo="Interdição"
                opcoes={[
                  { valor: '', rotulo: 'Não informar' },
                  ...interdicoes.map((v) => ({ valor: v, rotulo: v }))
                ]}
                valor={f.interdicao}
                aoEscolher={(o) => mudar({ interdicao: o.valor })}
                livre={(t) =>
                  t.trim()
                    ? {
                        valor: t.trim().slice(0, 60),
                        rotulo: t.trim().slice(0, 60),
                        dica: 'digitada'
                      }
                    : null
                }
                placeholder="Escolha ou digite"
                invalido={!!erros.interdicao}
              />
              <span
                className={cn(
                  'text-xs',
                  erros.interdicao ? 'font-medium text-danger' : 'text-text-muted'
                )}
              >
                {erros.interdicao ?? 'Escolha da lista ou digite outra.'}
              </span>
            </div>
          </div>
          <Campo
            rotulo="Observação"
            erro={erros.obs}
            dica='Como vai ao centro de operação (ex.: "SAU 04", "TREVO").'
          >
            <Input value={f.obs} maxLength={300} onChange={(e) => mudar({ obs: e.target.value })} />
          </Campo>
        </DialogBody>
        <DialogFooter className="shrink-0">
          <Button type="button" variant="secondary" onClick={onClose} disabled={ocupado}>
            Cancelar
          </Button>
          <Button type="submit" disabled={ocupado}>
            {ocupado ? 'Salvando…' : item ? 'Salvar o item' : 'Acrescentar o item'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
