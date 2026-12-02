import type { Role } from '@/types/auth'

/**
 * Rótulos em português para os códigos gravados no banco. A tela nunca mostra o código cru ("god", "critical",
 * "em_andamento"): passa por aqui.
 */

export const ROTULO_PAPEL: Record<Role, string> = {
  god: 'Administrador geral',
  adm: 'Administrador',
  engenheiro: 'Engenheiro',
  apoio: 'Apoio',
  cliente: 'Cliente',
  apontador: 'Apontador'
}

export const rotuloPapel = (papel: string | null | undefined): string =>
  papel ? (ROTULO_PAPEL[papel as Role] ?? papel) : '—'

const ROTULO_ALERTA_STATUS: Record<string, string> = {
  aberto: 'Aberto',
  silenciado: 'Silenciado',
  resolvido: 'Resolvido'
}
const ROTULO_ALERTA_STATUS_PLURAL: Record<string, string> = {
  aberto: 'abertos',
  silenciado: 'silenciados',
  resolvido: 'resolvidos'
}
export const rotuloAlertaStatus = (s: string): string => ROTULO_ALERTA_STATUS[s] ?? s
export const rotuloAlertaStatusPlural = (s: string): string => ROTULO_ALERTA_STATUS_PLURAL[s] ?? s

const ROTULO_REAJUSTE_STATUS: Record<string, string> = {
  rascunho: 'Rascunho',
  aplicado: 'Aplicado'
}
export const rotuloReajusteStatus = (s: string): string => ROTULO_REAJUSTE_STATUS[s] ?? s

// ── Estoque ──
const ROTULO_ESTOQUE_TIPO: Record<string, string> = { tanque: 'Tanque', deposito: 'Depósito' }
export const rotuloEstoqueTipo = (t: string): string => ROTULO_ESTOQUE_TIPO[t] ?? t

const ROTULO_ESTOQUE_STATUS: Record<string, string> = {
  normal: 'Normal',
  atencao: 'Perto do mínimo',
  baixo: 'Baixo',
  zerado: 'Zerado',
  negativo: 'Negativo',
  sem_saldo: 'Sem saldo'
}
export const rotuloEstoqueStatus = (s: string): string => ROTULO_ESTOQUE_STATUS[s] ?? s

const ROTULO_TANQUE_FORMA: Record<string, string> = {
  cilindrico_horizontal: 'Cilíndrico horizontal',
  cilindrico_vertical: 'Cilíndrico vertical',
  eliptico_horizontal: 'Elíptico horizontal',
  oval_horizontal: 'Oval horizontal',
  retangular: 'Retangular',
  tabela: 'Tabela do fabricante'
}
export const rotuloTanqueForma = (f: string): string => ROTULO_TANQUE_FORMA[f] ?? f

const ROTULO_TANQUE_TAMPO: Record<string, string> = {
  plano: 'Plano',
  abaulado: 'Abaulado',
  semieliptico: 'Semielíptico 2:1',
  hemisferico: 'Hemisférico',
  torisferico: 'Torisférico',
  conico: 'Cônico'
}
export const rotuloTanqueTampo = (t: string): string => ROTULO_TANQUE_TAMPO[t] ?? t

const ROTULO_ESTOQUE_MOVIMENTO: Record<string, string> = {
  entrada: 'Entrada',
  saida: 'Saída',
  leitura: 'Leitura'
}
export const rotuloEstoqueMovimento = (t: string): string => ROTULO_ESTOQUE_MOVIMENTO[t] ?? t

// ── Indireto ──
/** Modo do item de custo indireto (`indireto_item.modo`). */
export const ROTULO_INDIRETO_MODO: Record<string, string> = {
  valor: 'Valor fechado',
  analitico: 'Composição mês a mês'
}
export const rotuloIndiretoModo = (m: string): string => ROTULO_INDIRETO_MODO[m] ?? m

// ── Conserva e forma de medir ──
/** Modalidade da obra (`obras.modalidade`). */
export const ROTULO_OBRA_MODALIDADE: Record<string, string> = {
  obra: 'Obra',
  conserva: 'Conserva'
}
export const rotuloObraModalidade = (m: string | null | undefined): string =>
  m ? (ROTULO_OBRA_MODALIDADE[m] ?? m) : ROTULO_OBRA_MODALIDADE.obra!

/** Forma de medir do serviço (`servico_parametro.modo_medicao`). */
export const ROTULO_MODO_MEDICAO: Record<string, string> = {
  quantidade: 'Quantidade',
  extensao_largura: 'Extensão × largura',
  extensao: 'Extensão',
  dimensoes: 'Dimensões',
  contagem: 'Contagem'
}
export const rotuloModoMedicao = (m: string | null | undefined): string =>
  m ? (ROTULO_MODO_MEDICAO[m] ?? m) : ROTULO_MODO_MEDICAO.quantidade!

/** O que o apontador informa em cada forma de medir. */
export const DESCRICAO_MODO_MEDICAO: Record<string, string> = {
  quantidade: 'A quantidade é digitada.',
  extensao_largura: 'Posição inicial e final e a largura: a quantidade é a área.',
  extensao: 'Posição inicial e final: a quantidade é a extensão.',
  dimensoes: 'Comprimento, largura e espessura: a quantidade é o volume (ou o peso, pelo fator).',
  contagem: 'A quantidade é digitada, com a posição e o lado.'
}

/** Layout da aba da planilha da frente (`obra_frente.layout`). */
export const ROTULO_FRENTE_LAYOUT: Record<string, string> = {
  area_lado: 'Área por lado',
  area_tres_lados: 'Área nos três lados',
  extensao: 'Extensão',
  extensao_lados: 'Extensão por lado',
  dimensoes: 'Dimensões (C × L × E)',
  ponto: 'Ponto',
  contagem: 'Contagem'
}
export const rotuloFrenteLayout = (l: string): string => ROTULO_FRENTE_LAYOUT[l] ?? l

/** Quem o lançamento da frente escolhe (`obra_frente.executor`). */
export const ROTULO_FRENTE_EXECUTOR: Record<string, string> = {
  equipe: 'Equipe',
  equipamento: 'Equipamento'
}
export const rotuloFrenteExecutor = (e: string): string => ROTULO_FRENTE_EXECUTOR[e] ?? e

/** Lado do local quando ele não tem nome próprio (`obra_trecho.lado_rotulos`). */
export const ROTULO_LADO: Record<string, string> = {
  LD: 'Lado direito',
  CC: 'Canteiro central',
  LE: 'Lado esquerdo'
}
/** O nome que a rodovia dá ao lado ("Sul", "Norte"); sem ele, o genérico. */
export const rotuloLado = (
  lado: string | null | undefined,
  rotulos?: Record<string, string> | null
): string => (lado ? (rotulos?.[lado] ?? ROTULO_LADO[lado] ?? lado) : '—')

// ── Demandas do cliente ──
/** Situação do item da demanda (`demanda_item.situacao`). */
export const ROTULO_DEMANDA_ITEM_SITUACAO: Record<string, string> = {
  aberto: 'Aberto',
  em_atendimento: 'Em atendimento',
  atendido: 'Atendido',
  cancelado: 'Cancelado'
}
export const rotuloDemandaItemSituacao = (s: string): string => ROTULO_DEMANDA_ITEM_SITUACAO[s] ?? s

/** Situação da demanda, derivada dos itens (`vw_demanda_resumo.situacao`). */
export const ROTULO_DEMANDA_SITUACAO: Record<string, string> = {
  aberta: 'Aberta',
  em_atendimento: 'Em atendimento',
  atendida: 'Atendida',
  cancelada: 'Cancelada'
}
export const rotuloDemandaSituacao = (s: string): string => ROTULO_DEMANDA_SITUACAO[s] ?? s

/** Papel da foto ligada ao item da demanda (`acompanhamento_foto.papel`). */
export const ROTULO_FOTO_PAPEL: Record<string, string> = {
  evidencia: 'Evidência',
  correcao: 'Correção'
}
export const rotuloFotoPapel = (p: string): string => ROTULO_FOTO_PAPEL[p] ?? p

/** De onde veio o prazo do item (`vw_demanda_item.prazo_origem`). */
export const ROTULO_DEMANDA_PRAZO_ORIGEM: Record<string, string> = {
  item: 'Prazo do item',
  demanda: 'Prazo da demanda',
  tipo: 'Prazo padrão do tipo'
}
export const rotuloDemandaPrazoOrigem = (o: string): string => ROTULO_DEMANDA_PRAZO_ORIGEM[o] ?? o

/** "1 lançamento", "3 lançamentos". */
export const contar = (n: number, singular: string, plural: string): string =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? singular : plural}`
