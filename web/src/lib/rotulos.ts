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

// ── Programação semanal ──
/** Situação da semana (`programacao_semana.situacao`). */
export const ROTULO_PROGRAMACAO_SITUACAO: Record<string, string> = {
  rascunho: 'Rascunho',
  enviada: 'Enviada'
}
export const rotuloProgramacaoSituacao = (s: string): string => ROTULO_PROGRAMACAO_SITUACAO[s] ?? s

/** Dia da semana do item da programação (1 = segunda … 7 = domingo). */
export const ROTULO_DIA_SEMANA: Record<number, string> = {
  1: 'Segunda',
  2: 'Terça',
  3: 'Quarta',
  4: 'Quinta',
  5: 'Sexta',
  6: 'Sábado',
  7: 'Domingo'
}
export const ROTULO_DIA_SEMANA_CURTO: Record<number, string> = {
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sáb',
  7: 'Dom'
}
/** "Seg, Qua, Sex"; vazio = "Semana toda". */
export const rotuloDiasSemana = (dias: readonly number[] | null | undefined): string =>
  dias && dias.length > 0 && dias.length < 7
    ? dias.map((d) => ROTULO_DIA_SEMANA_CURTO[d] ?? String(d)).join(', ')
    : 'Semana toda'

/** Como o item da programação é comparado com os lançamentos (`vw_programacao_item_execucao.medida`). */
export const ROTULO_PROGRAMACAO_MEDIDA: Record<string, string> = {
  extensao: 'Extensão',
  contagem: 'Lançamentos'
}
export const rotuloProgramacaoMedida = (m: string): string => ROTULO_PROGRAMACAO_MEDIDA[m] ?? m

/** Sentido do avanço na sugestão (no km do local). */
export const ROTULO_SENTIDO_AVANCO: Record<string, string> = {
  crescente: 'Km crescente',
  decrescente: 'Km decrescente'
}
export const rotuloSentidoAvanco = (s: string): string => ROTULO_SENTIDO_AVANCO[s] ?? s

/** De onde veio o sentido da sugestão. */
export const ROTULO_SENTIDO_ORIGEM: Record<string, string> = {
  historico: 'Pelos dias anteriores',
  gps: 'Pelo GPS do último lançamento',
  padrao: 'Sem histórico (km crescente)'
}
export const rotuloSentidoOrigem = (o: string): string => ROTULO_SENTIDO_ORIGEM[o] ?? o

/** Por que a sugestão não tem proposta (`programacao_sugerir`, motivo). */
export const ROTULO_SUGESTAO_MOTIVO: Record<string, string> = {
  sem_producao_recente: 'Sem produção nas 2 semanas anteriores',
  frente_por_ponto: 'Frente medida por ponto ou contagem',
  semana_sem_dia_util: 'Semana sem dia de trabalho no calendário',
  fim_do_local: 'Chegou ao fim do local'
}
export const rotuloSugestaoMotivo = (m: string): string => ROTULO_SUGESTAO_MOTIVO[m] ?? m

// ── Diário de obra ──
/** Situação do diário (`obra_diario.situacao`). */
export const ROTULO_DIARIO_SITUACAO: Record<string, string> = {
  rascunho: 'Rascunho',
  aprovado: 'Aprovado'
}
export const rotuloDiarioSituacao = (s: string): string => ROTULO_DIARIO_SITUACAO[s] ?? s

/** Condição do tempo (`obra_diario.clima`). */
export const ROTULO_DIARIO_CLIMA: Record<string, string> = {
  bom: 'Bom',
  nublado: 'Nublado',
  chuva: 'Chuva',
  impraticavel: 'Impraticável'
}
export const rotuloDiarioClima = (c: string | null | undefined): string =>
  c ? (ROTULO_DIARIO_CLIMA[c] ?? c) : '—'

/** Período do dia no clima. */
export const ROTULO_DIARIO_PERIODO: Record<string, string> = {
  manha: 'Manhã',
  tarde: 'Tarde',
  noite: 'Noite'
}
export const rotuloDiarioPeriodo = (p: string): string => ROTULO_DIARIO_PERIODO[p] ?? p

/** Papel da foto no diário (`vw_obra_diario_foto.papel`). */
export const ROTULO_DIARIO_FOTO_PAPEL: Record<string, string> = {
  producao: 'Foto da obra',
  correcao: 'Correção de demanda'
}
export const rotuloDiarioFotoPapel = (p: string): string => ROTULO_DIARIO_FOTO_PAPEL[p] ?? p

/** De onde veio a proposta do efetivo ou do expediente (`diario_montar`). */
export const ROTULO_DIARIO_ORIGEM: Record<string, string> = {
  ultimo_diario: 'Do último diário',
  equipes: 'Das equipes com lançamento no dia',
  calendario: 'Do calendário da obra'
}
export const rotuloDiarioOrigem = (o: string): string => ROTULO_DIARIO_ORIGEM[o] ?? o

/** Código de recusa do conector do sistema de diário de obra (Edge Function diario-obra, campo `codigo`). */
export const ROTULO_DIARIO_OBRA_CODIGO: Record<string, string> = {
  LOGIN_RECUSADO: 'E-mail ou senha recusados pelo sistema de diário',
  SESSAO_RECUSADA: 'Acesso recusado pelo sistema de diário',
  RELATORIO_EXISTENTE: 'O dia já tem relatório no sistema de diário',
  SEM_MODELO: 'A obra no sistema de diário não tem modelo de relatório',
  NAO_ENCONTRADO: 'Não encontrado no sistema de diário',
  LIMITE: 'Limite de chamadas do sistema de diário',
  SEM_CONEXAO: 'Sem conexão com o sistema de diário',
  ERRO_EXTERNO: 'Erro no sistema de diário',
  FOTO: 'Foto não enviada',
  DIARIO: 'Diário não salvo ou não aprovado'
}
export const rotuloDiarioObraCodigo = (c: string): string => ROTULO_DIARIO_OBRA_CODIGO[c] ?? c

// ── Mapa da rodovia e medição por contrato (0085) ──
/** Situação da medição (`obra_medicao.situacao`). */
export const ROTULO_MEDICAO_SITUACAO: Record<string, string> = {
  aberta: 'Aberta',
  fechada: 'Fechada'
}
export const rotuloMedicaoSituacao = (s: string): string => ROTULO_MEDICAO_SITUACAO[s] ?? s

/** Aviso do serviço na medição (`conserva_medicao`, `itens[].aviso`). */
export const ROTULO_MEDICAO_AVISO: Record<string, string> = {
  sem_preco: 'Sem preço no contrato',
  lancamentos_sem_preco: 'Lançamentos sem preço vigente'
}
export const rotuloMedicaoAviso = (a: string): string => ROTULO_MEDICAO_AVISO[a] ?? a

/** O que a leitura do sistema externo mudou depois do fechamento (`obra_medicao.alteracoes[].op`). */
export const ROTULO_MEDICAO_ALTERACAO: Record<string, string> = {
  incluido: 'Lançamento incluído',
  alterado: 'Lançamento alterado',
  excluido: 'Lançamento excluído'
}
export const rotuloMedicaoAlteracao = (op: string): string => ROTULO_MEDICAO_ALTERACAO[op] ?? op

/** De onde veio a faixa da memória de quantidades (`obra_trecho_memoria.origem`). */
export const ROTULO_MEMORIA_ORIGEM: Record<string, string> = {
  importacao: 'Importada da planilha',
  manual: 'Digitada'
}
export const rotuloMemoriaOrigem = (o: string): string => ROTULO_MEMORIA_ORIGEM[o] ?? o

/** Chave da meta diária da frente (`obra_frente.meta_diaria`): os lados ou o total (local sem lados). */
export const ROTULO_META_LADO: Record<string, string> = {
  ...ROTULO_LADO,
  total: 'Total'
}
export const rotuloMetaLado = (k: string, rotulos?: Record<string, string> | null): string =>
  k === 'total' ? ROTULO_META_LADO.total! : rotuloLado(k, rotulos)

/** "1 lançamento", "3 lançamentos". */
export const contar = (n: number, singular: string, plural: string): string =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? singular : plural}`
