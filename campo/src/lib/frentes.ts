/**
 * Obra com frentes de serviço (a conserva, migrações 0078 e 0079) no app: o que o catálogo diz sobre frentes,
 * equipamentos, serviços com forma de medir e lados dos locais. Lógica pura (sem banco nem tela), testada em
 * `frentes.test.ts`.
 */
import type {
  CatalogoDto,
  EquipamentoDto,
  FrenteDto,
  LadoChave,
  LocalDto,
  ModoMedicao,
  ServicoDto,
} from '@/types/dtos'

/** A obra lança por frente de serviço? (conserva, ou obra comum que ganhou frentes) */
export function obraComFrentes(c: CatalogoDto | null | undefined): boolean {
  return c?.obra?.modalidade === 'conserva' || (c?.frentes?.length ?? 0) > 0
}

/**
 * O app precisa do eixo dos locais desta obra (o km pela posição do celular)? Na obra com frentes, sim; na obra
 * comum, só se algum serviço pede a posição do celular. Os eixos ficam guardados no aparelho como os pacotes.
 */
export function precisaDosEixos(c: CatalogoDto | null | undefined): boolean {
  return obraComFrentes(c) || (c?.servicos_medida ?? []).some((s) => s.pede_gps)
}

/** Os locais da obra que têm eixo para o app (traçado no web). */
export function locaisComEixo(c: CatalogoDto | null | undefined): LocalDto[] {
  return (c?.locais ?? []).filter((l) => l.tipo === 'eixo' && !!l.eixo_versao)
}

/** Forma de medir do serviço (o serviço da lista antiga é "quantidade"). */
export const modoDoServico = (s: Pick<ServicoDto, 'modo_medicao'>): ModoMedicao =>
  s.modo_medicao ?? 'quantidade'

/** O serviço tem forma de medir (vai com `medida` ao servidor)? */
export const temFormaDeMedir = (s: Pick<ServicoDto, 'modo_medicao'>): boolean =>
  modoDoServico(s) !== 'quantidade'

/**
 * Os serviços que o apontador lança na Produção: os de quantidade (lista antiga) e os com forma de medir, menos os
 * lançados por viagens. Com frente, só os dela, na ordem dela.
 */
export function servicosLancaveis(
  c: CatalogoDto | null | undefined,
  frente?: FrenteDto | null,
): ServicoDto[] {
  const todos = [...(c?.servicos ?? []), ...(c?.servicos_medida ?? [])].filter(
    (s) => s.modo_lancamento === 'quantidade',
  )
  if (!frente) return todos
  const porId = new Map(todos.map((s) => [s.id, s]))
  return frente.servicos.map((id) => porId.get(id)).filter((s): s is ServicoDto => !!s)
}

/** O nome do serviço dentro da frente (a planilha do cliente pode chamar de outro jeito). */
export function nomeNaFrente(s: Pick<ServicoDto, 'id' | 'descricao'>, frente?: FrenteDto | null): string {
  return frente?.rotulos?.[s.id] ?? s.descricao
}

/** Como o apontador conhece o equipamento: o apelido da vaga ("TP 03"); o trator que ocupa a vaga pode mudar. */
export function rotuloDoEquipamento(e: Pick<EquipamentoDto, 'apelido'>): string {
  return e.apelido
}

/** A linha de baixo do equipamento: o prefixo e o modelo do trator, quando a vaga tem um fixo. */
export function detalheDoEquipamento(e: Pick<EquipamentoDto, 'prefixo' | 'modelo'>): string | null {
  return [e.prefixo?.trim() || null, e.modelo?.trim() || null].filter(Boolean).join(' · ') || null
}

/** Os equipamentos que a frente oferece (os da obra; tratores primeiro, depois pelo apelido). */
export function equipamentosDaObra(c: CatalogoDto | null | undefined): EquipamentoDto[] {
  return [...(c?.equipamentos ?? [])].sort((a, b) =>
    a.tipo === b.tipo
      ? a.apelido.localeCompare(b.apelido, 'pt-BR', { numeric: true })
      : a.tipo === 'trator'
        ? -1
        : b.tipo === 'trator'
          ? 1
          : 0,
  )
}

export const ORDEM_DOS_LADOS: readonly LadoChave[] = ['LD', 'CC', 'LE']

/** Os lados do local, na ordem LD, CC, LE, com o nome da rodovia. Sem lados = lista vazia. */
export function ladosDoLocal(l: Pick<LocalDto, 'lado_rotulos'> | null | undefined): {
  chave: LadoChave
  nome: string
}[] {
  const r = l?.lado_rotulos ?? null
  if (!r) return []
  return ORDEM_DOS_LADOS.filter((k) => !!r[k]?.trim()).map((k) => ({ chave: k, nome: r[k]!.trim() }))
}

/** O nome do lado no local ("Sul"); sem nome, a sigla. */
export function nomeDoLado(l: Pick<LocalDto, 'lado_rotulos'> | null | undefined, lado: LadoChave): string {
  return l?.lado_rotulos?.[lado]?.trim() || lado
}

/** As faixas da pista no remendo (F1, F2, F3), como a planilha do cliente. */
export const FAIXAS: readonly { valor: string; nome: string }[] = [
  { valor: 'F1', nome: '1ª faixa' },
  { valor: 'F2', nome: '2ª faixa' },
  { valor: 'F3', nome: '3ª faixa' },
]

export const nomeDaFaixa = (f: string | null | undefined): string | null =>
  f ? (FAIXAS.find((x) => x.valor === f)?.nome ?? f) : null

/** Frase do executor da frente para os seletores. */
export const nomeDoExecutor = (f: Pick<FrenteDto, 'executor'>): string =>
  f.executor === 'equipamento' ? 'por equipamento' : 'por equipe'

/** "Contrato 10" para os seletores. */
export const nomeDoContrato = (f: Pick<FrenteDto, 'contrato'>): string | null =>
  f.contrato ? `Contrato ${f.contrato.numero}` : null
