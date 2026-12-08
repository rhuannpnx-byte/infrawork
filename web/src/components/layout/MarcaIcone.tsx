import type { ReactNode } from 'react'
import infraworkIcon from '@/assets/infrawork-icon.png'
import { useMarca } from '@/lib/marca/useMarca'
import { cn } from '@/lib/utils'
import { useThemeStore } from '@/stores/theme-store'

/** Ícone quadrado do sistema na barra: o da empresa (Gerencial › Layout) ou o padrão. */
export function MarcaIcone({
  alt = '',
  className
}: {
  alt?: string
  className?: string
}): ReactNode {
  const marca = useMarca().marca
  return (
    <img
      src={marca?.icone ?? infraworkIcon}
      alt={alt}
      className={cn('h-7 w-7 select-none shrink-0', marca && 'rounded-[6px]', className)}
      draggable={false}
    />
  )
}

/**
 * Logo da empresa conforme o tema (a do tema escuro, se ela enviou); sem logo, o ícone com o nome. Sem marca não
 * desenha nada: quem chama mostra a identidade padrão.
 */
export function MarcaLogo({
  className,
  classeNome
}: {
  className?: string
  classeNome?: string
}): ReactNode {
  const marca = useMarca().marca
  const tema = useThemeStore((s) => s.tema)
  if (!marca) return null
  const logo = (tema === 'dark' && marca.logoEscuro) || marca.logo
  if (logo) {
    return (
      <img
        src={logo}
        alt={marca.nome}
        className={cn('h-auto w-auto select-none object-contain', className)}
        draggable={false}
      />
    )
  }
  return (
    <span className="inline-flex items-center gap-3">
      <img
        src={marca.icone}
        alt=""
        className="h-10 w-10 rounded-lg select-none"
        draggable={false}
      />
      <span className={cn('text-xl font-semibold tracking-tight', classeNome)}>{marca.nome}</span>
    </span>
  )
}
