// Portado do Monito Mobile (backend/src/schemas/carreteiro.ts). Mantido o mais próximo possível do original, para as regras
// continuarem sendo as mesmas que já gravam no SIGA em produção; mudou o encanamento (imports e conexão) e, para
// ficar igual ao SIGA web, a viagem aceita o equipamento de carga (`equipamentoCargaId`).
import { z } from 'npm:zod@3.23.8';
import { POSICOES_R } from './carreteiro-regras.ts';

// Um único schema de viagem para R e U. Antes era z.union([rod, urb]): o schema
// rodoviário casava primeiro com qualquer viagem e o zod descartava
// descargaBairro/descargaRua das viagens urbanas. O tipo da ficha decide quais
// campos valem; a normalização (regras.ts) zera os que não se aplicam.
// Limites de tamanho = tamanho das colunas no SIGA.
const viagemSchema = z.object({
  id: z.string().uuid(),

  servicoExecutadoId: z.number().int().positive(),
  servicoExecutadoNome: z.string().min(1).max(75),
  /** Só prévia — o servidor resolve o item de contrato vigente (6.10). */
  contratoItemId: z.number().int().positive().nullable().optional(),
  mveId: z.number().int().positive(),

  materialId: z.number().int().positive().nullable().optional(),
  materialNome: z.string().max(255).nullable().optional(),

  localCargaId: z.number().int().positive().nullable().optional(),
  localCargaNome: z.string().max(255).nullable().optional(),
  /**
   * Equipamento de carga: a máquina que carregou o caminhão ("PF Equip Carga" do SIGA web), em
   * `carreteiro_*_mve_id`. Só existe na ficha sem NF e é opcional. Não é do Monito: lá a coluna ia sempre NULL.
   */
  equipamentoCargaId: z.number().int().positive().nullable().optional(),
  cargaChapaApontador: z.string().max(6).nullable().optional(),
  cargaHora: z.string().max(8).nullable().optional(),
  cargaEstacaOrigem: z.string().max(6).nullable().optional(),
  /** DT fixo (km). Base do dtcalc. */
  cargaDtFixo: z.number().nullable().optional(),

  localDescargaId: z.number().int().positive().nullable().optional(),
  localDescargaNome: z.string().max(255).nullable().optional(),
  descargaChapaApontador: z.string().max(6).nullable().optional(),
  descargaHora: z.string().max(8).nullable().optional(),
  descargaEstacaDescarga: z.string().max(6).nullable().optional(),
  descargaBairro: z.string().max(50).nullable().optional(),
  descargaRua: z.string().max(50).nullable().optional(),
  descargaLargura: z.number().nullable().optional(),
  descargaComprimento: z.number().nullable().optional(),
  // Enum rodoviário é superconjunto do urbano; a rota zera posição urbana fora do enum U.
  descargaPosicao: z.enum(POSICOES_R).nullable().optional(),

  /** Aceito só por compatibilidade: o SIGA grava sempre 1. */
  qdeVg: z.number().int().nullable().optional(),
  /** Aceito só por compatibilidade: o servidor recalcula. */
  producao: z.number().nullable().optional(),

  concreto: z.enum(['N', 'S']).nullable().optional(),
  nf: z.string().max(10).nullable().optional(),
  volume: z.number().nullable().optional(),

  deletado: z.enum(['N', 'S']).default('N'),
});

export const fichaCarreteiroSchema = z.object({
  id: z.string().uuid(),
  tipo: z.enum(['R', 'U']),

  mveId: z.number().int().positive(),
  obraId: z.number().int().positive(),
  // Chefe é recalculado pelo servidor (histórico do projeto da obra na data).
  // Aceitos só para compatibilidade com outboxes antigos.
  chefeEquipeId: z.number().int().positive().nullable().optional(),
  chefeEquipeNome: z.string().max(100).nullable().optional(),
  /** Id do usuário que lançou (o servidor usa o do token). */
  cadastradorId: z.number().int().positive().nullable().optional(),

  dtMovimentacao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // ficha + chapaMotorista: removidos do app (decisão 2026-05-25). Opcionais só
  // para compat com outboxes antigos. Backend escreve NULL / gera o número.
  ficha: z.string().max(50).nullable().optional(),
  kmInicial: z.number().int().nullable().optional(),
  kmFinal: z.number().int().nullable().optional(),
  chapaEncarregado: z.string().max(11).nullable().optional(),
  chapaMotorista: z.string().max(11).nullable().optional(),
  // Flag da ficha. O servidor confere contra as viagens (FICHA_CONCRETO_MISTA).
  fichaConcreto: z.enum(['N', 'S']).optional(),

  capturedAt: z.string().datetime({ offset: true }),
  deletado: z.enum(['N', 'S']).default('N'),

  viagens: z.array(viagemSchema).default([]),
});

export type FichaCarreteiroDto = z.infer<typeof fichaCarreteiroSchema>;
export type ViagemCarreteiroDto = z.infer<typeof viagemSchema>;
