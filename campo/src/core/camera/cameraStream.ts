/**
 * Wrapper sobre `getUserMedia` com detecção de capability + helper para tirar foto do <video>.
 *
 * Comportamento esperado:
 *  - Chrome desktop/Android: stream funciona, usa `<video>` ao vivo e captura via canvas.
 *  - iOS Safari standalone (PWA "Add to Home Screen"): stream costuma funcionar.
 *  - Webviews embarcadas (Instagram, FB in-app): stream pode falhar.
 *
 * Para qualquer cenário onde stream falha, o caller deve fazer fallback para
 * `<input type="file" accept="image/*" capture="environment">` — que sempre funciona.
 */

import { desenharGirado, dimensoesGiradas, type Giro } from './orientacao'

export interface CameraStream {
  stream: MediaStream
  track: MediaStreamTrack
  stop: () => void
}

/** A câmera de trás (a das fotos da obra) ou a da frente (a selfie da equipe na abertura de jornada). */
export type LadoDaCamera = 'environment' | 'user'

export function openRearCamera(): Promise<CameraStream> {
  return openCamera('environment')
}

export async function openCamera(lado: LadoDaCamera): Promise<CameraStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('mediaDevices.getUserMedia indisponível')
  }
  // 4:3, a proporção do sensor: pedir 16:9 (1920×1080) fazia o navegador cortar o quadro, e a foto em retrato
  // saía 1080×1920, sem as laterais. Em retrato o celular entrega 1440×1920.
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: lado },
      width: { ideal: 1920 },
      height: { ideal: 1440 },
    },
    audio: false,
  })
  const track = stream.getVideoTracks()[0]
  return {
    stream,
    track,
    stop: () => {
      stream.getTracks().forEach((t) => t.stop())
    },
  }
}

/** Espera o `<video>` ter imagem (as dimensões do quadro), por até `ms`. */
function esperarImagem(video: HTMLVideoElement, ms = 4000): Promise<void> {
  if (video.videoWidth && video.videoHeight) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const fim = () => {
      clearTimeout(limite)
      video.removeEventListener('loadeddata', fim)
      video.removeEventListener('resize', fim)
      resolve()
    }
    const limite = setTimeout(fim, ms)
    video.addEventListener('loadeddata', fim)
    video.addEventListener('resize', fim)
  })
}

/**
 * Captura um frame do `<video>` em JPEG. Width/height vêm do videoWidth real
 * (não do tamanho exibido), garantindo resolução nativa. `giro`: quanto girar o quadro (anti-horário) para a foto
 * ficar em pé quando o celular está deitado e a tela não girou (`giroDaFoto`, em `orientacao.ts`).
 */
export async function captureFrameFromVideo(
  video: HTMLVideoElement,
  quality = 0.92,
  giro: Giro = 0,
): Promise<Blob> {
  // o toque veio antes de a câmera mostrar a imagem (acabou de abrir): espera um pouco em vez de falhar
  await esperarImagem(video)
  const w = video.videoWidth
  const h = video.videoHeight
  if (!w || !h) throw new Error('A câmera ainda está abrindo. Toque de novo em instantes.')

  const canvas = document.createElement('canvas')
  const d = dimensoesGiradas(w, h, giro)
  canvas.width = d.largura
  canvas.height = d.altura
  const ctx = canvas.getContext('2d')!
  desenharGirado(ctx, video, w, h, giro)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('toBlob retornou null'))),
      'image/jpeg',
      quality,
    )
  })
}
