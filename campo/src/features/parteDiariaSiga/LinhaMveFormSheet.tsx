import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { PickerSheet } from '@/features/common/PickerSheet'
import {
  LabeledInput,
  NumericField,
  PickerField,
  ReadOnlyRow,
  TimeField,
} from '@/features/common/fields'
import { focarPrimeiroInvalido, useFolha } from '@/features/common/useFolha'
import { Aviso } from '@/features/carreteiroSiga/Aviso'
import { formatNumero } from '@/lib/datas'
import { parseNum } from '@/lib/numero'
import { contar } from '@/lib/texto'
import { MAX_OBSERVACAO } from './lancamentoDto'
import { dataBR, servicoExigeDiferencaZero, type CampoLinha } from './parteDiariaRegras'
import {
  contextoMve,
  errosDaLinha,
  formularioMedicao,
  iniciosDasLinhas,
  origemHorimetro,
  papelDaLinha,
  paraServicoParte,
  rotuloObra,
  type LinhaMveDraft,
  type ParteDiariaSigaState,
} from './parteDiariaSigaStore'
import type { EquipeParte, ObraParte, ServicoParteDto } from './tipos'
import {
  useEquipesParteDiaria,
  useObrasParteDiaria,
  useServicosParteDiaria,
} from './useParteDiariaSiga'

/**
 * Formulário de uma linha do dia (a principal ou uma fração), na ordem da grade do SIGA: obra, serviço, equipe,
 * início (só leitura, encadeado), término, diferença, chapa, horas e observação.
 *
 * Como no SIGA:
 *  - só grava sem erro (a mesma validação do servidor, em `parteDiariaRegras`);
 *  - o início não é digitado: a primeira linha parte do horímetro do SIGA e cada fração, do término da anterior;
 *  - serviço e equipe são os da obra escolhida (trocar a obra limpa os dois);
 *  - a equipe é obrigatória na linha principal e opcional na fração.
 */
interface Props {
  /** o lançamento aberto */
  state: ParteDiariaSigaState
  /** linha que já está no lançamento (edição) ou uma nova, ainda fora dele */
  initial: LinhaMveDraft
  /** recusa do servidor apontando esta linha: mostra a mensagem e marca o campo */
  destaque?: { campo: string | null; mensagem: string } | null
  onSave: (l: LinhaMveDraft) => void
  onDismiss: () => void
}

interface Encarregado {
  id: number
  nome: string
  equipes: number
}

// O que falta em cada campo (as regras do SIGA dão uma frase só para a linha inteira).
const FALTA: Partial<Record<CampoLinha, string>> = {
  obra: 'Escolha a obra.',
  servico: 'Escolha o serviço.',
  equipe: 'Escolha a equipe.',
  medicaoTermino: 'Informe o término.',
  hInicio: 'Informe a hora de início.',
  hFim: 'Informe a hora de fim.',
}

const semLista = 'Conecte-se à internet e abra a Parte Diária de novo.'

export function LinhaMveFormSheet({ state, initial, destaque, onSave, onDismiss }: Props) {
  const ctx = contextoMve(state)
  const posicao = state.linhas.findIndex((l) => l.id === initial.id)
  const editando = posicao >= 0
  const indice = editando ? posicao : state.linhas.length
  const formulario = formularioMedicao(state)
  const inteiro = formulario !== 'P'
  const casas = inteiro ? 0 : 2

  const [linha, setLinha] = useState<LinhaMveDraft>(initial)
  const [termino, setTermino] = useState(
    initial.medicaoTermino != null ? String(initial.medicaoTermino) : '',
  )
  const [picker, setPicker] = useState<'obra' | 'servico' | 'encarregado' | 'equipe' | null>(null)
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)
  const tituloId = useId()

  // Sem o contexto (sem rede), as obras vêm da lista guardada.
  const obrasGuardadas = useObrasParteDiaria(state.obraId, !ctx, state.mveId)
  const obras: ObraParte[] = ctx?.obras ?? obrasGuardadas.items
  const servicos = useServicosParteDiaria(state.obraId, state.mveId, linha.obraId)
  const equipes = useEquipesParteDiaria(state.obraId, linha.obraId)

  // Encarregado: filtro da lista de equipes (cada equipe do projeto tem o seu). Linha que não guardou o encarregado
  // (herdada do SIGA) mostra o da equipe.
  const equipeAtual = equipes.items.find((e) => e.id === linha.equipeId) ?? null
  const encarregadoId = linha.encarregadoId ?? equipeAtual?.encarregadoId ?? null
  const encarregados: Encarregado[] = []
  for (const e of equipes.items) {
    if (e.encarregadoId == null) continue
    const ja = encarregados.find((x) => x.id === e.encarregadoId)
    if (ja) ja.equipes += 1
    else {
      encarregados.push({
        id: e.encarregadoId,
        nome: e.encarregadoNome ?? `Encarregado ${e.encarregadoId}`,
        equipes: 1,
      })
    }
  }
  const encarregadoNome =
    linha.encarregadoNome ?? encarregados.find((x) => x.id === encarregadoId)?.nome ?? null
  const equipesFiltradas =
    encarregadoId != null
      ? equipes.items.filter((e) => e.encarregadoId === encarregadoId)
      : equipes.items
  const equipeNome =
    linha.equipeNome ??
    equipeAtual?.nome ??
    (linha.equipeId != null ? `Equipe ${linha.equipeId}` : null)

  const atual: LinhaMveDraft = {
    ...linha,
    equipeNome: linha.equipeId != null ? (linha.equipeNome ?? equipeAtual?.nome ?? null) : null,
    medicaoTermino: parseNum(termino),
  }
  // o lançamento como ficaria com esta linha: a validação e o início encadeado saem dele
  const comEsta: ParteDiariaSigaState = {
    ...state,
    linhas: editando
      ? state.linhas.map((l, i) => (i === indice ? atual : l))
      : [...state.linhas, atual],
  }
  const papel = papelDaLinha(comEsta, indice)
  const erros = errosDaLinha(comEsta, indice)
  const inicio = iniciosDasLinhas(comEsta)[indice] ?? null
  const diferenca =
    atual.medicaoTermino != null && inicio != null ? atual.medicaoTermino - inicio : null
  const exigeZero = servicoExigeDiferencaZero(paraServicoParte(linha.servico))

  // linha que já está no lançamento com erro (ou recusada pelo servidor) abre mostrando o que falta; a nova, só
  // depois de tentar gravar
  const [tentou, setTentou] = useState(
    () => !!destaque || (editando && errosDaLinha(state, indice).length > 0),
  )
  // o destaque da recusa some quando o operador muda o valor do campo
  const mudou = (campo: CampoLinha): boolean => {
    switch (campo) {
      case 'obra':
        return atual.obraId !== initial.obraId
      case 'servico':
        return atual.servico?.id !== initial.servico?.id
      case 'equipe':
        return atual.equipeId !== initial.equipeId
      case 'hInicio':
        return atual.hInicio !== initial.hInicio
      case 'hFim':
        return atual.hFim !== initial.hFim
      default:
        return atual.medicaoTermino !== initial.medicaoTermino
    }
  }
  // o início não é digitado: a recusa sobre ele aparece no término, que é o que o operador confere
  const campoRecusado: string | null =
    destaque?.campo === 'medicaoInicio' ? 'medicaoTermino' : (destaque?.campo ?? null)
  const erroDe = (campo: CampoLinha): string | null => {
    if (!tentou) return null
    const daRegra = erros.find((e) => e.campo === campo)
    if (daRegra) {
      // término em branco: as regras do SIGA falam dele de mais de um jeito; aqui é só o que falta
      const emBranco = campo === 'medicaoTermino' && atual.medicaoTermino == null
      return daRegra.code === 'CAMPOS_OBRIGATORIOS' || emBranco
        ? (FALTA[campo] ?? daRegra.mensagem)
        : daRegra.mensagem
    }
    return destaque && campoRecusado === campo && !mudou(campo) ? destaque.mensagem : null
  }

  // Aberta por uma recusa do servidor: rola até o campo apontado (sem focar: no celular abriria o teclado).
  useEffect(() => {
    if (!campoRecusado) return
    folhaRef.current
      ?.querySelector('[aria-invalid="true"], [data-invalido="true"]')
      ?.scrollIntoView({ block: 'center' })
  }, [campoRecusado, folhaRef])

  function gravar() {
    flushSync(() => setTentou(true))
    if (erros.length > 0) return focarPrimeiroInvalido(folhaRef.current)
    onSave(atual)
  }

  function escolherObra(o: ObraParte) {
    setPicker(null)
    if (o.id === linha.obraId) return
    setLinha((l) => ({
      ...l,
      obraId: o.id,
      obraNome: rotuloObra(o),
      projetoCmve: o.projetoCmve,
      // serviço e equipe são da obra
      servico: null,
      encarregadoId: null,
      encarregadoNome: null,
      equipeId: null,
      equipeNome: null,
    }))
  }

  function escolherEncarregado(enc: Encarregado) {
    const dele = equipes.items.filter((e) => e.encarregadoId === enc.id)
    setLinha((l) => {
      const mantem = dele.some((e) => e.id === l.equipeId)
      // o encarregado tem uma equipe só: já fica escolhida
      const unica = dele.length === 1 ? dele[0] : null
      return {
        ...l,
        encarregadoId: enc.id,
        encarregadoNome: enc.nome,
        equipeId: mantem ? l.equipeId : (unica?.id ?? null),
        equipeNome: mantem ? l.equipeNome : (unica?.nome ?? null),
      }
    })
    setPicker(null)
  }

  const semObra = linha.obraId == null
  const dicaInicio =
    formulario === 'P'
      ? 'Contrato por produção: não tem início'
      : indice > 0
        ? 'Término da linha anterior'
        : inicio == null
          ? 'Sem rede: o SIGA define no envio'
          : {
              siga: 'Sugerido pelo SIGA',
              cache: 'Último do SIGA guardado no aparelho',
              resumo: 'Último conhecido, guardado no aparelho',
              pendente: 'Término do seu último lançamento, que ainda não foi enviado',
            }[origemHorimetro(state) ?? 'siga']

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      {/* formulário: o Enter (ou o "Ir" do teclado do celular) num campo grava */}
      <form
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          gravar()
        }}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <p className="rotulo">
              {editando ? 'Editar linha' : 'Nova linha'} · {dataBR(state.dt)}
            </p>
            <h2 id={tituloId} className="mt-1 truncate text-lg font-semibold text-on-surface">
              {papel === 'PRINCIPAL' ? 'Linha principal' : `Fração ${indice + 1}`}
              {state.mvePrefixo ? ` · ${state.mvePrefixo}` : ''}
            </h2>
            <p className="mt-0.5 truncate text-xs text-on-surface-dim">
              {inteiro ? 'Horímetro ou odômetro (número inteiro)' : 'Produção (aceita decimal)'}
              {ctx?.contratoMes?.unidade ? ` · ${ctx.contratoMes.unidade}` : ''}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {destaque && (
            <Aviso tom="bad" titulo="Recusada pelo servidor">
              <p>{destaque.mensagem}</p>
            </Aviso>
          )}

          <Secao titulo="Onde">
            <PickerField
              label="Obra *"
              value={linha.obraNome || 'Selecionar…'}
              onClick={() => setPicker('obra')}
              empty={semObra}
              erro={erroDe('obra')}
            />
            <PickerField
              label="Serviço *"
              value={linha.servico?.nome ?? 'Selecionar…'}
              onClick={() => setPicker('servico')}
              empty={linha.servico == null}
              erro={erroDe('servico')}
              hint={
                semObra
                  ? 'Escolha a obra primeiro.'
                  : linha.servico
                    ? [
                        linha.servico.isento ? 'Isento (parada: não paga)' : null,
                        exigeZero ? 'A diferença deve ser zero' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    : undefined
              }
            />
            <PickerField
              label="Encarregado"
              value={encarregadoNome ?? 'Todos'}
              onClick={() => setPicker('encarregado')}
              opcional={encarregadoId == null}
              hint={
                semObra
                  ? 'Escolha a obra primeiro.'
                  : encarregadoId != null
                    ? `${contar(equipesFiltradas.length, 'equipe', 'equipes')} deste encarregado`
                    : 'Filtra a lista de equipes'
              }
            />
            <PickerField
              label={papel === 'PRINCIPAL' ? 'Equipe *' : 'Equipe'}
              value={equipeNome ?? (papel === 'PRINCIPAL' ? 'Selecionar…' : 'Opcional na fração')}
              onClick={() => setPicker('equipe')}
              empty={papel === 'PRINCIPAL' && linha.equipeId == null}
              opcional={papel !== 'PRINCIPAL' && linha.equipeId == null}
              erro={erroDe('equipe')}
              hint={semObra ? 'Escolha a obra primeiro.' : undefined}
            />
          </Secao>

          <Secao titulo="Medição">
            <div className="grid grid-cols-2 gap-3">
              <CampoLeitura
                label="Início"
                value={
                  formulario === 'P' ? '—' : inicio != null ? formatNumero(inicio, 0) : 'No envio'
                }
              />
              <NumericField
                label="Término *"
                value={termino}
                // horímetro e odômetro são inteiros: a parte decimal não entra
                onChange={(s) => setTermino(inteiro ? (s.split('.')[0] ?? '') : s)}
                erro={erroDe('medicaoTermino')}
              />
            </div>
            <p className="text-xs text-on-surface-dim">Início: {dicaInicio}.</p>
            <ReadOnlyRow
              label="Diferença"
              value={diferenca == null ? '—' : formatNumero(diferenca, casas)}
            />
            <LabeledInput
              label="Chapa do operador ou motorista"
              value={linha.chapa ?? ''}
              onChange={(v) => {
                const digitos = v.replace(/\D/g, '').slice(0, 10)
                setLinha((l) => ({ ...l, chapa: digitos || null }))
              }}
              placeholder="Opcional"
              inputMode="numeric"
              maxLength={10}
              autoComplete="off"
            />
          </Secao>

          <Secao titulo="Horário">
            <div className="grid grid-cols-2 gap-3">
              <TimeField
                label="Hora de início *"
                value={linha.hInicio ?? ''}
                onChange={(v) => setLinha((l) => ({ ...l, hInicio: v || null }))}
                erro={erroDe('hInicio')}
              />
              <TimeField
                label="Hora de fim *"
                value={linha.hFim ?? ''}
                onChange={(v) => setLinha((l) => ({ ...l, hFim: v || null }))}
                erro={erroDe('hFim')}
              />
            </div>
          </Secao>

          <Secao titulo="Outros">
            {/* Caminhão da frota própria ("M+C"): as viagens são lançadas no Carreteiro e o servidor as pendura
                nesta linha, com o número da ficha. Aqui não se digita nada disso. */}
            {state.mveTipo === 'M+C' && (
              <Aviso tom="info" titulo="Caminhão com viagens">
                <p>
                  Lance a ficha no módulo <strong>Carreteiro</strong>. O número da ficha e as
                  viagens entram nesta linha automaticamente.
                </p>
              </Aviso>
            )}
            <LabeledInput
              label="Observação"
              value={linha.observacao ?? ''}
              onChange={(v) => setLinha((l) => ({ ...l, observacao: v || null }))}
              placeholder="Opcional"
              maxLength={MAX_OBSERVACAO}
            />
          </Secao>
        </div>

        <div className="border-t border-border p-4 pb-safe-plus-4">
          <Button type="submit" variant="primary" size="lg" className="w-full">
            {editando ? 'Atualizar linha' : 'Adicionar linha'}
          </Button>
        </div>
      </form>

      {picker === 'obra' && (
        <PickerSheet<ObraParte>
          open
          title="Obra do SIGA"
          items={obras}
          label={(o) => o.codigo}
          sublabel={(o) =>
            [o.nome, o.projetoCmve ? 'CMVE' : null].filter(Boolean).join(' · ') || null
          }
          onPick={escolherObra}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar obra"
          emptyMessage={
            obrasGuardadas.loading
              ? 'Buscando as obras do SIGA…'
              : obrasGuardadas.recusa
                ? obrasGuardadas.recusa
                : !ctx && obrasGuardadas.source == null
                  ? `Sem rede e sem a lista de obras no aparelho. ${semLista}`
                  : 'Nenhuma obra do SIGA liberada para você neste projeto.'
          }
          header={
            !ctx && !obrasGuardadas.loading && obrasGuardadas.source === 'cache' ? (
              <p className="px-4 pb-2 text-xs text-warn">Sem rede: lista guardada no aparelho.</p>
            ) : null
          }
        />
      )}
      {picker === 'servico' && (
        <PickerSheet<ServicoParteDto>
          open
          title="Serviço executado"
          items={semObra ? [] : servicos.items.filter((s) => !s.inativo)}
          label={(s) => s.nome}
          sublabel={(s) =>
            [s.grupoNome, s.isento ? 'isento' : null].filter(Boolean).join(' · ') || null
          }
          onPick={(s) => {
            setLinha((l) => ({ ...l, servico: s }))
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar serviço"
          emptyMessage={
            semObra
              ? 'Escolha a obra primeiro.'
              : servicos.loading
                ? 'Buscando os serviços…'
                : servicos.recusa
                  ? servicos.recusa
                  : servicos.source == null
                    ? `Sem rede e sem os serviços desta obra no aparelho. ${semLista}`
                    : 'Nenhum serviço para este equipamento nesta obra.'
          }
          header={<SituacaoDaLista lista={servicos} />}
        />
      )}
      {picker === 'encarregado' && (
        <PickerSheet<Encarregado>
          open
          title="Encarregado"
          items={semObra ? [] : encarregados}
          label={(x) => x.nome}
          sublabel={(x) => `${contar(x.equipes, 'equipe', 'equipes')} no projeto`}
          onPick={escolherEncarregado}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar encarregado"
          emptyMessage={
            semObra
              ? 'Escolha a obra primeiro.'
              : equipes.loading
                ? 'Buscando as equipes…'
                : 'Nenhum encarregado nas equipes desta obra.'
          }
          header={
            encarregadoId != null ? (
              <div className="px-4 pb-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setLinha((l) => ({ ...l, encarregadoId: null, encarregadoNome: null }))
                    setPicker(null)
                  }}
                >
                  Mostrar as equipes de todos
                </Button>
              </div>
            ) : null
          }
        />
      )}
      {picker === 'equipe' && (
        <PickerSheet<EquipeParte>
          open
          title={encarregadoNome ? `Equipes de ${encarregadoNome}` : 'Equipe'}
          items={semObra ? [] : equipesFiltradas}
          label={(e) => e.nome}
          sublabel={(e) => (encarregadoId == null ? e.encarregadoNome : null)}
          onPick={(e) => {
            setLinha((l) => ({
              ...l,
              equipeId: e.id,
              equipeNome: e.nome,
              encarregadoId: e.encarregadoId ?? l.encarregadoId,
              encarregadoNome: e.encarregadoNome ?? l.encarregadoNome,
            }))
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar equipe"
          emptyMessage={
            semObra
              ? 'Escolha a obra primeiro.'
              : equipes.loading
                ? 'Buscando as equipes…'
                : equipes.recusa
                  ? equipes.recusa
                  : equipes.source == null
                    ? `Sem rede e sem as equipes desta obra no aparelho. ${semLista}`
                    : 'Nenhuma equipe ativa no projeto desta obra.'
          }
          header={
            <>
              <SituacaoDaLista lista={equipes} />
              {papel !== 'PRINCIPAL' && linha.equipeId != null && (
                <div className="px-4 pb-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      setLinha((l) => ({ ...l, equipeId: null, equipeNome: null }))
                      setPicker(null)
                    }}
                  >
                    Deixar a fração sem equipe
                  </Button>
                </div>
              )}
            </>
          }
        />
      )}
    </div>
  )
}

/** Diz, no topo do seletor, quando a lista está sendo renovada ou é a guardada no aparelho. */
function SituacaoDaLista({
  lista,
}: {
  lista: { loading: boolean; source: 'live' | 'cache' | null }
}) {
  if (lista.loading && lista.source != null) {
    return (
      <p className="flex items-center gap-2 px-4 pb-2 text-xs text-on-surface-dim">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Atualizando a lista…
      </p>
    )
  }
  if (!lista.loading && lista.source === 'cache') {
    return (
      <p className="px-4 pb-2 text-xs text-warn">
        Sem rede: lista guardada no aparelho. Será conferida no envio.
      </p>
    )
  }
  return null
}

/** Valor só de leitura com a mesma altura de um campo, para ficar lado a lado com um (início ao lado do término). */
function CampoLeitura({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="rotulo">{label}</p>
      <p className="tabular mt-1 flex h-11 items-center rounded-md border border-border bg-bg-elevated px-3 text-base text-on-surface">
        {value}
      </p>
    </div>
  )
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="rotulo text-accent">{titulo}</h3>
      {children}
    </section>
  )
}
