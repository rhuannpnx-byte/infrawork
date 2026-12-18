import type { CatJornada, OutJornada } from '@/core/db/entities'
import type { EquipeJornadaDto, LinhaEfetivo, LinhaPadraoDto, ModoDaJornada } from '@/types/jornada'
import { formatBR } from '@/lib/datas'
import { contar } from '@/lib/texto'

/**
 * Regras da abertura de jornada (migração 0122 do web): o efetivo do dia parte do padrão do tipo de equipe, com a
 * quantidade editável; a selfie fecha a abertura. Sem nada de tela aqui, para o teste.
 */

/** O maior número que uma linha aceita (o banco recusa acima disso). */
export const QUANTIDADE_MAXIMA = 999

/**
 * O efetivo que a tela abre: o já lançado hoje (correção), senão o do tipo de equipe conforme o modo dele — todo
 * presente (`padrao`), tudo em zero para a equipe informar (`zero`) ou a composição fixa (`automatica`, que não se
 * edita e ignora o que foi lançado). O padrão de cada linha vai junto nos três: é com ele que o escritório vê as
 * faltas.
 */
export function efetivoInicial(
  padrao: LinhaPadraoDto[],
  lancado?: LinhaEfetivo[] | null,
  modo: ModoDaJornada = 'padrao',
): LinhaEfetivo[] {
  if (modo !== 'automatica' && lancado?.length) return lancado.map((l) => ({ ...l }))
  return padrao.map((p) => ({
    categoria: p.categoria,
    descricao: p.descricao,
    quantidade: modo === 'zero' ? 0 : Math.round(p.quantidade),
    padrao: Math.round(p.quantidade),
    vinculo: p.vinculo,
  }))
}

/** O modo da equipe (respostas antigas do servidor não dizem: vale o padrão). */
export const modoDaJornada = (
  e: Pick<EquipeJornadaDto, 'modo'> | null | undefined,
): ModoDaJornada => (e?.modo === 'zero' || e?.modo === 'automatica' ? e.modo : 'padrao')

/** Ninguém no efetivo (todas as quantidades em zero): a jornada não pode ser aberta assim. */
export const efetivoVazio = (efetivo: LinhaEfetivo[]): boolean =>
  !efetivo.some((l) => l.quantidade > 0)

export function quantidadeValida(q: number): boolean {
  return Number.isInteger(q) && q >= 0 && q <= QUANTIDADE_MAXIMA
}

export interface TotaisDoEfetivo {
  pessoas: number
  pessoasPadrao: number
  equipamentos: number
  equipamentosPadrao: number
}

export function totais(efetivo: LinhaEfetivo[]): TotaisDoEfetivo {
  const t: TotaisDoEfetivo = { pessoas: 0, pessoasPadrao: 0, equipamentos: 0, equipamentosPadrao: 0 }
  for (const l of efetivo) {
    if (l.categoria === 'mao_de_obra') {
      t.pessoas += l.quantidade
      t.pessoasPadrao += l.padrao ?? 0
    } else {
      t.equipamentos += l.quantidade
      t.equipamentosPadrao += l.padrao ?? 0
    }
  }
  return t
}

/** As linhas abaixo do padrão (quem faltou). */
export function faltas(efetivo: LinhaEfetivo[]): LinhaEfetivo[] {
  return efetivo.filter((l) => l.padrao != null && l.quantidade < l.padrao)
}

/** "9 pessoas · 2 equipamentos" */
export function resumoDoEfetivo(efetivo: LinhaEfetivo[]): string {
  const t = totais(efetivo)
  return [
    contar(t.pessoas, 'pessoa', 'pessoas'),
    t.equipamentos || t.equipamentosPadrao ? contar(t.equipamentos, 'equipamento', 'equipamentos') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

const linhaDoTexto = (l: LinhaEfetivo): string => `${l.descricao}: ${l.quantidade}`

/**
 * O texto que vai junto da selfie no WhatsApp:
 *   Abertura de jornada · 15/12/2026 07:12
 *   Equipe Roçada 02 · Encarregado José
 *   Local: BR-452 km 196,4
 *   Efetivo: 8 pessoas
 *   • Encarregado: 1
 *   • Roçador: 6
 *   Equipamentos: Trator roçadeira: 1
 * Curto de propósito (celular antigo perde a legenda longa): sem o padrão e sem as linhas em zero.
 */
export function textoDaJornada(j: {
  data: string
  hora: string
  equipe: string
  encarregado: string | null
  local: string | null
  efetivo: LinhaEfetivo[]
}): string {
  const pessoas = j.efetivo.filter((l) => l.categoria === 'mao_de_obra' && l.quantidade > 0)
  const equipamentos = j.efetivo.filter((l) => l.categoria === 'equipamento' && l.quantidade > 0)
  const t = totais(j.efetivo)
  return [
    `Abertura de jornada · ${formatBR(j.data)} ${j.hora}`,
    [`Equipe ${j.equipe}`, j.encarregado ? `Encarregado ${j.encarregado}` : null].filter(Boolean).join(' · '),
    j.local ? `Local: ${j.local}` : null,
    `Efetivo: ${contar(t.pessoas, 'pessoa', 'pessoas')}`,
    ...pessoas.map((l) => `• ${linhaDoTexto(l)}`),
    equipamentos.length ? `Equipamentos: ${equipamentos.map(linhaDoTexto).join(', ')}` : null,
  ]
    .filter((x): x is string => !!x)
    .join('\n')
}

/** "07:12" no relógio do aparelho. */
export function horaDe(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export type SituacaoDaJornada = 'pendente' | 'aberta' | 'na_fila' | 'recusada'

/** A jornada de uma equipe hoje, juntando o que o servidor mandou e a fila do aparelho (a fila vale sobre o servidor). */
export interface JornadaDoDia {
  equipe: EquipeJornadaDto
  situacao: SituacaoDaJornada
  /** null quando ainda não abriu */
  id: string | null
  hora: string | null
  efetivo: LinhaEfetivo[] | null
  /** a selfie do aparelho (app_uuid) ou a do servidor */
  fotoId: string | null
  localTexto: string | null
  recusa: string | null
}

/**
 * As equipes da conta e a jornada de hoje de cada uma. O que o servidor mandou só vale se for de hoje (a lista guardada
 * pode ser de ontem, aparelho sem rede). A fila do aparelho vale sobre ele enquanto não foi enviada (é mais nova); a
 * enviada vale até chegar uma leitura do servidor pedida depois do envio (`fetchedAt` é a hora do pedido): daí em
 * diante vale o servidor, que já traz o que o escritório editou ou excluiu.
 */
export function jornadasDoDia(
  cat: (Pick<CatJornada, 'ligado' | 'hoje' | 'equipes'> & { fetchedAt?: number }) | undefined,
  fila: OutJornada[],
  hoje: string,
): JornadaDoDia[] {
  if (!cat?.ligado) return []
  return cat.equipes.map((equipe) => {
    const doDia = fila.filter((f) => f.equipeId === equipe.equipe_id && f.data === hoje)
    const naFila = doDia
      .filter((f) => f.syncStatus !== 'SYNCED')
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0]
    const enviada = doDia
      .filter((f) => f.syncStatus === 'SYNCED')
      .sort((a, b) => (b.lastSyncAttempt ?? 0) - (a.lastSyncAttempt ?? 0))[0]
    const servidorDepois = !!enviada && (cat.fetchedAt ?? 0) > (enviada.lastSyncAttempt ?? 0)
    const local = naFila ?? (enviada && !servidorDepois ? enviada : undefined)
    const servidor = cat.hoje === hoje && equipe.jornada?.data === hoje ? equipe.jornada : null
    if (local) {
      return {
        equipe,
        situacao:
          local.syncStatus === 'REJEITADA' ? 'recusada' : local.syncStatus === 'SYNCED' ? 'aberta' : 'na_fila',
        id: local.id,
        hora: horaDe(local.abertaEm),
        efetivo: local.efetivo,
        fotoId: local.fotoId ?? servidor?.foto_app_uuid ?? null,
        localTexto: local.localTexto ?? servidor?.local_texto ?? null,
        recusa: local.syncStatus === 'REJEITADA' ? (local.failureReason ?? 'Recusada pelo servidor') : null,
      }
    }
    if (servidor) {
      return {
        equipe,
        situacao: 'aberta',
        id: servidor.id,
        hora: servidor.hora,
        efetivo: servidor.efetivo,
        fotoId: servidor.foto_app_uuid,
        localTexto: servidor.local_texto,
        recusa: null,
      }
    }
    return {
      equipe,
      situacao: 'pendente',
      id: null,
      hora: null,
      efetivo: null,
      fotoId: null,
      localTexto: null,
      recusa: null,
    }
  })
}

/** "3 de 5 equipes abertas" (a conta do encarregado) */
export function resumoDasEquipes(lista: JornadaDoDia[]): string {
  const abertas = lista.filter((j) => j.situacao === 'aberta' || j.situacao === 'na_fila').length
  return `${abertas} de ${contar(lista.length, 'equipe aberta', 'equipes abertas')}`
}
