import { useState } from 'react'
import { Play } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import type { CatEixo } from '@/core/db/entities'
import { LabeledInput, PickerField } from '@/features/common/fields'
import { PickerSheet } from '@/features/common/PickerSheet'
import { PosicaoGps } from '@/features/producao/PosicaoGps'
import { FolhaDaTarefa } from '@/features/tarefas/FolhaDaTarefa'
import {
  erroPosicaoFora,
  estacaInicialTexto,
  estacaParaMetros,
  linhaDoKm,
  nomePosicao,
  rotuloLocal,
  tecladoPosicao,
  textoDaPosicao,
} from '@/lib/estaca'
import type { GpsPontoDto, LocalDto } from '@/types/dtos'

export interface InicioEscolhido {
  local: LocalDto | null
  posicaoM: number | null
  /** "BR-452 km 196,4" */
  localTexto: string | null
  lat: number | null
  lng: number | null
}

/**
 * "Iniciar": a equipe diz só onde começa (o km inicial, digitado ou pela posição do celular). A hora do início é a
 * de agora. O resto (km final, largura, quantidade) entra depois, no lançamento.
 */
export function IniciarSheet({
  titulo,
  locais,
  eixos,
  localInicial,
  posicaoInicialM,
  onIniciar,
  onLancarDireto,
  onDismiss,
}: {
  /** o que será iniciado ("Roçada mecanizada", "TRO 2271 · item 1") */
  titulo: string
  /** os locais com eixo em que a equipe lança; vazio = a tarefa começa sem km */
  locais: LocalDto[]
  eixos: CatEixo[]
  /** o local e o km que a tarefa já traz (o item de demanda, o trecho programado) */
  localInicial?: LocalDto | null
  posicaoInicialM?: number | null
  onIniciar: (inicio: InicioEscolhido) => Promise<void>
  /** o serviço que já terminou (lançado no fim do dia): abre o lançamento sem contar o tempo */
  onLancarDireto?: (() => void) | null
  onDismiss: () => void
}) {
  const comEixo = locais.filter((l) => l.tipo === 'eixo')
  const [local, setLocal] = useState<LocalDto | null>(
    localInicial ?? (comEixo.length === 1 ? comEixo[0]! : null),
  )
  const [km, setKm] = useState(() =>
    localInicial && posicaoInicialM != null ? (textoDaPosicao(localInicial, posicaoInicialM) ?? '') : '',
  )
  const [ponto, setPonto] = useState<GpsPontoDto | null>(null)
  const [escolhendo, setEscolhendo] = useState(false)
  const [tentou, setTentou] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const pedeKm = comEixo.length > 0
  const metros = local && km.trim() ? estacaParaMetros(local, km) : null
  const erroLocal = pedeKm && !local ? 'Escolha o local.' : null
  const erroKm = !pedeKm || !local
    ? null
    : !km.trim()
      ? `Informe o ${nomePosicao(local).toLowerCase()} em que o serviço começa.`
      : metros == null
        ? erroPosicaoFora(local)
        : null

  async function iniciar() {
    setTentou(true)
    if (erroLocal || erroKm || gravando) return
    setErro(null)
    setGravando(true)
    try {
      await onIniciar({
        local: pedeKm ? local : null,
        posicaoM: pedeKm ? metros : null,
        localTexto: pedeKm && local ? linhaDoKm(local, metros) : null,
        lat: ponto?.lat ?? null,
        lng: ponto?.lng ?? null,
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar no aparelho. Tente de novo.')
      setGravando(false)
    }
  }

  return (
    <>
      <FolhaDaTarefa titulo="Iniciar" onDismiss={onDismiss} testId="iniciar-sheet">
        <p className="text-sm text-on-surface-dim" data-testid="iniciar-o-que">
          {titulo}. A hora do início é a de agora; a quantidade entra depois, no lançamento.
        </p>
        {pedeKm && comEixo.length > 1 && (
          <div>
            <PickerField
              label="Local *"
              value={local ? rotuloLocal(local) : 'Escolha o local'}
              onClick={() => setEscolhendo(true)}
              empty={!local}
            />
            {tentou && erroLocal && (
              <p role="alert" className="mt-1 text-sm text-bad">
                {erroLocal}
              </p>
            )}
          </div>
        )}
        {pedeKm && (
          <div className="space-y-2">
            <LabeledInput
              label={`${local ? nomePosicao(local) : 'Km'} inicial *`}
              value={km}
              onChange={(v) => {
                setKm(v)
                setPonto(null)
              }}
              placeholder={local ? estacaInicialTexto(local) : undefined}
              inputMode={local ? tecladoPosicao(local) : 'tel'}
              erro={tentou ? erroKm : null}
            />
            <PosicaoGps
              rotulo="km inicial"
              local={local}
              locais={comEixo}
              eixos={eixos}
              ponto={ponto}
              onPosicao={(r) => {
                setLocal(r.local)
                setKm(r.texto)
                setPonto(r.ponto)
              }}
            />
          </div>
        )}
        {erro && (
          <p role="alert" className="text-sm text-bad">
            {erro}
          </p>
        )}
        <Button
          variant="primary"
          size="lg"
          className="w-full gap-2"
          onClick={() => void iniciar()}
          disabled={gravando}
          data-testid="confirmar-inicio"
        >
          <Play className="h-5 w-5" aria-hidden />
          Iniciar agora
        </Button>
        {onLancarDireto && (
          <Button
            variant="ghost"
            className="w-full"
            onClick={onLancarDireto}
            disabled={gravando}
            data-testid="lancar-sem-iniciar"
          >
            O serviço já terminou: lançar direto
          </Button>
        )}
      </FolhaDaTarefa>
      {escolhendo && (
        <PickerSheet
          open
          title="Local"
          items={comEixo}
          label={(l) => rotuloLocal(l)}
          onPick={(l) => {
            setLocal(l)
            setKm('')
            setPonto(null)
            setEscolhendo(false)
          }}
          onDismiss={() => setEscolhendo(false)}
          searchHint="Buscar local"
        />
      )}
    </>
  )
}
