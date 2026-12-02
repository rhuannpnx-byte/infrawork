import type { Ferramenta } from '../ferramenta'
import { consultar, quemSou } from './contexto'
import { obras, trechos, usuarios } from './gerencial'
import { agrupadores, orcamentoImportar, orcamentoItens, orcamentoResumo } from './orcamento'
import { aditivos, indiretos, notasItem, reajustes, taxas } from './orcamento-extra'
import { composicoes, recursos, servicosCatalogo } from './composicoes'
import { cronograma, dependencias, planos, tarefas } from './planejamento'
import { calendarios, equipes, quantidadesLocais } from './planejamento-extra'
import {
  alertas,
  fotos,
  frota,
  parametrosServico,
  producao,
  transporte,
  viagens
} from './acompanhamento'
import { analises } from './analises'
import { estoque } from './estoque'
import { conserva } from './conserva'
import { demandas } from './demandas'
import { programacao } from './programacao'
import { diario } from './diario'
import { integracoes } from './integracoes'

/** Todas as ferramentas do MCP (a ordem é a da lista mostrada aos clientes). */
export const FERRAMENTAS = [
  quemSou,
  consultar,
  obras,
  usuarios,
  trechos,
  orcamentoImportar,
  orcamentoItens,
  agrupadores,
  orcamentoResumo,
  indiretos,
  notasItem,
  aditivos,
  reajustes,
  taxas,
  recursos,
  composicoes,
  servicosCatalogo,
  planos,
  tarefas,
  dependencias,
  cronograma,
  quantidadesLocais,
  calendarios,
  equipes,
  producao,
  parametrosServico,
  conserva,
  demandas,
  programacao,
  diario,
  transporte,
  viagens,
  estoque,
  integracoes,
  frota,
  alertas,
  fotos,
  analises
] as unknown as Ferramenta[]
