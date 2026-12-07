import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { Input } from '@/core/ui/Input'
import { ApiError } from '@/core/api/fetchClient'
import { authEndpoints } from '@/core/api/endpoints'

/** A mesma regra do web e do servidor (trocar-senha). */
export const SENHA_MINIMA = 10

type Campo = 'atual' | 'nova' | 'confirmacao'
type Erros = Partial<Record<Campo | 'geral', string>>

/** Em que campo aparece o erro que o servidor devolveu. */
function campoDoErro(code: string | undefined): Campo | null {
  if (code === 'senha_atual_errada' || code === 'senha_atual_faltando') return 'atual'
  if (
    code === 'senha_curta' ||
    code === 'senha_longa' ||
    code === 'senha_fraca' ||
    code === 'senha_igual'
  )
    return 'nova'
  return null
}

/**
 * Formulário de senha do app: no lugar da senha provisória (só a nova e a confirmação) ou na troca pela folha Conta
 * (com a senha atual). A nova senha vale no app e no web.
 */
export function SenhaForm({
  pedirAtual,
  textoBotao,
  onPronto,
}: {
  pedirAtual: boolean
  textoBotao: string
  onPronto: () => void
}) {
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erros, setErros] = useState<Erros>({})
  const [salvando, setSalvando] = useState(false)
  const refs = {
    atual: useRef<HTMLInputElement>(null),
    nova: useRef<HTMLInputElement>(null),
    confirmacao: useRef<HTMLInputElement>(null),
  }

  async function salvar(e: FormEvent) {
    e.preventDefault()
    const novos: Erros = {}
    if (pedirAtual && !atual) novos.atual = 'Informe a senha atual.'
    else if (nova.length < SENHA_MINIMA) novos.nova = `Use pelo menos ${SENHA_MINIMA} caracteres.`
    else if (pedirAtual && nova === atual)
      novos.nova = 'A nova senha precisa ser diferente da atual.'
    else if (confirmacao !== nova) novos.confirmacao = 'As senhas não coincidem.'
    setErros(novos)
    const primeiro = (['atual', 'nova', 'confirmacao'] as const).find((c) => novos[c])
    if (primeiro) return refs[primeiro].current?.focus()
    setSalvando(true)
    try {
      await authEndpoints.trocarSenha(nova, pedirAtual ? atual : undefined)
      onPronto()
    } catch (err) {
      const msg =
        err instanceof ApiError && err.isOffline
          ? 'Sem conexão. A senha só pode ser trocada com internet.'
          : err instanceof Error
            ? err.message
            : 'Não foi possível trocar a senha.'
      const onde = err instanceof ApiError ? campoDoErro(err.code) : null
      setErros(onde ? { [onde]: msg } : { geral: msg })
      if (onde) refs[onde].current?.focus()
    } finally {
      setSalvando(false)
    }
  }

  function campo(
    id: Campo,
    rotulo: string,
    valor: string,
    mudar: (v: string) => void,
    dica?: string,
  ) {
    const erro = erros[id]
    const apoio = erro ? `${id}-erro` : dica ? `${id}-dica` : undefined
    return (
      <div className="space-y-1.5">
        <label htmlFor={`senha-${id}`} className="rotulo block">
          {rotulo}
        </label>
        <Input
          ref={refs[id]}
          id={`senha-${id}`}
          type="password"
          autoComplete={id === 'atual' ? 'current-password' : 'new-password'}
          value={valor}
          onChange={(e) => {
            mudar(e.target.value)
            if (erros[id] || erros.geral)
              setErros((x) => ({ ...x, [id]: undefined, geral: undefined }))
          }}
          readOnly={salvando}
          aria-invalid={erro ? true : undefined}
          aria-describedby={apoio}
          className={erro ? 'h-12 border-bad focus-visible:border-bad' : 'h-12'}
        />
        {erro ? (
          <p id={`${id}-erro`} role="alert" className="text-xs text-bad">
            {erro}
          </p>
        ) : dica ? (
          <p id={`${id}-dica`} className="text-xs text-on-surface-dim">
            {dica}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <form onSubmit={salvar} noValidate className="space-y-4">
      {pedirAtual && campo('atual', 'Senha atual', atual, setAtual)}
      {campo('nova', 'Nova senha', nova, setNova, `Mínimo de ${SENHA_MINIMA} caracteres.`)}
      {campo('confirmacao', 'Confirmar nova senha', confirmacao, setConfirmacao)}
      {erros.geral && (
        <div
          role="alert"
          className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5 text-sm text-bad"
        >
          {erros.geral}
        </div>
      )}
      <Button type="submit" size="lg" variant="primary" disabled={salvando} className="w-full">
        {salvando ? 'Salvando…' : textoBotao}
      </Button>
    </form>
  )
}
