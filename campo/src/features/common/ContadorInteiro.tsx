import { useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/core/ui/Button'
import { cn } from '@/lib/cn'

/**
 * Um número inteiro com − e + dos lados, para mudar sem abrir o teclado (tocar no número abre o teclado numérico). O
 * campo aceita só dígitos; vazio volta ao valor anterior ao sair.
 */
export function ContadorInteiro({
  id,
  valor,
  onChange,
  minimo = 0,
  maximo = 999,
  rotulo,
  destaque = false,
  testId,
}: {
  id: string
  valor: number
  onChange: (v: number) => void
  minimo?: number
  maximo?: number
  /** o nome lido pelo leitor de tela ("Roçador") */
  rotulo: string
  /** valor diferente do esperado (o padrão da equipe): borda de aviso */
  destaque?: boolean
  testId?: string
}) {
  const [texto, setTexto] = useState(String(valor))
  useEffect(() => setTexto(String(valor)), [valor])
  const mudar = (v: number) => onChange(Math.min(maximo, Math.max(minimo, v)))
  return (
    <div className="flex items-center gap-1.5" data-testid={testId}>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="h-11 w-11"
        disabled={valor <= minimo}
        aria-label={`Menos um: ${rotulo}`}
        title={valor <= minimo ? `Já está em ${minimo}` : undefined}
        onClick={() => mudar(valor - 1)}
      >
        <Minus className="h-5 w-5" />
      </Button>
      <input
        id={id}
        value={texto}
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={rotulo}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, '').slice(0, String(maximo).length)
          setTexto(t)
          if (t !== '') mudar(Number(t))
        }}
        onBlur={() => setTexto(String(valor))}
        className={cn(
          'tabular h-11 w-14 rounded-md border bg-bg-panel text-center text-lg font-semibold text-on-surface',
          'focus-visible:border-accent focus-visible:bg-accent-glow focus-visible:ring-0',
          destaque ? 'border-warn' : 'border-border-strong',
        )}
      />
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="h-11 w-11"
        disabled={valor >= maximo}
        aria-label={`Mais um: ${rotulo}`}
        onClick={() => mudar(valor + 1)}
      >
        <Plus className="h-5 w-5" />
      </Button>
    </div>
  )
}
