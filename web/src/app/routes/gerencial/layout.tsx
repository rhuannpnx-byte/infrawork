import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Copy, ImageUp, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/PageHeader'
import { RequireRole } from '@/components/layout/RequireRole'
import { Button } from '@/components/ui/button'
import { Campo } from '@/components/ui/campo'
import { Carregando, ErroConsulta, Vazio } from '@/components/ui/estado'
import { Input } from '@/components/ui/input'
import { Secao } from '@/components/ui/secao'
import { useConfirm } from '@/components/modals/ConfirmDialog'
import { useCurrentScope } from '@/hooks/useCurrentScope'
import { formatDateTimeShort } from '@/lib/format/date'
import {
  ACENTO_PADRAO,
  FUNDOS,
  TINTAS,
  oklchCss,
  oklchParaHex,
  tonsDaMarca,
  type TonsTema
} from '@/lib/marca/cores'
import {
  linkDoAppDeCampo,
  linkDoSistema,
  urlDaImagem,
  useEmpresaComLink,
  useMarcaEmpresa,
  useRemoverMarca,
  useSalvarMarca,
  type EmpresaComLink,
  type FonteImagem,
  type MarcaEmpresa
} from '@/features/gerencial/layout/hooks'
import {
  ARQUIVOS,
  TIPOS_ACEITOS,
  carregarImagem,
  conferirArquivo,
  previaDoIcone
} from '@/features/gerencial/layout/imagens'
import { cn } from '@/lib/utils'
import { useAlteracaoNaoSalva } from '@/hooks/useAlteracaoNaoSalva'

/**
 * Layout da empresa: cor predominante, logo, ícone e nome que os usuários dela veem no sistema web e no app de
 * campo (aba do navegador, tela de entrada, ícone do celular). Só o administrador da empresa altera; sem nada
 * gravado vale o padrão do sistema.
 */
export function GerencialLayoutPage(): ReactNode {
  return (
    <RequireRole allow={['god', 'adm']} pageTitle="Layout">
      <Inner />
    </RequireRole>
  )
}

function Inner(): ReactNode {
  const empresaId = useCurrentScope().empresaId
  const empresa = useEmpresaComLink(empresaId)
  const marca = useMarcaEmpresa(empresaId)

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Layout"
        subtitle="Cor, logo, ícone e nome que os usuários da empresa veem no sistema e no app de campo."
      />
      <div className="flex-1 overflow-auto p-5">
        {!empresaId ? (
          <Vazio>Escolha a empresa no alto da tela para ver o layout dela.</Vazio>
        ) : empresa.isLoading || marca.isLoading ? (
          <Carregando />
        ) : empresa.error || marca.error || !empresa.data ? (
          <ErroConsulta
            erro={empresa.error ?? marca.error}
            oQue="o layout da empresa"
            aoTentar={() => {
              void empresa.refetch()
              void marca.refetch()
            }}
          />
        ) : (
          <Formulario
            key={`${empresaId}:${marca.data?.versao ?? 'padrao'}`}
            empresa={empresa.data}
            marca={marca.data ?? null}
          />
        )}
      </div>
    </div>
  )
}

const COR_PADRAO = oklchParaHex(ACENTO_PADRAO)
const HEX = /^#[0-9a-f]{6}$/

type Vaga = 'logo' | 'logo_escuro' | 'icone'

const VAGAS: Array<{ vaga: Vaga; rotulo: string; dica: string; arquivo: string }> = [
  {
    vaga: 'logo',
    rotulo: 'Logo',
    dica: 'De preferência com fundo transparente. Aparece na tela de entrada e no app.',
    arquivo: ARQUIVOS.logo
  },
  {
    vaga: 'logo_escuro',
    rotulo: 'Logo para o tema escuro',
    dica: 'Opcional: a versão clara da logo, para fundo escuro. Sem ela, o tema escuro usa a logo acima.',
    arquivo: ARQUIVOS.logoEscuro
  },
  {
    vaga: 'icone',
    rotulo: 'Ícone',
    dica: 'Quadrado. Vai para a tela de início do celular e para a aba do navegador. Sem ele, o ícone sai da logo ou das iniciais do nome.',
    arquivo: ARQUIVOS.icone
  }
]

function nomeCurtoInicial(nome: string): string {
  const primeira = nome.trim().split(/\s+/)[0] ?? ''
  return primeira.slice(0, 12)
}

/** imagem de uma vaga na tela: a escolhida agora leva o endereço local criado na escolha, para a prévia */
type Fonte =
  Exclude<FonteImagem, { tipo: 'arquivo' }> | { tipo: 'arquivo'; arquivo: File; url: string }

function soltar(f: Fonte | undefined): void {
  if (f?.tipo === 'arquivo') URL.revokeObjectURL(f.url)
}

function fonteInicial(marca: MarcaEmpresa | null, vaga: Vaga): Fonte {
  return marca?.[vaga] ? { tipo: 'atual' } : { tipo: 'nenhuma' }
}

function Formulario({
  empresa,
  marca
}: {
  empresa: EmpresaComLink
  marca: MarcaEmpresa | null
}): ReactNode {
  const salvar = useSalvarMarca()
  const remover = useRemoverMarca()
  const confirm = useConfirm()

  const [nome, setNome] = useState(marca?.nome ?? empresa.nome.slice(0, 40))
  const [nomeCurto, setNomeCurto] = useState(marca?.nome_curto ?? nomeCurtoInicial(empresa.nome))
  const [cor, setCor] = useState(marca?.cor ?? COR_PADRAO)
  const [fontes, setFontes] = useState<Record<Vaga, Fonte>>({
    logo: fonteInicial(marca, 'logo'),
    logo_escuro: fonteInicial(marca, 'logo_escuro'),
    icone: fonteInicial(marca, 'icone')
  })
  const [tentou, setTentou] = useState(false)
  // ao sair da tela, solta os endereços locais das imagens escolhidas e não gravadas
  const fontesVivas = useRef(fontes)
  useEffect(() => {
    fontesVivas.current = fontes
  }, [fontes])
  useEffect(
    () => () => {
      Object.values(fontesVivas.current).forEach(soltar)
    },
    []
  )
  const trocarFonte = (vaga: Vaga, nova: Fonte): void => {
    soltar(fontes[vaga])
    setFontes((f) => ({ ...f, [vaga]: nova }))
  }

  const corValida = HEX.test(cor.toLowerCase())
  const erros = {
    nome: !nome.trim() ? 'Informe o nome.' : null,
    nomeCurto: !nomeCurto.trim() ? 'Informe o nome do ícone.' : null,
    cor: corValida ? null : 'Use o formato #rrggbb (ex.: a cor copiada do manual da marca).'
  }
  const valido = !erros.nome && !erros.nomeCurto && !erros.cor
  const tons = useMemo(() => (corValida ? tonsDaMarca(cor) : null), [cor, corValida])

  // endereço de cada imagem para mostrar (a gravada ou a escolhida agora)
  const urls = urlsDasImagens(fontes, marca)
  const imagemIcone = useImagem(urls.icone ?? urls.logo)
  const iconePrevia = useMemo(
    () => (corValida ? previaDoIcone(imagemIcone, cor, nomeCurto || nome) : null),
    [imagemIcone, cor, corValida, nomeCurto, nome]
  )

  const ocupado = salvar.isPending || remover.isPending
  // algo mudou em relação ao gravado (ou ao padrão sugerido, na primeira vez)
  const sujo =
    nome !== (marca?.nome ?? empresa.nome.slice(0, 40)) ||
    nomeCurto !== (marca?.nome_curto ?? nomeCurtoInicial(empresa.nome)) ||
    cor.toLowerCase() !== (marca?.cor ?? COR_PADRAO).toLowerCase() ||
    (Object.keys(fontes) as Vaga[]).some((v) => fontes[v].tipo !== fonteInicial(marca, v).tipo)
  useAlteracaoNaoSalva(sujo, 'o layout da empresa')

  const aoSalvar = (): void => {
    setTentou(true)
    if (!valido) return
    salvar.mutate(
      {
        empresa_id: empresa.id,
        nome: nome.trim(),
        nome_curto: nomeCurto.trim(),
        cor: cor.toLowerCase(),
        logo: fontes.logo,
        logo_escuro: fontes.logo_escuro,
        icone: fontes.icone,
        anterior: marca
      },
      {
        onSuccess: () =>
          void toast.success(
            'Layout salvo. Os usuários da empresa veem na próxima vez que abrirem o sistema ou o app com internet.'
          )
      }
    )
  }

  const aoVoltarAoPadrao = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Voltar ao layout padrão?',
      description:
        'A cor, as imagens e o nome da empresa saem. Os usuários voltam a ver o padrão do sistema na próxima vez que abrirem com internet. O link da empresa continua o mesmo.',
      confirmLabel: 'Voltar ao padrão',
      variant: 'danger'
    })
    if (!ok) return
    remover.mutate(
      { empresa_id: empresa.id, anterior: marca },
      { onSuccess: () => void toast.success('Layout padrão restaurado.') }
    )
  }

  const motivoSalvar = ocupado
    ? 'Aguarde: gravando.'
    : !valido && tentou
      ? 'Corrija os campos marcados.'
      : undefined

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        <Secao
          titulo="Nome do sistema"
          nota="Com layout gravado, o nome padrão do sistema não aparece mais para os usuários da empresa."
        >
          <div className="grid gap-4 px-4 pb-4 sm:grid-cols-[minmax(0,1fr)_220px]">
            <Campo
              rotulo="Nome"
              obrigatorio
              erro={tentou ? erros.nome : null}
              dica="Fica no lugar do nome padrão em tudo: aba do navegador, tela de entrada, app de campo, planilhas e PDFs."
            >
              <Input value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} />
            </Campo>
            <Campo
              rotulo="Nome no ícone do celular"
              obrigatorio
              erro={tentou ? erros.nomeCurto : null}
              dica="Até 12 letras, embaixo do ícone."
            >
              <Input
                value={nomeCurto}
                maxLength={12}
                onChange={(e) => setNomeCurto(e.target.value)}
              />
            </Campo>
          </div>
        </Secao>

        <Secao titulo="Cor predominante">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 pb-4">
            <div className="flex min-w-0 max-w-lg flex-1 basis-64 items-start gap-3">
              <input
                type="color"
                aria-label="Escolher a cor no seletor"
                title="Escolher no seletor"
                value={corValida ? cor.toLowerCase() : COR_PADRAO}
                onChange={(e) => setCor(e.target.value)}
                className="mt-6 h-8 w-12 shrink-0 cursor-pointer rounded border border-border-strong bg-bg-panel p-0.5"
              />
              <Campo
                rotulo="Cor"
                obrigatorio
                erro={erros.cor}
                dica={
                  tons && (tons.ajustada.claro || tons.ajustada.escuro)
                    ? `Para o texto ser lido, ela fica ${[
                        tons.ajustada.claro ? 'mais escura no tema claro' : null,
                        tons.ajustada.escuro ? 'mais clara no tema escuro' : null
                      ]
                        .filter(Boolean)
                        .join(' e ')}, como na prévia.`
                    : 'Botões, links, item escolhido no menu e a série principal dos gráficos.'
                }
                className="min-w-0 flex-1"
              >
                <Input
                  value={cor}
                  maxLength={7}
                  spellCheck={false}
                  className="font-mono"
                  onChange={(e) => {
                    const v = e.target.value.trim()
                    setCor(v.startsWith('#') ? v : `#${v}`)
                  }}
                />
              </Campo>
            </div>
            {cor.toLowerCase() !== COR_PADRAO ? (
              <Button
                variant="ghost"
                size="sm"
                className="sm:mt-6"
                onClick={() => setCor(COR_PADRAO)}
              >
                <RotateCcw size={13} aria-hidden /> Cor padrão
              </Button>
            ) : null}
          </div>
        </Secao>

        <Secao titulo="Imagens" nota="PNG, JPG, WebP ou SVG, até 5 MB.">
          <div className="divide-y divide-border px-4 pb-2">
            {VAGAS.map((v) => (
              <VagaImagem
                key={v.vaga}
                rotulo={v.rotulo}
                dica={v.dica}
                url={urls[v.vaga]}
                quadrada={v.vaga === 'icone'}
                escura={v.vaga === 'logo_escuro'}
                desabilitado={ocupado}
                onEscolher={(arquivo) =>
                  trocarFonte(v.vaga, {
                    tipo: 'arquivo',
                    arquivo,
                    url: URL.createObjectURL(arquivo)
                  })
                }
                onTirar={() => trocarFonte(v.vaga, { tipo: 'nenhuma' })}
              />
            ))}
          </div>
        </Secao>

        <LinkDaEmpresa slug={empresa.slug} />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-xs leading-relaxed text-text-muted">
            Vale para os usuários desta empresa na próxima vez que abrirem o sistema ou o app com
            internet; até lá fica a cópia guardada no aparelho. No Android o ícone do app instalado
            se atualiza sozinho (o celular pode pedir confirmação). No iPhone, para trocar o ícone,
            remova o app da tela de início e adicione de novo pelo link da empresa.
            {marca ? <> Última alteração em {formatDateTimeShort(marca.updated_at)}.</> : null}
          </p>
          <div className="flex items-center gap-2">
            {marca ? (
              <Button
                variant="secondary"
                disabled={ocupado}
                title={ocupado ? 'Aguarde: gravando.' : undefined}
                onClick={() => void aoVoltarAoPadrao()}
              >
                Voltar ao padrão
              </Button>
            ) : null}
            <Button disabled={ocupado} title={motivoSalvar} onClick={aoSalvar}>
              {salvar.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
        </div>
      </div>

      <aside className="min-w-0 space-y-5 xl:sticky xl:top-0 xl:self-start" aria-label="Prévia">
        <Secao titulo="Prévia">
          <div className="space-y-4 px-4 pb-4">
            {tons ? (
              <>
                <PreviaTema
                  rotulo="Tema claro"
                  tons={tons.claro}
                  fundo={oklchCss(FUNDOS.painelClaro)}
                  tinta={oklchCss(TINTAS.claro)}
                  nome={nome || empresa.nome}
                  icone={iconePrevia}
                  logo={urls.logo}
                />
                <PreviaTema
                  rotulo="Tema escuro"
                  tons={tons.escuro}
                  fundo={oklchCss(FUNDOS.painelEscuro)}
                  tinta={oklchCss(TINTAS.escuro)}
                  nome={nome || empresa.nome}
                  icone={iconePrevia}
                  logo={urls.logo_escuro ?? urls.logo}
                />
              </>
            ) : (
              <p className="text-sm text-text-muted">Informe uma cor válida para ver a prévia.</p>
            )}
            <PreviaCelular
              icone={iconePrevia}
              nome={nomeCurto || nome}
              nomeAba={nome || empresa.nome}
            />
          </div>
        </Secao>
      </aside>
    </div>
  )
}

function urlsDasImagens(
  fontes: Record<Vaga, Fonte>,
  marca: MarcaEmpresa | null
): Record<Vaga, string | null> {
  const resolver = (vaga: Vaga, arquivo: string): string | null => {
    const f = fontes[vaga]
    if (f.tipo === 'arquivo') return f.url
    if (f.tipo === 'atual' && marca) return urlDaImagem(marca.empresa_id, marca.versao, arquivo)
    return null
  }
  return {
    logo: resolver('logo', ARQUIVOS.logo),
    logo_escuro: resolver('logo_escuro', ARQUIVOS.logoEscuro),
    icone: resolver('icone', ARQUIVOS.icone)
  }
}

function useImagem(url: string | null): HTMLImageElement | null {
  const [carregada, setCarregada] = useState<{ url: string; img: HTMLImageElement | null } | null>(
    null
  )
  useEffect(() => {
    if (!url) return
    let vivo = true
    carregarImagem(url)
      .then((img) => vivo && setCarregada({ url, img }))
      .catch(() => vivo && setCarregada({ url, img: null }))
    return () => {
      vivo = false
    }
  }, [url])
  return url && carregada?.url === url ? carregada.img : null
}

function VagaImagem({
  rotulo,
  dica,
  url,
  quadrada,
  escura,
  desabilitado,
  onEscolher,
  onTirar
}: {
  rotulo: string
  dica: string
  url: string | null
  quadrada: boolean
  escura: boolean
  desabilitado: boolean
  onEscolher: (f: File) => void
  onTirar: () => void
}): ReactNode {
  const entrada = useRef<HTMLInputElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  return (
    <div className="flex flex-wrap items-center gap-4 py-3">
      <div
        className={cn(
          'flex shrink-0 items-center justify-center overflow-hidden rounded border border-border',
          quadrada ? 'h-16 w-16' : 'h-16 w-40',
          escura ? 'bg-[var(--sobre-foto)]' : 'bg-bg'
        )}
      >
        {url ? (
          <img
            src={url}
            alt={`${rotulo} atual`}
            className="max-h-full max-w-full object-contain p-1.5"
          />
        ) : (
          <span
            className={cn(
              'px-1 text-center text-2xs',
              escura ? 'text-[var(--na-foto)] opacity-80' : 'text-text-dim'
            )}
          >
            sem imagem
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm font-medium text-text">{rotulo}</div>
        <p
          className={cn('text-xs', erro ? 'font-medium text-danger' : 'text-text-muted')}
          role={erro ? 'alert' : undefined}
        >
          {erro ?? dica}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          ref={entrada}
          type="file"
          accept={TIPOS_ACEITOS.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-label={`Arquivo: ${rotulo}`}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const problema = conferirArquivo(f)
            setErro(problema)
            if (!problema) onEscolher(f)
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={desabilitado}
          title={desabilitado ? 'Aguarde: gravando.' : undefined}
          onClick={() => entrada.current?.click()}
        >
          <ImageUp size={13} aria-hidden /> {url ? 'Trocar' : 'Escolher'}
        </Button>
        {url ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={desabilitado}
            aria-label={`Tirar: ${rotulo}`}
            title={desabilitado ? 'Aguarde: gravando.' : `Tirar: ${rotulo}`}
            onClick={() => {
              setErro(null)
              onTirar()
            }}
          >
            <Trash2 size={13} />
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function LinkDaEmpresa({ slug }: { slug: string }): ReactNode {
  const linhas = [
    { rotulo: 'App de campo', url: linkDoAppDeCampo(slug) },
    { rotulo: 'Sistema web', url: linkDoSistema(slug) }
  ]
  const copiar = (url: string): void => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success('Link copiado.'))
      .catch(() => toast.error('Não foi possível copiar. Selecione o link e copie.'))
  }
  return (
    <Secao
      titulo="Link da empresa"
      nota="Abre já com o layout da empresa, inclusive a tela de entrada. O QR code do app de campo usa este link."
    >
      <div className="space-y-2 px-4 pb-4">
        {linhas.map((l) => (
          <div key={l.rotulo} className="flex flex-wrap items-center gap-2">
            <span className="w-28 shrink-0 text-sm text-text-muted">{l.rotulo}</span>
            <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded border border-border bg-bg px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-text">{l.url}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                aria-label={`Copiar o link: ${l.rotulo}`}
                title="Copiar"
                onClick={() => copiar(l.url)}
              >
                <Copy size={13} />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Secao>
  )
}

/** Amostra do tema com os tons calculados: barra com a marca, aba escolhida, botão, link e barras de gráfico. */
function PreviaTema({
  rotulo,
  tons,
  fundo,
  tinta,
  nome,
  icone,
  logo
}: {
  rotulo: string
  tons: TonsTema
  fundo: string
  tinta: string
  nome: string
  icone: string | null
  logo: string | null
}): ReactNode {
  const vars = {
    '--previa-fundo': fundo,
    '--previa-tinta': tinta,
    '--previa-acento': oklchCss(tons.accent),
    '--previa-sobre': oklchCss(tons.sobre),
    '--previa-grafico': oklchCss(tons.grafico)
  } as CSSProperties
  return (
    <figure className="m-0">
      <figcaption className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
        {rotulo}
      </figcaption>
      <div
        style={vars}
        className="overflow-hidden rounded border border-border bg-[var(--previa-fundo)] text-[var(--previa-tinta)]"
      >
        <div className="flex items-center gap-2 border-b border-[color-mix(in_oklab,var(--previa-tinta)_14%,transparent)] px-3 py-2">
          {icone ? <img src={icone} alt="" className="h-6 w-6 rounded-[5px]" /> : null}
          <span className="truncate text-sm font-semibold">{nome}</span>
        </div>
        <div className="space-y-3 p-3">
          {logo ? <img src={logo} alt="" className="h-8 max-w-[180px] object-contain" /> : null}
          <div className="flex gap-3 text-xs">
            <span className="border-b-2 border-[var(--previa-acento)] pb-1 font-semibold text-[var(--previa-acento)]">
              Dashboard
            </span>
            <span className="pb-1 opacity-70">Produção</span>
            <span className="pb-1 opacity-70">Fotos</span>
          </div>
          <div className="flex items-end gap-1.5" aria-hidden>
            {[40, 62, 48, 75, 58, 88].map((h, i) => (
              <span
                key={i}
                className="w-5 rounded-t-sm bg-[var(--previa-grafico)]"
                style={{ height: `${h * 0.4}px` }}
              />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex h-7 items-center rounded bg-[var(--previa-acento)] px-3 text-xs font-semibold text-[var(--previa-sobre)]">
              Salvar
            </span>
            <span className="text-xs font-semibold text-[var(--previa-acento)] underline underline-offset-2">
              Ver mais
            </span>
          </div>
        </div>
      </div>
    </figure>
  )
}

function PreviaCelular({
  icone,
  nome,
  nomeAba
}: {
  icone: string | null
  nome: string
  nomeAba: string
}): ReactNode {
  return (
    <figure className="m-0">
      <figcaption className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-text-dim">
        Ícone no celular e na aba
      </figcaption>
      <div className="flex items-center gap-6 rounded border border-border bg-bg-elevated px-4 py-4">
        <div className="flex w-16 flex-col items-center gap-1.5">
          {icone ? (
            <img
              src={icone}
              alt="Ícone do app no celular"
              className="h-14 w-14 rounded-[14px] shadow-sm"
            />
          ) : (
            <span className="h-14 w-14 rounded-[14px] bg-bg" />
          )}
          <span className="w-full truncate text-center text-2xs text-text">{nome}</span>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-t-md border border-b-0 border-border bg-bg-panel px-2.5 py-1.5">
          {icone ? <img src={icone} alt="" className="h-4 w-4 rounded-[3px]" /> : null}
          <span className="truncate text-xs text-text">Início · {nomeAba}</span>
        </div>
      </div>
    </figure>
  )
}
