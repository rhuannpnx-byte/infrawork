import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Download, Link2, Stethoscope, Unlink } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { ErroConsulta } from '@/components/ui/estado'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { cn } from '@/lib/utils'
import {
  useAcaoDiarioObra,
  useIntegracaoDiarioObra,
  useStatusDiarioObra,
  resumoDiagnosticoDiario,
  useUltimoDiagnosticoDiarioObra
} from './diario-obra'

const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })

function baixarJson(nome: string, conteudo: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(conteudo, null, 2)], { type: 'application/json' })
  )
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Conexão da empresa com o sistema externo de diário de obra: a conta de lá (e-mail e senha, testados e guardados no
 * servidor) e o diagnóstico (lê sem gravar nada lá). A obra é ligada a uma obra de lá no Diário da obra. Só com a
 * capacidade `diario_obra`.
 */
export function DiarioObraIntegracao({ empresaId }: { empresaId: string }): ReactNode {
  const { data: cfg, isLoading, error, refetch } = useIntegracaoDiarioObra(empresaId)
  const status = useStatusDiarioObra({ empresaId })
  const { data: ultimo } = useUltimoDiagnosticoDiarioObra(cfg?.id)
  const acao = useAcaoDiarioObra()
  const confirm = useConfirm()
  const [conectar, setConectar] = useState(false)
  if (isLoading) return null
  if (error)
    return (
      <ErroConsulta
        erro={error}
        oQue="a conexão com o sistema de diário"
        aoTentar={() => void refetch()}
        compacto
      />
    )

  const emCurso = acao.isPending ? acao.variables?.acao : null
  const diagnosticar = (): void =>
    acao.mutate(
      { acao: 'diagnostico', empresa_id: empresaId },
      {
        onSuccess: (r) =>
          void toast.success(
            `Sistema de diário lido${r.resumo ? `: ${resumoDiagnosticoDiario(r.resumo)}` : '.'}`
          ),
        onError: (e) => void toast.error(`Não foi possível ler o sistema de diário. ${e.message}`)
      }
    )
  const desconectar = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Desconectar o sistema de diário?',
      description:
        'A senha é apagada do servidor e as obras deixam de estar ligadas. Os diários continuam no InfraWork, e o que já foi enviado continua lá.',
      confirmLabel: 'Desconectar',
      variant: 'danger'
    })
    if (!ok) return
    acao.mutate(
      { acao: 'desconectar', empresa_id: empresaId },
      {
        onSuccess: () => void toast.success('Sistema de diário desconectado.'),
        onError: (e) => void toast.error(`Não foi possível desconectar. ${e.message}`)
      }
    )
  }
  const empresas = cfg?.config.empresas ?? []

  return (
    <section
      aria-labelledby="diario-obra-titulo"
      className="rounded border border-border bg-bg-panel px-4 py-3"
      data-testid="diario-obra-integracao"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="diario-obra-titulo" className="text-lg font-semibold text-text">
              Sistema de diário de obra
            </h2>
            <Badge variant={cfg?.ativa ? 'success' : 'outline'}>
              {cfg?.ativa ? 'Conectado' : 'Não conectado'}
            </Badge>
          </div>
          <p className="mt-0.5 max-w-[75ch] text-sm text-text-muted">
            {cfg?.ativa
              ? `Conta ${cfg.config.email ?? '—'} em ${cfg.config.servidor ?? status.data?.servidor ?? '—'}${
                  empresas.length
                    ? `, com acesso a ${empresas.map((e) => e.nome ?? e.id).join(', ')}`
                    : ''
                }. Conectado em ${dataHora(cfg.conectado_em)}.`
              : 'Conecte com a conta do sistema de diário de obra (a mesma do web.diariodeobra.app) para ligar as obras e enviar os diários aprovados.'}
          </p>
          {cfg?.ativa && ultimo ? (
            <p
              className={cn(
                'mt-0.5 max-w-[75ch] text-sm',
                ultimo.ok === false ? 'text-danger' : 'text-text-muted'
              )}
              data-testid="diario-obra-diagnostico"
            >
              Diagnóstico de {dataHora(ultimo.iniciado_em)}
              {ultimo.ok === null
                ? ', ainda em andamento.'
                : ultimo.ok && ultimo.resumo
                  ? `: ${resumoDiagnosticoDiario(ultimo.resumo)}`
                  : ` falhou: ${ultimo.erro ?? 'sem mensagem do servidor'}`}
            </p>
          ) : null}
        </div>
        {cfg?.ativa ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={acao.isPending} onClick={diagnosticar}>
              <Stethoscope size={12} />
              {emCurso === 'diagnostico' ? 'Lendo…' : 'Diagnóstico'}
            </Button>
            {ultimo?.ok && ultimo.resumo ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => baixarJson('sistema-de-diario-diagnostico.json', ultimo.resumo)}
              >
                <Download size={12} /> Baixar
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={acao.isPending}
              onClick={() => setConectar(true)}
            >
              Trocar a conta
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger hover:text-danger"
              disabled={acao.isPending}
              onClick={() => void desconectar()}
            >
              <Unlink size={12} /> {emCurso === 'desconectar' ? 'Desconectando…' : 'Desconectar'}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setConectar(true)}>
            <Link2 size={12} /> Conectar sistema de diário
          </Button>
        )}
      </div>
      {conectar ? (
        <ConectarContaDialog
          empresaId={empresaId}
          emailAtual={cfg?.ativa ? (cfg.config.email ?? '') : ''}
          onClose={() => setConectar(false)}
        />
      ) : null}
    </section>
  )
}

function ConectarContaDialog({
  empresaId,
  emailAtual,
  onClose
}: {
  empresaId: string
  emailAtual: string
  onClose: () => void
}): ReactNode {
  const acao = useAcaoDiarioObra()
  const [email, setEmail] = useState(emailAtual)
  const [senha, setSenha] = useState('')
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const erroEmail = !email.trim()
    ? 'Informe o e-mail da conta do sistema de diário.'
    : /^\S+@\S+\.\S+$/.test(email.trim())
      ? null
      : 'Este e-mail não parece válido.'
  const erroSenha = senha ? null : 'Informe a senha da conta do sistema de diário.'

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    setTentou(true)
    if (erroEmail || erroSenha) {
      e.currentTarget
        .querySelector<HTMLElement>(erroEmail ? '#diario-obra-email' : '#diario-obra-senha')
        ?.focus()
      return
    }
    setErro(null)
    acao.mutate(
      { acao: 'conectar', empresa_id: empresaId, email: email.trim(), senha },
      {
        onSuccess: (r) => {
          toast.success(
            `Sistema de diário conectado${r.empresas?.length ? `: ${r.empresas.map((x) => x.nome ?? x.id).join(', ')}` : ''}. Ligue a obra no Diário da obra.`
          )
          onClose()
        },
        onError: (err) => setErro(err.message)
      }
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" disableDismiss={acao.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {emailAtual ? 'Trocar a conta do sistema de diário' : 'Conectar sistema de diário'}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <Campo rotulo="E-mail do sistema de diário" obrigatorio erro={tentou ? erroEmail : null}>
            <Input
              id="diario-obra-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Campo>
          <Campo rotulo="Senha" obrigatorio erro={tentou ? erroSenha : null}>
            <Input
              id="diario-obra-senha"
              type="password"
              autoComplete="new-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </Campo>
          <p className="text-sm text-text-muted">
            O login é testado antes de salvar. A senha fica cifrada no servidor e não é exibida de
            novo. O InfraWork grava lá só o relatório do diário aprovado, na obra que você ligar.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={acao.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={acao.isPending}>
            {acao.isPending ? 'Testando…' : 'Testar e conectar'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
