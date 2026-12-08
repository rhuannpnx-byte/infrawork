import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useTemaStore } from '@/core/ui/temaStore'
import { isStandalone } from '@/core/platform/install'
import { useMarca } from '@/lib/marca/useMarca'

/** Ícone quadrado do app: o da empresa (Gerencial › Layout no sistema web) ou o padrão. */
export function MarcaIcone({ className }: { className?: string }) {
  const marca = useMarca().marca
  return (
    <img
      src={marca?.icone ?? '/icon-288.webp'}
      alt=""
      decoding="async"
      className={[className, marca ? 'rounded-[22%]' : ''].filter(Boolean).join(' ')}
    />
  )
}

/** Logo conforme o tema (a do tema escuro, se a empresa enviou); sem logo, o ícone com o nome; sem marca, o padrão. */
export function MarcaLogo({ className }: { className?: string }) {
  const marca = useMarca().marca
  const tema = useTemaStore((s) => s.tema)
  if (!marca) {
    return (
      <img
        src="/logo-wordmark-glow-640.webp"
        alt="InfraWork"
        className={className}
        decoding="async"
      />
    )
  }
  const logo = (tema === 'dark' && marca.logoEscuro) || marca.logo
  if (logo) {
    return (
      <img
        src={logo}
        alt={marca.nome}
        className="h-auto max-h-28 w-auto max-w-[280px] object-contain"
        decoding="async"
      />
    )
  }
  return (
    <span className="flex flex-col items-center gap-3">
      <img src={marca.icone} alt="" className="h-24 w-24 rounded-[22%]" decoding="async" />
      <span className="text-xl font-semibold text-on-surface">{marca.nome}</span>
    </span>
  )
}

function ehIphone(): boolean {
  if (typeof navigator === 'undefined') return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
  )
}

const CHAVE_AVISO = 'infrawork.marca.aviso-icone'

/**
 * No iPhone o ícone da tela de início é copiado na hora de adicionar e não muda depois. Quando a empresa troca o
 * layout, o app instalado avisa uma vez por versão como pôr o ícone novo. No Android o próprio navegador atualiza.
 */
export function AvisoIconeIphone() {
  const g = useMarca()
  const versao = g.marca?.versao ?? null
  const [dispensado, setDispensado] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CHAVE_AVISO)
    } catch {
      return null
    }
  })
  const [visivel, setVisivel] = useState(false)
  useEffect(() => {
    setVisivel(!!versao && ehIphone() && isStandalone() && dispensado !== versao)
  }, [versao, dispensado])
  if (!visivel || !versao) return null
  const dispensar = () => {
    try {
      localStorage.setItem(CHAVE_AVISO, versao)
    } catch {
      /* vale só nesta abertura */
    }
    setDispensado(versao)
  }
  const link = g.slug ? `${window.location.origin}/e/${g.slug}` : window.location.origin
  return (
    <div className="flex items-start gap-3 border-b border-accent/40 bg-accent/15 px-4 py-2.5 text-sm">
      <div className="flex-1">
        <p className="font-medium text-on-surface">O ícone do app mudou</p>
        <p className="mt-0.5 text-xs text-on-surface-dim">
          Se o ícone na tela de início ainda é o antigo: segure o ícone, remova o app e abra{' '}
          <span className="break-all font-mono">{link.replace(/^https?:\/\//, '')}</span> no Safari
          para adicionar de novo. Antes de remover, confira que não há nada a enviar: o que não foi
          enviado se perde junto.
        </p>
      </div>
      <button
        type="button"
        onClick={dispensar}
        aria-label="Dispensar o aviso do ícone"
        className="-mr-2 -mt-1 inline-flex min-h-touch min-w-touch items-center justify-center text-on-surface-dim hover:text-on-surface"
      >
        <X className="h-5 w-5" />
      </button>
    </div>
  )
}
