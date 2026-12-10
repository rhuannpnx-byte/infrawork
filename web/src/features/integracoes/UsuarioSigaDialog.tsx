import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogErrorBanner
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Carregando } from '@/components/ui/estado'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import {
  useUsuariosSiga,
  useVincularUsuarioSiga,
  type VinculoUsuarioSiga
} from '@/features/integracoes/hooks'
import type { UsuarioComEmpresa } from '@/types/gerencial'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  usuario: UsuarioComEmpresa | null
  /** Todos os vínculos da empresa: quem já está ligado a quem. */
  vinculos: VinculoUsuarioSiga[]
  /** Nome de cada usuário do InfraWork, para dizer quem mais usa um usuário do SIGA. */
  nomes: Map<string, string>
}

/**
 * Liga um usuário do InfraWork a um usuário do SIGA. O lançamento feito por ele em obra do SIGA é gravado lá com o
 * nome desse usuário. Várias contas daqui podem usar o mesmo usuário de lá (as equipes de um encarregado, por
 * exemplo), sem criar uma conta no SIGA para cada uma.
 */
export function UsuarioSigaDialog(props: Props): ReactNode {
  const gravar = useVincularUsuarioSiga()
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      size="sm"
      disableDismiss={gravar.isPending}
    >
      {/* montado a cada abertura: a escolha começa do vínculo atual */}
      {props.open && props.usuario ? (
        <Corpo key={props.usuario.id} {...props} usuario={props.usuario} gravar={gravar} />
      ) : null}
    </Dialog>
  )
}

function Corpo({
  open,
  onOpenChange,
  usuario,
  vinculos,
  nomes,
  gravar
}: Props & {
  usuario: UsuarioComEmpresa
  gravar: ReturnType<typeof useVincularUsuarioSiga>
}): ReactNode {
  const atual = vinculos.find((v) => v.user_id === usuario.id) ?? null
  const peloSiga = atual?.origem === 'login'
  const lista = useUsuariosSiga(usuario.empresa_id, open && !peloSiga)
  const [escolha, setEscolha] = useState<string | null>(atual ? String(atual.externo_id) : null)
  const [erro, setErro] = useState<string | null>(null)

  /** Quem mais usa cada usuário do SIGA (fora este usuário). */
  const outros = useMemo(() => {
    const m = new Map<number, string[]>()
    for (const v of vinculos) {
      if (v.user_id === usuario.id) continue
      const lista = m.get(v.externo_id) ?? []
      lista.push(nomes.get(v.user_id) ?? v.externo_nome)
      m.set(v.externo_id, lista)
    }
    return m
  }, [vinculos, usuario.id, nomes])

  const opcoes = useMemo<OpcaoLista[]>(
    () =>
      (lista.data ?? []).map((u) => {
        const n = outros.get(u.id)?.length ?? 0
        const usado = n === 0 ? '' : n === 1 ? ' · usado por 1 conta' : ` · usado por ${n} contas`
        return { valor: String(u.id), rotulo: u.nome, dica: `${u.login}${usado}` }
      }),
    [lista.data, outros]
  )

  const compartilhado = escolha != null ? (outros.get(Number(escolha)) ?? []) : []

  const salvar = async (externo: number | null): Promise<void> => {
    if (!usuario.empresa_id) return
    setErro(null)
    try {
      await gravar.mutateAsync({
        empresa_id: usuario.empresa_id,
        user_id: usuario.id,
        externo_id: externo
      })
      toast.success(
        externo == null
          ? `${usuario.nome} não está mais ligado ao SIGA.`
          : `${usuario.nome} ligado ao usuário do SIGA.`
      )
      onOpenChange(false)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gravar o vínculo.')
    }
  }

  const mudou = escolha != null && escolha !== (atual ? String(atual.externo_id) : null)

  return (
    <>
      <DialogHeader>
        <DialogTitle>Usuário no SIGA</DialogTitle>
        <DialogDescription>{`${usuario.nome} · ${usuario.email}`}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <DialogErrorBanner message={erro} />
        {peloSiga && atual ? (
          <p className="text-sm text-text-muted">
            Este usuário entra no app de campo com o usuário <strong>{atual.externo_login}</strong>{' '}
            do SIGA. As obras dele são as dos projetos liberados para ele no SIGA; para tirar o
            acesso, desative o usuário.
          </p>
        ) : lista.isLoading ? (
          <Carregando />
        ) : lista.error ? (
          <p role="alert" className="text-sm text-danger">
            {lista.error.message}
          </p>
        ) : (
          <>
            <p className="text-sm text-text-muted">
              O que {usuario.nome} lançar em obra do SIGA é gravado lá com o nome deste usuário.
            </p>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-text-muted" aria-hidden>
                Usuário do SIGA
              </span>
              <ListaPesquisavel
                opcoes={opcoes}
                valor={escolha}
                aoEscolher={(o) => setEscolha(o.valor)}
                rotulo="Usuário do SIGA"
                placeholder="Escolha pelo nome ou pelo usuário"
              />
            </div>
            {atual && !atual.ativo ? (
              <p className="text-xs text-warn">
                O usuário ligado hoje ({atual.externo_nome}) está inativo no SIGA.
              </p>
            ) : null}
            {compartilhado.length > 0 ? (
              <p className="text-xs text-text-dim">
                Este usuário do SIGA também é usado por: {compartilhado.join('; ')}. O que todos
                lançarem vai para o SIGA com o nome dele.
              </p>
            ) : (
              <p className="text-xs text-text-dim">
                Um mesmo usuário do SIGA pode servir a várias contas daqui.
              </p>
            )}
          </>
        )}
      </DialogBody>
      <DialogFooter>
        {atual && !peloSiga ? (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-danger hover:bg-danger/10 hover:text-danger"
            disabled={gravar.isPending}
            onClick={() => void salvar(null)}
          >
            Desfazer o vínculo
          </Button>
        ) : null}
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
          {peloSiga ? 'Fechar' : 'Cancelar'}
        </Button>
        {!peloSiga ? (
          <Button
            type="button"
            variant="default"
            disabled={!mudou || gravar.isPending}
            title={!mudou ? 'Escolha o usuário do SIGA' : undefined}
            onClick={() => void salvar(Number(escolha))}
          >
            {gravar.isPending ? 'Gravando…' : 'Salvar'}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  )
}
