/**
 * A barra da linha do tempo da página Posições: reproduzir e pausar, voltar ao começo, o cursor do instante e a
 * velocidade (quanto tempo da obra passa a cada segundo da reprodução).
 */
import type { ReactNode } from 'react'
import { Pause, Play, SkipBack } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/ui/IconButton'
import { Select } from '@/components/ui/select'
import { dataHoraDoInstante } from '../calculo'

/** Segundos da obra por segundo de reprodução. */
const VELOCIDADES: { valor: number; rotulo: string }[] = [
  { valor: 60, rotulo: '1 min por segundo' },
  { valor: 300, rotulo: '5 min por segundo' },
  { valor: 900, rotulo: '15 min por segundo' },
  { valor: 3600, rotulo: '1 hora por segundo' }
]

export function BarraDoTempo({
  de,
  ate,
  instante,
  tocando,
  aoTocar,
  aoMudar,
  velocidade,
  aoMudarVelocidade
}: {
  de: number
  ate: number
  instante: number
  tocando: boolean
  aoTocar: (tocando: boolean) => void
  aoMudar: (instante: number) => void
  velocidade: number
  aoMudarVelocidade: (v: number) => void
}): ReactNode {
  const noFim = instante >= ate
  return (
    <section
      aria-label="Linha do tempo"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border bg-bg-panel px-5 py-2"
    >
      <div className="flex items-center gap-1">
        <IconButton
          aria-label="Voltar ao começo"
          onClick={() => aoMudar(de)}
          disabled={instante <= de}
        >
          <SkipBack size={14} />
        </IconButton>
        <Button
          size="sm"
          className="w-28"
          onClick={() => {
            if (!tocando && noFim) aoMudar(de)
            aoTocar(!tocando)
          }}
        >
          {tocando ? <Pause size={12} /> : <Play size={12} />}
          {tocando ? 'Pausar' : noFim ? 'Repetir' : 'Reproduzir'}
        </Button>
      </div>
      <output
        aria-label="Instante mostrado no mapa"
        className="w-40 shrink-0 text-sm font-semibold tabular-nums text-text"
      >
        {dataHoraDoInstante(instante)}
      </output>
      <div className="flex min-w-[14rem] flex-1 items-center gap-2 text-xs text-text-muted">
        <span className="shrink-0 tabular-nums">{dataHoraDoInstante(de)}</span>
        <input
          type="range"
          aria-label="Instante da linha do tempo"
          aria-valuetext={dataHoraDoInstante(instante)}
          min={de}
          max={ate}
          step={60}
          value={instante}
          onChange={(e) => {
            aoTocar(false)
            // o controle anda de minuto em minuto a partir do começo: na ponta direita, vai até o fim do período
            const v = Number(e.target.value)
            aoMudar(v + 60 > ate ? ate : v)
          }}
          className="h-6 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
        />
        <span className="shrink-0 tabular-nums">{dataHoraDoInstante(ate)}</span>
      </div>
      <label className="flex shrink-0 items-center gap-2 text-sm text-text-muted">
        Velocidade
        <span className="w-44">
          <Select
            value={String(velocidade)}
            onChange={(e) => aoMudarVelocidade(Number(e.target.value))}
            className="h-7"
          >
            {VELOCIDADES.map((v) => (
              <option key={v.valor} value={v.valor}>
                {v.rotulo}
              </option>
            ))}
          </Select>
        </span>
      </label>
    </section>
  )
}
