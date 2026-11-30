import { useId, type InputHTMLAttributes } from 'react'
import { ChevronRight } from 'lucide-react'
import { Input } from '@/core/ui/Input'
import { cn } from '@/lib/cn'
import { formatNumberBR, parseNumberBR } from '@/lib/numero'

/**
 * Campos dos formulários de campo: número com máscara BR, texto, hora, leitura e seletor. Todo campo tem o rótulo
 * ligado, e o erro de validação aparece embaixo dele (`erro`), com `aria-invalid` para o foco ir ao primeiro errado.
 */

/** O que vem entre parênteses (unidade: m³, t, km) fica como foi escrito, fora da caixa alta do rótulo. */
function comUnidade(texto: string) {
  return texto.split(/(\([^)]*\))/).map((parte, i) =>
    parte.startsWith('(') ? (
      <span key={i} className="normal-case">
        {parte}
      </span>
    ) : (
      parte
    ),
  )
}

/** Rótulo de campo em caixa alta. */
export function RotuloCampo({ children, htmlFor }: { children: string; htmlFor: string }) {
  return (
    <label className="rotulo block" htmlFor={htmlFor}>
      {comUnidade(children)}
    </label>
  )
}

/** Frase de erro (ou de apoio) embaixo do campo. */
function Apoio({ id, erro, hint }: { id: string; erro?: string | null; hint?: string }) {
  if (erro)
    return (
      <p id={id} role="alert" className="mt-1 text-xs text-bad">
        {erro}
      </p>
    )
  if (hint)
    return (
      <p id={id} className="mt-1 text-xs text-on-surface-dim">
        {hint}
      </p>
    )
  return null
}

const obrigatorio = (label: string): boolean => label.trimEnd().endsWith('*')
const BORDA_ERRO = 'border-bad focus-visible:border-bad'

/**
 * Input numérico com máscara brasileira:
 *  - Operador digita só dígitos ("123456") → display vira "123.456"
 *  - Digita vírgula → vira separador decimal ("1234,5" → "1.234,5")
 *  - Valor armazenado externamente continua em formato canônico com ponto
 *    decimal ("1234.5") — `parseNum()` da validação não precisa mudar.
 *  - Aceita até 4 casas decimais (qtd material pode ser fracionário).
 */
export function NumericField({
  label,
  value,
  onChange,
  erro,
  hint,
}: {
  label: string
  value: string
  onChange: (s: string) => void
  erro?: string | null
  hint?: string
}) {
  const id = useId()
  const display = value === '' ? '' : formatNumberBR(value.replace('.', ','))
  return (
    <div>
      <RotuloCampo htmlFor={id}>{label}</RotuloCampo>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={display}
        onChange={(e) => {
          const formatted = formatNumberBR(e.target.value)
          onChange(parseNumberBR(formatted))
        }}
        aria-required={obrigatorio(label) || undefined}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro || hint ? `${id}-apoio` : undefined}
        className={cn('mt-1', erro && BORDA_ERRO)}
      />
      <Apoio id={`${id}-apoio`} erro={erro} hint={hint} />
    </div>
  )
}

export function LabeledInput({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
  autoComplete,
  maxLength,
  erro,
  hint,
}: {
  label: string
  value: string
  onChange: (s: string) => void
  placeholder?: string
  /** teclado do celular; estaca e km usam `tecladoPosicao` (lib/estaca) */
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode']
  autoComplete?: string
  /** tamanho máximo do texto (o da coluna onde ele é gravado) */
  maxLength?: number
  erro?: string | null
  hint?: string
}) {
  const id = useId()
  return (
    <div>
      <RotuloCampo htmlFor={id}>{label}</RotuloCampo>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
        maxLength={maxLength}
        {...(inputMode ? { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } : {})}
        aria-required={obrigatorio(label) || undefined}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro || hint ? `${id}-apoio` : undefined}
        className={cn('mt-1', erro && BORDA_ERRO)}
      />
      <Apoio id={`${id}-apoio`} erro={erro} hint={hint} />
    </div>
  )
}

export function TimeField({
  label,
  value,
  onChange,
  erro,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  erro?: string | null
}) {
  const id = useId()
  return (
    <div>
      <RotuloCampo htmlFor={id}>{label}</RotuloCampo>
      <input
        id={id}
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-required={obrigatorio(label) || undefined}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${id}-apoio` : undefined}
        className={cn(
          'tabular mt-1 block min-h-touch w-full rounded-md border border-border-strong bg-bg-panel px-3 text-base text-on-surface focus-visible:border-accent focus-visible:outline-none focus-visible:ring-0',
          erro && BORDA_ERRO,
        )}
      />
      <Apoio id={`${id}-apoio`} erro={erro} />
    </div>
  )
}

/** Data (o seletor do próprio aparelho), com os limites do que dá para escolher. */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  erro,
  hint,
}: {
  label: string
  /** YYYY-MM-DD ou vazio */
  value: string
  onChange: (v: string) => void
  min?: string
  max?: string
  erro?: string | null
  hint?: string
}) {
  const id = useId()
  return (
    <div>
      <RotuloCampo htmlFor={id}>{label}</RotuloCampo>
      <input
        id={id}
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        aria-required={obrigatorio(label) || undefined}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro || hint ? `${id}-apoio` : undefined}
        className={cn(
          'tabular mt-1 block min-h-touch w-full rounded-md border border-border-strong bg-bg-panel px-3 text-base text-on-surface focus-visible:border-accent focus-visible:outline-none focus-visible:ring-0',
          erro && BORDA_ERRO,
        )}
      />
      <Apoio id={`${id}-apoio`} erro={erro} hint={hint} />
    </div>
  )
}

/**
 * Linha read-only com label uppercase + valor. Usada pra unidade do serviço,
 * material vinculado e unidade do material — campos que o operador não escolhe,
 * vêm do cadastro. `hint` diz por que o valor não é editável; `erro` aparece
 * embaixo, como nos outros campos (o foco do primeiro campo errado para aqui).
 */
export function ReadOnlyRow({
  label,
  value,
  hint,
  erro,
}: {
  label: string
  value: string
  hint?: string
  erro?: string | null
}) {
  const id = useId()
  return (
    <div>
      <div
        data-invalido={erro ? 'true' : undefined}
        tabIndex={erro ? -1 : undefined}
        className={cn('card-surface-variant px-3 py-2', erro && 'border-bad')}
      >
        <p className="rotulo">{comUnidade(label)}</p>
        <p className="mt-0.5 text-on-surface">{value}</p>
      </div>
      <Apoio id={`${id}-apoio`} erro={erro} hint={hint} />
    </div>
  )
}

export function PickerField({
  label,
  value,
  onClick,
  empty,
  opcional,
  hint,
  erro,
}: {
  label: string
  value: string
  onClick: () => void
  /** obrigatório e ainda sem valor: contorno de aviso */
  empty?: boolean
  /** opcional e ainda sem valor: só o texto mais claro */
  opcional?: boolean
  hint?: string
  erro?: string | null
}) {
  const id = useId()
  return (
    <div>
      <p id={`${id}-rotulo`} className="rotulo">
        {comUnidade(label)}
      </p>
      <div className="mt-1">
        <button
          type="button"
          onClick={onClick}
          aria-labelledby={`${id}-rotulo ${id}-valor`}
          aria-describedby={erro || hint ? `${id}-apoio` : undefined}
          aria-haspopup="dialog"
          data-invalido={erro ? 'true' : undefined}
          className={cn(
            'w-full rounded-md border bg-bg-panel px-3 text-left text-base',
            'flex min-h-touch items-center justify-between gap-2',
            'transition-colors',
            erro
              ? 'border-bad hover:border-bad'
              : empty
                ? 'border-warn hover:border-warn'
                : 'border-border-strong hover:border-accent',
          )}
        >
          <span
            id={`${id}-valor`}
            className={cn(
              'truncate',
              empty || opcional ? 'text-on-surface-dim' : 'text-on-surface',
            )}
          >
            {value}
          </span>
          <ChevronRight className="h-4 w-4 flex-shrink-0 text-on-surface-dim" aria-hidden />
        </button>
      </div>
      <Apoio id={`${id}-apoio`} erro={erro} hint={hint} />
    </div>
  )
}
