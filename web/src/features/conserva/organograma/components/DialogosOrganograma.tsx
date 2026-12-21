/** Os diálogos do organograma da conserva: equipe (com os fiscais e o login) e encarregado (com o login). */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useCapacidadesDoEscopo } from '@/features/integracoes/hooks'
import { rotuloPapel } from '@/lib/rotulos'
import type { ObraPermissao } from '@/types/gerencial'
import type { ObraContrato } from '@/types/conserva'
import type { EquipamentoObra, FrenteComServicos, ServicoConserva } from '../../hooks'
import {
  useSalvarEncarregadoConserva,
  useSalvarEquipeConserva,
  type EncarregadoOrg,
  type EquipeOrg,
  type Organograma
} from '../hooks'
import { ComposicaoTipo } from './ComposicaoTipo'

// ── Login do app ───────────────────────────────────────────────────────────────────────────────────────────

/** Quem já usa cada login na obra (para não ligar o mesmo login a dois). */
function donosDosLogins(org: Organograma): Map<string, string> {
  const m = new Map<string, string>()
  for (const e of org.encarregados) if (e.user_id) m.set(e.user_id, `encarregado ${e.nome}`)
  for (const q of org.equipes) if (q.user_id) m.set(q.user_id, `equipe ${q.nome}`)
  return m
}

function SelectLogin({
  valor,
  aoMudar,
  logins,
  org,
  proprio,
  ...aria
}: {
  valor: string
  aoMudar: (v: string) => void
  logins: ObraPermissao[]
  org: Organograma
  /** o user_id atual deste cadastro (não conta como "já usado") */
  proprio: string | null
  /** o id e os aria-* que o Campo põe no controle (o rótulo aponta para o select) */
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  'aria-required'?: boolean
}): ReactNode {
  const donos = donosDosLogins(org)
  const usuarios = logins
    .filter((p) => p.usuario && p.usuario.role !== 'cliente')
    .sort((a, b) => (a.usuario!.nome ?? '').localeCompare(b.usuario!.nome ?? ''))
  const conhecido = !valor || usuarios.some((p) => p.user_id === valor)
  return (
    <Select {...aria} value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">Sem login no app</option>
      {!conhecido ? <option value={valor}>Usuário sem acesso à obra</option> : null}
      {usuarios.map((p) => {
        const dono = p.user_id !== proprio ? donos.get(p.user_id) : undefined
        return (
          <option key={p.user_id} value={p.user_id} disabled={!!dono}>
            {p.usuario!.nome} · {rotuloPapel(p.usuario!.role)}
            {dono ? ` (já é de ${dono})` : ''}
          </option>
        )
      })}
    </Select>
  )
}

// ── Equipe ─────────────────────────────────────────────────────────────────────────────────────────────────

interface FiscalForm {
  id?: string
  nome: string
  telefone: string
  equipamento_id: string
}

export function EquipeDialog({
  obraId,
  equipe,
  encarregadoInicial,
  org,
  tipos,
  contratos,
  equipamentos,
  servicos,
  logins,
  onClose
}: {
  obraId: string
  equipe: EquipeOrg | null
  encarregadoInicial?: string | null
  org: Organograma
  tipos: FrenteComServicos[]
  contratos: ObraContrato[]
  equipamentos: EquipamentoObra[]
  servicos: ServicoConserva[]
  logins: ObraPermissao[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarEquipeConserva()
  const [nome, setNome] = useState(equipe?.nome ?? '')
  const [nomeTocado, setNomeTocado] = useState(!!equipe)
  const [frenteId, setFrenteId] = useState(equipe?.frente_id ?? '')
  const [encarregadoId, setEncarregadoId] = useState(
    equipe?.encarregado_id ?? encarregadoInicial ?? ''
  )
  const [contratoId, setContratoId] = useState(
    equipe?.contrato_id ??
      (contratos.filter((c) => c.ativo).length === 1 ? contratos.find((c) => c.ativo)!.id : '')
  )
  const [base, setBase] = useState(equipe?.base ?? '')
  const [grupoId, setGrupoId] = useState(equipe?.grupo_id ?? '')
  const [userId, setUserId] = useState(equipe?.user_id ?? '')
  const [ativo, setAtivo] = useState(equipe?.ativo ?? true)
  const [fiscais, setFiscais] = useState<FiscalForm[]>(() =>
    org.fiscais
      .filter((f) => equipe && f.equipe_id === equipe.id)
      .map((f) => ({
        id: f.id,
        nome: f.nome,
        telefone: f.telefone ?? '',
        equipamento_id: f.equipamento_id ?? ''
      }))
  )
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const tipo = tipos.find((t) => t.id === frenteId) ?? null
  const recursos = org.recursos.filter((r) => r.frente_id === frenteId)
  // equipes em grupo (capacidade): o grupo é uma equipe do mesmo tipo que não está em outro grupo; um nível só
  const comGrupo = !!useCapacidadesDoEscopo()?.equipes_em_grupo
  const membros = equipe ? org.equipes.filter((q) => q.grupo_id === equipe.id) : []
  const opcoesGrupo = org.equipes.filter(
    (q) =>
      q.id !== equipe?.id &&
      !q.grupo_id &&
      (q.ativo || q.id === equipe?.grupo_id) &&
      (!frenteId || q.frente_id === frenteId)
  )

  // nome sugerido: o tipo e o próximo número livre desse tipo
  const sugerido = useMemo(() => {
    if (!tipo) return ''
    const usados = new Set(org.equipes.map((q) => q.nome.toLowerCase()))
    for (let n = 1; n < 100; n++) {
      const s = `${tipo.nome} ${String(n).padStart(2, '0')}`
      if (!usados.has(s.toLowerCase())) return s
    }
    return tipo.nome
  }, [tipo, org.equipes])
  const nomeFinal = nomeTocado ? nome : nome || sugerido

  const erros: Record<string, string> = {}
  if (!nomeFinal.trim()) erros.nome = 'Informe o nome da equipe.'
  if (!frenteId) erros.tipo = 'Escolha o tipo de equipe: ele traz o pacote de serviços.'
  if (!encarregadoId) erros.encarregado = 'Escolha o encarregado da equipe.'
  if (!contratoId) erros.contrato = 'Escolha o contrato da equipe.'
  if (comGrupo && grupoId && !opcoesGrupo.some((q) => q.id === grupoId))
    erros.grupo = 'O grupo precisa ser uma equipe do mesmo tipo, fora de outro grupo.'
  fiscais.forEach((f, i) => {
    if (!f.nome.trim()) erros[`fiscal_${i}`] = 'Informe o nome do fiscal.'
  })
  const e = (k: string): string | undefined => (tentou ? erros[k] : undefined)

  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (Object.keys(erros).length) return
    salvar.mutate(
      {
        obra_id: obraId,
        equipe: {
          id: equipe?.id,
          nome: nomeFinal.trim(),
          frente_id: frenteId || null,
          contrato_id: contratoId || null,
          encarregado_id: encarregadoId || null,
          base: base.trim() || null,
          user_id: userId || null,
          ...(comGrupo ? { grupo_id: grupoId || null } : {}),
          ativo,
          fiscais: fiscais.map((f) => ({
            id: f.id,
            nome: f.nome.trim(),
            telefone: f.telefone.trim() || null,
            equipamento_id: f.equipamento_id || null
          }))
        }
      },
      {
        onSuccess: () => {
          toast.success(equipe ? 'Equipe salva.' : 'Equipe criada.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar a equipe. ${er.message}`)
      }
    )
  }

  const encarregados = org.encarregados.filter((x) => x.ativo || x.id === equipe?.encarregado_id)
  const equipamentosLivres = equipamentos.filter((x) => x.ativo)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate className="flex max-h-[88vh] flex-col">
        <DialogHeader>
          <DialogTitle>{equipe ? `Equipe ${equipe.nome}` : 'Nova equipe'}</DialogTitle>
          <DialogDescription>
            A equipe já nasce com o tipo (o pacote de serviços), o encarregado e o contrato. O
            fiscal entra no app com o login da equipe e vê só o que é dela.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-3 overflow-y-auto">
          <DialogErrorBanner message={erro} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="Tipo de equipe" obrigatorio erro={e('tipo')}>
              <Select
                value={frenteId}
                onChange={(x) => setFrenteId(x.target.value)}
                data-foco-inicial=""
              >
                <option value="">Escolha…</option>
                {tipos
                  .filter((t) => t.ativa || t.id === equipe?.frente_id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nome}
                    </option>
                  ))}
              </Select>
            </Campo>
            <Campo
              rotulo="Nome"
              obrigatorio
              erro={e('nome')}
              dica="O tipo e o número (ex.: Roçada manual 02)."
            >
              <Input
                value={nomeFinal}
                onChange={(x) => {
                  setNomeTocado(true)
                  setNome(x.target.value)
                }}
                placeholder="Ex.: Roçada manual 02"
              />
            </Campo>
            <Campo rotulo="Encarregado" obrigatorio erro={e('encarregado')}>
              <Select value={encarregadoId} onChange={(x) => setEncarregadoId(x.target.value)}>
                <option value="">Escolha…</option>
                {encarregados.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome}
                  </option>
                ))}
              </Select>
            </Campo>
            <Campo rotulo="Contrato" obrigatorio erro={e('contrato')}>
              <Select value={contratoId} onChange={(x) => setContratoId(x.target.value)}>
                <option value="">Escolha…</option>
                {contratos
                  .filter((c) => c.ativo || c.id === equipe?.contrato_id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numero}
                      {c.nome ? ` · ${c.nome}` : ''}
                    </option>
                  ))}
              </Select>
            </Campo>
            <Campo rotulo="Base" dica="A cidade ou o canteiro de apoio da equipe.">
              <Input
                value={base}
                onChange={(x) => setBase(x.target.value)}
                placeholder="Ex.: Santa Helena"
              />
            </Campo>
            {comGrupo ? (
              <Campo
                rotulo="Faz parte do grupo"
                erro={e('grupo')}
                dica={
                  membros.length
                    ? `É o grupo de ${membros.map((q) => q.nome).join(', ')}: não entra em outro grupo.`
                    : 'O que for programado ou distribuído para o grupo aparece também no app desta equipe.'
                }
              >
                <Select
                  value={grupoId}
                  onChange={(x) => setGrupoId(x.target.value)}
                  disabled={membros.length > 0}
                >
                  <option value="">Nenhum</option>
                  {opcoesGrupo.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.nome}
                    </option>
                  ))}
                </Select>
              </Campo>
            ) : null}
            <Campo
              rotulo="Login no app de campo"
              dica="Usuário com acesso à obra (Gerencial › Usuários). Quem entra com ele vê só esta equipe."
            >
              <SelectLogin
                valor={userId}
                aoMudar={setUserId}
                logins={logins}
                org={org}
                proprio={equipe?.user_id ?? null}
              />
            </Campo>
          </div>

          <fieldset className="rounded border border-border">
            <legend className="px-2 text-sm font-medium text-text">Fiscais</legend>
            {fiscais.length === 0 ? (
              <p className="px-3 pb-2 text-sm text-text-muted">
                Nenhum fiscal. Inclua um por pessoa; na equipe com equipamento, o equipamento de
                cada um.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {fiscais.map((f, i) => (
                  <li
                    key={f.id ?? `novo-${i}`}
                    className="grid grid-cols-1 items-start gap-2 px-3 py-2 sm:grid-cols-[1fr_10rem_10rem_auto]"
                  >
                    <Campo rotulo={`Fiscal ${i + 1}`} obrigatorio erro={e(`fiscal_${i}`)}>
                      <Input
                        value={f.nome}
                        onChange={(x) =>
                          setFiscais((l) =>
                            l.map((y, j) => (j === i ? { ...y, nome: x.target.value } : y))
                          )
                        }
                        placeholder="Nome"
                      />
                    </Campo>
                    <Campo rotulo="Telefone">
                      <Input
                        mascara="telefone"
                        value={f.telefone}
                        onChange={(x) =>
                          setFiscais((l) =>
                            l.map((y, j) => (j === i ? { ...y, telefone: x.target.value } : y))
                          )
                        }
                        placeholder="(00) 00000-0000"
                      />
                    </Campo>
                    <Campo rotulo="Equipamento">
                      <Select
                        value={f.equipamento_id}
                        onChange={(x) =>
                          setFiscais((l) =>
                            l.map((y, j) =>
                              j === i ? { ...y, equipamento_id: x.target.value } : y
                            )
                          )
                        }
                      >
                        <option value="">Nenhum</option>
                        {equipamentosLivres.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.apelido}
                          </option>
                        ))}
                      </Select>
                    </Campo>
                    <IconButton
                      size="sm"
                      variant="danger"
                      aria-label={`Tirar o fiscal ${f.nome || i + 1}`}
                      className="mt-6"
                      onClick={() => setFiscais((l) => l.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            <div className="px-3 pb-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setFiscais((l) => [...l, { nome: '', telefone: '', equipamento_id: '' }])
                }
              >
                <Plus size={12} /> Fiscal
              </Button>
            </div>
          </fieldset>

          {tipo ? <ComposicaoTipo tipo={tipo} recursos={recursos} servicos={servicos} /> : null}

          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={ativo}
              onChange={(x) => setAtivo(x.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Equipe ativa
          </label>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar equipe'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

// ── Encarregado ────────────────────────────────────────────────────────────────────────────────────────────

export function EncarregadoOrgDialog({
  obraId,
  encarregado,
  org,
  logins,
  onClose
}: {
  obraId: string
  encarregado: EncarregadoOrg | null
  org: Organograma
  logins: ObraPermissao[]
  onClose: () => void
}): ReactNode {
  const salvar = useSalvarEncarregadoConserva()
  const [nome, setNome] = useState(encarregado?.nome ?? '')
  const [apelido, setApelido] = useState(encarregado?.apelido ?? '')
  const [telefone, setTelefone] = useState(encarregado?.telefone ?? '')
  const [userId, setUserId] = useState(encarregado?.user_id ?? '')
  const [ativo, setAtivo] = useState(encarregado?.ativo ?? true)
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const equipes = org.equipes.filter(
    (q) => encarregado && q.encarregado_id === encarregado.id && q.ativo
  )
  const erroNome = tentou && !nome.trim() ? 'Informe o nome do encarregado.' : undefined
  const erroAtivo =
    tentou && !ativo && equipes.length
      ? `Passe as ${equipes.length} equipes dele para outro encarregado antes de desativar.`
      : undefined

  const enviar = (ev: FormEvent): void => {
    ev.preventDefault()
    setTentou(true)
    setErro(null)
    if (!nome.trim() || (!ativo && equipes.length)) return
    salvar.mutate(
      {
        id: encarregado?.id,
        obra_id: obraId,
        nome: nome.trim(),
        apelido: apelido.trim() || null,
        telefone: telefone.trim() || null,
        ativo,
        user_id: userId || null
      },
      {
        onSuccess: () => {
          toast.success(encarregado ? 'Encarregado salvo.' : 'Encarregado criado.')
          onClose()
        },
        onError: (er) => setErro(`Não foi possível salvar o encarregado. ${er.message}`)
      }
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="md" disableDismiss={salvar.isPending}>
      <form onSubmit={enviar} noValidate>
        <DialogHeader>
          <DialogTitle>
            {encarregado ? `Encarregado ${encarregado.nome}` : 'Novo encarregado'}
          </DialogTitle>
          <DialogDescription>
            O encarregado vê no app as demandas e a programação de todas as equipes dele.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erro} />
          <Campo rotulo="Nome" obrigatorio erro={erroNome}>
            <Input value={nome} onChange={(x) => setNome(x.target.value)} data-foco-inicial="" />
          </Campo>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo rotulo="Apelido">
              <Input value={apelido} onChange={(x) => setApelido(x.target.value)} />
            </Campo>
            <Campo rotulo="Telefone">
              <Input
                mascara="telefone"
                value={telefone}
                onChange={(x) => setTelefone(x.target.value)}
                placeholder="(00) 00000-0000"
              />
            </Campo>
          </div>
          <Campo
            rotulo="Login no app de campo"
            dica="Usuário com acesso à obra (Gerencial › Usuários). Quem entra com ele vê as equipes deste encarregado."
          >
            <SelectLogin
              valor={userId}
              aoMudar={setUserId}
              logins={logins}
              org={org}
              proprio={encarregado?.user_id ?? null}
            />
          </Campo>
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={ativo}
                onChange={(x) => setAtivo(x.target.checked)}
                aria-invalid={erroAtivo ? true : undefined}
                aria-describedby={erroAtivo ? 'encarregado-ativo-erro' : undefined}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Encarregado ativo
            </label>
            {erroAtivo ? (
              <span
                id="encarregado-ativo-erro"
                role="alert"
                className="text-xs font-medium text-danger"
              >
                {erroAtivo}
              </span>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar encarregado'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
