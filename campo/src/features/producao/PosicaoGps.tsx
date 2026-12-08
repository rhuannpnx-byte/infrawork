import { useEffect, useRef, useState } from 'react'
import { Crosshair, Loader2 } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import {
  GPS_ACCURACY_MAX_METERS,
  GPS_ACCURACY_THRESHOLD_METERS,
  watchCurrentPosition,
  type FixedPosition,
} from '@/core/location/GeolocationProvider'
import type { CatEixo } from '@/core/db/entities'
import { LONGE_DA_RODOVIA_M, projetarNoEixo, type ProjecaoNoEixo } from '@/lib/eixoGps'
import { kmParaLer, textoDaPosicao } from '@/lib/estaca'
import { cn } from '@/lib/cn'
import type { GpsPontoDto, LocalDto } from '@/types/dtos'

/** Quanto esperar por uma leitura boa (≤ 50 m) antes de usar a melhor que veio (≤ 150 m). */
const ESPERA_MS = 10_000

export interface PosicaoLida {
  local: LocalDto
  /** o texto que vai para o campo do km ("388+031") */
  texto: string
  ponto: GpsPontoDto
  afastamento_m: number
}

type Estado =
  | { tipo: 'parado' }
  | { tipo: 'buscando'; precisao: number | null }
  | { tipo: 'ok'; precisao: number; afastamento: number; km: string; trocouLocal: string | null }
  | { tipo: 'longe'; afastamento: number; local: string }
  | { tipo: 'erro'; mensagem: string }

/**
 * "Usar minha posição": lê o GPS do celular, projeta no eixo do local (guardado no aparelho, funciona sem internet)
 * e devolve o km para o campo, com a leitura (lat, lng, precisão, posição no eixo e hora) para o lançamento. Mostra a
 * precisão e a distância ao eixo. Acima de 300 m do eixo avisa "longe da rodovia" e não preenche. Sem local escolhido
 * (ou longe dele e perto de outro), escolhe o local mais perto entre os que têm eixo.
 *
 * Na foto ("Usar a posição da foto"), `posicaoDaFoto` traz as coordenadas da própria foto (as do momento da captura
 * ou as do arquivo da galeria): o botão projeta essas, sem ler o GPS de novo. Foto sem coordenadas (`null`): o botão
 * fica desligado e diz o motivo.
 */
export function PosicaoGps({
  rotulo,
  local,
  locais,
  eixos,
  ponto,
  posicaoDaFoto,
  onPosicao,
}: {
  /** "km inicial", "km final", "km": entra no nome acessível do botão */
  rotulo: string
  local: LocalDto | null
  /** os locais que o serviço aceita */
  locais: LocalDto[]
  /** os eixos guardados da obra */
  eixos: CatEixo[]
  /** a leitura já registrada neste campo (lançamento reaberto) */
  ponto: GpsPontoDto | null | undefined
  /** foto: as coordenadas dela (null = foto sem coordenadas); ausente = lê o GPS do celular agora */
  posicaoDaFoto?: FixedPosition | null
  onPosicao: (r: PosicaoLida) => void
}) {
  const daFoto = posicaoDaFoto !== undefined
  const [estado, setEstado] = useState<Estado>({ tipo: 'parado' })
  const [ms, setMs] = useState<number | null>(null)
  const parar = useRef<(() => void) | null>(null)
  useEffect(() => () => parar.current?.(), [])

  const comEixo = locais.filter((l) => eixos.some((e) => e.trechoId === l.id))
  const semEixo =
    comEixo.length === 0
      ? locais.length === 0
        ? 'A obra não tem local com eixo para este serviço.'
        : 'O eixo dos locais ainda não está no aparelho (o traçado vem do web).'
      : local && !comEixo.some((l) => l.id === local.id)
        ? `O local ${local.nome} não tem o traçado do eixo: digite o km.`
        : daFoto && !posicaoDaFoto
          ? 'A foto não tem coordenadas: escolha o local e digite o km.'
          : null

  function usar(fix: FixedPosition) {
    const t0 = performance.now()
    const proj = (l: LocalDto): ProjecaoNoEixo | null => {
      const e = eixos.find((x) => x.trechoId === l.id)
      return e ? projetarNoEixo(e, fix.lat, fix.lng) : null
    }
    // o local escolhido, se o celular está perto dele; senão, o mais perto entre os que têm eixo
    let escolhido: { l: LocalDto; p: ProjecaoNoEixo } | null = null
    if (local) {
      const p = proj(local)
      if (p && p.afastamento_m <= LONGE_DA_RODOVIA_M) escolhido = { l: local, p }
    }
    if (!escolhido)
      for (const l of comEixo) {
        const p = proj(l)
        if (p && (!escolhido || p.afastamento_m < escolhido.p.afastamento_m)) escolhido = { l, p }
      }
    setMs(Math.round((performance.now() - t0) * 100) / 100)
    if (!escolhido) {
      setEstado({ tipo: 'erro', mensagem: 'Não foi possível achar o eixo. Digite o km.' })
      return
    }
    const { l, p } = escolhido
    if (p.afastamento_m > LONGE_DA_RODOVIA_M) {
      setEstado({ tipo: 'longe', afastamento: Math.round(p.afastamento_m), local: l.nome })
      return
    }
    const texto = textoDaPosicao(l, Math.round(p.posicao_m))
    if (!texto) {
      setEstado({ tipo: 'erro', mensagem: 'A posição caiu fora do local. Digite o km.' })
      return
    }
    setEstado({
      tipo: 'ok',
      precisao: Math.round(fix.accuracy),
      afastamento: Math.round(p.afastamento_m),
      km: kmParaLer(l, p.posicao_m),
      trocouLocal: local && local.id !== l.id ? l.nome : null,
    })
    onPosicao({
      local: l,
      texto,
      afastamento_m: p.afastamento_m,
      ponto: {
        lat: Math.round(fix.lat * 1e7) / 1e7,
        lng: Math.round(fix.lng * 1e7) / 1e7,
        precisao_m: Math.round(fix.accuracy * 10) / 10,
        posicao_m: p.posicao_m,
        em: new Date(fix.capturedAt || Date.now()).toISOString(),
      },
    })
  }

  function buscar() {
    if (posicaoDaFoto) {
      usar(posicaoDaFoto)
      return
    }
    parar.current?.()
    parar.current = null
    setEstado({ tipo: 'buscando', precisao: null })
    let melhor: FixedPosition | null = null
    let feito = false
    const terminar = (fix: FixedPosition | null, erro?: string) => {
      if (feito) return
      feito = true
      clearTimeout(prazo)
      parar.current?.()
      parar.current = null
      if (fix) usar(fix)
      else setEstado({ tipo: 'erro', mensagem: erro ?? 'Sem sinal de GPS. Digite o km.' })
    }
    const prazo = setTimeout(() => {
      terminar(
        melhor && melhor.accuracy <= GPS_ACCURACY_MAX_METERS ? melhor : null,
        melhor
          ? `GPS impreciso (±${Math.round(melhor.accuracy)} m). Digite o km ou tente de novo.`
          : undefined,
      )
    }, ESPERA_MS)
    const pararEste = watchCurrentPosition((r) => {
      if (r.status === 'denied')
        return terminar(null, 'O GPS está bloqueado para o app. Libere a localização ou digite o km.')
      if (r.status === 'unavailable') return terminar(null)
      // a última posição guardada (de horas atrás) não serve para o km
      if (r.status !== 'ok' || !r.position || r.stale) return
      if (!melhor || r.position.accuracy < melhor.accuracy) melhor = r.position
      setEstado({ tipo: 'buscando', precisao: Math.round(r.position.accuracy) })
      if (r.position.accuracy <= GPS_ACCURACY_THRESHOLD_METERS) terminar(r.position)
    }, { maximumAge: 0 })
    // terminou antes de o acompanhamento começar (aparelho sem GPS): para já
    if (feito) pararEste()
    else parar.current = pararEste
  }

  const registrado =
    estado.tipo === 'parado' && ponto
      ? `Posição registrada${ponto.precisao_m != null ? ` (±${Math.round(ponto.precisao_m)} m)` : ''}.`
      : null

  return (
    <div className="mt-1.5" data-testid="posicao-gps" data-ms={ms ?? undefined}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full gap-2"
        onClick={buscar}
        disabled={!!semEixo || estado.tipo === 'buscando'}
        aria-label={`Usar ${daFoto ? 'a posição da foto' : 'minha posição'} no ${rotulo}`}
        title={semEixo ?? undefined}
      >
        {estado.tipo === 'buscando' ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Crosshair className="h-4 w-4" aria-hidden />
        )}
        {estado.tipo === 'buscando'
          ? 'Buscando a posição…'
          : daFoto
            ? 'Usar a posição da foto'
            : 'Usar minha posição'}
      </Button>
      <p
        role="status"
        className={cn(
          'mt-1 text-xs',
          estado.tipo === 'longe' || estado.tipo === 'erro' ? 'text-warn' : 'text-on-surface-dim',
        )}
      >
        {semEixo ??
          (estado.tipo === 'buscando'
            ? estado.precisao != null
              ? `Precisão ±${estado.precisao} m, esperando melhorar…`
              : 'Esperando o GPS…'
            : estado.tipo === 'ok'
              ? `${estado.km}${estado.precisao > 0 ? ` · precisão ±${estado.precisao} m` : ''} · a ${estado.afastamento} m do eixo${estado.trocouLocal ? ` · local trocado para ${estado.trocouLocal}` : ''}`
              : estado.tipo === 'longe'
                ? `Longe da rodovia: a ${estado.afastamento.toLocaleString('pt-BR')} m do eixo da ${estado.local}. Digite o km.`
                : estado.tipo === 'erro'
                  ? estado.mensagem
                  : registrado)}
      </p>
    </div>
  )
}
