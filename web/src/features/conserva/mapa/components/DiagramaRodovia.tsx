/**
 * Diagrama linear da rodovia: uma faixa (linha) por lado, com o nome do lado no local, e uma célula por faixa de km,
 * colorida pela escala do "Ver por". O local longo quebra em blocos (como as linhas de um texto), cada um com a régua
 * de km em cima; o número de células por bloco acompanha a largura da tela.
 *
 * Teclado: o diagrama é uma parada só do Tab; as setas andam entre as faixas (← →) e os lados (↑ ↓), Home e End vão
 * ao começo e ao fim, Enter abre a faixa. Cada célula tem o texto completo (onde, o valor e o apoio) no título e no
 * nome acessível: a cor não é a única pista.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Lado } from '@/types/conserva'
import type { ConservaMapa, ConservaMapaCelula, ConservaMapaFaixa } from '@/types/conserva-medicao'
import {
  ESTILO_HACHURADO,
  classeDaCelula,
  descreverCelula,
  type ContextoEscala,
  type VerPor
} from '../escala'

/** Ordem das faixas de cima para baixo: o lado esquerdo do sentido do km em cima, o direito embaixo. */
const ORDEM_LANE: (Lado | null)[] = ['LE', 'CC', 'LD', null]
const LARGURA_ROTULO = 92
/** a célula é alvo de clique: 24 px no mínimo (com 1 px de vão) */
const CELULA_MIN = 25
const POR_LINHA = [5, 10, 20, 25, 30, 40, 50, 100]

export interface Selecao {
  ordem: number
  lado: Lado | null
}

function lanesDoMapa(mapa: Pick<ConservaMapa, 'faixas'>): { lado: Lado | null; rotulo: string }[] {
  const vistos = new Map<Lado | null, string>()
  for (const f of mapa.faixas)
    for (const c of f.lados) if (!vistos.has(c.lado)) vistos.set(c.lado, c.rotulo ?? 'Sem lado')
  return ORDEM_LANE.filter((l) => vistos.has(l)).map((l) => ({ lado: l, rotulo: vistos.get(l)! }))
}

export function DiagramaRodovia({
  mapa,
  ver,
  ctx,
  selecao,
  aoEscolher
}: {
  mapa: ConservaMapa
  ver: VerPor
  ctx: ContextoEscala
  selecao: Selecao | null
  aoEscolher: (s: Selecao) => void
}): ReactNode {
  const caixa = useRef<HTMLDivElement>(null)
  const [largura, setLargura] = useState(960)
  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e && setLargura(e.contentRect.width))
    ro.observe(el)
    setLargura(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const lanes = useMemo(() => lanesDoMapa(mapa), [mapa])
  const n = mapa.faixas.length
  const cabem = Math.max(1, Math.floor((largura - LARGURA_ROTULO) / CELULA_MIN))
  const porLinha = Math.min(n, [...POR_LINHA].reverse().find((p) => p <= cabem) ?? cabem)
  const blocos = useMemo(() => {
    const out: ConservaMapaFaixa[][] = []
    for (let i = 0; i < n; i += porLinha) out.push(mapa.faixas.slice(i, i + porLinha))
    return out
  }, [mapa.faixas, n, porLinha])
  const celulaDe = useMemo(() => {
    const m = new Map<string, ConservaMapaCelula>()
    for (const f of mapa.faixas) for (const c of f.lados) m.set(`${f.ordem}|${c.lado ?? ''}`, c)
    return m
  }, [mapa.faixas])
  const marcaCada = porLinha >= 50 ? 10 : porLinha >= 20 ? 5 : porLinha >= 10 ? 2 : 1

  // a célula com o foco do teclado (a escolhida, ou a primeira)
  const primeira = mapa.faixas[0]?.ordem ?? 1
  const ultima = mapa.faixas[n - 1]?.ordem ?? 1
  const ativo: Selecao =
    selecao &&
    selecao.ordem >= primeira &&
    selecao.ordem <= ultima &&
    lanes.some((l) => l.lado === selecao.lado)
      ? selecao
      : { ordem: primeira, lado: lanes[0]?.lado ?? null }
  const [foco, setFoco] = useState<Selecao>(ativo)
  const focoValido =
    foco.ordem >= primeira && foco.ordem <= ultima && lanes.some((l) => l.lado === foco.lado)
      ? foco
      : ativo
  const ref = useRef<Map<string, HTMLButtonElement>>(new Map())
  const mover = (s: Selecao): void => {
    setFoco(s)
    requestAnimationFrame(() => ref.current.get(`${s.ordem}|${s.lado ?? ''}`)?.focus())
  }
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>): void => {
    const li = lanes.findIndex((l) => l.lado === focoValido.lado)
    let s: Selecao | null = null
    if (e.key === 'ArrowRight') s = { ...focoValido, ordem: Math.min(ultima, focoValido.ordem + 1) }
    else if (e.key === 'ArrowLeft')
      s = { ...focoValido, ordem: Math.max(primeira, focoValido.ordem - 1) }
    else if (e.key === 'ArrowDown')
      s = { ...focoValido, lado: lanes[Math.min(lanes.length - 1, li + 1)]!.lado }
    else if (e.key === 'ArrowUp') s = { ...focoValido, lado: lanes[Math.max(0, li - 1)]!.lado }
    else if (e.key === 'Home') s = { ...focoValido, ordem: primeira }
    else if (e.key === 'End') s = { ...focoValido, ordem: ultima }
    if (s) {
      e.preventDefault()
      mover(s)
    }
  }

  const km = (v: number): string => formatNumber(v, v % 1 ? 1 : 0)
  return (
    <div ref={caixa} className="min-w-0">
      <p id="diagrama-ajuda" className="mb-2 text-xs text-text-muted">
        Clique numa faixa para ver os detalhes. No teclado: as setas andam entre as faixas e os
        lados, e Enter abre.
      </p>
      <div
        role="group"
        aria-label={`Diagrama de ${mapa.trecho.nome}: ${n} faixas de ${formatNumber(mapa.filtro.passo_m, 0)} m por ${lanes.length === 1 ? 'lado' : `${lanes.length} lados`}`}
        aria-describedby="diagrama-ajuda"
        onKeyDown={aoTeclar}
        className="flex flex-col gap-4"
        data-sem-ajuste
      >
        {blocos.map((bloco, b) => (
          <div key={b} className="flex flex-col gap-px">
            {/* régua de km */}
            <div className="flex items-end" aria-hidden>
              <span style={{ width: LARGURA_ROTULO }} className="shrink-0" />
              <div className="relative h-4 flex-1">
                {bloco.map((f, i) =>
                  i % marcaCada === 0 ? (
                    <span
                      key={f.ordem}
                      className="absolute bottom-0 whitespace-nowrap text-2xs tabular text-text-dim"
                      style={{ left: `${(i / porLinha) * 100}%` }}
                    >
                      {km(Math.min(f.km_inicial, f.km_final))}
                    </span>
                  ) : null
                )}
              </div>
            </div>
            {lanes.map((lane) => (
              <div key={lane.lado ?? 'sem'} className="flex items-stretch">
                <span
                  style={{ width: LARGURA_ROTULO }}
                  className="shrink-0 truncate pr-2 text-xs font-medium text-text-muted"
                  title={lane.rotulo}
                  aria-hidden
                >
                  {lane.rotulo}
                </span>
                <div
                  className="grid flex-1 gap-px"
                  style={{ gridTemplateColumns: `repeat(${porLinha}, minmax(0, 1fr))` }}
                >
                  {bloco.map((f) => {
                    const c = celulaDe.get(`${f.ordem}|${lane.lado ?? ''}`)
                    if (!c) return <span key={f.ordem} />
                    const cls = classeDaCelula(c, ver, ctx)
                    const texto = descreverCelula(f, c, ver, ctx)
                    const escolhida = selecao?.ordem === f.ordem && selecao.lado === lane.lado
                    const comFoco = focoValido.ordem === f.ordem && focoValido.lado === lane.lado
                    return (
                      <button
                        key={f.ordem}
                        type="button"
                        ref={(el) => {
                          const k = `${f.ordem}|${lane.lado ?? ''}`
                          if (el) ref.current.set(k, el)
                          else ref.current.delete(k)
                        }}
                        tabIndex={comFoco ? 0 : -1}
                        title={texto}
                        aria-label={texto}
                        aria-pressed={escolhida}
                        onFocus={() => setFoco({ ordem: f.ordem, lado: lane.lado })}
                        onClick={() => aoEscolher({ ordem: f.ordem, lado: lane.lado })}
                        style={cls.hachurado ? ESTILO_HACHURADO : undefined}
                        className={cn(
                          'h-6 min-w-0 border border-border transition-[outline]',
                          cls.fundo,
                          'hover:outline hover:outline-2 hover:outline-border-accent',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:z-10',
                          escolhida && 'outline outline-2 outline-accent z-10'
                        )}
                      />
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
