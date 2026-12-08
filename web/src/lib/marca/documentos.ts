import iconePadrao from '@/assets/infrawork-icon.png'
import { comoDataUrl, marcaAtual, type MarcaGuardada } from './local'

/**
 * Ícone que vai nas planilhas e nos PDFs: o da empresa de quem está usando (layout da empresa) ou o padrão do
 * sistema. O da empresa vem do armazenamento em 512 px; sem rede, a cópia guardada no aparelho. Carregado uma vez
 * por versão da marca.
 */
let carregado: { versao: string; dataUrl: Promise<string | null> } | null = null

export function iconeDosDocumentos(): Promise<string | null> {
  const marca = marcaAtual().marca
  const versao = marca?.versao ?? ''
  if (carregado?.versao !== versao) {
    const dataUrl = carregar(marca)
    carregado = { versao, dataUrl }
    // falhou (sem rede, sem cópia): tenta de novo na próxima exportação
    void dataUrl.then((d) => {
      if (!d && carregado?.dataUrl === dataUrl) carregado = null
    })
  }
  return carregado.dataUrl
}

/** O mesmo ícone em bytes (planilhas do Excel). */
export async function iconeDosDocumentosEmBytes(): Promise<ArrayBuffer | null> {
  const d = await iconeDosDocumentos()
  if (!d) return null
  const bin = atob(d.slice(d.indexOf(',') + 1))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

async function carregar(marca: MarcaGuardada['marca']): Promise<string | null> {
  if (!marca) return lerComoDataUrl(iconePadrao)
  const daRede = await lerComoDataUrl(`${marca.pasta}/icone-512.png`)
  if (daRede) return daRede
  return marca.icone.startsWith('data:') ? marca.icone : null
}

function lerComoDataUrl(url: string): Promise<string | null> {
  return comoDataUrl(url).catch(() => null)
}
