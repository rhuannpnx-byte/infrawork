import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Campo } from '@/components/ui/campo'
import { useAuthStore } from '@/stores/auth-store'
import { campoDoErro, conferirSenhaNova, ErroSenha, SENHA_MINIMA } from '@/lib/senha'

type Erros = { atual?: string; nova?: string; confirmacao?: string; geral?: string }

/**
 * A troca da própria senha em Configurações › Conta: a senha atual, a nova e a confirmação. O servidor confere a
 * atual; a nova vale no web e no app de campo.
 */
export function TrocarSenhaForm(): ReactNode {
  const trocar = useAuthStore((s) => s.trocarMinhaSenha)
  const [aberto, setAberto] = useState(false)
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erros, setErros] = useState<Erros>({})
  const [salvando, setSalvando] = useState(false)

  const fechar = (): void => {
    setAberto(false)
    setAtual('')
    setNova('')
    setConfirmacao('')
    setErros({})
  }

  const salvar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    const form = e.currentTarget
    const conferido: Erros = atual
      ? conferirSenhaNova(nova, confirmacao)
      : { atual: 'Informe a senha atual.' }
    if (!conferido.atual && !conferido.nova && !conferido.confirmacao && nova === atual) {
      conferido.nova = 'A nova senha precisa ser diferente da atual.'
    }
    setErros(conferido)
    const primeiro = conferido.atual
      ? 'atual'
      : conferido.nova
        ? 'nova'
        : conferido.confirmacao
          ? 'confirmacao'
          : null
    if (primeiro) {
      form.querySelector<HTMLElement>(`#senha-${primeiro}`)?.focus()
      return
    }
    setSalvando(true)
    try {
      await trocar(atual, nova)
      toast.success('Senha trocada. Use a nova no web e no app de campo.')
      fechar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível trocar a senha.'
      const onde = err instanceof ErroSenha ? campoDoErro(err.code) : null
      setErros(onde ? { [onde]: msg } : { geral: msg })
      if (onde) form.querySelector<HTMLElement>(`#senha-${onde}`)?.focus()
    } finally {
      setSalvando(false)
    }
  }

  if (!aberto) {
    return (
      <Button type="button" variant="secondary" onClick={() => setAberto(true)}>
        <KeyRound size={14} /> Trocar senha
      </Button>
    )
  }

  return (
    <form onSubmit={salvar} noValidate className="space-y-3">
      <Campo rotulo="Senha atual" erro={erros.atual}>
        <Input
          id="senha-atual"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={atual}
          onChange={(e) => {
            setAtual(e.target.value)
            if (erros.atual || erros.geral)
              setErros((x) => ({ ...x, atual: undefined, geral: undefined }))
          }}
        />
      </Campo>
      <Campo rotulo="Nova senha" erro={erros.nova} dica={`Mínimo de ${SENHA_MINIMA} caracteres.`}>
        <Input
          id="senha-nova"
          type="password"
          autoComplete="new-password"
          value={nova}
          onChange={(e) => {
            setNova(e.target.value)
            if (erros.nova || erros.geral)
              setErros((x) => ({ ...x, nova: undefined, geral: undefined }))
          }}
        />
      </Campo>
      <Campo rotulo="Confirmar nova senha" erro={erros.confirmacao}>
        <Input
          id="senha-confirmacao"
          type="password"
          autoComplete="new-password"
          value={confirmacao}
          onChange={(e) => {
            setConfirmacao(e.target.value)
            if (erros.confirmacao) setErros((x) => ({ ...x, confirmacao: undefined }))
          }}
        />
      </Campo>
      {erros.geral ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {erros.geral}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar nova senha'}
        </Button>
        <Button type="button" variant="ghost" onClick={fechar} disabled={salvando}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
