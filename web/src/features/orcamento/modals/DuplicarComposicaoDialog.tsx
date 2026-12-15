import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Copy, LibraryBig } from 'lucide-react'
import {
  Dialog,
  DialogBody,
  DialogErrorBanner,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Campo } from '@/components/ui/campo'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ListaPesquisavel, type OpcaoLista } from '@/components/ui/lista-pesquisavel'
import { navigateActiveTab } from '@/app/navigateActiveTab'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { contar } from '@/lib/rotulos'
import { useServicos } from '../hooks/servicos'
import {
  CODIGO_COMPOSICAO_RE,
  NOME_BIBLIOTECA,
  useBibliotecaId,
  useCopiarComposicao,
  useGarantirBiblioteca,
  usePodeEditarBiblioteca
} from '../hooks/biblioteca'
import { proximoCodigoLivre } from '../lib/codigo-livre'
import { detalheDoErro } from '../lib/erro'

/** Valor da opção "Biblioteca de equipes" antes de a biblioteca existir (o administrador cria ao enviar). */
const BIBLIOTECA_NOVA = '__biblioteca__'

export interface ComposicaoParaCopiar {
  servico_id: string
  codigo: string
  nome: string
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  composicao: ComposicaoParaCopiar
  /** "Enviar para a biblioteca": abre com a biblioteca como destino. */
  paraBiblioteca?: boolean
}

type CampoComErro = 'destino' | 'codigo' | 'nome'

/**
 * Duplicar composição (0117): na mesma obra, com outro código; em outra obra da empresa ou na biblioteca de equipes,
 * com o mesmo código se estiver livre. Os insumos vão junto: no destino, o recurso com o mesmo código fica com o
 * preço de lá, e o que falta é criado com o preço desta obra.
 */
export function DuplicarComposicaoDialog({
  open,
  onOpenChange,
  composicao,
  paraBiblioteca
}: Props): ReactNode {
  const scope = useCurrentScope()
  const obraId = scope.obraId
  const biblioteca = useBibliotecaId()
  const podeBiblioteca = usePodeEditarBiblioteca()
  const garantirBiblioteca = useGarantirBiblioteca()
  const copiar = useCopiarComposicao()

  // montado só aberto (quem abre cuida disso): o estado nasce da composição de origem
  const destinoBiblioteca = biblioteca.id ?? BIBLIOTECA_NOVA
  const [destinoEscolhido, setDestino] = useState<string | null>(
    paraBiblioteca ? destinoBiblioteca : obraId
  )
  const [codigoDigitado, setCodigoDigitado] = useState<string | null>(null)
  const [nome, setNome] = useState(composicao.nome)
  const [tentou, setTentou] = useState(false)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  // a biblioteca pode terminar de carregar depois de abrir: o destino "biblioteca nova" passa a ser ela
  const destino =
    destinoEscolhido === BIBLIOTECA_NOVA && biblioteca.id ? biblioteca.id : destinoEscolhido
  const destinoReal = destino === BIBLIOTECA_NOVA ? null : destino
  const { data: servicosDestino = [], isLoading: carregandoDestino } = useServicos(
    open ? destinoReal : null
  )
  const codigosDestino = useMemo(
    () => new Set(servicosDestino.map((s) => s.codigo)),
    [servicosDestino]
  )

  // enquanto a pessoa não mexe no código, ele segue o destino: o mesmo, se livre; senão, o próximo livre
  const codigo =
    codigoDigitado ?? proximoCodigoLivre(composicao.codigo, codigosDestino) ?? composicao.codigo

  const opcoes = useMemo<OpcaoLista[]>(() => {
    const lista: OpcaoLista[] = []
    if (obraId) {
      lista.push({
        valor: obraId,
        rotulo: scope.ehBiblioteca ? `${NOME_BIBLIOTECA} (aqui mesmo)` : 'Esta obra',
        dica: scope.ehBiblioteca ? undefined : scope.obra?.nome
      })
    }
    if (podeBiblioteca && !scope.ehBiblioteca) {
      lista.push({
        valor: destinoBiblioteca,
        rotulo: NOME_BIBLIOTECA,
        dica: 'equipes padrão da empresa'
      })
    }
    for (const o of scope.obrasNaEmpresa) {
      if (o.id === obraId) continue
      lista.push({ valor: o.id, rotulo: o.nome, dica: o.codigo, busca: o.codigo })
    }
    return lista
  }, [
    obraId,
    scope.ehBiblioteca,
    scope.obra?.nome,
    scope.obrasNaEmpresa,
    podeBiblioteca,
    destinoBiblioteca
  ])

  const ehBibliotecaDestino = destino === destinoBiblioteca && !scope.ehBiblioteca
  const mesmaObra = destino === obraId
  const codigoTrim = codigo.trim()
  const erros: Partial<Record<CampoComErro, string>> = {}
  if (!destino) erros.destino = 'Escolha para onde vai a cópia.'
  if (!codigoTrim) erros.codigo = 'Informe o código da composição no destino.'
  else if (!CODIGO_COMPOSICAO_RE.test(codigoTrim))
    erros.codigo =
      'Use algarismos e pontos, de 1 a 3 por nível (ex.: 02.03.05), ou IMP- e o número.'
  else if (destinoReal && codigosDestino.has(codigoTrim))
    erros.codigo = mesmaObra
      ? 'Este código já existe nesta obra. Na mesma obra, a cópia precisa de outro código.'
      : 'Este código já existe no destino. Escolha outro.'
  if (nome.trim().length < 2) erros.nome = 'Informe o nome da composição.'
  const erro = (c: CampoComErro): string | undefined => (tentou ? erros[c] : undefined)

  const gravando = copiar.isPending || garantirBiblioteca.isPending
  const sujo = codigoDigitado !== null || nome.trim() !== composicao.nome

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    setErroGeral(null)
    if (Object.keys(erros).length > 0) {
      setTentou(true)
      const form = e.currentTarget
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus()
      )
      return
    }
    try {
      let alvo = destinoReal
      if (destino === BIBLIOTECA_NOVA) {
        alvo = await garantirBiblioteca.mutateAsync()
        if (!alvo) {
          setErroGeral('A empresa ainda não tem biblioteca de equipes.')
          return
        }
      }
      const feito = await copiar.mutateAsync({
        servico_id: composicao.servico_id,
        obra_destino: alvo!,
        codigo: codigoTrim,
        nome: nome.trim()
      })
      const ondeFoi = mesmaObra
        ? 'nesta obra'
        : ehBibliotecaDestino
          ? 'na biblioteca de equipes'
          : `na obra ${opcoes.find((o) => o.valor === destino)?.rotulo ?? ''}`.trim()
      const extra =
        feito.recursos_criados > 0
          ? ` ${contar(feito.recursos_criados, 'recurso novo criado', 'recursos novos criados')} no destino.`
          : ''
      toast.success(`Composição ${feito.codigo} criada ${ondeFoi}.${extra}`, {
        action: mesmaObra
          ? {
              label: 'Abrir',
              onClick: () => navigateActiveTab(`/orcamento/composicoes/${feito.cpu_id}`)
            }
          : undefined
      })
      for (const a of feito.avisos ?? []) toast.info(a.msg)
      onOpenChange(false)
    } catch (err) {
      setErroGeral(
        `Não foi possível copiar a composição. ${detalheDoErro(err) ?? 'Tente de novo.'}`
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md" disableDismiss={gravando} sujo={sujo}>
      <form onSubmit={onSubmit} noValidate>
        <DialogHeader>
          <DialogTitle>
            {paraBiblioteca ? 'Enviar para a biblioteca' : 'Duplicar composição'}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <DialogErrorBanner message={erroGeral} />
          <p className="text-sm text-text-muted">
            De <strong className="font-semibold text-text">{composicao.codigo}</strong> ·{' '}
            {composicao.nome}
          </p>

          <Campo
            rotulo="Destino"
            obrigatorio
            erro={erro('destino')}
            dica="Para outra obra, você precisa poder editar o orçamento dela."
          >
            <ListaPesquisavel
              rotulo="Destino"
              opcoes={opcoes}
              valor={destino}
              aoEscolher={(o) => setDestino(o.valor)}
              placeholder="Escolha a obra…"
            />
          </Campo>

          <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-3">
            <Campo
              rotulo="Código no destino"
              obrigatorio
              erro={erro('codigo')}
              dica={
                destino === BIBLIOTECA_NOVA
                  ? 'A biblioteca será criada agora.'
                  : carregandoDestino
                    ? 'Conferindo os códigos do destino…'
                    : codigoDigitado === null && codigo !== composicao.codigo
                      ? `${composicao.codigo} já existe no destino.`
                      : undefined
              }
            >
              <Input
                value={codigo}
                onChange={(e) => setCodigoDigitado(e.target.value)}
                autoComplete="off"
                className="tabular"
                data-foco-inicial=""
              />
            </Campo>
            <Campo rotulo="Nome" obrigatorio erro={erro('nome')}>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="off" />
            </Campo>
          </div>

          <p className="text-sm text-text-muted">
            Os insumos vão junto. No destino, o recurso com o mesmo código fica com o preço de lá; o
            que faltar é criado com o preço desta {scope.ehBiblioteca ? 'biblioteca' : 'obra'}.
            Depois de copiada, a composição é independente da original.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={gravando}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={gravando}>
            {ehBibliotecaDestino ? (
              <LibraryBig size={14} aria-hidden />
            ) : (
              <Copy size={14} aria-hidden />
            )}
            {gravando ? 'Copiando…' : ehBibliotecaDestino ? 'Enviar para a biblioteca' : 'Duplicar'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
