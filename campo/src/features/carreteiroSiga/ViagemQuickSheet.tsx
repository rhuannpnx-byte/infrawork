import { useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { RotateCcw, X } from 'lucide-react'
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
import { formatNumero, horaLocal } from '@/lib/datas'
import { parseNum } from '@/lib/numero'
import { Aviso } from './Aviso'
import type { CampoViagem } from './carreteiroRegras'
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
import type { DestinoSiga } from './tipos'

/**
 * Viagem rápida: o caminho do dia a dia, sobre o "Padrão do dia". Pede só o que muda de uma viagem para a outra:
 *
 *  - hora da carga e da descarga (vêm com a hora de agora);
 *  - estaca de descarga (rodoviário) ou o destino (urbana, quando muda);
 *  - quantidade, a não ser em serviço que a trava na capacidade do caminhão (aí ela só é mostrada);
 *  - NF, na ficha com NF (a numérica já vem com a anterior + 1);
 *  - equipamento de carga, na ficha sem NF (opcional; já vem com o da viagem anterior ou o do padrão do dia).
 *
 * A viagem só entra sem erro nas regras do SIGA. "Mais campos" abre o formulário completo (origem, DT fixo,
 * posição, medidas…) com o que já foi digitado.
 */
interface Props {
  ficha: CarreteiroSigaFichaState
  /** a viagem nova, já montada a partir do padrão do dia */
  draft: ViagemDraft
  /** destinos do tipo da ficha (na urbana o destino pode ser trocado aqui) */
  destinos: DestinoSiga[]
  onSave: (v: ViagemDraft) => void
  onAdvanced: (v: ViagemDraft) => void
  onDismiss: () => void
}

// O que esta folha deixa mexer; erro em outro campo (origem, DT fixo…) se resolve no formulário completo.
const CAMPOS_R: CampoViagem[] = ['cargaHora', 'descargaHora', 'estacaDescarga', 'volume']
const CAMPOS_U: CampoViagem[] = ['cargaHora', 'descargaHora', 'destino', 'volume']

export function ViagemQuickSheet({ ficha, draft, destinos, onSave, onAdvanced, onDismiss }: Props) {
  const comNf = ficha.fichaConcreto === 'S'
  const urbana = ficha.tipo === 'U'
  // regra do SIGA: o serviço trava a quantidade na capacidade do caminhão
  const travada = quantidadeTravada(draft.servico)
  const capacidade = capacidadeDoCaminhao(draft.servico)
  const [cargaHora, setCargaHora] = useState(draft.cargaHora ?? horaLocal())
  const [descargaHora, setDescargaHora] = useState(draft.descargaHora ?? horaLocal())
  const [descargaEstaca, setDescargaEstaca] = useState(draft.descargaEstacaDescarga ?? '')
  const [volume, setVolume] = useState(draft.volume != null ? String(draft.volume) : '')
  const [nf, setNf] = useState(draft.nf ?? '')
  const [destino, setDestino] = useState({
    id: draft.localDescargaId,
    nome: draft.localDescargaNome,
    deposito: draft.localDescargaDeposito,
  })
  const [carga, setCarga] = useState({ id: draft.equipCargaId, nome: draft.equipCargaNome })
  const [escolhendoDestino, setEscolhendoDestino] = useState(false)
  // os erros aparecem nos campos depois da primeira tentativa de adicionar
  const [tentou, setTentou] = useState(false)
  const folhaRef = useFolha<HTMLFormElement>(true, onDismiss)
  const tituloId = useId()

  function montar(): ViagemDraft {
    return {
      ...draft,
      cargaHora: cargaHora.trim() || null,
      descargaHora: descargaHora.trim() || null,
      descargaEstacaDescarga: urbana ? null : descargaEstaca.trim() || null,
      localDescargaId: destino.id,
      localDescargaNome: destino.nome,
      localDescargaDeposito: destino.deposito,
      volume: travada ? capacidade : parseNum(volume),
      nf: comNf ? nf.trim() || null : null,
      equipCargaId: comNf ? null : carga.id,
      equipCargaNome: comNf ? null : carga.nome,
    }
  }

  const atual = montar()
  const erros = errosDaViagem(ficha, atual)
  const faltaNf = comNf && nf.trim() === ''
  const daqui = urbana ? CAMPOS_U : CAMPOS_R
  const erroDe = (campo: CampoViagem): string | null =>
    tentou ? (erros.find((e) => e.campo === campo)?.mensagem ?? null) : null
  const deFora = [...new Set(erros.filter((e) => !daqui.includes(e.campo)).map((e) => e.mensagem))]

  function adicionar() {
    flushSync(() => setTentou(true))
    if (erros.length > 0 || faltaNf) return focarPrimeiroInvalido(folhaRef.current)
    onSave(atual)
  }

  const unidade = draft.servico.unidade ?? ''
  const estacaObrigatoria = !urbana && (destino.deposito === 'P' || !!draft.cargaEstacaOrigem)
  const foraDoPadrao = destino.id !== ficha.defaults.localDescargaId

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-veu sm:items-center sm:justify-center"
      onClick={onDismiss}
    >
      <form
        ref={folhaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          adicionar()
        }}
        className="folha-flutuante flex max-h-[90dvh] w-full flex-col rounded-t-2xl focus-visible:ring-0 sm:max-w-md sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center pb-1 pt-3 sm:hidden">
          <div className="h-1 w-12 rounded-full bg-border-strong" />
        </div>
        <div className="flex items-start justify-between border-b border-border px-4 pb-3 pt-4">
          <div className="min-w-0 flex-1 pr-2">
            <p className="rotulo">Nova viagem{comNf ? ' · com NF' : ''}</p>
            <h2 id={tituloId} className="mt-1 truncate text-lg font-semibold text-on-surface">
              {draft.servico.nome}
            </h2>
            <p className="mt-0.5 truncate text-xs text-on-surface-dim">
              {(draft.localCargaNome ?? '—') + ' → ' + (destino.nome ?? '—')}
              {draft.servico.material
                ? ` · ${draft.servico.material}${unidade ? ` (${unidade})` : ''}`
                : ''}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Fechar">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <div>
            <div className="grid grid-cols-2 gap-3">
              <TimeField
                label="Hora da carga *"
                value={cargaHora}
                onChange={setCargaHora}
                erro={erroDe('cargaHora')}
              />
              <TimeField
                label="Hora da descarga *"
                value={descargaHora}
                onChange={setDescargaHora}
                erro={erroDe('descargaHora')}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const agora = horaLocal()
                setCargaHora(agora)
                setDescargaHora(agora)
              }}
              className="mt-1 inline-flex min-h-touch items-center gap-1.5 text-xs font-medium text-accent"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              Usar a hora de agora
            </button>
          </div>

          {!urbana && (
            <LabeledInput
              label={estacaObrigatoria ? 'Estaca de descarga *' : 'Estaca de descarga'}
              value={descargaEstaca}
              onChange={setDescargaEstaca}
              placeholder={estacaObrigatoria ? 'ex.: 00132' : 'Opcional'}
              inputMode="numeric"
              maxLength={6}
              erro={erroDe('estacaDescarga')}
            />
          )}

          {urbana && (
            <div>
              <PickerField
                label="Destino *"
                value={destino.nome ?? 'Selecionar…'}
                onClick={() => setEscolhendoDestino(true)}
                empty={destino.id == null}
                erro={erroDe('destino')}
              />
              {foraDoPadrao && ficha.defaults.localDescargaId != null && (
                <button
                  type="button"
                  onClick={() =>
                    setDestino({
                      id: ficha.defaults.localDescargaId,
                      nome: ficha.defaults.localDescargaNome,
                      deposito: ficha.defaults.localDescargaDeposito,
                    })
                  }
                  className="mt-1 inline-flex min-h-touch items-center gap-1.5 text-xs font-medium text-accent"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden />
                  Voltar ao destino do padrão do dia
                </button>
              )}
            </div>
          )}

          <div className={comNf ? 'grid grid-cols-2 gap-3' : undefined}>
            {comNf && (
              <LabeledInput
                label="NF / ticket *"
                value={nf}
                onChange={setNf}
                placeholder="ex.: 12345"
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
                label="Quantidade (m³/t) *"
                value={volume}
                onChange={setVolume}
                erro={erroDe('volume')}
              />
            )}
          </div>

          {!comNf && (
            <EquipamentoDeCargaField
              obraId={ficha.obraId}
              id={carga.id}
              nome={carga.nome}
              onChange={(id, nome) => setCarga({ id, nome })}
            />
          )}

          <ReadOnlyRow
            label="Produção"
            value={`${formatNumero(viagemProducao(ficha, atual), 2)}${unidade ? ` ${unidade}` : ''}`}
          />

          {tentou && deFora.length > 0 && (
            <Aviso tom="bad">
              <p>{deFora.join(' · ')}</p>
              <p className="mt-1 text-xs text-on-surface-dim">Abra "Mais campos" para corrigir.</p>
            </Aviso>
          )}
        </div>

        <div className="flex gap-2 border-t border-border p-4 pb-safe-plus-4">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick={() => onAdvanced(montar())}
            className="px-4"
          >
            Mais campos
          </Button>
          <Button type="submit" variant="primary" size="lg" className="min-w-0 flex-1">
            Adicionar viagem
          </Button>
        </div>
      </form>

      {escolhendoDestino && (
        <PickerSheet<DestinoSiga>
          open
          title="Destino"
          items={destinos}
          label={(l) => l.nome}
          sublabel={(l) => l.bairro ?? null}
          onPick={(l) => {
            setDestino({ id: l.id, nome: l.nome, deposito: l.deposito })
            setEscolhendoDestino(false)
          }}
          onDismiss={() => setEscolhendoDestino(false)}
          searchHint="Buscar destino"
          emptyMessage="Os destinos desta obra não estão no aparelho. Conecte-se à internet para baixá-los."
        />
      )}
    </div>
  )
}
