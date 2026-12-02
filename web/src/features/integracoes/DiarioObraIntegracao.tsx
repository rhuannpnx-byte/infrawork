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
 * Conexão da empresa com o sistema externo de diário de obra: o token (testado e guardado no servidor), o
 * diagnóstico (lê sem gravar nada lá) e a situação da gravação. Só com a capacidade `diario_obra`.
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
        'O token é apagado do servidor e as obras deixam de estar ligadas. Os diários continuam no InfraWork.',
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
  const gravacaoConfirmada = status.data?.gravacao_confirmada === true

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
              ? `Empresa ${cfg.config.empresa ?? '—'}${cfg.config.empresa_id_externo ? ` (${cfg.config.empresa_id_externo})` : ''} em ${cfg.config.servidor ?? status.data?.servidor ?? '—'}, conectado em ${dataHora(cfg.conectado_em)}.`
              : 'Conecte com o token gerado no sistema de diário de obra para ligar as obras e enviar os diários aprovados.'}
          </p>
          {cfg?.ativa && !status.isLoading && !gravacaoConfirmada ? (
            <p className="mt-0.5 max-w-[75ch] text-sm text-text-muted">
              A gravação de relatórios lá ainda não foi confirmada com o fornecedor: o envio fica
              registrado e o documento é o PDF do diário.
            </p>
          ) : null}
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
              Trocar o token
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
        <ConectarTokenDialog
          empresaId={empresaId}
          trocar={!!cfg?.ativa}
          onClose={() => setConectar(false)}
        />
      ) : null}
    </section>
  )
}

function ConectarTokenDialog({
  empresaId,
  trocar,
  onClose
}: {
  empresaId: string
  trocar: boolean
  onClose: () => void
}): ReactNode {
  const acao = useAcaoDiarioObra()
  const [token, setToken] = useState('')
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const limpo = token.trim()
  const erroToken = !limpo
    ? 'Cole o token gerado no sistema de diário de obra.'
    : /\s/.test(limpo)
      ? 'O token não tem espaços: cole o token inteiro.'
      : null

  const enviar = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    setTentou(true)
    if (erroToken) {
      e.currentTarget.querySelector<HTMLElement>('#diario-obra-token')?.focus()
      return
    }
    setErro(null)
    acao.mutate(
      { acao: 'conectar', empresa_id: empresaId, token: limpo },
      {
        onSuccess: (r) => {
          toast.success(
            `Sistema de diário conectado${r.empresa?.nome ? `: empresa ${r.empresa.nome}` : ''}.`
          )
          onClose()
        },
        onError: (err) => setErro(err.message)
      }
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={acao.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {trocar ? 'Trocar o token do sistema de diário' : 'Conectar sistema de diário'}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <Campo
            rotulo="Token da API"
            obrigatorio
            erro={tentou ? erroToken : null}
            dica="Gerado nas configurações de integração do sistema de diário de obra."
          >
            <Input
              id="diario-obra-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Campo>
          <p className="text-sm text-text-muted">
            O token é testado antes de salvar, fica cifrado no servidor e não é exibido de novo.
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
