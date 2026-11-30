import { useEffect, useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { X } from 'lucide-react'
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
import { cn } from '@/lib/cn'
import { formatNumero, horaLocal } from '@/lib/datas'
import { parseNum } from '@/lib/numero'
import { Aviso } from './Aviso'
import { POSICOES_R, POSICOES_U, posicaoPermitida, type CampoViagem } from './carreteiroRegras'
import { EquipamentoDeCargaField } from './EquipamentoDeCargaField'
import {
  MOTIVO_QUANTIDADE_TRAVADA,
  capacidadeDoCaminhao,
  errosDaViagem,
  quantidadeTravada,
  viagemProducao,
  type CarreteiroSigaFichaState,
  type ViagemDraft,
} from './carreteiroSigaStore'
import type { DestinoSiga, LocalCargaSiga } from './tipos'

/**
 * Formulário completo da viagem: editar uma viagem da ficha, ou a exceção que veio da viagem rápida ("Mais campos").
 *
 * Como no SIGA:
 *  - só grava sem erro (a mesma validação da viagem rápida e do servidor);
 *  - a posição só existe com destino pista (rodoviário) ou avenida/rua (urbana); trocar para um destino sem
 *    posição limpa o valor;
 *  - NF, largura e comprimento só existem em ficha com NF (a NF é da ficha, não da viagem);
 *  - o equipamento de carga só existe em ficha sem NF, e é opcional;
 *  - o serviço é o do padrão do dia em que a viagem nasceu (para trocar, exclua e lance de novo);
 *  - em serviço que trava a quantidade, ela é a capacidade do caminhão e aparece só para leitura.
 */
interface Props {
  ficha: CarreteiroSigaFichaState
  initial: ViagemDraft
  /** recusa do servidor apontando esta viagem: mostra a mensagem e marca o campo */
  destaque?: { campo: string | null; mensagem: string } | null
  locaisCarga: LocalCargaSiga[]
  /** destinos do tipo da ficha */
  destinos: DestinoSiga[]
  onSave: (v: ViagemDraft) => void
  onDismiss: () => void
}

// Campo das regras → o que ele lê da viagem (o destaque da recusa some quando o operador muda o valor).
const CHAVES: Record<CampoViagem, (keyof ViagemDraft)[]> = {
  servico: ['servico'],
  volume: ['volume'],
  origem: ['localCargaId'],
  cargaHora: ['cargaHora'],
  descargaHora: ['descargaHora'],
  destino: ['localDescargaId'],
  dtFixo: ['cargaDtFixo'],
  estacaOrigem: ['cargaEstacaOrigem'],
  estacaDescarga: ['descargaEstacaDescarga'],
}

const txt = (n: number | null | undefined): string => (n != null ? String(n) : '')

export function ViagemFormSheet({
  ficha,
  initial,
  destaque,
  locaisCarga,
  destinos,
  onSave,
  onDismiss,
}: Props) {
  const servico = initial.servico
  const editando = ficha.viagens.some((v) => v.id === initial.id)
  const comNf = ficha.fichaConcreto === 'S'
  const urbana = ficha.tipo === 'U'
  // regra do SIGA: o serviço trava a quantidade na capacidade do caminhão
  const travada = quantidadeTravada(servico)
  const capacidade = capacidadeDoCaminhao(servico)

  const [cargaHora, setCargaHora] = useState(initial.cargaHora ?? horaLocal())
  const [cargaEstaca, setCargaEstaca] = useState(initial.cargaEstacaOrigem ?? '')
  const [cargaDtFixo, setCargaDtFixo] = useState(txt(initial.cargaDtFixo))
  const [origem, setOrigem] = useState({
    id: initial.localCargaId,
    nome: initial.localCargaNome,
    tipo: initial.localCargaOrigem,
  })
  const [destino, setDestino] = useState({
    id: initial.localDescargaId,
    nome: initial.localDescargaNome,
    deposito: initial.localDescargaDeposito,
  })
  const [descargaHora, setDescargaHora] = useState(initial.descargaHora ?? horaLocal())
  const [descargaEstaca, setDescargaEstaca] = useState(initial.descargaEstacaDescarga ?? '')
  const [descargaBairro, setDescargaBairro] = useState(initial.descargaBairro ?? '')
  const [descargaRua, setDescargaRua] = useState(initial.descargaRua ?? '')
  const [largura, setLargura] = useState(txt(initial.descargaLargura))
  const [comprimento, setComprimento] = useState(txt(initial.descargaComprimento))
  const [posicao, setPosicao] = useState<string | null>(initial.descargaPosicao)
  const [nf, setNf] = useState(initial.nf ?? '')
  const [volume, setVolume] = useState(txt(initial.volume))
  const [carga, setCarga] = useState({ id: initial.equipCargaId, nome: initial.equipCargaNome })
  const [picker, setPicker] = useState<'origem' | 'destino' | null>(null)
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)
  const tituloId = useId()
  // Aberta por uma recusa do servidor: rola até o campo apontado (sem focar: no celular abriria o teclado).
  const campoRecusado = destaque?.campo ?? null
  useEffect(() => {
    if (!campoRecusado) return
    folhaRef.current
      ?.querySelector('[aria-invalid="true"], [data-invalido="true"]')
      ?.scrollIntoView({ block: 'center' })
  }, [campoRecusado, folhaRef])

  const permitePosicao = posicaoPermitida(ficha.tipo, destino.deposito)
  const posicoes: readonly string[] = urbana ? POSICOES_U : POSICOES_R
  const unidade = servico.unidade ?? ''

  function montar(): ViagemDraft {
    return {
      ...initial,
      servico,
      localCargaId: origem.id,
      localCargaNome: origem.nome,
      localCargaOrigem: origem.tipo,
      localDescargaId: destino.id,
      localDescargaNome: destino.nome,
      localDescargaDeposito: destino.deposito,
      cargaHora: cargaHora.trim() || null,
      cargaEstacaOrigem: urbana ? null : cargaEstaca.trim() || null,
      cargaDtFixo: parseNum(cargaDtFixo),
      descargaHora: descargaHora.trim() || null,
      descargaEstacaDescarga: urbana ? null : descargaEstaca.trim() || null,
      descargaBairro: urbana ? descargaBairro.trim() || null : null,
      descargaRua: urbana ? descargaRua.trim() || null : null,
      descargaLargura: comNf ? parseNum(largura) : null,
      descargaComprimento: comNf ? parseNum(comprimento) : null,
      descargaPosicao: permitePosicao ? posicao : null,
      volume: travada ? capacidade : parseNum(volume),
      nf: comNf ? nf.trim() || null : null,
      equipCargaId: comNf ? null : carga.id,
      equipCargaNome: comNf ? null : carga.nome,
    }
  }

  const atual = montar()
  const erros = errosDaViagem(ficha, atual)
  const faltaNf = comNf && nf.trim() === ''
  // o servidor não aceitou o equipamento de carga (saiu do cadastro do SIGA): a frase fica no campo até ele mudar
  const erroDaCarga =
    destaque?.campo === 'equipamentoCarga' && carga.id === initial.equipCargaId
      ? destaque.mensagem
      : null
  // viagem que já está na ficha com erro (ou recusada pelo servidor) abre mostrando o que falta; a nova, só depois
  // de tentar gravar
  const [tentou, setTentou] = useState(
    () => !!destaque || (editando && errosDaViagem(ficha, initial).length > 0),
  )
  const destacado = (campo: CampoViagem): boolean =>
    destaque?.campo === campo && CHAVES[campo].every((k) => atual[k] === initial[k])
  const erroDe = (campo: CampoViagem): string | null => {
    if (!tentou) return null
    const daRegra = erros.find((e) => e.campo === campo)?.mensagem
    return daRegra ?? (destacado(campo) && destaque ? destaque.mensagem : null)
  }

  function gravar() {
    flushSync(() => setTentou(true))
    if (erros.length > 0 || faltaNf) return focarPrimeiroInvalido(folhaRef.current)
    onSave(atual)
  }

  const servicoKm = servico.nome.toLowerCase().includes('km')
  const dtFixoObrigatorio = urbana || servicoKm
  const estacaOrigemObrigatoria =
    !urbana && (origem.tipo === 'P' || destino.deposito === 'P' || descargaEstaca.trim() !== '')
  const estacaDescargaObrigatoria =
    !urbana && (destino.deposito === 'P' || cargaEstaca.trim() !== '')
  const erroServico = erroDe('servico')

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
              {editando ? 'Editar viagem' : 'Nova viagem'} · {urbana ? 'urbana' : 'rodoviária'}
              {comNf ? ' · com NF' : ''}
            </p>
            <h2 id={tituloId} className="mt-1 truncate text-lg font-semibold text-on-surface">
              {servico.nome}
            </h2>
            {servico.material && (
              <p className="mt-0.5 truncate text-xs text-on-surface-dim">
                {servico.material}
                {unidade ? ` (${unidade})` : ''}
              </p>
            )}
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
          {erroServico && (
            <Aviso tom="bad" titulo="Serviço">
              <p>{erroServico}</p>
              <p className="mt-1 text-xs text-on-surface-dim">
                Para trocar o serviço, exclua esta viagem e lance de novo com o serviço certo no
                padrão do dia.
              </p>
            </Aviso>
          )}

          <Secao titulo="Carga">
            <PickerField
              label="Origem *"
              value={origem.nome ?? 'Selecionar…'}
              onClick={() => setPicker('origem')}
              empty={origem.id == null}
              erro={erroDe('origem')}
            />
            <div className="grid grid-cols-2 gap-3">
              <TimeField
                label="Hora da carga *"
                value={cargaHora}
                onChange={setCargaHora}
                erro={erroDe('cargaHora')}
              />
              <NumericField
                label={dtFixoObrigatorio ? 'DT fixo (km) *' : 'DT fixo (km)'}
                value={cargaDtFixo}
                onChange={setCargaDtFixo}
                erro={erroDe('dtFixo')}
              />
            </div>
            {!urbana && (
              <LabeledInput
                label={estacaOrigemObrigatoria ? 'Estaca de origem *' : 'Estaca de origem'}
                value={cargaEstaca}
                onChange={setCargaEstaca}
                placeholder={estacaOrigemObrigatoria ? 'ex.: 00001' : 'Opcional'}
                inputMode="numeric"
                maxLength={6}
                erro={erroDe('estacaOrigem')}
              />
            )}
            {!comNf && (
              <EquipamentoDeCargaField
                obraId={ficha.obraId}
                id={carga.id}
                nome={carga.nome}
                onChange={(id, nome) => setCarga({ id, nome })}
                erro={erroDaCarga}
              />
            )}
          </Secao>

          <Secao titulo="Descarga">
            <PickerField
              label="Destino *"
              value={destino.nome ?? 'Selecionar…'}
              onClick={() => setPicker('destino')}
              empty={destino.id == null}
              erro={erroDe('destino')}
            />
            {urbana ? (
              <>
                <LabeledInput
                  label="Bairro (complemento)"
                  value={descargaBairro}
                  onChange={setDescargaBairro}
                  placeholder="Opcional"
                  maxLength={50}
                />
                <LabeledInput
                  label="Rua (complemento)"
                  value={descargaRua}
                  onChange={setDescargaRua}
                  placeholder="Opcional"
                  maxLength={50}
                />
              </>
            ) : (
              <LabeledInput
                label={estacaDescargaObrigatoria ? 'Estaca de descarga *' : 'Estaca de descarga'}
                value={descargaEstaca}
                onChange={setDescargaEstaca}
                placeholder={estacaDescargaObrigatoria ? 'ex.: 00132' : 'Opcional'}
                inputMode="numeric"
                maxLength={6}
                erro={erroDe('estacaDescarga')}
              />
            )}
            <TimeField
              label="Hora da descarga *"
              value={descargaHora}
              onChange={setDescargaHora}
              erro={erroDe('descargaHora')}
            />

            {permitePosicao && (
              <div role="group" aria-label="Posição">
                <p className="rotulo">Posição</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {posicoes.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={posicao === p}
                      onClick={() => setPosicao(posicao === p ? null : p)}
                      className={cn(
                        'tabular min-h-touch rounded-md border px-3 text-sm font-medium transition-colors',
                        posicao === p
                          ? 'border-accent bg-accent/10 text-on-surface'
                          : 'border-border-strong bg-bg-panel text-on-surface-dim hover:border-accent',
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {comNf && (
              <div className="grid grid-cols-2 gap-3">
                <NumericField label="Largura (m)" value={largura} onChange={setLargura} />
                <NumericField
                  label="Comprimento (m)"
                  value={comprimento}
                  onChange={setComprimento}
                />
              </div>
            )}
          </Secao>

          <Secao titulo={comNf ? 'NF e quantidade' : 'Quantidade'}>
            <div className={comNf ? 'grid grid-cols-2 gap-3' : undefined}>
              {comNf && (
                <LabeledInput
                  label="NF / ticket *"
                  value={nf}
                  onChange={setNf}
                  maxLength={10}
                  autoComplete="off"
                  erro={tentou && faltaNf ? 'Preencha a NF / ticket' : null}
                />
              )}
              {travada ? (
                <ReadOnlyRow
                  label="Quantidade (m³/t)"
                  value={capacidade != null ? formatNumero(capacidade, 2) : '—'}
                  hint={MOTIVO_QUANTIDADE_TRAVADA}
                  erro={erroDe('volume')}
                />
              ) : (
                <NumericField
                  label={comNf ? 'Quantidade da NF (m³/t) *' : 'Quantidade (m³/t) *'}
                  value={volume}
                  onChange={setVolume}
                  erro={erroDe('volume')}
                />
              )}
            </div>
            <ReadOnlyRow
              label="Produção calculada"
              value={`${formatNumero(viagemProducao(ficha, atual), 2)}${unidade ? ` ${unidade}` : ''}`}
            />
            <p className="text-xs text-on-surface-dim">
              Quantidade × {urbana ? 'DT fixo' : 'distância (DT fixo + estacas)'}, respeitando a
              distância mínima do contrato.
            </p>
          </Secao>
        </div>

        <div className="border-t border-border p-4 pb-safe-plus-4">
          <Button type="submit" variant="primary" size="lg" className="w-full">
            {editando ? 'Atualizar viagem' : 'Adicionar viagem'}
          </Button>
        </div>
      </form>

      {picker === 'origem' && (
        <PickerSheet<LocalCargaSiga>
          open
          title="Origem (local de carga)"
          items={locaisCarga}
          label={(l) => l.nome}
          onPick={(l) => {
            setOrigem({ id: l.id, nome: l.nome, tipo: l.origem })
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar origem"
          emptyMessage="As origens desta obra não estão no aparelho. Conecte-se à internet para baixá-las."
        />
      )}
      {picker === 'destino' && (
        <PickerSheet<DestinoSiga>
          open
          title="Destino"
          items={destinos}
          label={(l) => l.nome}
          sublabel={(l) => (urbana ? (l.bairro ?? null) : null)}
          onPick={(l) => {
            setDestino({ id: l.id, nome: l.nome, deposito: l.deposito })
            if (!posicaoPermitida(ficha.tipo, l.deposito)) setPosicao(null)
            setPicker(null)
          }}
          onDismiss={() => setPicker(null)}
          searchHint="Buscar destino"
          emptyMessage="Os destinos desta obra não estão no aparelho. Conecte-se à internet para baixá-los."
        />
      )}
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
