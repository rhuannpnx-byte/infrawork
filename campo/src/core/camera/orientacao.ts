import { useCallback, useEffect, useRef, useState } from 'react'
import type { LadoDaCamera } from './cameraStream'

/**
 * A foto segue a posição do celular: deitado, sai em paisagem; em pé, em retrato.
 *
 * Por que é preciso: o app instalado fica travado em pé (e o celular com a rotação da tela desligada também), então a
 * tela não gira e a câmera entrega o quadro como se o aparelho estivesse em pé. Com o celular deitado, a foto saía
 * virada de lado. Aqui o app lê de que lado o aparelho está (o sensor de orientação) e gira o quadro na captura, antes
 * da marca d'água, que assim fica sempre no sentido de leitura.
 *
 * Quando a tela gira junto com o aparelho (navegador com a rotação ligada), o quadro já vem certo: desconta-se o giro
 * da tela e sobra zero.
 */

/** Quanto o aparelho está girado no sentido anti-horário, visto por quem olha a tela: 0 = em pé; 90 = o lado direito
 *  para cima (deitado para a esquerda); 180 = de cabeça para baixo; 270 = o lado esquerdo para cima. */
export type Giro = 0 | 90 | 180 | 270

const RAD = Math.PI / 180
/** Abaixo disto a gravidade quase não tem componente no plano da tela (aparelho deitado na mesa, ou apontado para o
 *  chão): não dá para dizer o lado. */
const MINIMO_NO_PLANO = 0.5
/** Só troca de lado depois de passar 10° da metade do caminho (45°): na diagonal o giro não fica alternando. */
const FOLGA_GRAUS = 55

/**
 * O giro do aparelho pelos ângulos do sensor (`deviceorientation`): `beta` é a inclinação para a frente e para trás
 * (90 = em pé), `gamma` a inclinação para os lados. Deitado na mesa, ou na diagonal, vale o giro anterior.
 *
 * A conta: o "para cima" do mundo, nas coordenadas do aparelho, é (−sen γ · cos β, sen β, cos γ · cos β). O ângulo
 * desse vetor no plano da tela, a partir do eixo "para cima da tela", é o giro.
 */
export function giroDoAparelho(
  beta: number | null | undefined,
  gamma: number | null | undefined,
  anterior: Giro = 0,
): Giro {
  if (beta == null || gamma == null || !Number.isFinite(beta) || !Number.isFinite(gamma))
    return anterior
  const x = -Math.sin(gamma * RAD) * Math.cos(beta * RAD)
  const y = Math.sin(beta * RAD)
  if (Math.hypot(x, y) < MINIMO_NO_PLANO) return anterior
  const angulo = (((Math.atan2(x, y) / RAD) % 360) + 360) % 360
  const distancia = Math.abs(((angulo - anterior + 540) % 360) - 180)
  if (distancia <= FOLGA_GRAUS) return anterior
  return ((Math.round(angulo / 90) * 90) % 360) as Giro
}

/** O giro da tela (`screen.orientation.angle`) como um dos quatro lados. */
export function giroDaTela(angulo: number | null | undefined): Giro {
  if (angulo == null || !Number.isFinite(angulo)) return 0
  return ((((Math.round(angulo / 90) * 90) % 360) + 360) % 360) as Giro
}

/**
 * Quanto girar o quadro capturado, no sentido anti-horário, para a foto ficar em pé: o giro do aparelho menos o da
 * tela (o navegador já entrega o quadro no sentido da tela). Na câmera da frente o quadro é o espelho do que a pessoa
 * vê, então o giro vai para o outro lado.
 */
export function giroDaFoto(aparelho: Giro, tela: Giro, lado: LadoDaCamera): Giro {
  const relativo = (aparelho - tela + 360) % 360
  return (lado === 'user' ? (360 - relativo) % 360 : relativo) as Giro
}

/** Quanto girar um ícone da tela (sentido horário, em graus) para ele ficar em pé com o aparelho deitado. */
export const giroDoIcone = (aparelho: Giro, tela: Giro): number => (aparelho - tela + 360) % 360

/** As dimensões da foto depois do giro. */
export function dimensoesGiradas(
  largura: number,
  altura: number,
  giro: Giro,
): { largura: number; altura: number } {
  return giro === 90 || giro === 270 ? { largura: altura, altura: largura } : { largura, altura }
}

/**
 * Desenha a imagem no canvas girada `giro` graus no sentido anti-horário. O canvas já tem de estar com as dimensões
 * de `dimensoesGiradas`.
 */
export function desenharGirado(
  ctx: Pick<CanvasRenderingContext2D, 'translate' | 'rotate' | 'drawImage'>,
  imagem: CanvasImageSource,
  largura: number,
  altura: number,
  giro: Giro,
): void {
  if (giro === 90) {
    ctx.translate(0, largura)
    ctx.rotate(-Math.PI / 2)
  } else if (giro === 180) {
    ctx.translate(largura, altura)
    ctx.rotate(Math.PI)
  } else if (giro === 270) {
    ctx.translate(altura, 0)
    ctx.rotate(Math.PI / 2)
  }
  ctx.drawImage(imagem, 0, 0, largura, altura)
}

/** Gira uma foto já tirada 90° no sentido horário (o botão "Girar" da conferência). */
export async function girarFoto(foto: Blob, qualidade = 0.92): Promise<Blob> {
  const bitmap = await createImageBitmap(foto, { imageOrientation: 'from-image' })
  try {
    const canvas = document.createElement('canvas')
    const d = dimensoesGiradas(bitmap.width, bitmap.height, 270)
    canvas.width = d.largura
    canvas.height = d.altura
    desenharGirado(canvas.getContext('2d')!, bitmap, bitmap.width, bitmap.height, 270)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Não foi possível girar a foto'))),
        'image/jpeg',
        qualidade,
      ),
    )
  } finally {
    bitmap.close()
  }
}

type EventoComPermissao = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

export interface OrientacaoDoAparelho {
  /** o giro do aparelho agora (0 enquanto o sensor não respondeu) */
  aparelho: Giro
  /** o giro da tela agora */
  tela: Giro
  /** o sensor já respondeu neste aparelho */
  lendo: boolean
  /** o aparelho pede autorização para o sensor (iPhone): chamar num toque da pessoa. Ausente quando não é preciso. */
  autorizar: (() => Promise<void>) | null
}

/**
 * A orientação do aparelho enquanto a câmera está aberta. Sem sensor (ou sem autorização), fica em 0: a foto sai como
 * antes e a conferência oferece o botão "Girar".
 */
export function useOrientacaoDoAparelho(ativo: boolean): OrientacaoDoAparelho {
  const [aparelho, setAparelho] = useState<Giro>(0)
  const [tela, setTela] = useState<Giro>(() => giroDaTela(globalThis.screen?.orientation?.angle))
  const [lendo, setLendo] = useState(false)
  const Evento = (globalThis as { DeviceOrientationEvent?: EventoComPermissao })
    .DeviceOrientationEvent
  const [autorizado, setAutorizado] = useState(
    () => typeof Evento?.requestPermission !== 'function',
  )
  const atual = useRef<Giro>(0)

  useEffect(() => {
    if (!ativo || !autorizado || !Evento) return
    const aoMexer = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return
      setLendo(true)
      const novo = giroDoAparelho(e.beta, e.gamma, atual.current)
      if (novo !== atual.current) {
        atual.current = novo
        setAparelho(novo)
      }
    }
    window.addEventListener('deviceorientation', aoMexer)
    return () => window.removeEventListener('deviceorientation', aoMexer)
  }, [ativo, autorizado, Evento])

  useEffect(() => {
    if (!ativo) return
    const orientacao = globalThis.screen?.orientation
    const aoGirar = () => setTela(giroDaTela(globalThis.screen?.orientation?.angle))
    aoGirar()
    orientacao?.addEventListener?.('change', aoGirar)
    return () => orientacao?.removeEventListener?.('change', aoGirar)
  }, [ativo])

  const autorizar = useCallback(async () => {
    try {
      if ((await Evento?.requestPermission?.()) === 'granted') setAutorizado(true)
    } catch {
      // a pessoa recusou, ou o navegador não deixa pedir agora: a foto sai como antes
    }
  }, [Evento])

  return { aparelho, tela, lendo, autorizar: autorizado || !Evento ? null : autorizar }
}
