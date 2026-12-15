import { confirmar } from '@/components/modals/ConfirmDialog'

/**
 * Registro das alterações não salvas de todo o app. Cada tela (ou diálogo) com Salvar explícito marca aqui
 * enquanto tem algo digitado e não gravado, pelo hook `useAlteracaoNaoSalva`. Quem pode fazer o trabalho sumir
 * pergunta antes: navegar dentro da aba, fechar a aba, trocar de obra ou empresa, sair da conta, voltar do
 * navegador e fechar ou recarregar a janela. Trocar de aba não pergunta: a aba fica montada e nada se perde.
 */
interface Entrada {
  /** Aba onde a alteração está; null = fora das abas (diálogo do shell). */
  aba: string | null
  /** O que tem alteração, já no texto da pergunta: "a composição", "o diário". */
  rotulo: string
}

const registro = new Map<string, Entrada>()
/** Aba liberada por pouco tempo depois de a pessoa confirmar (vários bloqueios na mesma navegação). */
const liberadaAte = new Map<string, number>()

export function marcarAlteracao(chave: string, aba: string | null, rotulo: string): void {
  registro.set(chave, { aba, rotulo })
}

export function desmarcarAlteracao(chave: string): void {
  registro.delete(chave)
}

function rotulos(filtro: (e: Entrada) => boolean): string[] {
  return [...new Set([...registro.values()].filter(filtro).map((e) => e.rotulo))]
}

/** O que tem alteração não salva na aba. */
export function alteracoesDaAba(aba: string): string[] {
  return rotulos((e) => e.aba === aba)
}

/** O que tem alteração não salva em qualquer lugar do app. */
export function todasAlteracoes(): string[] {
  return rotulos(() => true)
}

/** "a composição", "a composição e o diário", "a composição, o diário e as permissões". */
export function juntarRotulos(lista: readonly string[]): string {
  if (lista.length <= 1) return lista[0] ?? ''
  return `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`
}

const CONTRACOES: Record<string, string> = {
  o: 'no',
  a: 'na',
  os: 'nos',
  as: 'nas',
  este: 'neste',
  esta: 'nesta',
  esse: 'nesse',
  essa: 'nessa'
}

/** "em" junto do artigo de cada rótulo: "na composição e no diário", "neste formulário". */
export function emRotulos(lista: readonly string[]): string {
  return juntarRotulos(
    lista.map((r) => {
      const [art, ...resto] = r.split(' ')
      const c = CONTRACOES[art.toLowerCase()]
      return c && resto.length ? `${c} ${resto.join(' ')}` : `em ${r}`
    })
  )
}

/** Pergunta se pode descartar. Sem nada pendente, responde sim sem perguntar. */
export async function confirmarDescarte(lista: readonly string[]): Promise<boolean> {
  if (lista.length === 0) return true
  return confirmar({
    title: 'Sair sem salvar?',
    description: `Há alterações não salvas ${emRotulos(lista)}. Se sair agora, elas se perdem.`,
    confirmLabel: 'Sair sem salvar',
    cancelLabel: 'Continuar editando',
    variant: 'warn'
  })
}

/** Antes de fechar a aba. */
export async function podeDescartarAba(aba: string): Promise<boolean> {
  const ok = await confirmarDescarte(alteracoesDaAba(aba))
  if (ok) liberarAba(aba)
  return ok
}

/** Antes de trocar de obra ou empresa, ou de sair da conta (tudo remonta ou some). */
export async function podeDescartarTudo(): Promise<boolean> {
  const ok = await confirmarDescarte(todasAlteracoes())
  if (ok) for (const e of registro.values()) if (e.aba) liberarAba(e.aba)
  return ok
}

export function liberarAba(aba: string, ms = 1500): void {
  liberadaAte.set(aba, Date.now() + ms)
}

export function abaLiberada(aba: string): boolean {
  return (liberadaAte.get(aba) ?? 0) > Date.now()
}

/** Fechar ou recarregar a janela com algo pendente: o navegador pergunta (a mensagem é a dele). */
export function instalarAvisoAoFecharJanela(): () => void {
  const aviso = (e: BeforeUnloadEvent): void => {
    if (registro.size === 0) return
    e.preventDefault()
    e.returnValue = ''
  }
  window.addEventListener('beforeunload', aviso)
  return () => window.removeEventListener('beforeunload', aviso)
}

/** Só para teste. */
export function _limparRegistro(): void {
  registro.clear()
  liberadaAte.clear()
}
